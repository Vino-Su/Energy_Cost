/* 车辆今日任务：扫码结果合并该车今日日常维护与项目全部未完成动态运维工单。 */
(function () {
  'use strict';
  var api = window.MaintenanceTasks;
  var loc = window.MAINTENANCE_LOCATION;
  var session = window.MaintenanceScanSession;
  var params = new URLSearchParams(location.search);
  var role = api ? api.role : (params.get('role') || 'project-manager');
  var project = window.CityStewardCommon ? CityStewardCommon.getCurrentProject() : null;
  var network = params.get('network') || '';
  var plateParam = params.get('plate') || '';
  var state = { tab: params.get('tab') === 'done' ? 'done' : 'todo', counts: { todo: 0, done: 0 } };
  var KIND_ORDER = { overdue: 0, running: 1, pending: 2, done: 3 };
  var ICON = {
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m5 12 4 4L19 6"/></svg>',
    empty: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M5 4h14v16H5z"/><path d="M8 9h8M8 13h8M8 17h5"/></svg>'
  };
  function esc(v) { return api ? api.esc(v) : String(v == null ? '' : v); }
  function toast(message) { var el = document.getElementById('toast'); if (!el) return; el.textContent = message; el.classList.add('show'); clearTimeout(toast.timer); toast.timer = setTimeout(function () { el.classList.remove('show'); }, 2600); }
  function todayUrl() { var value = params.get('loc'); return 'maintenance-today.html?role=' + encodeURIComponent(role) + (value ? '&loc=' + encodeURIComponent(value) : ''); }
  function tasksUrl() { var value = params.get('loc'); return 'maintenance-tasks.html?role=' + encodeURIComponent(role) + (value ? '&loc=' + encodeURIComponent(value) : ''); }
  function returnTarget() {
    var scan = state.scan || (session && session.readVehicleScan());
    if (scan && scan.returnUrl) {
      try {
        var target = new URL(scan.returnUrl, location.href);
        if (target.origin === location.origin) {
          if (target.pathname.endsWith('/maintenance-today.html')) target.searchParams.set('restore', '1');
          return target.href;
        }
      } catch (error) { /* 返回地址不可用时回到今日维护。 */ }
    }
    return todayUrl();
  }
  function scanUrl() { var value = params.get('loc'); return 'maintenance-scan.html?mode=vehicle&role=' + encodeURIComponent(role) + (value ? '&loc=' + encodeURIComponent(value) : '') + '&returnUrl=' + encodeURIComponent(returnTarget()); }
  function detailUrl(id) {
    var task = api.get(id);
    if (task && task.workOrderType === 'dynamic') return 'maintenance-dynamic-order-detail.html?id=' + encodeURIComponent(id) + '&role=' + encodeURIComponent(role) + '&from=scan&returnUrl=' + encodeURIComponent(location.href);
    return api.detailUrl(id) + '&from=scan&network=' + encodeURIComponent(network) + '&returnUrl=' + encodeURIComponent(location.href);
  }
  function goBack() { location.href = returnTarget(); }
  function isFinished(t) { return ['completed', 'late-completed', 'invalid'].indexOf(t.status) > -1; }
  function operationLabel(value) { return value === 'working' ? '作业中' : value === 'idle' ? '空闲' : '未知'; }
  function stationLabel(status) {
    if (!status) return '定位未知';
    if (status.onlineStatus === 'offline') return '离线';
    if (status.onlineStatus === 'location-error' || !status.displayLocated) return '定位异常';
    if (status.stationState === 'in') return status.stationName || '在站';
    if (status.stationState === 'out') return '站外';
    return '站点未知';
  }
  function stationClass(status) {
    if (!status) return 'muted';
    if (status.onlineStatus === 'offline' || status.onlineStatus === 'location-error' || !status.displayLocated) return 'muted';
    if (status.stationState === 'in') return 'ok';
    if (status.stationState === 'out') return 'warn';
    return 'muted';
  }
  function formatDistance(m) {
    if (m == null) return '—';
    return m < 1000 ? Math.round(m) + ' 米' : (m / 1000).toFixed(1) + ' 公里';
  }
  function distanceLabel(status) {
    if (!status || status.distance == null) return '距离未知';
    return '距您 ' + formatDistance(status.distance) + (status.distanceSource === 'last' ? ' · 末次位置' : '');
  }
  function sortTasks(a, b) {
    var diff = KIND_ORDER[api.taskKind(a)] - KIND_ORDER[api.taskKind(b)];
    if (diff) return diff;
    return String(a.deadline || '9999').localeCompare(String(b.deadline || '9999'));
  }
  function actionFor(task) {
    if (isFinished(task)) return { label: '查看', cls: 'view', mode: 'view' };
    if (task.ownerId && task.ownerId !== api.actor.id) return { label: '查看', cls: 'view', mode: 'view' };
    if (task.ownerId === api.actor.id) return { label: '继续', cls: 'continue', mode: 'continue' };
    return { label: '开始', cls: '', mode: 'start' };
  }
  function renderHero(vehicle, status) {
    var hero = document.getElementById('vehicleHero');
    var stationName = status && status.stationState === 'in' ? (status.stationName || '项目站点') : '';
    var lastLocated = status && status.lastLocatedAt ? '最后定位 ' + status.lastLocatedAt : '暂无有效定位';
    hero.innerHTML = '<section class="vehicle-hero"><div class="vehicle-hero-top"><div><div class="vehicle-hero-plate">' + esc(vehicle.plate || plateParam || '未登记车牌') + '</div><div class="vehicle-hero-sub">' + esc(network || '网联编号未记录') + ' · ' + esc(vehicle.vehicle || vehicle.model || '车型未记录') + ' · ' + esc(operationLabel(status && status.operationStatus)) + '</div></div><span class="vehicle-hero-badge ' + stationClass(status) + '">' + esc(stationLabel(status)) + '</span></div><div class="vehicle-hero-distance">' + esc(distanceLabel(status)) + '</div><div class="vehicle-hero-location">' + esc(stationName ? stationName + ' · ' + lastLocated : lastLocated) + '</div></section>';
  }
  function renderVerified(scan) {
    var node = document.getElementById('vehicleVerified');
    if (!scan) { node.hidden = true; return; }
    node.hidden = false;
    node.innerHTML = ICON.check + '<span>车辆核验通过 · 扫码时间 ' + esc(scan.atText || '') + ' · 核验结果 5 分钟内有效</span>';
  }
  function taskCard(task) {
    var dynamic = task.workOrderType === 'dynamic';
    var action = actionFor(task);
    var kind = api.taskKind(task);
    var statusText = dynamic && task.status === 'pending' ? '待处理' : task.statusText;
    var actionHtml = '<button type="button" class="vehicle-task-action ' + action.cls + '" data-action="' + action.mode + '" data-task-id="' + esc(task.id) + '">' + action.label + '</button>';
    if (dynamic) {
      var name = api.dynamicActionName(task);
      var desc = task.description || '未填写问题描述';
      var due = task.deadline ? '截止 ' + api.shortDeadline(task.deadline) : '';
      return '<article class="vehicle-task" data-task="' + esc(task.id) + '"><div class="vehicle-task-top"><span class="vehicle-work-type dynamic">动态运维</span><span class="vehicle-task-title" title="' + esc(name) + '">' + esc(name) + '</span><span class="tag ' + esc(task.status) + '">' + esc(statusText) + '</span></div><div class="vehicle-task-bottom"><span class="vehicle-task-desc" title="' + esc(desc) + '">' + esc(desc) + '</span>' + (due ? '<span class="vehicle-task-due' + (kind === 'overdue' ? ' late' : '') + '">' + esc(due) + '</span>' : '') + '<span class="vehicle-task-actions">' + actionHtml + '</span></div></article>';
    }
    var issues = api.issueCounts(task);
    var deadline = task.deadline ? '截止 ' + task.deadline : '未设置截止时间';
    var meta = [task.type, deadline].filter(Boolean).join(' · ');
    var issueHtml = issues.total ? '<span class="vehicle-task-issue">异常 ' + issues.done + '/' + issues.total + '</span>' : '';
    return '<article class="vehicle-task" data-task="' + esc(task.id) + '"><div class="vehicle-task-top"><span class="vehicle-work-type">日常维护</span><span class="vehicle-task-title" title="' + esc(task.plan) + '">' + esc(task.plan) + '</span><span class="tag ' + esc(task.status) + '">' + esc(statusText) + '</span></div><div class="vehicle-task-bottom"><span class="vehicle-task-meta' + (kind === 'overdue' ? ' late' : '') + '">' + esc(meta) + '</span><span class="vehicle-task-actions">' + issueHtml + actionHtml + '</span></div></article>';
  }
  function setUrlTab(tab) {
    try {
      var url = new URL(location.href);
      if (tab === 'done') url.searchParams.set('tab', 'done'); else url.searchParams.delete('tab');
      history.replaceState(null, '', url.href);
    } catch (error) { /* 地址不可写时仅保留页面内状态。 */ }
  }
  function tabHtml(key, label) {
    var active = state.tab === key;
    return '<button type="button" class="vehicle-tab" role="tab" data-tab="' + key + '" aria-selected="' + active + '" aria-controls="' + (key === 'todo' ? 'vehicleTodo' : 'vehicleDone') + '" tabindex="' + (active ? '0' : '-1') + '"><span>' + label + '</span><small>' + (state.counts[key] || 0) + '</small></button>';
  }
  function renderTabs() {
    var node = document.getElementById('vehicleTabs');
    node.hidden = false;
    node.innerHTML = tabHtml('todo', '待办') + tabHtml('done', '已完成');
  }
  function doneRow(task) {
    var dynamic = task.workOrderType === 'dynamic';
    var meta = dynamic ? [task.orderNo || task.id, task.partName].filter(Boolean).join(' · ') : [task.type, task.cycle].filter(Boolean).join(' · ');
    var completed = (task.completedAt ? '完成时间 ' + task.completedAt : '完成时间 —') + (task.executor && task.executor !== '—' ? ' · ' + task.executor : '');
    return '<a class="vehicle-done-task" href="' + esc(detailUrl(task.id)) + '"><div class="vehicle-done-main"><div class="vehicle-done-heading"><span class="vehicle-work-type' + (dynamic ? ' dynamic' : '') + '">' + (dynamic ? '动态运维' : '日常维护') + '</span><strong>' + esc(task.title || task.plan) + '</strong></div><span>' + esc(meta) + '</span><span>' + esc(completed) + '</span></div><span class="tag ' + esc(task.status) + '">' + esc(task.statusText) + '</span></a>';
  }
  function renderWorks(tasks) {
    var todo = tasks.filter(function (t) { return api.taskKind(t) !== 'done'; }).sort(sortTasks);
    var done = tasks.filter(function (t) { return api.taskKind(t) === 'done'; }).sort(function (a, b) { return String(b.completedAt || '').localeCompare(String(a.completedAt || '')); });
    state.counts.todo = todo.length;
    state.counts.done = done.length;
    renderTabs();
    var todoNode = document.getElementById('vehicleTodo');
    var doneNode = document.getElementById('vehicleDone');
    todoNode.hidden = state.tab !== 'todo';
    doneNode.hidden = state.tab !== 'done';
    if (!todo.length) {
      todoNode.innerHTML = '<section class="vehicle-empty">' + ICON.empty + '<strong>该车辆暂无待办工作</strong><p>今日无待办日常维护，且无未完成动态运维工单。' + (done.length ? '可在「已完成」查看今日完成记录。' : '') + '</p><div class="vehicle-empty-actions">' + (done.length ? '<button type="button" data-go-done>查看今日已完成</button>' : '') + '<button type="button" data-scan-other>扫描其他车辆</button><a href="' + esc(tasksUrl()) + '">查看全部维护任务</a></div></section>';
    } else {
      var actionable = todo.filter(function (task) { return !task.ownerId || task.ownerId === api.actor.id; }).length;
      todoNode.innerHTML = '<section class="vehicle-section"><div class="vehicle-section-head"><h2>待办工作</h2><span>可处理 ' + actionable + ' 项 · 只读 ' + (todo.length - actionable) + ' 项</span></div>' + (!actionable ? '<p class="vehicle-work-scope">当前工作均由他人执行，仅支持查看。</p>' : '') + todo.map(function (task) { return taskCard(task); }).join('') + '</section>';
    }
    if (!done.length) {
      doneNode.innerHTML = '<section class="vehicle-empty">' + ICON.empty + '<strong>今日暂无已完成任务</strong><p>完成日常维护任务或动态运维工单后，记录会显示在这里。</p></section>';
    } else {
      doneNode.innerHTML = '<div class="vehicle-done-list">' + done.map(doneRow).join('') + '</div>';
    }
  }
  function renderError(title, message) {
    document.getElementById('vehicleHero').innerHTML = '<section class="vehicle-error"><strong>' + esc(title) + '</strong><p>' + esc(message) + '</p><div class="vehicle-error-actions"><button type="button" data-rescan>重新扫码</button><a href="' + esc(todayUrl()) + '">返回今日维护</a></div></section>';
    document.getElementById('vehicleVerified').hidden = true;
    document.getElementById('vehicleTabs').hidden = true;
    document.getElementById('vehicleTodo').innerHTML = '';
    document.getElementById('vehicleDone').hidden = true;
  }
  function render() {
    if (!api || !loc || !session || !project) { renderError('数据不可用', '定位或任务数据不可用，请刷新后重试。'); return; }
    var scan = session.readVehicleScan();
    if (!scan || scan.network !== network || scan.actorId !== api.actor.id) { renderError('扫码核验已过期', '车辆核验结果已失效，请重新扫描车辆二维码。'); return; }
    var vehicle = loc.vehicles && loc.vehicles[network] ? loc.vehicles[network] : { plate: plateParam || '未登记车牌', vehicle: '车型未记录' };
    if (vehicle.projectId && vehicle.projectId !== project.id) { renderError('车辆不属于当前项目', '请切换项目或扫描当前项目车辆。'); return; }
    var status = loc.getVehicleStatus(network, project.id);
    var tasks = api.all().filter(function (t) { return t.network === network || (!t.network && plateParam && t.plate === plateParam); }).filter(api.inToday);
    var orders = api.dynamicAll().filter(function (t) {
      var matched = t.network === network || (!t.network && t.plate === (vehicle.plate || plateParam));
      return matched && (['pending', 'running', 'overdue'].includes(t.status) || api.taskKind(t) === 'done');
    });
    tasks = tasks.concat(orders);
    if (!vehicle.vehicle && tasks.length && tasks[0].vehicle) vehicle = Object.assign({}, vehicle, { vehicle: tasks[0].vehicle });
    state.scan = scan; state.status = status; state.vehicle = vehicle;
    renderHero(vehicle, status);
    renderVerified(scan);
    renderWorks(tasks);
  }
  async function startTask(id, button) {
    if (button) { button.disabled = true; button.textContent = '开始中…'; }
    try {
      var scan = session.readVehicleScan();
      if (!scan || scan.network !== network || scan.actorId !== api.actor.id) throw new Error('车辆核验已过期，请重新扫码');
      var status = loc.getVehicleStatus(network, project.id);
      state.scan = scan;
      await api.startTask(id, { source: 'vehicle', network: network, distance: status && status.distance != null ? status.distance : null, atText: scan.atText });
      toast('任务已开始，车辆核验通过');
      location.href = detailUrl(id);
    } catch (error) {
      toast(error.message);
      if (button) { button.disabled = false; button.textContent = '开始'; }
      render();
    }
  }
  document.addEventListener('DOMContentLoaded', function () {
    if (window.TopCapsule && document.getElementById('capsule')) TopCapsule.mount(document.getElementById('capsule'), { title: '车辆今日任务', back: goBack, onExit: goBack });
    if (!api || !loc || !session) { renderError('数据不可用', '定位或任务数据不可用，请刷新后重试。'); return; }
    if (!['project-manager', 'safety-officer'].includes(api.role)) { renderError('无访问权限', '当前角色没有维护任务权限，请切换项目经理或应急运维员。'); return; }
    document.getElementById('vehicleTabs').addEventListener('click', function (event) {
      var button = event.target.closest('[data-tab]');
      if (!button) return;
      var tab = button.dataset.tab === 'done' ? 'done' : 'todo';
      if (tab === state.tab) return;
      state.tab = tab;
      setUrlTab(tab);
      render();
    });
    document.getElementById('vehicleTodo').addEventListener('click', function (event) {
      var action = event.target.closest('[data-action]');
      if (action) {
        var id = action.dataset.taskId;
        if (action.dataset.action === 'start') { startTask(id, action); return; }
        location.href = detailUrl(id);
        return;
      }
      if (event.target.closest('[data-go-done]')) {
        state.tab = 'done';
        setUrlTab('done');
        render();
        return;
      }
      if (event.target.closest('[data-scan-other]')) { location.href = scanUrl(); return; }
    });
    document.getElementById('vehicleHero').addEventListener('click', function (event) {
      if (event.target.closest('[data-rescan]')) location.href = scanUrl();
    });
    window.addEventListener('storage', function (event) { if (event.key === api.key) render(); });
    window.addEventListener('pageshow', render);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) render(); });
    render();
  });
})();
