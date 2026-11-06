(function(){
  'use strict';
  function init(){
    var api=window.MaintenanceTasks,esc=api.esc,params=new URLSearchParams(location.search),saved;
    try{saved=JSON.parse(sessionStorage.getItem('maintenance-issue-query-'+api.role)||'{}');}catch(e){saved={};}
    var states=[['pending','未处理'],['reported','已报修'],['resolved','已恢复正常'],['all','全部']];
    var current=states.some(function(s){return s[0]===saved.status;})?saved.status:'pending',type=saved.type||'',mine=!!saved.mine,query=saved.query||'';
    var list=document.getElementById('taskList'),tabs=document.getElementById('issueTabs'),search=document.getElementById('issueSearch'),sheet=document.getElementById('filterSheet');
    var types=['日例保','短维保','中维保','长维保'];if(!types.includes(type))type='';
    TopCapsule.mount(document.getElementById('capsule'),{title:'日常维护异常项',back:function(){location.href='maintenance-workspace.html?role='+encodeURIComponent(api.role)+'&tab=service';}});
    search.value=query;
    function url(t,x){return 'maintenance-issue-detail.html?id='+encodeURIComponent(t.id)+'&item='+encodeURIComponent(x.id)+'&role='+encodeURIComponent(api.role);}
    function persist(){try{sessionStorage.setItem('maintenance-issue-query-'+api.role,JSON.stringify({status:current,type:type,mine:mine,query:query}));}catch(e){/* 存储不可用时仍支持当前页面查询。 */}}
    function render(){
      var rows=[];api.all().forEach(function(t){api.anomalies(t).forEach(function(x){rows.push({task:t,item:x,answer:t.answers[x.id],handling:api.handling(t,x.id),status:api.issueStatus(t,x.id)});});});
      var needle=query.trim().toLocaleLowerCase();
      var scoped=rows.filter(function(r){var t=r.task,x=r.item,a=r.answer;return (!type||t.type===type)&&(!mine||(a.reportedBy?a.reportedBy===api.actor.name:t.ownerId===api.actor.id))&&(!needle||[t.id,t.plan,t.network,t.plate,t.vehicle,t.executor,x.system,x.part,x.name,a.remark,a.reportedBy].join(' ').toLocaleLowerCase().includes(needle));});
      tabs.innerHTML=states.map(function(s){var count=scoped.filter(function(r){return s[0]==='all'||r.status===s[0];}).length;return '<button class="state-tab '+(current===s[0]?'active':'')+'" role="tab" type="button" data-status="'+s[0]+'" aria-selected="'+(current===s[0])+'">'+s[1]+'<small>'+count+'</small></button>';}).join('');
      var shown=scoped.filter(function(r){return current==='all'||r.status===current;}).sort(function(a,b){return String(b.answer.reportedAt||b.task.startedAt||'').localeCompare(String(a.answer.reportedAt||a.task.startedAt||''))||a.task.id.localeCompare(b.task.id)||a.item.id.localeCompare(b.item.id);});
      document.getElementById('issueCount').textContent='共 '+shown.length+' 项';
      document.getElementById('issueTypeLabel').textContent=type||'全部类型';document.getElementById('issueMine').setAttribute('aria-pressed',String(mine));
      list.innerHTML=shown.length?shown.map(function(r){var t=r.task,x=r.item,a=r.answer,h=r.handling;return '<a class="tracking-card" data-task="'+esc(t.id)+'" data-issue="'+esc(x.id)+'" href="'+url(t,x)+'"><div class="issue-heading"><strong class="tracking-vehicle">'+esc(t.network)+' · '+esc(t.plate)+'</strong><span class="issue-status '+r.status+'">'+api.labels[r.status]+'</span></div><h2 class="tracking-title">'+esc(x.part)+' · '+esc(x.name)+'</h2>'+(String(a.remark||'').trim()?'<p class="tracking-description">'+esc(a.remark)+'</p>':'')+'<div class="tracking-meta"><span>'+esc(t.type)+' · '+esc(t.cycle)+'</span><span>'+esc(x.system)+'</span></div><div class="tracking-meta"><span>检查结果：异常</span></div><div class="tracking-meta"><span>上报人 '+esc(a.reportedBy||t.executor)+'</span><span>'+esc(a.reportedAt||'上报时间未记录')+'</span></div>'+(h.updatedAt?'<p class="tracking-update">最近处置 '+esc(h.handler)+' · '+esc(h.updatedAt)+'</p>':'')+'<div class="tracking-source"><span>'+esc(t.plan)+' · '+esc(t.statusText)+'</span><b>查看详情 →</b></div></a>';}).join(''):'<div class="empty">'+api.icon('empty')+'<p>'+(rows.length?'暂无符合条件的异常项':'当前项目暂无日常维护异常项')+'</p><p class="field-hint">'+(rows.length?'可切换状态或重置筛选条件':'维护任务检查中发现的异常将在此汇总')+'</p></div>';
      persist();
    }
    function safeRender(){try{render();}catch(e){list.innerHTML='<div class="empty"><p>'+esc(e.message)+'</p></div>';}}
    tabs.addEventListener('click',function(e){var b=e.target.closest('[data-status]');if(b){current=b.dataset.status;safeRender();}});
    search.addEventListener('input',function(){query=search.value;safeRender();});
    document.getElementById('issueMine').addEventListener('click',function(){mine=!mine;safeRender();});
    document.getElementById('issueReset').addEventListener('click',function(){type='';mine=false;query='';current='pending';search.value='';safeRender();});
    var previousOverflow='';
    function close(){sheet.classList.remove('show');document.body.style.overflow=previousOverflow;document.getElementById('issueTypeChip').focus();}
    document.getElementById('issueTypeChip').addEventListener('click',function(){previousOverflow=document.body.style.overflow;document.getElementById('filterSheetItems').innerHTML=[''].concat(types).map(function(v){return '<button type="button" class="filter-sheet-item '+(type===v?'active':'')+'" data-type="'+v+'">'+(v||'全部类型')+'<span class="filter-sheet-check">✓</span></button>';}).join('');sheet.classList.add('show');document.body.style.overflow='hidden';sheet.querySelector('.filter-sheet-item.active').focus();});
    sheet.addEventListener('click',function(e){var b=e.target.closest('[data-type]');if(b){type=b.dataset.type;close();safeRender();}else if(e.target===sheet||e.target.closest('#filterSheetClose'))close();});
    document.addEventListener('keydown',function(e){if(!sheet.classList.contains('show'))return;if(e.key==='Escape'){close();return;}if(e.key==='Tab'){var nodes=Array.from(sheet.querySelectorAll('button')),first=nodes[0],last=nodes[nodes.length-1];if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}}});
    window.addEventListener('storage',function(e){if(e.key===api.key)safeRender();});window.addEventListener('pageshow',safeRender);safeRender();
  }
  window.MaintenanceIssues={init:init};
})();
