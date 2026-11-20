(function () {
  'use strict';
  var api = window.MaintenanceTasks;
  var params = new URLSearchParams(location.search);
  var role = api ? api.role : (params.get('role') || 'project-manager');
  var state = { status: params.get('status') || 'pending', range: params.get('range') || '7', start: params.get('start') || '', end: params.get('end') || '' };
  var STATUS = [{key:'pending',label:'待处理',statuses:['pending','overdue']},{key:'running',label:'进行中',statuses:['running']},{key:'completed',label:'已完成',statuses:['completed','late-completed']}];
  var TIME_FILTERS = [{key:'all',label:'全部时间',days:null},{key:'7',label:'近7天',days:7},{key:'30',label:'近30天',days:30},{key:'180',label:'近半年',days:180},{key:'custom',label:'自定义时间段',days:null}];
  if(!STATUS.some(function(item){return item.key===state.status;}))state.status='pending';
  if(!TIME_FILTERS.some(function(item){return item.key===state.range;}))state.range='7';
  if(state.range==='custom'&&(!state.start||!state.end))state.range='7';
  function esc(v){return api&&api.esc?api.esc(v):String(v==null?'':v).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
  function label(status){return {pending:'待开始',running:'进行中',overdue:'已逾期',completed:'已完成','late-completed':'逾期完成'}[status]||status||'待开始';}
  function deadlineCompare(a,b){var x=a||'',y=b||'';if(x&&y)return x.localeCompare(y);if(x)return -1;if(y)return 1;return 0;}
  function all(){return api&&api.dynamicAll?api.dynamicAll().filter(function(o){return o.status!=='invalid'&&o.status!=='cancelled';}):[];}
  function isoDay(offset){var today=new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Shanghai'}),d=new Date(today+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+offset);return d.toISOString().slice(0,10);}
  function timeRange(){
    if(state.range==='all')return {from:'',to:'',label:'全部时间'};
    if(state.range==='custom')return {from:state.start,to:state.end,label:state.start+' 至 '+state.end};
    var item=TIME_FILTERS.filter(function(x){return x.key===state.range;})[0]||TIME_FILTERS[1];
    return {from:isoDay(-(item.days-1)),to:isoDay(0),label:item.label};
  }
  function inTimeRange(order){var range=timeRange();if(!range.from||!range.to)return true;var date=(order.reportedAt||'').slice(0,10);return !!date&&date>=range.from&&date<=range.to;}
  function currentGroup(){return STATUS.filter(function(item){return item.key===state.status;})[0]||STATUS[0];}
  function filtered(){
    var group=currentGroup();
    return all().filter(function(order){
      if(group.statuses.indexOf(order.status)<0)return false;
      return inTimeRange(order);
    }).sort(function(a,b){
      var statusOrder={overdue:0,running:1,pending:2,completed:3,'late-completed':3};
      return (statusOrder[a.status]-statusOrder[b.status])||deadlineCompare(a.deadline,b.deadline);
    });
  }
  function renderFilters(source){
    document.getElementById('dynamicFilters').innerHTML=STATUS.map(function(item){var active=state.status===item.key,count=source.filter(function(x){return item.statuses.indexOf(x.status)>-1;}).length;return '<button type="button" class="state-tab'+(active?' active':'')+'" data-status="'+item.key+'" role="tab" aria-selected="'+active+'">'+item.label+'<small>'+count+'</small></button>';}).join('');
  }
  function card(order){
    var name=api.dynamicActionName(order);
    var desc=order.description||'未填写问题描述';
    var done=order.status==='completed'||order.status==='late-completed';
    var time=done?(order.completedAt?'完成 '+api.shortDeadline(order.completedAt):''):(order.deadline?'截止 '+api.shortDeadline(order.deadline):'');
    return '<a class="dynamic-order-card" href="maintenance-dynamic-order-detail.html?id='+encodeURIComponent(order.id)+'&role='+encodeURIComponent(role)+'&from=dynamic"><div class="dynamic-card-top"><span class="dynamic-card-title" title="'+esc(name)+'">'+esc(name)+'</span><span class="dynamic-card-tags"><span class="tag '+esc(order.status)+'">'+esc(label(order.status))+'</span></span></div><div class="dynamic-card-desc" title="'+esc(desc)+'">'+esc(desc)+'</div>'+(time?'<div class="dynamic-card-bottom"><span class="dynamic-card-due'+(order.status==='overdue'?' late':'')+'">'+esc(time)+'</span></div>':'')+'</a>';
  }
  function render(){try{var source=all(),items=filtered();renderFilters(source);var el=document.getElementById('dynamicOrdersList');el.innerHTML=items.length?items.map(card).join(''):'<div class="dynamic-empty"><strong>暂无符合条件的动态工单</strong><p>可切换状态或调整上报时间查看其他工单</p></div>';}catch(error){document.getElementById('dynamicOrdersList').innerHTML='<div class="dynamic-empty"><strong>动态工单加载失败</strong><p>请刷新后重试</p></div>';notify(error.message);}}
  function syncUrl(){var url=new URL(location.href);url.searchParams.set('status',state.status);if(state.range==='7'&&!state.start&&!state.end){url.searchParams.delete('range');url.searchParams.delete('start');url.searchParams.delete('end');}else{url.searchParams.set('range',state.range);if(state.range==='custom'){url.searchParams.set('start',state.start);url.searchParams.set('end',state.end);}else{url.searchParams.delete('start');url.searchParams.delete('end');}}['q','date','priority'].forEach(function(key){url.searchParams.delete(key);});history.replaceState(null,'',url.href);}
  function notify(message){var el=document.getElementById('toast');el.textContent=message;el.classList.add('show');setTimeout(function(){el.classList.remove('show');},2600);}
  function timeEls(){return {sheet:document.getElementById('dynamicTimeSheet'),panel:document.getElementById('dynamicCustomPanel'),start:document.getElementById('dynamicStart'),end:document.getElementById('dynamicEnd'),error:document.getElementById('dynamicTimeError')};}
  function renderTimeLabel(){document.getElementById('dynamicTimeLabel').textContent=timeRange().label;}
  function renderTimeOptions(){
    document.getElementById('dynamicTimeOptions').innerHTML=TIME_FILTERS.map(function(item){return '<button type="button" class="dynamic-time-option'+(state.range===item.key?' active':'')+'" data-range="'+item.key+'"><span>'+item.label+'</span><span class="dynamic-time-check">✓</span></button>';}).join('');
  }
  function openTimeSheet(){var els=timeEls();renderTimeOptions();els.error.textContent='';els.panel.classList.remove('show');els.sheet.classList.add('show');}
  function closeTimeSheet(){var els=timeEls();els.sheet.classList.remove('show');els.panel.classList.remove('show');els.error.textContent='';}
  function applyTime(range,start,end){state.range=range;state.start=start||'';state.end=end||'';renderTimeLabel();syncUrl();render();}
  function bindTimeFilter(){
    document.getElementById('dynamicTimeChip').addEventListener('click',openTimeSheet);
    document.getElementById('closeDynamicTime').addEventListener('click',closeTimeSheet);
    document.getElementById('cancelDynamicTime').addEventListener('click',closeTimeSheet);
    var sheet=timeEls().sheet;
    sheet.addEventListener('click',function(e){if(e.target===sheet)closeTimeSheet();});
    document.getElementById('dynamicTimeOptions').addEventListener('click',function(e){
      var item=e.target.closest('[data-range]');if(!item)return;
      var key=item.dataset.range,els=timeEls();
      if(key==='custom'){els.start.value=state.range==='custom'?state.start:'';els.end.value=state.range==='custom'?state.end:'';els.error.textContent='';els.panel.classList.add('show');return;}
      applyTime(key,'','');closeTimeSheet();
    });
    document.getElementById('confirmDynamicTime').addEventListener('click',function(){
      var els=timeEls(),start=els.start.value,end=els.end.value;
      if(!start||!end){els.error.textContent='请选择起止日期';return;}
      if(start>end){els.error.textContent='起始日期不能晚于结束日期';return;}
      els.error.textContent='';applyTime('custom',start,end);closeTimeSheet();
    });
  }
  function back(){var target=params.get('returnUrl');if(target){try{var url=new URL(target,location.href);if(url.origin===location.origin&&url.pathname.endsWith('/maintenance-today.html')){url.searchParams.set('restore','1');location.href=url.href;return;}}catch(e){}}location.href=params.get('from')==='today'?'maintenance-today.html?role='+encodeURIComponent(role):'maintenance-workspace.html?tab=service&role='+encodeURIComponent(role);}
  function bind(){
    renderTimeLabel();
    bindTimeFilter();
    document.getElementById('dynamicFilters').addEventListener('click',function(e){var button=e.target.closest('[data-status]');if(!button)return;state.status=button.dataset.status;syncUrl();render();});
    document.getElementById('dynamicOrdersList').addEventListener('click',function(e){var link=e.target.closest('a.dynamic-order-card');if(!link)return;var target=new URL(link.href);target.searchParams.set('returnUrl',location.href);link.href=target.href;});
    window.addEventListener('storage',function(e){if(e.key===api.key)render();});window.addEventListener('pageshow',render);setInterval(render,30000);
  }
  document.addEventListener('DOMContentLoaded',function(){
    TopCapsule.mount(document.getElementById('capsule'),{title:'动态运维工单',back:back,onExit:back});
    if(!api||!['project-manager','safety-officer'].includes(role)){document.getElementById('dynamicOrdersList').innerHTML='<div class="dynamic-empty"><strong>当前角色没有动态工单权限</strong><p>请选择项目经理或应急运维员后查看</p></div>';return;}
    bind();render();
  });
})();
