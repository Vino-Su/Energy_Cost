(function () {
  'use strict';
  var KEY = 'kuwash-maintenance-v2', CHECK_MODEL_VERSION = 'v5-x1sw-20261113', DATA = window.MAINTENANCE_DATA || [];
  var LABELS = {pending:'待开始',running:'进行中',overdue:'已逾期',completed:'已完成','late-completed':'逾期完成',transferred:'已转派',terminated:'已终止',invalid:'已失效'};
  var GROUPS = [{key:'pending',label:'待开始',statuses:['pending','overdue']},{key:'running',label:'进行中',statuses:['running']},{key:'completed',label:'已完成',statuses:['completed','late-completed','transferred','terminated']},{key:'invalid',label:'已失效',statuses:['invalid']}];
  // 任务来源：车机上报、人工上报、补给需求；按任务产生渠道由系统写入，人工入口固定为人工上报；存量缺失或非法值按人工上报兜底。
  var DYNAMIC_SOURCES = [{key:'vehicle-fault',label:'车机上报'},{key:'manual',label:'人工上报'},{key:'supply',label:'补给需求'}];
  // 任务类型：按处置性质分类，人工上报默认车辆运维类；车机/补给自动建单由系统写入，创建后不可修改。
  var DYNAMIC_TYPES = [{key:'supply-support',label:'补给保障类'},{key:'work-quality',label:'作业质量类'},{key:'vehicle-fault',label:'车辆故障类'},{key:'vehicle-ops',label:'车辆运维类'},{key:'emergency-help',label:'应急求助类'}];
  // 维护动作仅保留处置类动作；清洗、标定属执行的检查动作，不作为异常处置动作记录。
  var MEASURES = ['调整','更换','加注','清理'];
  var IMAGE_ACCEPT = 'image/*,.jpg,.jpeg,.png,.webp,.gif,.bmp,.heic,.heif';
  var IMAGE_EXT = {jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',webp:'image/webp',gif:'image/gif',bmp:'image/bmp',heic:'image/heic',heif:'image/heif'};
  function fileExt(name) { var m = String(name || '').toLowerCase().match(/\.([a-z0-9]+)$/); return m ? m[1] : ''; }
  function fileIsImage(file) { return !!(file && String(file.type || '').indexOf('image/') === 0); }
  // 部分浏览器、微信内嵌页面上传 jpg 时不会给出 MIME，按扩展名补齐，避免被判定为非图片。
  function asImage(file) {
    if (!file) return null;
    if (fileIsImage(file)) return file;
    var type = IMAGE_EXT[fileExt(file.name)];
    if (!type) return null;
    try { return new File([file], file.name, {type: type, lastModified: file.lastModified || Date.now()}); } catch (e) { return file; }
  }
  var params = new URLSearchParams(location.search), role = params.get('role');
  // 维保页面只使用项目内的维保角色，避免被地图场景角色（驾驶员/巡查员）覆盖。
  var maintenanceRoles = CityStewardRole.getCurrentProjectRoles().filter(function (item) {
    return ['project-manager', 'safety-officer'].indexOf(item.id) >= 0;
  });
  if (!['project-manager', 'safety-officer'].includes(role) || !maintenanceRoles.some(function (item) { return item.id === role; })) {
    role = maintenanceRoles.length ? maintenanceRoles[0].id : CityStewardRole.getCurrentRole().id;
  }
  CityStewardRole.setRole(role);
  var actor = role === 'safety-officer' ? {id:'demo-safety',name:'王莉（应急运维员）',phone:'13900139000'} : {id:'demo-manager',name:'陈志远（项目经理）',phone:'13800138000'};
  var project = CityStewardCommon.getCurrentProject();
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]}); }
  function toast(msg) { var el=document.getElementById('toast');clearTimeout(toast.timer);el.classList.remove('actionable');el.textContent=msg;el.classList.add('show');toast.timer=setTimeout(function(){el.classList.remove('show');},2600); }
  // 历史缓存文案迁移：角色与任务类型更名后，已开始任务、已建任务仍按新名称展示。
  function migrateText(value) { if(value&&typeof value==='object')Object.keys(value).forEach(function(k){if(typeof value[k]==='string')value[k]=value[k].replace(/安全员/g,'应急运维员').replace(/今日维护/g,'今日运维').replace(/动态运维/g,'即时运维').replace(/日常维护/g,'周期运维').replace(/动态工单/g,'即时任务').replace(/即时运维工单/g,'即时运维任务').replace(/即时工单/g,'即时任务');else migrateText(value[k]);});return value; }
  function read() { try { return migrateText(JSON.parse(localStorage.getItem(KEY)||'{}')); } catch(e) { throw new Error('无法读取已保存的任务，请检查浏览器存储设置'); } }
  function write(value) { try { localStorage.setItem(KEY,JSON.stringify(value)); } catch(e) { throw new Error('进度保存失败，请检查浏览器存储空间后重试'); } }
  function normalize(task,now) {
    var t=JSON.parse(JSON.stringify(task));now=now||Date.now();
    // 保留旧进度：原“已完成”兼容为已执行且正常，不重置检查记录。
    items(t).forEach(function(x){var a=(t.answers||{})[x.id];if(!a||!isExecutionItem(x))return;if(a.result==='completed'){a.result='normal';a.executionStatus='completed';}else if(!a.executionStatus&&a.result==='normal')a.executionStatus='completed';});
    if (['pending','running','overdue'].includes(t.status) && new Date(t.deadlineAt).getTime() <= now) t.status=t.type==='日例保'&&!t.ownerId?'invalid':'overdue';
    t.statusText=LABELS[t.status];return t;
  }
  // X1-SW 按新版清单区分车辆自检和人工检查；清单版本变化时使用新任务快照，避免旧序号、结果和控车环节串入新清单。
  function structureChanged(source,saved){return !!(saved.type&&saved.type!==source.type||saved.cycle&&saved.cycle!==source.cycle||saved.network&&saved.network!==source.network||saved.plate&&saved.plate!==source.plate||saved.plan&&saved.plan!==source.plan);}
  function get(id) { var saved=read()[id]||{},source=DATA.find(function(t){return t.id===id;})||(saved.workOrderType==='dynamic'?saved:null);if(!source)return null;if(source.generationVersion&&saved.generationVersion!==source.generationVersion)saved={};else if(structureChanged(source,saved))saved={};if(/^M-X1SW-/.test(id)&&saved.checkModelVersion!==CHECK_MODEL_VERSION)saved={};return normalize(Object.assign({},source,saved)); }
  function all() { return DATA.map(function(t){return get(t.id);}).filter(function(t){return t.projectId===project.id&&t.workOrderType!=='dynamic';}); }
  function dynamicAll() { var saved=read(),ids=DATA.filter(function(t){return t.workOrderType==='dynamic';}).map(function(t){return t.id;});Object.keys(saved).forEach(function(id){if(saved[id].workOrderType==='dynamic'&&ids.indexOf(id)<0)ids.push(id);});return ids.map(get).filter(function(t){return t&&t.projectId===project.id&&t.workOrderType==='dynamic';}); }
  // 按车辆获取即时任务：网联编号优先，缺失网联编号的历史任务按车牌兜底，避免同车任务漏取。
  function dynamicForVehicle(network,plate) {
    var net=String(network||'').trim(),car=String(plate||'').trim();
    if(!net&&!car)return [];
    return dynamicAll().filter(function(order){
      if(!order)return false;
      var orderNet=String(order.network||'').trim();
      if(net&&orderNet===net)return true;
      return !orderNet&&!!car&&String(order.plate||'').trim()===car;
    });
  }
  async function createDynamic(input) {
    if(!['project-manager','safety-officer'].includes(role))throw new Error('当前角色无权上报即时运维任务');
    var vehicles=window.MAINTENANCE_LOCATION&&window.MAINTENANCE_LOCATION.vehicles||{},vehicle=vehicles[input.network];
    if(!vehicle||vehicle.projectId!==project.id)throw new Error('请选择当前项目车辆');
    var sourceTaskId=String(input.sourceTaskId||''),sourceItemId=String(input.sourceItemId||'');
    function checkSource(){
      if(!sourceTaskId&&!sourceItemId)return;
      var sourceTask=sourceTaskId&&get(sourceTaskId);
      if(!sourceTask||sourceTask.workOrderType==='dynamic'||sourceTask.projectId!==project.id||sourceTask.network!==input.network||!items(sourceTask).some(function(x){return x.id===sourceItemId;}))throw new Error('来源检查项不存在或不属于当前车辆');
      if(!owns(sourceTask)||!sourceTask.scanned)throw new Error('来源任务不可编辑，请刷新后重试');
      if((dynamicAll()||[]).some(function(order){return String(order.sourceTaskId)===sourceTaskId&&String(order.sourceItemId)===sourceItemId;}))throw new Error('该检查项已上报过即时运维任务，请勿重复上报');
    }
    checkSource();
    var part=String(input.part||'').trim(),description=String(input.description||'').trim(),action=String(input.action||'').trim();
    var level=String(input.level||'normal').trim();
    var orderType=String(input.orderType||'vehicle-ops').trim();
    if(!description)throw new Error('请填写问题描述');
    if(part.length>100||description.length>500)throw new Error('零部件最多100字，问题描述最多500字');
    if(['normal','urgent'].indexOf(level)<0)throw new Error('请选择紧急程度');
    if(!DYNAMIC_TYPES.some(function(item){return item.key===orderType;}))throw new Error('请选择任务类型');
    if(action&&['调整','更换','加注','清理'].indexOf(action)<0)throw new Error('请选择运维动作');
    var deadline=input.deadline||'';
    if(deadline&&(!Number.isFinite(new Date(deadline+':00+08:00').getTime())||new Date(deadline+':00+08:00').getTime()<=Date.now()))throw new Error('截止时间须晚于当前时间');
    var files=Array.isArray(input&&input.files)?input.files:[];
    if(files.length>6)throw new Error('现场材料最多6份');
    var media=[],uploaded=[];
    try{
      for(var i=0;i<files.length;i++){
        var raw=files[i],file=String(raw&&raw.type||'').indexOf('video/')===0?raw:asImage(raw);
        if(!file)throw new Error('请选择图片或视频作为现场材料');
        var mediaKey='dynamic-report-'+Date.now()+'-'+i+'-'+Math.random().toString(36).slice(2);
        await mediaStore('put',mediaKey,file);
        uploaded.push(mediaKey);
        media.push({key:mediaKey,type:file.type||'image/jpeg',name:file.name||'现场材料'});
      }
      var id='DWO-'+Date.now()+'-'+Math.random().toString(36).slice(2,7),at=stamp(),itemId=id+'-item-1';
      var effectiveAction=action||'调整',itemPart=part||'待确认处置项';
      var title=action&&part?action+part:part?'处置'+part:action?action+'待确认部件':'即时运维任务';
      var order={id:id,orderNo:'DY-'+id.slice(4),workOrderType:'dynamic',projectId:project.id,plan:title,type:'即时任务',cycle:'临时',source:'项目内上报',sourceType:'manual',orderType:orderType,orderLevel:level,action:action,network:input.network,plate:vehicle.plate,vehicle:'项目车辆',partName:part||'未填写',description:description,reportedAt:at,reporter:actor.name,generatedAt:at,deadline:deadline.replace('T',' '),deadlineAt:deadline?deadline+':00+08:00':'',status:'pending',ownerId:'',executor:'—',answers:{},attachments:{},repairs:{},materials:[],reportMedia:media,systems:[{name:'即时运维',items:[{id:itemId,sourceNo:1,part:itemPart,name:effectiveAction+itemPart,actionType:effectiveAction,checkMode:'manual',route:'即时运维',standard:'完成处置后确认部件安装和功能正常',tools:[]}]}]};
      if(sourceTaskId){order.sourceTaskId=sourceTaskId;order.sourceItemId=sourceItemId;}
      var job=function(){checkSource();var saved=read();saved[id]=order;write(saved);return order;};
      return navigator.locks?await navigator.locks.request('maintenance-dynamic-create',job):job();
    }catch(error){
      for(var n=0;n<uploaded.length;n++){try{await mediaStore('delete',uploaded[n]);}catch(ignore){}}
      throw error;
    }
  }
  function items(t) { return t.systems.reduce(function(a,s){return a.concat(s.items.map(function(x){return Object.assign({system:s.name},x);}));},[]); }
  function checkMode(x) { return x && (x.checkMode === 'self' || x.checkMode === 'control') ? x.checkMode : 'manual'; }
  function isExecutionItem(x) { return !!(x && x.actionType && x.actionType !== '检查'); }
  function needsWorkEvidence(action) { return action==='更换'; }
  // 清洗、标定只是执行的检查动作：确认动作后直接记录执行结果，不进入作业记录留证流程。
  function isDirectExecution(x) { return !!(x && ['清理','清洗','加注','标定'].indexOf(x.actionType)>-1); }
  function executionLabel(action) { return action==='调整'?'已调整':action==='清理'?'已清理':action==='清洗'?'已清洗':action==='加注'?'已加注':action==='更换'?'已更换':action==='标定'?'已标定':'已执行'; }
  function executionActionLabel(action) { return action==='调整'?'调整':action==='清理'?'清理':action==='清洗'?'清洗':action==='加注'?'加注':action==='更换'?'更换':action==='标定'?'标定':'执行'; }
  function executionPendingLabel(action) { return action==='调整'?'待调整':action==='清理'?'待清理':action==='清洗'?'待清洗':action==='加注'?'待加注':action==='更换'?'待更换':action==='标定'?'待标定':'待执行'; }
  function executionUnableLabel(action) { return action?'无法'+action:'无法执行'; }
  function actionClass(action) { return String(action||'check').replace(/[^\\w\\u4e00-\\u9fa5-]/g,'-'); }
  function workRecord(t,itemId) { var list=(t.workRecords||{})[itemId]||[];return list.length?list[list.length-1]:null; }
  // 批量操作只确认“已执行”，结果层统一默认为正常；执行型项目额外保存执行状态。
  function batchResult(x) { return 'normal'; }
  function needsIndividual(x) { return needsWorkEvidence(x.actionType)||x.batchAllowed===false||x.requiresReview||x.requiresMeasurement||x.requiresMaterialRecord||x.requiresEvidence; }
  function selfCapable(x) { return checkMode(x) === 'self'; }
  function controlCapable(x) { return checkMode(x) === 'control'; }
  function modeLabel(mode) { return mode === 'self' ? '车辆自检' : mode === 'control' ? '控车检查' : '人工检查'; }
  var ZONES = window.MAINTENANCE_ZONE_ORDER || ['车身与感知','电气与舱门','水路与加注口','轮胎与底盘','边刷作业区','滚刷与后仓','功能测试'];
  function zoneOf(x) { return x.route || '其他区域'; }
  function selfResult(t,x) { return (t.selfTest&&t.selfTest.results&&t.selfTest.results[x.id])||null; }
  function latestRecheck(t,x) { var list=(t.selfTest&&t.selfTest.rechecks&&t.selfTest.rechecks[x.id])||[];return list.length?list[list.length-1]:null; }
  function hasRecheckPassed(t,x) { var r=latestRecheck(t,x);return !!(r&&r.result==='normal'); }
  function handledForRecheck(t,x) { return !!(workRecord(t,x.id)||activeRepair(t,x.id)||handling(t,x.id).status==='resolved'); }
  function autoDone(t,x) { var r=selfResult(t,x);return checkMode(x)==='self'&&!!r&&r.result==='normal'&&r.status!=='unreturned'; }
  function zoneList(t) { var status=(t.selfTest&&t.selfTest.status)||'idle';return items(t).filter(function(x){var mode=checkMode(x),sr=selfResult(t,x);if(mode==='control')return false;if(mode==='self'){if(t.answers[x.id]&&t.answers[x.id].result)return false;if(!sr)return status==='failed'||status==='partial';return sr.result!=='normal'||sr.status==='unreturned'||sr.result==='unreturned';}return !autoDone(t,x);}); }
  function zoneItems(t,zone) { return zoneList(t).filter(function(x){return zoneOf(x)===zone;}); }
  function zoneNames(t) { var names=ZONES.slice(),list=zoneList(t);list.forEach(function(x){if(names.indexOf(zoneOf(x))<0)names.push(zoneOf(x));});return names.filter(function(z){return zoneItems(t,z).length>0;}); }
  function humanResult(t,x) { return !!(t.answers[x.id]&&t.answers[x.id].result); }
  function vehicleIssue(t,x) { if(checkMode(x)!=='self')return null;var sr=selfResult(t,x);if(!sr)return 'unreturned';if(sr.status==='unreturned'||sr.result==='unreturned')return 'unreturned';if(sr.result==='abnormal')return 'abnormal';return null; }
  function hasIssueRecord(t,x){var h=(t.issueHandling||{})[x.id];return !!((t.repairs||{})[x.id]||h&&(h.status||(h.history||[]).length));}
  function batchEligible(t,x) { if(humanResult(t,x)||hasIssueRecord(t,x)||needsIndividual(x))return false;if(checkMode(x)!=='manual')return false;return true; }
  function controlItems(t) { return items(t).filter(controlCapable); }
  function controlSummary(t) { var list=controlItems(t),answers=t.answers||{},confirmed=list.filter(function(x){return humanResult(t,x);}),normal=confirmed.filter(function(x){return answers[x.id].result==='normal';}).length,abnormal=confirmed.filter(function(x){return answers[x.id].result==='abnormal';}).length,unknown=confirmed.filter(function(x){return answers[x.id].result==='unknown';}).length,pending=list.length-confirmed.length;return {list:list,total:list.length,confirmed:confirmed.length,normal:normal,abnormal:abnormal,unknown:unknown,pending:pending,status:!list.length?'none':!confirmed.length?'idle':pending?'running':'completed'}; }
  function controlBatchEligible(t,x) { return !humanResult(t,x)&&!hasIssueRecord(t,x)&&!needsIndividual(x); }
  function latestControlBatch(t) { var list=(t.batchConfirmations||[]).filter(function(b){return b.scope==='control'&&b.status==='active';});return list.length?list[list.length-1]:null; }
  function selfSummary(t) { var list=items(t),res=(t.selfTest&&t.selfTest.results)||{},status=(t.selfTest&&t.selfTest.status)||'idle',done=['completed','failed','partial'].indexOf(status)>-1,pure=list.filter(function(x){return checkMode(x)==='self';}),all=pure,returned=all.filter(function(x){return !!res[x.id];}).length,passed=all.filter(function(x){return res[x.id]&&res[x.id].result==='normal'&&res[x.id].status!=='unreturned';}).length,abnormal=all.filter(function(x){return res[x.id]&&res[x.id].result==='abnormal';}).length,unreturned=done?all.filter(function(x){return !res[x.id]||res[x.id].status==='unreturned'||res[x.id].result==='unreturned';}).length:0;return {pure:pure.length,total:all.length,returned:returned,passed:passed,abnormal:abnormal,unreturned:unreturned,status:status}; }
  function zonesUnlocked(t) { var s=selfSummary(t);return !s.total||['completed','failed','partial'].indexOf(s.status)>-1; }
  function flowSummary(t) { var list=items(t),zones=zoneList(t),answers=t.answers||{},self=selfSummary(t),control=controlSummary(t),abnormal=list.filter(function(x){return answers[x.id]&&answers[x.id].result==='abnormal';}).length,done=list.filter(function(x){return (answers[x.id]&&answers[x.id].result)||autoDone(t,x);}).length,zonePending=zones.filter(function(x){return !humanResult(t,x);});return {total:list.length,done:done,pending:list.length-done,abnormal:abnormal,self:self,control:control,zoneTotal:zones.length,zoneDone:zones.length-zonePending.length,zonePending:zonePending.length,batchPending:zonePending.filter(function(x){return batchEligible(t,x);}).length,individualPending:zonePending.filter(function(x){return !batchEligible(t,x);}).length,controlPending:control.pending,zonesUnlocked:zonesUnlocked(t)}; }
  // 人工检查的应检总量：人工项 + 尚未确认的自检未返回项；自检异常已在当前页直接处置，不再转入人工分区。
  function manualDemand(t){var unlocked=zonesUnlocked(t);return items(t).filter(function(x){var mode=checkMode(x);if(mode==='manual')return true;if(mode==='self')return unlocked&&!!vehicleIssue(t,x)&&!(t.answers[x.id]&&t.answers[x.id].result);return false;});}
  function manualSummary(t){var list=manualDemand(t),done=list.filter(function(x){return humanResult(t,x);}).length;return {total:list.length,done:done,pending:list.length-done};}
  function checkSections(t){return (selfSummary(t).total?['self']:[]).concat(controlItems(t).length?['control']:[],manualSummary(t).total?['manual']:[],['summary']);}
  function zoneState(t,zone) { var list=zoneItems(t,zone),answers=t.answers||{},done=list.filter(function(x){return humanResult(t,x);}),abnormal=done.filter(function(x){return answers[x.id].result==='abnormal';}),pending=list.filter(function(x){return !humanResult(t,x);}),batchable=pending.filter(function(x){return batchEligible(t,x);}),individual=pending.filter(function(x){return !batchEligible(t,x);}),vehicleIssues=list.filter(function(x){return !!vehicleIssue(t,x);});return {list:list,total:list.length,done:done.length,abnormal:abnormal.length,pending:pending.length,batchable:batchable,individual:individual,vehicleIssues:vehicleIssues.length}; }
  function issueCounts(t) {
    var answers=t.answers||{},handling=t.issueHandling||{};
    var list=items(t).filter(function(x){return answers[x.id]&&answers[x.id].result==='abnormal';});
    return {done:list.filter(function(x){return handling[x.id]&&handling[x.id].status==='resolved';}).length,total:list.length};
  }
  function finished(t) { return ['completed','late-completed','transferred','terminated','invalid'].includes(t.status); }
  function todayKey() { return new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Shanghai'}); }
  function isDoneToday(t) { return ['completed','late-completed'].includes(t.status)&&(t.completedAt||'').slice(0,10)===todayKey(); }
  function inToday(t) {
    if(t.status==='invalid')return false;
    if(isDoneToday(t))return true;
    if(t.status==='running')return true;
    var date=(t.deadline||'').slice(0,10);
    return !!date&&date<=todayKey();
  }
  function isMineTask(t) {
    if(finished(t))return t.ownerId===actor.id;
    return t.ownerId?t.ownerId===actor.id:true;
  }
  function taskKind(t) {
    if(isDoneToday(t))return 'done';
    if(t.status==='overdue')return 'overdue';
    if(t.status==='running')return 'running';
    return 'pending';
  }
  // 即时任务卡片名称：动作类型-零部件名称；未填写动作时按标题生成规则记为处置，检查项动作仅作为历史数据的补充来源。
  function dynamicActionName(t) {
    if(!t)return '即时运维任务';
    var action=String(t.action||'').trim();
    if(!action&&!('action' in t)){
      var items=t.systems&&t.systems[0]&&t.systems[0].items;
      action=(items&&items[0]&&items[0].actionType)||(t.materials&&t.materials[0]&&t.materials[0].actionType)||'';
      if(!action&&t.title){var match=String(t.title).match(/^(更换|调整|加注|清理|清洗|标定|检查)/);if(match)action=match[1];}
    }
    var part=t.partName&&t.partName!=='未填写'?t.partName:'';
    if(!action&&!part)return t.title||t.plan||'即时运维任务';
    return (action||'处置')+'-'+(part||'待确认部件');
  }
  // 原“AI识别”来源归入车机上报；内部键保留 vehicle-fault 兼容历史缓存。
  function dynamicSourceKey(t) { var key=t&&t.sourceType; return key==='ai'?'vehicle-fault':key; }
  function dynamicSource(t) {
    var key=dynamicSourceKey(t);
    return DYNAMIC_SOURCES.filter(function(item){return item.key===key;})[0]||DYNAMIC_SOURCES[1];
  }
  // 任务等级：紧急/一般；存量缺失或非法值按一般兜底。
  function dynamicLevel(t) { return t && (t.orderLevel === 'urgent' || t.orderLevel === '紧急') ? '紧急' : '一般'; }
  // 任务上报方：人工上报取上报人，车机上报取车辆，补给需求取补给预警系统。
  function dynamicReportParty(t) {
    var reporter=String(t&&t.reporter||'').trim();
    if(reporter&&reporter!=='系统')return reporter;
    var source=dynamicSourceKey(t);
    if(source==='vehicle-fault')return '车辆 '+((t.network||t.plate)||'—');
    if(source==='supply')return '补给预警系统';
    return reporter||'—';
  }
  function dynamicSourceTag(t) {
    var source=dynamicSource(t);
    return '<span class="work-source-tag source-'+source.key+'">'+esc(source.label)+'</span>';
  }
  // 任务类型缺失或非法时按来源兜底：补给需求→补给保障类，车机上报→车辆故障类，人工上报→车辆运维类。
  function dynamicTypeKey(t) {
    var key=t&&t.orderType;
    if(DYNAMIC_TYPES.some(function(item){return item.key===key;}))return key;
    var source=dynamicSourceKey(t);
    if(source==='supply')return 'supply-support';
    if(source==='vehicle-fault')return 'vehicle-fault';
    return 'vehicle-ops';
  }
  function dynamicType(t) {
    var key=dynamicTypeKey(t);
    return DYNAMIC_TYPES.filter(function(item){return item.key===key;})[0];
  }
  function dynamicTypeTag(t) {
    var type=dynamicType(t);
    return '<span class="order-type-tag type-'+type.key+'">'+esc(type.label)+'</span>';
  }
  // 卡片截止时间只保留月日与时分，避免第二行挤压描述和按钮。
  function shortDeadline(value) {
    var text=String(value||'');
    return /^\d{4}-\d{2}-\d{2}/.test(text)?text.slice(5):text;
  }
  function taskTools(t) {
    var seen={},list=[],fallback=window.MAINTENANCE_TOOL_MAP||{};
    (t&&t.systems||[]).forEach(function(s){
      (s.items||[]).forEach(function(x){
        var names=Array.isArray(x.tools)?x.tools:x.tools?[x.tools]:(fallback[x.id]||[]);
        var consumableNames=(x.consumables||[]).map(function(c){return String(c.name||'').trim();});
        names.forEach(function(name){
          var value=String(name==null?'':name).trim();
          if(consumableNames.indexOf(value)>-1)return;
          if(value&&!seen[value]){seen[value]=1;list.push(value);}
        });
      });
    });
    return list;
  }
  function taskMaterials(t) { return window.MaintenanceMaterials ? window.MaintenanceMaterials.taskMaterials(t) : []; }
  function scanUrl(mode,taskId) {
    var loc=params.get('loc');
    return 'maintenance-scan.html?mode='+encodeURIComponent(mode||'vehicle')+(taskId?'&id='+encodeURIComponent(taskId):'')+'&role='+encodeURIComponent(role)+(loc?'&loc='+encodeURIComponent(loc):'')+'&returnUrl='+encodeURIComponent(location.href);
  }
  async function startTask(id,scanInfo) {
    var current=get(id);if(!current)throw new Error('任务不存在');if(current.projectId!==project.id)throw new Error('任务不属于当前项目');
    return transact(id,function(t){
      if(finished(t))throw new Error('任务已结束');
      if(t.ownerId&&t.ownerId!==actor.id)throw new Error('任务已由 '+t.executor+' 开始');
      t.ownerId=actor.id;t.executor=actor.name;t.startedAt=stamp();if(t.status!=='overdue')t.status='running';
      t.scanned=true;t.scannedAt=stamp();t.scanSource=scanInfo&&scanInfo.source||'vehicle';t.scanNetwork=scanInfo&&scanInfo.network||t.network||'';t.scanDistance=scanInfo&&scanInfo.distance!=null?scanInfo.distance:null;t.scanVerifiedAt=scanInfo&&scanInfo.atText||'';
    });
  }
  // 即时运维简化详情：保留扫码开始，完成与报修只处理任务本身，不进入周期运维检查流程。
  function dynamicItemId(t) { var list=items(t);return list.length?list[0].id:''; }
  function dynamicRepair(t) { var itemId=dynamicItemId(t);return itemId&&t.repairs?t.repairs[itemId]||null:null; }
  function assertDynamicOwner(t) {
    if(t.workOrderType!=='dynamic')throw new Error('该操作仅适用于即时运维任务');
    if(finished(t))throw new Error('任务已结束，当前仅支持查看');
    if(!t.ownerId)throw new Error('请先开始任务');
    if(t.ownerId!==actor.id)throw new Error('任务由其他人员执行，当前仅支持查看');
  }
  async function completeDynamic(id,remark) {
    if(!['project-manager','safety-officer'].includes(role))throw new Error('当前角色无权完成即时运维任务');
    return transact(id,function(t){
      assertDynamicOwner(t);
      var at=stamp(),note=String(remark||'').trim();
      if(note.length>200)throw new Error('完成说明最多200字');
      t.status=t.status==='overdue'?'late-completed':'completed';
      t.completedAt=at;t.completedBy=actor.name;t.completionRemark=note;t.savedAt=at;
    });
  }
  async function repairDynamic(id,input) {
    if(!['project-manager','safety-officer'].includes(role))throw new Error('当前角色无权发起报修');
    var description=String(input&&input.description||'').trim(),files=Array.isArray(input&&input.files)?input.files:[],report=input&&input.report;
    if(!report)throw new Error('请完善报修信息');
    if(!description)throw new Error('请填写问题描述');
    if(description.length>500)throw new Error('问题描述最多500字');
    if(files.length>6)throw new Error('现场材料最多6份');
    var media=[],uploaded=[];
    try{
      for(var i=0;i<files.length;i++){
        var picked=files[i],file=String(picked&&picked.type||'').indexOf('video/')===0?picked:asImage(picked);
        if(!file)throw new Error('请选择图片或视频作为现场材料');
        var key=id+'-dynamic-repair-'+Date.now()+'-'+Math.random().toString(36).slice(2);
        await mediaStore('put',key,file);uploaded.push(key);
        media.push({key:key,type:file.type||'image/jpeg',name:file.name||'现场材料'});
      }
      var result=await transact(id,function(t){
        assertDynamicOwner(t);
        var itemId=dynamicItemId(t);if(!itemId)throw new Error('任务处置项不存在');
        var existing=dynamicRepair(t);
        if(existing&&!['cancelled','not-fixed'].includes(existing.status))throw new Error('该任务已有报修单 '+existing.no+'，请勿重复报修');
        t.repairs=t.repairs||{};
        var now=stamp();
        if(report.vehicleNumber!==String(t.network))throw new Error('报修车辆与任务车辆不一致');
        t.repairs[itemId]=Object.assign({no:'BX-'+Date.now(),description:description,createdAt:now,vehicle:t.network,taskId:id,status:'submitted',reporter:actor.name,source:'dynamic',media:media,mediaKeys:media.map(function(f){return f.key;})},report);
        // 维修与救援均只新增报修记录，保留当前任务状态、执行人与完成信息。
        t.savedAt=now;
      });
      RepairReport.remember(report);
      return result;
    }catch(error){
      for(var n=0;n<uploaded.length;n++){try{await mediaStore('delete',uploaded[n]);}catch(ignore){}}
      throw error;
    }
  }
  function owns(t) { return !finished(t)&&t.ownerId===actor.id; }
  function editable(t) { return owns(t)&&t.scanned; }
  function stamp() { return new Date().toLocaleString('sv-SE',{timeZone:'Asia/Shanghai'}).slice(0,16); }
  function locSuffix() { var loc=params.get('loc');return loc?'&loc='+encodeURIComponent(loc):''; }
  function listUrl(group) { return 'maintenance-tasks.html?role='+encodeURIComponent(role)+(group?'&group='+group:'')+locSuffix(); }
  function todayUrl() { return 'maintenance-today.html?role='+encodeURIComponent(role)+locSuffix(); }
  function detailUrl(id) { return 'maintenance-task-detail.html?id='+encodeURIComponent(id)+'&role='+encodeURIComponent(role)+locSuffix(); }
  function icon(name) { var paths={scan:'<path d="M4 8V4h4m8 0h4v4m0 8v4h-4M8 20H4v-4M8 8h8v8H8z"/>',camera:'<path d="M4 7h3l2-2h6l2 2h3v12H4z"/><circle cx="12" cy="13" r="3"/>',video:'<rect x="3" y="6" width="12" height="12" rx="2"/><path d="m15 10 6-3v10l-6-3"/>',check:'<path d="m5 12 4 4L19 6"/>',search:'<circle cx="10.8" cy="10.8" r="6.5"/><path d="m16 16 4.5 4.5"/>',empty:'<path d="M6 3h12l3 4v14H3V7l3-4ZM3 7h18M8 12h8M8 16h5"/>',wrench:'<path d="M14.7 6.3a4 4 0 0 0-5.2 5.2L3 18l3 3 6.5-6.5a4 4 0 0 0 5.2-5.2l-2.6 2.6-2.4-2.4z"/>',locate:'<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2.5"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>',box:'<path d="M3 7l9-4 9 4v10l-9 4-9-4z"/><path d="M3 7l9 4 9-4M12 11v10"/>'};return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">'+paths[name]+'</svg>'; }
  function tag(t) { return '<span class="tag '+t.status+'">'+t.statusText+'</span>'; }
  var ISSUE_LABELS={pending:'未处理',reported:'已报修',resolved:'已恢复正常'};
  function repairStatusLabel(status){return {repaired:'已记录修复结果',cancelled:'已取消','not-fixed':'未修复'}[status]||'已报修';}
  function anomalies(t){return items(t).filter(function(x){return t.answers[x.id]&&t.answers[x.id].result==='abnormal';});}
  function handling(t,itemId){return (t.issueHandling||{})[itemId]||{};}
  function activeRepair(t,itemId){var r=t.repairs[itemId];return r&&!['cancelled','not-fixed'].includes(r.status);}
  function issueStatus(t,itemId){return handling(t,itemId).status==='resolved'?'resolved':activeRepair(t,itemId)?'reported':'pending';}
  // 列表行统一口径：异常项恢复到标准后，行内以单一「异常已恢复」状态展示，与车辆自检行一致。
  function recoveredIssue(t,x){return !!(t.answers[x.id]&&t.answers[x.id].result==='abnormal')&&issueStatus(t,x.id)==='resolved';}
  function canHandle(t){return ['project-manager','safety-officer'].includes(role)&&t.projectId===project.id&&t.scanned&&(t.workOrderType!=='dynamic'||t.ownerId===actor.id&&!finished(t))&&['running','overdue','completed','late-completed'].includes(t.status);}
  function issuesUrl(){return 'maintenance-issues.html?role='+encodeURIComponent(role);}
  // 五类状态机的报修附加标签：存在任意报修单即展示，包含历史、已取消与未修复单据。
  function anyRepair(t,itemId){return !!((t.repairs||{})[itemId]||((t.repairHistory||{})[itemId]||[]).length);}
  function workRecordState(t,x,record){
    var selfCheck=checkMode(x)==='self'&&record.recovered===null;
    return selfCheck?'作业已完成，待单项复检':(record.completion==='completed'?'已完成':'未完成')+(record.recovered===true?' · 已恢复标准':record.recovered===false?' · 未恢复标准':'');
  }
  // 过程记录：作业事实只取 workRecords，处置日志中的“保存作业记录”仅作状态留痕，不重复进入时间线。
  function disposalRecords(t,x){
    var list=[],h=handling(t,x.id),repairs=[].concat((t.repairHistory||{})[x.id]||[],t.repairs[x.id]||[]),workRecords=(t.workRecords||{})[x.id]||[],linkedRepairs=[];
    workRecords.forEach(function(record){
      list.push({kind:'work',at:record.at||'',action:record.action||'',note:record.note||'',media:record.media||[],actor:record.actor||'',record:record});
    });
    (h.history||[]).forEach(function(log){
      if(log.action==='保存作业记录'){
        // 兼容仅有处置日志、未留作业记录的历史数据。
        if(!workRecords.length&&log.measure)list.push({kind:'workLog',at:log.at||'',action:'保存作业记录',measure:log.measure,note:log.note||'',media:log.media||[],actor:log.actor||''});
        return;
      }
      var kind=log.action==='发起报修'?'repair':log.action==='单项复检'?'recheck':'issue';
      var linked=kind==='repair'?repairs.find(function(r){return String(log.note||'').indexOf(r.no+'：')===0;})||(repairs.length===1?repairs[0]:null):null;
      if(linked){if(linkedRepairs.indexOf(linked.no)>-1)return;linkedRepairs.push(linked.no);}
      list.push({kind:kind,at:log.at||'',action:log.action||'',measure:log.measure||'',note:log.note||'',media:log.media||[],actor:log.actor||'',repair:linked});
    });
    repairs.forEach(function(repair){if(linkedRepairs.indexOf(repair.no)<0)list.push({kind:'repair',at:repair.createdAt||'',action:'发起报修',note:repair.description||'',actor:repair.reporter||'',repair:repair});});
    if(!list.length&&(h.note||h.measure))list.push({kind:'issue',at:h.updatedAt||'',action:'处置记录',measure:h.measure||'',note:h.note||'',actor:h.handler||''});
    // 仅展示从当前检查项成功上报的事实，即时任务的后续状态和流程不回流。
    dynamicAll().filter(function(order){return order.sourceTaskId===t.id&&order.sourceItemId===x.id;}).forEach(function(order){
      list.push({kind:'dynamic',at:order.reportedAt||order.generatedAt||'',note:order.description||'',actor:order.reporter||'',order:order});
    });
    // 时间精度为分钟；同一时间内优先展示后追加的记录。
    list.reverse().sort(function(a,b){return String(b.at).localeCompare(String(a.at));});
    return list;
  }
  // 异常最新进展与过程记录条数：任务详情异常处置与周期运维异常项列表共用同一口径。
  function issueProgressData(t,x){
    var records=disposalRecords(t,x),latest=records[0],summary='';
    if(latest){
      if(latest.kind==='work')summary=(latest.action||'维护作业')+' · '+workRecordState(t,x,latest.record);
      else if(latest.kind==='workLog')summary=[latest.measure||'维护作业',latest.note].filter(Boolean).join(' · ');
      else if(latest.kind==='repair')summary=['已发起报修',latest.repair&&latest.repair.no,latest.note].filter(Boolean).join(' · ');
      else if(latest.kind==='dynamic')summary=['已上报即时运维',latest.order&&(latest.order.orderNo||latest.order.id),latest.note].filter(Boolean).join(' · ');
      else summary=[latest.action||'处置记录',latest.measure,latest.note].filter(Boolean).join(' · ');
    }
    return {latest:latest,summary:summary,at:latest&&latest.at||'',count:records.length};
  }
  // ===== 任务转派 / 终止：与巡查任务一致，待开始或进行中任务可操作，提交前必须填写原因 =====
  // 操作记录随任务持久化，详情页据此回显原因、操作人与操作时间。
  function taskActionRecord(t){var r=t&&t.actionRecord;return r&&(r.type==='transfer'||r.type==='terminate')?r:null;}
  async function actionTask(id,type,reason){
    if(['transfer','terminate'].indexOf(type)<0)throw new Error('操作类型不正确');
    var note=String(reason==null?'':reason).trim();
    if(!note)throw new Error('请填写'+(type==='transfer'?'转派':'终止')+'原因');
    if(note.length>200)throw new Error('操作原因最多200字');
    var at=stamp();
    return transact(id,function(t){
      if(finished(t))throw new Error('任务状态已变化，请关闭后重试');
      if(t.ownerId&&t.ownerId!==actor.id)throw new Error('任务由其他人员执行，当前仅支持查看');
      t.status=type==='transfer'?'transferred':'terminated';
      t.statusText=LABELS[t.status];
      t.actionRecord={type:type,reason:note,operator:actor.name,at:at};
      t.actionAt=at;
      if(type==='terminate')t.terminatedAt=at;
    });
  }
  // 原因填写弹窗：屏幕居中、原因必填，交互与巡查任务保持一致。
  function openTaskActionDialog(config){
    closeTaskActionDialog();
    config=config||{};
    var layer=document.createElement('div');
    layer.className='task-op-layer';
    layer.id='taskActionLayer';
    layer.innerHTML='<div class="task-op-overlay" data-op-overlay><form class="task-op-dialog" role="dialog" aria-modal="true" aria-labelledby="taskOpTitle" novalidate>'+
      '<div class="task-op-dialog__title" id="taskOpTitle">'+esc(config.title||'任务操作')+'</div>'+
      (config.desc?'<div class="task-op-dialog__desc">'+esc(config.desc)+'</div>':'')+
      '<div class="task-op-dialog__body">'+
        '<label class="task-op-dialog__label" for="taskOpReason">'+esc(config.label||'操作原因')+'</label>'+
        '<textarea class="task-op-dialog__reason" id="taskOpReason" maxlength="200" placeholder="请输入原因（最多200字）" aria-describedby="taskOpError"></textarea>'+
        '<div class="task-op-dialog__error" id="taskOpError" role="alert"></div>'+
      '</div>'+
      '<div class="task-op-dialog__actions">'+
        '<button type="button" class="task-op-dialog__button task-op-dialog__button--cancel" data-op-cancel>取消</button>'+
        '<button type="submit" class="task-op-dialog__button task-op-dialog__button--'+(config.danger?'danger':'primary')+'" id="taskOpSubmit">提交</button>'+
      '</div></form></div>';
    document.body.appendChild(layer);
    document.body.classList.add('modal-open');
    var form=layer.querySelector('form'),reasonEl=layer.querySelector('#taskOpReason'),errorEl=layer.querySelector('#taskOpError'),submit=layer.querySelector('#taskOpSubmit'),overlay=layer.querySelector('[data-op-overlay]');
    function close(){closeTaskActionDialog();}
    function onKeydown(event){if(event.key==='Escape'){event.preventDefault();close();}}
    layer.__taskOpKeydown=onKeydown;
    overlay.addEventListener('click',function(event){if(event.target===overlay)close();});
    layer.querySelector('[data-op-cancel]').addEventListener('click',close);
    form.addEventListener('submit',function(event){
      event.preventDefault();
      var note=reasonEl.value.trim();
      if(!note){errorEl.textContent='请填写'+(config.label||'操作原因');reasonEl.focus();return;}
      if(note.length>200){errorEl.textContent='操作原因最多200字';reasonEl.focus();return;}
      errorEl.textContent='';
      submit.disabled=true;submit.textContent='提交中…';
      Promise.resolve().then(function(){return config.onSubmit(note);}).then(function(){
        close();
        if(config.successText)toast(config.successText);
      }).catch(function(error){
        submit.disabled=false;submit.textContent='提交';
        errorEl.textContent=error&&error.message?error.message:'提交失败，请重试';
      });
    });
    document.addEventListener('keydown',onKeydown);
    window.setTimeout(function(){reasonEl.focus();},0);
  }
  function closeTaskActionDialog(){
    var layer=document.getElementById('taskActionLayer');
    if(!layer)return;
    if(layer.__taskOpKeydown)document.removeEventListener('keydown',layer.__taskOpKeydown);
    layer.parentNode&&layer.parentNode.removeChild(layer);
    if(!document.querySelector('.overlay'))document.body.classList.remove('modal-open');
  }
  window.MaintenanceTasks={all:all,actionTask:actionTask,taskActionRecord:taskActionRecord,openTaskActionDialog:openTaskActionDialog,dynamicAll:dynamicAll,dynamicForVehicle:dynamicForVehicle,createDynamic:createDynamic,get:get,startTask:startTask,completeDynamic:completeDynamic,repairDynamic:repairDynamic,dynamicRepair:dynamicRepair,mediaStore:mediaStore,anomalies:anomalies,issueCounts:issueCounts,handling:handling,issueStatus:issueStatus,issueProgressData:issueProgressData,canHandle:canHandle,repairReported:anyRepair,actor:actor,role:role,esc:esc,icon:icon,labels:ISSUE_LABELS,key:KEY,detailUrl:detailUrl,todayUrl:todayUrl,scanUrl:scanUrl,todayKey:todayKey,inToday:inToday,isMineTask:isMineTask,taskKind:taskKind,taskTools:taskTools,taskMaterials:taskMaterials,dynamicActionName:dynamicActionName,dynamicSource:dynamicSource,dynamicSourceTag:dynamicSourceTag,dynamicType:dynamicType,dynamicTypeTag:dynamicTypeTag,shortDeadline:shortDeadline};
  function capsule(title,back) { TopCapsule.mount(document.getElementById('capsule'),{title:title,back:back,onExit:back}); }
  // 同源多窗口演示锁。正式系统需要服务端原子领取与权限校验。
  async function transact(id,mutator) {
    var job=function(){var state=read(),task=get(id);if(!task)throw new Error('任务不存在');if(task.projectId!==project.id)throw new Error('任务不属于当前项目');mutator(task);task.checkModelVersion=CHECK_MODEL_VERSION;state[id]=task;write(state);return normalize(task);};
    return navigator.locks ? navigator.locks.request('maintenance-task-'+id,job) : job();
  }
  var dbPromise;
  function db() { if(!dbPromise)dbPromise=new Promise(function(resolve,reject){var r=indexedDB.open('kuwash-maintenance-media',1);r.onupgradeneeded=function(){r.result.createObjectStore('media');};r.onsuccess=function(){resolve(r.result);};r.onerror=function(){reject(new Error('无法保存现场附件'));};});return dbPromise; }
  async function mediaStore(method,key,value) { var database=await db();return new Promise(function(resolve,reject){var tx=database.transaction('media',method==='get'?'readonly':'readwrite'),store=tx.objectStore('media'),req=method==='put'?store.put(value,key):method==='delete'?store.delete(key):store.get(key);tx.oncomplete=function(){resolve(req.result);};tx.onerror=function(){reject(new Error('现场附件保存失败，请重试'));};tx.onabort=function(){reject(new Error('现场附件保存失败，请重试'));};}); }
  function listInit() {
    var current=GROUPS.some(function(g){return g.key===params.get('group');})?params.get('group'):'pending';
    var deadline='all',type='',sheetMode='deadline';
    var DEADLINES=[{value:'today',label:'今天'},{value:'week',label:'近7天'},{value:'all',label:'全部'}];
    var TYPES=['日例保','短维保','中维保','长维保'];
    capsule('周期运维任务',function(){location.href='maintenance-workspace.html?tab=service&role='+encodeURIComponent(role);});
    document.getElementById('scanBtn').addEventListener('click',function(){location.href=scanUrl('vehicle');});
    document.getElementById('stateTabs').innerHTML=GROUPS.map(function(g){return '<button type="button" class="state-tab" data-tab="'+g.key+'" role="tab">'+g.label+'<small id="count-'+g.key+'"></small></button>';}).join('');
    function dateKey(offset){var today=new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Shanghai'}),d=new Date(today+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+offset);return d.toISOString().slice(0,10);}
    function matchDeadline(t){var date=(t.deadline||'').slice(0,10);if(deadline==='all')return true;if(!date)return false;var today=dateKey(0);return deadline==='week'?date>=today&&date<=dateKey(6):date===today;}
    function updateChips(){var option=DEADLINES.find(function(o){return o.value===deadline;})||DEADLINES[0];document.getElementById('deadlineLabel').textContent=option.label;document.getElementById('typeLabel').textContent=type||'全部类型';}
    function openSheet(mode){
      sheetMode=mode;var isDeadline=mode==='deadline';
      document.getElementById('filterTitle').textContent=isDeadline?'选择截止时间':'选择维护类型';
      var options=isDeadline?DEADLINES:[{value:'',label:'全部类型'}].concat(TYPES.map(function(name){return {value:name,label:name};}));
      var selected=isDeadline?deadline:type;
      document.getElementById('filterSheetItems').innerHTML=options.map(function(o){return '<button type="button" class="filter-sheet-item'+(o.value===selected?' active':'')+'" data-value="'+esc(o.value)+'"><span>'+esc(o.label)+'</span><span class="filter-sheet-check">✓</span></button>';}).join('');
      document.getElementById('filterSheet').classList.add('show');
    }
    function closeSheet(){document.getElementById('filterSheet').classList.remove('show');}
    function render() {
      var tasks=all(),group=GROUPS.find(function(g){return g.key===current;});
      var matches=function(t){return (!type||t.type===type)&&matchDeadline(t);};
      GROUPS.forEach(function(g){document.getElementById('count-'+g.key).textContent=' '+tasks.filter(function(t){return g.statuses.includes(t.status)&&matches(t);}).length;});
      document.querySelectorAll('[data-tab]').forEach(function(b){b.classList.toggle('active',b.dataset.tab===current);b.setAttribute('aria-selected',String(b.dataset.tab===current));});
      var shown=tasks.filter(function(t){return group.statuses.includes(t.status)&&matches(t);});document.getElementById('listCount').textContent='共 '+shown.length+' 项任务';
      document.getElementById('taskList').innerHTML=shown.length?shown.map(function(t){var issues=issueCounts(t);return '<a class="task-card" href="'+detailUrl(t.id)+'" data-id="'+t.id+'"><span class="card-heading"><strong class="card-title" title="'+esc(t.network)+' · '+esc(t.plan)+'"><span class="network-id">'+esc(t.network)+'</span><span class="title-sep" aria-hidden="true">·</span><span class="plan-name">'+esc(t.plan)+'</span></strong>'+tag(t)+'</span><span class="card-meta"><span>'+esc(t.type)+'</span><span class="meta-sep" aria-hidden="true">·</span><span class="meta-issues">异常项 '+issues.done+'/'+issues.total+'</span></span>'+(t.status==='completed'||t.status==='late-completed'?'<span class="card-deadline">完成时间 '+esc(t.completedAt||'—')+'</span>':'<span class="card-deadline '+(t.status==='overdue'?'late':'')+'">截止时间 '+esc(t.deadline)+'</span>')+'</a>';}).join(''):'<div class="empty">'+icon('empty')+'<p>暂无符合条件的维护任务</p></div>';
    }
    document.getElementById('stateTabs').addEventListener('click',function(e){var b=e.target.closest('[data-tab]');if(!b)return;current=b.dataset.tab;history.replaceState(null,'',listUrl(current));render();});
    document.getElementById('deadlineChip').addEventListener('click',function(){openSheet('deadline');});
    document.getElementById('typeChip').addEventListener('click',function(){openSheet('type');});
    document.getElementById('filterSheetClose').addEventListener('click',closeSheet);
    document.getElementById('filterSheet').addEventListener('click',function(e){if(e.target===this)closeSheet();});
    document.getElementById('filterSheetItems').addEventListener('click',function(e){var item=e.target.closest('[data-value]');if(!item)return;if(sheetMode==='deadline')deadline=item.dataset.value;else type=item.dataset.value;updateChips();closeSheet();render();});
    document.addEventListener('keydown',function(e){if(e.key==='Escape'&&document.getElementById('filterSheet').classList.contains('show'))closeSheet();});
    window.addEventListener('storage',function(e){if(e.key===KEY)render();});window.addEventListener('pageshow',render);setInterval(render,30000);updateChips();render();
  }
  function detailInit() {
    var id=params.get('id')||DATA[0].id,task=get(id),root=document.getElementById('detailRoot'),bar=document.getElementById('actionBar'),layer=document.getElementById('dialogLayer'),objectUrls=[],lastFocus,dialogCleanup=null,dialogDirtyCheck=null,dialogSubmitting=false;
    var standalone=document.body.dataset.page==='issue-detail',focusItem=params.get('item');
    var activeTab=params.get('tab')==='issues'?'issues':'work',filter='all',query='',tabScroll={work:0,issues:0,info:0},issueFilter='abnormal',verification=null;
    var activeStage='',activeSection='',activeZone='',manualEntered=false,selfFilter='all',controlFilter='all',expanded={self:true,control:true,manual:true,summary:false},selfRunning=false,selfCheckingId='',recheckingId='',pagerAnim='',scrollAfterRender='',stageInitialized=false,suppressUntil=0,swipe={active:false,lock:null,x:0,y:0,card:null,pointerId:null};
    var restoreState=null;
    function stageKey(){return 'kuwash-maintenance-stage-'+id;}
    function saveStage(){try{sessionStorage.setItem(stageKey(),JSON.stringify({stage:activeStage,section:activeSection,zone:activeZone,manualEntered:manualEntered}));}catch(e){}}
    function readStage(){try{var s=JSON.parse(sessionStorage.getItem(stageKey())||'null');if(!s)return;if(['self','manual','summary'].includes(s.stage))activeStage=s.stage;if(['self','control','manual','summary'].includes(s.section))activeSection=s.section;if(s.zone)activeZone=s.zone;manualEntered=!!s.manualEntered;}catch(e){}}
    function firstIncompleteZone(t){var names=zoneNames(t);return names.find(function(z){var zs=zoneState(t,z);return zs.pending>0;})||names[0]||'';}
    function sectionStage(section){return section==='manual'?'manual':section==='summary'?'summary':'self';}
    function resolveStage(t){
      var names=zoneNames(t),unlocked=zonesUnlocked(t),flow=flowSummary(t);
      var sections=checkSections(t);
      if(!activeSection)activeSection=activeStage||sections[0];
      if(sections.indexOf(activeSection)<0)activeSection=sections[0];
      if((activeSection==='control'||activeSection==='manual')&&!unlocked)activeSection='self';
      activeStage=sectionStage(activeSection);
      if(activeStage==='manual'&&names.indexOf(activeZone)<0)activeZone=firstIncompleteZone(t);
      if(flow.zonePending===0&&flow.controlPending===0)expanded.summary=true;
    }
    function setSection(section,zone){
      task=get(id);var self=selfSummary(task),names=zoneNames(task),unlocked=zonesUnlocked(task);
      if((section==='manual'||section==='control')&&!unlocked){toast(self.status==='running'?'车辆自检进行中，请稍候':'请先完成车辆自检');return;}
      if(checkSections(task).indexOf(section)<0)section=checkSections(task)[0];
      activeSection=section;activeStage=sectionStage(section);expanded[section]=true;
      if(zone){activeZone=zone;}else if(section==='manual'){if(names.indexOf(activeZone)<0)activeZone=firstIncompleteZone(task);}
      if(section==='manual')manualEntered=true;
      scrollAfterRender='section:'+section;saveStage();render();
    }
    function setStage(stage,zone){
      if(stage==='summary'){setSection('summary');return;}
      if(stage==='manual'){setSection('manual',zone);return;}
      setSection('self');
    }
    function setZone(zone){setSection('manual',zone);}
    function scrollToStage(){
      var target=activeSection||activeStage||'self';
      var el=root.querySelector('[data-check-section="'+target+'"]');
      if(el)el.scrollIntoView({behavior:'smooth',block:'start'});
    }
    function scrollToPager(){
      var el=root.querySelector('[data-pager-card]');if(el)el.scrollIntoView({behavior:'smooth',block:'start'});
    }
    if(params.get('restore')==='1'){try{var savedReturn=JSON.parse(sessionStorage.getItem('kuwash-material-return-'+id)||'null');if(savedReturn){restoreState=savedReturn;activeTab=['work','issues','info'].includes(savedReturn.tab)?savedReturn.tab:activeTab;filter=['all','pending','abnormal'].includes(savedReturn.filter)?savedReturn.filter:'all';query=String(savedReturn.query||'');if('scrollRestoration' in history)history.scrollRestoration='manual';}sessionStorage.removeItem('kuwash-material-return-'+id);}catch(e){}}
    function readVerification(){return window.MaintenanceScanSession?window.MaintenanceScanSession.readVerification(id):null;}
    function clearVerification(){if(window.MaintenanceScanSession)window.MaintenanceScanSession.clearVerification(id);}
    function vehicleTasksUrl(){var loc=params.get('loc');return 'maintenance-vehicle-tasks.html?network='+encodeURIComponent(params.get('network')||(task&&task.network)||'')+'&role='+encodeURIComponent(role)+(loc?'&loc='+encodeURIComponent(loc):'');}
    function dynamicOrdersUrl(){return 'maintenance-dynamic-orders.html?role='+encodeURIComponent(role);}
    function detailBack(){
      var returnUrl=params.get('returnUrl');
      if(returnUrl){try{var target=new URL(returnUrl,location.href);if(target.origin===location.origin&&/\/maintenance-(today|vehicle-tasks|dynamic-orders)\.html$/.test(target.pathname)){if(target.pathname.endsWith('/maintenance-today.html'))target.searchParams.set('restore','1');return target.href;}}catch(e){}}
      return standalone?issuesUrl():params.get('from')==='today'?todayUrl():task&&task.workOrderType==='dynamic'?dynamicOrdersUrl():params.get('from')==='scan'?vehicleTasksUrl():params.get('from')==='issues'?issuesUrl():listUrl();
    }
    capsule(standalone?'周期运维异常详情':task&&task.workOrderType==='dynamic'?'即时运维任务详情':'周期运维任务详情',function(){location.href=detailBack();});
    if(!task||task.projectId!==project.id){root.innerHTML='<div class="empty">'+icon('empty')+'<p>任务不存在或不属于当前项目</p><a href="'+detailBack()+'">返回任务列表</a></div>';bar.hidden=true;return;}
    function info(k,v){return '<div class="info-row"><span>'+k+'</span><span>'+esc(v||'—')+'</span></div>';}
    // 完成情况：按任务状态取值，未完成或未开始的字段统一显示「—」，不伪造完成时间。
    function completionRows(t){
      var completed=t.status==='completed'||t.status==='late-completed';
      var started=!!(t.startedAt||t.ownerId);
      var completedBy=completed?(t.completedBy||t.executor):(!finished(t)&&started?t.executor:'');
      return [info('完成人',completedBy),info('开始时间',t.startedAt),info('结束时间',completed?t.completedAt:'')];
    }
    function timelineNode(kind,title,meta,detail,badge){
      return '<li class="task-timeline-item is-'+kind+'">'+
        '<span class="task-timeline-dot" aria-hidden="true"></span>'+
        '<div class="task-timeline-body">'+
        '<div class="task-timeline-head"><span class="task-timeline-title">'+esc(title)+'</span>'+(badge||'')+'</div>'+
        (meta?'<p class="task-timeline-meta">'+meta+'</p>':'')+
        (detail||'')+
        '</div></li>';
    }
    // 任务时间线：仅展示任务级已发生节点，按实际发生时间倒序；检查项级作业、报修与即时运维上报由异常处置页签承载。
    function taskTimelineHtml(t){
      var events=[];
      if(t.generatedAt){
        events.push({seq:1,at:t.generatedAt,html:timelineNode('generate','任务生成',esc(t.generatedAt)+' · 系统','<p class="task-timeline-text">维护周期：'+esc(t.cycle||'—')+' · 截止 '+esc(t.deadline||'—')+'</p>')});
      }
      if(t.startedAt){
        var verified=t.scanVerifiedAt?'已核验 · '+t.scanVerifiedAt:(t.scannedAt?'已核验 · '+t.scannedAt:(t.scanned?'已核验':'—'));
        events.push({seq:2,at:t.startedAt,html:timelineNode('execute','任务开始',esc(t.startedAt)+' · '+esc(t.executor||'—'),'<p class="task-timeline-text">车辆核验：'+esc(verified)+'</p>')});
      }
      if(t.completedAt){
        var badge=t.status==='late-completed'?'<span class="task-timeline-badge">逾期完成</span>':'';
        var conclusion=t.conclusion==='usable'?'车辆可用':t.conclusion==='unusable'?'车辆不可用':'—';
        events.push({seq:3,at:t.completedAt,html:timelineNode('end','任务结束',esc(t.completedAt)+' · '+esc(t.completedBy||t.executor||'—'),'<p class="task-timeline-text">车辆使用结论：'+esc(conclusion)+'</p>',badge)});
      }
      var record=taskActionRecord(t);
      if(record){
        events.push({seq:4,at:record.at||'',html:timelineNode('action',record.type==='transfer'?'任务转派':'任务终止',esc(record.at||'—')+' · '+esc(record.operator||'—'),'<p class="task-timeline-text">'+esc(record.reason||'—')+'</p>')});
      }
      events.sort(function(a,b){var byTime=String(b.at).localeCompare(String(a.at));return byTime||(b.seq-a.seq);});
      if(!events.length)return '<p class="task-timeline-empty">暂无任务时间线记录</p>';
      return '<ol class="task-timeline" aria-label="任务事件时间线">'+events.map(function(event){return event.html;}).join('')+'</ol>';
    }
    function assertOwner(t,scan){if(!owns(t))throw new Error(finished(t)?'任务已结束，无法修改':'任务由其他人员执行，当前仅支持查看');if(scan&&!t.scanned)throw new Error('请先扫码确认目标车辆');}
    async function update(fn,scan){task=await transact(id,function(t){assertOwner(t,scan);fn(t);});return task;}
    async function startWithVerification(v){
      await transact(id,function(t){if(finished(t))throw new Error('任务已结束');if(t.ownerId&&t.ownerId!==actor.id)throw new Error('任务已由 '+t.executor+' 开始');t.ownerId=actor.id;t.executor=actor.name;t.startedAt=stamp();if(t.status!=='overdue')t.status='running';t.scanned=true;t.scannedAt=stamp();t.scanSource='task';t.scanNetwork=v.network||'';t.scanDistance=v.distance==null?null:v.distance;t.scanVerifiedAt=v.atText||'';});
      clearVerification();
    }
    function unresolved(t){return anomalies(t).filter(function(x){return issueStatus(t,x.id)!=='resolved';}).length;}
    function assertHandling(t,itemId){
      if(t.workOrderType==='dynamic'&&t.ownerId!==actor.id)throw new Error('任务由其他人员执行，当前仅支持查看');
      if(!canHandle(t))throw new Error('仅当前项目的项目经理、应急运维员可在车辆核验后处理有效任务异常');
      if(!t.answers[itemId]||t.answers[itemId].result!=='abnormal')throw new Error('该检查项已不是异常，请刷新后重试');
      if(issueStatus(t,itemId)==='resolved')throw new Error('该异常已恢复正常，请勿重复处理');
    }
    function logIssue(t,itemId,status,action,note,measure,media){
      t.issueHandling=t.issueHandling||{};var h=t.issueHandling[itemId]||(t.issueHandling[itemId]={history:[]});
      h.status=status;h.updatedAt=stamp();h.handler=actor.name;h.note=note;
      if(measure)h.measure=measure;if(media&&media.length)h.media=media;if(status==='resolved')h.resolvedAt=h.updatedAt;
      (h.history||(h.history=[])).push({action:action,note:note,measure:measure||'',media:media||[],actor:actor.name,at:h.updatedAt});
    }
    async function updateIssue(itemId,fn){task=await transact(id,function(t){
      assertHandling(t,itemId);
      fn(t);
    });return task;}
    function run(action){return Promise.resolve().then(action).catch(function(error){toast(error.message);task=get(id);render();});}
    function toastAction(message,label,onAction) {
      var el=document.getElementById('toast');clearTimeout(toast.timer);el.classList.add('show','actionable');el.innerHTML='<span>'+esc(message)+'</span><button type="button">'+esc(label)+'</button>';
      el.querySelector('button').addEventListener('click',function(){el.classList.remove('show','actionable');el.innerHTML='';clearTimeout(toast.timer);run(onAction);});
      toast.timer=setTimeout(function(){el.classList.remove('show','actionable');el.innerHTML='';},6000);
    }
    async function runBatchButton(button,action){
      if(button.disabled)return;
      button.disabled=true;
      var text=button.textContent;
      button.textContent='处理中…';
      try{await action();}finally{button.disabled=false;button.textContent=text;}
    }
    async function batchConfirmZone(zone) {
      if(!editable(task))throw new Error('请先核验车辆并开始任务');
      task=get(id);
      var eligible=zoneItems(task,zone).filter(function(x){return batchEligible(task,x);});
      if(!eligible.length){var zs0=zoneState(task,zone);throw new Error(zs0.pending?'本区剩余 '+zs0.pending+' 项需逐项处理':'本区暂无可批量确认完成的项目');}
      var confirmedAt=stamp(),batch={id:'B'+Date.now(),zone:zone,itemIds:[],confirmedBy:actor.name,confirmedAt:confirmedAt,status:'active'};
      await update(function(t){
        var fresh=zoneItems(t,zone).filter(function(x){return batchEligible(t,x);});
        if(!fresh.length)throw new Error('本区可确认项已变化，请刷新后重试');
        batch.itemIds=fresh.map(function(x){return x.id;});
        batch.results=fresh.map(function(x){return {itemId:x.id,actionType:x.actionType||'检查',result:batchResult(x)};});
        fresh.forEach(function(x){
          var result=batchResult(x),answer=Object.assign({},t.answers[x.id]||{},{result:result,resultSource:'batch',batchId:batch.id,confirmedBy:actor.name,confirmedAt:confirmedAt});
          if(isExecutionItem(x))answer.executionStatus='completed';
          t.answers[x.id]=answer;
          // 批量完成同样写入过程记录，撤销时按 batchId 一并撤回。
          t.workRecords=t.workRecords||{};
          (t.workRecords[x.id]||(t.workRecords[x.id]=[])).push({action:isExecutionItem(x)?x.actionType:'检查',completion:'completed',note:'批量确认完成',reason:'',media:[],source:'批量确认',actor:actor.name,at:confirmedAt,batchId:batch.id,recovered:null});
        });
        (t.batchConfirmations||(t.batchConfirmations=[])).push(batch);t.savedAt=confirmedAt;
      });
      task=get(id);
      var zs=zoneState(task,zone),extra=zs.individual.length?'，'+zs.individual.length+' 项需逐项处理':'';
      render();toastAction('已批量确认完成 '+batch.itemIds.length+' 项'+extra,'撤销本次',function(){return undoBatch(batch.id);});
    }
    async function quickCompleteExecution(itemId) {
      task=get(id);var x=items(task).find(function(item){return item.id===itemId;});
      if(!x||!isExecutionItem(x))throw new Error('该项目不是执行型维护项');
      if(!isDirectExecution(x))return workForm(itemId);
      await update(function(t){
        var current=items(t).find(function(item){return item.id===itemId;});
        if(hasIssueRecord(t,itemId))throw new Error('该项目已有异常处置记录，请在异常处置中继续处理');
        var at=stamp(),answer=Object.assign({},t.answers[itemId]||{},{result:'normal',executionStatus:'completed',resultSource:'manual',resultAt:at,confirmedBy:actor.name,confirmedAt:at});
        delete answer.batchId;
        t.answers[itemId]=answer;
        t.workRecords=t.workRecords||{};(t.workRecords[itemId]||(t.workRecords[itemId]=[])).push({action:current.actionType,completion:'completed',note:'按维护标准完成作业',reason:'',media:[],source:t.workOrderType==='dynamic'?'即时运维':'周期计划',actor:actor.name,at:at,recovered:null});
        t.savedAt=at;
      },true);
      render();toast(executionLabel(x.actionType)+'，已记录执行结果');
    }
    // 撤销批量完成时同步撤回该批次补写的过程记录。
    function dropBatchRecords(t,batchId){
      Object.keys(t.workRecords||{}).forEach(function(itemId){
        var list=t.workRecords[itemId];if(!list||!list.length)return;
        var kept=list.filter(function(record){return record.batchId!==batchId;});
        if(kept.length)t.workRecords[itemId]=kept;else delete t.workRecords[itemId];
      });
    }
    async function undoBatch(batchId) {
      if(!editable(task))throw new Error('任务当前不可撤销');
      var zone=zoneOfBatch(batchId);
      await update(function(t){
        var batch=(t.batchConfirmations||[]).find(function(b){return b.id===batchId&&b.status==='active';});
        if(!batch)throw new Error('该批次已撤销或不存在');
        batch.itemIds.forEach(function(itemId){var a=t.answers[itemId];if(a&&a.batchId===batchId&&(a.result==='normal'||a.result==='completed'))delete t.answers[itemId];});
        dropBatchRecords(t,batchId);
        batch.status='undone';batch.undoneAt=stamp();batch.undoneBy=actor.name;t.savedAt=batch.undoneAt;
      });
      if(zone){activeZone=zone;activeSection='manual';activeStage='manual';expanded.manual=true;}saveStage();render();toast('已撤销本次批量完成，相关项目恢复待处理');
    }
    function zoneOfBatch(batchId){var b=(task.batchConfirmations||[]).find(function(x){return x.id===batchId;});return b?b.zone:'';}
    async function batchConfirmControl(){
      if(!editable(task))throw new Error('请先核验车辆并开始任务');
      if(!zonesUnlocked(task))throw new Error('请先完成车辆自检');
      task=get(id);
      var eligible=controlItems(task).filter(function(x){return controlBatchEligible(task,x);});
      if(!eligible.length)throw new Error('控车检查项已全部确认');
      var confirmedAt=stamp(),batch={id:'BC'+Date.now(),scope:'control',zone:'',itemIds:[],confirmedBy:actor.name,confirmedAt:confirmedAt,status:'active'};
      await update(function(t){
        var fresh=controlItems(t).filter(function(x){return controlBatchEligible(t,x);});
        if(!fresh.length)throw new Error('控车检查项已变化，请刷新后重试');
        batch.itemIds=fresh.map(function(x){return x.id;});
        fresh.forEach(function(x){
          t.answers[x.id]=Object.assign({},t.answers[x.id]||{},{result:'normal',resultSource:'control-batch',batchId:batch.id,confirmedBy:actor.name,confirmedAt:confirmedAt});
          // 批量完成同样写入过程记录，撤销时按 batchId 一并撤回。
          t.workRecords=t.workRecords||{};
          (t.workRecords[x.id]||(t.workRecords[x.id]=[])).push({action:isExecutionItem(x)?x.actionType:'检查',completion:'completed',note:'批量确认完成',reason:'',media:[],source:'批量确认',actor:actor.name,at:confirmedAt,batchId:batch.id,recovered:null});
        });
        (t.batchConfirmations||(t.batchConfirmations=[])).push(batch);t.savedAt=confirmedAt;
      });
      task=get(id);controlFilter='all';render();
      toastAction('已批量完成控车检查 '+batch.itemIds.length+' 项','撤销本次',function(){return undoControlBatch(batch.id);});
    }
    async function undoControlBatch(batchId){
      if(!editable(task))throw new Error('任务当前不可撤销');
      await update(function(t){
        var batch=(t.batchConfirmations||[]).find(function(b){return b.id===batchId&&b.scope==='control'&&b.status==='active';});
        if(!batch)throw new Error('该批次已撤销或不存在');
        batch.itemIds.forEach(function(itemId){var a=t.answers[itemId];if(a&&a.batchId===batchId&&a.result==='normal')delete t.answers[itemId];});
        dropBatchRecords(t,batchId);
        batch.status='undone';batch.undoneAt=stamp();batch.undoneBy=actor.name;t.savedAt=batch.undoneAt;
      });
      task=get(id);render();toast('已撤销控车批量完成，相关检查项恢复待确认');
    }
    function nextUnchecked(currentId){var list=items(task).filter(function(x){return zoneNames(task).indexOf(zoneOf(x))>-1;}),index=list.findIndex(function(x){return x.id===currentId;}),ordered=list.slice(index+1).concat(list.slice(0,index+1)),next=ordered.find(function(x){return !humanResult(task,x);});if(next){setStage('manual',zoneOf(next));setTimeout(function(){locateItem(next.id);},160);}else if(flowSummary(task).zonePending===0)setStage('summary');else{var z=firstIncompleteZone(task);if(z)setZone(z);}}
    function revoke(){objectUrls.forEach(function(u){URL.revokeObjectURL(u);});objectUrls=[];}
    function updateStickyOffsets(){
      var chrome=root.querySelector('.detail-chrome'),flow=root.querySelector('.check-flow'),zs=root.querySelector('.zone-steps');
      if(!chrome)return;
      var toolsTop=56+chrome.offsetHeight;
      root.style.setProperty('--tools-sticky-top',toolsTop+'px');
      var flowH=flow?flow.offsetHeight:0;
      root.style.setProperty('--zone-sticky-top',(toolsTop+flowH)+'px');
      root.style.setProperty('--pager-scroll-top',(toolsTop+flowH+(zs?zs.offsetHeight+12:12))+'px');
    }
    async function hydrate(scope) {
      var nodes=(scope||root).querySelectorAll('[data-media-key]');
      for(var i=0;i<nodes.length;i++){var node=nodes[i];try{var file=await mediaStore('get',node.dataset.mediaKey);if(!node.isConnected)continue;if(file){var url=URL.createObjectURL(file);objectUrls.push(url);node.src=url;}else{node.parentElement.classList.add('media-missing');node.parentElement.setAttribute('title','附件不可用，请重新拍摄');}}catch(e){node.parentElement.setAttribute('title',e.message);}}
    }
    // 五类状态机：待完成、正常、已完成、待定、异常、异常已恢复。
    // 主状态只由检查结果、执行状态与恢复确认决定；报修单作为独立附加标签。
    function itemState(t,x) {
      var a=t.answers[x.id]||{},mode=checkMode(x),sr=selfResult(t,x),exe=isExecutionItem(x),aux=[];
      var resolved=issueStatus(t,x.id)==='resolved';
      if(mode==='self'){
        var unreturned=!!(sr&&(sr.status==='unreturned'||sr.result==='unreturned'));
        if(unreturned)aux.push('车端未返回');
        if(sr&&sr.result==='abnormal'){
          aux.push('车端异常');
          if(a.result==='normal')return {key:'recovered',label:'异常已恢复',aux:aux};
          if(a.result==='unknown')return {key:'unknown',label:'待定',aux:aux};
          if(hasRecheckPassed(t,x))return {key:'recovered',label:'异常已恢复',aux:aux};
          var rc=latestRecheck(t,x);
          if(rc&&rc.result==='abnormal')aux.push('复检未通过');
          if(rc&&rc.result==='unreturned')aux.push('复检未返回');
          return {key:'abnormal',label:'异常',aux:aux};
        }
        if(unreturned&&!a.result)return {key:'pending',label:'待完成',aux:aux};
        if(sr&&sr.result==='normal'&&!a.result)return {key:'normal',label:'正常',aux:aux};
      }
      if(a.result==='abnormal'){
        if(exe&&a.executionStatus==='unable')return {key:'abnormal',label:'异常',aux:aux};
        if(resolved||hasRecheckPassed(t,x))return {key:'recovered',label:'异常已恢复',aux:aux};
        return {key:'abnormal',label:'异常',aux:aux};
      }
      if(a.result==='unknown')return {key:'unknown',label:'待定',aux:aux};
      if(a.result==='normal'||a.result==='completed'){
        if(exe&&a.executionStatus==='completed')return {key:'completed',label:'已完成',aux:aux};
        return {key:'normal',label:'正常',aux:aux};
      }
      return {key:'pending',label:'待完成',aux:aux};
    }
    function stateAuxHtml(state) {
      return (state.aux||[]).map(function(tag){return '<span class="check-route '+(tag==='车端未返回'?'warn':'danger')+'">'+esc(tag)+'</span>';}).join('');
    }
    function rowState(t,x) { return itemState(t,x); }
    function resultFilter(state) { return state.key; }
    function selfRowState(t,x) { return itemState(t,x); }
    function searchText(x){return [x.part,x.name,x.standard,x.method,x.system,zoneOf(x)].join(' ').toLowerCase();}
    function matchesFilter(t,x){
      var q=query.trim().toLowerCase();if(q&&searchText(x).indexOf(q)<0)return false;
      var a=t.answers[x.id]||{};
      if(filter==='pending')return !a.result;
      if(filter==='abnormal')return a.result==='abnormal'||(!a.result&&vehicleIssue(t,x)==='abnormal');
      return true;
    }
    function filterActive(){return filter!=='all'||!!query.trim();}
    function rowBadges(x,self) {
      var mode=checkMode(x);
      // 检查方式统一以徽标呈现，人工检查同样展示，三类检查项详情保持一致。
      var html='<span class="action-type-badge action-type-'+actionClass(x.actionType)+'">'+esc(x.actionType||'检查')+'</span><span class="check-mode-badge '+mode+'">'+modeLabel(mode)+'</span>';
      if(mode==='self'&&self&&(self.status==='unreturned'||self.result==='unreturned'))html+='<span class="check-route danger">车端未返回</span>';
      return html;
    }
    // 五类状态机下，未处理与恢复状态由主状态表达；仅有报修单时追加「已报修」标签。
    function handlingBadge(t,x) {
      return repairReported(t,x.id)?'<span class="issue-status reported item-handling" aria-label="报修状态：已报修">已报修</span>':'';
    }
    function disposalRecordHtml(t,x,rec){
      var tag='处置记录',cls='',head='',body='';
      if(rec.kind==='work'||rec.kind==='workLog'){
        tag='作业记录';cls='work';
        head=esc(rec.kind==='workLog'?(rec.measure||'维护作业'):(rec.action||'维护作业'));
        if(rec.kind==='work')body+='<p class="disposal-record-state">'+esc(workRecordState(t,x,rec.record))+'</p>';
        if(rec.note)body+='<p>'+esc(rec.note)+'</p>';
        if(rec.kind==='work'&&rec.record.reason)body+='<p>未完成原因：'+esc(rec.record.reason)+'</p>';
        if(rec.kind==='work'&&rec.media.length)body+='<div class="issue-media-list">'+workMediaHtml(rec.media)+'</div>';
      }else if(rec.kind==='repair'||rec.kind==='dynamic'){
        var dynamic=rec.kind==='dynamic',report=dynamic?rec.order:rec.repair;
        tag=dynamic?'即时运维':'故障报修';cls='repair';head=report?esc(dynamic?(report.orderNo||report.id):report.no):esc(rec.action||'报修');
        // 标题已是报修单号，说明中去掉重复的“任务编号：”前缀。
        var repairNote=rec.note||'';
        if(!dynamic&&report&&repairNote.indexOf(report.no+'：')===0)repairNote=repairNote.slice(report.no.length+1);
        if(repairNote)body+='<p>'+esc(repairNote)+'</p>';
        if(report){
          var reportFiles=dynamic?(report.reportMedia||[]):(report.media||(t.attachments[x.id]||[]).filter(function(f){return (report.mediaKeys||[]).indexOf(f.key)>-1;}));
          if(reportFiles.length)body+='<div class="issue-media-list">'+reportFiles.map(function(f,index){var video=(f.type||'').startsWith('video/');return '<button type="button" class="issue-media" data-report-preview="'+esc(f.key)+'" data-report-kind="'+rec.kind+'" data-report-id="'+esc(dynamic?report.id:report.no)+'" aria-label="查看'+tag+'现场'+(video?'视频':'照片')+'">'+icon(video?'video':'camera')+'现场'+(video?'视频':'照片')+' '+(index+1)+'</button>';}).join('')+'</div>';
          body+=dynamic?'<button type="button" class="issue-repair-link" data-view-dynamic="'+esc(report.id)+'" data-source-item="'+esc(x.id)+'">查看即时任务 →</button>':'<button type="button" class="issue-repair-link" data-view-repair="'+esc(report.no)+'">查看报修单 →</button>';
        }
      }else{
        tag=rec.kind==='recheck'?'复检记录':'处置记录';cls=rec.kind==='recheck'?'recheck':'';
        head=esc(rec.action||'处置记录')+(rec.measure?' · '+esc(rec.measure):'');
        if(rec.note)body+='<p>'+esc(rec.note)+'</p>';
      }
      return '<li class="disposal-record '+cls+'"><div class="disposal-record-head"><span class="disposal-tag '+cls+'">'+tag+'</span><strong>'+head+'</strong><small>'+esc(rec.actor||'—')+(rec.at?' · '+esc(rec.at):'')+'</small></div>'+body+'</li>';
    }
    function disposalTimelineHtml(t,x,compact){
      var records=disposalRecords(t,x),disposal=issueDisposalMedia(t,x.id),html='<section class="disposal-records"><div class="disposal-records-head"><b>过程记录（'+records.length+'）</b></div>';
      function timeline(list){return '<ol class="issue-timeline disposal-timeline" data-issue="'+esc(x.id)+'">'+list.map(function(rec){return disposalRecordHtml(t,x,rec);}).join('')+'</ol>';}
      if(records.length){
        html+=timeline(compact?records.slice(0,3):records);
        if(compact&&records.length>3)html+='<details class="disposal-more"><summary>展开其余过程记录（'+(records.length-3)+'）</summary>'+timeline(records.slice(3))+'</details>';
      }else html+='<div class="disposal-empty">尚无过程记录，填写作业记录、发起报修或上报即时运维后将在这里展示。</div>';
      if(disposal)html+='<div class="field-label">处置材料</div><div class="issue-media-list">'+disposal+'</div>';
      return html+'</section>';
    }
    function issueProgressHtml(t,x){
      var p=issueProgressData(t,x);
      return '<div class="issue-progress">'+(p.latest?'<p class="issue-progress-summary"><span>最新进展：</span>'+esc(p.summary)+'</p>'+(p.at?'<time class="issue-progress-time">'+esc(p.at)+'</time>':''):'<p class="issue-progress-empty">暂无处置记录</p>')+'<button type="button" class="issue-detail-link" data-open-item="'+esc(x.id)+'" aria-label="查看'+esc(x.name)+'详情，过程记录'+p.count+'条"><span>过程记录 '+p.count+' 条</span><span>查看详情 <span aria-hidden="true">›</span></span></button></div>';
    }
    function renderAbnormalBlock(t,x,a,can,readOnly) {
      var files=t.attachments[x.id]||[],html='<div class="abnormal-form">';
      // 过程记录紧接检查结果；检查说明与现场材料在记录之后补充展示。
      html+=disposalTimelineHtml(t,x);
      if(a.remark)html+='<div class="read-result"><p>检查说明：'+esc(a.remark)+'</p></div>';
      if(files.length)html+='<div class="field-label">现场材料</div><div class="media-grid">'+files.map(function(f,n){var video=(f.type||'').startsWith('video/');return '<div class="media-tile"><button type="button" class="media-open" data-preview="'+n+'" aria-label="查看现场材料">'+(video?'<video muted playsinline preload="metadata" data-media-key="'+esc(f.key)+'"></video>':'<img alt="现场图片" data-media-key="'+esc(f.key)+'">')+'</button></div>';}).join('')+'</div>';
      return html+'</div>';
    }
    function canRecheck(t,x){
      if(recheckingId||selfRunning||selfCheckingId===x.id)return false;
      if(!editable(t)||checkMode(x)!=='self')return false;
      var sr=selfResult(t,x),a=t.answers[x.id]||{};
      if(!sr||sr.result!=='abnormal'||a.result!=='abnormal')return false;
      if(hasRecheckPassed(t,x)||!handledForRecheck(t,x))return false;
      return true;
    }
    function showRecheckHistory(itemId){
      task=get(id);var x=items(task).find(function(item){return item.id===itemId;}),list=((task.selfTest&&task.selfTest.rechecks&&task.selfTest.rechecks[itemId])||[]).slice().reverse();
      if(!list.length){toast('暂无复检记录');return;}
      openDialog('复检记录','<p>'+esc(x.part)+' · '+esc(x.name)+'</p><ol class="issue-timeline">'+list.map(function(r){var label=r.result==='normal'?'复检通过':r.result==='abnormal'?'复检未通过':'复检未返回';return '<li><strong>'+label+'</strong>'+(r.testedAt?'<p>'+esc(r.testedAt)+'</p>':'')+'<small>操作人：'+esc(r.actor||'—')+'</small></li>';}).join('')+'</ol>');
    }
    function assertRecheck(t,itemId){
      if(!editable(t))throw new Error(finished(t)?'任务已结束，无法复检':'请先核验车辆并开始任务');
      if(selfRunning)throw new Error('车辆自检正在进行，请稍候');
      if(selfCheckingId===itemId)throw new Error('检查项检测中，请稍候');
      var x=items(t).find(function(item){return item.id===itemId;});
      if(!x)throw new Error('检查项不存在');
      if(checkMode(x)!=='self')throw new Error('仅车辆自检项支持单项复检');
      var sr=selfResult(t,x),a=t.answers[itemId]||{};
      if(!sr||sr.result!=='abnormal'||a.result!=='abnormal')throw new Error('当前检查项不是车端异常，无需复检');
      if(!handledForRecheck(t,x))throw new Error('请先填写作业记录或发起报修后再复检');
      if(hasRecheckPassed(t,x))throw new Error('该检查项已复检通过');
    }
    async function runSelfRecheck(itemId){
      task=get(id);var x=items(task).find(function(item){return item.id===itemId;});
      if(!x)throw new Error('检查项不存在');
      if(!canRecheck(task,x))throw new Error(finished(task)?'任务已结束，无法复检':'请先完成处置并确认车辆已核验');
      recheckingId=itemId;patchSelfRow(task,x);
      var button=layer.querySelector('[data-self-recheck="'+itemId+'"]');if(button){button.disabled=true;button.textContent='复检中…';}
      try{
        await new Promise(function(resolve){setTimeout(resolve,900);});
        var mode=params.get('recheck')||'pass',result=mode==='fail'?'abnormal':mode==='unreturned'?'unreturned':'normal';
        await transact(id,function(t){
          assertRecheck(t,itemId);
          var at=stamp(),record={result:result,status:result==='unreturned'?'unreturned':'returned',testedAt:at,actor:actor.name,source:'vehicle-demo'};
          t.selfTest=t.selfTest||{};t.selfTest.rechecks=t.selfTest.rechecks||{};
          (t.selfTest.rechecks[itemId]||(t.selfTest.rechecks[itemId]=[])).push(record);
          if(result==='normal'){
            logIssue(t,itemId,'resolved','单项复检','车端单项复检通过，异常已恢复正常','',[]);
            if(activeRepair(t,itemId)){t.repairs[itemId].status='repaired';t.repairs[itemId].outcome='车端单项复检通过，异常已恢复正常';t.repairs[itemId].updatedAt=at;}
          }else if(result==='abnormal'){
            logIssue(t,itemId,activeRepair(t,itemId)?'reported':'pending','单项复检','车端单项复检未通过，异常仍未恢复','',[]);
          }
          t.savedAt=at;
        });
        recheckingId='';task=get(id);render();openSelfItemSheet(itemId);
        toast(result==='normal'?'复检通过，异常已恢复正常':result==='abnormal'?'复检未通过，异常仍未恢复':'车端复检未返回，请稍后重试');
      }catch(e){recheckingId='';task=get(id);render();try{openSelfItemSheet(itemId);}catch(ignore){}throw e;}
    }
    function latestBatch(t,zone) { var list=(t.batchConfirmations||[]).filter(function(b){return b.zone===zone&&b.status==='active';});return list.length?list[list.length-1]:null; }
    function selfRowStatusClass(key) {
      if(key==='passed'||key==='normal'||key==='recovered')return 'normal';
      if(key==='abnormal'||key==='unreturned')return 'abnormal';
      if(key==='checking')return 'checking';
      if(key==='unknown'||key==='confirm')return 'unknown';
      return '';
    }
    function renderSelfRow(t,x) {
      var state=itemState(t,x);
      return '<li class="pager-row pager-row-'+state.key+'" data-self-item="'+x.id+'"><div class="pager-row-line"><button type="button" class="pager-row-main" data-self-detail-item="'+x.id+'" aria-label="'+esc(x.system+'，'+x.part+' '+x.name+'，'+state.label)+'"><span class="pager-row-copy"><span class="pager-row-part">'+esc(x.system)+' · '+esc(x.part)+'</span><span class="pager-row-title"><b>'+esc(x.name)+'</b><span class="item-status '+state.key+'">'+esc(state.label)+'</span>'+stateAuxHtml(state)+handlingBadge(t,x)+'</span><p class="pager-row-standard">'+esc(x.standard||'—')+'</p></span></button></div></li>';
    }
    function selfVisibleItems(t) {
      var list=items(t).filter(selfCapable);
      if(selfFilter==='issue')return list.filter(function(x){var s=itemState(t,x);return s.key==='abnormal'||s.key==='recovered'||s.aux.indexOf('车端未返回')>-1;});
      if(selfFilter==='passed')return list.filter(function(x){var k=itemState(t,x).key;return k==='normal'||k==='completed';});
      return list;
    }
    function renderSelfFilter(t) {
      var s=selfSummary(t);if(s.status==='idle'||s.status==='running')return '';
      var filters=[['all','全部 '+s.total],['issue','异常/未返回 '+(s.abnormal+s.unreturned)],['passed','已正常 '+s.passed]];
      return '<div class="self-filter" role="group" aria-label="筛选自检项">'+filters.map(function(f){return '<button type="button" data-self-filter="'+f[0]+'" class="'+(selfFilter===f[0]?'active':'')+'" aria-pressed="'+String(selfFilter===f[0])+'">'+f[1]+'</button>';}).join('')+'</div>';
    }
    function renderSelfCard(t) {
      var s=selfSummary(t);if(!s.total)return '';
      var rows=selfVisibleItems(t).map(function(x){return renderSelfRow(t,x);}).join('');
      if(!rows)rows='<li class="self-row-empty">当前筛选无自检项</li>';
      return renderSelfFilter(t)+'<ul class="self-check-list" aria-live="polite">'+rows+'</ul>';
    }
    function renderFlowSteps(t) {
      var s=selfSummary(t),c=controlSummary(t),m=manualSummary(t),unlocked=zonesUnlocked(t),summaryDone=finished(t),allDone=checksFinished(t);
      var selfDone=['completed','failed','partial'].indexOf(s.status)>-1;
      var selfSub=!s.total?'无自检项':s.status==='running'?'自检中 '+s.returned+'/'+s.total:s.status==='idle'?'未开始':'已返回 '+s.returned+'/'+s.total;
      var controlSub=!unlocked?'待自检解锁':!c.total?'无控车项':c.pending===0?'已完成 '+c.total+'/'+c.total:'已确认 '+c.confirmed+'/'+c.total;
      var manualSub=!unlocked?'待自检解锁':!m.total?'无需人工':m.pending===0?'已完成 '+m.total+'/'+m.total:'已确认 '+m.done+'/'+m.total;
      var summarySub=summaryDone?'已提交':allDone?'待提交':'待完成';
      function step(section,index,label,sub,done,locked){return '<button type="button" class="check-flow-step '+(activeSection===section?'active':'')+' '+(done?'done':'')+' '+(locked?'locked':'')+'" data-section="'+section+'" aria-disabled="'+String(locked)+'" aria-current="'+(activeSection===section?'step':'false')+'"><span class="check-flow-index">'+(done?'✓':index)+'</span><span class="check-flow-copy"><b>'+label+'</b><small>'+esc(sub)+'</small></span></button>';}
      var meta={self:['车辆自检',selfSub,selfDone,false],control:['控车检查',controlSub,c.pending===0,!unlocked],manual:['人工检查',manualSub,m.pending===0,!unlocked],summary:['检查汇总',summarySub,summaryDone,false]};
      var steps=checkSections(t).map(function(section,i){var data=meta[section];return step(section,i+1,data[0],data[1],data[2],data[3]);}).join('');
      return '<div class="check-flow check-flow-four" role="group" aria-label="检查阶段">'+steps+'</div>';
    }
    function zoneStepClass(t,zone){
      var zs=zoneState(t,zone),cls=zs.abnormal?'danger':zs.pending===0?'done':zs.done?'running':'pending';
      if(activeSection==='manual'&&zone===activeZone)cls+=' current';
      if(filterActive()){var has=zs.list.some(function(x){return matchesFilter(t,x);});cls+=has?' match':' dim';}
      return cls;
    }
    function renderZoneSteps(t) {
      var names=zoneNames(t),flow=flowSummary(t);
      var segs=names.map(function(zone,i){var state=zoneState(t,zone);return '<button type="button" class="zone-step-seg '+zoneStepClass(t,zone)+'" data-zone-step="'+esc(zone)+'" aria-label="第'+(i+1)+'分区 '+esc(zone)+'，已确认 '+state.done+'/'+state.total+'"'+(activeSection==='manual'&&zone===activeZone?' aria-current="true"':'')+'><i></i></button>';}).join('');
      var filters=[['all','全部 '+flow.zoneTotal],['pending','待完成 '+flow.zonePending],['abnormal','异常 '+flow.abnormal]];
      var chips='<div class="zone-filter" role="group" aria-label="筛选检查项">'+filters.map(function(f){return '<button type="button" data-filter-option="'+f[0]+'" class="'+(filter===f[0]?'active':'')+'" aria-pressed="'+String(filter===f[0])+'">'+f[1]+'</button>';}).join('')+'</div>';
      return '<div class="zone-steps"><div class="zone-step-track" role="tablist" aria-label="现场分区">'+segs+'</div><div class="zone-step-tools">'+chips+'<button type="button" class="zone-tool'+(query.trim()?' active':'')+'" data-open-filter aria-label="搜索检查项">'+icon('search')+'</button></div></div>';
    }
    function controlRowState(t,x){return itemState(t,x);}
    function controlVisibleItems(t){
      var list=controlItems(t);
      if(controlFilter==='pending')return list.filter(function(x){return itemState(t,x).key==='pending';});
      if(controlFilter==='normal')return list.filter(function(x){var k=itemState(t,x).key;return k==='normal'||k==='completed';});
      if(controlFilter==='abnormal')return list.filter(function(x){var k=itemState(t,x).key;return k==='abnormal'||k==='recovered';});
      return list;
    }
    function renderControlFilter(t){
      var c=controlSummary(t),filters=[['all','全部 '+c.total],['pending','待完成 '+c.pending],['normal','正常 '+c.normal],['abnormal','异常 '+c.abnormal]];
      return '<div class="control-filter" role="group" aria-label="筛选控车检查项">'+filters.map(function(f){return '<button type="button" data-control-filter="'+f[0]+'" class="'+(controlFilter===f[0]?'active':'')+'" aria-pressed="'+String(controlFilter===f[0])+'">'+f[1]+'</button>';}).join('')+'</div>';
    }
    function renderControlRow(t,x,can,readOnly){
      var state=itemState(t,x);
      var actions=!readOnly&&can&&state.key==='pending'?'<button type="button" class="pager-row-action" data-result="normal">正常</button><button type="button" class="pager-row-action" data-result="abnormal">异常</button>':'';
      return '<article class="pager-row pager-row-'+state.key+'" data-item="'+x.id+'"><div class="pager-row-line"><button type="button" class="pager-row-main" data-open-control="'+x.id+'" aria-label="'+esc(x.system+'，'+x.part+' '+x.name+'，'+state.label)+'"><span class="pager-row-copy"><span class="pager-row-part">'+esc(x.system)+' · '+esc(x.part)+'</span><span class="pager-row-title"><b>'+esc(x.name)+'</b><span class="item-status '+state.key+'">'+esc(state.label)+'</span>'+stateAuxHtml(state)+handlingBadge(t,x)+'</span><p class="pager-row-standard">'+esc(x.standard||'—')+'</p></span></button><span class="pager-row-actions">'+actions+'</span></div></article>';
    }
    function renderControlCard(t,can,readOnly){
      var visible=controlVisibleItems(t),rec=latestControlBatch(t);
      var rows=visible.length?visible.map(function(x){return renderControlRow(t,x,can,readOnly);}).join(''):'<div class="control-empty">'+(controlFilter==='all'?'暂无控车检查项':'当前筛选无控车检查项')+'</div>';
      var batch=rec?'<div class="zone-batch-record control-batch"><span>'+esc(rec.confirmedAt)+' 已批量完成 '+rec.itemIds.length+' 项</span>'+(editable(t)?'<button type="button" data-undo-control="'+esc(rec.id)+'">撤销</button>':'')+'</div>':'';
      return renderControlFilter(t)+'<div class="control-list">'+rows+'</div>'+batch;
    }
    function renderPagerRow(t,x,can,readOnly) {
      var a=t.answers[x.id]||{},state=itemState(t,x);
      var stateBadge='<span class="item-status '+state.key+'">'+esc(state.label)+'</span>';
      var actions='';
      if(!readOnly&&can){
        if(isExecutionItem(x)){
          if(!a.result)actions=isDirectExecution(x)?'<button type="button" class="pager-row-action direct" data-execution-quick="'+x.id+'">'+executionActionLabel(x.actionType)+'</button>':'<button type="button" class="pager-row-action" data-work-open="'+x.id+'">'+executionActionLabel(x.actionType)+'</button>';
        }else if(!a.result||a.result==='unknown')actions='<button type="button" class="pager-row-action" data-result="normal">正常</button><button type="button" class="pager-row-action" data-result="abnormal">异常</button>';
      }
      return '<article class="pager-row pager-row-'+state.key+'" data-item="'+x.id+'" data-result-state="'+state.key+'" data-search="'+esc(searchText(x))+'"><div class="pager-row-line"><button type="button" class="pager-row-main" data-open-item="'+x.id+'" aria-label="'+esc(x.system+'，'+x.part+' '+x.name+'，'+state.label)+'"><span class="pager-row-copy"><span class="pager-row-part">'+esc(x.system)+' · '+esc(x.part)+'</span><span class="pager-row-title"><b>'+esc(x.name)+'</b>'+stateBadge+stateAuxHtml(state)+handlingBadge(t,x)+'</span><p class="pager-row-standard">'+esc(x.standard||'—')+'</p></span></button><span class="pager-row-actions">'+actions+'</span></div></article>';
    }
    function nextMatchZone(t,from){
      var names=zoneNames(t),start=names.indexOf(from);
      for(var i=0;i<names.length;i++){var z=names[(start+i+1)%names.length];if(z!==from&&zoneItems(t,z).some(function(x){return matchesFilter(t,x);}))return z;}
      return '';
    }
    function renderPager(t,can,readOnly) {
      var names=zoneNames(t);if(!names.length)return '';
      var zone=activeZone||names[0],idx=names.indexOf(zone);if(idx<0){zone=names[0];idx=0;activeZone=zone;}
      var zs=zoneState(t,zone),visible=zs.list.filter(function(x){return matchesFilter(t,x);}),rec=latestBatch(t,zone),pct=zs.total?Math.round(zs.done/zs.total*100):0;
      var cls=zs.abnormal?'danger':zs.pending===0?'done':zs.done?'running':'pending',label=zs.abnormal?'异常 '+zs.abnormal:zs.pending===0?'已完成':zs.done?'进行中':'待检查';
      var rows=visible.length?visible.map(function(x){return renderPagerRow(t,x,can,readOnly);}).join(''):'<div class="pager-empty">'+icon('empty')+'<p>'+(filterActive()?'本区没有符合条件的检查项':'本区暂无可检查项')+'</p>'+(filterActive()?'<button type="button" data-open-filter>调整筛选</button>'+(nextMatchZone(t,zone)?'<button type="button" data-next-match-zone>下一匹配分区</button>':''):'')+'</div>';
      var batch=rec?'<div class="zone-batch-record pager-batch"><span>'+esc(rec.confirmedAt)+' 已批量确认完成 '+rec.itemIds.length+' 项</span>'+(editable(t)?'<button type="button" data-undo-batch="'+esc(rec.id)+'">撤销</button>':'')+'</div>':'';
      var directBatch=zs.batchable.filter(isDirectExecution).length,checkBatch=zs.batchable.length-directBatch;
      var hint=zs.individual.length?'<span class="pager-hint danger">'+zs.individual.length+' 项需逐项处理</span>':zs.batchable.length?'<span class="pager-hint">可直接完成 '+zs.batchable.length+' 项'+(directBatch?' · 执行动作 '+directBatch:'')+(checkBatch?' · 检查 '+checkBatch:'')+'</span>':'<span class="pager-hint done">本区已完成</span>';
      return '<section class="zone-pager'+(pagerAnim?' pager-enter-'+pagerAnim:'')+'" data-pager-card data-zone="'+esc(zone)+'" style="touch-action:pan-y"><header class="zone-pager-head"><div class="zone-pager-heading"><span class="zone-pager-index">'+String(idx+1).padStart(2,'0')+' / '+String(names.length).padStart(2,'0')+'</span><h2>'+esc(zone)+'</h2></div><span class="zone-state '+cls+'">'+label+'</span></header><div class="zone-pager-progress" aria-hidden="true"><i style="width:'+pct+'%"></i></div><div class="zone-pager-meta"><span>已确认 <b>'+zs.done+'</b>/'+zs.total+'</span><span>待确认 '+zs.pending+'</span>'+(zs.abnormal?'<span class="danger">异常 '+zs.abnormal+'</span>':'')+hint+'</div>'+batch+'<div class="zone-pager-list">'+rows+'</div></section>';
    }
    function renderSummary(t,can,readOnly) {
      var flow=flowSummary(t),list=items(t),answers=t.answers||{},
        normal=list.filter(function(x){return (answers[x.id]&&(answers[x.id].result==='normal'||answers[x.id].result==='completed'))||autoDone(t,x);}).length,
        abnormal=list.filter(function(x){return answers[x.id]&&answers[x.id].result==='abnormal';}).length,
        unknown=list.filter(function(x){return answers[x.id]&&answers[x.id].result==='unknown';}).length,
        pending=list.filter(function(x){return !humanResult(t,x)&&!autoDone(t,x);}).length,
        reviewMissing=list.filter(function(x){return vehicleIssue(t,x)==='abnormal'&&answers[x.id]&&answers[x.id].result==='normal'&&!String(answers[x.id].reviewNote||'').trim();}).length;
      var todoItems=list.filter(function(x){return (!humanResult(t,x)&&!autoDone(t,x))||(answers[x.id]&&answers[x.id].result==='unknown');}),todoCount=todoItems.length;
      var zoneRows=zoneNames(t).map(function(zone,i){var zs=zoneState(t,zone);return '<button type="button" class="summary-zone" data-go-zone="'+esc(zone)+'"><span class="summary-zone-index">'+String(i+1).padStart(2,'0')+'</span><span class="summary-zone-name">'+esc(zone)+'</span><span class="summary-zone-count">完成 <b>'+zs.done+'</b>/'+zs.total+'</span><span class="summary-zone-abnormal'+(zs.abnormal?' has-abnormal':'')+'">异常 '+zs.abnormal+'</span></button>';}).join('');
      // 汇总页仅保留待完成项：未完成或待定的检查项复用人工检查卡片，点击打开检查项详情。
      var todoRows=todoItems.map(function(x){return renderPagerRow(t,x,false,readOnly);}).join('');
      var alerts='';if(pending)alerts+='<div class="summary-alert">还有 '+pending+' 项未完成，请继续检查。</div>';if(unknown)alerts+='<div class="summary-alert">还有 '+unknown+' 项待定，请改判为正常或异常后再提交。</div>';if(reviewMissing)alerts+='<div class="summary-alert danger">'+reviewMissing+' 项车端异常已人工确认正常，需补充复核说明。</div>';
      var conclusion=readOnly||finished(t)?'<div class="read-result"><b>'+(t.conclusion==='usable'?'车辆可用':t.conclusion==='unusable'?'车辆不可用':'未填写')+'</b></div>':'<div class="answer-buttons" role="group" aria-label="车辆使用结论"><button type="button" data-conclusion="usable" aria-pressed="'+String(t.conclusion==='usable')+'" class="'+(t.conclusion==='usable'?'selected':'')+'" '+(!can?'disabled':'')+'>车辆可用</button><button type="button" data-conclusion="unusable" aria-pressed="'+String(t.conclusion==='unusable')+'" class="abnormal '+(t.conclusion==='unusable'?'selected':'')+'" '+(!can?'disabled':'')+'>车辆不可用</button></div>';
      return '<section class="summary-card" data-summary><div class="summary-stats"><div><b>'+flow.total+'</b><span>应检项</span></div><div><b class="ok">'+normal+'</b><span>正常</span></div><div><b class="danger">'+abnormal+'</b><span>异常</span></div><div><b>'+unknown+'</b><span>待定</span></div></div>'+alerts+'</section><section class="summary-section"><div class="summary-section-head"><h2>分区进度</h2></div><div class="summary-zones">'+zoneRows+'</div></section><section class="summary-section"><div class="summary-section-head"><h2>待完成项</h2><span>'+todoCount+' 项</span></div>'+(todoRows?'<div class="summary-todo-list">'+todoRows+'</div>':'<div class="summary-empty">'+icon('check')+'<p>本次检查无待完成项</p></div>')+'</section><section class="summary-section summary-conclusion" id="conclusion" data-summary-conclusion><div class="summary-section-head"><h2>车辆使用结论</h2><span>提交前必填</span></div><p class="summary-conclusion-hint">请结合车辆自检、人工检查和异常处置情况判断。</p>'+conclusion+'</section>';
    }
    function sectionCard(key,title,body){
      return '<section class="check-section is-open" data-check-section="'+key+'" aria-label="'+esc(title)+'"><div class="check-section-body" id="check-section-'+key+'">'+body+'</div></section>';
    }
    function selfSectionMeta(t){
      var s=selfSummary(t);
      if(!s.total)return {state:'pending',label:'无自检项',sub:'本任务无车端自检'};
      if(s.status==='running')return {state:'running',label:'自检中',sub:'车端自动回传 · 已完成 '+s.returned+'/'+s.total};
      if(s.status==='idle')return {state:'pending',label:'待开始',sub:'车端自动回传 · 共 '+s.total+' 项'};
      if(s.status==='failed')return {state:'danger',label:'已完成 · 未返回',sub:'自检 '+s.returned+'/'+s.total+' · 未返回 '+s.unreturned+' 项待确认'};
      if(s.status==='partial')return {state:'danger',label:'已完成 · 异常',sub:'自检 '+s.returned+'/'+s.total+' · 异常 '+s.abnormal+' 项待处置'};
      return {state:'done',label:'已完成',sub:'车端结果已回传 · 正常 '+s.passed+'/'+s.total};
    }
    function controlSectionMeta(t){
      var c=controlSummary(t);
      if(!c.total)return {state:'pending',label:'无控车项',sub:'本任务无控车检查项'};
      if(!zonesUnlocked(t))return {state:'locked',label:'未解锁',sub:'完成车辆自检后解锁'};
      if(c.status==='idle')return {state:'pending',label:'待确认',sub:'线下控车确认 · 共 '+c.total+' 项'};
      if(c.status==='running')return {state:'running',label:'进行中',sub:'已确认 '+c.confirmed+'/'+c.total+(c.abnormal?' · 异常 '+c.abnormal:'')};
      return {state:'done',label:'已完成',sub:'已确认 '+c.confirmed+'/'+c.total+(c.abnormal?' · 异常 '+c.abnormal:'')};
    }
    function manualSectionMeta(t){
      var m=manualSummary(t),flow=flowSummary(t);
      if(!zonesUnlocked(t))return {state:'locked',label:'未解锁',sub:'完成车辆自检后解锁'};
      if(!m.total)return {state:'pending',label:'无需人工检查',sub:'本任务无人工检查项'};
      if(!m.pending)return {state:'done',label:'已完成',sub:'人工检查 '+m.done+'/'+m.total};
      return {state:m.done?'running':'pending',label:m.done?'进行中':'待检查',sub:'已确认 '+m.done+'/'+m.total+(flow.abnormal?' · 异常 '+flow.abnormal:'')};
    }
    function summarySectionMeta(t){
      var flow=flowSummary(t),done=checksFinished(t);
      return finished(t)?{state:'done',label:'已提交',sub:'检查记录已归档'}:{state:done?'running':'pending',label:done?'待提交':'待完成',sub:'待确认 '+(flow.zonePending+flow.controlPending)+' 项'};
    }
    function renderSelfActions(t){
      if(!editable(t))return '';
      var s=selfSummary(t),label;
      if(s.status==='idle')label='开始车辆自检';
      else if(s.status==='running')label=selfRunning?'车辆自检中…':'继续自检';
      else label='重新自检';
      return '<button type="button" class="primary section-primary" data-run-selftest '+(selfRunning?'disabled':'')+'>'+label+'</button>';
    }
    function renderControlActions(t){
      if(!editable(t)||!zonesUnlocked(t))return '';
      var c=controlSummary(t);
      if(!c.pending)return '<button type="button" class="primary section-primary" data-continue-checks>继续未完成检查</button>';
      return '<button type="button" class="primary section-primary" data-batch-control aria-label="批量确认控车检查 '+c.pending+' 项">批量确认 '+c.pending+' 项</button>';
    }
    function renderManualActions(t){
      if(!editable(t)||!zonesUnlocked(t))return '';
      var zs=zoneState(t,activeZone),flow=flowSummary(t);
      if(!flow.zonePending)return '<button type="button" class="primary section-primary" data-continue-checks>继续未完成检查</button>';
      if(zs.pending===0)return '<button type="button" class="primary section-primary" data-next-incomplete>下一未完成分区</button>';
      if(zs.batchable.length){var direct=zs.batchable.filter(isDirectExecution).length,check=zs.batchable.length-direct,detail=(direct?'执行 '+direct:'')+(direct&&check?' · ':'')+(check?'检查 '+check:'');return '<button type="button" class="primary section-primary" data-batch-zone="'+esc(activeZone)+'" aria-label="批量完成可执行项目 '+zs.batchable.length+' 项'+(detail?'，'+detail:'')+'">批量完成 '+zs.batchable.length+' 项</button>';}
      return '<button type="button" class="primary section-primary" data-focus-individual>逐项确认（'+zs.individual.length+' 项）</button>';
    }
    function renderSummaryActions(t){
      if(!editable(t))return '';
      return checksFinished(t)?'<button type="button" class="primary section-primary" data-submit>完成检查</button>':'<button type="button" class="primary section-primary" data-continue-checks>继续未完成检查</button>';
    }
    function checksFinished(t){
      return zonesUnlocked(t)&&flowSummary(t).pending===0&&!items(t).some(function(x){var a=t.answers[x.id]||{};return a.result==='unknown'||isExecutionItem(x)&&needsWorkEvidence(x.actionType)&&a.executionStatus==='completed'&&!workRecord(t,x.id);});
    }
    function renderStageAction(t){
      if(activeTab!=='work')return '';
      if(checksFinished(t))return activeSection==='summary'?renderSummaryActions(t):'<button type="button" class="primary section-primary" data-stage="summary">查看检查汇总</button>';
      if(activeSection==='self')return renderSelfActions(t);
      if(activeSection==='control')return renderControlActions(t);
      if(activeSection==='manual')return renderManualActions(t);
      return renderSummaryActions(t);
    }
    function renderActiveSection(t,can,readOnly){
      var section=activeSection||'self',unlocked=zonesUnlocked(t);
      if(section==='control'){
        var controlBody=unlocked?renderControlCard(t,can,readOnly):'<div class="section-locked">'+icon('wrench')+'<p>车辆自检完成后解锁控车检查</p><small>完成自检后，可线下控车逐项确认。</small></div>';
        return sectionCard('control','控车检查',controlBody);
      }
      if(section==='manual'){
        var manual=manualSummary(t);
        var manualBody=!unlocked?'<div class="section-locked">'+icon('wrench')+'<p>车辆自检完成后解锁人工检查</p><small>自检异常或未返回项将转入人工检查分区。</small></div>':
          (zoneNames(t).length?renderZoneSteps(t)+'<section class="check-list" aria-label="人工检查项">'+renderPager(t,can,readOnly)+'</section>':'<div class="section-locked">'+(manual.total?'人工检查已全部完成，可在检查汇总中查看结果':'本任务暂无需人工检查的检查项')+'</div>');
        return sectionCard('manual','人工检查',manualBody);
      }
      if(section==='summary'){
        return sectionCard('summary','检查汇总',renderSummary(t,can,readOnly));
      }
      return sectionCard('self','车辆自检',renderSelfCard(t)||'<div class="section-locked">本任务无车端自检项</div>');
    }
    function issueMedia(t,itemId){
      return (t.attachments[itemId]||[]).map(function(f,n){return '<button type="button" class="issue-media" data-issue-preview="'+n+'" aria-label="查看异常现场材料">'+icon(f.type.startsWith('video/')?'video':'camera')+'现场'+(f.type.startsWith('video/')?'视频':'照片')+' '+(n+1)+'</button>';}).join('');
    }
    function issueDisposalMedia(t,itemId){
      if(((t.workRecords||{})[itemId]||[]).length)return '';
      return (handling(t,itemId).media||[]).map(function(f,n){var video=(f.type||'').startsWith('video/');return '<button type="button" class="issue-media" data-disposal-preview="'+n+'" aria-label="查看处置材料">'+icon(video?'video':'camera')+'处置'+(video?'视频':'照片')+' '+(n+1)+'</button>';}).join('');
    }
    function renderIssues(){
      var list=anomalies(task),can=canHandle(task);
      var filters=[['all','全部'],['abnormal','异常'],['reported','已报修'],['recovered','异常已恢复']];
      var filterLabel=(filters.find(function(f){return f[0]===issueFilter;})||['','全部'])[1];
      // 五类状态机下「已报修」是附加标签，可独立筛选；异常与异常已恢复按主状态筛选。
      function matchesIssue(x,key){
        if(key==='all')return true;
        if(key==='reported')return repairReported(task,x.id);
        return itemState(task,x).key===key;
      }
      var shown=list.filter(function(x){return standalone?x.id===focusItem:matchesIssue(x,issueFilter);});
      return (task.status==='invalid'&&list.length?'<div class="work-notice">任务已失效，仅支持查看异常记录。</div>':'')+
        (standalone?'':'<div class="issue-filters" role="group" aria-label="筛选异常状态">'+filters.map(function(f){var count=list.filter(function(x){return matchesIssue(x,f[0]);}).length;return '<button type="button" data-issue-filter="'+f[0]+'" class="'+(issueFilter===f[0]?'active':'')+'" aria-pressed="'+String(issueFilter===f[0])+'">'+f[1]+' '+count+'</button>';}).join('')+'</div>')+'<div class="issue-list">'+
        (shown.length?shown.map(function(x){var a=task.answers[x.id],state=itemState(task,x);
          return '<article class="issue-card'+(standalone?'':' issue-card-compact')+'" data-issue="'+x.id+'"><div class="issue-item-head"><span class="pager-row-part">'+esc(x.system)+' · '+esc(x.part)+'</span><div class="pager-row-title"><b>'+esc(x.name)+'</b><span class="item-status '+state.key+'">'+esc(state.label)+'</span>'+stateAuxHtml(state)+handlingBadge(task,x)+'</div>'+(standalone?'<p class="pager-row-standard">'+esc(x.standard||'—')+'</p>':'')+'</div>'+(String(a.remark||'').trim()?'<p class="issue-description">'+(standalone?'':'异常：')+esc(a.remark)+'</p>':'')+(standalone?'<div class="issue-media-list">'+issueMedia(task,x.id)+'</div>'+disposalTimelineHtml(task,x):issueProgressHtml(task,x))+
            (can&&state.key!=='recovered'?'<div class="issue-card-actions">'+(!repairReported(task,x.id)?'<button type="button" class="issue-action" data-issue-repair>发起报修</button>':'')+'<button type="button" class="issue-action emphasis" data-issue-resolve>填写作业记录</button></div>':'')+'</article>';
        }).join(''):'<div class="issue-empty">'+icon(list.length?'check':'empty')+'<h3>'+(list.length?(issueFilter==='all'?'暂无异常':'暂无'+filterLabel+'异常'):'本次检查暂无异常')+'</h3><p>'+(list.length?'可切换“全部”查看完整异常记录。':'在维护项目中标记异常后，将自动汇总到这里。')+'</p></div>')+'</div>';
    }
    // 更多操作：待开始与进行中任务均可转派或终止，菜单在操作栏上方展开。
    function taskMoreHtml(){
      return '<div class="action-more">'+
        '<button type="button" class="action-more__btn" data-task-more aria-label="更多任务操作" aria-haspopup="menu" aria-expanded="false" title="更多操作">'+
          '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>'+
        '</button>'+
        '<div class="action-more__menu" data-task-more-menu role="menu" hidden>'+
          '<button type="button" role="menuitem" data-task-action="transfer">转派任务</button>'+
          '<button type="button" role="menuitem" data-task-action="terminate">终止任务</button>'+
        '</div></div>';
    }
    function taskActionNote(t){
      var record=taskActionRecord(t);
      if(t.status==='transferred')return '任务已转派'+(record&&record.at?' · '+record.at:'')+'，记录已归档';
      if(t.status==='terminated')return '任务已终止'+(record&&record.at?' · '+record.at:'')+'，记录已归档';
      return '';
    }
    function openTaskAction(type){
      var isTransfer=type==='transfer';
      openTaskActionDialog({
        title:isTransfer?'转派任务':'终止任务',
        desc:isTransfer?'提交后任务将转派给其他运维人员，当前任务不再由本人执行。':'提交后任务将终止，终止操作不可恢复，请确认原因填写准确。',
        label:isTransfer?'转派原因':'终止原因',
        danger:!isTransfer,
        successText:isTransfer?'任务已转派':'任务已终止',
        onSubmit:function(reason){
          return actionTask(id,type,reason).then(function(){
            selfRunning=false;selfCheckingId='';task=get(id);verification=readVerification();render();
          });
        }
      });
    }
    function closeTaskMoreMenu(){
      bar.querySelectorAll('[data-task-more-menu]').forEach(function(menu){menu.hidden=true;});
      bar.querySelectorAll('[data-task-more]').forEach(function(button){button.setAttribute('aria-expanded','false');});
    }
    function toggleTaskMoreMenu(button){
      var more=button.closest('.action-more'),menu=more&&more.querySelector('[data-task-more-menu]');
      if(!menu)return;
      var open=menu.hidden;
      closeTaskMoreMenu();
      if(open){menu.hidden=false;button.setAttribute('aria-expanded','true');}
    }
    function renderBar(){
      if(activeTab==='issues'){bar.innerHTML='<div class="readonly-note">'+(canHandle(task)?'更换完成后须上传 1 张作业图片':'当前仅支持查看异常处置记录')+'</div>';}
      else if(finished(task)||task.ownerId&&task.ownerId!==actor.id){
        bar.innerHTML='<div class="readonly-note">'+(finished(task)?(task.status==='invalid'?'日例保未在有效期内开始，任务已失效，无法开始':taskActionNote(task)||('检查记录已归档'+(unresolved(task)?' · '+unresolved(task)+' 项异常未解决':''))):'由 '+esc(task.executor)+' 执行，当前仅支持查看')+'</div>';
      }
      else if(!task.ownerId){
        if(verification)bar.innerHTML='<div class="action-hint">车辆核验通过'+(verification.distance!=null?' · 距您 '+verification.distance+' 米':'')+'</div><div class="action-buttons">'+taskMoreHtml()+'<button class="primary" type="button" data-start>开始任务</button></div>';
        else bar.innerHTML='<div class="action-hint">点击开始任务，扫码核验车辆后开始</div><div class="action-buttons">'+taskMoreHtml()+'<button class="primary" type="button" data-start>开始任务</button></div>';
      }
      else {
        var can=editable(task);
        if(!can){
          if(verification)bar.innerHTML='<div class="action-hint">车辆核验通过'+(verification.distance!=null?' · 距您 '+verification.distance+' 米':'')+'</div><div class="action-buttons">'+taskMoreHtml()+'<button class="secondary" type="button" data-save>保存进度</button><button class="primary" type="button" data-scan-confirm>确认车辆核验</button></div>';
          else bar.innerHTML='<div class="action-hint">核验目标车辆后可填写检查结果</div><div class="action-buttons">'+taskMoreHtml()+'<button class="secondary" type="button" data-save>保存进度</button><button class="primary" type="button" data-scan>扫码确认车辆</button></div>';
          return;
        }
        var action=renderStageAction(task);
        bar.innerHTML='<div class="bar-main-row">'+taskMoreHtml()+'<button class="secondary'+(action?' bar-back':' bar-main')+'" type="button" data-save>保存进度</button>'+action+'</div>';
      }
    }
    // 车辆实时位置与物料入口：置于顶部车辆概要区右侧；工具清单统一在物料清单中查看。
    function prepActions(){
      var tools=taskTools(task),module=window.MaintenanceMaterials,materials=module?taskMaterials(task):[],items='';
      if(task.network)items+='<button type="button" class="identity-action" data-task-location aria-label="查看车辆实时位置">'+icon('locate')+'</button>';
      if(materials.length){
        var summary=module.summarize(materials);
        items+='<button type="button" class="identity-action identity-action-material" data-task-materials aria-label="查看本任务所需物料清单，共 '+summary.count+' 项">'+icon('box')+'<span class="identity-action-badge" aria-hidden="true">'+summary.count+'</span></button>';
      }else if(tools.length&&module){
        items+='<span class="identity-action identity-action-empty" role="img" aria-label="本任务无需领用物料">'+icon('box')+'</span>';
      }
      if(!items)return '';
      return '<div class="identity-actions" role="group" aria-label="车辆快捷入口">'+items+'</div>';
    }
    function showLocation(){
      task=get(id);
      if(!task.network){toast('车辆编号缺失，无法查看实时位置');return;}
      if(!window.MaintenanceVehicleLocation){toast('车辆实时位置暂不可用');return;}
      window.MaintenanceVehicleLocation.open(task.network,task.plate||'');
    }
    function openMaterials(){
      try{sessionStorage.setItem('kuwash-material-return-'+id,JSON.stringify({tab:activeTab,filter:filter,query:query,scrollY:window.scrollY}));}catch(e){}
      location.href='maintenance-materials.html?scope=task&id='+encodeURIComponent(id)+'&role='+encodeURIComponent(role)+locSuffix()+'&return='+encodeURIComponent(location.href);
    }
    function render() {
      var scrollY=window.scrollY;
      task=get(id);verification=readVerification();revoke();
      if(standalone){
        var issue=anomalies(task).find(function(x){return x.id===focusItem;});
        if(!issue){root.innerHTML='<div class="empty">'+icon('empty')+'<p>异常项不存在或已纠正为正常</p><a href="'+issuesUrl()+'">返回异常列表</a></div>';bar.hidden=true;return;}
        var answer=task.answers[focusItem],latest=handling(task,focusItem);
        root.innerHTML='<section class="detail-section"><h2 class="detail-section-title">'+esc(task.network)+' · '+esc(task.plate)+'</h2><div class="info-list">'+info('车型',task.vehicle)+info('维护类型 / 周期',task.type+' / '+task.cycle)+info('上报人',answer.reportedBy||task.executor)+info('上报时间',answer.reportedAt)+info('检查执行人',task.executor)+info('最近处置人',latest.handler)+info('最近处置时间',latest.updatedAt)+'</div></section>'+renderIssues()+'<section class="detail-section"><h2 class="detail-section-title">来源任务</h2><a class="source-task" href="'+detailUrl(id)+'&tab=issues&from=issues">'+esc(task.plan)+'<span>'+esc(id)+' · '+esc(task.statusText)+' →</span></a></section>';
        bar.innerHTML='<div class="readonly-note">'+(issueStatus(task,focusItem)==='resolved'?'异常已恢复正常，处置记录已保留':canHandle(task)?'项目经理、应急运维员均可填写作业记录':'当前任务仅支持查看异常记录')+'</div>';bar.hidden=false;
        window.scrollTo({top:scrollY,behavior:'instant'});return;
      }
      if(!stageInitialized){readStage();stageInitialized=true;}
      resolveStage(task);
      var checks=items(task),done=checks.filter(function(x){return !!(task.answers[x.id]&&task.answers[x.id].result);}).length;
      var other=task.ownerId&&task.ownerId!==actor.id,can=editable(task),abnormal=checks.filter(function(x){return task.answers[x.id]&&task.answers[x.id].result==='abnormal';}).length;
      var incomplete=checks.filter(function(x){var a=task.answers[x.id]||{};return a.result==='abnormal'&&!(task.attachments[x.id]||[]).length;}).length;
      var readOnly=finished(task)||other;
      var actionRecord=taskActionRecord(task);
      var actionInfo=actionRecord?info(actionRecord.type==='transfer'?'转派原因':'终止原因',actionRecord.reason)+info('操作人',actionRecord.operator)+info('操作时间',actionRecord.at):'';
      var statusNote=task.status==='invalid'?'日例保未在有效期内开始，任务已失效，仅支持查看。':task.status==='transferred'?'任务已转派，仅支持查看。':task.status==='terminated'?'任务已终止，仅支持查看。':other&&!finished(task)?esc(task.executor)+' 正在执行，您当前仅支持查看。':'';
      root.innerHTML='<div class="detail-chrome"><section class="vehicle-identity" aria-label="任务概要"><div class="identity-main"><div class="identity-meta"><span class="identity-network">'+esc(task.network)+'</span><span class="identity-divider" aria-hidden="true">·</span><span class="identity-type">'+esc(task.type)+'</span><span class="identity-divider" aria-hidden="true">·</span><span class="identity-cycle">'+esc(task.cycle)+'</span><span class="identity-divider" aria-hidden="true">·</span>'+tag(task)+'</div><p class="identity-plan">'+esc(task.plan)+'</p></div>'+prepActions()+'</section><div class="detail-tabs" role="tablist" aria-label="任务详情内容"><button type="button" id="workTab" role="tab" data-detail-tab="work" aria-controls="workPanel" aria-selected="'+String(activeTab==='work')+'" tabindex="'+(activeTab==='work'?'0':'-1')+'">维护项目 <span>'+checks.length+'</span></button><button type="button" id="issuesTab" role="tab" data-detail-tab="issues" aria-controls="issuesPanel" aria-selected="'+String(activeTab==='issues')+'" tabindex="'+(activeTab==='issues'?'0':'-1')+'">异常处置 <span class="issue-tab-count">'+unresolved(task)+'</span></button><button type="button" id="infoTab" role="tab" data-detail-tab="info" aria-controls="infoPanel" aria-selected="'+String(activeTab==='info')+'" tabindex="'+(activeTab==='info'?'0':'-1')+'">任务信息</button></div></div>'+
        '<div id="workPanel" class="work-panel" role="tabpanel" aria-labelledby="workTab" '+(activeTab==='work'?'':'hidden')+'>'+
        (statusNote?'<div class="work-notice warning">'+statusNote+'</div>':'')+
        renderFlowSteps(task)+renderActiveSection(task,can,readOnly)+
        '</div>'+
        '<div id="issuesPanel" class="issues-panel" role="tabpanel" aria-labelledby="issuesTab" '+(activeTab==='issues'?'':'hidden')+'>'+renderIssues()+'</div>'+
        '<div id="infoPanel" class="info-panel" role="tabpanel" aria-labelledby="infoTab" '+(activeTab==='info'?'':'hidden')+'><section class="detail-section" aria-label="任务信息"><h2 class="detail-section-title">任务信息</h2><div class="info-list">'+info('任务编号',task.id)+actionInfo+info('维护周期',task.cycle)+info('截止时间',task.deadline)+info('生成时间',task.generatedAt)+info('车辆网联编号',task.network)+info('车牌号',task.plate)+info('车型',task.vehicle)+'</div></section><section class="detail-section" aria-label="完成情况"><h2 class="detail-section-title">完成情况</h2><div class="info-list">'+completionRows(task).join('')+'</div></section><section class="detail-section" aria-label="任务时间线"><h2 class="detail-section-title">任务时间线</h2>'+taskTimelineHtml(task)+'</section></div>';
      if(task.workOrderType==='dynamic') {
        var orderInfo='<section class="detail-section" aria-label="即时任务信息"><h2 class="detail-section-title">即时任务信息</h2><div class="info-list">'+info('车辆编号',task.network||'未记录')+info('车牌号',task.plate||'未记录')+info('零部件',task.partName||'未填写')+info('问题描述',task.description||'未填写')+info('任务等级',dynamicLevel(task))+info('截止日期',task.deadline||'未设置')+info('任务来源',dynamicSource(task).label)+info('任务编号',task.orderNo||task.id)+info('任务上报方',dynamicReportParty(task))+info('任务提交时间',task.reportedAt||'—')+'</div></section>';
        var infoPanel=root.querySelector('#infoPanel');if(infoPanel)infoPanel.insertAdjacentHTML('afterbegin',orderInfo);
        var identity=root.querySelector('.identity-plan');if(identity)identity.insertAdjacentHTML('afterend','<p class="field-hint">'+esc(task.orderNo||task.id)+' · 项目内处置</p>');
      }
      renderBar();
      updateStickyOffsets();
      window.scrollTo({top:scrollY,behavior:'instant'});
      if(scrollAfterRender){var target=scrollAfterRender;scrollAfterRender='';setTimeout(function(){
        if(target.indexOf('section:')===0){var key=target.slice(8),el=root.querySelector('[data-check-section="'+key+'"]');if(el)el.scrollIntoView({behavior:'smooth',block:'start'});}
        else if(target==='stage')scrollToStage();else scrollToPager();
      },80);}
      if(pagerAnim)setTimeout(function(){pagerAnim='';},300);
      hydrate();
      if(restoreState){var restoreY=restoreState.scrollY||0;restoreState=null;setTimeout(function(){window.scrollTo(0,restoreY);},120);}
    }
    function setTab(tab,restore){
      if(activeTab===tab)return;tabScroll[activeTab]=window.scrollY;activeTab=tab;
      root.querySelectorAll('[data-detail-tab]').forEach(function(b){var selected=b.dataset.detailTab===tab;b.setAttribute('aria-selected',String(selected));b.tabIndex=selected?0:-1;});
      document.getElementById('workPanel').hidden=tab!=='work';document.getElementById('infoPanel').hidden=tab!=='info';document.getElementById('issuesPanel').hidden=tab!=='issues';
      if(tab==='issues'){task=get(id);document.getElementById('issuesPanel').innerHTML=renderIssues();}
      renderBar();if(tab==='work')updateStickyOffsets();window.scrollTo({top:restore===false?0:tabScroll[tab],behavior:'instant'});
    }
    function patchSelfRow(t,x){
      var row=root.querySelector('[data-self-item="'+x.id+'"]');if(!row)return;
      var tmp=document.createElement('div');tmp.innerHTML=renderSelfRow(t,x);
      if(tmp.firstElementChild)row.parentNode.replaceChild(tmp.firstElementChild,row);
    }
    async function startSelfTest(){
      task=get(id);var s=selfSummary(task);
      if(s.status==='running'){await runSelfTest(true);return;}
      if(s.status==='idle'||!s.returned){await runSelfTest(false);return;}
      openDialog('重新自检','将重新获取车端结果。人工已确认的结果会保留，车端异常项将记录为异常待处置，未返回项需人工确认；已完成的单项复检记录将清空，需以本次车端结果为准。','重新自检',async function(){closeDialog();await runSelfTest(false);});
    }
    async function runSelfTest(resume){
      task=get(id);
      if(!editable(task))throw new Error('请先核验车辆并开始任务');
      if(selfRunning)throw new Error('车辆自检正在进行，请稍候');
      var all=items(task).filter(selfCapable);if(!all.length){toast('当前任务没有车端自检项');return;}
      var existing=resume?(task.selfTest&&task.selfTest.results)||{}:{};
      var pending=all.filter(function(x){return !existing[x.id];});
      if(!pending.length){toast('车辆自检已完成');return;}
      selfRunning=true;selfCheckingId='';activeSection='self';activeStage='self';expanded.self=true;
      await update(function(t){t.selfTest=t.selfTest||{};if(!resume){t.selfTest.results={};t.selfTest.rechecks={};}t.selfTest.status='running';t.selfTest.startedAt=t.selfTest.startedAt||stamp();t.selfTest.testedAt='';});
      scrollAfterRender='section:self';saveStage();render();
      // 默认自检固定生成 1 条车端异常用于演示异常路径；?selftest=pass 全部正常，fail 为 1 异常 + 1 未返回，partial 为 1 未返回。
      var failMode=params.get('selftest')||'';
      for(var i=0;i<pending.length;i++){
        var x=pending[i];selfCheckingId=x.id;patchSelfRow(task,x);
        await new Promise(function(resolve){setTimeout(resolve,110);});
        var abn=failMode!=='partial'&&failMode!=='pass'&&i===Math.min(4,pending.length-1);
        var miss=failMode==='fail'&&i===Math.min(7,pending.length-1)||failMode==='partial'&&i===Math.min(2,pending.length-1);
        var at=stamp(),result=miss?{result:'unreturned',status:'unreturned',source:'vehicle-demo',testedAt:at}:{result:abn?'abnormal':'normal',status:'returned',source:'vehicle-demo',testedAt:at};
        await update(function(t){
          t.selfTest=t.selfTest||{};t.selfTest.results=t.selfTest.results||{};t.selfTest.results[x.id]=result;
          if(checkMode(x)==='self'){
            if(result.result==='normal')t.answers[x.id]={result:'normal',resultSource:'vehicle',resultAt:at};
            else if(result.result==='abnormal')t.answers[x.id]={result:'abnormal',resultSource:'vehicle',resultAt:at,reportedBy:actor.name,reportedAt:at};
            else if(t.answers[x.id]&&t.answers[x.id].resultSource==='vehicle')delete t.answers[x.id];
          }
          t.savedAt=at;
        });
        task=get(id);selfCheckingId='';patchSelfRow(task,x);
      }
      await update(function(t){
        var results=t.selfTest.results||{},list=items(t).filter(selfCapable),unreturned=list.filter(function(x){return !results[x.id]||results[x.id].status==='unreturned'||results[x.id].result==='unreturned';}).length,abnormal=list.filter(function(x){return results[x.id]&&results[x.id].result==='abnormal';}).length;
        t.selfTest.status=unreturned?'failed':abnormal?'partial':'completed';t.selfTest.testedAt=stamp();t.selfTest.source='vehicle-demo';t.savedAt=t.selfTest.testedAt;
      });
      selfRunning=false;selfCheckingId='';
      var s=selfSummary(task),c=controlSummary(task);
      if(!s.abnormal&&!s.unreturned){
        if(c.pending){activeSection='control';activeStage='self';}
        else if(zonesUnlocked(task)&&manualSummary(task).pending){activeSection='manual';activeStage='manual';}
      }
      saveStage();render();
      if(s.abnormal||s.unreturned)toast('自检完成：异常 '+s.abnormal+' · 未返回 '+s.unreturned+(s.unreturned?'，未返回项请确认':''));
      else toast('车辆自检完成，结果已逐项回填');
    }
    function locateItem(itemId,openSheet){
      task=get(id);var x=items(task).find(function(item){return item.id===itemId;});if(!x)return null;
      var inZone=zoneList(task).some(function(item){return item.id===itemId;});
      var section=inZone?'manual':checkMode(x)==='control'?'control':'self';
      activeSection=section;activeStage=sectionStage(section);expanded[section]=true;
      if(section==='manual'){activeZone=zoneOf(x);manualEntered=true;}
      saveStage();render();
      var el=root.querySelector('[data-item="'+itemId+'"]');
      if(el){el.scrollIntoView({behavior:'smooth',block:'center'});el.classList.add('error-target');setTimeout(function(){el.classList.remove('error-target');},2500);}
      if(openSheet)setTimeout(function(){openItemSheet(itemId);},120);
      return el;
    }
    function reveal(selector,keepFilters){
      setTab('work',false);
      var match=selector.match(/^\[data-item="(.+)"\]$/);
      if(match)return locateItem(match[1]);
      if(selector==='#conclusion'||selector==='[data-summary-conclusion]'){setSection('summary');var summary=root.querySelector('#conclusion');if(summary)summary.scrollIntoView({behavior:'smooth',block:'center'});return summary;}
      if(selector==='.self-card'||selector==='[data-self-card]'||selector==='[data-check-section="self"]'){setSection('self');var card=root.querySelector('[data-check-section="self"]');if(card)card.scrollIntoView({behavior:'smooth',block:'start'});return card;}
      var el=root.querySelector(selector);if(el)el.scrollIntoView({behavior:'smooth',block:'start'});return el;
    }
    function targetError(message,selector){toast(message);var el=reveal(selector);if(el&&el.classList){el.classList.add('error-target');setTimeout(function(){el.classList.remove('error-target');},2500);}return false;}
    async function validate(t){
      assertOwner(t,true);
      var self=selfSummary(t),unlocked=zonesUnlocked(t);
      if(self.total&&!unlocked){targetError('请先完成车辆自检','[data-check-section="self"]');return false;}
      var checkItems=items(t),control=controlSummary(t),controlMissing=control.list.find(function(x){return !humanResult(t,x);});
      if(controlMissing){targetError('请完成剩余的 '+control.pending+' 项控车检查','[data-item="'+controlMissing.id+'"]');return false;}
      var missing=checkItems.find(function(x){return !(t.answers[x.id]&&t.answers[x.id].result)&&!autoDone(t,x);});
      if(missing){var missingTip=checkMode(missing)==='self'&&vehicleIssue(t,missing)?'请人工确认车端异常或未返回项':'请完成所有检查项';targetError(missingTip,'[data-item="'+missing.id+'"]');return false;}
      var undetermined=checkItems.filter(function(x){var a=t.answers[x.id]||{};return a.result==='unknown';});
      if(undetermined.length){targetError('还有 '+undetermined.length+' 项待定，请改判为正常或异常后再提交','[data-item="'+undetermined[0].id+'"]');return false;}
      for(var i=0;i<checkItems.length;i++){
        var x=checkItems[i],a=t.answers[x.id]||{};
        if(vehicleIssue(t,x)==='abnormal'&&a.result==='normal'&&!String(a.reviewNote||'').trim()){targetError('车端异常项人工确认正常时，请补充复核说明','[data-item="'+x.id+'"]');return false;}
        var record=workRecord(t,x.id);
        if(isExecutionItem(x)&&needsWorkEvidence(x.actionType)&&a.executionStatus==='completed'&&!record){targetError('请补充更换的作业记录','[data-item="'+x.id+'"]');return false;}
        if(record&&record.completion==='completed'&&needsWorkEvidence(record.action)){
          if(!(record.media||[]).some(function(f){return (f.type||'').startsWith('image/');})){targetError('请补充更换的作业图片','[data-item="'+x.id+'"]');return false;}
          for(var m=0;m<(record.media||[]).length;m++)if(!await mediaStore('get',record.media[m].key)){targetError('作业附件不可用，请重新补充作业记录','[data-item="'+x.id+'"]');return false;}
        }
        if(a.result!=='abnormal')continue;
        if(isExecutionItem(x)&&a.executionStatus==='unable'&&!String(a.remark||'').trim()){targetError('请补充无法执行原因','[data-item="'+x.id+'"]');return false;}
        var files=t.attachments[x.id]||[];
        for(var n=0;n<files.length;n++)if(!await mediaStore('get',files[n].key)){targetError('现场附件不可用，请删除后重新拍摄','[data-item="'+x.id+'"]');return false;}
      }
      if(!['usable','unusable'].includes(t.conclusion)){targetError('请判断车辆是否能够使用','#conclusion');return false;}
      return true;
    }
    async function submit(){
      task=get(id);if(!await validate(task))return;
      var others=all().filter(function(t){return t.id!==id&&t.network===task.network&&!finished(t);});
      openDialog('确认提交检查','<p>已检查 '+items(task).length+' 项，异常 '+items(task).filter(function(x){return task.answers[x.id]&&task.answers[x.id].result==='abnormal';}).length+' 项；结论为'+(task.conclusion==='usable'?'车辆可用':'车辆不可用')+'。</p>'+(others.length?'<div class="notice warning">当前车辆还有 '+others.length+' 项未完成周期运维任务。</div>'+others.map(function(t){return '<a class="other-task" href="'+detailUrl(t.id)+'">'+esc(t.type)+' · '+esc(t.cycle)+' · '+t.statusText+'<small>截止 '+esc(t.deadline)+'</small></a>';}).join(''):''),'提交检查结果',async function(button){
        button.disabled=true;button.textContent='提交中…';
        try{var fresh=get(id);if(!await validate(fresh)){closeDialog();return;}var snapshot=JSON.stringify(fresh);task=await transact(id,function(t){assertOwner(t,true);if(JSON.stringify(t)!==snapshot)throw new Error('任务内容已变化，请核对后重新提交');t.status=t.status==='overdue'?'late-completed':'completed';t.completedAt=stamp();t.statusText=LABELS[t.status];});render();
          var left=unresolved(task);openDialog('检查已完成','<div class="success-symbol">'+icon('check')+'</div><p>'+task.statusText+' · '+(task.conclusion==='usable'?'车辆可用':'车辆不可用')+'</p>'+(left?'<div class="notice warning">还有 '+left+' 项异常未解决，可继续逐项处理。</div>':'')+(others.length?'<div class="notice">请继续关注本车其余 '+others.length+' 项未完成维护任务。</div>':''),left?'去处理异常':'返回已完成任务',function(){if(left){closeDialog();setTab('issues',false);}else location.href=task.workOrderType==='dynamic'?detailBack():listUrl('completed');});
        }catch(e){button.disabled=false;button.textContent='提交检查结果';toast(e.message);render();}
      });
    }
    async function setItemResult(itemId,result,keepSheet){
      var selected=items(get(id)).find(function(x){return x.id===itemId;});
      if(isExecutionItem(selected))return workForm(itemId,{completion:result==='unable'?'incomplete':'completed',abnormal:result==='abnormal'});
      await update(function(t){
        var x=items(t).find(function(item){return item.id===itemId;}),mode=checkMode(x);
        if(mode==='control'&&result==='unknown')throw new Error('控车检查仅支持正常或异常');
        if((result==='normal'||result==='completed'||result==='unable')&&hasIssueRecord(t,x))throw new Error('该异常已有处置记录，请在异常处置中记录结果，保留原始检查异常');
        var isExecution=isExecutionItem(x),normalized=isExecution&&result==='completed'?'normal':isExecution&&result==='unable'?'abnormal':result;
        var next=Object.assign({},t.answers[itemId]||{},{result:normalized,resultSource:mode==='control'?'control':'manual',resultAt:stamp()});
        if(isExecution)next.executionStatus=result==='completed'||result==='abnormal'?'completed':result==='unable'?'unable':'pending';
        delete next.batchId;delete next.confirmedBy;delete next.confirmedAt;
        if(normalized==='abnormal'){next.reportedBy=actor.name;next.reportedAt=stamp();}else{delete next.unknownReason;}
        if(normalized!=='normal')delete next.reviewNote;
        t.answers[itemId]=next;t.savedAt=stamp();
      },true);
      render();
      if(!keepSheet)closeDialog();
      return task;
    }
    function itemMaterialQr(t,x,includeAbnormalReplacement){
      var isAbnormalReplacement=includeAbnormalReplacement&&t.answers[x.id]&&t.answers[x.id].result==='abnormal';
      if(x.actionType!=='更换'&&!isAbnormalReplacement)return '';
      try{
        var module=window.MaintenanceMaterials;
        if(!module)throw new Error('领料组件未加载，请刷新后重试');
        var result=module.generateItem(t,x,isAbnormalReplacement?{action:'更换'}:null);
        if(!result.ok)return '<aside class="item-material-qr is-error" aria-label="零部件领料二维码">'+esc(result.message)+'</aside>';
        var record=result.record,src=module.makeQrCanvas(record.payload,6,4).toDataURL('image/png');
        return '<aside class="item-material-qr" aria-label="零部件领料二维码"><img width="92" height="92" src="'+src+'" alt="零部件领料二维码 '+esc(record.code)+'"><small>领料二维码</small></aside>';
      }catch(e){return '<aside class="item-material-qr is-error" aria-label="零部件领料二维码">'+esc(e.message||'二维码生成失败，请关闭后重试')+'</aside>';}
    }
    function resultText(result){return result==='normal'?'正常':result==='abnormal'?'异常':result==='unknown'?'待定':result==='completed'?'已完成':'';}
    // 检查项详情统一视图：内容只由检查方式、车端结果、人工结果和处置状态决定，与打开入口无关。
    function itemSheetView(t,x,can,readOnly){
      var a=t.answers[x.id]||{},mode=checkMode(x),self=selfResult(t,x),issue=vehicleIssue(t,x),selfStatus=(t.selfTest&&t.selfTest.status)||'idle';
      var view={a:a,mode:mode,self:self,issue:issue,label:'',source:'',tone:'pending',unreturned:false,execution:isExecutionItem(x),canEdit:!!can&&!readOnly};
      if(mode==='self'){
        var selfPending=!self&&(selfStatus==='idle'||selfStatus==='running');
        view.unreturned=!selfPending&&(issue==='unreturned'||!!(self&&(self.status==='unreturned'||self.result==='unreturned')));
        if(selfPending){view.label=selfStatus==='running'?'检测中':'待检测';view.source='车端';}
        else if(view.unreturned){
          var confirmedAt=a.resultAt||a.confirmedAt||'';
          if(a.result){view.label=resultText(a.result);view.source='车端未返回'+(confirmedAt?' · 人工确认 '+confirmedAt:'');view.tone=a.result;}
          else{view.label='待确认';view.source='车端未返回';}
        }else if(self&&self.result==='abnormal'){
          if(a.result==='normal'){view.label='已确认正常';view.source='车端异常'+(self.testedAt?' · '+self.testedAt:'');}
          else if(a.result==='unknown'){view.label='已确认待定';view.source='车端异常'+(self.testedAt?' · '+self.testedAt:'');view.tone='unknown';}
          else{view.label='异常';view.source='车端'+(self.testedAt?' · '+self.testedAt:'');}
          if(view.tone!=='unknown')view.tone='abnormal';
        }else if(self&&self.result==='normal'){
          view.label='正常';view.source='车端'+(self.testedAt?' · '+self.testedAt:'');view.tone='normal';
        }else{view.label=selfStatus==='running'?'检测中':'待检测';view.source='车端';}
      }else{
        var at=a.resultAt||a.confirmedAt||'';
        if(a.result){view.label=resultText(a.result);view.source='人工确认'+(at?' · '+at:'');view.tone=a.result;}
        else{view.label=mode==='control'?'待确认':'待检查';view.source='尚未记录结果';}
      }
      if(view.execution){
        if(a.executionStatus==='unable'){view.label=executionUnableLabel(x.actionType);view.tone='abnormal';}
        else if(a.executionStatus==='completed'){view.label=executionLabel(x.actionType)+(a.result==='abnormal'?' · 异常':'');view.tone=a.result==='abnormal'?'abnormal':'normal';}
        else{view.label=executionPendingLabel(x.actionType);view.tone='pending';}
        var rec=workRecord(t,x.id),execAt=a.resultAt||a.confirmedAt||'';
        var execState=a.executionStatus==='completed'?executionLabel(x.actionType):a.executionStatus==='unable'?executionUnableLabel(x.actionType):executionPendingLabel(x.actionType);
        view.source='执行：'+execState+(rec?' · 最近作业 '+rec.at:'')+(execAt?' · 人工确认 '+execAt:'');
      }
      // 详情顶部统一按五类状态机展示，执行动作与车端信息保留在来源说明中。
      var display=itemState(t,x);
      view.label=display.label;view.tone=display.key;view.aux=display.aux;
      return view;
    }
    // 底部操作栏统一提供「更多」入口：收纳发起报修与上报即时运维，减少次要按钮占位。
    function moreActionHtml(){
      return '<button type="button" class="secondary-action more-action" data-more-actions aria-haspopup="menu" aria-expanded="false">更多 ⋯</button>';
    }
    // 「更多」收纳项：发起报修按场景提供，上报即时运维始终可用。
    function moreActionItems(t,x,repairMode){
      var items=[];
      if(repairMode&&!repairReported(t,x.id))items.push('<button type="button" role="menuitem" data-more-repair="'+repairMode+'">发起报修</button>');
      if(!dynamicReported(x.id))items.push('<button type="button" role="menuitem" data-more-dynamic="'+x.id+'">上报即时运维</button>');
      return items;
    }
    // 底部操作按钮（含「更多」收纳项）合计不超过2个时直接平铺，超过2个才收纳进「更多」。
    function sheetActionsHtml(label,mainButtons,moreButtons,extraClass){
      var cls='sheet-result-actions'+(extraClass?' '+extraClass:'');
      if(!moreButtons.length)return '<div class="'+cls+(mainButtons.length?' flat-actions':'')+'" role="group" aria-label="'+label+'">'+mainButtons.join('')+'</div>';
      var all=moreButtons.concat(mainButtons);
      if(all.length<=2)return '<div class="'+cls+' flat-actions" role="group" aria-label="'+label+'">'+all.map(function(button){return button.replace(' role="menuitem"','');}).join('')+'</div>';
      return '<div class="'+cls+'" role="group" aria-label="'+label+'">'+moreActionHtml()+mainButtons.join('')+'</div>'+
        '<div class="sheet-more-menu" data-more-menu role="menu" aria-label="更多操作" hidden>'+moreButtons.join('')+'</div>';
    }
    // 未检查时的结果操作：控车检查不提供“待定”，自检未返回项允许人工确认三种结果。
    function resultActionsHtml(t,mode,x){
      var main=['<button type="button" data-sheet-result="normal">正常</button>','<button type="button" data-sheet-result="abnormal" class="danger">异常</button>'];
      if(mode!=='control')main.push('<button type="button" data-sheet-result="unknown">待定</button>');
      return sheetActionsHtml('检查结果',main,moreActionItems(t,x,''),'has-more');
    }
    // 已有检查结果后的固定操作：异常可报修，作业记录支持多次追加；自检异常不提供人工改判。
    function afterResultActionsHtml(t,x,view){
      var a=view.a,mode=view.mode,resolved=issueStatus(t,x.id)==='resolved'||(mode==='self'&&hasRecheckPassed(t,x));
      if(resolved)return '';
      var main=[];
      // 结果改判与异常处置同栏：修改（次要）→ 重新自检 → 填写作业记录（主要，最右）。
      if(!view.execution&&(mode!=='self'||view.unreturned))main.push('<button type="button" class="secondary-action" data-edit-result="'+x.id+'">修改</button>');
      // 车辆自检异常项满足单项复检条件时，复检入口固定在底部操作栏，以次要按钮呈现。
      if(canRecheck(t,x))main.push('<button type="button" class="secondary-action recheck-footer-action" data-self-recheck="'+x.id+'">重新自检</button>');
      main.push('<button type="button" class="primary-action" data-issue-resolve>填写作业记录</button>');
      return sheetActionsHtml('检查项操作',main,moreActionItems(t,x,a.result==='abnormal'?'handling':''),'sheet-footer-actions');
    }
    function itemSheetFooter(t,x,can,readOnly,view){
      var a=view.a,mode=view.mode;
      // 无结果操作时不展示底部操作区，关闭统一使用弹窗顶部关闭按钮。
      function noFooter(){return '';}
      function moreOnlyFooter(){var more=moreActionItems(t,x,'');return more.length?sheetActionsHtml('检查项操作',[],more):'';}
      if(readOnly||!can)return noFooter();
      if(view.execution){
        if(a.result==='abnormal')return afterResultActionsHtml(t,x,view);
        var direct=isDirectExecution(x);
        return sheetActionsHtml('维护作业',['<button type="button" class="primary-action '+(direct?'direct':'')+'" '+(direct?'data-execution-quick="'+x.id+'"':'data-work-open="'+x.id+'"')+'>'+executionActionLabel(x.actionType)+'</button>'],moreActionItems(t,x,'execution'));
      }
      if(mode==='self'){
        if(view.issue==='abnormal')return a.result?afterResultActionsHtml(t,x,view):moreOnlyFooter();
        if(view.unreturned)return a.result?afterResultActionsHtml(t,x,view):resultActionsHtml(t,'self',x);
        return moreOnlyFooter();
      }
      if(!a.result)return resultActionsHtml(t,mode,x);
      return afterResultActionsHtml(t,x,view);
    }
    function itemSheetHtml(t,x,can,readOnly){
      var view=itemSheetView(t,x,can,readOnly),a=view.a,mode=view.mode,self=view.self,issue=view.issue;
      var location=[x.system,x.part,x.partNumber||x.partNo].filter(Boolean).join(' · ');
      // 弹窗信息固定顺序：系统·部件·部件号 → 检查项目 → 动作/环节标签 → 检查标准 → 检查结果 → 处置记录。
      var html='<article class="item-sheet item-detail" data-item="'+x.id+'"><div class="item-detail-identity item-info-with-qr"><div class="item-info-copy"><p class="item-detail-location">'+esc(location)+'</p><h3 class="item-sheet-title">'+esc(x.name)+'</h3><div class="check-meta item-detail-tags">'+rowBadges(x,self)+'</div></div>'+itemMaterialQr(t,x)+'</div>';
      if(x.standard)html+='<section class="item-detail-section item-detail-standard"><span>'+(isExecutionItem(x)?'完成标准':'检查标准')+'</span><p>'+esc(x.standard)+'</p></section>';
      html+='<div class="item-detail-status"><div class="item-detail-status-main"><b>检查状态</b><span class="item-status '+view.tone+'">'+esc(view.label)+'</span>'+stateAuxHtml(view)+handlingBadge(t,x)+'<span class="item-detail-status-source">'+esc(view.source)+'</span></div></div>';
      var resolved=issueStatus(t,x.id)==='resolved'||(mode==='self'&&hasRecheckPassed(t,x));
      var notice='';
      if(mode==='self'&&issue==='abnormal'&&a.result==='normal')notice='<div class="notice warning">车端异常，人工已确认正常，请补充复核说明。</div>';
      else if(mode==='self'&&issue==='abnormal'&&!resolved)notice='<div class="notice warning">'+(handledForRecheck(t,x)?'异常尚未恢复，请完成处置后发起单项复检。':'车端返回异常，请在过程记录中填写作业记录或发起报修。')+'</div>';
      else if(mode==='self'&&issue==='unreturned'&&!a.result)notice='<div class="notice warning">车端结果未返回，请人工确认检查结果。</div>';
      else if(a.result==='unknown')notice='<div class="notice">待定项需在提交前改判为正常或异常。</div>';
      // 检查项详情统一以过程记录时间线展示作业、报修、复检与处置历史，不再单列作业记录摘要。
      if(a.result==='abnormal')html+=renderAbnormalBlock(t,x,a,can,readOnly);
      else if(disposalRecords(t,x).length)html+=disposalTimelineHtml(t,x);
      html+=notice;
      if(mode==='self'&&issue==='abnormal'&&a.result==='normal'&&!readOnly&&can)html+='<label class="field review-note"><span><b class="required">*</b>复核说明</span><textarea data-review-note maxlength="200" placeholder="说明车端异常但人工检查正常的依据" aria-label="复核说明">'+esc(a.reviewNote||'')+'</textarea></label>';
      return {html:html+'</article>',footer:itemSheetFooter(t,x,can,readOnly,view)};
    }
    // 执行类项目直接发起报修：先形成异常结果，再补充异常说明与现场材料。
    async function startExecutionRepair(itemId){
      task=get(id);assertOwner(task,true);
      var x=items(task).find(function(item){return item.id===itemId;});
      if(!x)throw new Error('维护项目不存在');
      var a=task.answers[itemId]||{};
      if(a.result!=='abnormal'){
        await update(function(t){
          var answer=Object.assign({},t.answers[itemId]||{});
          answer.result='abnormal';answer.resultSource='manual';answer.resultAt=stamp();
          answer.reportedBy=answer.reportedBy||actor.name;answer.reportedAt=answer.reportedAt||stamp();
          delete answer.batchId;delete answer.confirmedBy;delete answer.confirmedAt;
          t.answers[itemId]=answer;t.savedAt=stamp();
        },true);
        task=get(id);render();
      }
      await issueForm(itemId,true);
    }
    // 已有结果后的轻量改判入口：控车不提供待定，自检异常不在此处改判。
    function openResultChange(itemId){
      task=get(id);var x=items(task).find(function(item){return item.id===itemId;});if(!x)return;
      var mode=checkMode(x),labels={normal:'正常',abnormal:'异常',unknown:'待定'},values=['normal','abnormal'];
      if(mode!=='control')values.push('unknown');
      openDialog('修改检查结果','<div class="result-change" data-item="'+esc(x.id)+'"><p>'+esc([x.system,x.part,x.name].filter(Boolean).join(' · '))+'</p><div class="sheet-result-actions" role="group" aria-label="检查结果">'+values.map(function(value){return '<button type="button" data-sheet-result="'+value+'" class="'+(value==='abnormal'?'danger':'')+'">'+labels[value]+'</button>';}).join('')+'</div><p class="field-hint">修改后原处置记录仍会保留。</p></div>');
    }
    function openItemSheet(itemId){
      task=get(id);var x=items(task).find(function(item){return item.id===itemId;});if(!x)return;
      var can=editable(task),readOnly=finished(task)||(task.ownerId&&task.ownerId!==actor.id);
      var sheet=itemSheetHtml(task,x,can,readOnly);
      openDialog('检查项详情',sheet.html,null,null,{className:'item-detail-sheet',footer:sheet.footer,itemId:x.id,sticky:true});hydrate(layer);
    }
    function openSelfItemSheet(itemId){openItemSheet(itemId);}
    function firstMatchingZone(t){return zoneNames(t).find(function(zone){return zoneItems(t,zone).some(function(x){return matchesFilter(t,x);});})||'';}
    function openFilterSheet(){
      task=get(id);
      openDialog('搜索检查项','<div class="filter-sheet"><label class="filter-search">'+icon('search')+'<input id="filterQuery" type="search" value="'+esc(query)+'" placeholder="搜索分区、部件、检查项目" aria-label="搜索检查项"></label><p class="field-hint">搜索应用于全部分区，应用后定位到首个匹配分区。</p><button type="button" class="filter-clear" data-clear-filter>清除筛选</button></div>','应用搜索',function(){
        query=((document.getElementById('filterQuery')||{}).value||'').trim();closeDialog();
        var zone=firstMatchingZone(task);
        if(zone)setStage('manual',zone);else{activeSection='manual';activeStage='manual';expanded.manual=true;saveStage();render();toast('没有匹配的检查项，可调整筛选条件');}
      });
    }
    function goZone(delta){
      task=get(id);var names=zoneNames(task),idx=names.indexOf(activeZone),next=names[idx+delta];if(!next)return;
      pagerAnim=delta>0?'next':'prev';activeSection='manual';activeStage='manual';expanded.manual=true;activeZone=next;manualEntered=true;scrollAfterRender='zone';saveStage();render();
    }
    function goNextIncomplete(){
      task=get(id);var names=zoneNames(task),idx=names.indexOf(activeZone);
      for(var i=1;i<=names.length;i++){var zone=names[(idx+i)%names.length],zs=zoneState(task,zone);if(zs.pending>0){setZone(zone);return;}}
      if(flowSummary(task).zonePending===0)setStage('summary');else toast('没有待完成分区');
    }
    function continueChecks(){
      task=get(id);
      if(!zonesUnlocked(task)){setSection('self');return;}
      var next=controlItems(task).find(function(x){return !humanResult(task,x);})||items(task).find(function(x){var a=task.answers[x.id]||{};return (!humanResult(task,x)&&!autoDone(task,x))||a.result==='unknown'||isExecutionItem(x)&&needsWorkEvidence(x.actionType)&&a.executionStatus==='completed'&&!workRecord(task,x.id);});
      if(next)locateItem(next.id,true);else setSection('summary');
    }
    function focusFirstIndividual(){
      task=get(id);var zs=zoneState(task,activeZone),x=zs.individual[0];
      if(!x){toast('本区没有需逐项确认的检查项');return;}
      locateItem(x.id,true);
    }
    // 文本域语音输入：以按钮状态和固定转写文本模拟语音录入，真实系统接入语音识别服务后替换转写来源。
    var voiceState=null;
    function voiceButtonHtml(inputId,label,text){
      return '<button type="button" class="voice-btn" data-voice-input="'+inputId+'" data-voice-text="'+esc(text)+'" aria-label="语音输入'+esc(label)+'" aria-pressed="false">'+
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M9 21h6"/></svg>'+
        '<span class="voice-text">语音</span><span class="voice-dot" hidden></span></button>';
    }
    function voiceHintOf(button){var field=button.closest('.field');return field&&field.querySelector('.voice-hint');}
    function voiceStop(append){
      if(!voiceState)return;
      var state=voiceState;voiceState=null;clearTimeout(state.timer);
      state.button.classList.remove('voice-btn-rec');state.button.setAttribute('aria-pressed','false');
      state.button.querySelector('.voice-text').textContent='语音';
      var dot=state.button.querySelector('.voice-dot');if(dot)dot.hidden=true;
      if(state.hint)state.hint.textContent='点击语音按钮，说出内容即可自动填入';
      if(append&&state.input){
        var limit=Number(state.input.getAttribute('maxlength'))||500,addition=state.button.dataset.voiceText||'现场发现部件存在异常，需检查后处置',current=state.input.value.trim();
        state.input.value=(current?current+' '+addition:addition).slice(0,limit);
        toast('语音已识别并填入');
      }
    }
    function voiceToggle(button){
      if(voiceState&&voiceState.button===button){voiceStop(true);return;}
      if(voiceState)voiceStop(true);
      var input=document.getElementById(button.dataset.voiceInput);if(!input)return;
      var hint=voiceHintOf(button);
      button.classList.add('voice-btn-rec');button.setAttribute('aria-pressed','true');
      button.querySelector('.voice-text').textContent='结束';button.querySelector('.voice-dot').hidden=false;
      if(hint)hint.textContent='正在聆听，请说出内容……';
      voiceState={button:button,input:input,hint:hint,timer:setTimeout(function(){voiceStop(true);},4000)};
    }
    function openDialog(title,content,action,onAction,options){
      closeDialog();lastFocus=document.activeElement;document.body.classList.add('modal-open');options=options||{};
      var cls='sheet'+(options.className?' '+options.className:'');
      var attrs=options.itemId?' data-item="'+esc(options.itemId)+'"':'';
      var footer=options.footer?'<div class="sheet-footer"'+(options.itemId?' data-item="'+esc(options.itemId)+'"':'')+'>'+options.footer+'</div>':'';
      var actions=action?'<div class="sheet-actions"><button type="button" class="secondary" data-close>取消</button><button type="button" class="primary" data-confirm>'+esc(action)+'</button></div>':'';
      layer.innerHTML='<div class="overlay"><section class="'+cls+'"'+attrs+' role="dialog" aria-modal="true" aria-labelledby="dialogTitle"><div class="sheet-header"><h2 id="dialogTitle">'+esc(title)+'</h2><button type="button" class="sheet-close" data-close aria-label="关闭弹窗">×</button></div><div class="sheet-body">'+content+'</div>'+footer+actions+'</section></div>';
      layer.querySelector('[data-close]').focus();if(onAction)layer.querySelector('[data-confirm]').addEventListener('click',function(e){run(function(){return onAction(e.target);});});
    }
    function closeDialog(){voiceStop(false);dialogDirtyCheck=null;dialogSubmitting=false;if(dialogCleanup){var cleanup=dialogCleanup;dialogCleanup=null;cleanup();}layer.innerHTML='';document.body.classList.remove('modal-open');if(lastFocus&&lastFocus.isConnected)lastFocus.focus();}
    function scan(){location.href=scanUrl('task',id);}
    async function preview(itemId,index){var fileInfo=get(id).attachments[itemId][index],file=await mediaStore('get',fileInfo.key);if(!file)throw new Error('附件不可用，请重新拍摄');var url=URL.createObjectURL(file);objectUrls.push(url);openDialog('现场'+(fileInfo.type.startsWith('video/')?'视频':'照片'),fileInfo.type.startsWith('video/')?'<video class="preview-media" controls playsinline src="'+url+'"></video>':'<img class="preview-media" alt="现场照片" src="'+url+'">');}
    async function previewDisposal(itemId,index){var fileInfo=(handling(get(id),itemId).media||[])[index];if(!fileInfo)throw new Error('处置材料不可用，请重新上传');var file=await mediaStore('get',fileInfo.key);if(!file)throw new Error('处置材料不可用，请重新上传');var url=URL.createObjectURL(file);objectUrls.push(url);var video=(fileInfo.type||'').startsWith('video/');openDialog('处置'+(video?'视频':'照片'),video?'<video class="preview-media" controls playsinline src="'+url+'"></video>':'<img class="preview-media" alt="处置材料" src="'+url+'">');}
    async function deleteMedia(itemId,index){
      task=get(id);var file=(task.attachments[itemId]||[])[index];if(!file)return;
      openDialog('删除现场附件','<p>删除后可重新拍摄；'+'如需报修，请补充现场照片或视频及异常说明。'+'</p>','确认删除',async function(){
        await update(function(t){t.attachments[itemId]=(t.attachments[itemId]||[]).filter(function(f){return f.key!==file.key;});},true);
        closeDialog();render();openItemSheet(itemId);toast('附件已删除');
      });
    }
    // 同一检查项仅允许上报一次报修单和一次即时运维任务，已上报后不再提供对应入口。
    function repairReported(t,itemId){return !!((t.repairs||{})[itemId]||((t.repairHistory||{})[itemId]||[]).length);}
    function dynamicReported(itemId){return (dynamicAll()||[]).some(function(order){return String(order.sourceTaskId)===String(id)&&String(order.sourceItemId)===String(itemId);});}
    // 报修入口统一走上报弹窗：问题描述必填、现场材料选填，单步提交生成报修单。
    function repair(itemId){openReportForm(itemId,'repair');}
    // 统一上报弹窗：即时运维与故障报修共用基础信息、问题描述（必填+语音）和现场材料，仅提交结果不同。
    function openReportForm(itemId,kind){
      task=get(id);
      var x=items(task).find(function(item){return item.id===itemId;});
      if(!x)throw new Error('维护项目不存在');
      var dynamic=kind==='dynamic';
      if(dynamic)assertOwner(task,true);else assertHandling(task,itemId);
      if(dynamic&&dynamicReported(itemId))throw new Error('该检查项已上报过即时运维任务，请勿重复上报');
      if(!dynamic&&repairReported(task,itemId))throw new Error('该检查项已上报过报修单，请勿重复上报');
      var network=task.network||'',part=(x.part||x.name||'').trim(),picked=[];
      var existing=dynamic?[]:(task.attachments[itemId]||[]);
      var noteValue=dynamic?'':String((task.answers[itemId]||{}).remark||'');
      var expected=dynamic?null:JSON.stringify({h:handling(task,itemId),r:task.repairs[itemId]||null,a:task.attachments[itemId]||[]});
      var vehicle=[task.plate,network].filter(Boolean).join(' · ');
      var location=[x.system,x.part,x.partNumber||x.partNo].filter(Boolean).join(' · ');
      var submitLabel=dynamic?'提交任务':'提交报修';
      function release(){picked.forEach(function(file){URL.revokeObjectURL(file.url);});picked=[];}
      function renderPicked(){
        var grid=document.getElementById('reportMediaGrid');if(!grid)return;
        grid.innerHTML=picked.map(function(file,index){
          var video=file.file.type.indexOf('video/')===0;
          return '<div class="media-tile">'+(video?'<video muted playsinline preload="metadata" src="'+file.url+'"></video>':'<img alt="待提交现场照片" src="'+file.url+'">')+'<span class="media-kind">'+(video?'视频':'照片')+'</span><button type="button" class="media-delete" data-report-remove="'+index+'" aria-label="移除现场材料">×</button></div>';
        }).join('');
      }
      var savedMedia=existing.length?'<div class="field"><span>已记录现场材料 <span class="optional">随本次提交</span></span><div class="media-grid">'+existing.map(function(file){
        return '<div class="media-tile">'+(String(file.type||'').startsWith('video/')?'<video muted playsinline preload="metadata" data-media-key="'+esc(file.key)+'"></video>':'<img alt="已记录现场照片" data-media-key="'+esc(file.key)+'">')+'</div>';
      }).join('')+'</div></div>':'';
      var repairForm=null,repairMedia=null;
      var content='<div class="report-form"><div class="report-base info-list">'+
        info('车辆',vehicle)+
        info('任务来源','人工上报')+
        info('所属系统-检查部件-件号',location)+
        info('检查项',x.name)+
        '</div>'+
        '<label class="field"><span><b class="required">*</b>问题描述</span><div class="voice-field"><textarea id="reportNote" aria-label="问题描述" maxlength="500" rows="4" placeholder="说明现场发现的问题和需要的处置">'+esc(noteValue)+'</textarea>'+voiceButtonHtml('reportNote','问题描述','现场发现部件存在异常，需检查后处置')+'</div><p class="field-hint voice-hint">点击语音按钮，说出内容即可自动填入</p></label>'+
        '<label class="field"><span><b class="required">*</b>任务类型</span><select id="reportType" aria-label="选择任务类型">'+DYNAMIC_TYPES.map(function(item){return '<option value="'+item.key+'"'+(item.key==='vehicle-ops'?' selected':'')+'>'+item.label+'</option>';}).join('')+'</select></label>'+
        '<label class="field"><span><b class="required">*</b>紧急程度</span><select id="reportLevel" aria-label="选择紧急程度"><option value="normal">一般</option><option value="urgent">紧急</option></select></label>'+
        '<div class="field"><span>现场照片 / 视频 <span class="optional">选填</span></span><div class="capture-actions">'+
        '<label class="capture-label">'+icon('camera')+'上传照片<input class="capture-input" type="file" accept="'+IMAGE_ACCEPT+'" multiple data-report-capture="photo" aria-label="上传照片"></label>'+
        '<label class="capture-label">'+icon('video')+'上传视频<input class="capture-input" type="file" accept="video/*" multiple data-report-capture="video" aria-label="上传视频"></label>'+
        '</div><div class="media-grid" id="reportMediaGrid"></div></div>'+
        '<p class="field-hint">提交后生成待处理即时运维任务，不改变当前检查结果。</p></div>';
      if(!dynamic){
        var problemHtml='<label class="rr-field"><span class="rr-label"><span class="rr-required">*</span>问题描述</span>'+
          '<div class="voice-field"><textarea class="textarea-field" id="reportNote" aria-label="问题描述" maxlength="300" rows="4" placeholder="说明现场发现的问题和需要的处置">'+esc(noteValue)+'</textarea>'+voiceButtonHtml('reportNote','问题描述','现场发现部件存在异常，需检查后处置')+'</div>'+
          '<p class="rr-hint voice-hint">点击语音按钮，说出内容即可自动填入</p><span class="rr-error" data-rr-error="description" hidden></span></label>'+
          RepairReport.mediaHtml({max:6,label:'现场照片 / 视频',hint:'选填，最多 6 份，可用检查记录中的材料',existing:existing});
        content='<div class="report-form">'+RepairReport.html({mode:'sheet',lockVehicle:true,network:String(network),contextHtml:'<p class="rr-hint">'+esc(location)+' · '+esc(x.name)+'</p>',problemHtml:problemHtml})+'</div>';
      }
      openDialog(dynamic?'上报即时运维':'故障报修',content,submitLabel,async function(button){
        var field=document.getElementById('reportNote'),note=field?field.value.trim():'';
        var slot=layer.querySelector('[data-rr-error="description"]'),report=null;
        if(!dynamic){
          var descInvalid=note.length<10||note.length>300,formError=null;
          if(slot){slot.textContent='请填写 10~300 字的问题描述';slot.hidden=!descInvalid;}
          if(field)field.classList.toggle('error-target',descInvalid);
          try{report=repairForm.read();}catch(error){formError=error;}
          if(descInvalid||formError){
            if(descInvalid&&formError)toast('请完善报修信息：'+formError.message+'；问题描述需 10~300 字');
            else if(formError)toast(formError.message);
            else{toast('请填写 10~300 字的问题描述');if(field)field.focus();}
            return;
          }
        }else{
          if(!note){
            if(field){field.focus();field.classList.add('error-target');setTimeout(function(){field.classList.remove('error-target');},2500);}
            toast('请填写问题描述');
            return;
          }
          if(note.length>500){toast('问题描述最多填写500字');return;}
        }
        button.disabled=true;button.textContent='提交中…';if(!dynamic)dialogSubmitting=true;
        var uploaded=[],committed=false;
        try{
          if(dynamic){
            if(dynamicReported(itemId))throw new Error('该检查项已上报过即时运维任务，请勿重复上报');
            var levelEl=document.getElementById('reportLevel'),level=levelEl?levelEl.value:'normal';
            var typeEl=document.getElementById('reportType'),orderType=typeEl?typeEl.value:'vehicle-ops';
            var order=await createDynamic({network:network,part:part,action:'调整',description:note,level:level,orderType:orderType,sourceTaskId:id,sourceItemId:itemId,files:picked.map(function(file){return file.file;})});
            committed=true;closeDialog();render();openItemSheet(itemId);toast('即时运维任务已上报 · '+(order.orderNo||order.id));
            return;
          }
          for(var f=0;f<existing.length;f++)if(!await mediaStore('get',existing[f].key))throw new Error('已记录的现场材料不可用，请重新上传后再提交');
          var media=[],files=repairMedia?repairMedia.getFiles():[];
          for(var i=0;i<files.length;i++){var file=files[i],key=id+'-'+itemId+'-repair-'+Date.now()+'-'+Math.random().toString(36).slice(2);await mediaStore('put',key,file);uploaded.push(key);media.push({key:key,type:file.type,name:file.name});}
          var all=existing.concat(media),reportNo='BX-'+Date.now();
          await updateIssue(itemId,function(t){
            if(repairReported(t,itemId))throw new Error('该检查项已上报过报修单，请勿重复上报');
            if(JSON.stringify({h:handling(t,itemId),r:t.repairs[itemId]||null,a:t.attachments[itemId]||[]})!==expected)throw new Error('异常信息已变化，请关闭后重新核对');
            var at=stamp(),previous=t.repairs[itemId];
            if(previous){t.repairHistory=t.repairHistory||{};(t.repairHistory[itemId]||(t.repairHistory[itemId]=[])).push(previous);}
            if(media.length)t.attachments[itemId]=all;
            t.answers[itemId].remark=note;
            if(report.vehicleNumber!==String(t.network))throw new Error('报修车辆与任务车辆不一致');
            t.repairs[itemId]=Object.assign({no:reportNo,description:note,createdAt:at,vehicle:t.network,taskId:id,status:'submitted',reporter:actor.name,mediaKeys:all.map(function(item){return item.key;})},report);
            logIssue(t,itemId,'reported','发起报修',t.repairs[itemId].no+'：'+note,'');
          });
          committed=true;RepairReport.remember(report);closeDialog();render();openItemSheet(itemId);toast('报修已提交 · '+reportNo);
        }catch(error){
          dialogSubmitting=false;
          if(!committed)for(var n=0;n<uploaded.length;n++){try{await mediaStore('delete',uploaded[n]);}catch(ignore){}}
          button.disabled=false;button.textContent=submitLabel;throw error;
        }
      });
      if(!dynamic){
        repairForm=RepairReport.mount(layer,{network:String(network),lockVehicle:true,contactName:actor.name,contactPhone:actor.phone,toast:toast});
        repairMedia=RepairReport.mountMedia(layer,{max:6,toast:toast});
        dialogDirtyCheck=function(){return !!((repairForm&&repairForm.isDirty())||(repairMedia&&repairMedia.count()>0));};
      }
      hydrate(layer);dialogCleanup=function(){release();if(repairForm)repairForm.destroy();if(repairMedia)repairMedia.destroy();};
      if(dynamic){
        layer.querySelectorAll('[data-report-capture]').forEach(function(input){
          input.addEventListener('change',function(){
            var captureKind=input.dataset.reportCapture;
            Array.from(input.files||[]).forEach(function(file){
              if(picked.length>=6){toast('最多添加 6 份现场材料');return;}
              var type=String(file.type||'');
              if(captureKind==='video'?type.indexOf('video/')!==0:type.indexOf('image/')!==0){toast('请选择对应的照片或视频');return;}
              var image=captureKind==='photo'?asImage(file):file;
              if(!image){toast('请选择对应的照片或视频');return;}
              picked.push({file:image,url:URL.createObjectURL(image)});
            });
            input.value='';renderPicked();
          });
        });
        var grid=document.getElementById('reportMediaGrid');
        if(grid)grid.addEventListener('click',function(event){
          var button=event.target.closest('[data-report-remove]');if(!button)return;
          var index=Number(button.dataset.reportRemove);
          URL.revokeObjectURL(picked[index].url);picked.splice(index,1);renderPicked();
        });
      }
    }
    // 兼容原入口：即时运维与报修均进入统一上报弹窗。
    function openDynamicReport(itemId){openReportForm(itemId,'dynamic');}
    // 过程记录弹窗：作业、报修、复检与处置历史合并展示，计数口径与检查项详情一致。
    function showIssueHistory(itemId){
      task=get(id);var x=items(task).find(function(item){return item.id===itemId;}),h=handling(task,itemId),r=task.repairs[itemId],a=task.answers[itemId]||{},reporter=a.reportedBy||task.executor,reportedAt=a.reportedAt||'',records=disposalRecords(task,x);
      openDialog('过程记录（'+records.length+'）','<p>'+esc(x.part)+' · '+esc(x.name)+'</p><p class="field-hint">来源任务：'+esc(id)+'</p><p class="field-hint">上报人：'+esc(reporter)+(reportedAt?' · 上报时间：'+esc(reportedAt):'')+'</p>'+(records.length?'<ol class="issue-timeline disposal-timeline" data-issue="'+esc(itemId)+'">'+records.map(function(rec){return disposalRecordHtml(task,x,rec);}).join('')+'</ol>':r?'<div class="notice">已关联报修单 '+esc(r.no)+'，尚无后续过程记录。</div>':'<div class="issue-empty"><p>尚无过程记录，请逐项处理异常。</p></div>'));
    }
    function showRepair(itemId,repairNo){
      task=get(id);var r=[].concat((task.repairHistory||{})[itemId]||[],task.repairs[itemId]||[]).find(function(repair){return !repairNo||repair.no===repairNo;});if(!r)throw new Error('未找到关联报修单');
      openDialog('关联报修单','<div class="info-list">'+info('报修单号',r.no)+info('车辆',r.vehicle)+info('报修时间',r.createdAt)+info('报修人',r.reporter||task.executor)+info('处理状态',{repaired:'已记录修复结果',cancelled:'已取消','not-fixed':'未修复'}[r.status]||'已报修，待填写作业记录')+'</div>'+RepairReport.summary(r)+'<label class="field"><span>故障描述</span></label><p class="issue-preserve">'+esc(r.description)+'</p>'+(r.outcome?'<label class="field"><span>维修反馈</span></label><p class="issue-preserve">'+esc(r.outcome)+'</p>':'')+'<p class="field-hint">报修记录为原型本地记录，尚未接入维修服务。</p>');
    }
    function viewDynamic(orderId,itemId){
      var order=get(orderId);
      if(!order||order.projectId!==project.id||order.sourceTaskId!==id||order.sourceItemId!==itemId)throw new Error('未找到当前检查项关联的即时任务');
      var returnUrl=new URL(location.href);returnUrl.searchParams.set('item',itemId);returnUrl.searchParams.set('tab',activeTab);
      location.href='maintenance-dynamic-order-detail.html?id='+encodeURIComponent(orderId)+'&role='+encodeURIComponent(role)+'&returnUrl='+encodeURIComponent(returnUrl.href);
    }
    async function previewReport(itemId,button){
      var current=get(id),report=button.dataset.reportKind==='dynamic'?get(button.dataset.reportId):[].concat((current.repairHistory||{})[itemId]||[],current.repairs[itemId]||[]).find(function(r){return r.no===button.dataset.reportId;});
      if(!report||button.dataset.reportKind==='dynamic'&&(report.projectId!==project.id||report.sourceTaskId!==id||report.sourceItemId!==itemId))throw new Error('未找到当前检查项关联的材料');
      var files=button.dataset.reportKind==='dynamic'?(report.reportMedia||[]):(report.media||(current.attachments[itemId]||[]).filter(function(f){return (report.mediaKeys||[]).indexOf(f.key)>-1;}));
      var fileInfo=files.find(function(f){return f.key===button.dataset.reportPreview;}),file=fileInfo&&await mediaStore('get',fileInfo.key);
      if(!file)throw new Error('现场材料不可用');
      var url=URL.createObjectURL(file);objectUrls.push(url);var video=(fileInfo.type||'').startsWith('video/');
      openDialog('现场'+(video?'视频':'照片'),video?'<video class="preview-media" controls playsinline src="'+url+'"></video>':'<img class="preview-media" alt="现场照片" src="'+url+'">');
    }
    function assertWork(t,itemId){
      var a=t.answers[itemId]||{},x=items(t).find(function(item){return item.id===itemId;});
      if(!x)throw new Error('维护项目不存在');
      if(a.result==='abnormal')assertHandling(t,itemId);else{assertOwner(t,true);if(!a.result&&!isExecutionItem(x))throw new Error('请先记录检查结果');}
    }
    function workMediaHtml(media){return (media||[]).map(function(f){var video=(f.type||'').startsWith('video/');return '<button type="button" class="issue-media" data-work-preview="'+esc(f.key)+'" aria-label="查看作业'+(video?'视频':'图片')+'">'+icon(video?'video':'camera')+'作业'+(video?'视频':'图片')+'</button>';}).join('');}
    function showWorkHistory(itemId){
      showIssueHistory(itemId);
    }
    async function previewWork(itemId,key){
      var records=(get(id).workRecords||{})[itemId]||[],fileInfo=records.flatMap(function(record){return record.media||[];}).find(function(file){return file.key===key;});
      if(!fileInfo)throw new Error('作业材料不存在');var file=await mediaStore('get',key);if(!file)throw new Error('作业材料不可用');
      var url=URL.createObjectURL(file);objectUrls.push(url);var video=(fileInfo.type||'').startsWith('video/');
      openDialog('作业'+(video?'视频':'图片'),video?'<video class="preview-media" controls playsinline src="'+url+'"></video>':'<img class="preview-media" alt="作业图片" src="'+url+'">');
    }
    async function workForm(itemId,options){
      options=options||{};task=get(id);assertWork(task,itemId);
      var check=items(task).find(function(x){return x.id===itemId;}),a=task.answers[itemId]||{},abnormal=a.result==='abnormal'||options.abnormal,picked=[];
      var source=task.workOrderType==='dynamic'?'即时运维':isExecutionItem(check)?'周期计划':abnormal?'检查发现问题':'检查后维护',prior=workRecord(task,itemId),selfCheck=checkMode(check)==='self';
      var defaultAction=isExecutionItem(check)?check.actionType:prior&&prior.action;
      if(!MEASURES.includes(defaultAction)){var configured=String(check.disposition||'').split('/');defaultAction=configured.length===1&&MEASURES.includes(configured[0])&&configured[0]!=='无'?configured[0]:'';}
      var expected=JSON.stringify({answer:a,work:(task.workRecords||{})[itemId]||[],handling:handling(task,itemId),repair:task.repairs[itemId]||null});
      function release(){picked.forEach(function(p){URL.revokeObjectURL(p.url);});picked=[];}
      function fields(){
        var action=document.getElementById('workAction').value,needPhoto=action==='更换';
        var context=layer.querySelector('.work-context-with-qr'),qr=context.querySelector('.item-material-qr');
        if(qr)qr.remove();
        context.insertAdjacentHTML('beforeend',itemMaterialQr(task,check,abnormal&&needPhoto));
        document.getElementById('workPhotoField').hidden=!needPhoto;
        document.getElementById('workRecoveryRow').hidden=!abnormal||selfCheck;
        document.getElementById('workRule').textContent=abnormal
          ?(selfCheck
            ?(needPhoto?'更换需上传 1 张作业图片；车辆自检异常项记录维护动作后异常仍然存在，须发起单项复检并通过后才关闭。':'车辆自检异常项记录维护动作后异常仍然存在，须发起单项复检并通过后才关闭。')
            :(needPhoto?'更换需上传 1 张作业图片；勾选已恢复标准后异常转为已恢复正常。':'勾选已恢复标准后异常转为已恢复正常；未勾选时异常继续跟进。'))
          :(needPhoto?'更换需上传 1 张作业图片。':'确认维护动作后保存作业记录。');
      }
      function renderPicked(){document.getElementById('workMediaGrid').innerHTML=picked.map(function(p,n){return '<div class="media-tile"><img alt="待保存作业图片" src="'+p.url+'"><button type="button" class="media-delete" data-work-remove="'+n+'" aria-label="移除作业图片">×</button></div>';}).join('');}
      var dialogTitle=isExecutionItem(check)?'确认'+(check.actionType||'执行'):'填写作业记录';
      openDialog(dialogTitle,'<div class="work-context-with-qr"><div class="work-context"><span>'+esc(source)+'</span><b>'+esc(check.name)+'</b><small>'+esc(task.network)+' · '+esc(check.part)+'</small><em>动作类型：'+esc(check.actionType||'检查')+'</em></div>'+itemMaterialQr(task,check)+'</div><label class="field"><span><b class="required">*</b>维护动作</span><select id="workAction" aria-label="维护动作"><option value="">请选择</option>'+MEASURES.map(function(v){return '<option value="'+v+'" '+(v===defaultAction?'selected':'')+'>'+v+'</option>';}).join('')+'</select></label><label class="work-recovery" id="workRecoveryRow" hidden><input type="checkbox" id="workRecovery" checked><span>已恢复标准</span></label><div class="field" id="workPhotoField" hidden><span><b class="required">*</b>作业图片 <span class="optional">需上传 1 张</span></span><div class="media-grid" id="workMediaGrid"></div><label class="capture-label" id="workPhotoAdd">'+icon('camera')+'上传图片<input class="capture-input" type="file" accept="'+IMAGE_ACCEPT+'" data-work-capture="photo" aria-label="上传作业图片"></label></div><p class="field-hint" id="workRule"></p>','保存作业记录',async function(button){
        var action=document.getElementById('workAction').value,needPhoto=action==='更换',recovery=abnormal&&!selfCheck?document.getElementById('workRecovery').checked:false;
        function invalid(message,field){toast(message);var el=document.getElementById(field);if(el)el.focus();}
        if(MEASURES.indexOf(action)<0)return invalid('请选择维护动作','workAction');
        if(needPhoto&&!picked.length){toast('请上传 1 张作业图片');return;}
        button.disabled=true;var uploaded=[],committed=false;
        try{
          var media=[];
          if(needPhoto)for(var i=0;i<picked.length;i++){var file=picked[i].file,key=id+'-'+itemId+'-work-'+Date.now()+'-'+Math.random().toString(36).slice(2);await mediaStore('put',key,file);uploaded.push(key);media.push({key:key,type:file.type,name:file.name});}
          task=await transact(id,function(t){
            assertWork(t,itemId);
            if(JSON.stringify({answer:t.answers[itemId]||{},work:(t.workRecords||{})[itemId]||[],handling:handling(t,itemId),repair:t.repairs[itemId]||null})!==expected)throw new Error('作业信息已变化，请关闭后重新核对');
            var at=stamp(),record={action:action,completion:'completed',note:'',reason:'',media:media,source:source,actor:actor.name,at:at,recovered:abnormal&&!selfCheck?recovery:null};
            t.workRecords=t.workRecords||{};(t.workRecords[itemId]||(t.workRecords[itemId]=[])).push(record);
            var answer=Object.assign({},t.answers[itemId]||{});
            if(isExecutionItem(check)&&!finished(t)){
              answer.executionStatus='completed';
              if(!selfCheck){answer.result=abnormal?'abnormal':'normal';answer.resultSource='manual';answer.resultAt=at;}
              delete answer.batchId;delete answer.confirmedBy;delete answer.confirmedAt;delete answer.unableReason;
              if(answer.result==='abnormal'){answer.reportedBy=answer.reportedBy||actor.name;answer.reportedAt=answer.reportedAt||at;}
              t.answers[itemId]=answer;
            }
            if(answer.result==='abnormal'){
              var resolved=!selfCheck&&record.recovered===true,status=resolved?'resolved':activeRepair(t,itemId)?'reported':'pending';
              logIssue(t,itemId,status,'保存作业记录',selfCheck?'作业已完成，待单项复检确认恢复':resolved?'作业已完成，确认恢复标准':'作业已完成，异常继续跟进',action,media);
              if(resolved&&activeRepair(t,itemId)){t.repairs[itemId].status='repaired';t.repairs[itemId].outcome='维护作业已完成，确认恢复标准';t.repairs[itemId].updatedAt=at;}
            }
            t.savedAt=at;
          });
          committed=true;closeDialog();render();if(options.reopen)openItemSheet(itemId);toast(abnormal&&selfCheck?'作业记录已保存，请发起单项复检确认恢复':abnormal&&!recovery?'作业记录已保存，异常继续跟进':'作业记录已保存');
        }catch(error){if(!committed)for(var n=0;n<uploaded.length;n++){try{await mediaStore('delete',uploaded[n]);}catch(ignore){}}button.disabled=false;throw error;}
      });
      dialogCleanup=release;fields();
      layer.querySelectorAll('#workAction').forEach(function(el){el.addEventListener('change',fields);});
      layer.querySelectorAll('[data-work-capture]').forEach(function(input){input.addEventListener('change',function(){var files=Array.from(input.files||[]);input.value='';if(!files.length)return;var image=asImage(files[0]);if(!image){toast('请选择图片文件');return;}picked.forEach(function(p){URL.revokeObjectURL(p.url);});picked=[{file:image,url:URL.createObjectURL(image)}];renderPicked();});});
      document.getElementById('workMediaGrid').addEventListener('click',function(e){var b=e.target.closest('[data-work-remove]');if(!b)return;var n=Number(b.dataset.workRemove);URL.revokeObjectURL(picked[n].url);picked.splice(n,1);renderPicked();});
    }

    async function issueForm(itemId,forRepair,options){
      if(!forRepair)return workForm(itemId,options);
      return openReportForm(itemId,'repair');
    }
    async function onClick(e){
      var b=e.target.closest('button');if(!b||b.disabled)return;var card=b.closest('[data-item],[data-issue]'),itemId=card&&(card.dataset.item||card.dataset.issue);
      if(b.hasAttribute('data-execution-quick'))return quickCompleteExecution(b.dataset.executionQuick);
      if(b.hasAttribute('data-work-open'))return workForm(b.dataset.workOpen);
      if(b.hasAttribute('data-work-history'))return showWorkHistory(b.dataset.workHistory);
      if(b.hasAttribute('data-work-preview'))return previewWork(itemId,b.dataset.workPreview);
      if(b.hasAttribute('data-report-preview'))return previewReport(itemId,b);
      if(b.hasAttribute('data-view-dynamic'))return viewDynamic(b.dataset.viewDynamic,b.dataset.sourceItem);
      if(b.hasAttribute('data-detail-tab')){setTab(b.dataset.detailTab);}
      else if(b.hasAttribute('data-section')){setSection(b.dataset.section);}
      else if(b.hasAttribute('data-toggle-section')){var sectionKey=b.dataset.toggleSection;expanded[sectionKey]=!expanded[sectionKey];if(expanded[sectionKey]){activeSection=sectionKey;activeStage=sectionStage(sectionKey);if(sectionKey==='manual'&&zoneNames(task).indexOf(activeZone)<0)activeZone=firstIncompleteZone(task);}saveStage();render();}
      else if(b.hasAttribute('data-stage')){setStage(b.dataset.stage);}
      else if(b.hasAttribute('data-zone-step')){setZone(b.dataset.zoneStep);}
      else if(b.hasAttribute('data-zone-prev')){goZone(-1);}
      else if(b.hasAttribute('data-zone-next')){goZone(1);}
      else if(b.hasAttribute('data-next-incomplete')){goNextIncomplete();}
      else if(b.hasAttribute('data-continue-checks')){continueChecks();}
      else if(b.hasAttribute('data-focus-individual')){focusFirstIndividual();}
      else if(b.hasAttribute('data-enter-manual')){setSection('manual',firstIncompleteZone(task));}
      else if(b.hasAttribute('data-open-filter')){openFilterSheet();}
      else if(b.hasAttribute('data-filter-option')){filter=b.dataset.filterOption;var fz=firstMatchingZone(task);if(fz&&fz!==activeZone)setStage('manual',fz);else render();}
      else if(b.hasAttribute('data-go-zone')){setZone(b.dataset.goZone);}
      else if(b.hasAttribute('data-next-match-zone')){var nz=nextMatchZone(task,activeZone);if(nz)setZone(nz);}
      else if(b.hasAttribute('data-locate-item')){locateItem(b.dataset.locateItem,true);}
      else if(b.hasAttribute('data-open-item')){openItemSheet(b.dataset.openItem);}
      else if(b.hasAttribute('data-open-control')){openItemSheet(b.dataset.openControl);}
      else if(b.hasAttribute('data-control-confirm')){await setItemResult(b.dataset.controlConfirm,'normal',true);toast('控车检查项已确认正常');}
      else if(b.hasAttribute('data-control-filter')){controlFilter=b.dataset.controlFilter;render();}
      else if(b.hasAttribute('data-batch-control')){await runBatchButton(b,batchConfirmControl);}
      else if(b.hasAttribute('data-undo-control')){await undoControlBatch(b.dataset.undoControl);}
      else if(b.hasAttribute('data-self-detail-item')){openSelfItemSheet(b.dataset.selfDetailItem);}
      else if(b.hasAttribute('data-self-filter')){selfFilter=b.dataset.selfFilter;render();}
      else if(b.hasAttribute('data-self-recheck')){await runSelfRecheck(b.dataset.selfRecheck);}
      else if(b.hasAttribute('data-recheck-history')){showRecheckHistory(b.dataset.recheckHistory);}
      else if(b.hasAttribute('data-batch-zone')){await runBatchButton(b,function(){return batchConfirmZone(b.dataset.batchZone);});}
      else if(b.hasAttribute('data-undo-batch')){await undoBatch(b.dataset.undoBatch);}
      else if(b.hasAttribute('data-run-selftest')){await startSelfTest();}
      else if(b.hasAttribute('data-issue-filter')){issueFilter=b.dataset.issueFilter;render();}
      else if(b.hasAttribute('data-issue-preview'))await preview(itemId,Number(b.dataset.issuePreview));
      else if(b.hasAttribute('data-disposal-preview'))await previewDisposal(itemId,Number(b.dataset.disposalPreview));
      else if(b.hasAttribute('data-issue-history'))showIssueHistory(itemId);
      else if(b.hasAttribute('data-view-repair'))showRepair(itemId,b.dataset.viewRepair);
      else if(b.hasAttribute('data-issue-repair'))await repair(itemId);
      else if(b.hasAttribute('data-issue-resolve'))await issueForm(itemId);
      else if(b.hasAttribute('data-next-unchecked')){nextUnchecked();}
      else if(b.hasAttribute('data-start')){
        var startVerification=readVerification();
        if(!startVerification){scan();return;}
        b.disabled=true;
        await startWithVerification(startVerification);
        setTab('work',false);render();toast('任务已开始，车辆核验通过');
      }
      else if(b.hasAttribute('data-scan-confirm')){
        var confirmVerification=readVerification();if(!confirmVerification)throw new Error('车辆核验已过期，请重新扫码');
        await update(function(t){t.scanned=true;t.scannedAt=stamp();t.scanSource='task';t.scanNetwork=confirmVerification.network||'';t.scanDistance=confirmVerification.distance==null?null:confirmVerification.distance;t.scanVerifiedAt=confirmVerification.atText||'';},false);
        clearVerification();render();toast('车辆核验成功');
      }
      else if(b.hasAttribute('data-task-location'))showLocation();
      else if(b.hasAttribute('data-task-materials'))openMaterials();
      else if(b.hasAttribute('data-scan'))scan();
      else if(b.hasAttribute('data-save')){await update(function(t){t.savedAt=stamp();});toast('当前检查进度已保存');}
      else if(b.hasAttribute('data-result')){
        var nextResult=b.dataset.result;if(isExecutionItem(items(get(id)).find(function(x){return x.id===itemId;})))return setItemResult(itemId,nextResult,true);
        await setItemResult(itemId,nextResult,true);
        task=get(id);var target=items(task).find(function(x){return x.id===itemId;}),targetZone=target?zoneOf(target):activeZone,left=zoneState(task,targetZone).individual.length;
        if(nextResult==='normal'||nextResult==='completed'){closeDialog();toast(nextResult==='completed'?'已完成该维护动作':(left?'已确认正常，本区还有 '+left+' 项需逐项确认':'已确认正常'));}
        else{openItemSheet(itemId);toast(nextResult==='abnormal'?'已标记异常，可按需补充现场材料或填写作业记录':'已标记待定，请在提交前改判为正常或异常');}
      }
      else if(b.hasAttribute('data-conclusion')){await update(function(t){t.conclusion=b.dataset.conclusion;},true);render();}
      else if(b.hasAttribute('data-preview'))await preview(itemId,Number(b.dataset.preview));
      else if(b.hasAttribute('data-delete-media')){
        var index=Number(b.dataset.deleteMedia),file=get(id).attachments[itemId][index];var execution=isExecutionItem(items(task).find(function(x){return x.id===itemId;}));
      openDialog('删除现场附件','<p>删除后可重新拍摄；'+'如需报修，请补充现场照片或视频及异常说明。'+'</p>','确认删除',async function(){await update(function(t){t.attachments[itemId]=(t.attachments[itemId]||[]).filter(function(f){return f.key!==file.key;});},true);/* 报修材料保留快照，不清除被报修引用的媒体。 */closeDialog();render();toast('附件已删除');});
      }
      else if(b.hasAttribute('data-repair'))await repair(itemId);
      else if(b.hasAttribute('data-submit'))await submit();
    }
    root.addEventListener('click',function(e){
      if(Date.now()<suppressUntil){e.preventDefault();e.stopPropagation();return;}
      run(function(){return onClick(e);});
    },true);
    bar.addEventListener('click',function(e){
      var moreButton=e.target.closest('[data-task-more]');
      if(moreButton){e.stopPropagation();toggleTaskMoreMenu(moreButton);return;}
      var actionButton=e.target.closest('[data-task-action]');
      if(actionButton){e.stopPropagation();closeTaskMoreMenu();openTaskAction(actionButton.dataset.taskAction);return;}
      run(function(){return onClick(e);});
    });
    document.addEventListener('click',function(e){if(!e.target.closest('.action-more'))closeTaskMoreMenu();});
    document.addEventListener('keydown',function(e){if(e.key==='Escape')closeTaskMoreMenu();});
    root.addEventListener('input',function(e){
      if(!e.target.matches('[data-remark]'))return;
      var node=e.target,card=node.closest('[data-item]');if(!card)return;var itemId=card.dataset.item,value=node.value;
      run(function(){return update(function(t){if(!t.answers[itemId])return;t.answers[itemId].remark=value;t.savedAt=stamp();},true);});
    });
    root.addEventListener('change',function(e){run(async function(){var node=e.target,card=node.closest('[data-item]');if(!card)return;var itemId=card.dataset.item;
      if(node.matches('[data-capture]')){var file=node.files[0];if(!file)return;assertOwner(get(id),true);if(!file.type.startsWith(node.dataset.capture==='video'?'video/':'image/'))throw new Error('请选择对应的照片或视频');node.disabled=true;var key=id+'-'+itemId+'-'+Date.now()+'-'+Math.random().toString(36).slice(2);await mediaStore('put',key,file);try{await update(function(t){if(!t.answers[itemId]||t.answers[itemId].result!=='abnormal')throw new Error('检查结果已变化');(t.attachments[itemId]||(t.attachments[itemId]=[])).push({key:key,type:file.type,name:file.name});},true);}catch(e){await mediaStore('delete',key);throw e;}render();toast('现场材料已保存');}
    });});
    layer.addEventListener('input',function(e){
      var node=e.target,card=node.closest('[data-item]');if(!card)return;
      var isRemark=node.matches('[data-remark]'),isReview=node.matches('[data-review-note]');
      if(!isRemark&&!isReview)return;
      var itemId=card.dataset.item,value=node.value,field=isReview?'reviewNote':'remark';
      run(function(){return update(function(t){if(!t.answers[itemId]){if(isReview)throw new Error('请先选择检查结果');t.answers[itemId]={result:'abnormal'};}t.answers[itemId][field]=value;t.savedAt=stamp();},true);});
    });
    layer.addEventListener('change',function(e){run(async function(){
      var node=e.target,card=node.closest('[data-item]');if(!card||!node.matches('[data-capture]'))return;
      var itemId=card.dataset.item,file=node.files[0];if(!file)return;
      assertOwner(get(id),true);if(!file.type.startsWith(node.dataset.capture==='video'?'video/':'image/'))throw new Error('请选择对应的照片或视频');
      node.disabled=true;var key=id+'-'+itemId+'-'+Date.now()+'-'+Math.random().toString(36).slice(2);await mediaStore('put',key,file);
      try{await update(function(t){if(!t.answers[itemId]||t.answers[itemId].result!=='abnormal')throw new Error('检查结果已变化');(t.attachments[itemId]||(t.attachments[itemId]=[])).push({key:key,type:file.type,name:file.name});},true);}catch(err){await mediaStore('delete',key);throw err;}
      render();openItemSheet(itemId);toast('现场材料已保存');
    });});
    function closeMoreMenus(){layer.querySelectorAll('[data-more-menu]').forEach(function(menu){menu.hidden=true;});layer.querySelectorAll('[data-more-actions]').forEach(function(button){button.setAttribute('aria-expanded','false');});}
    layer.addEventListener('click',function(e){run(async function(){
      var b=e.target.closest('button');
      if(!e.target.closest('[data-more-menu]')&&!e.target.closest('[data-more-actions]'))closeMoreMenus();
      if(e.target.classList.contains('overlay')||(b&&b.hasAttribute('data-close'))){
        if(dialogSubmitting){toast('正在提交，请稍候');return;}
        if(dialogDirtyCheck&&dialogDirtyCheck()){RepairReport.confirmDiscard(function(){closeDialog();},'已填写的内容不会保留');return;}
        closeDialog();return;
      }
      if(b&&b.hasAttribute('data-voice-input')){voiceToggle(b);return;}
      var card=e.target.closest('[data-item],[data-self-sheet],[data-issue]'),iid=card&&(card.dataset.item||card.dataset.selfSheet||card.dataset.issue);
      if(b&&b.hasAttribute('data-report-preview')){await previewReport(iid,b);return;}
      if(b&&b.hasAttribute('data-view-dynamic')){viewDynamic(b.dataset.viewDynamic,b.dataset.sourceItem);return;}
      if(b&&b.hasAttribute('data-execution-quick')){await quickCompleteExecution(b.dataset.executionQuick);closeDialog();return;}
      if(b&&b.hasAttribute('data-work-open')){await workForm(b.dataset.workOpen,{reopen:!!b.closest('[data-item]')});return;}
      if(b&&b.hasAttribute('data-work-history')){showWorkHistory(b.dataset.workHistory);return;}
      if(b&&b.hasAttribute('data-work-preview')){var workItem=b.closest('[data-work-item]');await previewWork(iid||(workItem&&workItem.dataset.workItem),b.dataset.workPreview);return;}
      if(b&&b.hasAttribute('data-sheet-result')){var executionChoice=isExecutionItem(items(get(id)).find(function(x){return x.id===iid;}));await setItemResult(iid,b.dataset.sheetResult,true);if(!executionChoice)openItemSheet(iid);return;}
      if(b&&b.hasAttribute('data-clear-filter')){filter='all';query='';closeDialog();var cz=firstMatchingZone(task);if(cz&&cz!==activeZone)setStage('manual',cz);else render();return;}
      if(b&&b.hasAttribute('data-preview')){await preview(iid,Number(b.dataset.preview));return;}
      if(b&&b.hasAttribute('data-delete-media')){await deleteMedia(iid,Number(b.dataset.deleteMedia));return;}
      if(b&&b.hasAttribute('data-execution-repair')){await startExecutionRepair(b.dataset.executionRepair);return;}
      if(b&&b.hasAttribute('data-more-actions')){var moreMenu=layer.querySelector('[data-more-menu]'),moreOpen=!!(moreMenu&&moreMenu.hidden);closeMoreMenus();if(moreMenu&&moreOpen){moreMenu.hidden=false;b.setAttribute('aria-expanded','true');}return;}
      if(b&&b.hasAttribute('data-more-repair')){closeMoreMenus();if(b.dataset.moreRepair==='execution')await startExecutionRepair(iid);else await repair(iid);return;}
      if(b&&b.hasAttribute('data-more-dynamic')){closeMoreMenus();openDynamicReport(b.dataset.moreDynamic);return;}
      if(b&&b.hasAttribute('data-repair')){await repair(iid);return;}
      if(b&&b.hasAttribute('data-edit-result')){openResultChange(b.dataset.editResult);return;}
      if(b&&b.hasAttribute('data-issue-resolve')){await issueForm(iid,false,{reopen:!!b.closest('[data-item]')});return;}
      if(b&&b.hasAttribute('data-issue-history')){showIssueHistory(iid);return;}
      if(b&&b.hasAttribute('data-view-repair')){showRepair(iid,b.dataset.viewRepair);return;}
      if(b&&b.hasAttribute('data-disposal-preview')){await previewDisposal(iid,Number(b.dataset.disposalPreview));return;}
      if(b&&b.hasAttribute('data-self-recheck')){await runSelfRecheck(b.dataset.selfRecheck);return;}
      if(b&&b.hasAttribute('data-recheck-history')){showRecheckHistory(b.dataset.recheckHistory);return;}
      if(b&&b.hasAttribute('data-scan-match')){if(b.dataset.scanMatch==='false'){toast('车辆不一致，请扫描任务目标车辆');return;}await update(function(t){t.scanned=true;t.scannedAt=stamp();});closeDialog();setTab('work',false);render();toast('目标车辆确认成功');}
    });});
    function canSwipe(){return !layer.children.length&&!selfRunning&&!!root.querySelector('[data-pager-card]');}
    root.addEventListener('pointerdown',function(e){
      if(!canSwipe()||(e.pointerType==='mouse'&&e.button!==0))return;
      var card=e.target.closest('[data-pager-card]');if(!card)return;
      if(e.target.closest('.zone-batch-record button,input,textarea,select,label'))return;
      if(e.clientX<20||e.clientX>window.innerWidth-20)return;
      swipe={active:true,lock:null,x:e.clientX,y:e.clientY,card:card,pointerId:e.pointerId};card.classList.add('swiping');
    });
    root.addEventListener('pointermove',function(e){
      if(!swipe.active||e.pointerId!==swipe.pointerId)return;
      var dx=e.clientX-swipe.x,dy=e.clientY-swipe.y;
      if(!swipe.lock&&(Math.abs(dx)>9||Math.abs(dy)>9))swipe.lock=Math.abs(dx)>Math.abs(dy)*1.15?'x':'y';
      if(swipe.lock!=='x')return;
      if(e.cancelable)e.preventDefault();
      var width=swipe.card.offsetWidth||320,resist=Math.max(-width*.32,Math.min(width*.32,dx));
      swipe.card.style.transition='none';swipe.card.style.transform='translateX('+resist+'px)';
    });
    function endSwipe(e){
      if(!swipe.active||e.pointerId!==swipe.pointerId)return;
      var card=swipe.card,dx=e.clientX-swipe.x,dy=e.clientY-swipe.y,width=card.offsetWidth||320;
      var horizontal=swipe.lock==='x',valid=horizontal&&Math.abs(dx)>Math.max(64,width*.22)&&Math.abs(dx)>Math.abs(dy)*1.15,dir=dx<0?1:-1;
      card.classList.remove('swiping');card.style.transition='';card.style.transform='';
      swipe.active=false;swipe.lock=null;
      if(valid){suppressUntil=Date.now()+450;goZone(dir);}
    }
    root.addEventListener('pointerup',endSwipe);root.addEventListener('pointercancel',endSwipe);
    root.addEventListener('keydown',function(e){
      if(e.target.matches('[data-detail-tab]')&&['ArrowLeft','ArrowRight','Home','End'].includes(e.key)){e.preventDefault();var tabs=['work','issues','info'],index=tabs.indexOf(activeTab),tab=e.key==='Home'?'work':e.key==='End'?'info':tabs[(index+(e.key==='ArrowRight'?1:2))%3];setTab(tab);root.querySelector('[data-detail-tab="'+tab+'"]').focus();return;}
      var pager=root.querySelector('[data-pager-card]');
      if(pager&&pager.offsetParent!==null&&!layer.children.length&&(e.key==='ArrowLeft'||e.key==='ArrowRight')&&!e.target.matches('input,textarea,select')){e.preventDefault();goZone(e.key==='ArrowRight'?1:-1);}
    });
    document.addEventListener('keydown',function(e){if(!layer.children.length)return;if(e.key==='Escape'){if(dialogSubmitting){toast('正在提交，请稍候');return;}if(dialogDirtyCheck&&dialogDirtyCheck()){RepairReport.confirmDiscard(function(){closeDialog();},'已填写的内容不会保留');return;}closeDialog();return;}if(e.key==='Tab'){var focus=Array.from(layer.querySelectorAll('button,a,input,textarea,select')).filter(function(n){return !n.disabled&&n.offsetParent!==null;}),first=focus[0],last=focus[focus.length-1];if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}}});
    window.addEventListener('storage',function(e){if(e.key===KEY){var preserve=!!layer.querySelector('#workAction,#actualMeasure,#repairDescription,#reportNote');if(!preserve)closeDialog();render();if(preserve)toast('异常处置状态已变化，保存前将重新校验');}});window.addEventListener('resize',updateStickyOffsets);window.addEventListener('pagehide',revoke);window.addEventListener('pageshow',function(e){if(e.persisted)render();});
    setInterval(function(){var fresh=get(id);if(fresh.status!==task.status){if(dialogDirtyCheck&&dialogDirtyCheck())return;closeDialog();render();}},15000);render();
    if(!standalone&&focusItem&&items(task).some(function(x){return x.id===focusItem;}))openItemSheet(focusItem);
    if(params.get('scanResult')==='1'&&verification){
      if(!task.ownerId)run(async function(){await startWithVerification(verification);setTab('work',false);render();toast('车辆核验通过，任务已开始');});
      else setTimeout(function(){toast('车辆核验通过');},0);
    }
  }
  document.addEventListener('DOMContentLoaded',function(){
    var page=document.body.dataset.page;
    if(page==='today')return;
    if(['scan','vehicle-tasks','materials','dynamic-orders','dynamic-order-detail'].includes(page))return;
    if(!['project-manager','safety-officer'].includes(role)){capsule('周期运维任务',function(){location.href='city-steward-home.html?choose=1';});var el=document.getElementById('detailRoot')||document.getElementById('taskList');el.innerHTML='<div class="empty"><p>当前角色没有周期运维任务权限</p><a href="city-steward-home.html?choose=1">选择工作角色</a></div>';var bar=document.getElementById('actionBar');if(bar)bar.hidden=true;var scanBtn=document.getElementById('scanBtn');if(scanBtn)scanBtn.hidden=true;return;}
    try{if(page==='issues')window.MaintenanceIssues.init();else if(page==='list')listInit();else if(page==='detail'||page==='issue-detail')detailInit();}catch(e){toast(e.message);}
  });
})();
