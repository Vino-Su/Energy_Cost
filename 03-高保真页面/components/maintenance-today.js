/* 今日维护：聚合当前用户今日任务，按车辆展示标识、距离、车辆状态与最后定位时间。 */
(function () {
  'use strict';
  var api = window.MaintenanceTasks;
  var loc = window.MAINTENANCE_LOCATION;
  var project = CityStewardCommon.getCurrentProject();
  var ALLOWED = ['project-manager', 'safety-officer'];
  var FILTERS = [
    { key: 'all', label: '全部' },
    { key: 'near', label: '300米内' },
    { key: 'mid', label: '300米–1公里' },
    { key: 'far', label: '1–3公里' },
    { key: 'remote', label: '3公里以上' },
    { key: 'unknown', label: '距离未知' }
  ];
  var FILTER_LABELS = { all: '全部', near: '300米内', mid: '300米–1公里', far: '1–3公里', remote: '3公里以上', unknown: '距离未知', running: '进行中', overdue: '已逾期', done: '已完成' };
  var BAND_ORDER = { near: 0, mid: 1, far: 2, remote: 3, unknown: 4 };
  var KIND_ORDER = { overdue: 0, running: 1, pending: 2, done: 3 };
  var ICON = {
    pin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M12 21s7-5.4 7-11a7 7 0 1 0-14 0c0 5.6 7 11 7 11Z"/><circle cx="12" cy="10" r="2.6"/></svg>',
        chevron: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>',
    empty: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M5 4h14v16H5z"/><path d="M8 9h8M8 13h8M8 17h5"/></svg>',
    wrench: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M14.7 6.3a4 4 0 0 0-5.2 5.2L3 18l3 3 6.5-6.5a4 4 0 0 0 5.2-5.2l-2.6 2.6-2.4-2.4z"/></svg>',
    box: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M3 7l9-4 9 4v10l-9 4-9-4z"/><path d="M3 7l9 4 9-4M12 11v10"/></svg>'
  };
  var state = { filter: 'all', doneOpen: false, lastUpdate: '', expanded: {}, toolLists: {}, toolLabels: {}, materialKeys: [] };
  var role = api ? api.role : CityStewardRole.getCurrentRole().id;

  function esc(v) { return api ? api.esc(v) : String(v == null ? '' : v); }
  function todayKey() { return new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Shanghai' }); }
  function timeLabel() { return new Date().toLocaleTimeString('zh-CN', { timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', hour12: false }); }
  function dateLabel() {
    var ymd = todayKey(), date = new Date(ymd + 'T12:00:00+08:00'), week = '日一二三四五六'[date.getUTCDay()];
    return (+ymd.slice(5, 7)) + '月' + (+ymd.slice(8, 10)) + '日 · 周' + week;
  }
  function isFinished(t) { return ['completed', 'late-completed', 'invalid'].indexOf(t.status) > -1; }
  function isDoneToday(t) { return ['completed', 'late-completed'].indexOf(t.status) > -1 && (t.completedAt || '').slice(0, 10) === todayKey(); }
  function inToday(t) {
    if (t.status === 'invalid') return false;
    if (isDoneToday(t)) return true;
    if (isFinished(t)) return false;
    if (t.status === 'running') return true;
    var date = (t.deadline || '').slice(0, 10);
    return !!date && date <= todayKey();
  }
  function isMine(t) {
    if (isFinished(t)) return t.ownerId === api.actor.id;
    return t.ownerId ? t.ownerId === api.actor.id : true;
  }
  function taskKind(t) {
    if (isDoneToday(t)) return 'done';
    if (t.status === 'overdue') return 'overdue';
    if (t.status === 'running') return 'running';
    return 'pending';
  }
  function formatDistance(m) {
    if (m == null) return '—';
    return m < 1000 ? Math.round(m) + ' 米' : (m / 1000).toFixed(1) + ' 公里';
  }
  function operationLabel(value) { return value === 'working' ? '作业中' : value === 'idle' ? '空闲' : '未知'; }
  function bandOf(distance) {
    if (distance == null || !isFinite(distance)) return 'unknown';
    if (distance <= 300) return 'near';
    if (distance <= 1000) return 'mid';
    if (distance <= 3000) return 'far';
    return 'remote';
  }
  function isActiveVehicle(v) { return !!(v.flags && (v.flags.pending || v.flags.running || v.flags.overdue)); }
  function vehiclePriority(v) {
    if (v.flags.overdue) return 0;
    if (v.flags.running) return 1;
    if (v.flags.pending) return 2;
    return 3;
  }
  function locationInfo(vehicle) {
    if (!loc || typeof loc.getVehicleStatus !== 'function') return { status: null, distance: null, band: 'unknown', offline: false };
    var status = loc.getVehicleStatus(vehicle.network, project.id);
    var distance = status && status.distance != null ? status.distance : null;
    return { status: status, distance: distance, band: bandOf(distance), offline: !!(status && status.onlineStatus === 'offline') };
  }
  function distanceHtml(info) {
    if (info.distance == null) return '<span class="vehicle-distance muted">距离未知</span>';
    return '<span class="vehicle-distance">距您 ' + formatDistance(info.distance) + (info.offline ? '<span class="vehicle-distance-note">末次</span>' : '') + '</span>';
  }
  function locationSummary(info) {
    var s = info.status, parts = [];
    if (!s) return '';
    if (s.onlineStatus === 'offline') parts.push('离线');
    else if (s.onlineStatus === 'location-error' || (s.onlineStatus && s.onlineStatus !== 'unknown' && !s.displayLocated)) parts.push('定位异常');
    else if (s.operationStatus === 'working' || s.operationStatus === 'idle') parts.push(operationLabel(s.operationStatus));
    else if (s.onlineStatus === 'working') parts.push('作业中');
    else if (s.onlineStatus === 'online') parts.push('在线');
    if (s.lastLocatedAt) parts.push('最后定位 ' + s.lastLocatedAt.slice(5, 16));
    return parts.join(' · ');
  }
  function matchesFilter(vehicle, key) {
    if (key === 'all') return isActiveVehicle(vehicle);
    if (key === 'done') return !!vehicle.flags.done;
    if (key === 'running') return !!vehicle.flags.running;
    if (key === 'overdue') return !!vehicle.flags.overdue;
    return isActiveVehicle(vehicle) && vehicle.band === key;
  }
  function scopedVehicles(data) {
    return data.vehicles.filter(function (v) { return matchesFilter(v, state.filter); });
  }
  function scopedTasks(data) {
    var seen = {}, list = [];
    scopedVehicles(data).forEach(function (v) {
      v.tasks.forEach(function (t) { if (!seen[t.id]) { seen[t.id] = true; list.push(t); } });
    });
    return list;
  }
  function initFilterFromUrl() {
    var key = new URLSearchParams(location.search).get('filter');
    if (key && FILTER_LABELS[key]) state.filter = key;
  }
  function backUrlWithFilter() {
    var url = new URL(location.href);
    if (state.filter === 'all') url.searchParams.delete('filter');
    else url.searchParams.set('filter', state.filter);
    return url.href;
  }
  function taskModeSummary(task) {
    var detail = api.get ? api.get(task.id) : task;
    var counts = { self: 0, control: 0, manual: 0 };
    (detail && detail.systems || []).forEach(function (system) {
      (system.items || []).forEach(function (item) {
        if (item.checkMode && counts[item.checkMode] != null) counts[item.checkMode]++;
      });
    });
    if (!counts.self && !counts.control && !counts.manual) return '';
    var parts = [];
    if (counts.self) parts.push('车辆自检 ' + counts.self);
    if (counts.control) parts.push('控车检查 ' + counts.control);
    if (counts.manual) parts.push('人工检查 ' + counts.manual);
    return '<div class="task-mode-line"><span class="task-mode-dot"></span><span>检查流程：' + parts.join(' · ') + '</span></div>';
  }
  function taskRow(t) {
    var kind = taskKind(t);
    var inProgress = kind === 'running' || (kind === 'overdue' && t.ownerId && api.actor && t.ownerId === api.actor.id);
    var action = kind === 'done' ? '查看' : inProgress ? '继续' : '开始';
    var actionClass = kind === 'done' ? 'view' : inProgress ? 'continue' : '';
    var issues = api.issueCounts(t);
    var meta = [];
    if (t.type) meta.push(esc(t.type));
    meta.push(kind === 'done' ? '完成 ' + esc(t.completedAt || '未记录') : t.deadline ? '截止 ' + esc(t.deadline) : '未设置截止时间');
    var issueHtml = issues.total ? '<span class="task-issue">异常 ' + issues.done + '/' + issues.total + '</span>' : '';
    return '<a class="today-task" href="' + esc(api.detailUrl(t.id)) + '&from=today">' +
      '<div class="task-top"><span class="task-title" title="' + esc(t.plan) + '">' + esc(t.plan) + '</span><span class="tag ' + esc(t.status) + '">' + esc(t.statusText) + '</span></div>' +
      taskModeSummary(t) +
      '<div class="task-bottom"><span class="task-meta-inline' + (t.status === 'overdue' ? ' late' : '') + '">' + meta.join(' · ') + '</span><span class="task-right">' + issueHtml + '<span class="task-action ' + actionClass + '">' + action + '</span></span></div>' +
      '</a>';
  }
  function taskSort(a, b) {
    var diff = KIND_ORDER[taskKind(a)] - KIND_ORDER[taskKind(b)];
    if (diff) return diff;
    return String(a.deadline || '').localeCompare(String(b.deadline || ''));
  }
  function toolsFor(tasks) {
    var seen = {}, list = [];
    tasks.forEach(function (task) {
      api.taskTools(task).forEach(function (name) { if (!seen[name]) { seen[name] = true; list.push(name); } });
    });
    return list;
  }
  function preparationLine(vehicle, tasks) {
    var tools = toolsFor(tasks);
    var items = materialsFor(tasks);
    if (!tools.length && !items.length) return '';
    state.toolLists[vehicle.key] = { tools: tools, materials: items, url: vehicleMaterialsUrl(vehicle) };
    state.toolLabels[vehicle.key] = vehicle.plate || vehicle.network || '车辆';
    function preview(names) { return esc(names.slice(0, 3).join('、') + (names.length > 3 ? '…' : '')); }
    return '<button type="button" class="vehicle-preparation" data-vehicle-preparation="' + esc(vehicle.key) + '" aria-haspopup="dialog" aria-label="查看' + esc(state.toolLabels[vehicle.key]) + '作业准备清单">' +
      '<span class="vehicle-prep-head"><b>作业准备</b><span>查看清单 ›</span></span>' +
      (tools.length ? '<span class="vehicle-prep-line">' + ICON.wrench + '<span class="vehicle-prep-label">工具</span><span class="vehicle-prep-preview">' + preview(tools) + '</span></span>' : '') +
      (items.length ? window.MaintenanceMaterials.groupByCategory(items).map(function (group) {
        return '<span class="vehicle-prep-line" data-prep-preview="' + group.key + '">' + ICON.box + '<span class="vehicle-prep-label">' + group.title + '</span><span class="vehicle-prep-preview">' + preview(materialNames(group.items)) + '</span></span>';
      }).join('') : '<span class="vehicle-prep-empty">无需领用物料</span>') +
      '</button>';
  }
  function materialsFor(tasks) {
    var materials = window.MaintenanceMaterials;
    if (!materials || typeof materials.aggregateTasks !== 'function') return [];
    try { return materials.aggregateTasks(tasks); } catch (e) { return []; }
  }
  function materialNames(items) {
    var seen = {}, list = [];
    items.forEach(function (item) {
      var name = String(item.name == null ? '' : item.name).trim();
      if (name && !seen[name]) { seen[name] = true; list.push(name); }
    });
    return list;
  }
  function vehicleMaterialsUrl(vehicle) {
    var label = vehicle.plate || vehicle.network || '车辆';
    return 'maintenance-materials.html?scope=today&role=' + encodeURIComponent(role) +
      '&vehicles=' + encodeURIComponent(vehicle.key) +
      '&scopeLabel=' + encodeURIComponent(label) +
      '&return=' + encodeURIComponent(backUrlWithFilter());
  }
  function vehicleCard(vehicle, info, band) {
    var tasks = vehicle.tasks.filter(function (t) { return state.filter === 'done' ? taskKind(t) === 'done' : taskKind(t) !== 'done'; }).sort(function (a, b) {
      var matching = Number(taskKind(b) === state.filter) - Number(taskKind(a) === state.filter);
      return matching || taskSort(a, b);
    });
    var identity = [vehicle.plate, vehicle.network].map(function (value) { return String(value == null ? '' : value).trim(); }).filter(function (value) { return value && value !== '—' && value !== '-'; }).join('-');
    var summary = locationSummary(info);
    var expanded = !!state.expanded[vehicle.key];
    var shown = expanded ? tasks : tasks.slice(0, 1);
    var more = tasks.length > 1 ? '<button type="button" class="more-tasks" data-expand-tasks="' + esc(vehicle.key) + '" aria-expanded="' + expanded + '"><span>' + (expanded ? '收起其他任务' : '另有 ' + (tasks.length - 1) + ' 项任务') + '</span><span class="more-chevron' + (expanded ? ' up' : '') + '">' + ICON.chevron + '</span></button>' : '';
    return '<article class="today-vehicle" data-group="' + band + '">' +
      '<div class="vehicle-head"><span class="vehicle-plate" title="' + esc(identity) + '">' + esc(identity) + '</span><span class="vehicle-head-right">' + distanceHtml(info) + '</span></div>' +
      (summary ? '<div class="vehicle-location-line"><span title="' + esc(summary) + '">' + esc(summary) + '</span></div>' : '') +
      (state.filter === 'done' ? '' : preparationLine(vehicle, tasks)) +
      '<div class="vehicle-tasks">' + shown.map(function (t) { return taskRow(t); }).join('') + more + '</div>' +
      '</article>';
  }
  function build() {
    var today = todayKey();
    var tasks = api.all().filter(inToday).filter(isMine);
    var map = {}, vehicles = [];
    tasks.forEach(function (t) {
      var key = t.network || t.plate || t.id;
      var vehicle = map[key];
      if (!vehicle) { vehicle = map[key] = { key: key, network: t.network || '', plate: t.plate || '', vehicle: t.vehicle || '', tasks: [] }; vehicles.push(vehicle); }
      vehicle.tasks.push(t);
    });
    vehicles.forEach(function (v) {
      v.info = locationInfo(v);
      v.band = v.info.band;
      v.flags = { overdue: false, running: false, pending: false, done: false };
      v.tasks.forEach(function (t) { v.flags[taskKind(t)] = true; });
    });
    vehicles.sort(function (a, b) {
      var diff = vehiclePriority(a) - vehiclePriority(b);
      if (diff) return diff;
      diff = BAND_ORDER[a.band] - BAND_ORDER[b.band];
      if (diff) return diff;
      var da = a.tasks.map(function (t) { return t.deadline || '9999'; }).sort()[0] || '9999';
      var db = b.tasks.map(function (t) { return t.deadline || '9999'; }).sort()[0] || '9999';
      if (da !== db) return da.localeCompare(db);
      var ma = a.info.distance != null ? a.info.distance : Infinity;
      var mb = b.info.distance != null ? b.info.distance : Infinity;
      return ma - mb;
    });
    var counts = { all: 0, near: 0, mid: 0, far: 0, remote: 0, unknown: 0, running: 0, overdue: 0, done: 0 };
    vehicles.forEach(function (v) {
      if (v.flags.done) counts.done++;
      if (!isActiveVehicle(v)) return;
      counts.all++;
      counts[v.band]++;
      if (v.flags.running) counts.running++;
      if (v.flags.overdue) counts.overdue++;
    });
    var doneTasks = tasks.filter(function (t) { return taskKind(t) === 'done'; }).sort(function (a, b) { return String(b.completedAt || '').localeCompare(String(a.completedAt || '')); });
    var completedVehicles = vehicles.filter(function (v) {
      return v.tasks.length > 0 && v.tasks.every(function (t) { return taskKind(t) === 'done'; });
    }).length;
    var pendingTasks = tasks.filter(function (t) { return taskKind(t) !== 'done'; }).length;
    return { today: today, tasks: tasks, vehicles: vehicles, counts: counts, doneTasks: doneTasks, completedVehicles: completedVehicles, pendingTasks: pendingTasks };
  }
  function renderHero(data) {
    var running = data.tasks.filter(function (t) { return t.status === 'running'; }).length;
    var overdue = data.tasks.filter(function (t) { return t.status === 'overdue'; }).length;
    var runningActive = state.filter === 'running';
    var overdueActive = state.filter === 'overdue';
    var pendingActive = state.filter === 'all';
    var doneActive = state.filter === 'done';
    state.lastUpdate = timeLabel();
    document.getElementById('todayHero').innerHTML =
      '<div class="hero-top">' +
      '<span class="hero-context"><span class="hero-date">' + esc(dateLabel()) + '</span><span class="hero-project" title="' + esc(project.name) + '">' + esc(project.name) + '</span></span>' +
      '<span class="hero-update">更新于 ' + state.lastUpdate + '</span>' +
      '</div>' +
      '<div class="hero-progress" aria-label="今日完成进度">' +
      '<div class="progress-item"><span class="progress-label">任务完成</span><strong><b>' + data.doneTasks.length + '</b><em>/' + data.tasks.length + ' 项</em></strong></div>' +
      '<div class="progress-item"><span class="progress-label">车辆完成</span><strong><b>' + data.completedVehicles + '</b><em>/' + data.vehicles.length + ' 辆</em></strong></div>' +
      '</div>' +
      '<div class="hero-statuses" aria-label="任务状态快捷筛选">' +
      '<button type="button" class="hero-status' + (pendingActive ? ' active' : '') + '" data-hero-filter="all" aria-pressed="' + pendingActive + '" aria-label="查看待处理任务，共 ' + data.pendingTasks + ' 项任务"><strong>' + data.pendingTasks + '<small>项</small></strong><span>待处理</span></button>' +
      '<button type="button" class="hero-status' + (runningActive ? ' active' : '') + '" data-hero-filter="running" aria-pressed="' + runningActive + '" aria-label="按进行中任务筛选车辆，共 ' + running + ' 项进行中任务"><strong>' + running + '<small>项</small></strong><span>进行中</span></button>' +
      '<button type="button" class="hero-status' + (overdueActive ? ' active' : '') + (overdue ? ' alert' : '') + '" data-hero-filter="overdue" aria-pressed="' + overdueActive + '" aria-label="按已逾期任务筛选车辆，共 ' + overdue + ' 项逾期任务"><strong>' + overdue + '<small>项</small></strong><span>已逾期</span></button>' +
      '<button type="button" class="hero-status' + (doneActive ? ' active' : '') + '" data-hero-filter="done" aria-pressed="' + doneActive + '" aria-label="查看今日已完成任务，共 ' + data.doneTasks.length + ' 项任务"><strong>' + data.doneTasks.length + '<small>项</small></strong><span>已完成</span></button>' +
      '</div>';
  }
  function renderMaterials(data) {
    var el = document.getElementById('todayMaterials');
    var materials = window.MaintenanceMaterials;
    if (!el || !materials) { if (el) { el.hidden = true; el.innerHTML = ''; } state.materialKeys = []; return; }
    var vehicles = state.filter === 'done' ? [] : scopedVehicles(data);
    state.materialKeys = vehicles.map(function (v) { return v.key; });
    var materialData;
    try { materialData = materials.todayData(state.filter === 'done' ? [] : scopedTasks(data)); } catch (e) { el.hidden = true; el.innerHTML = ''; return; }
    var summary = materialData.summary;
    var scopeText = state.filter === 'all' ? '' : '，当前筛选' + FILTER_LABELS[state.filter];
    el.hidden = false;
    el.innerHTML = '<button type="button" class="today-material-entry" data-today-materials aria-haspopup="page" aria-label="物料清单' + scopeText + '，共 ' + summary.count + ' 项物料"><span class="today-material-icon">' + ICON.box + '</span><span class="today-material-label">物料清单</span><span class="today-material-count" aria-hidden="true">' + summary.count + '</span></button>';
  }
  function syncQuick(hasVehicles) {
    var bar = document.getElementById('todayActions');
    if (!bar) return;
    var hasMaterials = !!document.querySelector('#todayMaterials [data-today-materials]');
    bar.hidden = !hasVehicles;
    bar.classList.toggle('single', !hasMaterials);
  }
  function renderFilters(data) {
    var activeTask = ['running', 'overdue', 'done'].indexOf(state.filter) > -1 ? FILTER_LABELS[state.filter] : '';
    var html = '';
    if (activeTask) {
      var taskCount = data.tasks.filter(function (t) { return taskKind(t) === state.filter; }).length;
      html += '<button type="button" class="today-filter today-filter-task" data-clear-task-filter aria-pressed="true" aria-label="清除' + activeTask + '筛选，当前 ' + taskCount + ' 项任务，涉及 ' + data.counts[state.filter] + ' 辆车"><span>' + activeTask + ' ' + taskCount + '项 · ' + data.counts[state.filter] + '辆</span><span class="today-filter-x" aria-hidden="true">×</span></button>';
    }
    html += FILTERS.map(function (f) {
      var active = state.filter === f.key;
      return '<button type="button" class="today-filter' + (active ? ' active' : '') + '" data-filter="' + f.key + '" aria-pressed="' + active + '"><span>' + f.label + '</span><span class="today-filter-count">' + data.counts[f.key] + ' 辆</span></button>';
    }).join('');
    document.getElementById('todayFilters').innerHTML = html;
  }
  function renderContent(data) {
    var list = data.vehicles.filter(function (v) { return matchesFilter(v, state.filter); });
    var content = document.getElementById('todayContent');
    if (!data.tasks.length) {
      content.innerHTML = '<div class="today-empty">' + ICON.empty + '<strong>今日暂无维护任务</strong><p>当前账号名下没有今日到期、逾期或进行中的任务</p><div class="today-empty-actions"><button type="button" class="task-action" data-scan-vehicle>扫码找任务</button><a class="task-action view" href="maintenance-tasks.html?role=' + encodeURIComponent(role) + '">查看全部维护任务</a></div></div>';
      return;
    }
    if (!list.length) {
      var taskLabel = ['running', 'overdue', 'done'].indexOf(state.filter) > -1 ? FILTER_LABELS[state.filter] : '';
      var title = state.filter === 'done' ? '今日暂无已完成任务' : state.filter === 'all' ? '今日待处理任务已完成' : taskLabel ? '没有' + taskLabel + '的车辆' : '没有符合筛选的车辆';
      var desc = state.filter === 'all' ? '可查看下方今日已完成记录' : taskLabel ? '可清除筛选查看全部待处理车辆' : '切换其他距离筛选查看今日任务';
      content.innerHTML = '<div class="today-empty">' + ICON.empty + '<strong>' + title + '</strong><p>' + desc + '</p></div>';
      return;
    }
    content.innerHTML = list.map(function (v) { return vehicleCard(v, v.info, v.band); }).join('');
  }
  function renderDone(data) {
    var section = document.getElementById('todayDone');
    if (state.filter !== 'all' || !data.doneTasks.length) { section.hidden = true; return; }
    section.hidden = false;
    section.classList.toggle('open', state.doneOpen);
    section.innerHTML = '<button type="button" class="done-toggle" data-toggle-done aria-expanded="' + state.doneOpen + '"><span>今日已完成<small>' + data.doneTasks.length + ' 项</small></span><span class="done-chevron">' + ICON.chevron + '</span></button>' +
      (state.doneOpen ? '<div class="done-list">' + data.doneTasks.map(function (t) {
        return '<a class="done-task" href="' + esc(api.detailUrl(t.id)) + '&from=today"><div class="done-main"><strong>' + esc((t.plate ? t.plate + ' · ' : '') + t.plan) + '</strong><span>完成时间 ' + esc(t.completedAt || '—') + '</span></div><span class="tag ' + esc(t.status) + '">' + esc(t.statusText) + '</span></a>';
      }).join('') + '</div>' : '');
  }
  function render() {
    if (!api || !api.all) return;
    var data;
    try { data = build(); } catch (e) { toast(e.message); return; }
    state.toolLists = {};
    state.toolLabels = {};
    renderHero(data);
    renderMaterials(data);
    syncQuick(data.vehicles.length > 0);
    renderFilters(data);
    renderContent(data);
    renderDone(data);
    requestAnimationFrame(centerActiveFilter);
  }
  function centerActiveFilter() {
    var filters = document.getElementById('todayFilters');
    if (!filters) return;
    var active = filters.querySelector('.today-filter.active');
    if (!active) return;
    var rowRect = filters.getBoundingClientRect();
    var activeRect = active.getBoundingClientRect();
    filters.scrollLeft += activeRect.left - rowRect.left - (filters.clientWidth - activeRect.width) / 2;
  }
  function openToolSheet(key) {
    var prep = state.toolLists[key];
    if (!prep) return;
    var list = prep.tools;
    var sheet = document.getElementById('toolSheet');
    document.getElementById('toolSheetTitle').textContent = '作业准备';
    document.getElementById('toolSheetBody').innerHTML = '<p class="prep-sheet-vehicle">' + esc(state.toolLabels[key] || '车辆') + ' · 今日未完成任务</p><h3 class="prep-sheet-heading">工具<span>检查前备齐</span></h3>' + (list.length ? '<div class="tool-sheet-list">' + list.map(function (name) {
      return '<div class="tool-sheet-item">' + ICON.wrench + '<span>' + esc(name) + '</span></div>';
    }).join('') + '</div>' : '<p class="tool-sheet-note">暂无所需工具</p>') +
      (prep.materials.length ? window.MaintenanceMaterials.groupByCategory(prep.materials).map(function (group) {
        return '<section data-prep-category="' + group.key + '"><h3 class="prep-sheet-heading">' + group.title + '<span>' + group.items.length + ' 项</span></h3><div class="prep-sheet-materials">' + group.items.map(function (item) {
          return '<div class="prep-sheet-material"><div><b>' + esc(item.name || '未命名物料') + '</b><strong>' + (item.qty > 0 ? '×' + esc(item.qty) + ' ' + esc(item.unit || '单位待确认') : '用量待确认') + '</strong></div><p>件号 ' + esc(item.partNumber || '待确认') + ' · 版本 ' + esc(item.version || '待确认') + '</p>' + (item.incomplete ? '<p class="prep-sheet-warning">物料信息待确认，暂不能生成领料二维码</p>' : '') + '</div>';
        }).join('') + '</div></section>';
      }).join('') + '<a class="prep-sheet-link" href="' + esc(prep.url) + '">查看完整清单与领料二维码</a>' : '<h3 class="prep-sheet-heading">领用物料</h3><p class="tool-sheet-note">当前车辆无需领用物料</p>');
    state.prepTrigger = key;
    sheet.classList.add('show');
    sheet.setAttribute('aria-hidden', 'false');
    document.body.classList.add('modal-open');
    document.getElementById('toolSheetClose').focus();
  }
  function closeToolSheet() {
    var sheet = document.getElementById('toolSheet');
    sheet.classList.remove('show');
    sheet.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('modal-open');
    var trigger = document.querySelector('[data-vehicle-preparation="' + CSS.escape(state.prepTrigger || '') + '"]');
    if (trigger) trigger.focus({ preventScroll: true });
  }
  function toast(msg) {
    var el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toast.timer);
    toast.timer = setTimeout(function () { el.classList.remove('show'); }, 2600);
  }
  function bind() {
    document.getElementById('todayScan').addEventListener('click', function () { location.href = api.scanUrl('vehicle'); });
    document.getElementById('todayMaterials').addEventListener('click', function (e) {
      if (!e.target.closest('[data-today-materials]')) return;
      var url = 'maintenance-materials.html?scope=today&role=' + encodeURIComponent(role) + '&return=' + encodeURIComponent(backUrlWithFilter());
      if (state.filter !== 'all') {
        url += '&vehicles=' + encodeURIComponent(state.materialKeys.join(',')) + '&scopeLabel=' + encodeURIComponent(FILTER_LABELS[state.filter]);
      }
      location.href = url;
    });
    document.getElementById('todayHero').addEventListener('click', function (e) {
      var button = e.target.closest('[data-hero-filter]');
      if (!button) return;
      var key = button.dataset.heroFilter;
      state.filter = state.filter === key ? 'all' : key;
      render();
    });
    document.getElementById('todayFilters').addEventListener('click', function (e) {
      if (e.target.closest('[data-clear-task-filter]')) { state.filter = 'all'; render(); return; }
      var button = e.target.closest('[data-filter]');
      if (!button) return;
      state.filter = button.dataset.filter;
      render();
    });
    document.getElementById('todayDone').addEventListener('click', function (e) {
      if (!e.target.closest('[data-toggle-done]')) return;
      state.doneOpen = !state.doneOpen;
      render();
    });
    document.getElementById('todayContent').addEventListener('click', function (e) {
      if (e.target.closest('[data-scan-vehicle]')) { location.href = api.scanUrl('vehicle'); return; }
      var toolButton = e.target.closest('[data-vehicle-preparation]');
      if (toolButton) { openToolSheet(toolButton.dataset.vehiclePreparation); return; }
      var button = e.target.closest('[data-expand-tasks]');
      if (!button) return;
      var key = button.dataset.expandTasks;
      state.expanded[key] = !state.expanded[key];
      render();
    });
    document.getElementById('toolSheetClose').addEventListener('click', closeToolSheet);
    document.getElementById('toolSheet').addEventListener('click', function (e) {
      if (e.target === this) closeToolSheet();
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && document.getElementById('toolSheet').classList.contains('show')) closeToolSheet();
    });
    window.addEventListener('storage', function (e) { if (e.key === api.key) render(); });
    window.addEventListener('pageshow', render);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) render(); });
    setInterval(render, 30000);
  }
  function permissionView() {
    document.getElementById('todayHero').innerHTML = '';
    var bar = document.getElementById('todayActions');
    if (bar) bar.hidden = true;
    document.getElementById('todayFilters').innerHTML = '';
    document.getElementById('todayContent').innerHTML = '<div class="today-empty">' + ICON.empty + '<strong>当前角色没有今日维护权限</strong><p>请选择项目经理或应急运维员后查看今日任务</p><a class="task-action view" href="city-steward-home.html?choose=1">选择工作角色</a></div>';
  }
  document.addEventListener('DOMContentLoaded', function () {
    TopCapsule.mount(document.getElementById('capsule'), {
      title: '今日维护',
      back: function () { location.href = 'maintenance-workspace.html?tab=service&role=' + encodeURIComponent(role); },
      onExit: function () { location.href = 'maintenance-workspace.html?tab=service&role=' + encodeURIComponent(role); }
    });
    if (!api || !ALLOWED.includes(role)) { permissionView(); return; }
    initFilterFromUrl();
    bind();
    render();
  });
})();
