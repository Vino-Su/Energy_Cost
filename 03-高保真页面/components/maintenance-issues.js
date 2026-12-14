(function(){
  'use strict';
  function init(){
    var api=window.MaintenanceTasks,esc=api.esc,params=new URLSearchParams(location.search),saved;
    try{saved=JSON.parse(sessionStorage.getItem('maintenance-issue-query-'+api.role)||'{}');}catch(e){saved={};}
    var states=[['abnormal','异常'],['reported','已报修'],['recovered','异常已恢复'],['all','全部']];
    var current=states.some(function(s){return s[0]===saved.status;})?saved.status:'abnormal',type=saved.type||'',mine=!!saved.mine,query=saved.query||'';
    var list=document.getElementById('taskList'),tabs=document.getElementById('issueTabs'),search=document.getElementById('issueSearch'),sheet=document.getElementById('filterSheet');
    var types=['日例保','短维保','中维保','长维保'];if(!types.includes(type))type='';
    TopCapsule.mount(document.getElementById('capsule'),{title:'周期运维异常项',back:function(){location.href='maintenance-workspace.html?role='+encodeURIComponent(api.role)+'&tab=service';}});
    search.value=query;
    function url(t,x){return 'maintenance-issue-detail.html?id='+encodeURIComponent(t.id)+'&item='+encodeURIComponent(x.id)+'&role='+encodeURIComponent(api.role);}
    function persist(){try{sessionStorage.setItem('maintenance-issue-query-'+api.role,JSON.stringify({status:current,type:type,mine:mine,query:query}));}catch(e){/* 存储不可用时仍支持当前页面查询。 */}}
    function render(){
      var rows=[];api.all().forEach(function(t){api.anomalies(t).forEach(function(x){rows.push({task:t,item:x,answer:t.answers[x.id],handling:api.handling(t,x.id),status:api.issueStatus(t,x.id),repair:api.repairReported(t,x.id)});});});
      // 五类状态机：异常与异常已恢复是主状态，已报修是按报修单独立计算的附加标签。
      function matches(r,key){if(key==='all')return true;if(key==='abnormal')return r.status!=='resolved';if(key==='reported')return r.repair;if(key==='recovered')return r.status==='resolved';return true;}
      var needle=query.trim().toLocaleLowerCase();
      var scoped=rows.filter(function(r){var t=r.task,x=r.item,a=r.answer;return (!type||t.type===type)&&(!mine||(a.reportedBy?a.reportedBy===api.actor.name:t.ownerId===api.actor.id))&&(!needle||[t.id,t.plan,t.network,t.plate,t.vehicle,t.executor,x.system,x.part,x.name,a.remark,a.reportedBy].join(' ').toLocaleLowerCase().includes(needle));});
      tabs.innerHTML=states.map(function(s){var count=scoped.filter(function(r){return matches(r,s[0]);}).length;return '<button class="state-tab '+(current===s[0]?'active':'')+'" role="tab" type="button" data-status="'+s[0]+'" aria-selected="'+(current===s[0])+'">'+s[1]+'<small>'+count+'</small></button>';}).join('');
      var shown=scoped.filter(function(r){return matches(r,current);}).sort(function(a,b){return String(b.answer.reportedAt||b.task.startedAt||'').localeCompare(String(a.answer.reportedAt||a.task.startedAt||''))||a.task.id.localeCompare(b.task.id)||a.item.id.localeCompare(b.item.id);});
      document.getElementById('issueCount').textContent='共 '+shown.length+' 项';
      document.getElementById('issueTypeLabel').textContent=type||'全部类型';document.getElementById('issueMine').setAttribute('aria-pressed',String(mine));
      list.innerHTML=shown.length?shown.map(function(r){var t=r.task,x=r.item,a=r.answer,p=api.issueProgressData(t,x);return '<a class="issue-card issue-card-compact tracking-card" data-task="'+esc(t.id)+'" data-issue="'+esc(x.id)+'" href="'+url(t,x)+'"><div class="issue-item-head"><span class="pager-row-part">'+esc(t.network)+' · '+esc(t.plate)+'</span><div class="pager-row-title"><b>'+esc(x.name)+'</b><span class="item-status '+(r.status==='resolved'?'recovered':'abnormal')+'">'+(r.status==='resolved'?'异常已恢复':'异常')+'</span>'+(r.repair?'<span class="issue-status reported item-handling" aria-label="报修状态：已报修">已报修</span>':'')+'</div><p class="pager-row-standard">'+esc(x.system)+' · '+esc(x.part)+'</p></div>'+(String(a.remark||'').trim()?'<p class="issue-description">异常：'+esc(a.remark)+'</p>':'')+'<div class="issue-progress">'+(p.latest?'<p class="issue-progress-summary"><span>最新进展：</span>'+esc(p.summary)+'</p>'+(p.at?'<time class="issue-progress-time">'+esc(p.at)+'</time>':''):'<p class="issue-progress-empty">暂无处置记录</p>')+'<div class="issue-detail-link"><span>过程记录 '+p.count+' 条</span><span>查看详情 <span aria-hidden="true">›</span></span></div></div></a>';}).join(''):'<div class="empty">'+api.icon('empty')+'<p>'+(rows.length?'暂无符合条件的异常项':'当前项目暂无周期运维异常项')+'</p><p class="field-hint">'+(rows.length?'可切换状态或重置筛选条件':'维护任务检查中发现的异常将在此汇总')+'</p></div>';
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
