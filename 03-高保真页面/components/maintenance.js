(function () {
  'use strict';
  var KEY = 'kuwash-maintenance-v2', DATA = window.MAINTENANCE_DATA || [];
  var LABELS = {pending:'待开始',running:'进行中',overdue:'已逾期',completed:'已完成','late-completed':'逾期完成',invalid:'已失效'};
  var GROUPS = [{key:'pending',label:'待开始',statuses:['pending','overdue']},{key:'running',label:'进行中',statuses:['running']},{key:'completed',label:'已完成',statuses:['completed','late-completed']},{key:'invalid',label:'已失效',statuses:['invalid']}];
  var MEASURES = ['标定','更换','清理','加注','调整','维修','暂不处理'];
  var params = new URLSearchParams(location.search), role = params.get('role');
  if (['project-manager','safety-officer'].includes(role)) CityStewardRole.setRole(role);
  else if (!CityStewardRole.hasSelection()) CityStewardRole.setRole('project-manager');
  role = CityStewardRole.getCurrentRole().id;
  var actor = role === 'safety-officer' ? {id:'demo-safety',name:'王莉（安全员）'} : {id:'demo-manager',name:'陈志远（项目经理）'};
  var project = CityStewardCommon.getCurrentProject();
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]}); }
  function toast(msg) { var el=document.getElementById('toast');el.textContent=msg;el.classList.add('show');clearTimeout(toast.timer);toast.timer=setTimeout(function(){el.classList.remove('show');},2600); }
  function read() { try { return JSON.parse(localStorage.getItem(KEY)||'{}'); } catch(e) { throw new Error('无法读取已保存的任务，请检查浏览器存储设置'); } }
  function write(value) { try { localStorage.setItem(KEY,JSON.stringify(value)); } catch(e) { throw new Error('进度保存失败，请检查浏览器存储空间后重试'); } }
  function normalize(task,now) {
    var t=JSON.parse(JSON.stringify(task));now=now||Date.now();
    if (['pending','running','overdue'].includes(t.status) && new Date(t.deadlineAt).getTime() <= now) t.status=t.type==='日例保'&&!t.ownerId?'invalid':'overdue';
    t.statusText=LABELS[t.status];return t;
  }
  function get(id) { var source=DATA.find(function(t){return t.id===id;});if(!source)return null;return normalize(Object.assign({},source,read()[id]||{})); }
  function all() { return DATA.map(function(t){return get(t.id);}).filter(function(t){return t.projectId===project.id;}); }
  function items(t) { return t.systems.reduce(function(a,s){return a.concat(s.items.map(function(x){return Object.assign({system:s.name},x);}));},[]); }
  function finished(t) { return ['completed','late-completed','invalid'].includes(t.status); }
  function owns(t) { return !finished(t)&&t.ownerId===actor.id; }
  function editable(t) { return owns(t)&&t.scanned; }
  function stamp() { return new Date().toLocaleString('sv-SE',{timeZone:'Asia/Shanghai'}).slice(0,16); }
  function listUrl(group) { return 'maintenance-tasks.html?role='+encodeURIComponent(role)+(group?'&group='+group:''); }
  function detailUrl(id) { return 'maintenance-task-detail.html?id='+encodeURIComponent(id)+'&role='+encodeURIComponent(role); }
  function nextDate(t) {
    if(t.type==='日例保'||!t.completedAt)return '';
    var date=t.completedAt.slice(0,10), d=new Date(date+'T12:00:00Z'), months={'每季度':3,'每半年':6,'每年':12}[t.cycle];
    if(months){var original=d.getUTCDate();d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()+months);var end=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate();d.setUTCDate(Math.min(original,end));}
    else d.setUTCDate(d.getUTCDate()+(t.cycle==='每两日'?2:7));
    return d.toISOString().slice(0,10)+' 00:00';
  }
  function icon(name) { var paths={scan:'<path d="M4 8V4h4m8 0h4v4m0 8v4h-4M8 20H4v-4M8 8h8v8H8z"/>',camera:'<path d="M4 7h3l2-2h6l2 2h3v12H4z"/><circle cx="12" cy="13" r="3"/>',video:'<rect x="3" y="6" width="12" height="12" rx="2"/><path d="m15 10 6-3v10l-6-3"/>',check:'<path d="m5 12 4 4L19 6"/>',search:'<circle cx="10.8" cy="10.8" r="6.5"/><path d="m16 16 4.5 4.5"/>',empty:'<path d="M6 3h12l3 4v14H3V7l3-4ZM3 7h18M8 12h8M8 16h5"/>'};return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">'+paths[name]+'</svg>'; }
  function tag(t) { return '<span class="tag '+t.status+'">'+t.statusText+'</span>'; }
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
    capsule('日常维护任务',function(){location.href='maintenance-workspace.html?tab=service&role='+encodeURIComponent(role);});
    document.getElementById('stateTabs').innerHTML=GROUPS.map(function(g){return '<button type="button" class="state-tab" data-tab="'+g.key+'" role="tab">'+g.label+'<small id="count-'+g.key+'"></small></button>';}).join('');
    function render() {
      var tasks=all(),type=document.getElementById('typeFilter').value,group=GROUPS.find(function(g){return g.key===current;});
      GROUPS.forEach(function(g){document.getElementById('count-'+g.key).textContent=' '+tasks.filter(function(t){return g.statuses.includes(t.status);}).length;});
      document.querySelectorAll('[data-tab]').forEach(function(b){b.classList.toggle('active',b.dataset.tab===current);b.setAttribute('aria-selected',String(b.dataset.tab===current));});
      var shown=tasks.filter(function(t){return group.statuses.includes(t.status)&&(!type||t.type===type);});document.getElementById('listCount').textContent='共 '+shown.length+' 项任务';
      document.getElementById('taskList').innerHTML=shown.length?shown.map(function(t){return '<a class="task-card" href="'+detailUrl(t.id)+'" data-id="'+t.id+'"><span class="card-heading"><strong class="card-title" title="'+esc(t.plan)+' · '+esc(t.network)+'"><span class="plan-name">'+esc(t.plan)+'</span><span class="network-id">'+esc(t.network)+'</span></strong>'+tag(t)+'</span><span class="card-meta">'+esc(t.type)+' · '+esc(t.cycle)+'</span><span class="card-deadline '+(t.status==='overdue'?'late':'')+'">截止 '+esc(t.deadline)+'</span></a>';}).join(''):'<div class="empty">'+icon('empty')+'<p>暂无符合条件的维护任务</p></div>';
    }
    document.getElementById('stateTabs').addEventListener('click',function(e){var b=e.target.closest('[data-tab]');if(!b)return;current=b.dataset.tab;history.replaceState(null,'',listUrl(current));render();});
    document.getElementById('typeFilter').addEventListener('change',render);window.addEventListener('storage',function(e){if(e.key===KEY)render();});window.addEventListener('pageshow',render);setInterval(render,30000);render();
  }
  function detailInit() {
    var id=params.get('id')||DATA[0].id,task=get(id),root=document.getElementById('detailRoot'),bar=document.getElementById('actionBar'),layer=document.getElementById('dialogLayer'),objectUrls=[],lastFocus;
    var activeTab='work',filter='all',query='',collapsed={},tabScroll={work:0,info:0};
    capsule('日常维护任务详情',function(){location.href=listUrl();});
    if(!task||task.projectId!==project.id){root.innerHTML='<div class="empty">'+icon('empty')+'<p>任务不存在或不属于当前项目</p><a href="'+listUrl()+'">返回任务列表</a></div>';bar.hidden=true;return;}
    function info(k,v){return '<div class="info-row"><span>'+k+'</span><span>'+esc(v||'—')+'</span></div>';}
    function assertOwner(t,scan){if(!owns(t))throw new Error(finished(t)?'任务已结束，无法修改':'任务由其他人员执行，当前仅支持查看');if(scan&&!t.scanned)throw new Error('请先扫码确认目标车辆');}
    async function update(fn,scan){task=await transact(id,function(t){assertOwner(t,scan);fn(t);});return task;}
    function run(action){return Promise.resolve().then(action).catch(function(error){toast(error.message);task=get(id);render();});}
    function nextUnchecked(currentId){var list=Array.from(root.querySelectorAll('[data-item]:not([hidden])')),index=list.findIndex(function(x){return x.dataset.item===currentId;}),ordered=list.slice(index+1).concat(list.slice(0,index+1));var next=ordered.find(function(x){return x.dataset.resultState==='pending';});if(next)reveal('[data-item="'+next.dataset.item+'"]',true);else if(items(task).every(function(x){return task.answers[x.id]&&task.answers[x.id].result;}))reveal('#conclusion',true);else toast('当前筛选内没有待检查项，可清除筛选查看其余项目');}
    function revoke(){objectUrls.forEach(function(u){URL.revokeObjectURL(u);});objectUrls=[];}
    function systemsExpanded(){return task.systems.every(function(s,index){return !collapsed[index];});}
    function updateToggleAll(){var toggle=root.querySelector('[data-toggle-all]');if(toggle)toggle.textContent=systemsExpanded()?'全部收起':'全部展开';}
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
          if(readOnly)html+='<div class="read-result"><p>处置措施：'+esc(a.measure||'未填写')+'</p><p>备注：'+esc(a.remark||'—')+'</p></div>';
          else html+='<label class="field"><span><b class="required">*</b>处置措施</span><select data-measure '+(!can?'disabled':'')+' aria-label="处置措施"><option value="">请选择</option>'+MEASURES.map(function(v){return '<option '+(a.measure===v?'selected':'')+'>'+v+'</option>';}).join('')+'</select></label><label class="field"><span>备注<span class="optional">选填</span></span><textarea data-remark '+(!can?'disabled':'')+' placeholder="补充现场情况与处置说明" aria-label="检查项备注">'+esc(a.remark||'')+'</textarea></label>';
          if(repair)html+='<p class="repair-record">已报修 · '+esc(repair.no)+'<br>仍需完成其余检查项并提交检查结论。</p>';
          else if(!readOnly&&can)html+='<button type="button" class="repair-button" data-repair>现场无法处置？发起报修</button>';
          html+='</div>';
        }
        return html+'</article>'+(index===items(task).length-1?'</div></section>':'');
      }).join('');
    }
    function render() {
      var scrollY=window.scrollY;
      task=get(id);revoke();var checks=items(task),done=checks.filter(function(x){return !!(task.answers[x.id]&&task.answers[x.id].result);}).length;
      var other=task.ownerId&&task.ownerId!==actor.id,can=editable(task),abnormal=checks.filter(function(x){return task.answers[x.id]&&task.answers[x.id].result==='abnormal';}).length;
      var incomplete=checks.filter(function(x){var a=task.answers[x.id]||{};return a.result==='abnormal'&&(!(task.attachments[x.id]||[]).length||!MEASURES.includes(a.measure));}).length;
      var statusNote=task.status==='invalid'?'日例保未在有效期内开始，任务已失效，仅支持查看。':other&&!finished(task)?esc(task.executor)+' 正在执行，您当前仅支持查看。':task.status==='overdue'?'任务已逾期，仍由执行人继续完成检查。':'';
      root.innerHTML='<div class="detail-chrome"><section class="vehicle-identity" aria-label="任务概要"><div class="identity-meta"><span class="identity-network">'+esc(task.network)+'</span><span class="identity-divider" aria-hidden="true">·</span><span class="identity-type">'+esc(task.type)+'</span><span class="identity-divider" aria-hidden="true">·</span>'+tag(task)+'</div><p class="identity-plan">'+esc(task.plan)+'</p></section><div class="detail-tabs" role="tablist" aria-label="任务详情内容"><button type="button" id="workTab" role="tab" data-detail-tab="work" aria-controls="workPanel" aria-selected="'+String(activeTab==='work')+'" tabindex="'+(activeTab==='work'?'0':'-1')+'">维护项目 <span>'+checks.length+'</span></button><button type="button" id="infoTab" role="tab" data-detail-tab="info" aria-controls="infoPanel" aria-selected="'+String(activeTab==='info')+'" tabindex="'+(activeTab==='info'?'0':'-1')+'">任务信息</button></div></div>'+
        '<div id="workPanel" class="work-panel" role="tabpanel" aria-labelledby="workTab" '+(activeTab==='work'?'':'hidden')+'>'+
        (statusNote?'<div class="work-notice warning">'+statusNote+'</div>':'')+
        (!task.scanned&&!finished(task)?'<div class="verification-gate">'+icon('scan')+'<div><strong>'+(owns(task)?'核验车辆后开始逐项检查':'开始任务后扫码核验车辆')+'</strong><p>'+(owns(task)?'请扫描 '+esc(task.network)+' 的车辆二维码':'首位开始者负责执行本次检查')+'</p></div>'+(owns(task)?'<button type="button" data-scan>扫码核验</button>':'')+'</div>':'')+
        '<div class="inspection-tools"><div class="check-filters" role="group" aria-label="筛选检查项"><button type="button" data-filter="all">全部 '+checks.length+'</button><button type="button" data-filter="pending">待检查 '+(checks.length-done)+'</button><button type="button" data-filter="abnormal">异常 '+abnormal+'</button><button type="button" class="expand-button" data-toggle-all aria-label="展开或收起全部维护项目">'+(systemsExpanded()?'全部收起':'全部展开')+'</button></div><div class="check-search-row"><label class="check-search">'+icon('search')+'<input type="search" data-check-search placeholder="搜索系统、部件、检查项目" aria-label="搜索检查项" value="'+esc(query)+'"></label><button type="button" class="next-unchecked" data-next-unchecked>'+(done===checks.length?'查看结论':'下一未检')+' →</button></div></div>'+
        '<section class="check-list" aria-label="车辆检查项">'+renderChecks()+'<div class="check-empty" hidden><p>没有符合条件的检查项</p><button type="button" data-reset-filter>清除筛选</button></div></section>'+
        '<section class="conclusion detail-section" id="conclusion"><h2 class="detail-section-title">车辆使用结论</h2><p>完成全部检查后，判断车辆能否使用。</p>'+(finished(task)||other?'<div class="read-result"><b>'+ (task.conclusion==='usable'?'车辆可用':task.conclusion==='unusable'?'车辆不可用':'未填写')+'</b></div>':'<div class="answer-buttons" role="group" aria-label="车辆使用结论"><button type="button" data-conclusion="usable" aria-pressed="'+String(task.conclusion==='usable')+'" class="'+(task.conclusion==='usable'?'selected':'')+'" '+(!can?'disabled':'')+'>车辆可用</button><button type="button" data-conclusion="unusable" aria-pressed="'+String(task.conclusion==='unusable')+'" class="abnormal '+(task.conclusion==='unusable'?'selected':'')+'" '+(!can?'disabled':'')+'>车辆不可用</button></div>')+'</section></div>'+
        '<div id="infoPanel" class="info-panel" role="tabpanel" aria-labelledby="infoTab" '+(activeTab==='info'?'':'hidden')+'><section class="detail-section" aria-label="任务信息"><h2 class="detail-section-title">任务信息</h2><div class="info-list">'+info('维护周期',task.cycle)+info('截止时间',task.deadline)+info('执行人',task.executor)+info('生成时间',task.generatedAt)+(task.startedAt?info('开始时间',task.startedAt):'')+(task.completedAt?info('完成时间',task.completedAt):'')+(nextDate(task)?info('下周期起始时间',nextDate(task)):'')+(task.sourcePlan?info('来源计划',task.sourcePlan):'')+'</div>'+(task.preTrip?'<div class="notice">出车前检查：该日例保要求完成后才能启动车辆。</div>':'')+'</section><section class="detail-section" aria-label="目标车辆"><h2 class="detail-section-title">目标车辆</h2><div class="info-list">'+info('网联编号',task.network)+info('车牌号',task.plate)+info('车型',task.vehicle)+info('车辆核验',task.scanned?'已核验 · '+task.scannedAt:'未核验')+'</div></section></div>';
      if(finished(task)||other){bar.innerHTML='<div class="readonly-note">'+(finished(task)?'任务已结束，仅支持查看':'由 '+esc(task.executor)+' 执行，当前仅支持查看')+'</div>';}
      else if(!task.ownerId){bar.innerHTML='<button class="primary" type="button" data-start>开始任务</button>';}
      else bar.innerHTML='<div class="action-hint">'+(can?'已检查 '+done+'/'+checks.length+' 项'+(incomplete?' · '+incomplete+' 项异常待补充':''):'核验目标车辆后可填写检查结果')+'</div><div class="action-buttons"><button class="secondary" type="button" data-save>保存进度</button><button class="primary" type="button" '+(can?'data-submit':'data-scan')+'>'+(can?'完成检查':'扫码确认车辆')+'</button></div>';
      applyFilters();
      window.scrollTo({top:scrollY,behavior:'instant'});
      hydrate();
    }
    function setTab(tab,restore){if(activeTab===tab)return;tabScroll[activeTab]=window.scrollY;activeTab=tab;root.querySelectorAll('[data-detail-tab]').forEach(function(b){var selected=b.dataset.detailTab===tab;b.setAttribute('aria-selected',String(selected));b.tabIndex=selected?0:-1;});document.getElementById('workPanel').hidden=tab!=='work';document.getElementById('infoPanel').hidden=tab!=='info';window.scrollTo({top:restore===false?0:tabScroll[tab],behavior:'instant'});}
    function applyFilters(){var shown=0;root.querySelectorAll('[data-item]').forEach(function(card){var visible=(filter==='all'||(filter==='pending'?card.dataset.resultState==='pending':card.dataset.resultState==='abnormal'))&&(!query.trim()||card.dataset.search.includes(query.trim().toLowerCase()));card.hidden=!visible;if(visible)shown++;});root.querySelectorAll('.check-system').forEach(function(group){var visible=!!group.querySelector('[data-item]:not([hidden])');group.hidden=!visible;});root.querySelector('.check-empty').hidden=shown>0;root.querySelectorAll('[data-filter]').forEach(function(b){b.classList.toggle('active',b.dataset.filter===filter);b.setAttribute('aria-pressed',String(b.dataset.filter===filter));});}
    function reveal(selector,keepFilters){setTab('work',false);if(!keepFilters){filter='all';query='';var input=root.querySelector('[data-check-search]');if(input)input.value='';}applyFilters();var el=root.querySelector(selector);if(el){var group=el.closest('.check-system');if(group){collapsed[group.dataset.system]=false;group.querySelector('.system-items').hidden=false;group.querySelector('[data-toggle-system]').setAttribute('aria-expanded','true');}el.scrollIntoView({behavior:'smooth',block:'start'});}return el;}
    function targetError(message,selector){toast(message);var el=reveal(selector);if(el){el.classList.add('error-target');setTimeout(function(){el.classList.remove('error-target');},2500);}return false;}
    async function validate(t){
      assertOwner(t,true);var checkItems=items(t),missing=checkItems.find(function(x){return !t.answers[x.id]||!t.answers[x.id].result;});if(missing)return targetError('请完成所有检查项','[data-item="'+missing.id+'"]');
      for(var i=0;i<checkItems.length;i++){var x=checkItems[i],a=t.answers[x.id];if(a.result!=='abnormal')continue;var files=t.attachments[x.id]||[];if(!files.length||!MEASURES.includes(a.measure))return targetError('异常项需补充现场照片或视频，并选择处置措施','[data-item="'+x.id+'"]');for(var n=0;n<files.length;n++)if(!await mediaStore('get',files[n].key))return targetError('现场附件不可用，请删除后重新拍摄','[data-item="'+x.id+'"]');}
      if(!['usable','unusable'].includes(t.conclusion))return targetError('请判断车辆是否能够使用','#conclusion');return true;
    }
    async function submit(){
      task=get(id);if(!await validate(task))return;
      var others=all().filter(function(t){return t.id!==id&&t.network===task.network&&!finished(t);});
      openDialog('确认提交检查','<p>已检查 '+items(task).length+' 项，异常 '+items(task).filter(function(x){return task.answers[x.id].result==='abnormal';}).length+' 项；结论为'+(task.conclusion==='usable'?'车辆可用':'车辆不可用')+'。</p>'+(others.length?'<div class="notice warning">当前车辆还有 '+others.length+' 项未完成日常维护任务。</div>'+others.map(function(t){return '<a class="other-task" href="'+detailUrl(t.id)+'">'+esc(t.type)+' · '+esc(t.cycle)+' · '+t.statusText+'<small>截止 '+esc(t.deadline)+'</small></a>';}).join(''):''),'提交检查结果',async function(button){
        button.disabled=true;button.textContent='提交中…';
        try{var fresh=get(id);if(!await validate(fresh)){closeDialog();return;}var snapshot=JSON.stringify(fresh);task=await transact(id,function(t){assertOwner(t,true);if(JSON.stringify(t)!==snapshot)throw new Error('任务内容已变化，请核对后重新提交');t.status=t.status==='overdue'?'late-completed':'completed';t.completedAt=stamp();t.statusText=LABELS[t.status];});render();
          openDialog('检查已完成','<div class="success-symbol">'+icon('check')+'</div><p>'+task.statusText+' · '+(task.conclusion==='usable'?'车辆可用':'车辆不可用')+'</p>'+(others.length?'<div class="notice">请继续关注本车其余 '+others.length+' 项未完成维护任务。</div>':''),'返回已完成任务',function(){location.href=listUrl('completed');});
        }catch(e){button.disabled=false;button.textContent='提交检查结果';toast(e.message);render();}
      });
    }
    function openDialog(title,content,action,onAction){
      closeDialog();lastFocus=document.activeElement;document.body.classList.add('modal-open');layer.innerHTML='<div class="overlay"><section class="sheet" role="dialog" aria-modal="true" aria-labelledby="dialogTitle"><div class="sheet-header"><h2 id="dialogTitle">'+esc(title)+'</h2><button type="button" class="sheet-close" data-close aria-label="关闭弹窗">×</button></div>'+content+(action?'<div class="sheet-actions"><button type="button" class="secondary" data-close>取消</button><button type="button" class="primary" data-confirm>'+esc(action)+'</button></div>':'')+'</section></div>';
      layer.querySelector('[data-close]').focus();if(onAction)layer.querySelector('[data-confirm]').addEventListener('click',function(e){run(function(){return onAction(e.target);});});
    }
    function closeDialog(){layer.innerHTML='';document.body.classList.remove('modal-open');if(lastFocus&&lastFocus.isConnected)lastFocus.focus();}
    function scan(){
      if(!owns(get(id)))throw new Error('请先开始任务，或由任务执行人操作');
      openDialog('扫描车辆二维码','<div class="scan-frame">'+icon('scan')+'</div><p>核对目标车辆：'+esc(task.network)+'</p><p class="field-hint">原型扫码演示，正式小程序调用设备扫码。</p><div class="scan-demo"><button type="button" class="secondary" data-scan-match="false">扫描其他车辆</button><button type="button" class="primary" data-scan-match="true">扫描目标车辆</button></div>');
    }
    async function preview(itemId,index){var fileInfo=get(id).attachments[itemId][index],file=await mediaStore('get',fileInfo.key);if(!file)throw new Error('附件不可用，请重新拍摄');var url=URL.createObjectURL(file);objectUrls.push(url);openDialog('现场'+(fileInfo.type.startsWith('video/')?'视频':'照片'),fileInfo.type.startsWith('video/')?'<video class="preview-media" controls playsinline src="'+url+'"></video>':'<img class="preview-media" alt="现场照片" src="'+url+'">');}
    async function repair(itemId){
      task=get(id);assertOwner(task,true);var a=task.answers[itemId],files=task.attachments[itemId]||[];if(!files.length||!a||!MEASURES.includes(a.measure))throw new Error('请先补充现场材料和处置措施');
      var check=items(task).find(function(x){return x.id===itemId;});
      openDialog('发起故障报修','<p>'+esc(task.network)+' · '+esc(check.name)+'</p><p class="field-hint">已带入当前维护任务、车辆和 '+files.length+' 份现场材料。</p><label class="field"><span><b class="required">*</b>故障描述</span><textarea id="repairDescription" placeholder="请描述故障现象">'+esc(a.remark||'')+'</textarea></label>','提交报修',async function(button){
        var desc=document.getElementById('repairDescription').value.trim();if(!desc){toast('请补充故障描述');return;}button.disabled=true;
        try{await update(function(t){if(t.repairs[itemId])throw new Error('该检查项已经发起报修');if(t.answers[itemId].result!=='abnormal')throw new Error('检查结果已变化，请重新核对');t.repairs[itemId]={no:'BX-'+Date.now(),description:desc,createdAt:stamp(),vehicle:t.network,taskId:id,mediaKeys:(t.attachments[itemId]||[]).map(function(f){return f.key;})};},true);closeDialog();render();toast('报修已记录，请继续完成其余检查项');}catch(e){button.disabled=false;throw e;}
      });
    }
    async function onClick(e){
      var b=e.target.closest('button');if(!b||b.disabled)return;var card=b.closest('[data-item]'),itemId=card&&card.dataset.item;
      if(b.hasAttribute('data-detail-tab')){setTab(b.dataset.detailTab);}
      else if(b.hasAttribute('data-filter')){filter=b.dataset.filter;applyFilters();}
      else if(b.hasAttribute('data-reset-filter')){filter='all';query='';root.querySelector('[data-check-search]').value='';applyFilters();}
      else if(b.hasAttribute('data-toggle-system')){var index=b.dataset.toggleSystem;collapsed[index]=!collapsed[index];root.querySelector('#system-items-'+index).hidden=collapsed[index];b.setAttribute('aria-expanded',String(!collapsed[index]));updateToggleAll();}
      else if(b.hasAttribute('data-toggle-all')){var expand=!systemsExpanded();task.systems.forEach(function(s,index){collapsed[index]=!expand;});root.querySelectorAll('[data-toggle-system]').forEach(function(toggle){var index=toggle.dataset.toggleSystem;root.querySelector('#system-items-'+index).hidden=!expand;toggle.setAttribute('aria-expanded',String(expand));});b.textContent=expand?'全部收起':'全部展开';}
      else if(b.hasAttribute('data-next-unchecked')){nextUnchecked();}
      else if(b.hasAttribute('data-start')){b.disabled=true;await transact(id,function(t){if(finished(t))throw new Error('任务已结束');if(t.ownerId)throw new Error('任务已由 '+t.executor+' 开始');t.ownerId=actor.id;t.executor=actor.name;t.startedAt=stamp();if(t.status!=='overdue')t.status='running';});setTab('work',false);render();toast('任务已开始，请扫码确认车辆');}
      else if(b.hasAttribute('data-scan'))scan();
      else if(b.hasAttribute('data-save')){await update(function(t){t.savedAt=stamp();});toast('当前检查进度已保存');}
      else if(b.hasAttribute('data-result')){await update(function(t){t.answers[itemId]=Object.assign({},t.answers[itemId],{result:b.dataset.result});t.savedAt=stamp();},true);if(b.dataset.result==='abnormal'&&filter==='pending')filter='abnormal';render();if(b.dataset.result==='normal')nextUnchecked(itemId);else{reveal('[data-item="'+itemId+'"]',true);toast('已标记异常，请补充现场材料与处置措施');}}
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
    root.addEventListener('change',function(e){run(async function(){var node=e.target,card=node.closest('[data-item]');if(!card)return;var itemId=card.dataset.item;if(node.matches('[data-measure]')){await update(function(t){t.answers[itemId].measure=node.value;t.savedAt=stamp();},true);}
      if(node.matches('[data-capture]')){var file=node.files[0];if(!file)return;assertOwner(get(id),true);if(!file.type.startsWith(node.dataset.capture==='video'?'video/':'image/'))throw new Error('请选择对应的照片或视频');node.disabled=true;var key=id+'-'+itemId+'-'+Date.now()+'-'+Math.random().toString(36).slice(2);await mediaStore('put',key,file);try{await update(function(t){if(t.answers[itemId].result!=='abnormal')throw new Error('检查结果已变化');(t.attachments[itemId]||(t.attachments[itemId]=[])).push({key:key,type:file.type,name:file.name});},true);}catch(e){await mediaStore('delete',key);throw e;}render();toast('现场材料已保存');}
    });});
    layer.addEventListener('click',function(e){run(async function(){var b=e.target.closest('button');if(e.target.classList.contains('overlay')||(b&&b.hasAttribute('data-close'))){closeDialog();return;}if(b&&b.hasAttribute('data-scan-match')){if(b.dataset.scanMatch==='false'){toast('车辆不一致，请扫描任务目标车辆');return;}await update(function(t){t.scanned=true;t.scannedAt=stamp();});closeDialog();setTab('work',false);render();toast('目标车辆确认成功');}});});
    root.addEventListener('keydown',function(e){if(!e.target.matches('[data-detail-tab]')||!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;e.preventDefault();var tab=e.key==='Home'?'work':e.key==='End'?'info':activeTab==='work'?'info':'work';setTab(tab);root.querySelector('[data-detail-tab="'+tab+'"]').focus();});
    document.addEventListener('keydown',function(e){if(!layer.children.length)return;if(e.key==='Escape'){closeDialog();return;}if(e.key==='Tab'){var focus=Array.from(layer.querySelectorAll('button,a,input,textarea,select')).filter(function(n){return !n.disabled;}),first=focus[0],last=focus[focus.length-1];if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}}});
    window.addEventListener('storage',function(e){if(e.key===KEY){closeDialog();render();}});window.addEventListener('pagehide',revoke);window.addEventListener('pageshow',render);
    setInterval(function(){var fresh=get(id);if(fresh.status!==task.status){closeDialog();render();}},15000);render();
  }
  document.addEventListener('DOMContentLoaded',function(){
    if(!['project-manager','safety-officer'].includes(role)){capsule('日常维护任务',function(){location.href='city-steward-home.html?choose=1';});var el=document.getElementById('detailRoot')||document.getElementById('taskList');el.innerHTML='<div class="empty"><p>当前角色没有日常维护任务权限</p><a href="city-steward-home.html?choose=1">选择工作角色</a></div>';var bar=document.getElementById('actionBar');if(bar)bar.hidden=true;return;}
    try{document.body.dataset.page==='list'?listInit():detailInit();}catch(e){toast(e.message);}
  });
})();
