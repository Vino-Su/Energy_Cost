(function () {
  'use strict';
  var KEY = 'kuwash-maintenance-v2', DATA = window.MAINTENANCE_DATA || [];
  var LABELS = {pending:'待开始',running:'进行中',overdue:'已逾期',completed:'已完成','late-completed':'逾期完成',invalid:'已失效'};
  var GROUPS = [{key:'pending',label:'待开始',statuses:['pending','overdue']},{key:'running',label:'进行中',statuses:['running']},{key:'completed',label:'已完成',statuses:['completed','late-completed']},{key:'invalid',label:'已失效',statuses:['invalid']}];
  var MEASURES = ['标定','更换','清理','加注','调整','维修'];
  var params = new URLSearchParams(location.search), role = params.get('role');
  if (['project-manager','safety-officer'].includes(role)) CityStewardRole.setRole(role);
  else if (!CityStewardRole.hasSelection()) CityStewardRole.setRole('project-manager');
  role = CityStewardRole.getCurrentRole().id;
  var actor = role === 'safety-officer' ? {id:'demo-safety',name:'王莉（应急运维员）'} : {id:'demo-manager',name:'陈志远（项目经理）'};
  var project = CityStewardCommon.getCurrentProject();
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]}); }
  function toast(msg) { var el=document.getElementById('toast');el.textContent=msg;el.classList.add('show');clearTimeout(toast.timer);toast.timer=setTimeout(function(){el.classList.remove('show');},2600); }
  function migrateText(value) { if(value&&typeof value==='object')Object.keys(value).forEach(function(k){if(typeof value[k]==='string')value[k]=value[k].replace(/安全员/g,'应急运维员');else migrateText(value[k]);});return value; }
  function read() { try { return migrateText(JSON.parse(localStorage.getItem(KEY)||'{}')); } catch(e) { throw new Error('无法读取已保存的任务，请检查浏览器存储设置'); } }
  function write(value) { try { localStorage.setItem(KEY,JSON.stringify(value)); } catch(e) { throw new Error('进度保存失败，请检查浏览器存储空间后重试'); } }
  function normalize(task,now) {
    var t=JSON.parse(JSON.stringify(task));now=now||Date.now();
    if (['pending','running','overdue'].includes(t.status) && new Date(t.deadlineAt).getTime() <= now) t.status=t.type==='日例保'&&!t.ownerId?'invalid':'overdue';
    t.statusText=LABELS[t.status];return t;
  }
  function get(id) { var source=DATA.find(function(t){return t.id===id;});if(!source)return null;return normalize(Object.assign({},source,read()[id]||{})); }
  function all() { return DATA.map(function(t){return get(t.id);}).filter(function(t){return t.projectId===project.id;}); }
  function items(t) { return t.systems.reduce(function(a,s){return a.concat(s.items.map(function(x){return Object.assign({system:s.name},x);}));},[]); }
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
        names.forEach(function(name){
          var value=String(name==null?'':name).trim();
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
    var job=function(){var state=read(),task=get(id);if(!task)throw new Error('任务不存在');if(task.projectId!==project.id)throw new Error('任务不属于当前项目');mutator(task);state[id]=task;write(state);return normalize(task);};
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
    var activeTab=params.get('tab')==='issues'?'issues':'work',filter='all',query='',collapsed={},tabScroll={work:0,issues:0,info:0},issueFilter='pending',verification=null;
    var restoreState=null;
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
    function nextUnchecked(currentId){var list=Array.from(root.querySelectorAll('[data-item]:not([hidden])')),index=list.findIndex(function(x){return x.dataset.item===currentId;}),ordered=list.slice(index+1).concat(list.slice(0,index+1));var next=ordered.find(function(x){return x.dataset.resultState==='pending';});if(next)reveal('[data-item="'+next.dataset.item+'"]',true);else if(items(task).every(function(x){return task.answers[x.id]&&task.answers[x.id].result;}))reveal('#conclusion',true);else toast('当前筛选内没有待检查项，可清除筛选查看其余项目');}
    function revoke(){objectUrls.forEach(function(u){URL.revokeObjectURL(u);});objectUrls=[];}
    function systemsExpanded(){return task.systems.every(function(s,index){return !collapsed[index];});}
    function updateToggleAll(){var toggle=root.querySelector('[data-toggle-all]');if(toggle)toggle.textContent=systemsExpanded()?'全部收起':'全部展开';}
    function updateStickyOffsets(){
      var chrome=root.querySelector('.detail-chrome'),tools=root.querySelector('.inspection-tools');
      if(!chrome||!tools)return;
      var toolsTop=56+chrome.offsetHeight;
      root.style.setProperty('--tools-sticky-top',toolsTop+'px');
      root.style.setProperty('--system-sticky-top',toolsTop+tools.offsetHeight+'px');
    }
    async function hydrate() {
      var nodes=root.querySelectorAll('[data-media-key]');
      for(var i=0;i<nodes.length;i++){var node=nodes[i];try{var file=await mediaStore('get',node.dataset.mediaKey);if(!node.isConnected)continue;if(file){var url=URL.createObjectURL(file);objectUrls.push(url);node.src=url;}else{node.parentElement.classList.add('media-missing');node.parentElement.setAttribute('title','附件不可用，请重新拍摄');}}catch(e){node.parentElement.setAttribute('title',e.message);}}
    }
    function renderChecks() {
      var last='',can=editable(task),readOnly=finished(task)||(task.ownerId&&task.ownerId!==actor.id);
      return items(task).map(function(x,index){var a=task.answers[x.id]||{},files=task.attachments[x.id]||[],repair=task.repairs[x.id],html='';
        var systemIndex=task.systems.findIndex(function(s){return s.name===x.system;});
        if(x.system!==last){var system=task.systems[systemIndex],count=system.items.filter(function(i){return task.answers[i.id]&&task.answers[i.id].result;}).length;
          if(last)html+='</div></section>';
          html+='<section class="check-system" data-system="'+systemIndex+'" id="system-'+systemIndex+'"><button type="button" class="system-toggle" data-toggle-system="'+systemIndex+'" aria-expanded="'+String(!collapsed[systemIndex])+'" aria-controls="system-items-'+systemIndex+'"><span><small>'+String(systemIndex+1).padStart(2,'0')+'</small>'+esc(x.system)+'</span><span class="system-count">'+count+' / '+system.items.length+' <i aria-hidden="true">⌄</i></span></button><div class="system-items" id="system-items-'+systemIndex+'" '+(collapsed[systemIndex]?'hidden':'')+'>';last=x.system;}
        html+='<article class="check-card" data-item="'+x.id+'" data-result-state="'+(a.result||'pending')+'" data-search="'+esc([x.system,x.part,x.name,x.standard].join(' ').toLowerCase())+'"><div class="item-title"><div class="item-heading"><span class="item-part">'+esc(x.part)+'</span><span class="item-sep" aria-hidden="true">·</span><h3>'+esc(x.name)+'</h3></div><span class="item-status '+(a.result||'pending')+'">'+(a.result==='normal'?'正常':a.result==='abnormal'?'异常':'待检查')+'</span></div><div class="standard"><span>检查标准</span><p>'+esc(x.standard)+'</p></div>';
        if(readOnly){html+='<div class="read-result">检查结果：<b class="'+(a.result==='abnormal'?'danger':'')+'">'+(a.result==='normal'?'正常':a.result==='abnormal'?'异常':'未检查')+'</b></div>';}
        else html+='<div class="answer-buttons" role="group" aria-label="'+esc(x.name)+'检查结果"><button type="button" data-result="normal" aria-pressed="'+String(a.result==='normal')+'" class="'+(a.result==='normal'?'selected':'')+'" '+(!can?'disabled':'')+'>正常</button><button type="button" data-result="abnormal" aria-pressed="'+String(a.result==='abnormal')+'" class="abnormal '+(a.result==='abnormal'?'selected':'')+'" '+(!can?'disabled':'')+'>异常</button></div>';
        if(a.result==='abnormal'){
          html+='<div class="abnormal-form"><div class="field-label"><b class="required">*</b>现场照片 / 视频</div><div class="media-grid">'+files.map(function(f,n){var video=f.type.startsWith('video/');return '<div class="media-tile"><button type="button" class="media-open" data-preview="'+n+'" aria-label="查看现场'+(video?'视频':'照片')+'">'+(video?'<video muted playsinline preload="metadata" data-media-key="'+esc(f.key)+'"></video>':'<img alt="现场照片" data-media-key="'+esc(f.key)+'">')+'</button><span class="media-kind">'+(video?'视频':'照片')+'</span>'+(!readOnly&&can?'<button type="button" class="media-delete" data-delete-media="'+n+'" aria-label="删除现场附件">×</button>':'')+'</div>';}).join('')+'</div>';
          if(!readOnly&&can)html+='<div class="capture-actions"><label class="capture-label">'+icon('camera')+'现场拍照<input class="capture-input" type="file" accept="image/*" capture="environment" data-capture="photo" aria-label="现场拍照"></label><label class="capture-label">'+icon('video')+'现场录像<input class="capture-input" type="file" accept="video/*" capture="environment" data-capture="video" aria-label="现场录像"></label></div><p class="field-hint">至少补充一份现场照片或视频，支持分别预览、删除。</p>';
          if(readOnly)html+='<div class="read-result"><p>异常说明：'+esc(a.remark||'—')+'</p></div>';
          else html+='<label class="field"><span>异常说明<span class="optional">选填</span></span><textarea data-remark '+(!can?'disabled':'')+' placeholder="补充检查发现的异常情况" aria-label="检查项异常说明">'+esc(a.remark||'')+'</textarea></label>';
          var h=handling(task,x.id),status=issueStatus(task,x.id),actions='';
          if(status==='resolved')html+='<div class="issue-latest"><b>处置结果 · 已解决</b><p>'+esc(h.measure||'维修')+(h.note?' · '+esc(h.note):'')+'</p><small>记录人：'+esc(h.handler)+' · 时间：'+esc(h.updatedAt)+'</small>'+(h.media&&h.media.length?'<div class="issue-media-list">'+issueDisposalMedia(task,x.id)+'</div>':'')+'</div>';
          if(repair)html+='<p class="repair-record">关联报修单 · '+esc(repair.no)+'</p>';
          if(!readOnly&&can&&status!=='resolved'){if(!repair)actions+='<button type="button" class="issue-action" data-repair>报修</button>';actions+='<button type="button" class="issue-action emphasis" data-issue-resolve>录入处置结果</button>';}
          if(actions)html+='<div class="issue-card-actions">'+actions+'</div>';
          html+='</div>';
        }
        return html+'</article>'+(index===items(task).length-1?'</div></section>':'');
      }).join('');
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
        (standalone?'':'<div class="issue-filters" role="group" aria-label="筛选异常状态">'+filters.map(function(f){var count=list.filter(function(x){return f[0]==='all'||issueStatus(task,x.id)===f[0];}).length;return '<button type="button" data-issue-filter="'+f[0]+'" aria-pressed="'+String(issueFilter===f[0])+'">'+f[1]+' '+count+'</button>';}).join('')+'</div>')+'<div class="issue-list">'+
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
      else if(finished(task)||task.ownerId&&task.ownerId!==actor.id){bar.innerHTML='<div class="readonly-note">'+(finished(task)?'检查记录已归档'+(unresolved(task)?' · '+unresolved(task)+' 项异常未解决':''):'由 '+esc(task.executor)+' 执行，当前仅支持查看')+'</div>';}
      else if(!task.ownerId){
        if(verification)bar.innerHTML='<div class="action-hint">车辆核验通过'+(verification.distance!=null?' · 距您 '+verification.distance+' 米':'')+'</div><div class="action-buttons"><button class="primary" type="button" data-start>开始任务</button></div>';
        else bar.innerHTML='<div class="action-hint">扫描车辆二维码，核验通过后开始任务</div><div class="action-buttons"><button class="primary" type="button" data-go-scan>扫码核验车辆</button></div>';
      }
      else {var checks=items(task),done=checks.filter(function(x){return task.answers[x.id]&&task.answers[x.id].result;}).length,incomplete=anomalies(task).filter(function(x){return !(task.attachments[x.id]||[]).length;}).length,can=editable(task);
        if(can)bar.innerHTML='<div class="action-hint">已检查 '+done+'/'+checks.length+' 项'+(incomplete?' · '+incomplete+' 项异常待补充':'')+'</div><div class="action-buttons"><button class="secondary" type="button" data-save>保存进度</button><button class="primary" type="button" data-submit>完成检查</button></div>';
        else if(verification)bar.innerHTML='<div class="action-hint">车辆核验通过'+(verification.distance!=null?' · 距您 '+verification.distance+' 米':'')+'</div><div class="action-buttons"><button class="secondary" type="button" data-save>保存进度</button><button class="primary" type="button" data-scan-confirm>确认车辆核验</button></div>';
        else bar.innerHTML='<div class="action-hint">核验目标车辆后可填写检查结果</div><div class="action-buttons"><button class="secondary" type="button" data-save>保存进度</button><button class="primary" type="button" data-scan>扫码确认车辆</button></div>';
      }
    }
    function verificationGate(){
      if(task.scanned||finished(task))return '';
      if(owns(task))return '<div class="verification-gate">'+icon('scan')+'<div><strong>核验车辆后继续检查</strong><p>请扫描 '+esc(task.network)+' 的车辆二维码</p></div><button type="button" data-scan>扫码核验</button></div>';
      if(verification)return '<div class="verification-gate success">'+icon('check')+'<div><strong>车辆核验通过</strong><p>'+esc(verification.plate||verification.network||task.network)+(verification.distance!=null?' · 距您 '+verification.distance+' 米':'')+'</p></div></div>';
      return '<div class="verification-gate">'+icon('scan')+'<div><strong>扫码核验车辆后开始任务</strong><p>请扫描 '+esc(task.network)+' 的车辆二维码</p></div><button type="button" data-go-scan>扫码核验</button></div>';
    }
    function toolsGate(){
      var tools=taskTools(task);if(!tools.length)return '';
      var preview=tools.slice(0,3).join('、')+(tools.length>3?'…':'');
      return '<button type="button" class="task-tools" data-task-tools aria-haspopup="dialog"><span class="task-tools-icon">'+icon('wrench')+'</span><span class="task-tools-text"><strong>所需工具</strong><small>'+esc(preview)+'</small></span><span class="task-tools-action">查看全部</span></button>';
    }
    function showTools(){
      task=get(id);var tools=taskTools(task);if(!tools.length){toast('当前任务暂无所需工具');return;}
      openDialog('所需工具','<p>'+esc((task.plate?task.plate+' · ':'')+(task.plan||task.name||''))+'</p><div class="tool-list">'+tools.map(function(name){return '<div class="tool-list-item">'+icon('wrench')+'<span>'+esc(name)+'</span></div>';}).join('')+'</div><p class="field-hint">请开始检查前备齐上述工具。</p>');
    }
    function materialsGate(){
      var materials=taskMaterials(task);if(!materials.length||!window.MaintenanceMaterials)return '';
      var summary=window.MaintenanceMaterials.summarize(materials),preview=materials.slice(0,2).map(function(x){return x.name;}).join('、')+(materials.length>2?'…':'');
      return '<button type="button" class="task-tools task-materials" data-task-materials aria-haspopup="dialog"><span class="task-tools-icon">'+icon('box')+'</span><span class="task-tools-text"><strong>所需物料</strong><small>'+summary.count+' 项 · 合计 '+summary.qty+' '+esc(summary.unitText)+' · '+esc(preview)+'</small></span><span class="task-tools-action">查看清单</span></button>';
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
      var checks=items(task),done=checks.filter(function(x){return !!(task.answers[x.id]&&task.answers[x.id].result);}).length;
      var other=task.ownerId&&task.ownerId!==actor.id,can=editable(task),abnormal=checks.filter(function(x){return task.answers[x.id]&&task.answers[x.id].result==='abnormal';}).length;
      var incomplete=checks.filter(function(x){var a=task.answers[x.id]||{};return a.result==='abnormal'&&!(task.attachments[x.id]||[]).length;}).length;
      var statusNote=task.status==='invalid'?'日例保未在有效期内开始，任务已失效，仅支持查看。':other&&!finished(task)?esc(task.executor)+' 正在执行，您当前仅支持查看。':task.status==='overdue'?'任务已逾期，仍由执行人继续完成检查。':'';
      root.innerHTML='<div class="detail-chrome"><section class="vehicle-identity" aria-label="任务概要"><div class="identity-meta"><span class="identity-network">'+esc(task.network)+'</span><span class="identity-divider" aria-hidden="true">·</span><span class="identity-type">'+esc(task.type)+'</span><span class="identity-divider" aria-hidden="true">·</span><span class="identity-cycle">'+esc(task.cycle)+'</span><span class="identity-divider" aria-hidden="true">·</span>'+tag(task)+'</div><p class="identity-plan">'+esc(task.plan)+'</p></section><div class="detail-tabs" role="tablist" aria-label="任务详情内容"><button type="button" id="workTab" role="tab" data-detail-tab="work" aria-controls="workPanel" aria-selected="'+String(activeTab==='work')+'" tabindex="'+(activeTab==='work'?'0':'-1')+'">维护项目 <span>'+checks.length+'</span></button><button type="button" id="issuesTab" role="tab" data-detail-tab="issues" aria-controls="issuesPanel" aria-selected="'+String(activeTab==='issues')+'" tabindex="'+(activeTab==='issues'?'0':'-1')+'">异常处置 <span class="issue-tab-count">'+unresolved(task)+'</span></button><button type="button" id="infoTab" role="tab" data-detail-tab="info" aria-controls="infoPanel" aria-selected="'+String(activeTab==='info')+'" tabindex="'+(activeTab==='info'?'0':'-1')+'">任务信息</button></div></div>'+
        '<div id="workPanel" class="work-panel" role="tabpanel" aria-labelledby="workTab" '+(activeTab==='work'?'':'hidden')+'>'+
        (statusNote?'<div class="work-notice warning">'+statusNote+'</div>':'')+
        verificationGate()+
        toolsGate()+
        materialsGate()+
        '<div class="inspection-tools"><div class="check-filters" role="group" aria-label="筛选检查项"><button type="button" data-filter="all">全部 '+checks.length+'</button><button type="button" data-filter="pending">待检查 '+(checks.length-done)+'</button><button type="button" data-filter="abnormal">异常 '+abnormal+'</button><button type="button" class="expand-button" data-toggle-all aria-label="展开或收起全部维护项目">'+(systemsExpanded()?'全部收起':'全部展开')+'</button></div><div class="check-search-row"><label class="check-search">'+icon('search')+'<input type="search" data-check-search placeholder="搜索系统、部件、检查项目" aria-label="搜索检查项" value="'+esc(query)+'"></label><button type="button" class="next-unchecked" data-next-unchecked>'+(done===checks.length?'查看结论':'下一未检')+' →</button></div></div>'+
        '<section class="check-list" aria-label="车辆检查项">'+renderChecks()+'<div class="check-empty" hidden><p>没有符合条件的检查项</p><button type="button" data-reset-filter>清除筛选</button></div></section>'+
        '<section class="conclusion detail-section" id="conclusion"><h2 class="detail-section-title">车辆使用结论</h2><p>完成全部检查后，判断车辆能否使用。</p>'+(finished(task)||other?'<div class="read-result"><b>'+ (task.conclusion==='usable'?'车辆可用':task.conclusion==='unusable'?'车辆不可用':'未填写')+'</b></div>':'<div class="answer-buttons" role="group" aria-label="车辆使用结论"><button type="button" data-conclusion="usable" aria-pressed="'+String(task.conclusion==='usable')+'" class="'+(task.conclusion==='usable'?'selected':'')+'" '+(!can?'disabled':'')+'>车辆可用</button><button type="button" data-conclusion="unusable" aria-pressed="'+String(task.conclusion==='unusable')+'" class="abnormal '+(task.conclusion==='unusable'?'selected':'')+'" '+(!can?'disabled':'')+'>车辆不可用</button></div>')+'</section></div>'+
        '<div id="issuesPanel" class="issues-panel" role="tabpanel" aria-labelledby="issuesTab" '+(activeTab==='issues'?'':'hidden')+'>'+renderIssues()+'</div>'+
        '<div id="infoPanel" class="info-panel" role="tabpanel" aria-labelledby="infoTab" '+(activeTab==='info'?'':'hidden')+'><section class="detail-section" aria-label="任务信息"><h2 class="detail-section-title">任务信息</h2><div class="info-list">'+info('任务编号',task.id)+info('维护周期',task.cycle)+info('截止时间',task.deadline)+info('生成时间',task.generatedAt)+info('车辆网联编号',task.network)+info('车牌号',task.plate)+info('车型',task.vehicle)+'</div>'+(task.preTrip?'<div class="notice">出车前检查：该日例保要求完成后才能启动车辆。</div>':'')+'</section><section class="detail-section" aria-label="执行信息"><h2 class="detail-section-title">执行信息</h2><div class="info-list">'+info('完成人',task.executor)+info('开始时间',task.startedAt)+info('完成时间',task.completedAt)+'</div></section></div>';
      renderBar();
      applyFilters();
      updateStickyOffsets();
      window.scrollTo({top:scrollY,behavior:'instant'});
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
    function applyFilters(){var shown=0;root.querySelectorAll('[data-item]').forEach(function(card){var visible=(filter==='all'||(filter==='pending'?card.dataset.resultState==='pending':card.dataset.resultState==='abnormal'))&&(!query.trim()||card.dataset.search.includes(query.trim().toLowerCase()));card.hidden=!visible;if(visible)shown++;});root.querySelectorAll('.check-system').forEach(function(group){var visible=!!group.querySelector('[data-item]:not([hidden])');group.hidden=!visible;});root.querySelector('.check-empty').hidden=shown>0;root.querySelectorAll('[data-filter]').forEach(function(b){b.classList.toggle('active',b.dataset.filter===filter);b.setAttribute('aria-pressed',String(b.dataset.filter===filter));});}
    function reveal(selector,keepFilters){setTab('work',false);if(!keepFilters){filter='all';query='';var input=root.querySelector('[data-check-search]');if(input)input.value='';}applyFilters();var el=root.querySelector(selector);if(el){var group=el.closest('.check-system');if(group){collapsed[group.dataset.system]=false;group.querySelector('.system-items').hidden=false;group.querySelector('[data-toggle-system]').setAttribute('aria-expanded','true');}el.scrollIntoView({behavior:'smooth',block:'start'});}return el;}
    function targetError(message,selector){toast(message);var el=reveal(selector);if(el){el.classList.add('error-target');setTimeout(function(){el.classList.remove('error-target');},2500);}return false;}
    async function validate(t){
      assertOwner(t,true);var checkItems=items(t),missing=checkItems.find(function(x){return !t.answers[x.id]||!t.answers[x.id].result;});if(missing)return targetError('请完成所有检查项','[data-item="'+missing.id+'"]');
      for(var i=0;i<checkItems.length;i++){var x=checkItems[i],a=t.answers[x.id];if(a.result!=='abnormal')continue;var files=t.attachments[x.id]||[];if(!files.length)return targetError('异常项需补充现场照片或视频','[data-item="'+x.id+'"]');for(var n=0;n<files.length;n++)if(!await mediaStore('get',files[n].key))return targetError('现场附件不可用，请删除后重新拍摄','[data-item="'+x.id+'"]');}
      if(!['usable','unusable'].includes(t.conclusion))return targetError('请判断车辆是否能够使用','#conclusion');return true;
    }
    async function submit(){
      task=get(id);if(!await validate(task))return;
      var others=all().filter(function(t){return t.id!==id&&t.network===task.network&&!finished(t);});
      openDialog('确认提交检查','<p>已检查 '+items(task).length+' 项，异常 '+items(task).filter(function(x){return task.answers[x.id].result==='abnormal';}).length+' 项；结论为'+(task.conclusion==='usable'?'车辆可用':'车辆不可用')+'。</p>'+(others.length?'<div class="notice warning">当前车辆还有 '+others.length+' 项未完成日常维护任务。</div>'+others.map(function(t){return '<a class="other-task" href="'+detailUrl(t.id)+'">'+esc(t.type)+' · '+esc(t.cycle)+' · '+t.statusText+'<small>截止 '+esc(t.deadline)+'</small></a>';}).join(''):''),'提交检查结果',async function(button){
        button.disabled=true;button.textContent='提交中…';
        try{var fresh=get(id);if(!await validate(fresh)){closeDialog();return;}var snapshot=JSON.stringify(fresh);task=await transact(id,function(t){assertOwner(t,true);if(JSON.stringify(t)!==snapshot)throw new Error('任务内容已变化，请核对后重新提交');t.status=t.status==='overdue'?'late-completed':'completed';t.completedAt=stamp();t.statusText=LABELS[t.status];});render();
          var left=unresolved(task);openDialog('检查已完成','<div class="success-symbol">'+icon('check')+'</div><p>'+task.statusText+' · '+(task.conclusion==='usable'?'车辆可用':'车辆不可用')+'</p>'+(left?'<div class="notice warning">还有 '+left+' 项异常未解决，可继续逐项处理。</div>':'')+(others.length?'<div class="notice">请继续关注本车其余 '+others.length+' 项未完成维护任务。</div>':''),left?'去处理异常':'返回已完成任务',function(){if(left){closeDialog();setTab('issues',false);}else location.href=listUrl('completed');});
        }catch(e){button.disabled=false;button.textContent='提交检查结果';toast(e.message);render();}
      });
    }
    function openDialog(title,content,action,onAction){
      closeDialog();lastFocus=document.activeElement;document.body.classList.add('modal-open');layer.innerHTML='<div class="overlay"><section class="sheet" role="dialog" aria-modal="true" aria-labelledby="dialogTitle"><div class="sheet-header"><h2 id="dialogTitle">'+esc(title)+'</h2><button type="button" class="sheet-close" data-close aria-label="关闭弹窗">×</button></div>'+content+(action?'<div class="sheet-actions"><button type="button" class="secondary" data-close>取消</button><button type="button" class="primary" data-confirm>'+esc(action)+'</button></div>':'')+'</section></div>';
      layer.querySelector('[data-close]').focus();if(onAction)layer.querySelector('[data-confirm]').addEventListener('click',function(e){run(function(){return onAction(e.target);});});
    }
    function closeDialog(){layer.innerHTML='';document.body.classList.remove('modal-open');if(lastFocus&&lastFocus.isConnected)lastFocus.focus();}
    function scan(){location.href=scanUrl('task',id);}
    async function preview(itemId,index){var fileInfo=get(id).attachments[itemId][index],file=await mediaStore('get',fileInfo.key);if(!file)throw new Error('附件不可用，请重新拍摄');var url=URL.createObjectURL(file);objectUrls.push(url);openDialog('现场'+(fileInfo.type.startsWith('video/')?'视频':'照片'),fileInfo.type.startsWith('video/')?'<video class="preview-media" controls playsinline src="'+url+'"></video>':'<img class="preview-media" alt="现场照片" src="'+url+'">');}
    async function previewDisposal(itemId,index){var fileInfo=(handling(get(id),itemId).media||[])[index];if(!fileInfo)throw new Error('处置材料不可用，请重新上传');var file=await mediaStore('get',fileInfo.key);if(!file)throw new Error('处置材料不可用，请重新上传');var url=URL.createObjectURL(file);objectUrls.push(url);var video=(fileInfo.type||'').startsWith('video/');openDialog('处置'+(video?'视频':'照片'),video?'<video class="preview-media" controls playsinline src="'+url+'"></video>':'<img class="preview-media" alt="处置材料" src="'+url+'">');}
    async function repair(itemId){
      task=get(id);assertHandling(task,itemId);if(activeRepair(task,itemId))throw new Error('该异常已有报修单，请勿重复报修');var a=task.answers[itemId],files=task.attachments[itemId]||[];if(!files.length||!a)throw new Error('请先在维护项目中补充现场材料');
      for(var f=0;f<files.length;f++)if(!await mediaStore('get',files[f].key))throw new Error('现场附件不可用，请重新补充后报修');
      var check=items(task).find(function(x){return x.id===itemId;});
      openDialog('发起故障报修','<p>'+esc(task.network)+' · '+esc(check.name)+'</p><p class="field-hint">已带入当前维护任务、车辆和 '+files.length+' 份现场材料。</p><label class="field"><span><b class="required">*</b>故障描述</span><textarea id="repairDescription" placeholder="请描述故障现象">'+esc(a.remark||'')+'</textarea></label>','提交报修',async function(button){
        var desc=document.getElementById('repairDescription').value.trim();if(!desc){toast('请补充故障描述');return;}button.disabled=true;
        try{await updateIssue(itemId,function(t){if(activeRepair(t,itemId))throw new Error('该异常已有报修单，请勿重复提交');if(JSON.stringify(t.attachments[itemId]||[])!==JSON.stringify(files))throw new Error('现场材料已变化，请重新发起报修');var previous=t.repairs[itemId];if(previous){t.repairHistory=t.repairHistory||{};(t.repairHistory[itemId]||(t.repairHistory[itemId]=[])).push(previous);}t.repairs[itemId]={no:'BX-'+Date.now(),description:desc,createdAt:stamp(),vehicle:t.network,taskId:id,status:'submitted',reporter:actor.name,mediaKeys:files.map(function(f){return f.key;})};logIssue(t,itemId,'reported','发起报修',t.repairs[itemId].no+'：'+desc,'维修');});closeDialog();render();toast('报修已记录，修复后可录入处置结果');}catch(e){button.disabled=false;throw e;}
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
      else if(b.hasAttribute('data-issue-filter')){issueFilter=b.dataset.issueFilter;render();}
      else if(b.hasAttribute('data-issue-preview'))await preview(itemId,Number(b.dataset.issuePreview));
      else if(b.hasAttribute('data-disposal-preview'))await previewDisposal(itemId,Number(b.dataset.disposalPreview));
      else if(b.hasAttribute('data-issue-history'))showIssueHistory(itemId);
      else if(b.hasAttribute('data-view-repair'))showRepair(itemId);
      else if(b.hasAttribute('data-issue-repair'))await repair(itemId);
      else if(b.hasAttribute('data-issue-resolve'))await issueForm(itemId);
      else if(b.hasAttribute('data-filter')){filter=b.dataset.filter;applyFilters();}
      else if(b.hasAttribute('data-reset-filter')){filter='all';query='';root.querySelector('[data-check-search]').value='';applyFilters();}
      else if(b.hasAttribute('data-toggle-system')){var index=b.dataset.toggleSystem;collapsed[index]=!collapsed[index];root.querySelector('#system-items-'+index).hidden=collapsed[index];b.setAttribute('aria-expanded',String(!collapsed[index]));updateToggleAll();}
      else if(b.hasAttribute('data-toggle-all')){var expand=!systemsExpanded();task.systems.forEach(function(s,index){collapsed[index]=!expand;});root.querySelectorAll('[data-toggle-system]').forEach(function(toggle){var index=toggle.dataset.toggleSystem;root.querySelector('#system-items-'+index).hidden=!expand;toggle.setAttribute('aria-expanded',String(expand));});b.textContent=expand?'全部收起':'全部展开';}
      else if(b.hasAttribute('data-next-unchecked')){nextUnchecked();}
      else if(b.hasAttribute('data-start')){
        b.disabled=true;var startVerification=readVerification();if(!startVerification)throw new Error('请先扫码核验车辆');
        await transact(id,function(t){if(finished(t))throw new Error('任务已结束');if(t.ownerId&&t.ownerId!==actor.id)throw new Error('任务已由 '+t.executor+' 开始');t.ownerId=actor.id;t.executor=actor.name;t.startedAt=stamp();if(t.status!=='overdue')t.status='running';t.scanned=true;t.scannedAt=stamp();t.scanSource='task';t.scanNetwork=startVerification.network||'';t.scanDistance=startVerification.distance==null?null:startVerification.distance;t.scanVerifiedAt=startVerification.atText||'';});
        clearVerification();setTab('work',false);render();toast('任务已开始，车辆核验通过');
      }
      else if(b.hasAttribute('data-go-scan'))scan();
      else if(b.hasAttribute('data-scan-confirm')){
        var confirmVerification=readVerification();if(!confirmVerification)throw new Error('车辆核验已过期，请重新扫码');
        await update(function(t){t.scanned=true;t.scannedAt=stamp();t.scanSource='task';t.scanNetwork=confirmVerification.network||'';t.scanDistance=confirmVerification.distance==null?null:confirmVerification.distance;t.scanVerifiedAt=confirmVerification.atText||'';},false);
        clearVerification();render();toast('车辆核验成功');
      }
      else if(b.hasAttribute('data-task-tools'))showTools();
      else if(b.hasAttribute('data-task-materials'))openMaterials();
      else if(b.hasAttribute('data-scan'))scan();
      else if(b.hasAttribute('data-save')){await update(function(t){t.savedAt=stamp();});toast('当前检查进度已保存');}
      else if(b.hasAttribute('data-result')){await update(function(t){if(b.dataset.result==='normal'&&(t.repairs[itemId]||(handling(t,itemId).history||[]).length))throw new Error('该异常已有处置记录，请在异常处置中记录结果，保留原始检查异常');t.answers[itemId]=Object.assign({},t.answers[itemId],{result:b.dataset.result});if(b.dataset.result==='abnormal'){t.answers[itemId].reportedBy=actor.name;t.answers[itemId].reportedAt=stamp();}t.savedAt=stamp();},true);if(b.dataset.result==='abnormal'&&filter==='pending')filter='abnormal';render();if(b.dataset.result==='normal')nextUnchecked(itemId);else{reveal('[data-item="'+itemId+'"]',true);toast('已标记异常，请补充现场材料，可直接录入处置结果');}}
      else if(b.hasAttribute('data-conclusion')){await update(function(t){t.conclusion=b.dataset.conclusion;},true);render();}
      else if(b.hasAttribute('data-preview'))await preview(itemId,Number(b.dataset.preview));
      else if(b.hasAttribute('data-delete-media')){
        var index=Number(b.dataset.deleteMedia),file=get(id).attachments[itemId][index];openDialog('删除现场附件','<p>删除后可重新拍摄；异常项提交时必须保留至少一份现场照片或视频。</p>','确认删除',async function(){await update(function(t){t.attachments[itemId]=(t.attachments[itemId]||[]).filter(function(f){return f.key!==file.key;});},true);/* 报修材料保留快照，不清除被报修引用的媒体。 */closeDialog();render();toast('附件已删除');});
      }
      else if(b.hasAttribute('data-repair'))await repair(itemId);
      else if(b.hasAttribute('data-submit'))await submit();
    }
    root.addEventListener('click',function(e){run(function(){return onClick(e);});});bar.addEventListener('click',function(e){run(function(){return onClick(e);});});
    root.addEventListener('input',function(e){if(e.target.matches('[data-check-search]')){query=e.target.value;applyFilters();return;}if(!e.target.matches('[data-remark]'))return;var node=e.target,itemId=node.closest('[data-item]').dataset.item,value=node.value;run(function(){return update(function(t){t.answers[itemId].remark=value;t.savedAt=stamp();},true);});});
    root.addEventListener('change',function(e){run(async function(){var node=e.target,card=node.closest('[data-item]');if(!card)return;var itemId=card.dataset.item;
      if(node.matches('[data-capture]')){var file=node.files[0];if(!file)return;assertOwner(get(id),true);if(!file.type.startsWith(node.dataset.capture==='video'?'video/':'image/'))throw new Error('请选择对应的照片或视频');node.disabled=true;var key=id+'-'+itemId+'-'+Date.now()+'-'+Math.random().toString(36).slice(2);await mediaStore('put',key,file);try{await update(function(t){if(t.answers[itemId].result!=='abnormal')throw new Error('检查结果已变化');(t.attachments[itemId]||(t.attachments[itemId]=[])).push({key:key,type:file.type,name:file.name});},true);}catch(e){await mediaStore('delete',key);throw e;}render();toast('现场材料已保存');}
    });});
    layer.addEventListener('click',function(e){run(async function(){var b=e.target.closest('button');if(e.target.classList.contains('overlay')||(b&&b.hasAttribute('data-close'))){closeDialog();return;}if(b&&b.hasAttribute('data-scan-match')){if(b.dataset.scanMatch==='false'){toast('车辆不一致，请扫描任务目标车辆');return;}await update(function(t){t.scanned=true;t.scannedAt=stamp();});closeDialog();setTab('work',false);render();toast('目标车辆确认成功');}});});
    root.addEventListener('keydown',function(e){if(!e.target.matches('[data-detail-tab]')||!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;e.preventDefault();var tabs=['work','issues','info'],index=tabs.indexOf(activeTab),tab=e.key==='Home'?'work':e.key==='End'?'info':tabs[(index+(e.key==='ArrowRight'?1:2))%3];setTab(tab);root.querySelector('[data-detail-tab="'+tab+'"]').focus();});
    document.addEventListener('keydown',function(e){if(!layer.children.length)return;if(e.key==='Escape'){closeDialog();return;}if(e.key==='Tab'){var focus=Array.from(layer.querySelectorAll('button,a,input,textarea,select')).filter(function(n){return !n.disabled;}),first=focus[0],last=focus[focus.length-1];if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}}});
    window.addEventListener('storage',function(e){if(e.key===KEY){var preserve=!!layer.querySelector('#actualMeasure,#repairDescription');if(!preserve)closeDialog();render();if(preserve)toast('异常处置状态已变化，保存前将重新校验');}});window.addEventListener('resize',updateStickyOffsets);window.addEventListener('pagehide',revoke);window.addEventListener('pageshow',function(e){if(e.persisted)render();});
    setInterval(function(){var fresh=get(id);if(fresh.status!==task.status){closeDialog();render();}},15000);render();
    if(params.get('scanResult')==='1'&&verification)setTimeout(function(){toast('车辆核验通过');},0);
  }
  document.addEventListener('DOMContentLoaded',function(){
    var page=document.body.dataset.page;
    if(page==='today')return;
    if(['scan','vehicle-tasks','materials'].includes(page))return;
    if(!['project-manager','safety-officer'].includes(role)){capsule('日常维护任务',function(){location.href='city-steward-home.html?choose=1';});var el=document.getElementById('detailRoot')||document.getElementById('taskList');el.innerHTML='<div class="empty"><p>当前角色没有日常维护任务权限</p><a href="city-steward-home.html?choose=1">选择工作角色</a></div>';var bar=document.getElementById('actionBar');if(bar)bar.hidden=true;var scanBtn=document.getElementById('scanBtn');if(scanBtn)scanBtn.hidden=true;return;}
    try{if(page==='issues')window.MaintenanceIssues.init();else if(page==='list')listInit();else if(page==='detail'||page==='issue-detail')detailInit();}catch(e){toast(e.message);}
  });
})();
