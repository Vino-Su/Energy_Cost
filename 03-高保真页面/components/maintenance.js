(function () {
  'use strict';
  var KEY = 'kuwash-maintenance-v2', CHECK_MODEL_VERSION = 'v4-x1sw-control', DATA = window.MAINTENANCE_DATA || [];
  var LABELS = {pending:'待开始',running:'进行中',overdue:'已逾期',completed:'已完成','late-completed':'逾期完成',invalid:'已失效'};
  var GROUPS = [{key:'pending',label:'待开始',statuses:['pending','overdue']},{key:'running',label:'进行中',statuses:['running']},{key:'completed',label:'已完成',statuses:['completed','late-completed']},{key:'invalid',label:'已失效',statuses:['invalid']}];
  var MEASURES = ['标定','更换','清理','加注','调整','维修'];
  var params = new URLSearchParams(location.search), role = params.get('role');
  // 维保页面只使用项目内的维保角色，避免被地图场景角色（驾驶员/巡查员）覆盖。
  var maintenanceRoles = CityStewardRole.getCurrentProjectRoles().filter(function (item) {
    return ['project-manager', 'safety-officer'].indexOf(item.id) >= 0;
  });
  if (!['project-manager', 'safety-officer'].includes(role) || !maintenanceRoles.some(function (item) { return item.id === role; })) {
    role = maintenanceRoles.length ? maintenanceRoles[0].id : CityStewardRole.getCurrentRole().id;
  }
  CityStewardRole.setRole(role);
  var actor = role === 'safety-officer' ? {id:'demo-safety',name:'王莉（应急运维员）'} : {id:'demo-manager',name:'陈志远（项目经理）'};
  var project = CityStewardCommon.getCurrentProject();
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]}); }
  function toast(msg) { var el=document.getElementById('toast');clearTimeout(toast.timer);el.classList.remove('actionable');el.textContent=msg;el.classList.add('show');toast.timer=setTimeout(function(){el.classList.remove('show');},2600); }
  function migrateText(value) { if(value&&typeof value==='object')Object.keys(value).forEach(function(k){if(typeof value[k]==='string')value[k]=value[k].replace(/安全员/g,'应急运维员');else migrateText(value[k]);});return value; }
  function read() { try { return migrateText(JSON.parse(localStorage.getItem(KEY)||'{}')); } catch(e) { throw new Error('无法读取已保存的任务，请检查浏览器存储设置'); } }
  function write(value) { try { localStorage.setItem(KEY,JSON.stringify(value)); } catch(e) { throw new Error('进度保存失败，请检查浏览器存储空间后重试'); } }
  function normalize(task,now) {
    var t=JSON.parse(JSON.stringify(task));now=now||Date.now();
    if (['pending','running','overdue'].includes(t.status) && new Date(t.deadlineAt).getTime() <= now) t.status=t.type==='日例保'&&!t.ownerId?'invalid':'overdue';
    t.statusText=LABELS[t.status];return t;
  }
  // X1-SW 任务以数据文件中的检查方式（车辆自检/控车检查/人工检查）为准：本地快照版本不匹配时丢弃其执行数据，避免旧快照覆盖目录配置导致日例保仅显示人工检查。
  function structureChanged(source,saved){return !!(saved.type&&saved.type!==source.type||saved.cycle&&saved.cycle!==source.cycle||saved.network&&saved.network!==source.network||saved.plate&&saved.plate!==source.plate||saved.plan&&saved.plan!==source.plan);}
  function get(id) { var source=DATA.find(function(t){return t.id===id;});if(!source)return null;var saved=read()[id]||{};if(source.generationVersion&&saved.generationVersion!==source.generationVersion)saved={};else if(structureChanged(source,saved))saved={};if(/^M-X1SW-/.test(id)&&saved.systems&&saved.checkModelVersion!==CHECK_MODEL_VERSION){saved=Object.assign({},saved);delete saved.systems;delete saved.answers;delete saved.attachments;delete saved.repairs;delete saved.issueHandling;delete saved.selfTest;}return normalize(Object.assign({},source,saved)); }
  function all() { return DATA.map(function(t){return get(t.id);}).filter(function(t){return t.projectId===project.id;}); }
  function items(t) { return t.systems.reduce(function(a,s){return a.concat(s.items.map(function(x){return Object.assign({system:s.name},x);}));},[]); }
  function checkMode(x) { return x && (x.checkMode === 'self' || x.checkMode === 'control') ? x.checkMode : 'manual'; }
  function selfCapable(x) { return checkMode(x) === 'self'; }
  function controlCapable(x) { return checkMode(x) === 'control'; }
  function modeLabel(mode) { return mode === 'self' ? '车辆自检' : mode === 'control' ? '控车检查' : '人工检查'; }
  var ZONES = window.MAINTENANCE_ZONE_ORDER || ['车身与感知','电气与舱门','水路与加注口','轮胎与底盘','边刷作业区','滚刷与后仓','功能测试'];
  function zoneOf(x) { return x.route || '其他区域'; }
  function selfResult(t,x) { return (t.selfTest&&t.selfTest.results&&t.selfTest.results[x.id])||null; }
  function autoDone(t,x) { var r=selfResult(t,x);return checkMode(x)==='self'&&!!r&&r.result==='normal'&&r.status!=='unreturned'; }
  function zoneList(t) { var status=(t.selfTest&&t.selfTest.status)||'idle';return items(t).filter(function(x){var mode=checkMode(x),sr=selfResult(t,x);if(mode==='control')return false;if(mode==='self'){if(!sr)return status==='failed'||status==='partial';return sr.result!=='normal'||sr.status==='unreturned'||sr.result==='unreturned';}return !autoDone(t,x);}); }
  function zoneItems(t,zone) { return zoneList(t).filter(function(x){return zoneOf(x)===zone;}); }
  function zoneNames(t) { var names=ZONES.slice(),list=zoneList(t);list.forEach(function(x){if(names.indexOf(zoneOf(x))<0)names.push(zoneOf(x));});return names.filter(function(z){return zoneItems(t,z).length>0;}); }
  function humanResult(t,x) { return !!(t.answers[x.id]&&t.answers[x.id].result); }
  function vehicleIssue(t,x) { if(checkMode(x)!=='self')return null;var sr=selfResult(t,x);if(!sr)return 'unreturned';if(sr.status==='unreturned'||sr.result==='unreturned')return 'unreturned';if(sr.result==='abnormal')return 'abnormal';return null; }
  function batchEligible(t,x) { if(humanResult(t,x)||x.critical)return false;if(checkMode(x)!=='manual')return false;return true; }
  function controlItems(t) { return items(t).filter(controlCapable); }
  function controlSummary(t) { var list=controlItems(t),answers=t.answers||{},confirmed=list.filter(function(x){return humanResult(t,x);}),normal=confirmed.filter(function(x){return answers[x.id].result==='normal';}).length,abnormal=confirmed.filter(function(x){return answers[x.id].result==='abnormal';}).length,unknown=confirmed.filter(function(x){return answers[x.id].result==='unknown';}).length,pending=list.length-confirmed.length;return {list:list,total:list.length,confirmed:confirmed.length,normal:normal,abnormal:abnormal,unknown:unknown,pending:pending,status:!list.length?'none':!confirmed.length?'idle':pending?'running':'completed'}; }
  function controlBatchEligible(t,x) { return !humanResult(t,x); }
  function latestControlBatch(t) { var list=(t.batchConfirmations||[]).filter(function(b){return b.scope==='control'&&b.status==='active';});return list.length?list[list.length-1]:null; }
  function selfSummary(t) { var list=items(t),res=(t.selfTest&&t.selfTest.results)||{},status=(t.selfTest&&t.selfTest.status)||'idle',done=['completed','failed','partial'].indexOf(status)>-1,pure=list.filter(function(x){return checkMode(x)==='self';}),all=pure,returned=all.filter(function(x){return !!res[x.id];}).length,passed=all.filter(function(x){return res[x.id]&&res[x.id].result==='normal'&&res[x.id].status!=='unreturned';}).length,abnormal=all.filter(function(x){return res[x.id]&&res[x.id].result==='abnormal';}).length,unreturned=done?all.filter(function(x){return !res[x.id]||res[x.id].status==='unreturned'||res[x.id].result==='unreturned';}).length:0;return {pure:pure.length,total:all.length,returned:returned,passed:passed,abnormal:abnormal,unreturned:unreturned,status:status}; }
  function zonesUnlocked(t) { var s=selfSummary(t);return !s.total||['completed','failed','partial'].indexOf(s.status)>-1; }
  function flowSummary(t) { var list=items(t),zones=zoneList(t),answers=t.answers||{},self=selfSummary(t),control=controlSummary(t),abnormal=list.filter(function(x){return answers[x.id]&&answers[x.id].result==='abnormal';}).length,done=list.filter(function(x){return (answers[x.id]&&answers[x.id].result)||autoDone(t,x);}).length,zonePending=zones.filter(function(x){return !humanResult(t,x);});return {total:list.length,done:done,pending:list.length-done,abnormal:abnormal,self:self,control:control,zoneTotal:zones.length,zoneDone:zones.length-zonePending.length,zonePending:zonePending.length,batchPending:zonePending.filter(function(x){return batchEligible(t,x);}).length,individualPending:zonePending.filter(function(x){return !batchEligible(t,x);}).length,criticalPending:zonePending.filter(function(x){return !!x.critical;}).length,controlPending:control.pending,zonesUnlocked:zonesUnlocked(t)}; }
  // 人工检查的应检总量：人工项 + 已转人工的自检异常/未返回项；不随完成进度缩减，用于阶段进度展示。
  function manualDemand(t){var unlocked=zonesUnlocked(t);return items(t).filter(function(x){var mode=checkMode(x);if(mode==='manual')return true;if(mode==='self')return unlocked&&!!vehicleIssue(t,x);return false;});}
  function manualSummary(t){var list=manualDemand(t),done=list.filter(function(x){return humanResult(t,x);}).length;return {total:list.length,done:done,pending:list.length-done};}
  function zoneState(t,zone) { var list=zoneItems(t,zone),answers=t.answers||{},done=list.filter(function(x){return humanResult(t,x);}),abnormal=done.filter(function(x){return answers[x.id].result==='abnormal';}),pending=list.filter(function(x){return !humanResult(t,x);}),batchable=pending.filter(function(x){return batchEligible(t,x);}),individual=pending.filter(function(x){return !batchEligible(t,x);}),vehicleIssues=list.filter(function(x){return !!vehicleIssue(t,x);});return {list:list,total:list.length,done:done.length,abnormal:abnormal.length,pending:pending.length,batchable:batchable,individual:individual,vehicleIssues:vehicleIssues.length}; }
  function issueCounts(t) {
    var answers=t.answers||{},handling=t.issueHandling||{};
    var list=items(t).filter(function(x){return answers[x.id]&&answers[x.id].result==='abnormal';});
    return {done:list.filter(function(x){return handling[x.id]&&handling[x.id].status==='resolved';}).length,total:list.length};
  }
  function finished(t) { return ['completed','late-completed','invalid'].includes(t.status); }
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
  function owns(t) { return !finished(t)&&t.ownerId===actor.id; }
  function editable(t) { return owns(t)&&t.scanned; }
  function stamp() { return new Date().toLocaleString('sv-SE',{timeZone:'Asia/Shanghai'}).slice(0,16); }
  function locSuffix() { var loc=params.get('loc');return loc?'&loc='+encodeURIComponent(loc):''; }
  function listUrl(group) { return 'maintenance-tasks.html?role='+encodeURIComponent(role)+(group?'&group='+group:'')+locSuffix(); }
  function todayUrl() { return 'maintenance-today.html?role='+encodeURIComponent(role)+locSuffix(); }
  function detailUrl(id) { return 'maintenance-task-detail.html?id='+encodeURIComponent(id)+'&role='+encodeURIComponent(role)+locSuffix(); }
  function icon(name) { var paths={scan:'<path d="M4 8V4h4m8 0h4v4m0 8v4h-4M8 20H4v-4M8 8h8v8H8z"/>',camera:'<path d="M4 7h3l2-2h6l2 2h3v12H4z"/><circle cx="12" cy="13" r="3"/>',video:'<rect x="3" y="6" width="12" height="12" rx="2"/><path d="m15 10 6-3v10l-6-3"/>',check:'<path d="m5 12 4 4L19 6"/>',search:'<circle cx="10.8" cy="10.8" r="6.5"/><path d="m16 16 4.5 4.5"/>',empty:'<path d="M6 3h12l3 4v14H3V7l3-4ZM3 7h18M8 12h8M8 16h5"/>',wrench:'<path d="M14.7 6.3a4 4 0 0 0-5.2 5.2L3 18l3 3 6.5-6.5a4 4 0 0 0 5.2-5.2l-2.6 2.6-2.4-2.4z"/>',box:'<path d="M3 7l9-4 9 4v10l-9 4-9-4z"/><path d="M3 7l9 4 9-4M12 11v10"/>'};return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">'+paths[name]+'</svg>'; }
  function tag(t) { return '<span class="tag '+t.status+'">'+t.statusText+'</span>'; }
  var ISSUE_LABELS={pending:'待处理',reported:'已报修',resolved:'已解决'};
  function anomalies(t){return items(t).filter(function(x){return t.answers[x.id]&&t.answers[x.id].result==='abnormal';});}
  function handling(t,itemId){return (t.issueHandling||{})[itemId]||{};}
  function activeRepair(t,itemId){var r=t.repairs[itemId];return r&&!['cancelled','not-fixed','repaired'].includes(r.status);}
  function issueStatus(t,itemId){return handling(t,itemId).status==='resolved'?'resolved':activeRepair(t,itemId)?'reported':'pending';}
  function canHandle(t){return ['project-manager','safety-officer'].includes(role)&&t.projectId===project.id&&t.scanned&&['running','overdue','completed','late-completed'].includes(t.status);}
  function issuesUrl(){return 'maintenance-issues.html?role='+encodeURIComponent(role);}
  window.MaintenanceTasks={all:all,get:get,startTask:startTask,anomalies:anomalies,issueCounts:issueCounts,handling:handling,issueStatus:issueStatus,canHandle:canHandle,actor:actor,role:role,esc:esc,icon:icon,labels:ISSUE_LABELS,key:KEY,detailUrl:detailUrl,todayUrl:todayUrl,scanUrl:scanUrl,todayKey:todayKey,inToday:inToday,isMineTask:isMineTask,taskKind:taskKind,taskTools:taskTools,taskMaterials:taskMaterials};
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
    capsule('日常维护任务',function(){location.href='maintenance-workspace.html?tab=service&role='+encodeURIComponent(role);});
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
      document.getElementById('taskList').innerHTML=shown.length?shown.map(function(t){var issues=issueCounts(t);return '<a class="task-card" href="'+detailUrl(t.id)+'" data-id="'+t.id+'"><span class="card-heading"><strong class="card-title" title="'+esc(t.plan)+' · '+esc(t.network)+'"><span class="plan-name">'+esc(t.plan)+'</span><span class="network-id">'+esc(t.network)+'</span></strong>'+tag(t)+'</span><span class="card-meta"><span>'+esc(t.type)+'</span><span class="meta-sep" aria-hidden="true">·</span><span>'+esc(t.cycle)+'</span><span class="meta-sep" aria-hidden="true">·</span><span class="meta-issues">异常项 '+issues.done+'/'+issues.total+'</span></span>'+(t.status==='completed'||t.status==='late-completed'?'<span class="card-deadline">完成时间 '+esc(t.completedAt||'—')+'</span>':'<span class="card-deadline '+(t.status==='overdue'?'late':'')+'">截止时间 '+esc(t.deadline)+'</span>')+'</a>';}).join(''):'<div class="empty">'+icon('empty')+'<p>暂无符合条件的维护任务</p></div>';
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
    var id=params.get('id')||DATA[0].id,task=get(id),root=document.getElementById('detailRoot'),bar=document.getElementById('actionBar'),layer=document.getElementById('dialogLayer'),objectUrls=[],lastFocus;
    var standalone=document.body.dataset.page==='issue-detail',focusItem=params.get('item');
    var activeTab=params.get('tab')==='issues'?'issues':'work',filter='all',query='',tabScroll={work:0,issues:0,info:0},issueFilter='pending',verification=null;
    var activeStage='',activeSection='',activeZone='',manualEntered=false,selfFilter='all',controlFilter='all',expanded={self:true,control:true,manual:true,summary:false},selfRunning=false,selfCheckingId='',pagerAnim='',scrollAfterRender='',stageInitialized=false,suppressUntil=0,swipe={active:false,lock:null,x:0,y:0,card:null,pointerId:null};
    var restoreState=null;
    function stageKey(){return 'kuwash-maintenance-stage-'+id;}
    function saveStage(){try{sessionStorage.setItem(stageKey(),JSON.stringify({stage:activeStage,section:activeSection,zone:activeZone,manualEntered:manualEntered}));}catch(e){}}
    function readStage(){try{var s=JSON.parse(sessionStorage.getItem(stageKey())||'null');if(!s)return;if(['self','manual','summary'].includes(s.stage))activeStage=s.stage;if(['self','control','manual','summary'].includes(s.section))activeSection=s.section;if(s.zone)activeZone=s.zone;manualEntered=!!s.manualEntered;}catch(e){}}
    function firstIncompleteZone(t){var names=zoneNames(t);return names.find(function(z){var zs=zoneState(t,z);return zs.pending>0;})||names[0]||'';}
    function sectionStage(section){return section==='manual'?'manual':section==='summary'?'summary':'self';}
    function resolveStage(t){
      var names=zoneNames(t),self=selfSummary(t),unlocked=zonesUnlocked(t),flow=flowSummary(t);
      if(!activeSection)activeSection=activeStage||'self';
      if(activeSection==='control'&&(!unlocked||!controlItems(t).length))activeSection=self.total?'self':'summary';
      if(activeSection==='manual'&&(!unlocked||!names.length))activeSection=self.total?'self':'summary';
      if(activeSection==='self'&&!self.total&&controlItems(t).length)activeSection='control';
      activeStage=sectionStage(activeSection);
      if(activeStage==='manual'&&names.indexOf(activeZone)<0)activeZone=firstIncompleteZone(t);
      if(flow.zonePending===0&&flow.controlPending===0)expanded.summary=true;
    }
    function setSection(section,zone){
      task=get(id);var self=selfSummary(task),names=zoneNames(task),unlocked=zonesUnlocked(task);
      if((section==='manual'||section==='control')&&!unlocked){toast(self.status==='running'?'车辆自检进行中，请稍候':'请先完成车辆自检，或等待自检结果转人工');return;}
      if(section==='manual'&&!names.length){section='summary';}
      if(section==='self'&&!self.total&&controlItems(task).length)section='control';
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
    function detailBack(){return standalone?issuesUrl():params.get('from')==='today'?todayUrl():params.get('from')==='scan'?vehicleTasksUrl():params.get('from')==='issues'?issuesUrl():listUrl();}
    capsule(standalone?'日常维护异常详情':'日常维护任务详情',function(){location.href=detailBack();});
    if(!task||task.projectId!==project.id){root.innerHTML='<div class="empty">'+icon('empty')+'<p>任务不存在或不属于当前项目</p><a href="'+detailBack()+'">返回任务列表</a></div>';bar.hidden=true;return;}
    function info(k,v){return '<div class="info-row"><span>'+k+'</span><span>'+esc(v||'—')+'</span></div>';}
    function assertOwner(t,scan){if(!owns(t))throw new Error(finished(t)?'任务已结束，无法修改':'任务由其他人员执行，当前仅支持查看');if(scan&&!t.scanned)throw new Error('请先扫码确认目标车辆');}
    async function update(fn,scan){task=await transact(id,function(t){assertOwner(t,scan);fn(t);});return task;}
    async function startWithVerification(v){
      await transact(id,function(t){if(finished(t))throw new Error('任务已结束');if(t.ownerId&&t.ownerId!==actor.id)throw new Error('任务已由 '+t.executor+' 开始');t.ownerId=actor.id;t.executor=actor.name;t.startedAt=stamp();if(t.status!=='overdue')t.status='running';t.scanned=true;t.scannedAt=stamp();t.scanSource='task';t.scanNetwork=v.network||'';t.scanDistance=v.distance==null?null:v.distance;t.scanVerifiedAt=v.atText||'';});
      clearVerification();
    }
    function unresolved(t){return anomalies(t).filter(function(x){return issueStatus(t,x.id)!=='resolved';}).length;}
    function assertHandling(t,itemId){
      if(!canHandle(t))throw new Error('仅当前项目的项目经理、应急运维员可在车辆核验后处理有效任务异常');
      if(!t.answers[itemId]||t.answers[itemId].result!=='abnormal')throw new Error('该检查项已不是异常，请刷新后重试');
      if(issueStatus(t,itemId)==='resolved')throw new Error('该异常已解决，请勿重复处理');
    }
    function logIssue(t,itemId,status,action,note,measure,media){
      t.issueHandling=t.issueHandling||{};var h=t.issueHandling[itemId]||(t.issueHandling[itemId]={history:[]});
      h.status=status;h.updatedAt=stamp();h.handler=actor.name;h.note=note;
      if(measure)h.measure=measure;if(media&&media.length)h.media=media;if(status==='resolved')h.resolvedAt=h.updatedAt;
      (h.history||(h.history=[])).push({action:action,note:note,measure:measure||'',media:media||[],actor:actor.name,at:h.updatedAt});
    }
    async function updateIssue(itemId,fn){task=await transact(id,function(t){assertHandling(t,itemId);fn(t);});return task;}
    function run(action){return Promise.resolve().then(action).catch(function(error){toast(error.message);task=get(id);render();});}
    function toastAction(message,label,onAction) {
      var el=document.getElementById('toast');clearTimeout(toast.timer);el.classList.add('show','actionable');el.innerHTML='<span>'+esc(message)+'</span><button type="button">'+esc(label)+'</button>';
      el.querySelector('button').addEventListener('click',function(){el.classList.remove('show','actionable');el.innerHTML='';clearTimeout(toast.timer);run(onAction);});
      toast.timer=setTimeout(function(){el.classList.remove('show','actionable');el.innerHTML='';},6000);
    }
    async function batchConfirmZone(zone) {
      if(!editable(task))throw new Error('请先核验车辆并开始任务');
      task=get(id);
      var eligible=zoneItems(task,zone).filter(function(x){return batchEligible(task,x);});
      if(!eligible.length){var zs0=zoneState(task,zone);throw new Error(zs0.pending?'本区剩余 '+zs0.pending+' 项需逐项确认，不参与本区确认':'本区暂无可确认的检查项');}
      var confirmedAt=stamp(),batch={id:'B'+Date.now(),zone:zone,itemIds:[],confirmedBy:actor.name,confirmedAt:confirmedAt,status:'active'};
      await update(function(t){
        var fresh=zoneItems(t,zone).filter(function(x){return batchEligible(t,x);});
        if(!fresh.length)throw new Error('本区可确认项已变化，请刷新后重试');
        batch.itemIds=fresh.map(function(x){return x.id;});
        fresh.forEach(function(x){t.answers[x.id]=Object.assign({},t.answers[x.id]||{},{result:'normal',resultSource:'batch',batchId:batch.id,confirmedBy:actor.name,confirmedAt:confirmedAt});});
        (t.batchConfirmations||(t.batchConfirmations=[])).push(batch);t.savedAt=confirmedAt;
      });
      task=get(id);
      var zs=zoneState(task,zone),extra=zs.individual.length?'；'+zs.individual.length+' 项需逐项确认':'';
      render();toastAction('已确认本区 '+batch.itemIds.length+' 项无异常'+extra,'撤销',function(){return undoBatch(batch.id);});
    }
    async function undoBatch(batchId) {
      if(!editable(task))throw new Error('任务当前不可撤销');
      var zone=zoneOfBatch(batchId);
      await update(function(t){
        var batch=(t.batchConfirmations||[]).find(function(b){return b.id===batchId&&b.status==='active';});
        if(!batch)throw new Error('该批次已撤销或不存在');
        batch.itemIds.forEach(function(itemId){var a=t.answers[itemId];if(a&&a.batchId===batchId&&a.result==='normal')delete t.answers[itemId];});
        batch.status='undone';batch.undoneAt=stamp();batch.undoneBy=actor.name;t.savedAt=batch.undoneAt;
      });
      if(zone){activeZone=zone;activeSection='manual';activeStage='manual';expanded.manual=true;}saveStage();render();toast('已撤销本区确认，相关检查项恢复待检查');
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
        fresh.forEach(function(x){t.answers[x.id]=Object.assign({},t.answers[x.id]||{},{result:'normal',resultSource:'control-batch',batchId:batch.id,confirmedBy:actor.name,confirmedAt:confirmedAt});});
        (t.batchConfirmations||(t.batchConfirmations=[])).push(batch);t.savedAt=confirmedAt;
      });
      task=get(id);controlFilter='all';render();
      toastAction('已批量确认控车检查 '+batch.itemIds.length+' 项','撤销',function(){return undoControlBatch(batch.id);});
    }
    async function undoControlBatch(batchId){
      if(!editable(task))throw new Error('任务当前不可撤销');
      await update(function(t){
        var batch=(t.batchConfirmations||[]).find(function(b){return b.id===batchId&&b.scope==='control'&&b.status==='active';});
        if(!batch)throw new Error('该批次已撤销或不存在');
        batch.itemIds.forEach(function(itemId){var a=t.answers[itemId];if(a&&a.batchId===batchId&&a.result==='normal')delete t.answers[itemId];});
        batch.status='undone';batch.undoneAt=stamp();batch.undoneBy=actor.name;t.savedAt=batch.undoneAt;
      });
      task=get(id);render();toast('已撤销控车批量确认，相关检查项恢复待确认');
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
    function rowState(t,x) {
      var a=t.answers[x.id]||{},mode=checkMode(x),issue=vehicleIssue(t,x);
      if(a.result==='normal')return {key:'normal',label:a.resultSource==='vehicle'?'正常 · 车辆':'正常'};
      if(a.result==='abnormal')return {key:'abnormal',label:'异常'};
      if(a.result==='unknown')return {key:'unknown',label:'待定'};
      if(issue)return {key:'vehicle',label:issue==='unreturned'?'车端未返回':'车端异常',vehicle:issue};
      if(mode==='control')return {key:'pending',label:'待确认'};
      return {key:'pending',label:'待检查'};
    }
    function resultFilter(state) { return state.key==='pending'||state.key==='confirm'||state.key==='vehicle'?'pending':state.key; }
    function selfRowState(t,x){
      var sr=selfResult(t,x),st=(t.selfTest&&t.selfTest.status)||'idle';
      if(selfCheckingId===x.id)return {key:'checking',label:'检测中',sub:''};
      if(!sr)return st==='idle'||st==='running'?{key:'pending',label:'待检测',sub:''}:{key:'unreturned',label:'未返回',sub:'已转人工'};
      if(sr.status==='unreturned'||sr.result==='unreturned'){
        var missAnswer=t.answers[x.id];
        if(missAnswer&&missAnswer.result)return {key:missAnswer.result,label:'已确认 · '+(missAnswer.result==='normal'?'正常':missAnswer.result==='abnormal'?'异常':'待定'),sub:'未返回'};
        return {key:'unreturned',label:'未返回',sub:'已转人工'};
      }
      if(sr.result==='abnormal'){var badAnswer=t.answers[x.id];if(badAnswer&&badAnswer.result)return {key:badAnswer.result,label:'已确认 · '+(badAnswer.result==='normal'?'正常':badAnswer.result==='abnormal'?'异常':'待定'),sub:'车端异常'};return {key:'abnormal',label:'异常',sub:'已转人工'};}
      return {key:'passed',label:'通过',sub:''};
    }
    function searchText(x){return [x.part,x.name,x.standard,x.method,x.system,zoneOf(x)].join(' ').toLowerCase();}
    function matchesFilter(t,x){
      var q=query.trim().toLowerCase();if(q&&searchText(x).indexOf(q)<0)return false;
      var a=t.answers[x.id]||{};
      if(filter==='pending')return !a.result;
      if(filter==='abnormal')return a.result==='abnormal'||(!a.result&&vehicleIssue(t,x)==='abnormal');
      if(filter==='critical')return !!x.critical&&!a.result;
      return true;
    }
    function filterActive(){return filter!=='all'||!!query.trim();}
    function rowBadges(x,self) {
      var mode=checkMode(x),html=mode==='manual'?'':'<span class="check-mode-badge '+mode+'">'+modeLabel(mode)+'</span>';
      if(x.critical)html+='<span class="check-critical">关键项</span>';
      if(mode!=='manual'&&self&&(self.status==='unreturned'||self.result==='unreturned'))html+='<span class="check-route danger">车端未返回</span>';
      return html;
    }
    function renderAbnormalBlock(t,x,a,can,readOnly) {
      var files=t.attachments[x.id]||[],repair=t.repairs[x.id],html='<div class="abnormal-form"><div class="field-label"><b class="required">*</b>现场照片 / 视频</div><div class="media-grid">'+files.map(function(f,n){var video=f.type.startsWith('video/');return '<div class="media-tile"><button type="button" class="media-open" data-preview="'+n+'" aria-label="查看现场'+(video?'视频':'照片')+'">'+(video?'<video muted playsinline preload="metadata" data-media-key="'+esc(f.key)+'"></video>':'<img alt="现场照片" data-media-key="'+esc(f.key)+'">')+'</button><span class="media-kind">'+(video?'视频':'照片')+'</span>'+(!readOnly&&can?'<button type="button" class="media-delete" data-delete-media="'+n+'" aria-label="删除现场附件">×</button>':'')+'</div>';}).join('')+'</div>';
      if(!readOnly&&can)html+='<div class="capture-actions"><label class="capture-label">'+icon('camera')+'现场拍照<input class="capture-input" type="file" accept="image/*" capture="environment" data-capture="photo" aria-label="现场拍照"></label><label class="capture-label">'+icon('video')+'现场录像<input class="capture-input" type="file" accept="video/*" capture="environment" data-capture="video" aria-label="现场录像"></label></div><p class="field-hint">至少补充一份现场照片或视频，支持分别预览、删除。</p>';
      if(readOnly)html+='<div class="read-result"><p>异常说明：'+esc(a.remark||'—')+'</p></div>';
      else html+='<label class="field"><span>异常说明<span class="optional">选填</span></span><textarea data-remark '+(!can?'disabled':'')+' placeholder="补充检查发现的异常情况" aria-label="检查项异常说明">'+esc(a.remark||'')+'</textarea></label>';
      var h=handling(t,x.id),status=issueStatus(t,x.id),actions='';
      if(status==='resolved')html+='<div class="issue-latest"><b>处置结果 · 已解决</b><p>'+esc(h.measure||'维修')+(h.note?' · '+esc(h.note):'')+'</p><small>记录人：'+esc(h.handler)+' · 时间：'+esc(h.updatedAt)+'</small>'+(h.media&&h.media.length?'<div class="issue-media-list">'+issueDisposalMedia(t,x.id)+'</div>':'')+'</div>';
      if(repair)html+='<p class="repair-record">关联报修单 · '+esc(repair.no)+'</p>';
      if(!readOnly&&can&&status!=='resolved'){if(!repair)actions+='<button type="button" class="issue-action" data-repair>报修</button>';actions+='<button type="button" class="issue-action emphasis" data-issue-resolve>录入处置结果</button>';}
      if(actions)html+='<div class="issue-card-actions">'+actions+'</div>';
      return html+'</div>';
    }
    function latestBatch(t,zone) { var list=(t.batchConfirmations||[]).filter(function(b){return b.zone===zone&&b.status==='active';});return list.length?list[list.length-1]:null; }
    function renderSelfRow(t,x) {
      var state=selfRowState(t,x),issue=zonesUnlocked(t)&&!!vehicleIssue(t,x);
      return '<li class="self-row self-row-'+state.key+'" data-self-item="'+x.id+'"><button type="button" class="self-row-main" data-self-detail-item="'+x.id+'" aria-label="'+esc(x.part+' '+x.name+'，'+state.label)+'"><span class="self-row-copy"><span class="self-row-part">'+esc(x.part)+'</span><b>'+esc(x.name)+'</b>'+(issue?'<span class="self-row-tag">已转人工</span>':'')+'</span><span class="self-row-status"><span class="self-badge '+state.key+'">'+esc(state.label)+'</span>'+(state.sub?'<small>'+esc(state.sub)+'</small>':'')+'</span></button></li>';
    }
    function selfVisibleItems(t) {
      var list=items(t).filter(selfCapable);
      if(selfFilter==='issue')return list.filter(function(x){var k=selfRowState(t,x).key;return k==='abnormal'||k==='unreturned';});
      if(selfFilter==='passed')return list.filter(function(x){var k=selfRowState(t,x).key;return k==='passed'||k==='normal';});
      return list;
    }
    function renderSelfFilter(t) {
      var s=selfSummary(t);if(s.status==='idle'||s.status==='running')return '';
      var filters=[['all','全部 '+s.total],['issue','异常/未返回 '+(s.abnormal+s.unreturned)],['passed','已通过 '+s.passed]];
      return '<div class="self-filter" role="group" aria-label="筛选自检项">'+filters.map(function(f){return '<button type="button" data-self-filter="'+f[0]+'" class="'+(selfFilter===f[0]?'active':'')+'" aria-pressed="'+String(selfFilter===f[0])+'">'+f[1]+'</button>';}).join('')+'</div>';
    }
    function renderSelfCard(t) {
      var s=selfSummary(t);if(!s.total)return '';
      var rows=selfVisibleItems(t).map(function(x){return renderSelfRow(t,x);}).join('');
      if(!rows)rows='<li class="self-row-empty">当前筛选无自检项</li>';
      return renderSelfFilter(t)+'<ul class="self-check-list" aria-live="polite">'+rows+'</ul>';
    }
    function renderFlowSteps(t) {
      var s=selfSummary(t),c=controlSummary(t),m=manualSummary(t),unlocked=zonesUnlocked(t),summaryDone=finished(t),allDone=flowSummary(t).zonePending===0&&c.pending===0;
      var selfDone=['completed','failed','partial'].indexOf(s.status)>-1;
      var selfSub=!s.total?'无自检项':s.status==='running'?'自检中 '+s.returned+'/'+s.total:s.status==='idle'?'未开始':'已返回 '+s.returned+'/'+s.total;
      var controlSub=!unlocked?'待自检解锁':!c.total?'无控车项':c.pending===0?'已完成 '+c.total+'/'+c.total:'已确认 '+c.confirmed+'/'+c.total;
      var manualSub=!unlocked?'待自检解锁':!m.total?'无需人工':m.pending===0?'已完成 '+m.total+'/'+m.total:'已确认 '+m.done+'/'+m.total;
      var summarySub=summaryDone?'已提交':allDone?'待提交':'待完成';
      function step(section,index,label,sub,done,locked){return '<button type="button" class="check-flow-step '+(activeSection===section?'active':'')+' '+(done?'done':'')+' '+(locked?'locked':'')+'" data-section="'+section+'" aria-disabled="'+String(locked)+'" aria-current="'+(activeSection===section?'step':'false')+'"><span class="check-flow-index">'+(done?'✓':index)+'</span><span class="check-flow-copy"><b>'+label+'</b><small>'+esc(sub)+'</small></span></button>';}
      var steps=step('self',1,'车辆自检',selfSub,selfDone,false)+
        step('control',2,'控车检查',controlSub,!c.total||c.pending===0,!unlocked)+
        step('manual',3,'人工检查',manualSub,!m.total||m.pending===0,!unlocked)+
        step('summary',4,'检查汇总',summarySub,summaryDone,false);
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
      var filters=[['all','全部 '+flow.zoneTotal],['pending','待检查 '+flow.zonePending],['abnormal','异常 '+flow.abnormal],['critical','关键项 '+flow.criticalPending]];
      var chips='<div class="zone-filter" role="group" aria-label="筛选检查项">'+filters.map(function(f){return '<button type="button" data-filter-option="'+f[0]+'" class="'+(filter===f[0]?'active':'')+'" aria-pressed="'+String(filter===f[0])+'">'+f[1]+'</button>';}).join('')+'</div>';
      return '<div class="zone-steps"><div class="zone-step-track" role="tablist" aria-label="现场分区">'+segs+'</div><div class="zone-step-tools">'+chips+'<button type="button" class="zone-tool'+(query.trim()?' active':'')+'" data-open-filter aria-label="搜索检查项">'+icon('search')+'</button></div></div>';
    }
    function controlRowState(t,x){var a=t.answers[x.id]||{};if(a.result==='normal')return {key:'normal',label:'正常'};if(a.result==='abnormal')return {key:'abnormal',label:'异常'};return {key:'pending',label:'待确认'};}
    function controlVisibleItems(t){
      var list=controlItems(t);
      if(controlFilter==='pending')return list.filter(function(x){return controlRowState(t,x).key==='pending';});
      if(controlFilter==='normal')return list.filter(function(x){return controlRowState(t,x).key==='normal';});
      if(controlFilter==='abnormal')return list.filter(function(x){return controlRowState(t,x).key==='abnormal';});
      return list;
    }
    function renderControlFilter(t){
      var c=controlSummary(t),filters=[['all','全部 '+c.total],['pending','待确认 '+c.pending],['normal','正常 '+c.normal],['abnormal','异常 '+c.abnormal]];
      return '<div class="control-filter" role="group" aria-label="筛选控车检查项">'+filters.map(function(f){return '<button type="button" data-control-filter="'+f[0]+'" class="'+(controlFilter===f[0]?'active':'')+'" aria-pressed="'+String(controlFilter===f[0])+'">'+f[1]+'</button>';}).join('')+'</div>';
    }
    function renderControlRow(t,x,can,readOnly){
      var state=controlRowState(t,x),files=(t.attachments[x.id]||[]).length;
      var action=!readOnly&&can&&state.key==='pending'?'<button type="button" class="control-row-action" data-control-confirm="'+x.id+'">确认正常</button>':'';
      return '<article class="control-row control-row-'+state.key+'" data-item="'+x.id+'"><button type="button" class="control-row-main" data-open-control="'+x.id+'" aria-label="'+esc(x.part+' '+x.name+'，'+state.label)+'"><span class="control-row-copy"><span class="control-row-part">'+esc(x.part)+'</span><b>'+esc(x.name)+'</b><p class="control-row-standard">'+esc(x.standard||'—')+'</p></span><span class="control-row-status"><span class="item-status '+(state.key==='normal'?'normal':state.key==='abnormal'?'abnormal':'pending')+'">'+state.label+'</span>'+(state.key==='abnormal'?'<small class="'+(files?'':'danger')+'">'+(files?'现场 '+files+' 份':'待补材料')+'</small>':'')+'</span></button>'+action+'</article>';
    }
    function renderControlCard(t,can,readOnly){
      var c=controlSummary(t),visible=controlVisibleItems(t),rec=latestControlBatch(t),pct=c.total?Math.round(c.confirmed/c.total*100):0;
      var stats='<div class="control-summary"><div><b>'+c.total+'</b><span>控车项</span></div><div><b class="ok">'+c.normal+'</b><span>正常</span></div><div><b class="danger">'+c.abnormal+'</b><span>异常</span></div><div><b>'+c.pending+'</b><span>待确认</span></div></div><div class="control-progress" aria-hidden="true"><i style="width:'+pct+'%"></i></div>';
      var notice='<div class="control-notice">请线下控车按检查项操作后确认。控车检查不保存车端检测结果，支持单项确认或批量确认；发现问题请标记异常并补充现场材料。</div>';
      var rows=visible.length?visible.map(function(x){return renderControlRow(t,x,can,readOnly);}).join(''):'<div class="control-empty">'+(controlFilter==='all'?'暂无控车检查项':'当前筛选无控车检查项')+'</div>';
      var batch=rec?'<div class="zone-batch-record control-batch"><span>'+esc(rec.confirmedAt)+' 已批量确认 '+rec.itemIds.length+' 项</span>'+(editable(t)?'<button type="button" data-undo-control="'+esc(rec.id)+'">撤销</button>':'')+'</div>':'';
      return notice+stats+renderControlFilter(t)+'<div class="control-list">'+rows+'</div>'+batch;
    }
    function renderPagerRow(t,x,can,readOnly) {
      var a=t.answers[x.id]||{},state=rowState(t,x),self=selfResult(t,x),issue=vehicleIssue(t,x),files=(t.attachments[x.id]||[]).length;
      var note=issue?'<span class="pager-row-note '+(issue==='unreturned'?'':'danger')+'">'+(issue==='unreturned'?'车端未返回，需逐项确认':'车端异常，需逐项确认')+'</span>':'';
      var media=a.result==='abnormal'?'<span class="pager-row-media '+(files?'ready':'missing')+'">'+(files?'现场 '+files+' 份':'待补材料')+'</span>':'';
      return '<article class="pager-row pager-row-'+state.key+'" data-item="'+x.id+'" data-result-state="'+resultFilter(state)+'" data-search="'+esc(searchText(x))+'"><button type="button" class="pager-row-main" data-open-item="'+x.id+'" aria-label="'+esc(x.part+' '+x.name+'，'+state.label)+'"><span class="pager-row-copy"><span class="pager-row-part">'+esc(x.part)+'</span><b>'+esc(x.name)+'</b><p class="pager-row-standard">'+esc(x.standard||'—')+'</p><span class="pager-row-tags">'+rowBadges(x,self)+note+media+'</span></span><span class="pager-row-status"><span class="item-status '+(state.key==='normal'?'normal':state.key==='abnormal'?'abnormal':state.key==='unknown'?'unknown':state.key==='vehicle'?'vehicle':'pending')+'">'+esc(state.label)+'</span><span class="pager-row-chevron" aria-hidden="true">›</span></span></button></article>';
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
      var batch=rec?'<div class="zone-batch-record pager-batch"><span>'+esc(rec.confirmedAt)+' 已确认本区 '+rec.itemIds.length+' 项</span>'+(editable(t)?'<button type="button" data-undo-batch="'+esc(rec.id)+'">撤销</button>':'')+'</div>':'';
      var hint=zs.individual.length?'<span class="pager-hint danger">'+zs.individual.length+' 项需逐项确认</span>':zs.batchable.length?'<span class="pager-hint">'+zs.batchable.length+' 项可本区确认</span>':'<span class="pager-hint done">本区已完成</span>';
      return '<section class="zone-pager'+(pagerAnim?' pager-enter-'+pagerAnim:'')+'" data-pager-card data-zone="'+esc(zone)+'" style="touch-action:pan-y"><header class="zone-pager-head"><div class="zone-pager-heading"><span class="zone-pager-index">'+String(idx+1).padStart(2,'0')+' / '+String(names.length).padStart(2,'0')+'</span><h2>'+esc(zone)+'</h2></div><span class="zone-state '+cls+'">'+label+'</span></header><div class="zone-pager-progress" aria-hidden="true"><i style="width:'+pct+'%"></i></div><div class="zone-pager-meta"><span>已确认 <b>'+zs.done+'</b>/'+zs.total+'</span><span>待确认 '+zs.pending+'</span>'+(zs.abnormal?'<span class="danger">异常 '+zs.abnormal+'</span>':'')+hint+'</div>'+batch+'<div class="zone-pager-list">'+rows+'</div></section>';
    }
    function renderSummary(t,can,readOnly) {
      var flow=flowSummary(t),self=selfSummary(t),control=controlSummary(t),manual=manualSummary(t),list=items(t),answers=t.answers||{},
        normal=list.filter(function(x){return (answers[x.id]&&answers[x.id].result==='normal')||autoDone(t,x);}).length,
        abnormal=list.filter(function(x){return answers[x.id]&&answers[x.id].result==='abnormal';}).length,
        unknown=list.filter(function(x){return answers[x.id]&&answers[x.id].result==='unknown';}).length,
        pending=list.filter(function(x){return !humanResult(t,x)&&!autoDone(t,x);}).length,
        missingMedia=anomalies(t).filter(function(x){return !(t.attachments[x.id]||[]).length;}).length,
        reviewMissing=list.filter(function(x){return vehicleIssue(t,x)==='abnormal'&&answers[x.id]&&answers[x.id].result==='normal'&&!String(answers[x.id].reviewNote||'').trim();}).length;
      var allDone=flow.zonePending===0&&flow.controlPending===0;
      var todoItems=list.filter(function(x){return (!humanResult(t,x)&&!autoDone(t,x))||(answers[x.id]&&answers[x.id].result==='unknown');}),todoCount=todoItems.length;
      function modeText(x){return checkMode(x)==='control'?'控车检查':checkMode(x)==='self'?'车辆自检':'人工检查';}
      var zoneRows=zoneNames(t).map(function(zone,i){var zs=zoneState(t,zone),cls=zs.abnormal?'danger':zs.pending===0?'done':zs.done?'running':'pending',label=zs.abnormal?'异常 '+zs.abnormal:zs.pending===0?'已完成':zs.done?'进行中':'待检查';return '<button type="button" class="summary-zone" data-go-zone="'+esc(zone)+'"><span class="summary-zone-index">'+String(i+1).padStart(2,'0')+'</span><span class="summary-zone-copy"><b>'+esc(zone)+'</b><small>已确认 '+zs.done+'/'+zs.total+(zs.individual.length?' · 逐项 '+zs.individual.length:'')+'</small></span><span class="summary-zone-state '+cls+'">'+label+'</span></button>';}).join('');
      var issueRows=anomalies(t).map(function(x){var files=(t.attachments[x.id]||[]).length;return '<button type="button" class="summary-issue" data-open-item="'+x.id+'"><span class="summary-issue-copy"><b>'+esc(x.part)+' · '+esc(x.name)+'</b><small>'+esc(modeText(x))+' · '+esc(zoneOf(x))+' · '+(files?'现场 '+files+' 份':'待补现场材料')+'</small></span><span class="summary-issue-state '+(files?'ready':'missing')+'">'+(files?'已记录':'待补材料')+'</span></button>';}).join('');
      var todoRows=todoCount?todoItems.slice(0,6).map(function(x){var state=answers[x.id]&&answers[x.id].result==='unknown'?'待定':'未检查';return '<button type="button" class="summary-missing-row" data-locate-item="'+x.id+'"><span>'+esc(x.part)+' · '+esc(x.name)+'</span><small>'+esc(modeText(x))+' · '+esc(zoneOf(x))+' · '+state+'</small></button>';}).join(''):'';
      var alerts='';if(pending)alerts+='<div class="summary-alert">还有 '+pending+' 项未完成，提交时将定位到待处理项。</div>';if(unknown)alerts+='<div class="summary-alert">还有 '+unknown+' 项待定，请改判为正常或异常后再提交。</div>';if(missingMedia)alerts+='<div class="summary-alert danger">'+missingMedia+' 项异常缺少现场材料。</div>';if(reviewMissing)alerts+='<div class="summary-alert danger">'+reviewMissing+' 项车端异常已人工确认正常，需补充复核说明。</div>';
      var conclusion=readOnly||finished(t)?'<div class="read-result"><b>'+(t.conclusion==='usable'?'车辆可用':t.conclusion==='unusable'?'车辆不可用':'未填写')+'</b></div>':'<div class="answer-buttons" role="group" aria-label="车辆使用结论"><button type="button" data-conclusion="usable" aria-pressed="'+String(t.conclusion==='usable')+'" class="'+(t.conclusion==='usable'?'selected':'')+'" '+(!can?'disabled':'')+'>车辆可用</button><button type="button" data-conclusion="unusable" aria-pressed="'+String(t.conclusion==='unusable')+'" class="abnormal '+(t.conclusion==='unusable'?'selected':'')+'" '+(!can?'disabled':'')+'>车辆不可用</button></div>';
      var controlLine=control.total?' · 控车检查 '+control.confirmed+'/'+control.total+' 已确认':'';
      return '<section class="summary-card" data-summary><div class="summary-head"><div><span class="summary-eyebrow">FINAL CHECK</span><h2>检查汇总</h2></div><span class="summary-state '+(allDone?'done':'running')+'">'+(allDone?'待提交':'进行中')+'</span></div><div class="summary-stats"><div><b>'+flow.total+'</b><span>应检项</span></div><div><b class="ok">'+normal+'</b><span>正常</span></div><div><b class="danger">'+abnormal+'</b><span>异常</span></div><div><b>'+unknown+'</b><span>待定</span></div></div><p class="summary-selfline">'+(self.total?'车辆自检 '+self.returned+'/'+self.total+' 返回':'本任务无车端自检')+controlLine+' · 人工检查 '+manual.done+'/'+manual.total+'</p>'+alerts+'</section><section class="summary-section"><div class="summary-section-head"><h2>分区进度</h2><button type="button" data-stage="manual">返回分区 ›</button></div><div class="summary-zones">'+zoneRows+'</div></section><section class="summary-section"><div class="summary-section-head"><h2>异常与待补</h2><span>'+abnormal+' 项异常</span></div>'+(issueRows?'<div class="summary-issues">'+issueRows+'</div>':'<div class="summary-empty">'+icon('check')+'<p>本次检查暂无异常</p></div>')+(todoRows?'<div class="summary-missing"><b>未完成与待定项目</b>'+todoRows+(todoCount>6?'<p class="summary-more">另有 '+(todoCount-6)+' 项，请在分区检查中完成</p>':'')+'</div>':'')+'</section><section class="summary-section summary-conclusion" id="conclusion" data-summary-conclusion><div class="summary-section-head"><h2>车辆使用结论</h2><span>提交前必填</span></div><p class="summary-conclusion-hint">请结合自检结果、控车检查、人工检查和异常处置情况判断。</p>'+conclusion+'</section>';
    }
    function sectionCard(key,index,title,sub,state,stateLabel,body,actions,actionsFirst){
      var actionHtml=actions?'<div class="section-actions'+(actionsFirst?' top':'')+'">'+actions+'</div>':'';
      return '<section class="check-section is-open" data-check-section="'+key+'"><div class="check-section-head static"><span class="check-section-index">'+index+'</span><span class="check-section-copy"><span class="check-section-title">'+title+'</span><small>'+esc(sub)+'</small></span><span class="check-section-state '+state+'">'+stateLabel+'</span></div><div class="check-section-body" id="check-section-'+key+'">'+(actionsFirst?actionHtml+body:body+actionHtml)+'</div></section>';
    }
    function selfSectionMeta(t){
      var s=selfSummary(t);
      if(!s.total)return {state:'pending',label:'无自检项',sub:'本任务无车端自检'};
      if(s.status==='running')return {state:'running',label:'自检中',sub:'车端自动回传 · 已完成 '+s.returned+'/'+s.total};
      if(s.status==='idle')return {state:'pending',label:'待开始',sub:'车端自动回传 · 共 '+s.total+' 项'};
      if(s.status==='failed')return {state:'danger',label:'已完成 · 未返回',sub:'自检 '+s.returned+'/'+s.total+' · 未返回 '+s.unreturned+' 项已转人工'};
      if(s.status==='partial')return {state:'danger',label:'已完成 · 异常',sub:'自检 '+s.returned+'/'+s.total+' · 异常 '+s.abnormal+' 项已转人工'};
      return {state:'done',label:'已完成',sub:'车端结果已回传 · 通过 '+s.passed+'/'+s.total};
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
      if(!m.total)return {state:'pending',label:'无需人工检查',sub:'本任务无转人工检查项'};
      if(!m.pending)return {state:'done',label:'已完成',sub:'人工检查 '+m.done+'/'+m.total};
      return {state:m.done?'running':'pending',label:m.done?'进行中':'待检查',sub:'已确认 '+m.done+'/'+m.total+(flow.abnormal?' · 异常 '+flow.abnormal:'')};
    }
    function summarySectionMeta(t){
      var flow=flowSummary(t),done=flow.zonePending===0&&flow.controlPending===0;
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
      if(!c.pending)return '<span class="section-done">'+icon('check')+'控车检查已全部确认</span>';
      return '<button type="button" class="primary section-primary" data-batch-control>批量确认剩余 '+c.pending+' 项正常</button>';
    }
    function renderManualActions(t){
      if(!editable(t)||!zonesUnlocked(t))return '';
      var zs=zoneState(t,activeZone),flow=flowSummary(t);
      if(!flow.zonePending)return '<button type="button" class="primary section-primary" data-stage="summary">查看检查汇总</button>';
      if(zs.pending===0)return '<button type="button" class="primary section-primary" data-next-incomplete>下一未完成分区</button>';
      if(zs.batchable.length)return '<button type="button" class="primary section-primary" data-batch-zone="'+esc(activeZone)+'">本区确认无误（'+zs.batchable.length+' 项）</button>';
      return '<button type="button" class="primary section-primary" data-focus-individual>逐项确认（'+zs.individual.length+' 项）</button>';
    }
    function renderSummaryActions(t){
      if(!editable(t))return '';
      return '<button type="button" class="primary section-primary" data-submit>完成检查</button>';
    }
    function renderActiveSection(t,can,readOnly){
      var section=activeSection||'self',unlocked=zonesUnlocked(t);
      if(section==='control'){
        var cm=controlSectionMeta(t);
        var controlBody=unlocked?renderControlCard(t,can,readOnly):'<div class="section-locked">'+icon('wrench')+'<p>车辆自检完成后解锁控车检查</p><small>完成自检后，可线下控车逐项确认。</small></div>';
        return sectionCard('control','02','控车检查',cm.sub,cm.state,cm.label,controlBody,unlocked?renderControlActions(t):'',true);
      }
      if(section==='manual'){
        var mm=manualSectionMeta(t),manual=manualSummary(t);
        var manualBody=!unlocked?'<div class="section-locked">'+icon('wrench')+'<p>车辆自检完成后解锁人工检查</p><small>自检异常或未返回项将转入人工检查分区。</small></div>':
          (zoneNames(t).length?renderZoneSteps(t)+'<section class="check-list" aria-label="人工检查项">'+renderPager(t,can,readOnly)+'</section>':'<div class="section-locked">'+(manual.total?'人工检查已全部完成，可在检查汇总中查看结果':'本任务暂无需人工检查的检查项')+'</div>');
        return sectionCard('manual','03','人工检查',mm.sub,mm.state,mm.label,manualBody,unlocked?renderManualActions(t):'',true);
      }
      if(section==='summary'){
        var sm=summarySectionMeta(t);
        return sectionCard('summary','04','检查汇总',sm.sub,sm.state,sm.label,renderSummary(t,can,readOnly),renderSummaryActions(t));
      }
      var selfMeta=selfSectionMeta(t);
      return sectionCard('self','01','车辆自检',selfMeta.sub,selfMeta.state,selfMeta.label,renderSelfCard(t)||'<div class="section-locked">本任务无车端自检项</div>',renderSelfActions(t),true);
    }
    function issueMedia(t,itemId){
      return (t.attachments[itemId]||[]).map(function(f,n){return '<button type="button" class="issue-media" data-issue-preview="'+n+'" aria-label="查看异常现场材料">'+icon(f.type.startsWith('video/')?'video':'camera')+'现场'+(f.type.startsWith('video/')?'视频':'照片')+' '+(n+1)+'</button>';}).join('');
    }
    function issueDisposalMedia(t,itemId){
      return (handling(t,itemId).media||[]).map(function(f,n){var video=(f.type||'').startsWith('video/');return '<button type="button" class="issue-media" data-disposal-preview="'+n+'" aria-label="查看处置材料">'+icon(video?'video':'camera')+'处置'+(video?'视频':'照片')+' '+(n+1)+'</button>';}).join('');
    }
    function renderIssues(){
      var list=anomalies(task),can=canHandle(task);
      var filters=[['all','全部'],['pending','待处理'],['reported','已报修'],['resolved','已解决']];
      var shown=list.filter(function(x){return standalone?x.id===focusItem:issueFilter==='all'||issueStatus(task,x.id)===issueFilter;});
      return (task.status==='invalid'&&list.length?'<div class="work-notice">任务已失效，仅支持查看异常记录。</div>':'')+
        (standalone?'':'<div class="issue-filters" role="group" aria-label="筛选异常状态">'+filters.map(function(f){var count=list.filter(function(x){return f[0]==='all'||issueStatus(task,x.id)===f[0];}).length;return '<button type="button" data-issue-filter="'+f[0]+'" class="'+(issueFilter===f[0]?'active':'')+'" aria-pressed="'+String(issueFilter===f[0])+'">'+f[1]+' '+count+'</button>';}).join('')+'</div>')+'<div class="issue-list">'+
        (shown.length?shown.map(function(x){var a=task.answers[x.id],h=handling(task,x.id),status=issueStatus(task,x.id),repair=task.repairs[x.id];
          return '<article class="issue-card" data-issue="'+x.id+'"><div class="issue-heading"><span>'+esc(x.system)+'</span><span class="issue-status '+status+'">'+ISSUE_LABELS[status]+'</span></div><h3>'+esc(x.part)+' · '+esc(x.name)+'</h3><p class="issue-standard">检查标准：'+esc(x.standard)+'</p><p class="issue-description">'+esc(a.remark||'已记录检查异常，请结合现场材料核对。')+'</p><div class="issue-media-list">'+issueMedia(task,x.id)+issueDisposalMedia(task,x.id)+'</div>'+(status==='resolved'?'<div class="issue-facts"><span>处理措施</span><strong>'+esc(h.measure||'维修')+'</strong></div>':'')+
            (h.note?'<div class="issue-latest"><b>'+(status==='resolved'?'处理结果':'最新处置')+'</b><p>'+esc(h.note)+'</p><small>记录人：'+esc(h.handler)+' · 时间：'+esc(h.updatedAt)+'</small></div>':'')+
            (repair?'<button type="button" class="issue-repair-link" data-view-repair>报修单 '+esc(repair.no)+' · '+esc({repaired:'已记录修复结果',cancelled:'已取消','not-fixed':'未修复'}[repair.status]||'已报修')+' →</button>':'')+
            '<div class="issue-card-actions"><button type="button" class="issue-text-button" data-issue-history>处置记录'+(h.history?'（'+h.history.length+'）':'')+'</button>'+
            (can&&status!=='resolved'?(!activeRepair(task,x.id)?'<button type="button" class="issue-action" data-issue-repair>报修</button>':'')+'<button type="button" class="issue-action emphasis" data-issue-resolve>录入处置结果</button>':'')+'</div></article>';
        }).join(''):'<div class="issue-empty">'+icon(list.length?'check':'empty')+'<h3>'+(list.length?'暂无'+(ISSUE_LABELS[issueFilter]||'')+'异常':'本次检查暂无异常')+'</h3><p>'+(list.length?'可切换“全部”查看完整异常记录。':'在维护项目中标记异常后，将自动汇总到这里。')+'</p></div>')+'</div>';
    }
    function renderBar(){
      if(activeTab==='issues'){bar.innerHTML='<div class="readonly-note">'+(canHandle(task)?'填写处理措施即可保存，处置说明与处置材料选填':'当前仅支持查看异常处置记录')+'</div>';}
      else if(finished(task)||task.ownerId&&task.ownerId!==actor.id){bar.innerHTML='<div class="readonly-note">'+(finished(task)?(task.status==='invalid'?'日例保未在有效期内开始，任务已失效，无法开始':'检查记录已归档'+(unresolved(task)?' · '+unresolved(task)+' 项异常未解决':'')):'由 '+esc(task.executor)+' 执行，当前仅支持查看')+'</div>';}
      else if(!task.ownerId){
        if(verification)bar.innerHTML='<div class="action-hint">车辆核验通过'+(verification.distance!=null?' · 距您 '+verification.distance+' 米':'')+'</div><div class="action-buttons"><button class="primary" type="button" data-start>开始任务</button></div>';
        else bar.innerHTML='<div class="action-hint">点击开始任务，扫码核验车辆后开始</div><div class="action-buttons"><button class="primary" type="button" data-start>开始任务</button></div>';
      }
      else {
        var can=editable(task);
        if(!can){
          if(verification)bar.innerHTML='<div class="action-hint">车辆核验通过'+(verification.distance!=null?' · 距您 '+verification.distance+' 米':'')+'</div><div class="action-buttons"><button class="secondary" type="button" data-save>保存进度</button><button class="primary" type="button" data-scan-confirm>确认车辆核验</button></div>';
          else bar.innerHTML='<div class="action-hint">核验目标车辆后可填写检查结果</div><div class="action-buttons"><button class="secondary" type="button" data-save>保存进度</button><button class="primary" type="button" data-scan>扫码确认车辆</button></div>';
          return;
        }
        var pending=flowSummary(task).pending;
        bar.innerHTML='<div class="bar-main-row"><button class="secondary bar-back" type="button" data-save>保存进度</button><button class="primary bar-main" type="button" data-submit>完成检查'+(pending?' · 待完成 '+pending:'')+'</button></div>';
      }
    }
    // 工具/物料入口图标化：置于顶部车辆概要区右侧，点击查看对应信息。
    function prepActions(){
      var tools=taskTools(task),module=window.MaintenanceMaterials,materials=module?taskMaterials(task):[];
      if(!tools.length&&!materials.length)return '';
      var items='';
      if(tools.length)items+='<button type="button" class="identity-action" data-task-tools aria-haspopup="dialog" aria-label="查看本任务所需工具清单">'+icon('wrench')+'</button>';
      if(materials.length){
        var summary=module.summarize(materials);
        items+='<button type="button" class="identity-action identity-action-material" data-task-materials aria-label="查看本任务所需物料清单，共 '+summary.count+' 项">'+icon('box')+'<span class="identity-action-badge" aria-hidden="true">'+summary.count+'</span></button>';
      }else if(tools.length&&module){
        items+='<span class="identity-action identity-action-empty" role="img" aria-label="本任务无需领用物料">'+icon('box')+'</span>';
      }
      return '<div class="identity-actions" role="group" aria-label="作业准备">'+items+'</div>';
    }
    function showTools(){
      task=get(id);var tools=taskTools(task);if(!tools.length){toast('当前任务暂无所需工具');return;}
      openDialog('所需工具','<p>'+esc((task.plate?task.plate+' · ':'')+(task.plan||task.name||''))+'</p><div class="tool-list">'+tools.map(function(name){return '<div class="tool-list-item">'+icon('wrench')+'<span>'+esc(name)+'</span></div>';}).join('')+'</div><p class="field-hint">请开始检查前备齐上述工具。</p>');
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
        bar.innerHTML='<div class="readonly-note">'+(issueStatus(task,focusItem)==='resolved'?'异常已解决，处置记录已保留':canHandle(task)?'项目经理、应急运维员均可录入处置结果':'当前任务仅支持查看异常记录')+'</div>';bar.hidden=false;
        window.scrollTo({top:scrollY,behavior:'instant'});return;
      }
      if(!stageInitialized){readStage();stageInitialized=true;}
      resolveStage(task);
      var checks=items(task),done=checks.filter(function(x){return !!(task.answers[x.id]&&task.answers[x.id].result);}).length;
      var other=task.ownerId&&task.ownerId!==actor.id,can=editable(task),abnormal=checks.filter(function(x){return task.answers[x.id]&&task.answers[x.id].result==='abnormal';}).length;
      var incomplete=checks.filter(function(x){var a=task.answers[x.id]||{};return a.result==='abnormal'&&!(task.attachments[x.id]||[]).length;}).length;
      var readOnly=finished(task)||other;
      var statusNote=task.status==='invalid'?'日例保未在有效期内开始，任务已失效，仅支持查看。':other&&!finished(task)?esc(task.executor)+' 正在执行，您当前仅支持查看。':'';
      root.innerHTML='<div class="detail-chrome"><section class="vehicle-identity" aria-label="任务概要"><div class="identity-main"><div class="identity-meta"><span class="identity-network">'+esc(task.network)+'</span><span class="identity-divider" aria-hidden="true">·</span><span class="identity-type">'+esc(task.type)+'</span><span class="identity-divider" aria-hidden="true">·</span><span class="identity-cycle">'+esc(task.cycle)+'</span><span class="identity-divider" aria-hidden="true">·</span>'+tag(task)+'</div><p class="identity-plan">'+esc(task.plan)+'</p></div>'+prepActions()+'</section><div class="detail-tabs" role="tablist" aria-label="任务详情内容"><button type="button" id="workTab" role="tab" data-detail-tab="work" aria-controls="workPanel" aria-selected="'+String(activeTab==='work')+'" tabindex="'+(activeTab==='work'?'0':'-1')+'">维护项目 <span>'+checks.length+'</span></button><button type="button" id="issuesTab" role="tab" data-detail-tab="issues" aria-controls="issuesPanel" aria-selected="'+String(activeTab==='issues')+'" tabindex="'+(activeTab==='issues'?'0':'-1')+'">异常处置 <span class="issue-tab-count">'+unresolved(task)+'</span></button><button type="button" id="infoTab" role="tab" data-detail-tab="info" aria-controls="infoPanel" aria-selected="'+String(activeTab==='info')+'" tabindex="'+(activeTab==='info'?'0':'-1')+'">任务信息</button></div></div>'+
        '<div id="workPanel" class="work-panel" role="tabpanel" aria-labelledby="workTab" '+(activeTab==='work'?'':'hidden')+'>'+
        (statusNote?'<div class="work-notice warning">'+statusNote+'</div>':'')+
        renderFlowSteps(task)+renderActiveSection(task,can,readOnly)+
        '</div>'+
        '<div id="issuesPanel" class="issues-panel" role="tabpanel" aria-labelledby="issuesTab" '+(activeTab==='issues'?'':'hidden')+'>'+renderIssues()+'</div>'+
        '<div id="infoPanel" class="info-panel" role="tabpanel" aria-labelledby="infoTab" '+(activeTab==='info'?'':'hidden')+'><section class="detail-section" aria-label="任务信息"><h2 class="detail-section-title">任务信息</h2><div class="info-list">'+info('任务编号',task.id)+info('维护周期',task.cycle)+info('截止时间',task.deadline)+info('生成时间',task.generatedAt)+info('车辆网联编号',task.network)+info('车牌号',task.plate)+info('车型',task.vehicle)+'</div>'+(task.preTrip?'<div class="notice">出车前检查：该日例保要求完成后才能启动车辆。</div>':'')+'</section><section class="detail-section" aria-label="执行信息"><h2 class="detail-section-title">执行信息</h2><div class="info-list">'+info('完成人',task.executor)+info('开始时间',task.startedAt)+info('完成时间',task.completedAt)+'</div></section></div>';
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
      openDialog('重新自检','将重新获取车端结果。人工已确认的结果会保留，车端异常或未返回项仍转人工检查。','重新自检',async function(){closeDialog();await runSelfTest(false);});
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
      await update(function(t){t.selfTest=t.selfTest||{};if(!resume)t.selfTest.results={};t.selfTest.status='running';t.selfTest.startedAt=t.selfTest.startedAt||stamp();t.selfTest.testedAt='';});
      scrollAfterRender='section:self';saveStage();render();
      var failMode=params.get('selftest')||'';
      for(var i=0;i<pending.length;i++){
        var x=pending[i];selfCheckingId=x.id;patchSelfRow(task,x);
        await new Promise(function(resolve){setTimeout(resolve,110);});
        var abn=failMode==='fail'&&i===Math.min(4,pending.length-1);
        var miss=failMode==='fail'&&i===Math.min(7,pending.length-1);
        if(failMode==='partial')miss=i===Math.min(2,pending.length-1);
        var at=stamp(),result=miss?{result:'unreturned',status:'unreturned',source:'vehicle-demo',testedAt:at}:{result:abn?'abnormal':'normal',status:'returned',source:'vehicle-demo',testedAt:at};
        await update(function(t){
          t.selfTest=t.selfTest||{};t.selfTest.results=t.selfTest.results||{};t.selfTest.results[x.id]=result;
          if(checkMode(x)==='self'){
            if(result.result==='normal')t.answers[x.id]={result:'normal',resultSource:'vehicle',resultAt:at};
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
      if(s.abnormal||s.unreturned)toast('自检完成：异常 '+s.abnormal+' · 未返回 '+s.unreturned+'，已转人工检查');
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
      if(self.total&&!unlocked){targetError('请先完成车辆自检，或等待自检结果转人工','[data-check-section="self"]');return false;}
      var checkItems=items(t),control=controlSummary(t),controlMissing=control.list.find(function(x){return !humanResult(t,x);});
      if(controlMissing){targetError('请完成剩余的 '+control.pending+' 项控车检查','[data-item="'+controlMissing.id+'"]');return false;}
      var missing=checkItems.find(function(x){return !(t.answers[x.id]&&t.answers[x.id].result)&&!autoDone(t,x);});
      if(missing){var missingTip=checkMode(missing)==='self'&&vehicleIssue(t,missing)?'请人工确认车端异常或未返回项':'请完成所有检查项';targetError(missingTip,'[data-item="'+missing.id+'"]');return false;}
      var undetermined=checkItems.filter(function(x){var a=t.answers[x.id]||{};return a.result==='unknown';});
      if(undetermined.length){targetError('还有 '+undetermined.length+' 项待定，请改判为正常或异常后再提交','[data-item="'+undetermined[0].id+'"]');return false;}
      for(var i=0;i<checkItems.length;i++){
        var x=checkItems[i],a=t.answers[x.id]||{};
        if(vehicleIssue(t,x)==='abnormal'&&a.result==='normal'&&!String(a.reviewNote||'').trim()){targetError('车端异常项人工确认正常时，请补充复核说明','[data-item="'+x.id+'"]');return false;}
        if(a.result!=='abnormal')continue;
        var files=t.attachments[x.id]||[];if(!files.length){targetError('异常项需补充现场照片或视频','[data-item="'+x.id+'"]');return false;}
        for(var n=0;n<files.length;n++)if(!await mediaStore('get',files[n].key)){targetError('现场附件不可用，请删除后重新拍摄','[data-item="'+x.id+'"]');return false;}
      }
      if(!['usable','unusable'].includes(t.conclusion)){targetError('请判断车辆是否能够使用','#conclusion');return false;}
      return true;
    }
    async function submit(){
      task=get(id);if(!await validate(task))return;
      var others=all().filter(function(t){return t.id!==id&&t.network===task.network&&!finished(t);});
      openDialog('确认提交检查','<p>已检查 '+items(task).length+' 项，异常 '+items(task).filter(function(x){return task.answers[x.id]&&task.answers[x.id].result==='abnormal';}).length+' 项；结论为'+(task.conclusion==='usable'?'车辆可用':'车辆不可用')+'。</p>'+(others.length?'<div class="notice warning">当前车辆还有 '+others.length+' 项未完成日常维护任务。</div>'+others.map(function(t){return '<a class="other-task" href="'+detailUrl(t.id)+'">'+esc(t.type)+' · '+esc(t.cycle)+' · '+t.statusText+'<small>截止 '+esc(t.deadline)+'</small></a>';}).join(''):''),'提交检查结果',async function(button){
        button.disabled=true;button.textContent='提交中…';
        try{var fresh=get(id);if(!await validate(fresh)){closeDialog();return;}var snapshot=JSON.stringify(fresh);task=await transact(id,function(t){assertOwner(t,true);if(JSON.stringify(t)!==snapshot)throw new Error('任务内容已变化，请核对后重新提交');t.status=t.status==='overdue'?'late-completed':'completed';t.completedAt=stamp();t.statusText=LABELS[t.status];});render();
          var left=unresolved(task);openDialog('检查已完成','<div class="success-symbol">'+icon('check')+'</div><p>'+task.statusText+' · '+(task.conclusion==='usable'?'车辆可用':'车辆不可用')+'</p>'+(left?'<div class="notice warning">还有 '+left+' 项异常未解决，可继续逐项处理。</div>':'')+(others.length?'<div class="notice">请继续关注本车其余 '+others.length+' 项未完成维护任务。</div>':''),left?'去处理异常':'返回已完成任务',function(){if(left){closeDialog();setTab('issues',false);}else location.href=listUrl('completed');});
        }catch(e){button.disabled=false;button.textContent='提交检查结果';toast(e.message);render();}
      });
    }
    async function setItemResult(itemId,result,keepSheet){
      await update(function(t){
        var x=items(t).find(function(item){return item.id===itemId;}),mode=checkMode(x);
        if(mode==='control'&&result==='unknown')throw new Error('控车检查仅支持正常或异常');
        if(result==='normal'&&(t.repairs[itemId]||(handling(t,itemId).history||[]).length))throw new Error('该异常已有处置记录，请在异常处置中记录结果，保留原始检查异常');
        var next=Object.assign({},t.answers[itemId]||{},{result:result,resultSource:mode==='control'?'control':'manual',resultAt:stamp()});
        delete next.batchId;delete next.confirmedBy;delete next.confirmedAt;
        if(result==='abnormal'){next.reportedBy=actor.name;next.reportedAt=stamp();}else{delete next.unknownReason;}
        if(result!=='normal')delete next.reviewNote;
        t.answers[itemId]=next;t.savedAt=stamp();
      },true);
      render();
      if(!keepSheet)closeDialog();
      return task;
    }
    function itemSheetHtml(t,x,can,readOnly){
      var a=t.answers[x.id]||{},state=rowState(t,x),mode=checkMode(x),self=selfResult(t,x),issue=vehicleIssue(t,x),isControl=mode==='control';
      var resultButtons='';
      if(!readOnly&&can)resultButtons='<div class="sheet-result-actions" role="group" aria-label="检查结果"><button type="button" data-sheet-result="normal" class="'+(a.result==='normal'?'selected':'')+'">正常</button><button type="button" data-sheet-result="abnormal" class="danger '+(a.result==='abnormal'?'selected':'')+'">异常</button>'+(isControl?'':'<button type="button" data-sheet-result="unknown" class="'+(a.result==='unknown'?'selected':'')+'">待定</button>')+'</div>';
      else resultButtons='<div class="read-result">检查结果：<b>'+(a.result==='abnormal'?'异常':a.result==='normal'?'正常':a.result==='unknown'?'待定':esc(state.label))+'</b></div>';
      var notice='';
      if(isControl)notice='<div class="notice control-sheet-notice">控车检查由执行人线下控车操作后确认，不保存车端检测结果。发现问题请标记异常并补充现场材料。</div>';
      else if(issue==='abnormal')notice='<div class="notice warning">车端返回异常，该项需逐项人工确认，不参与本区确认。'+(a.result==='normal'?'人工确认为正常时必须填写复核说明。':'')+'</div>';
      else if(issue==='unreturned')notice='<div class="notice warning">车端结果未返回，该项已转人工检查，需逐项确认，不参与本区确认。</div>';
      var review='';
      if(issue==='abnormal'&&a.result==='normal'&&!readOnly&&can)review='<label class="field review-note"><span><b class="required">*</b>复核说明</span><textarea data-review-note maxlength="200" placeholder="说明车端异常但人工检查正常的依据" aria-label="复核说明">'+esc(a.reviewNote||'')+'</textarea></label>';
      var modeNote=isControl?'<div class="row-fact"><span>检查方式</span><p>线下控车 · 执行人确认</p></div>':'';
      return '<article class="item-sheet" data-item="'+x.id+'"><p class="field-hint">'+esc(x.system)+' · '+esc(zoneOf(x))+'</p><h3 class="item-sheet-title">'+esc(x.part)+' · '+esc(x.name)+'</h3><div class="check-meta">'+rowBadges(x,self)+'</div><div class="row-fact"><span>检查标准</span><p>'+esc(x.standard||'—')+'</p></div>'+(x.method?'<div class="row-fact"><span>操作方法</span><p>'+esc(x.method)+'</p></div>':'')+(x.tools&&x.tools.length?'<div class="row-fact"><span>使用工具</span><p>'+esc([].concat(x.tools).join('、'))+'</p></div>':'')+modeNote+notice+resultButtons+review+(a.result==='abnormal'?renderAbnormalBlock(t,x,a,can,readOnly):'')+(a.result==='unknown'?'<div class="read-result"><p>待定项需在提交前改判为正常或异常。</p></div>':'')+'</article>';
    }
    function openItemSheet(itemId){
      task=get(id);var x=items(task).find(function(item){return item.id===itemId;});if(!x)return;
      var can=editable(task),readOnly=finished(task)||(task.ownerId&&task.ownerId!==actor.id);
      openDialog(checkMode(x)==='control'?'控车检查项':'检查项详情',itemSheetHtml(task,x,can,readOnly));hydrate(layer);
    }
    function openSelfItemSheet(itemId){
      task=get(id);var x=items(task).find(function(item){return item.id===itemId;});if(!x)return;
      var a=task.answers[x.id]||{},self=selfResult(task,x),issue=vehicleIssue(task,x),state=selfRowState(task,x);
      var can=editable(task),readOnly=finished(task)||(task.ownerId&&task.ownerId!==actor.id);
      var action=issue?'<button type="button" class="sheet-go-zone" data-self-go-zone="'+x.id+'">前往人工分区处理 ›</button>':'';
      openDialog('自检项详情','<article class="item-sheet" data-self-sheet="'+x.id+'"><p class="field-hint">'+esc(x.system)+' · '+esc(zoneOf(x))+'</p><h3 class="item-sheet-title">'+esc(x.part)+' · '+esc(x.name)+'</h3><div class="check-meta">'+rowBadges(x,self)+'</div><div class="row-fact"><span>检查标准</span><p>'+esc(x.standard||'—')+'</p></div>'+(x.method?'<div class="row-fact"><span>操作方法</span><p>'+esc(x.method)+'</p></div>':'')+'<div class="row-fact"><span>车端结果</span><p>'+esc(state.label)+(self&&self.testedAt?' · '+esc(self.testedAt):'')+'</p></div>'+(issue?'<div class="notice warning">该结果已转入人工分区，需逐项确认。'+(a.result?'当前人工结果：'+esc(rowState(task,x).label):'')+'</div>':'')+action+'</article>');
    }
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
    function focusFirstIndividual(){
      task=get(id);var zs=zoneState(task,activeZone),x=zs.individual[0];
      if(!x){toast('本区没有需逐项确认的检查项');return;}
      locateItem(x.id,true);
    }
    function openDialog(title,content,action,onAction){
      closeDialog();lastFocus=document.activeElement;document.body.classList.add('modal-open');layer.innerHTML='<div class="overlay"><section class="sheet" role="dialog" aria-modal="true" aria-labelledby="dialogTitle"><div class="sheet-header"><h2 id="dialogTitle">'+esc(title)+'</h2><button type="button" class="sheet-close" data-close aria-label="关闭弹窗">×</button></div>'+content+(action?'<div class="sheet-actions"><button type="button" class="secondary" data-close>取消</button><button type="button" class="primary" data-confirm>'+esc(action)+'</button></div>':'')+'</section></div>';
      layer.querySelector('[data-close]').focus();if(onAction)layer.querySelector('[data-confirm]').addEventListener('click',function(e){run(function(){return onAction(e.target);});});
    }
    function closeDialog(){layer.innerHTML='';document.body.classList.remove('modal-open');if(lastFocus&&lastFocus.isConnected)lastFocus.focus();}
    function scan(){location.href=scanUrl('task',id);}
    async function preview(itemId,index){var fileInfo=get(id).attachments[itemId][index],file=await mediaStore('get',fileInfo.key);if(!file)throw new Error('附件不可用，请重新拍摄');var url=URL.createObjectURL(file);objectUrls.push(url);openDialog('现场'+(fileInfo.type.startsWith('video/')?'视频':'照片'),fileInfo.type.startsWith('video/')?'<video class="preview-media" controls playsinline src="'+url+'"></video>':'<img class="preview-media" alt="现场照片" src="'+url+'">');}
    async function previewDisposal(itemId,index){var fileInfo=(handling(get(id),itemId).media||[])[index];if(!fileInfo)throw new Error('处置材料不可用，请重新上传');var file=await mediaStore('get',fileInfo.key);if(!file)throw new Error('处置材料不可用，请重新上传');var url=URL.createObjectURL(file);objectUrls.push(url);var video=(fileInfo.type||'').startsWith('video/');openDialog('处置'+(video?'视频':'照片'),video?'<video class="preview-media" controls playsinline src="'+url+'"></video>':'<img class="preview-media" alt="处置材料" src="'+url+'">');}
    async function deleteMedia(itemId,index){
      task=get(id);var file=(task.attachments[itemId]||[])[index];if(!file)return;
      openDialog('删除现场附件','<p>删除后可重新拍摄；异常项提交时必须保留至少一份现场照片或视频。</p>','确认删除',async function(){
        await update(function(t){t.attachments[itemId]=(t.attachments[itemId]||[]).filter(function(f){return f.key!==file.key;});},true);
        closeDialog();render();openItemSheet(itemId);toast('附件已删除');
      });
    }
    async function repair(itemId){
      task=get(id);assertHandling(task,itemId);if(activeRepair(task,itemId))throw new Error('该异常已有报修单，请勿重复报修');var a=task.answers[itemId]||{},files=task.attachments[itemId]||[];if(!files.length||!a)throw new Error('请先在维护项目中补充现场材料');
      for(var f=0;f<files.length;f++)if(!await mediaStore('get',files[f].key))throw new Error('现场附件不可用，请重新补充后报修');
      var remarkField=layer.querySelector('[data-item="'+itemId+'"] [data-remark]'),remark=String(remarkField?remarkField.value:a.remark||'').trim();
      if(!remark){if(remarkField){remarkField.focus();remarkField.classList.add('error-target');setTimeout(function(){remarkField.classList.remove('error-target');},2500);throw new Error('请填写异常说明后再报修');}throw new Error('请先在维护项目中补充异常说明后再报修');}
      var check=items(task).find(function(x){return x.id===itemId;}),photos=files.filter(function(f){return String(f.type||'').indexOf('video/')!==0;}).length,videos=files.length-photos;
      openDialog('确认发起报修','<div class="info-list">'+info('车辆',task.network)+info('检查项',(check.system?check.system+' · ':'')+check.name)+info('现场材料',files.length+' 份'+(videos?'（照片 '+photos+' · 视频 '+videos+'）':''))+'</div><label class="field"><span>故障描述</span></label><p class="issue-preserve">'+esc(remark)+'</p><div class="notice">报修不结束维护任务，请继续完成其他检查项；实际修复后通过“录入处置结果”关闭异常。</div>','确认报修',async function(button){
        button.disabled=true;
        try{await updateIssue(itemId,function(t){if(activeRepair(t,itemId))throw new Error('该异常已有报修单，请勿重复提交');if(JSON.stringify(t.attachments[itemId]||[])!==JSON.stringify(files))throw new Error('现场材料已变化，请重新发起报修');var previous=t.repairs[itemId];if(previous){t.repairHistory=t.repairHistory||{};(t.repairHistory[itemId]||(t.repairHistory[itemId]=[])).push(previous);}t.repairs[itemId]={no:'BX-'+Date.now(),description:remark,createdAt:stamp(),vehicle:t.network,taskId:id,status:'submitted',reporter:actor.name,mediaKeys:files.map(function(f){return f.key;})};logIssue(t,itemId,'reported','发起报修',t.repairs[itemId].no+'：'+remark,'维修');});closeDialog();render();toast('报修已提交，修复后可录入处置结果');}catch(e){button.disabled=false;throw e;}
      });
    }
    function showIssueHistory(itemId){
      task=get(id);var x=items(task).find(function(x){return x.id===itemId;}),h=handling(task,itemId),r=task.repairs[itemId],a=task.answers[itemId]||{},reporter=a.reportedBy||task.executor,reportedAt=a.reportedAt||'';
      openDialog('异常处置记录','<p>'+esc(x.part)+' · '+esc(x.name)+'</p><p class="field-hint">来源任务：'+esc(id)+'</p><p class="field-hint">上报人：'+esc(reporter)+(reportedAt?' · 上报时间：'+esc(reportedAt):'')+'</p>'+((h.history||[]).length?'<ol class="issue-timeline">'+h.history.slice().reverse().map(function(log){return '<li><strong>'+esc(log.action)+(log.measure?' · '+esc(log.measure):'')+'</strong>'+(log.note?'<p>'+esc(log.note)+'</p>':'')+'<small>记录人：'+esc(log.actor)+' · 时间：'+esc(log.at)+'</small></li>';}).join('')+'</ol>':r?'<div class="notice">已关联报修单 '+esc(r.no)+'，尚无后续处置记录。</div>':'<div class="issue-empty"><p>尚无处置记录，请逐项处理异常。</p></div>'));
    }
    function showRepair(itemId){
      task=get(id);var r=task.repairs[itemId];if(!r)throw new Error('未找到关联报修单');
      openDialog('关联报修单','<div class="info-list">'+info('报修单号',r.no)+info('车辆',r.vehicle)+info('报修时间',r.createdAt)+info('报修人',r.reporter||task.executor)+info('处理状态',{repaired:'已记录修复结果',cancelled:'已取消','not-fixed':'未修复'}[r.status]||'已报修，待录入处置结果')+'</div><label class="field"><span>故障描述</span></label><p class="issue-preserve">'+esc(r.description)+'</p>'+(r.outcome?'<label class="field"><span>维修反馈</span></label><p class="issue-preserve">'+esc(r.outcome)+'</p>':'')+'<p class="field-hint">报修记录为原型本地记录，尚未接入维修服务。</p>');
    }
    async function issueForm(itemId){
      task=get(id);assertHandling(task,itemId);
      var expected=JSON.stringify({h:handling(task,itemId),r:task.repairs[itemId]||null});
      var a=task.answers[itemId],reported=!!activeRepair(task,itemId),picked=[];
      function release(){picked.forEach(function(p){URL.revokeObjectURL(p.url);});picked=[];}
      function renderPicked(){var grid=document.getElementById('disposalMediaGrid');if(!grid)return;grid.innerHTML=picked.map(function(p,n){var video=p.file.type.indexOf('video/')===0;return '<div class="media-tile">'+(video?'<video muted playsinline preload="metadata" src="'+p.url+'"></video>':'<img alt="处置材料" src="'+p.url+'">')+'<span class="media-kind">'+(video?'视频':'照片')+'</span><button type="button" class="media-delete" data-disposal-remove="'+n+'" aria-label="移除处置材料">×</button></div>';}).join('');}
      openDialog('录入处置结果','<p>'+esc(items(task).find(function(x){return x.id===itemId;}).name)+'</p>'+
        '<label class="field"><span><b class="required">*</b>处理措施</span><select id="actualMeasure" aria-label="处理措施"><option value="">请选择</option>'+MEASURES.map(function(v){return '<option '+(v===(reported?'维修':a.measure)?'selected':'')+'>'+v+'</option>';}).join('')+'</select></label>'+
        '<label class="field"><span>处置说明<span class="optional">选填</span></span><textarea id="issueNote" aria-label="处置说明" maxlength="500" placeholder="说明已完成的处理及结果"></textarea></label>'+
        '<div class="field"><span>处置后照片 / 视频<span class="optional">选填</span></span><div class="capture-actions"><label class="capture-label">'+icon('camera')+'上传照片<input class="capture-input" type="file" accept="image/*" multiple data-disposal-capture="photo" aria-label="上传处置后照片"></label><label class="capture-label">'+icon('video')+'上传视频<input class="capture-input" type="file" accept="video/*" multiple data-disposal-capture="video" aria-label="上传处置后视频"></label></div><div class="media-grid disposal-grid" id="disposalMediaGrid"></div></div>','保存处置结果',async function(button){
          var note=document.getElementById('issueNote').value.trim(),measure=document.getElementById('actualMeasure').value;
          if(!MEASURES.includes(measure)){toast('请选择处理措施');document.getElementById('actualMeasure').focus();return;}
          if(note.length>500){toast('说明最多填写500字');return;}
          button.disabled=true;var uploaded=[];
          try{
            var media=[];
            for(var i=0;i<picked.length;i++){var file=picked[i].file,key=id+'-'+itemId+'-disposal-'+Date.now()+'-'+Math.random().toString(36).slice(2);await mediaStore('put',key,file);uploaded.push(key);media.push({key:key,type:file.type,name:file.name});}
            await updateIssue(itemId,function(t){if(JSON.stringify({h:handling(t,itemId),r:t.repairs[itemId]||null})!==expected)throw new Error('异常处置状态已变化，请重新核对');if(activeRepair(t,itemId)){var r=t.repairs[itemId];r.status='repaired';if(note)r.outcome=note;r.updatedAt=stamp();}logIssue(t,itemId,'resolved','录入处置结果',note,measure,media);});
            release();closeDialog();render();toast('处置结果已保存，异常已解决');
          }catch(e){for(var n=0;n<uploaded.length;n++){try{await mediaStore('delete',uploaded[n]);}catch(x){}}button.disabled=false;throw e;}
        });
      layer.querySelectorAll('[data-disposal-capture]').forEach(function(input){input.addEventListener('change',function(){var kind=input.dataset.disposalCapture;Array.from(input.files).forEach(function(file){if(!file.type.startsWith(kind==='video'?'video/':'image/')){toast('请选择对应的照片或视频');return;}picked.push({file:file,url:URL.createObjectURL(file)});});input.value='';renderPicked();});});
      document.getElementById('disposalMediaGrid').addEventListener('click',function(e){var b=e.target.closest('[data-disposal-remove]');if(!b)return;var n=Number(b.dataset.disposalRemove);URL.revokeObjectURL(picked[n].url);picked.splice(n,1);renderPicked();});
      layer.querySelectorAll('[data-close]').forEach(function(b){b.addEventListener('click',release);});
      layer.querySelector('.overlay').addEventListener('click',function(e){if(e.target===this)release();});
    }
    async function onClick(e){
      var b=e.target.closest('button');if(!b||b.disabled)return;var card=b.closest('[data-item],[data-issue]'),itemId=card&&(card.dataset.item||card.dataset.issue);
      if(b.hasAttribute('data-detail-tab')){setTab(b.dataset.detailTab);}
      else if(b.hasAttribute('data-section')){setSection(b.dataset.section);}
      else if(b.hasAttribute('data-toggle-section')){var sectionKey=b.dataset.toggleSection;expanded[sectionKey]=!expanded[sectionKey];if(expanded[sectionKey]){activeSection=sectionKey;activeStage=sectionStage(sectionKey);if(sectionKey==='manual'&&zoneNames(task).indexOf(activeZone)<0)activeZone=firstIncompleteZone(task);}saveStage();render();}
      else if(b.hasAttribute('data-stage')){setStage(b.dataset.stage);}
      else if(b.hasAttribute('data-zone-step')){setZone(b.dataset.zoneStep);}
      else if(b.hasAttribute('data-zone-prev')){goZone(-1);}
      else if(b.hasAttribute('data-zone-next')){goZone(1);}
      else if(b.hasAttribute('data-next-incomplete')){goNextIncomplete();}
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
      else if(b.hasAttribute('data-batch-control')){await batchConfirmControl();}
      else if(b.hasAttribute('data-undo-control')){await undoControlBatch(b.dataset.undoControl);}
      else if(b.hasAttribute('data-self-detail-item')){openSelfItemSheet(b.dataset.selfDetailItem);}
      else if(b.hasAttribute('data-self-filter')){selfFilter=b.dataset.selfFilter;render();}
      else if(b.hasAttribute('data-batch-zone')){await batchConfirmZone(b.dataset.batchZone);}
      else if(b.hasAttribute('data-undo-batch')){await undoBatch(b.dataset.undoBatch);}
      else if(b.hasAttribute('data-run-selftest')){await startSelfTest();}
      else if(b.hasAttribute('data-issue-filter')){issueFilter=b.dataset.issueFilter;render();}
      else if(b.hasAttribute('data-issue-preview'))await preview(itemId,Number(b.dataset.issuePreview));
      else if(b.hasAttribute('data-disposal-preview'))await previewDisposal(itemId,Number(b.dataset.disposalPreview));
      else if(b.hasAttribute('data-issue-history'))showIssueHistory(itemId);
      else if(b.hasAttribute('data-view-repair'))showRepair(itemId);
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
      else if(b.hasAttribute('data-task-tools'))showTools();
      else if(b.hasAttribute('data-task-materials'))openMaterials();
      else if(b.hasAttribute('data-scan'))scan();
      else if(b.hasAttribute('data-save')){await update(function(t){t.savedAt=stamp();});toast('当前检查进度已保存');}
      else if(b.hasAttribute('data-result')){
        var nextResult=b.dataset.result;
        await setItemResult(itemId,nextResult,true);
        task=get(id);var target=items(task).find(function(x){return x.id===itemId;}),targetZone=target?zoneOf(target):activeZone,left=zoneState(task,targetZone).individual.length;
        if(nextResult==='normal'){closeDialog();toast(left?'已确认正常，本区还有 '+left+' 项需逐项确认':'已确认正常');}
        else{openItemSheet(itemId);toast(nextResult==='abnormal'?'已标记异常，请补充现场材料，可直接录入处置结果':'已标记待定，请在提交前改判为正常或异常');}
      }
      else if(b.hasAttribute('data-conclusion')){await update(function(t){t.conclusion=b.dataset.conclusion;},true);render();}
      else if(b.hasAttribute('data-preview'))await preview(itemId,Number(b.dataset.preview));
      else if(b.hasAttribute('data-delete-media')){
        var index=Number(b.dataset.deleteMedia),file=get(id).attachments[itemId][index];openDialog('删除现场附件','<p>删除后可重新拍摄；异常项提交时必须保留至少一份现场照片或视频。</p>','确认删除',async function(){await update(function(t){t.attachments[itemId]=(t.attachments[itemId]||[]).filter(function(f){return f.key!==file.key;});},true);/* 报修材料保留快照，不清除被报修引用的媒体。 */closeDialog();render();toast('附件已删除');});
      }
      else if(b.hasAttribute('data-repair'))await repair(itemId);
      else if(b.hasAttribute('data-submit'))await submit();
    }
    root.addEventListener('click',function(e){
      if(Date.now()<suppressUntil){e.preventDefault();e.stopPropagation();return;}
      run(function(){return onClick(e);});
    },true);
    bar.addEventListener('click',function(e){run(function(){return onClick(e);});});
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
    layer.addEventListener('click',function(e){run(async function(){
      var b=e.target.closest('button');
      if(e.target.classList.contains('overlay')||(b&&b.hasAttribute('data-close'))){closeDialog();return;}
      var card=e.target.closest('[data-item],[data-self-sheet]'),iid=card&&(card.dataset.item||card.dataset.selfSheet);
      if(b&&b.hasAttribute('data-sheet-result')){await setItemResult(iid,b.dataset.sheetResult,true);openItemSheet(iid);return;}
      if(b&&b.hasAttribute('data-clear-filter')){filter='all';query='';closeDialog();var cz=firstMatchingZone(task);if(cz&&cz!==activeZone)setStage('manual',cz);else render();return;}
      if(b&&b.hasAttribute('data-self-go-zone')){var item=items(get(id)).find(function(x){return x.id===b.dataset.selfGoZone;});if(item){activeSection='manual';activeStage='manual';expanded.manual=true;activeZone=zoneOf(item);manualEntered=true;saveStage();closeDialog();render();scrollToPager();}return;}
      if(b&&b.hasAttribute('data-preview')){await preview(iid,Number(b.dataset.preview));return;}
      if(b&&b.hasAttribute('data-delete-media')){await deleteMedia(iid,Number(b.dataset.deleteMedia));return;}
      if(b&&b.hasAttribute('data-repair')){await repair(iid);return;}
      if(b&&b.hasAttribute('data-issue-resolve')){await issueForm(iid);return;}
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
    document.addEventListener('keydown',function(e){if(!layer.children.length)return;if(e.key==='Escape'){closeDialog();return;}if(e.key==='Tab'){var focus=Array.from(layer.querySelectorAll('button,a,input,textarea,select')).filter(function(n){return !n.disabled;}),first=focus[0],last=focus[focus.length-1];if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}}});
    window.addEventListener('storage',function(e){if(e.key===KEY){var preserve=!!layer.querySelector('#actualMeasure,#repairDescription');if(!preserve)closeDialog();render();if(preserve)toast('异常处置状态已变化，保存前将重新校验');}});window.addEventListener('resize',updateStickyOffsets);window.addEventListener('pagehide',revoke);window.addEventListener('pageshow',function(e){if(e.persisted)render();});
    setInterval(function(){var fresh=get(id);if(fresh.status!==task.status){closeDialog();render();}},15000);render();
    if(params.get('scanResult')==='1'&&verification){
      if(!task.ownerId)run(async function(){await startWithVerification(verification);setTab('work',false);render();toast('车辆核验通过，任务已开始');});
      else setTimeout(function(){toast('车辆核验通过');},0);
    }
  }
  document.addEventListener('DOMContentLoaded',function(){
    var page=document.body.dataset.page;
    if(page==='today')return;
    if(['scan','vehicle-tasks','materials'].includes(page))return;
    if(!['project-manager','safety-officer'].includes(role)){capsule('日常维护任务',function(){location.href='city-steward-home.html?choose=1';});var el=document.getElementById('detailRoot')||document.getElementById('taskList');el.innerHTML='<div class="empty"><p>当前角色没有日常维护任务权限</p><a href="city-steward-home.html?choose=1">选择工作角色</a></div>';var bar=document.getElementById('actionBar');if(bar)bar.hidden=true;var scanBtn=document.getElementById('scanBtn');if(scanBtn)scanBtn.hidden=true;return;}
    try{if(page==='issues')window.MaintenanceIssues.init();else if(page==='list')listInit();else if(page==='detail'||page==='issue-detail')detailInit();}catch(e){toast(e.message);}
  });
})();
