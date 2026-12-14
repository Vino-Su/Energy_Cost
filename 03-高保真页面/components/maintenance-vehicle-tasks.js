/* 车辆今日任务：扫码结果合并该车今日周期运维与项目全部未完成即时运维任务。 */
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
  // 今日运维来源：未扫码也可进入车辆今日任务页，仅查看任务，开始任务仍走详情页扫码核验。
  var fromToday = params.get('from') === 'today';
  // 顶部按工作类型分组查看，待办/已完成作为状态筛选；type 为空时按进入来源决定默认类型。
  var TYPES = [
    { key: 'all', label: '全部' },
    { key: 'plan', label: '周期运维' },
    { key: 'dynamic', label: '即时运维' }
  ];
  var TYPE_LABELS = { plan: '周期运维', dynamic: '即时运维' };
  var typeParam = params.get('type');
  var state = {
    tab: params.get('tab') === 'done' ? 'done' : 'todo',
    type: ['all', 'plan', 'dynamic'].indexOf(typeParam) > -1 ? typeParam : '',
    groups: { todo: { plan: [], dynamic: [] }, done: { plan: [], dynamic: [] } }
  };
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
    // 今日运维来源优先使用入口携带的返回地址，保留工作类型、筛选与滚动位置。
    var explicit = params.get('returnUrl');
    if (explicit) {
      try {
        var explicitTarget = new URL(explicit, location.href);
        if (explicitTarget.origin === location.origin && /\/maintenance-(today|vehicle-tasks|dynamic-orders|task-detail|dynamic-order-detail)\.html$/.test(explicitTarget.pathname)) {
          if (explicitTarget.pathname.endsWith('/maintenance-today.html')) explicitTarget.searchParams.set('restore', '1');
          return explicitTarget.href;
        }
      } catch (error) { /* 返回地址不可用时按来源兜底。 */ }
    }
    var scan = state.scan || (session && session.readVehicleScan());
    if (scan && scan.returnUrl) {
      try {
        var target = new URL(scan.returnUrl, location.href);
        if (target.origin === location.origin) {
          if (target.pathname.endsWith('/maintenance-today.html')) target.searchParams.set('restore', '1');
          return target.href;
        }
      } catch (error) { /* 返回地址不可用时回到今日运维。 */ }
    }
    return todayUrl();
  }
  function scanUrl() { var value = params.get('loc'); return 'maintenance-scan.html?mode=vehicle&role=' + encodeURIComponent(role) + (value ? '&loc=' + encodeURIComponent(value) : '') + '&returnUrl=' + encodeURIComponent(returnTarget()); }
  function detailUrl(id) {
    var task = api.get(id);
    var from = fromToday ? 'today' : 'scan';
    if (task && task.workOrderType === 'dynamic') return 'maintenance-dynamic-order-detail.html?id=' + encodeURIComponent(id) + '&role=' + encodeURIComponent(role) + '&from=' + from + '&returnUrl=' + encodeURIComponent(location.href);
    return api.detailUrl(id) + '&from=' + from + '&network=' + encodeURIComponent(network) + '&returnUrl=' + encodeURIComponent(location.href);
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
  function telemetryLabel(value, suffix) {
    return value != null && isFinite(value) ? Math.round(value) + suffix : '—';
  }
  function renderHero(vehicle, status) {
    var hero = document.getElementById('vehicleHero');
    var telemetry = loc && typeof loc.getTelemetry === 'function' ? loc.getTelemetry(network) : null;
    var battery = telemetryLabel(telemetry && telemetry.battery, '%');
    var water = telemetryLabel(telemetry && telemetry.water, '%');
    var speed = telemetry && telemetry.speed != null && isFinite(telemetry.speed) ? Math.round(telemetry.speed) + ' km/h' : '—';
    var at = telemetry && telemetry.at ? String(telemetry.at).slice(11, 19) : '—';
    hero.innerHTML = '<section class="vehicle-hero"><div class="vehicle-hero-top"><div><div class="vehicle-hero-plate">' + esc(vehicle.plate || plateParam || '未登记车牌') + '</div><div class="vehicle-hero-sub">' + esc(network || '网联编号未记录') + ' · ' + esc(vehicle.vehicle || vehicle.model || '车型未记录') + ' · ' + esc(operationLabel(status && status.operationStatus)) + '</div></div><span class="vehicle-hero-badge ' + stationClass(status) + '">' + esc(stationLabel(status)) + '</span></div><div class="vehicle-hero-distance">' + esc(distanceLabel(status)) + '</div><div class="vehicle-hero-telemetry" aria-label="车辆实时状态"><span><i>电量</i><b>' + esc(battery) + '</b></span><span><i>水量</i><b>' + esc(water) + '</b></span><span><i>速度</i><b>' + esc(speed) + '</b></span><span><i>上报时间</i><b>' + esc(at) + '</b></span></div></section>';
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
      return '<article class="vehicle-task" data-task="' + esc(task.id) + '"><div class="vehicle-task-top"><span class="vehicle-work-type dynamic">即时运维</span><span class="vehicle-task-title" title="' + esc(name) + '">' + esc(name) + '</span><span class="tag ' + esc(task.status) + '">' + esc(statusText) + '</span></div><div class="vehicle-task-bottom">' + (api.dynamicTypeTag ? api.dynamicTypeTag(task) : '') + '<span class="vehicle-task-desc" title="' + esc(desc) + '">' + esc(desc) + '</span>' + (due ? '<span class="vehicle-task-due' + (kind === 'overdue' ? ' late' : '') + '">' + esc(due) + '</span>' : '') + '<span class="vehicle-task-actions">' + actionHtml + '</span></div></article>';
    }
    var issues = api.issueCounts(task);
    var deadline = task.deadline ? '截止 ' + task.deadline : '未设置截止时间';
    var meta = [task.type, deadline].filter(Boolean).join(' · ');
    var issueHtml = issues.total ? '<span class="vehicle-task-issue">异常 ' + issues.done + '/' + issues.total + '</span>' : '';
    return '<article class="vehicle-task" data-task="' + esc(task.id) + '"><div class="vehicle-task-top"><span class="vehicle-work-type">周期运维</span><span class="vehicle-task-title" title="' + esc(task.plan) + '">' + esc(task.plan) + '</span><span class="tag ' + esc(task.status) + '">' + esc(statusText) + '</span></div><div class="vehicle-task-bottom"><span class="vehicle-task-meta' + (kind === 'overdue' ? ' late' : '') + '">' + esc(meta) + '</span><span class="vehicle-task-actions">' + issueHtml + actionHtml + '</span></div></article>';
  }
  function applyUrl() {
    try {
      var url = new URL(location.href);
      if (state.tab === 'done') url.searchParams.set('tab', 'done'); else url.searchParams.delete('tab');
      // 显式选择“全部”也写入地址，刷新后不再按来源回退到即时运维。
      if (state.type) url.searchParams.set('type', state.type); else url.searchParams.delete('type');
      history.replaceState(null, '', url.href);
    } catch (error) { /* 地址不可写时仅保留页面内状态。 */ }
  }
  function countOf(tab, type) {
    var group = state.groups[tab];
    return type === 'all' ? group.plan.length + group.dynamic.length : group[type].length;
  }
  function typeTabHtml(item) {
    var active = state.type === item.key;
    return '<button type="button" class="vehicle-tab" id="vehicleTab-' + item.key + '" role="tab" data-type="' + item.key + '" aria-selected="' + active + '" aria-controls="vehicleList" tabindex="' + (active ? '0' : '-1') + '"><span>' + item.label + '</span><small>' + countOf(state.tab, item.key) + '</small></button>';
  }
  function renderTypeTabs() {
    var node = document.getElementById('vehicleTabs');
    node.hidden = false;
    node.innerHTML = TYPES.map(typeTabHtml).join('');
    var list = document.getElementById('vehicleList');
    if (list) list.setAttribute('aria-labelledby', 'vehicleTab-' + state.type);
  }
  function renderScopeBar() {
    var node = document.getElementById('vehicleScopeBar');
    if (!node) return;
    var total = countOf(state.tab, state.type);
    var todoCount = countOf('todo', state.type);
    var doneCount = countOf('done', state.type);
    var summary;
    if (state.tab === 'todo') {
      var items = state.type === 'all'
        ? state.groups.todo.plan.concat(state.groups.todo.dynamic)
        : state.groups.todo[state.type];
      var actionable = items.filter(function (task) { return !task.ownerId || task.ownerId === api.actor.id; }).length;
      summary = '共 ' + total + ' 项 · 可处理 ' + actionable + ' 项 · 只读 ' + (total - actionable) + ' 项';
    } else {
      summary = '今日完成 ' + total + ' 项';
    }
    var statusButton = function (key, label, count) {
      return '<button type="button" class="vehicle-status-btn" data-status="' + key + '" aria-pressed="' + (state.tab === key) + '">' + label + '<b>' + count + '</b></button>';
    };
    node.innerHTML = '<span class="vehicle-scope-summary">' + esc(summary) + '</span><div class="vehicle-status-filter" role="group" aria-label="任务状态筛选">' +
      statusButton('todo', '待办', todoCount) + statusButton('done', '已完成', doneCount) + '</div>';
  }
  function doneRow(task) {
    var dynamic = task.workOrderType === 'dynamic';
    var meta = dynamic ? [task.orderNo || task.id, task.partName].filter(Boolean).join(' · ') : [task.type, task.cycle].filter(Boolean).join(' · ');
    var completed = (task.completedAt ? '完成时间 ' + task.completedAt : '完成时间 —') + (task.executor && task.executor !== '—' ? ' · ' + task.executor : '');
    return '<a class="vehicle-done-task" href="' + esc(detailUrl(task.id)) + '"><div class="vehicle-done-main"><div class="vehicle-done-heading"><span class="vehicle-work-type' + (dynamic ? ' dynamic' : '') + '">' + (dynamic ? '即时运维' : '周期运维') + '</span>' + (dynamic && api.dynamicTypeTag ? api.dynamicTypeTag(task) : '') + '<strong>' + esc(task.title || task.plan) + '</strong></div><span>' + esc(meta) + '</span><span>' + esc(completed) + '</span></div><span class="tag ' + esc(task.status) + '">' + esc(task.statusText) + '</span></a>';
  }
  function ensureType() {
    if (state.type) return;
    // 从实时位置即时运维入口进入时优先展示即时运维；该车无即时运维待办时回退全部，避免空首屏。
    var dynamicTodo = state.groups.todo.dynamic.length;
    state.type = fromToday && params.get('workType') === 'dynamic' && dynamicTodo > 0 ? 'dynamic' : 'all';
  }
  function groupHead(type, count) {
    return '<div class="vehicle-group-head"><span>' + (type === 'dynamic' ? '即时运维任务' : '周期运维') + '</span><small>' + count + ' 项' + '</small></div>';
  }
  function emptyHtml(tab, type) {
    var todoScope = countOf('todo', type);
    var doneScope = countOf('done', type);
    if (tab === 'todo') {
      var title = type === 'all' ? '该车辆今日暂无待办工作' : '该车辆今日暂无' + TYPE_LABELS[type] + '待办';
      var desc = type === 'all'
        ? '今日无待办周期运维，且无未完成即时运维任务。' + (doneScope ? '可在「已完成」查看今日完成记录。' : '')
        : '可切换到「全部」查看其他待办工作。';
      var actions = [];
      if (type !== 'all') actions.push('<button type="button" data-type-all>查看全部待办</button>');
      if (doneScope) actions.push('<button type="button" data-go-done>查看今日已完成</button>');
      actions.push('<button type="button" data-scan-other>扫描其他车辆</button>');
      if (type === 'all') actions.push('<a href="' + esc(tasksUrl()) + '">查看全部维护任务</a>');
      return '<section class="vehicle-empty">' + ICON.empty + '<strong>' + title + '</strong><p>' + desc + '</p><div class="vehicle-empty-actions">' + actions.join('') + '</div></section>';
    }
    var doneTitle = type === 'all' ? '今日暂无已完成任务' : '今日暂无' + TYPE_LABELS[type] + '完成记录';
    var doneDesc = type === 'all' ? '完成周期运维任务或即时运维任务后，记录会显示在这里。' : '可切换到「全部」查看其他完成记录。';
    var doneActions = [];
    if (type !== 'all') doneActions.push('<button type="button" data-type-all>查看全部已完成</button>');
    if (todoScope) doneActions.push('<button type="button" data-go-todo>返回待办</button>');
    return '<section class="vehicle-empty">' + ICON.empty + '<strong>' + doneTitle + '</strong><p>' + doneDesc + '</p>' + (doneActions.length ? '<div class="vehicle-empty-actions">' + doneActions.join('') + '</div>' : '') + '</section>';
  }
  function renderList() {
    var node = document.getElementById('vehicleList');
    var tab = state.tab;
    var type = state.type;
    var total = countOf(tab, type);
    if (!total) { node.innerHTML = emptyHtml(tab, type); return; }
    var note = '';
    if (tab === 'todo') {
      var scopeItems = type === 'all' ? state.groups.todo.plan.concat(state.groups.todo.dynamic) : state.groups.todo[type];
      var actionable = scopeItems.filter(function (task) { return !task.ownerId || task.ownerId === api.actor.id; }).length;
      if (!actionable) note = '<p class="vehicle-work-scope">当前工作均由他人执行，仅支持查看。</p>';
    }
    if (type === 'all') {
      var sections = [];
      ['dynamic', 'plan'].forEach(function (key) {
        var items = state.groups[tab][key];
        if (!items.length) return;
        sections.push('<section class="vehicle-group">' + groupHead(key, items.length) +
          (tab === 'todo'
            ? '<div class="vehicle-group-body">' + items.map(taskCard).join('') + '</div>'
            : '<div class="vehicle-done-list">' + items.map(doneRow).join('') + '</div>') +
          '</section>');
      });
      node.innerHTML = note + sections.join('');
      return;
    }
    node.innerHTML = note + (tab === 'todo'
      ? '<section class="vehicle-section">' + state.groups.todo[type].map(taskCard).join('') + '</section>'
      : '<div class="vehicle-done-group"><div class="vehicle-done-list">' + state.groups.done[type].map(doneRow).join('') + '</div></div>');
  }
  function renderWorks(tasks) {
    state.groups = { todo: { plan: [], dynamic: [] }, done: { plan: [], dynamic: [] } };
    tasks.forEach(function (task) {
      var tab = api.taskKind(task) === 'done' ? 'done' : 'todo';
      var type = task.workOrderType === 'dynamic' ? 'dynamic' : 'plan';
      state.groups[tab][type].push(task);
    });
    var byCompletedAt = function (a, b) { return String(b.completedAt || '').localeCompare(String(a.completedAt || '')); };
    state.groups.todo.plan.sort(sortTasks);
    state.groups.todo.dynamic.sort(sortTasks);
    state.groups.done.plan.sort(byCompletedAt);
    state.groups.done.dynamic.sort(byCompletedAt);
    ensureType();
    renderTypeTabs();
    renderScopeBar();
    renderList();
    applyUrl();
  }
  function renderError(title, message) {
    document.getElementById('vehicleHero').innerHTML = '<section class="vehicle-error"><strong>' + esc(title) + '</strong><p>' + esc(message) + '</p><div class="vehicle-error-actions"><button type="button" data-rescan>重新扫码</button><a href="' + esc(returnTarget()) + '">返回今日运维</a></div></section>';
    document.getElementById('vehicleVerified').hidden = true;
    document.getElementById('vehicleTabs').hidden = true;
    document.getElementById('vehicleScopeBar').hidden = true;
    document.getElementById('vehicleList').innerHTML = '';
  }
  function render() {
    if (!api || !loc || !session || !project) { renderError('数据不可用', '定位或任务数据不可用，请刷新后重试。'); return; }
    var scan = session.readVehicleScan();
    var verified = !!(scan && scan.network === network && scan.actorId === api.actor.id);
    if (!verified && !fromToday) { renderError('扫码核验已过期', '车辆核验结果已失效，请重新扫描车辆二维码。'); return; }
    if (fromToday && !network) { renderError('车辆信息缺失', '无法获取车辆信息，请返回今日运维后重试。'); return; }
    var vehicle = loc.vehicles && loc.vehicles[network] ? loc.vehicles[network] : { plate: plateParam || '未登记车牌', vehicle: '车型未记录' };
    if (vehicle.projectId && vehicle.projectId !== project.id) { renderError('车辆不属于当前项目', '请切换项目或扫描当前项目车辆。'); return; }
    var status = loc.getVehicleStatus(network, project.id);
    var tasks = api.all().filter(function (t) { return t.network === network || (!t.network && plateParam && t.plate === plateParam); }).filter(api.inToday);
    var today = api.todayKey();
    var orders = api.dynamicAll().filter(function (t) {
      var matched = t.network === network || (!t.network && t.plate === (vehicle.plate || plateParam));
      // 已完成任务仅保留完成日期为今日的记录，历史已完成不进入车辆今日任务。
      var doneToday = api.taskKind(t) === 'done' && String(t.completedAt || '').slice(0, 10) === today;
      return matched && (['pending', 'running', 'overdue'].includes(t.status) || doneToday);
    });
    tasks = tasks.concat(orders);
    if (!vehicle.vehicle && tasks.length && tasks[0].vehicle) vehicle = Object.assign({}, vehicle, { vehicle: tasks[0].vehicle });
    state.scan = verified ? scan : null; state.status = status; state.vehicle = vehicle;
    renderHero(vehicle, status);
    renderVerified(verified ? scan : null);
    renderWorks(tasks);
  }
  async function startTask(id, button) {
    var scan = session.readVehicleScan();
    if (!scan || scan.network !== network || scan.actorId !== api.actor.id) {
      // 今日运维来源未扫码：进入任务详情，按“先开始、后扫描核验”的现行流程启动任务。
      location.href = detailUrl(id);
      return;
    }
    if (button) { button.disabled = true; button.textContent = '开始中…'; }
    try {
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
      var button = event.target.closest('[data-type]');
      if (!button) return;
      var type = button.dataset.type;
      if (['all', 'plan', 'dynamic'].indexOf(type) < 0 || type === state.type) return;
      state.type = type;
      applyUrl();
      render();
      var active = document.querySelector('.vehicle-tab[aria-selected="true"]');
      if (active) active.focus({ preventScroll: true });
    });
    document.getElementById('vehicleScopeBar').addEventListener('click', function (event) {
      var button = event.target.closest('[data-status]');
      if (!button) return;
      var tab = button.dataset.status === 'done' ? 'done' : 'todo';
      if (tab === state.tab) return;
      state.tab = tab;
      applyUrl();
      render();
      var active = document.querySelector('.vehicle-status-btn[aria-pressed="true"]');
      if (active) active.focus({ preventScroll: true });
    });
    document.getElementById('vehicleList').addEventListener('click', function (event) {
      var action = event.target.closest('[data-action]');
      if (action) {
        var id = action.dataset.taskId;
        if (action.dataset.action === 'start') { startTask(id, action); return; }
        location.href = detailUrl(id);
        return;
      }
      if (event.target.closest('[data-type-all]')) {
        state.type = 'all';
        applyUrl();
        render();
        return;
      }
      if (event.target.closest('[data-go-done]')) {
        state.tab = 'done';
        applyUrl();
        render();
        return;
      }
      if (event.target.closest('[data-go-todo]')) {
        state.tab = 'todo';
        applyUrl();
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
