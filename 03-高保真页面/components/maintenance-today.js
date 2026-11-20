/* 今日维护：聚合当前用户今日任务，按车辆展示标识、距离、车辆状态与最后定位时间。 */
(function () {
  'use strict';
  var api = window.MaintenanceTasks;
  var loc = window.MAINTENANCE_LOCATION;
  var project = CityStewardCommon.getCurrentProject();
  var ALLOWED = ['project-manager', 'safety-officer'];
  var FILTERS = [
    { key: 'near', label: '300米内' },
    { key: 'mid', label: '300米–1公里' },
    { key: 'far', label: '1–3公里' },
    { key: 'remote', label: '3公里以上' },
    { key: 'unknown', label: '距离未知' }
  ];
  var FILTER_LABELS = { all: '不限距离', near: '300米内', mid: '300米–1公里', far: '1–3公里', remote: '3公里以上', unknown: '距离未知', running: '进行中', overdue: '已逾期', done: '已完成' };
  var BAND_ORDER = { near: 0, mid: 1, far: 2, remote: 3, unknown: 4 };
  var KIND_ORDER = { overdue: 0, running: 1, pending: 2, done: 3 };
  var ICON = {
    pin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M12 21s7-5.4 7-11a7 7 0 1 0-14 0c0 5.6 7 11 7 11Z"/><circle cx="12" cy="10" r="2.6"/></svg>',
    nav: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M21 3 3 10.5l7.5 3 3 7.5L21 3Z"/><path d="m10.5 13.5 4.5-4.5"/></svg>',
        chevron: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>',
    empty: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M5 4h14v16H5z"/><path d="M8 9h8M8 13h8M8 17h5"/></svg>',
    wrench: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M14.7 6.3a4 4 0 0 0-5.2 5.2L3 18l3 3 6.5-6.5a4 4 0 0 0 5.2-5.2l-2.6 2.6-2.4-2.4z"/></svg>',
    box: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M3 7l9-4 9 4v10l-9 4-9-4z"/><path d="M3 7l9 4 9-4M12 11v10"/></svg>'
  };
  var state = { filter: 'all', stationId: '', workType: 'all', doneOpen: false, expanded: {}, materialKeys: [] };
  var stationItems = [], stationLoad = 'loading';
  var dynamicErrorNotified = false;
  var role = api ? api.role : CityStewardRole.getCurrentRole().id;
  var DYNAMIC_STATUS_LABELS = { pending: '待处理', running: '进行中', overdue: '已逾期', completed: '已完成' };

  function esc(v) { return api ? api.esc(v) : String(v == null ? '' : v); }
  function todayKey() { return new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Shanghai' }); }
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
  function dynamicKind(order) { return order.status === 'overdue' ? 'overdue' : order.status === 'running' ? 'running' : ['completed','late-completed'].includes(order.status) ? 'done' : 'pending'; }
  function dynamicLabel(order) { return DYNAMIC_STATUS_LABELS[order.status] || order.status || '待处理'; }
  function formatDistance(m) {
    if (m == null) return '—';
    return m < 1000 ? Math.round(m) + ' 米' : (m / 1000).toFixed(1) + ' 公里';
  }
  function vehicleStatusLabel(status) {
    if (!status) return '';
    var labels = { online: '在线', offline: '离线', sleep: '休眠', sleeping: '休眠', charging: '充电' };
    if (labels[status.vehicleStatus]) return labels[status.vehicleStatus];
    var online = String(status.onlineStatus || '').toLowerCase();
    var operation = String(status.operationStatus || '').toLowerCase();
    if (online === 'offline') return '离线';
    if (online === 'sleep' || online === 'sleeping' || operation === 'sleep' || operation === 'sleeping') return '休眠';
    if (online === 'charging' || operation === 'charging') return '充电';
    if (online === 'online' || online === 'working' || operation === 'working' || operation === 'idle') return '在线';
    return '';
  }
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
  function projectStations() {
    return stationItems;
  }
  async function loadStations() {
    stationLoad = 'loading';
    try {
      // 正式接口通过 list(projectId) 返回 Promise<Array<{id,name,projectId?}>>；原型复用项目站点数据。
      var service = window.MaintenanceStationService;
      var items = await (service && typeof service.list === 'function' ? service.list(project.id) : loc && typeof loc.getProjectStations === 'function' ? loc.getProjectStations(project.id) : (loc && loc.stations || []));
      if (!Array.isArray(items)) throw new Error('运维站数据格式异常');
      var seen = {};
      stationItems = items.filter(function (s) {
        if (!s || !s.id || !s.name || (s.projectId && s.projectId !== project.id) || seen[s.id]) return false;
        seen[s.id] = true; return true;
      }).map(function (s) { return { id: String(s.id), name: String(s.name) }; });
      stationLoad = 'ready';
      if (state.stationId && !stationItems.some(function (s) { return s.id === state.stationId; })) {
        state.stationId = ''; toast('该运维站已不可用，已展示全部车辆');
      }
    } catch (error) {
      stationLoad = 'error';
      toast('运维站加载失败，请重试');
    }
  }
  function selectedStationLabel() {
    if (!state.stationId) return '全部运维站';
    var item = projectStations().find(function (s) { return s.id === state.stationId; });
    return item ? item.name : '全部运维站';
  }
  function stationMatches(vehicle) {
    if (!state.stationId) return true;
    return !!(vehicle.info && vehicle.info.status && vehicle.info.status.stationState === 'in' && vehicle.info.status.stationId === state.stationId);
  }
  function distanceHtml(info) {
    if (info.distance == null) return '<span class="vehicle-distance muted">距离未知</span>';
    return '<span class="vehicle-distance">距您 ' + formatDistance(info.distance) + (info.offline ? '<span class="vehicle-distance-note">末次</span>' : '') + '</span>';
  }
  // 车辆统一单值标识：优先网联编号，缺失时用车牌补位，仅连接非空字段，不拼接展示。
  function vehicleName(vehicle) {
    var candidates = [vehicle && vehicle.network, vehicle && vehicle.plate];
    for (var i = 0; i < candidates.length; i++) {
      var value = String(candidates[i] == null ? '' : candidates[i]).trim();
      if (value && value !== '—' && value !== '-') return value;
    }
    return '';
  }
  function vehicleLabel(vehicle) {
    return vehicleName(vehicle) || '目标车辆';
  }
  function navButton(vehicle, info) {
    var label = vehicleLabel(vehicle);
    return '<button type="button" class="vehicle-nav" data-vehicle-nav="' + esc(vehicle.network) + '" data-nav-label="' + esc(label) + '" data-nav-offline="' + (info.offline ? '1' : '0') + '" title="导航到 ' + esc(label) + '" aria-label="导航到 ' + esc(label) + '">' + ICON.nav + '</button>';
  }
  function openVehicleNavigation(button) {
    var network = button.getAttribute('data-vehicle-nav');
    var label = button.getAttribute('data-nav-label') || '目标车辆';
    var offline = button.getAttribute('data-nav-offline') === '1';
    var record = loc && typeof loc.getVehicle === 'function' && network ? loc.getVehicle(network) : null;
    var lat = record ? Number(record.lat) : NaN;
    var lng = record ? Number(record.lng) : NaN;
    if (!isFinite(lat) || !isFinite(lng) || (lat === 0 && lng === 0)) { toast('暂无车辆位置，无法导航'); return; }
    if (offline) toast('车辆离线，按末次位置导航');
    // 固定唤起高德地图；目的地为车辆最新有效坐标，离线车辆使用末次上报位置。
    var url = 'https://uri.amap.com/navigation?to=' + lng.toFixed(6) + ',' + lat.toFixed(6) + ',' + encodeURIComponent(label) +
      '&mode=car&policy=1&coordinate=gaode&callnative=1&src=kuwashi-city-steward';
    window.open(url, '_blank', 'noopener,noreferrer');
  }
  var STATUS_TAG_CLASS = { '在线': 'online', '离线': 'offline', '休眠': 'sleep', '充电': 'charging' };
  // 车辆状态以标签展示，最后定位时间作为次要文字紧随其后；缺失项省略，不留分隔符。
  function locationLineHtml(info) {
    var s = info && info.status, parts = [];
    if (!s) return '';
    var label = vehicleStatusLabel(s);
    if (label) parts.push('<span class="vehicle-status-tag ' + (STATUS_TAG_CLASS[label] || 'online') + '">' + esc(label) + '</span>');
    if (s.lastLocatedAt) {
      var located = '最后定位 ' + s.lastLocatedAt.slice(5, 16);
      parts.push('<span class="vehicle-located" title="' + esc(located) + '">' + esc(located) + '</span>');
    }
    return parts.join('');
  }
  function matchesFilter(vehicle, key) {
    if (!stationMatches(vehicle)) return false;
    var eligibleTasks = state.workType === 'dynamic' ? [] : vehicle.tasks;
    var eligibleOrders = state.workType === 'plan' ? [] : vehicle.dynamicOrders;
    var active = eligibleTasks.some(function(t){return taskKind(t)!=='done';}) || eligibleOrders.length > 0;
    if (key === 'all') return active;
    if (key === 'done') return eligibleTasks.some(function(t){return taskKind(t)==='done';});
    if (key === 'running' || key === 'overdue') return eligibleTasks.some(function(t){return taskKind(t)===key;}) || eligibleOrders.some(function(t){return dynamicKind(t)===key;});
    return active && vehicle.band === key;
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
    var type = new URLSearchParams(location.search).get('workType');
    if (['all','plan','dynamic'].includes(type)) state.workType = type;
    var key = new URLSearchParams(location.search).get('filter');
    if (key && FILTER_LABELS[key]) state.filter = key;
    state.stationId = new URLSearchParams(location.search).get('station') || '';
    if (state.stationId && stationLoad === 'ready' && !projectStations().some(function (s) { return s.id === state.stationId; })) state.stationId = '';
  }
  function backUrlWithFilter() {
    var url = new URL(location.href);
    url.searchParams.delete('restore');
    if (state.filter === 'all') url.searchParams.delete('filter');
    else url.searchParams.set('filter', state.filter);
    if (state.stationId) url.searchParams.set('station', state.stationId);
    else url.searchParams.delete('station');
    url.searchParams.set('workType', state.workType);
    return url.href;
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
      '<div class="task-top"><span class="work-type-tag plan">日常维护</span><span class="task-title" title="' + esc(t.plan) + '">' + esc(t.plan) + '</span><span class="tag ' + esc(t.status) + '">' + esc(t.statusText) + '</span></div>' +
      '<div class="task-bottom"><span class="task-meta-inline' + (t.status === 'overdue' ? ' late' : '') + '">' + meta.join(' · ') + '</span><span class="task-right">' + issueHtml + '<span class="task-action ' + actionClass + '">' + action + '</span></span></div>' +
      '</a>';
  }
  function dynamicOrderRow(order) {
    var kind = dynamicKind(order), action = kind === 'done' || (order.ownerId && order.ownerId !== api.actor.id) ? '查看' : (order.ownerId && order.ownerId === api.actor.id ? '继续' : '开始');
    var actionClass = kind === 'done' ? 'view' : (kind === 'running' ? 'continue' : '');
    var name = api.dynamicActionName(order);
    var desc = order.description || '未填写问题描述';
    var due = order.deadline ? '截止 ' + api.shortDeadline(order.deadline) : '';
    return '<a class="today-dynamic-order" href="maintenance-dynamic-order-detail.html?id=' + encodeURIComponent(order.id) + '&role=' + encodeURIComponent(role) + '&from=today" data-dynamic-order>' +
      '<div class="dynamic-order-top"><span class="work-type-tag dynamic">动态运维</span><span class="dynamic-order-title" title="' + esc(name) + '">' + esc(name) + '</span><span class="tag ' + esc(order.status) + '">' + esc(dynamicLabel(order)) + '</span></div>' +
      '<div class="dynamic-order-bottom"><span class="dynamic-order-desc" title="' + esc(desc) + '">' + esc(desc) + '</span>' + (due ? '<span class="dynamic-order-due' + (kind === 'overdue' ? ' late' : '') + '">' + esc(due) + '</span>' : '') + '<span class="dynamic-order-action ' + actionClass + '">' + action + '</span></div>' +
      '</a>';
  }
  function workItemSort(a, b) {
    var wa = KIND_ORDER[a.kind === 'dynamic' ? dynamicKind(a.item) : taskKind(a.item)];
    var wb = KIND_ORDER[b.kind === 'dynamic' ? dynamicKind(b.item) : taskKind(b.item)];
    if (wa !== wb) return wa - wb;
    return String(a.item.deadline || '').localeCompare(String(b.item.deadline || ''));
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
    var counts = [
      { key: 'tools', title: '工具', count: tools.length },
      { key: 'replacement', title: '零部件', count: items.filter(function (item) { return item.category !== 'consumable'; }).length },
      { key: 'consumable', title: '耗材', count: items.filter(function (item) { return item.category === 'consumable'; }).length }
    ];
    var label = counts.map(function (group) { return group.title + ' ' + group.count + ' 项'; }).join('，');
    return '<a class="vehicle-preparation" data-vehicle-preparation="' + esc(vehicle.key) + '" href="' + esc(vehicleMaterialsUrl(vehicle)) + '" aria-label="查看' + esc(vehicleName(vehicle) || '车辆') + '作业准备清单，' + label + '">' +
      '<span class="vehicle-prep-counts">' + counts.map(function (group) {
        return '<span class="vehicle-prep-count' + (group.count ? '' : ' is-empty') + '" data-prep-category="' + group.key + '"><span>' + group.title + '</span><b>' + group.count + '</b><small>项</small></span>';
      }).join('') + '</span><span class="vehicle-prep-link">查看清单 ›</span></a>';
  }
  function materialsFor(tasks) {
    var materials = window.MaintenanceMaterials;
    if (!materials || typeof materials.aggregateTasks !== 'function') return [];
    try { return materials.aggregateTasks(tasks); } catch (e) { return []; }
  }
  function vehicleMaterialsUrl(vehicle) {
    var label = vehicleName(vehicle) || '车辆';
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
    if (state.workType === 'dynamic') tasks = [];
    var dynamicOrders = state.workType === 'plan' ? [] : vehicle.dynamicOrders.filter(function (order) { return state.filter === 'done' ? dynamicKind(order) === 'done' : dynamicKind(order) !== 'done'; });
    var workItems = tasks.map(function (item) { return { kind: 'task', item: item }; }).concat(dynamicOrders.map(function (item) { return { kind: 'dynamic', item: item }; })).sort(workItemSort);
    var identity = vehicleName(vehicle) || '车辆';
    var locationLine = locationLineHtml(info);
    var expanded = !!state.expanded[vehicle.key];
    // 日常维护与动态运维合并为统一列表，按工作优先级排序，默认展示前2条。
    var shownItems = expanded ? workItems : workItems.slice(0, 2);
    var hiddenCount = workItems.length - shownItems.length;
    var more = workItems.length > 2 ? '<button type="button" class="more-tasks" data-expand-tasks="' + esc(vehicle.key) + '" aria-expanded="' + expanded + '"><span>' + (expanded ? '收起其他工作' : '另有 ' + hiddenCount + ' 项工作') + '</span><span class="more-chevron' + (expanded ? ' up' : '') + '">' + ICON.chevron + '</span></button>' : '';
    return '<article class="today-vehicle" data-group="' + band + '">' +
      '<div class="vehicle-head"><span class="vehicle-plate" title="' + esc(identity) + '">' + esc(identity) + '</span><span class="vehicle-head-right">' + distanceHtml(info) + navButton(vehicle, info) + '</span></div>' +
      (locationLine ? '<div class="vehicle-location-line">' + locationLine + '</div>' : '') +
      (state.filter === 'done' ? '' : preparationLine(vehicle, tasks)) +
      '<div class="vehicle-tasks">' + shownItems.map(function (item) { return item.kind === 'dynamic' ? dynamicOrderRow(item.item) : taskRow(item.item); }).join('') + more + '</div>' +
      '</article>';
  }
  function build() {
    var today = todayKey();
    var tasks = api.all().filter(inToday).filter(isMine);
    var dynamicOrders = [], dynamicError = false;
    try { dynamicOrders = api.dynamicAll ? api.dynamicAll().filter(function (order) { return !['completed','late-completed','invalid','cancelled'].includes(order.status); }) : []; }
    catch(error) { dynamicError = true; }
    var map = {}, vehicles = [];
    tasks.forEach(function (t) {
      var key = t.network || t.plate || t.id;
      var vehicle = map[key];
      if (!vehicle) { vehicle = map[key] = { key: key, network: t.network || '', plate: t.plate || '', vehicle: t.vehicle || '', tasks: [] }; vehicles.push(vehicle); }
      vehicle.tasks.push(t);
    });
    dynamicOrders.forEach(function (order) {
      var key = order.network || order.plate || order.id;
      var vehicle = map[key];
      if (!vehicle) { vehicle = map[key] = { key: key, network: order.network || '', plate: order.plate || '', vehicle: order.vehicle || '', tasks: [], dynamicOrders: [] }; vehicles.push(vehicle); }
      if (!vehicle.dynamicOrders) vehicle.dynamicOrders = [];
      vehicle.dynamicOrders.push(order);
    });
    vehicles.forEach(function (v) {
      v.dynamicOrders = v.dynamicOrders || [];
      v.info = locationInfo(v);
      v.band = v.info.band;
      v.flags = { overdue: false, running: false, pending: false, done: false };
      v.tasks.forEach(function (t) { v.flags[taskKind(t)] = true; });
      v.dynamicOrders.forEach(function (order) { v.flags[dynamicKind(order)] = true; });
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
      if (v.flags.done && stationMatches(v)) counts.done++;
      if (!matchesFilter(v, 'all')) return;
      counts.all++;
      counts[v.band]++;
      if (matchesFilter(v,'running')) counts.running++;
      if (matchesFilter(v,'overdue')) counts.overdue++;
    });
    var doneTasks = tasks.filter(function (t) { return taskKind(t) === 'done'; }).sort(function (a, b) { return String(b.completedAt || '').localeCompare(String(a.completedAt || '')); });
    var completedVehicles = vehicles.filter(function (v) {
      return v.tasks.length > 0 && v.tasks.every(function (t) { return taskKind(t) === 'done'; });
    }).length;
    var pendingTasks = tasks.filter(function (t) { return taskKind(t) !== 'done'; }).length;
    return { today: today, tasks: tasks, dynamicOrders: dynamicOrders, dynamicError: dynamicError, vehicles: vehicles, planVehicleCount: vehicles.filter(function(v){return v.tasks.length;}).length, counts: counts, doneTasks: doneTasks, completedVehicles: completedVehicles, pendingTasks: pendingTasks, workCount: pendingTasks + dynamicOrders.length };
  }
  function renderHero(data) {
    var running = data.tasks.filter(function (t) { return t.status === 'running'; }).length;
    var overdue = data.tasks.filter(function (t) { return t.status === 'overdue'; }).length;
    var dynTotal = data.dynamicOrders.length;
    var dynRunning = data.dynamicOrders.filter(function (o) { return o.status === 'running'; }).length;
    var dynOverdue = data.dynamicOrders.filter(function (o) { return o.status === 'overdue'; }).length;
    var dynVehicleMap = {};
    data.dynamicOrders.forEach(function (o) { dynVehicleMap[o.network || o.plate || o.id] = 1; });
    var dynVehicles = Object.keys(dynVehicleMap).length;
    var dynamicUnavailable = !!data.dynamicError;
    var pendingActive = state.filter === 'all';
    var runningActive = state.filter === 'running';
    var overdueActive = state.filter === 'overdue';
    var doneActive = state.filter === 'done';
    var tab = function (key, label) {
      return '<button type="button" class="hero-tab' + (state.workType === key ? ' active' : '') + '" role="tab" aria-selected="' + (state.workType === key) + '" data-work-type="' + key + '">' + label + '</button>';
    };
    var tabs = '<div class="hero-tabs" role="tablist" aria-label="工作类型">' + tab('all', '全部工作') + tab('plan', '日常维护') + tab('dynamic', '动态运维') + '</div>';
    var planProgress = '<div class="hero-progress" aria-label="计划完成进度">' +
      '<div class="progress-item"><span class="progress-label">计划完成</span><strong><b>' + data.doneTasks.length + '</b><em>/' + data.tasks.length + ' 项</em></strong></div>' +
      '<div class="progress-item"><span class="progress-label">计划车辆</span><strong><b>' + data.completedVehicles + '</b><em>/' + data.planVehicleCount + ' 辆</em></strong></div>' +
      '</div>';
    var planStatuses = '<div class="hero-statuses" aria-label="计划任务状态筛选">' +
      '<button type="button" class="hero-status' + (pendingActive ? ' active' : '') + '" data-hero-filter="all" aria-pressed="' + pendingActive + '" aria-label="查看待处理任务，共 ' + data.pendingTasks + ' 项任务"><strong>' + data.pendingTasks + '<small>项</small></strong><span>待处理</span></button>' +
      '<button type="button" class="hero-status' + (runningActive ? ' active' : '') + '" data-hero-filter="running" aria-pressed="' + runningActive + '" aria-label="按进行中任务筛选车辆，共 ' + running + ' 项进行中任务"><strong>' + running + '<small>项</small></strong><span>进行中</span></button>' +
      '<button type="button" class="hero-status' + (overdueActive ? ' active' : '') + (overdue ? ' alert' : '') + '" data-hero-filter="overdue" aria-pressed="' + overdueActive + '" aria-label="按已逾期任务筛选车辆，共 ' + overdue + ' 项逾期任务"><strong>' + overdue + '<small>项</small></strong><span>已逾期</span></button>' +
      '<button type="button" class="hero-status' + (doneActive ? ' active' : '') + '" data-hero-filter="done" aria-pressed="' + doneActive + '" aria-label="查看今日已完成任务，共 ' + data.doneTasks.length + ' 项任务"><strong>' + data.doneTasks.length + '<small>项</small></strong><span>已完成</span></button>' +
      '</div>';
    var body;
    if (state.workType === 'dynamic') {
      body = '<div class="hero-progress" aria-label="动态运维统计">' +
        '<div class="progress-item"><span class="progress-label">未完成</span><strong><b>' + (dynamicUnavailable ? '—' : dynTotal) + '</b><em>单</em></strong></div>' +
        '<div class="progress-item"><span class="progress-label">涉及车辆</span><strong><b>' + (dynamicUnavailable ? '—' : dynVehicles) + '</b><em>辆</em></strong></div>' +
        '</div>' +
        '<div class="hero-statuses three" aria-label="动态工单状态筛选">' +
        '<button type="button" class="hero-status' + (pendingActive ? ' active' : '') + '" data-hero-filter="all" aria-pressed="' + pendingActive + '" aria-label="查看全部动态工单，共 ' + dynTotal + ' 单"><strong>' + (dynamicUnavailable ? '—' : dynTotal) + '<small>单</small></strong><span>待处理</span></button>' +
        '<button type="button" class="hero-status' + (runningActive ? ' active' : '') + '" data-hero-filter="running" aria-pressed="' + runningActive + '" aria-label="按进行中筛选动态工单，共 ' + dynRunning + ' 单"><strong>' + (dynamicUnavailable ? '—' : dynRunning) + '<small>单</small></strong><span>进行中</span></button>' +
        '<button type="button" class="hero-status' + (overdueActive ? ' active' : '') + (dynOverdue ? ' alert' : '') + '" data-hero-filter="overdue" aria-pressed="' + overdueActive + '" aria-label="按已逾期筛选动态工单，共 ' + dynOverdue + ' 单"><strong>' + (dynamicUnavailable ? '—' : dynOverdue) + '<small>单</small></strong><span>已逾期</span></button>' +
        '</div>';
    } else {
      body = planProgress + planStatuses;
      if (state.workType === 'all') {
        body += '<button type="button" class="hero-dynamic-summary" data-hero-dynamic aria-label="' + (dynamicUnavailable ? '动态数据暂不可用，切换到动态运维' : '切换到动态运维，共 ' + dynTotal + ' 单未完成') + '">' +
          (dynamicUnavailable ? '<span>动态数据暂不可用</span>' : '<span>动态运维 <b>' + dynTotal + '</b> 单未完成' + (dynRunning ? ' · 进行中 ' + dynRunning : '') + (dynOverdue ? ' · 逾期 ' + dynOverdue : '') + '</span>') +
          '<span class="hero-dynamic-go">查看 ›</span></button>';
      }
    }
    document.getElementById('todayHero').innerHTML = tabs + body;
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
    var scopeText = scopeLabel();
    el.hidden = false;
    el.innerHTML = '<button type="button" class="today-material-entry" data-today-materials aria-haspopup="page" aria-label="物料清单' + scopeText + '，共 ' + summary.count + ' 项物料"><span class="today-material-icon">' + ICON.box + '</span><span class="today-material-label">物料清单</span><span class="today-material-count" aria-hidden="true">' + summary.count + '</span></button>';
  }
  function scopeLabel() {
    var labels = [];
    if (state.stationId) labels.push(selectedStationLabel());
    if (state.filter !== 'all') labels.push(FILTER_LABELS[state.filter]);
    return labels.length ? '，当前筛选' + labels.join(' · ') : '';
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
    var stations = projectStations();
    if (stations.length) {
      html += '<button type="button" class="today-station-trigger' + (state.stationId ? ' active' : '') + '" data-station-open aria-haspopup="dialog" aria-expanded="false" aria-label="选择运维站，当前' + esc(selectedStationLabel()) + '"><span class="today-station-label">' + esc(state.stationId ? selectedStationLabel() : '运维站') + '</span><span class="today-station-chevron">' + ICON.chevron + '</span></button><span class="today-filter-divider" aria-hidden="true"></span>';
    } else if (stationLoad !== 'ready') {
      html += '<button type="button" class="today-station-trigger" data-station-retry' + (stationLoad === 'loading' ? ' disabled' : '') + '><span class="today-station-label">' + (stationLoad === 'loading' ? '运维站加载中' : '运维站重试') + '</span></button><span class="today-filter-divider" aria-hidden="true"></span>';
    }
    html += '<div class="today-distance-filters" aria-label="距离筛选，再次点击已选项取消">';
    if (activeTask) {
      var isDynamic = state.workType === 'dynamic';
      var stationTasks = data.vehicles.filter(stationMatches).reduce(function (list, v) { return list.concat(isDynamic ? v.dynamicOrders : v.tasks); }, []);
      var taskCount = isDynamic
        ? stationTasks.filter(function (o) { return dynamicKind(o) === state.filter; }).length
        : stationTasks.filter(function (t) { return taskKind(t) === state.filter; }).length;
      var unit = isDynamic ? '单' : '项';
      html += '<button type="button" class="today-filter today-filter-task" data-clear-task-filter aria-pressed="true" aria-label="清除' + activeTask + '筛选，当前 ' + taskCount + ' ' + unit + '，涉及 ' + data.counts[state.filter] + ' 辆车"><span>' + activeTask + ' ' + taskCount + unit + ' · ' + data.counts[state.filter] + '辆</span><span class="today-filter-x" aria-hidden="true">×</span></button>';
    }
    html += FILTERS.map(function (f) {
      var active = state.filter === f.key;
      return '<button type="button" class="today-filter' + (active ? ' active' : '') + '" data-filter="' + f.key + '" aria-pressed="' + active + '"><span>' + f.label + '</span><span class="today-filter-count">' + data.counts[f.key] + ' 辆</span></button>';
    }).join('');
    var row = document.querySelector('.today-distance-filters');
    var scrollLeft = row ? row.scrollLeft : 0;
    document.getElementById('todayFilters').innerHTML = html + '</div>';
    document.querySelector('.today-distance-filters').scrollLeft = scrollLeft;
  }
  function renderStationSheet() {
    var sheet = document.getElementById('stationSheet');
    if (!sheet) return;
    var stations = projectStations();
    sheet.querySelector('[data-station-options]').innerHTML = ['<button type="button" class="station-option' + (!state.stationId ? ' active' : '') + '" data-station-id="" aria-pressed="' + (!state.stationId) + '"><span>全部运维站</span>' + (!state.stationId ? '<span class="station-check">✓</span>' : '') + '</button>'].concat(stations.map(function (station) {
      var active = state.stationId === station.id;
      return '<button type="button" class="station-option' + (active ? ' active' : '') + '" data-station-id="' + esc(station.id) + '" aria-pressed="' + active + '"><span>' + esc(station.name) + '</span>' + (active ? '<span class="station-check">✓</span>' : '') + '</button>';
    })).join('');
  }
  function closeStationSheet() {
    var sheet = document.getElementById('stationSheet');
    if (!sheet) return;
    sheet.hidden = true;
    var trigger = document.querySelector('[data-station-open]');
    if (trigger) { trigger.setAttribute('aria-expanded', 'false'); trigger.focus({ preventScroll: true }); }
    document.body.classList.remove('station-sheet-open');
  }
  function openStationSheet() {
    var sheet = document.getElementById('stationSheet');
    if (!sheet || !projectStations().length) return;
    renderStationSheet();
    sheet.hidden = false;
    document.body.classList.add('station-sheet-open');
    var trigger = document.querySelector('[data-station-open]');
    if (trigger) trigger.setAttribute('aria-expanded', 'true');
    sheet.querySelector('.station-option.active').focus();
  }
  function renderContent(data) {
    var list = data.vehicles.filter(function (v) { return matchesFilter(v, state.filter); });
    document.getElementById('todayResultCount').textContent = '筛选结果：' + list.length + '辆';
    var content = document.getElementById('todayContent');
    if (!data.tasks.length && !data.dynamicOrders.length) {
      content.innerHTML = '<div class="today-empty">' + ICON.empty + '<strong>今日暂无维护工作</strong><p>当前项目没有待处理的日常维护任务或动态运维工单</p><div class="today-empty-actions"><button type="button" class="task-action" data-scan-vehicle>扫码找任务</button></div></div>';
      return;
    }
    if (!list.length) {
      var taskLabel = ['running', 'overdue', 'done'].indexOf(state.filter) > -1 ? FILTER_LABELS[state.filter] : '';
      var dynamicEmpty = state.workType === 'dynamic';
      var title = state.filter === 'done' ? '今日暂无已完成任务' : state.filter === 'all' ? (dynamicEmpty ? '当前没有未完成的动态工单' : '今日待处理任务已完成') : taskLabel ? '没有' + taskLabel + '的车辆' : '没有符合筛选的车辆';
      var desc = state.filter === 'all' ? (dynamicEmpty ? '可切换全部工作查看日常维护任务' : '可查看下方今日已完成记录') : taskLabel ? '可清除筛选查看全部待处理车辆' : '切换其他距离筛选查看今日任务';
      var hasFilter = !!state.stationId || state.filter !== 'all';
      if (state.stationId) { title = '当前筛选条件下暂无车辆'; desc = '可调整运维站或距离条件查看其他车辆'; }
      content.innerHTML = '<div class="today-empty">' + ICON.empty + '<strong>' + title + '</strong><p>' + desc + '</p>' + (hasFilter ? '<div class="today-empty-actions"><button type="button" class="task-action view" data-clear-filters>清除筛选</button></div>' : '') + '</div>';
      return;
    }
    content.innerHTML = list.map(function (v) { return vehicleCard(v, v.info, v.band); }).join('');
  }
  function renderDone(data) {
    var section = document.getElementById('todayDone');
    var doneTasks = data.doneTasks.filter(function (t) { return data.vehicles.some(function (v) { return stationMatches(v) && v.tasks.some(function (item) { return item.id === t.id; }); }); });
    if (state.workType === 'dynamic' || state.filter !== 'all' || !doneTasks.length) { section.hidden = true; return; }
    section.hidden = false;
    section.classList.toggle('open', state.doneOpen);
    section.innerHTML = '<button type="button" class="done-toggle" data-toggle-done aria-expanded="' + state.doneOpen + '"><span>今日已完成<small>' + doneTasks.length + ' 项</small></span><span class="done-chevron">' + ICON.chevron + '</span></button>' +
      (state.doneOpen ? '<div class="done-list">' + doneTasks.map(function (t) {
        var vehicleLabelText = vehicleName(t);
        return '<a class="done-task" href="' + esc(api.detailUrl(t.id)) + '&from=today"><div class="done-main"><strong>' + esc((vehicleLabelText ? vehicleLabelText + ' · ' : '') + t.plan) + '</strong><span>完成时间 ' + esc(t.completedAt || '—') + '</span></div><span class="tag ' + esc(t.status) + '">' + esc(t.statusText) + '</span></a>';
      }).join('') + '</div>' : '');
  }
  function render() {
    if (!api || !api.all) return;
    var data;
    try { data = build(); } catch (e) { toast(e.message); return; }
    if (data.dynamicError && !dynamicErrorNotified) { dynamicErrorNotified = true; toast('动态工单加载失败，请刷新重试'); }
    else if (!data.dynamicError) dynamicErrorNotified = false;
    renderHero(data);
    renderMaterials(data);
    syncQuick(data.vehicles.length > 0);
    renderFilters(data);
    renderStationSheet();
    renderContent(data);
    renderDone(data);
    if (new URLSearchParams(location.search).get('restore') !== '1') history.replaceState(null, '', backUrlWithFilter());
    requestAnimationFrame(centerActiveFilter);
  }
  function centerActiveFilter() {
    var filters = document.querySelector('.today-distance-filters');
    if (!filters) return;
    var active = filters.querySelector('.today-filter.active');
    if (!active) return;
    var rowRect = filters.getBoundingClientRect();
    var activeRect = active.getBoundingClientRect();
    filters.scrollLeft += activeRect.left - rowRect.left - (filters.clientWidth - activeRect.width) / 2;
  }
  function saveReturnState() {
    try { sessionStorage.setItem('kuwash-today-return-' + project.id + '-' + role, JSON.stringify({ filter: state.filter, stationId: state.stationId, workType: state.workType, expanded: state.expanded, doneOpen: state.doneOpen, scrollY: window.scrollY })); } catch (e) {}
  }
  function restoreReturnState() {
    if (new URLSearchParams(location.search).get('restore') !== '1' && !/\/maintenance-(task-detail|dynamic-order-detail|materials)\.html(?:\?|$)/.test(document.referrer)) return;
    try {
      var key = 'kuwash-today-return-' + project.id + '-' + role;
      var saved = JSON.parse(sessionStorage.getItem(key) || 'null');
      sessionStorage.removeItem(key);
      if (!saved) return;
      state.workType = saved.workType || state.workType;
      state.filter = FILTER_LABELS[saved.filter] ? saved.filter : 'all';
      state.stationId = saved.stationId || '';
      if (stationLoad === 'ready' && state.stationId && !projectStations().some(function (s) { return s.id === state.stationId; })) state.stationId = '';
      state.expanded = saved.expanded || {};
      state.doneOpen = !!saved.doneOpen;
      history.replaceState(null, '', backUrlWithFilter());
      render();
      requestAnimationFrame(function () { window.scrollTo(0, saved.scrollY || 0); });
    } catch (e) {}
  }
  function toast(msg) {
    var el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toast.timer);
    toast.timer = setTimeout(function () { el.classList.remove('show'); }, 2600);
  }
  function bind() {
    document.addEventListener('click', function (e) {
      if (e.target.closest('a.today-task, a.done-task')) saveReturnState();
    }, true);
    document.getElementById('todayScan').addEventListener('click', function () {
      saveReturnState();
      var url = new URL(api.scanUrl('vehicle'), location.href);
      url.searchParams.set('returnUrl', backUrlWithFilter());
      location.href = url.href;
    });
    document.getElementById('todayMaterials').addEventListener('click', function (e) {
      if (!e.target.closest('[data-today-materials]')) return;
      saveReturnState();
      var url = 'maintenance-materials.html?scope=today&role=' + encodeURIComponent(role) + '&return=' + encodeURIComponent(backUrlWithFilter());
      if (state.filter !== 'all' || state.stationId) {
        url += '&vehicles=' + encodeURIComponent(state.materialKeys.join(',')) + '&scopeLabel=' + encodeURIComponent(scopeLabel().replace(/^，当前筛选/, ''));
      }
      location.href = url;
    });
    document.getElementById('todayHero').addEventListener('click', function (e) {
      var tab = e.target.closest('[data-work-type]');
      if (tab) { state.workType = tab.dataset.workType; state.filter = 'all'; render(); return; }
      if (e.target.closest('[data-hero-dynamic]')) { state.workType = 'dynamic'; state.filter = 'all'; render(); return; }
      var button = e.target.closest('[data-hero-filter]');
      if (!button) return;
      var key = button.dataset.heroFilter;
      if (state.workType !== 'dynamic') state.workType = 'plan';
      state.filter = state.filter === key ? 'all' : key;
      render();
    });
    document.getElementById('todayFilters').addEventListener('click', function (e) {
      if (e.target.closest('[data-station-retry]')) { loadStations().then(render); render(); return; }
      if (e.target.closest('[data-station-open]')) { openStationSheet(); return; }
      if (e.target.closest('[data-clear-task-filter]')) { state.filter = 'all'; render(); return; }
      var button = e.target.closest('[data-filter]');
      if (!button) return;
      state.filter = state.filter === button.dataset.filter ? 'all' : button.dataset.filter;
      render();
    });
    document.addEventListener('keydown', function (e) {
      var sheet = document.getElementById('stationSheet');
      if (sheet.hidden) return;
      if (e.key === 'Escape') { closeStationSheet(); return; }
      if (e.key !== 'Tab') return;
      var buttons = sheet.querySelectorAll('.station-sheet button');
      var first = buttons[0], last = buttons[buttons.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    });
    var stationSheet = document.getElementById('stationSheet');
    if (stationSheet) stationSheet.addEventListener('click', function (e) {
      if (e.target.closest('[data-station-close]')) { closeStationSheet(); return; }
      var option = e.target.closest('[data-station-id]');
      if (!option) return;
      state.stationId = option.dataset.stationId || '';
      closeStationSheet();
      render();
    });
    document.getElementById('todayDone').addEventListener('click', function (e) {
      if (!e.target.closest('[data-toggle-done]')) return;
      state.doneOpen = !state.doneOpen;
      render();
    });
    document.getElementById('todayContent').addEventListener('click', function (e) {
      if (e.target.closest('[data-clear-filters]')) { state.filter = 'all'; state.stationId = ''; render(); return; }
      var navButton = e.target.closest('[data-vehicle-nav]');
      if (navButton) { e.preventDefault(); e.stopPropagation(); openVehicleNavigation(navButton); return; }
      var dynamicLink=e.target.closest('[data-dynamic-order]');
      if(dynamicLink){saveReturnState();var dynamicUrl=new URL(dynamicLink.href);dynamicUrl.searchParams.set('returnUrl',backUrlWithFilter());dynamicLink.href=dynamicUrl.href;return;}
      if (e.target.closest('[data-scan-vehicle]')) { location.href = api.scanUrl('vehicle'); return; }
      if (e.target.closest('[data-vehicle-preparation]')) { saveReturnState(); return; }
      var button = e.target.closest('[data-expand-tasks]');
      if (!button) return;
      var key = button.dataset.expandTasks;
      state.expanded[key] = !state.expanded[key];
      render();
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
    document.getElementById('todayResultCount').hidden = true;
  }
  document.addEventListener('DOMContentLoaded', async function () {
    TopCapsule.mount(document.getElementById('capsule'), {
      title: '今日维护',
      back: function () { location.href = 'maintenance-workspace.html?tab=service&role=' + encodeURIComponent(role); },
      onExit: function () { location.href = 'maintenance-workspace.html?tab=service&role=' + encodeURIComponent(role); }
    });
    if (!api || !ALLOWED.includes(role)) { permissionView(); return; }
    initFilterFromUrl();
    bind();
    render();
    await loadStations();
    render();
    restoreReturnState();
  });
})();
