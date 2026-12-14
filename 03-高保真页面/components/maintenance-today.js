/* 今日运维：聚合当前用户今日任务，按车辆展示标识、距离、车辆状态与最后定位时间。 */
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
  var STATUS_LABELS = { all: '待处理', running: '进行中', overdue: '已逾期', done: '已完成' };
  var DISTANCE_LABELS = { near: '300米内', mid: '300米–1公里', far: '1–3公里', remote: '3公里以上', unknown: '距离未知' };
  var VEHICLE_STATUS_FILTERS = [
    { key: 'online', label: '在线' },
    { key: 'offline', label: '离线' },
    { key: 'sleep', label: '休眠' },
    { key: 'charging', label: '充电' }
  ];
  var VEHICLE_STATUS_KEYS = { online: 'online', offline: 'offline', sleep: 'sleep', charging: 'charging' };
  var BAND_ORDER = { near: 0, mid: 1, far: 2, remote: 3, unknown: 4 };
  var KIND_ORDER = { overdue: 0, running: 1, pending: 2, done: 3 };
  var ICON = {
    pin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M12 21s7-5.4 7-11a7 7 0 1 0-14 0c0 5.6 7 11 7 11Z"/><circle cx="12" cy="10" r="2.6"/></svg>',
    locate: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2.5"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/></svg>',
        chevron: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>',
    filter: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M4 6h16M7 12h10M10 18h4"/></svg>',
    empty: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M5 4h14v16H5z"/><path d="M8 9h8M8 13h8M8 17h5"/></svg>',
    wrench: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M14.7 6.3a4 4 0 0 0-5.2 5.2L3 18l3 3 6.5-6.5a4 4 0 0 0 5.2-5.2l-2.6 2.6-2.4-2.4z"/></svg>',
    box: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M3 7l9-4 9 4v10l-9 4-9-4z"/><path d="M3 7l9 4 9-4M12 11v10"/></svg>'
  };
  var state = { filter: 'all', distance: '', vehicleStatus: '', workType: 'all', doneOpen: false, expanded: {}, materialKeys: [], mapOpen: false };
  var filterDraft = { distance: '', vehicleStatus: '' };
  var MAP_STATUS_CLASS = { '在线': 'online', '离线': 'offline', '休眠': 'sleeping', '充电': 'charging' };
  var lastData = null;
  var mapReturnScroll = null;
  var dynamicErrorNotified = false;
  var role = api ? api.role : CityStewardRole.getCurrentRole().id;
  var DYNAMIC_STATUS_LABELS = { pending: '待处理', running: '进行中', overdue: '已逾期', completed: '已完成', 'late-completed': '逾期完成', transferred: '已转派', terminated: '已终止' };

  function esc(v) { return api ? api.esc(v) : String(v == null ? '' : v); }
  function todayKey() { return new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Shanghai' }); }
  function isFinished(t) { return ['completed', 'late-completed', 'transferred', 'terminated', 'invalid'].indexOf(t.status) > -1; }
  function isDoneToday(t) { return ['completed', 'late-completed'].indexOf(t.status) > -1 && (t.completedAt || '').slice(0, 10) === todayKey(); }
  // 即时任务已完成口径：今日完成或逾期完成，且完成人为当前登录人员；不含已转派、已终止。
  function isDynamicDoneToday(order) { return isDoneToday(order); }
  function isMyDynamicDone(order) {
    if (!isDynamicDoneToday(order)) return false;
    return order.ownerId ? order.ownerId === api.actor.id : order.completedBy === api.actor.name;
  }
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
  function dynamicKind(order) { return order.status === 'overdue' ? 'overdue' : order.status === 'running' ? 'running' : ['completed','late-completed','transferred','terminated'].includes(order.status) ? 'done' : 'pending'; }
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
  function vehicleStatusKey(status) {
    var label = vehicleStatusLabel(status);
    return { '在线': 'online', '离线': 'offline', '休眠': 'sleep', '充电': 'charging' }[label] || '';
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
  function locateButton(vehicle) {
    if (!vehicle.network) return '';
    var label = vehicleLabel(vehicle);
    return '<button type="button" class="vehicle-locate" data-vehicle-locate="' + esc(vehicle.network) + '" data-locate-label="' + esc(label) + '" title="查看 ' + esc(label) + ' 实时位置" aria-label="查看 ' + esc(label) + ' 实时位置">' + ICON.locate + '</button>';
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
  // 任务状态筛选：只判断车辆在当前工作类型下是否有对应状态的周期/即时工作。
  function matchesStatus(vehicle, key) {
    var eligibleTasks = state.workType === 'dynamic' ? [] : vehicle.tasks;
    var eligibleOrders = state.workType === 'plan' ? [] : vehicle.dynamicOrders;
    var active = eligibleTasks.some(function(t){return taskKind(t)!=='done';}) || eligibleOrders.some(function(o){return dynamicKind(o)!=='done';});
    if (key === 'all') return active;
    if (key === 'done') return eligibleTasks.some(function(t){return taskKind(t)==='done';}) || eligibleOrders.some(function(o){return dynamicKind(o)==='done';});
    if (key === 'running' || key === 'overdue') return eligibleTasks.some(function(t){return taskKind(t)===key;}) || eligibleOrders.some(function(o){return dynamicKind(o)===key;});
    return false;
  }
  // 三个独立筛选维度取交集：任务状态、距离、车辆状态。
  function matchesFilter(vehicle, key) {
    if (!matchesStatus(vehicle, key)) return false;
    if (state.distance && vehicle.band !== state.distance) return false;
    if (state.vehicleStatus && vehicle.vehicleStatusKey !== state.vehicleStatus) return false;
    return true;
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
    var params = new URLSearchParams(location.search);
    var type = params.get('workType');
    if (['all','plan','dynamic'].includes(type)) state.workType = type;
    // 兼容旧链接：filter 同时承载过任务状态与距离段。
    var legacy = params.get('filter') || '';
    if (legacy && STATUS_LABELS[legacy]) state.filter = legacy;
    else if (legacy && DISTANCE_LABELS[legacy]) state.distance = legacy;
    var status = params.get('status');
    if (status && STATUS_LABELS[status]) state.filter = status;
    var distance = params.get('distance');
    if (distance && DISTANCE_LABELS[distance]) state.distance = distance;
    var vehicleStatus = params.get('vehicleStatus');
    if (vehicleStatus && VEHICLE_STATUS_KEYS[vehicleStatus]) state.vehicleStatus = vehicleStatus;
  }
  function backUrlWithFilter() {
    var url = new URL(location.href);
    url.searchParams.delete('restore');
    url.searchParams.delete('filter');
    url.searchParams.delete('station');
    if (state.filter === 'all') url.searchParams.delete('status');
    else url.searchParams.set('status', state.filter);
    if (state.distance) url.searchParams.set('distance', state.distance);
    else url.searchParams.delete('distance');
    if (state.vehicleStatus) url.searchParams.set('vehicleStatus', state.vehicleStatus);
    else url.searchParams.delete('vehicleStatus');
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
      '<div class="task-top"><span class="work-type-tag plan">周期运维</span><span class="task-title" title="' + esc(t.plan) + '">' + esc(t.plan) + '</span><span class="tag ' + esc(t.status) + '">' + esc(t.statusText) + '</span></div>' +
      '<div class="task-bottom"><span class="task-meta-inline' + (t.status === 'overdue' ? ' late' : '') + '">' + meta.join(' · ') + '</span><span class="task-right">' + issueHtml + '<span class="task-action ' + actionClass + '">' + action + '</span></span></div>' +
      '</a>';
  }
  function dynamicOrderRow(order) {
    var kind = dynamicKind(order), action = kind === 'done' || (order.ownerId && order.ownerId !== api.actor.id) ? '查看' : (order.ownerId && order.ownerId === api.actor.id ? '继续' : '开始');
    var actionClass = kind === 'done' ? 'view' : (kind === 'running' ? 'continue' : '');
    var name = api.dynamicActionName(order);
    var desc = order.description || '未填写问题描述';
    // 已完成卡片的第三行展示实际完成时间，其余状态仍展示截止时间。
    var timeText = kind === 'done'
      ? (order.completedAt ? '完成 ' + api.shortDeadline(order.completedAt) : '')
      : (order.deadline ? '截止 ' + api.shortDeadline(order.deadline) : '');
    return '<a class="today-dynamic-order" href="maintenance-dynamic-order-detail.html?id=' + encodeURIComponent(order.id) + '&role=' + encodeURIComponent(role) + '&from=today" data-dynamic-order>' +
      '<div class="dynamic-order-top"><span class="work-type-tag dynamic">即时运维</span><span class="dynamic-order-title" title="' + esc(name) + '">' + esc(name) + '</span><span class="tag ' + esc(order.status) + '">' + esc(dynamicLabel(order)) + '</span></div>' +
      '<div class="dynamic-order-bottom">' + (api.dynamicTypeTag ? api.dynamicTypeTag(order) : '') + '<span class="dynamic-order-desc" title="' + esc(desc) + '">' + esc(desc) + '</span>' + (timeText ? '<span class="dynamic-order-due' + (kind === 'overdue' ? ' late' : '') + '">' + esc(timeText) + '</span>' : '') + '<span class="dynamic-order-action ' + actionClass + '">' + action + '</span></div>' +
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
    var locate = locateButton(vehicle);
    var expanded = !!state.expanded[vehicle.key];
    // 周期运维与即时运维合并为统一列表，按工作优先级排序，默认展示前2条。
    var shownItems = expanded ? workItems : workItems.slice(0, 2);
    var hiddenCount = workItems.length - shownItems.length;
    var more = workItems.length > 2 ? '<button type="button" class="more-tasks" data-expand-tasks="' + esc(vehicle.key) + '" aria-expanded="' + expanded + '"><span>' + (expanded ? '收起其他工作' : '另有 ' + hiddenCount + ' 项工作') + '</span><span class="more-chevron' + (expanded ? ' up' : '') + '">' + ICON.chevron + '</span></button>' : '';
    return '<article class="today-vehicle" data-group="' + band + '">' +
      '<div class="vehicle-head"><span class="vehicle-plate" title="' + esc(identity) + '">' + esc(identity) + '</span><span class="vehicle-head-right">' + distanceHtml(info) + locate + '</span></div>' +
      (locationLine ? '<div class="vehicle-location-line">' + locationLine + '</div>' : '') +
      (state.filter === 'done' ? '' : preparationLine(vehicle, tasks)) +
      '<div class="vehicle-tasks">' + shownItems.map(function (item) { return item.kind === 'dynamic' ? dynamicOrderRow(item.item) : taskRow(item.item); }).join('') + more + '</div>' +
      '</article>';
  }
  function build() {
    var today = todayKey();
    var tasks = api.all().filter(inToday).filter(isMine);
    var dynamicOrders = [], dynamicActive = [], dynamicError = false;
    try {
      dynamicOrders = api.dynamicAll ? api.dynamicAll().filter(function (order) {
        if (['invalid', 'cancelled', 'transferred', 'terminated'].indexOf(order.status) > -1) return false;
        // 已完成仅纳入本人今日完成的任务；未完成沿用项目全量口径。
        if (['completed', 'late-completed'].indexOf(order.status) > -1) return isMyDynamicDone(order);
        return true;
      }) : [];
      dynamicActive = dynamicOrders.filter(function (order) { return dynamicKind(order) !== 'done'; });
    }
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
      v.vehicleStatusKey = vehicleStatusKey(v.info.status);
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
    // 计数口径：任务状态按当前工作类型统计；距离与车辆状态在任务状态下统计，组内不叠加另一组条件。
    var counts = { all: 0, near: 0, mid: 0, far: 0, remote: 0, unknown: 0, running: 0, overdue: 0, done: 0, vehicleStatus: { online: 0, offline: 0, sleep: 0, charging: 0 } };
    vehicles.forEach(function (v) {
      if (matchesStatus(v, 'done')) counts.done++;
      if (!matchesStatus(v, 'all')) return;
      counts.all++;
      counts[v.band]++;
      if (v.vehicleStatusKey) counts.vehicleStatus[v.vehicleStatusKey]++;
      if (matchesStatus(v,'running')) counts.running++;
      if (matchesStatus(v,'overdue')) counts.overdue++;
    });
    var doneTasks = tasks.filter(function (t) { return taskKind(t) === 'done'; }).sort(function (a, b) { return String(b.completedAt || '').localeCompare(String(a.completedAt || '')); });
    var completedVehicles = vehicles.filter(function (v) {
      return v.tasks.length > 0 && v.tasks.every(function (t) { return taskKind(t) === 'done'; });
    }).length;
    var pendingTasks = tasks.filter(function (t) { return taskKind(t) !== 'done'; }).length;
    // 全部工作合计口径：周期运维与即时运维合并统计任务与车辆完成情况。
    var dynamicDoneCount = dynamicOrders.filter(function (o) { return dynamicKind(o) === 'done'; }).length;
    // 即时运维 Tab 统计：任务与车辆均按本人完成数/当前范围总数展示。
    var dynamicVehicles = vehicles.filter(function (v) { return v.dynamicOrders.length > 0; });
    var dynamicVehicleCount = dynamicVehicles.length;
    var dynamicCompletedVehicles = dynamicVehicles.filter(function (v) {
      return v.dynamicOrders.every(function (o) { return dynamicKind(o) === 'done'; });
    }).length;
    var totalWorkTasks = tasks.length + dynamicOrders.length;
    var doneWorkTasks = doneTasks.length + dynamicDoneCount;
    var totalVehicles = vehicles.length;
    var completedVehiclesAll = vehicles.filter(function (v) {
      return (v.tasks.length + v.dynamicOrders.length) > 0 &&
        v.tasks.every(function (t) { return taskKind(t) === 'done'; }) &&
        v.dynamicOrders.every(function (o) { return dynamicKind(o) === 'done'; });
    }).length;
    return { today: today, tasks: tasks, dynamicOrders: dynamicOrders, dynamicActive: dynamicActive, dynamicError: dynamicError, vehicles: vehicles, planVehicleCount: vehicles.filter(function(v){return v.tasks.length;}).length, counts: counts, doneTasks: doneTasks, completedVehicles: completedVehicles, pendingTasks: pendingTasks, workCount: pendingTasks + dynamicActive.length, dynamicDoneCount: dynamicDoneCount, dynamicVehicleCount: dynamicVehicleCount, dynamicCompletedVehicles: dynamicCompletedVehicles, totalWorkTasks: totalWorkTasks, doneWorkTasks: doneWorkTasks, totalVehicles: totalVehicles, completedVehiclesAll: completedVehiclesAll };
  }
  function renderHero(data) {
    var running = data.tasks.filter(function (t) { return t.status === 'running'; }).length;
    var overdue = data.tasks.filter(function (t) { return t.status === 'overdue'; }).length;
    var dynTotal = data.dynamicActive.length;
    var dynRunning = data.dynamicActive.filter(function (o) { return o.status === 'running'; }).length;
    var dynOverdue = data.dynamicActive.filter(function (o) { return o.status === 'overdue'; }).length;
    var dynDone = data.dynamicDoneCount;
    var dynamicUnavailable = !!data.dynamicError;
    var pendingActive = state.filter === 'all';
    var runningActive = state.filter === 'running';
    var overdueActive = state.filter === 'overdue';
    var doneActive = state.filter === 'done';
    var tab = function (key, label) {
      return '<button type="button" class="hero-tab' + (state.workType === key ? ' active' : '') + '" role="tab" aria-selected="' + (state.workType === key) + '" data-work-type="' + key + '">' + label + '</button>';
    };
    var tabs = '<div class="hero-tabs" role="tablist" aria-label="工作类型">' + tab('all', '全部工作') + tab('plan', '周期运维') + tab('dynamic', '即时运维') + '</div>';
    var progressHtml = function (done, total, vehiclesDone, vehiclesTotal, label) {
      return '<div class="hero-progress" aria-label="' + label + '">' +
        '<div class="progress-item"><span class="progress-label">任务数</span><strong><b>' + done + '</b><em>/' + total + ' 项</em></strong></div>' +
        '<div class="progress-item"><span class="progress-label">车辆数</span><strong><b>' + vehiclesDone + '</b><em>/' + vehiclesTotal + ' 辆</em></strong></div>' +
        '</div>';
    };
    // 全部工作合计统计：任务与车辆均包含周期运维和即时运维两部分。
    var allProgress = progressHtml(data.doneWorkTasks, data.totalWorkTasks, data.completedVehiclesAll, data.totalVehicles, '全部工作完成进度');
    var allStatuses = '<div class="hero-statuses" aria-label="全部工作状态筛选">' +
      '<button type="button" class="hero-status' + (pendingActive ? ' active' : '') + '" data-hero-filter="all" aria-pressed="' + pendingActive + '" aria-label="查看全部未完成工作，共 ' + (data.pendingTasks + dynTotal) + ' 项"><strong>' + (data.pendingTasks + dynTotal) + '<small>项</small></strong><span>待处理</span></button>' +
      '<button type="button" class="hero-status' + (runningActive ? ' active' : '') + '" data-hero-filter="running" aria-pressed="' + runningActive + '" aria-label="按进行中工作筛选车辆，共 ' + (running + dynRunning) + ' 项"><strong>' + (running + dynRunning) + '<small>项</small></strong><span>进行中</span></button>' +
      '<button type="button" class="hero-status' + (overdueActive ? ' active' : '') + (overdue + dynOverdue ? ' alert' : '') + '" data-hero-filter="overdue" aria-pressed="' + overdueActive + '" aria-label="按已逾期工作筛选车辆，共 ' + (overdue + dynOverdue) + ' 项"><strong>' + (overdue + dynOverdue) + '<small>项</small></strong><span>已逾期</span></button>' +
      '<button type="button" class="hero-status' + (doneActive ? ' active' : '') + '" data-hero-filter="done" aria-pressed="' + doneActive + '" aria-label="查看本人今日已完成工作，共 ' + (data.doneTasks.length + dynDone) + ' 项"><strong>' + (data.doneTasks.length + dynDone) + '<small>项</small></strong><span>已完成</span></button>' +
      '</div>';
    var planProgress = progressHtml(data.doneTasks.length, data.tasks.length, data.completedVehicles, data.planVehicleCount, '周期运维完成进度');
    var planStatuses = '<div class="hero-statuses" aria-label="计划任务状态筛选">' +
      '<button type="button" class="hero-status' + (pendingActive ? ' active' : '') + '" data-hero-filter="all" aria-pressed="' + pendingActive + '" aria-label="查看待处理任务，共 ' + data.pendingTasks + ' 项任务"><strong>' + data.pendingTasks + '<small>项</small></strong><span>待处理</span></button>' +
      '<button type="button" class="hero-status' + (runningActive ? ' active' : '') + '" data-hero-filter="running" aria-pressed="' + runningActive + '" aria-label="按进行中任务筛选车辆，共 ' + running + ' 项进行中任务"><strong>' + running + '<small>项</small></strong><span>进行中</span></button>' +
      '<button type="button" class="hero-status' + (overdueActive ? ' active' : '') + (overdue ? ' alert' : '') + '" data-hero-filter="overdue" aria-pressed="' + overdueActive + '" aria-label="按已逾期任务筛选车辆，共 ' + overdue + ' 项逾期任务"><strong>' + overdue + '<small>项</small></strong><span>已逾期</span></button>' +
      '<button type="button" class="hero-status' + (doneActive ? ' active' : '') + '" data-hero-filter="done" aria-pressed="' + doneActive + '" aria-label="查看今日已完成任务，共 ' + data.doneTasks.length + ' 项任务"><strong>' + data.doneTasks.length + '<small>项</small></strong><span>已完成</span></button>' +
      '</div>';
    // 即时运维统计栏与全部工作、周期运维保持同一结构：任务数、车辆数均展示完成数/总数。
    var dynamicProgress = dynamicUnavailable
      ? '<div class="hero-progress" aria-label="即时运维完成进度">' +
        '<div class="progress-item"><span class="progress-label">任务数</span><strong><b>—</b></strong></div>' +
        '<div class="progress-item"><span class="progress-label">车辆数</span><strong><b>—</b></strong></div>' +
        '</div>'
      : progressHtml(dynDone, dynTotal + dynDone, data.dynamicCompletedVehicles, data.dynamicVehicleCount, '即时运维完成进度');
    var body;
    if (state.workType === 'dynamic') {
      body = dynamicProgress +
        '<div class="hero-statuses" aria-label="即时任务状态筛选">' +
        '<button type="button" class="hero-status' + (pendingActive ? ' active' : '') + '" data-hero-filter="all" aria-pressed="' + pendingActive + '" aria-label="查看全部即时任务，共 ' + dynTotal + ' 项"><strong>' + (dynamicUnavailable ? '—' : dynTotal) + '<small>项</small></strong><span>待处理</span></button>' +
        '<button type="button" class="hero-status' + (runningActive ? ' active' : '') + '" data-hero-filter="running" aria-pressed="' + runningActive + '" aria-label="按进行中筛选即时任务，共 ' + dynRunning + ' 项"><strong>' + (dynamicUnavailable ? '—' : dynRunning) + '<small>项</small></strong><span>进行中</span></button>' +
        '<button type="button" class="hero-status' + (overdueActive ? ' active' : '') + (dynOverdue ? ' alert' : '') + '" data-hero-filter="overdue" aria-pressed="' + overdueActive + '" aria-label="按已逾期筛选即时任务，共 ' + dynOverdue + ' 项"><strong>' + (dynamicUnavailable ? '—' : dynOverdue) + '<small>项</small></strong><span>已逾期</span></button>' +
        '<button type="button" class="hero-status' + (doneActive ? ' active' : '') + '" data-hero-filter="done" aria-pressed="' + doneActive + '" aria-label="查看本人今日已完成即时任务，共 ' + dynDone + ' 项"><strong>' + (dynamicUnavailable ? '—' : dynDone) + '<small>项</small></strong><span>已完成</span></button>' +
        '</div>';
    } else if (state.workType === 'plan') {
      body = planProgress + planStatuses;
    } else {
      body = allProgress + allStatuses;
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
    el.innerHTML = '<button type="button" class="today-material-entry" data-today-materials aria-haspopup="page" aria-label="作业准备' + scopeText + '，共 ' + summary.count + ' 项物料"><span class="today-material-icon">' + ICON.box + '</span><span class="today-material-label">作业准备</span><span class="today-material-count" aria-hidden="true">' + summary.count + '</span></button>';
  }
  function vehicleStatusLabelByKey(key) {
    var item = VEHICLE_STATUS_FILTERS.filter(function (f) { return f.key === key; })[0];
    return item ? item.label : '';
  }
  function scopeLabel() {
    var labels = [];
    if (state.distance) labels.push(DISTANCE_LABELS[state.distance]);
    if (state.vehicleStatus) labels.push(vehicleStatusLabelByKey(state.vehicleStatus));
    if (state.filter !== 'all') labels.push(STATUS_LABELS[state.filter]);
    return labels.length ? '，当前筛选' + labels.join(' · ') : '';
  }
  function syncQuick(hasVehicles) {
    var bar = document.getElementById('todayActions');
    if (!bar) return;
    var hasMaterials = !!document.querySelector('#todayMaterials [data-today-materials]');
    bar.hidden = !hasVehicles;
    bar.classList.toggle('single', !hasMaterials);
  }
  function filterTagHtml(attr, label, count, extraClass) {
    return '<button type="button" class="today-filter-tag' + (extraClass ? ' ' + extraClass : '') + '" ' + attr + ' aria-pressed="true" aria-label="清除' + esc(label) + '筛选"><span>' + esc(label) + (count != null ? ' · ' + count + '辆' : '') + '</span><span class="today-filter-x" aria-hidden="true">×</span></button>';
  }
  function renderFilters(data) {
    var activeTask = ['running', 'overdue', 'done'].indexOf(state.filter) > -1 ? STATUS_LABELS[state.filter] : '';
    var html = '';
    var chips = [];
    if (activeTask) {
      // 全部工作下筛选标签的任务数同时统计周期运维与即时运维；其余 Tab 按各自数据统计。
      var planTasks = state.workType === 'dynamic' ? [] : data.vehicles.reduce(function (list, v) { return list.concat(v.tasks); }, []);
      var dynamicOrders = state.workType === 'plan' ? [] : data.vehicles.reduce(function (list, v) { return list.concat(v.dynamicOrders); }, []);
      var taskCount = planTasks.filter(function (t) { return taskKind(t) === state.filter; }).length +
        dynamicOrders.filter(function (o) { return dynamicKind(o) === state.filter; }).length;
      chips.push('<button type="button" class="today-filter-tag task" data-clear-task-filter aria-pressed="true" aria-label="清除' + activeTask + '筛选，当前 ' + taskCount + ' 项，涉及 ' + data.counts[state.filter] + ' 辆车"><span>' + activeTask + ' ' + taskCount + '项 · ' + data.counts[state.filter] + '辆</span><span class="today-filter-x" aria-hidden="true">×</span></button>');
    }
    if (state.distance) chips.push(filterTagHtml('data-clear-distance', DISTANCE_LABELS[state.distance], data.counts[state.distance]));
    if (state.vehicleStatus) chips.push(filterTagHtml('data-clear-vehicle-status', vehicleStatusLabelByKey(state.vehicleStatus), data.counts.vehicleStatus[state.vehicleStatus]));
    html += '<button type="button" class="today-filter-trigger' + (chips.length ? ' active' : '') + '" data-filter-open aria-haspopup="dialog" aria-expanded="false" aria-controls="filterSheet" aria-label="打开筛选，已选 ' + chips.length + ' 个条件"><span class="today-filter-trigger-icon">' + ICON.filter + '</span><span>筛选</span>' + (chips.length ? '<b class="today-filter-badge">' + chips.length + '</b>' : '') + '</button>';
    if (chips.length) html += '<div class="today-filter-tags" aria-label="已选筛选条件，可点击取消">' + chips.join('') + '</div>';
    document.getElementById('todayFilters').innerHTML = html;
  }
  function filterGroupHtml(title, key, options, current) {
    return '<div class="filter-group"><span>' + esc(title) + '</span><div class="filter-options">' + options.map(function (option) {
      var active = String(option.value) === String(current);
      return '<button type="button" class="filter-option' + (active ? ' active' : '') + '" data-filter-key="' + esc(key) + '" data-filter-value="' + esc(option.value) + '" aria-pressed="' + active + '">' + esc(option.label) + (option.count != null ? '<span class="filter-option-count">' + option.count + '</span>' : '') + '</button>';
    }).join('') + '</div></div>';
  }
  function renderFilterSheet(data) {
    var body = document.getElementById('filterSheetBody');
    if (!body) return;
    var counts = data && data.counts ? data.counts : { distance: {}, vehicleStatus: {} };
    var distanceOptions = [{ value: '', label: '不限距离' }].concat(FILTERS.map(function (f) {
      return { value: f.key, label: f.label, count: counts[f.key] };
    }));
    var statusOptions = [{ value: '', label: '全部状态' }].concat(VEHICLE_STATUS_FILTERS.map(function (f) {
      return { value: f.key, label: f.label, count: counts.vehicleStatus ? counts.vehicleStatus[f.key] : 0 };
    }));
    body.innerHTML = filterGroupHtml('距离', 'distance', distanceOptions, filterDraft.distance) +
      filterGroupHtml('车辆状态', 'vehicleStatus', statusOptions, filterDraft.vehicleStatus);
  }
  function closeFilterSheet() {
    var sheet = document.getElementById('filterSheet');
    if (!sheet) return;
    sheet.hidden = true;
    var trigger = document.querySelector('[data-filter-open]');
    if (trigger) { trigger.setAttribute('aria-expanded', 'false'); trigger.focus({ preventScroll: true }); }
    document.body.classList.remove('filter-sheet-open');
  }
  function openFilterSheet() {
    var sheet = document.getElementById('filterSheet');
    if (!sheet) return;
    filterDraft.distance = state.distance;
    filterDraft.vehicleStatus = state.vehicleStatus;
    renderFilterSheet(lastData);
    sheet.hidden = false;
    document.body.classList.add('filter-sheet-open');
    var trigger = document.querySelector('[data-filter-open]');
    if (trigger) trigger.setAttribute('aria-expanded', 'true');
    (sheet.querySelector('.filter-option.active') || sheet.querySelector('.filter-sheet-close')).focus();
  }
  function renderContent(data) {
    var list = data.vehicles.filter(function (v) { return matchesFilter(v, state.filter); });
    document.getElementById('todayResultCount').textContent = '筛选结果：' + list.length + '辆';
    var content = document.getElementById('todayContent');
    if (!data.tasks.length && !data.dynamicOrders.length) {
      content.innerHTML = '<div class="today-empty">' + ICON.empty + '<strong>今日暂无维护工作</strong><p>当前项目没有待处理的周期运维任务或即时运维任务</p><div class="today-empty-actions"><button type="button" class="task-action" data-scan-vehicle>扫码找任务</button></div></div>';
      return;
    }
    if (!list.length) {
      var taskLabel = ['running', 'overdue', 'done'].indexOf(state.filter) > -1 ? STATUS_LABELS[state.filter] : '';
      var dynamicEmpty = state.workType === 'dynamic';
      var title = state.filter === 'done' ? '今日暂无已完成任务' : state.filter === 'all' ? (dynamicEmpty ? '当前没有未完成的即时任务' : '今日待处理任务已完成') : taskLabel ? '没有' + taskLabel + '的车辆' : '没有符合筛选的车辆';
      var desc = state.filter === 'all' ? (dynamicEmpty ? '可切换全部工作查看周期运维任务' : '可查看下方今日已完成记录') : (dynamicEmpty && state.filter === 'done') ? '可清除筛选查看未完成即时任务' : taskLabel ? '可清除筛选查看全部待处理车辆' : '切换其他条件查看今日任务';
      var hasFilter = !!state.distance || !!state.vehicleStatus || state.filter !== 'all';
      if (state.distance || state.vehicleStatus) { title = '当前筛选条件下暂无车辆'; desc = '可调整距离或车辆状态条件查看其他车辆'; }
      content.innerHTML = '<div class="today-empty">' + ICON.empty + '<strong>' + title + '</strong><p>' + desc + '</p>' + (hasFilter ? '<div class="today-empty-actions"><button type="button" class="task-action view" data-clear-filters>清除筛选</button></div>' : '') + '</div>';
      return;
    }
    content.innerHTML = list.map(function (v) { return vehicleCard(v, v.info, v.band); }).join('');
  }
  function renderDone(data) {
    var section = document.getElementById('todayDone');
    var doneTasks = data.doneTasks.filter(function (t) { return data.vehicles.some(function (v) { return v.tasks.some(function (item) { return item.id === t.id; }); }); });
    if (state.workType === 'dynamic' || state.filter !== 'all' || !doneTasks.length) { section.hidden = true; return; }
    section.hidden = false;
    section.classList.toggle('open', state.doneOpen);
    section.innerHTML = '<button type="button" class="done-toggle" data-toggle-done aria-expanded="' + state.doneOpen + '"><span>今日已完成<small>' + doneTasks.length + ' 项</small></span><span class="done-chevron">' + ICON.chevron + '</span></button>' +
      (state.doneOpen ? '<div class="done-list">' + doneTasks.map(function (t) {
        var vehicleLabelText = vehicleName(t);
        return '<a class="done-task" href="' + esc(api.detailUrl(t.id)) + '&from=today"><div class="done-main"><strong>' + esc((vehicleLabelText ? vehicleLabelText + ' · ' : '') + t.plan) + '</strong><span>完成时间 ' + esc(t.completedAt || '—') + '</span></div><span class="tag ' + esc(t.status) + '">' + esc(t.statusText) + '</span></a>';
      }).join('') + '</div>' : '');
  }
  // 全局车辆地图数据：与当前列表筛选同源，仅补充地图所需的坐标、状态与任务摘要。
  function mapItems(data) {
    if (!data) return [];
    return scopedVehicles(data).map(function (v) {
      var status = v.info && v.info.status;
      var record = v.network && loc && typeof loc.getVehicle === 'function' ? loc.getVehicle(v.network) : null;
      var doneScope = state.filter === 'done';
      // 已完成筛选下展示该车今日已完成任务，其余筛选展示待办工作；按工作类型与车辆卡片保持同一口径。
      var planWorks = state.workType === 'dynamic' ? [] : v.tasks.filter(function (t) { return doneScope ? taskKind(t) === 'done' : taskKind(t) !== 'done'; }).map(function (t) {
        var kind = taskKind(t);
        return { kind: kind, type: 'plan', title: t.plan || '维护任务', statusText: t.statusText || '', late: kind === 'overdue' };
      });
      var dynamicWorks = state.workType === 'plan' ? [] : v.dynamicOrders.filter(function (o) { return doneScope ? dynamicKind(o) === 'done' : dynamicKind(o) !== 'done'; }).map(function (o) {
        var kind = dynamicKind(o);
        return { kind: kind, type: 'dynamic', title: api.dynamicActionName(o), statusText: dynamicLabel(o), late: kind === 'overdue' };
      });
      var works = planWorks.concat(dynamicWorks).sort(function (a, b) { return (KIND_ORDER[a.kind] || 0) - (KIND_ORDER[b.kind] || 0); });
      var statusLabel = status ? vehicleStatusLabel(status) : '';
      // 「今日任务」角标与车辆实时位置弹窗同口径：今日周期运维任务 + 该车今日有效即时任务。
      var taskCount = v.tasks.length + v.dynamicOrders.length;
      try {
        if (api.dynamicForVehicle && v.network) {
          taskCount = v.tasks.length + api.dynamicForVehicle(v.network, v.plate || '').filter(function (o) {
            if (!o || ['invalid', 'cancelled'].indexOf(o.status) > -1) return false;
            return ['completed', 'late-completed'].indexOf(o.status) === -1 || String(o.completedAt || '').slice(0, 10) === data.today;
          }).length;
        }
      } catch (e) {}
      return {
        key: v.key,
        network: v.network || '',
        plate: v.plate || '',
        label: vehicleName(v) || '车辆',
        projectId: project.id,
        lat: record ? record.lat : null,
        lng: record ? record.lng : null,
        located: !!(status && status.displayLocated && record),
        statusLabel: statusLabel,
        statusClass: MAP_STATUS_CLASS[statusLabel] || 'unknown',
        offline: !!(status && status.onlineStatus === 'offline'),
        distance: status && status.distance != null ? status.distance : null,
        lastLocatedAt: status && status.lastLocatedAt ? status.lastLocatedAt : '',
        pending: doneScope ? 0 : works.length,
        overdue: doneScope ? 0 : works.filter(function (work) { return work.kind === 'overdue'; }).length,
        taskCount: taskCount
      };
    });
  }
  function openMapTask(item) {
    saveReturnState();
    var back = new URL(location.href);
    back.searchParams.set('restore', '1');
    var url = 'maintenance-vehicle-tasks.html?from=today&network=' + encodeURIComponent(item.network || '') +
      '&role=' + encodeURIComponent(role) + (item.plate ? '&plate=' + encodeURIComponent(item.plate) : '') +
      '&returnUrl=' + encodeURIComponent(back.href);
    if (state.workType === 'dynamic') url += '&workType=dynamic';
    location.href = url;
  }
  function mapOpts() {
    return {
      role: role,
      getFilters: function () { return { workType: state.workType, status: state.filter, distance: state.distance, vehicleStatus: state.vehicleStatus }; },
      // 地图与列表共用同一筛选状态，筛选后列表和地图同步重算。
      applyFilter: function (patch) {
        if (!patch) return;
        if (patch.workType !== undefined) { state.workType = patch.workType; state.filter = 'all'; state.distance = ''; state.vehicleStatus = ''; }
        if (patch.status !== undefined) state.filter = patch.status;
        if (patch.distance !== undefined) state.distance = patch.distance;
        if (patch.vehicleStatus !== undefined) state.vehicleStatus = patch.vehicleStatus;
        render();
      },
      onOpenTasks: openMapTask,
      onClose: function () {
        state.mapOpen = false;
        var entry = document.getElementById('todayMapEntry');
        if (entry) entry.setAttribute('aria-pressed', 'false');
        if (mapReturnScroll != null) {
          var y = mapReturnScroll;
          requestAnimationFrame(function () { window.scrollTo(0, y); });
        }
        mapReturnScroll = null;
        render();
      }
    };
  }
  function openMap(selectedKey) {
    if (!window.MaintenanceTodayMap) { toast('地图组件加载失败'); return; }
    if (!lastData) return;
    state.mapOpen = true;
    mapReturnScroll = window.scrollY;
    var entry = document.getElementById('todayMapEntry');
    if (entry) entry.setAttribute('aria-pressed', 'true');
    window.MaintenanceTodayMap.open(mapItems(lastData), Object.assign(mapOpts(), { selected: selectedKey || '' }));
  }
  function render() {
    if (!api || !api.all) return;
    var data;
    try { data = build(); } catch (e) { toast(e.message); return; }
    if (data.dynamicError && !dynamicErrorNotified) { dynamicErrorNotified = true; toast('即时任务加载失败，请刷新重试'); }
    else if (!data.dynamicError) dynamicErrorNotified = false;
    lastData = data;
    renderHero(data);
    renderMaterials(data);
    syncQuick(data.vehicles.length > 0);
    renderFilters(data);
    if (!document.getElementById('filterSheet') || document.getElementById('filterSheet').hidden === false) renderFilterSheet(data);
    renderContent(data);
    renderDone(data);
    var mapEntry = document.getElementById('todayMapEntry');
    if (mapEntry) mapEntry.hidden = !(data.vehicles.length > 0 && window.MaintenanceTodayMap);
    if (state.mapOpen && window.MaintenanceTodayMap) window.MaintenanceTodayMap.sync(mapItems(data), mapOpts());
    if (new URLSearchParams(location.search).get('restore') !== '1') history.replaceState(null, '', backUrlWithFilter());
    requestAnimationFrame(centerActiveFilter);
  }
  function centerActiveFilter() {
    // 已选条件标签横向滚动，新增标签后保持当前位置，避免跳回起点。
    var tags = document.querySelector('.today-filter-tags');
    if (tags && tags.scrollLeft > tags.scrollWidth) tags.scrollLeft = 0;
  }
  function saveReturnState() {
    try {
      var mapSelected = window.MaintenanceTodayMap && typeof window.MaintenanceTodayMap.selected === 'function' ? window.MaintenanceTodayMap.selected() : '';
      sessionStorage.setItem('kuwash-today-return-' + project.id + '-' + role, JSON.stringify({ filter: state.filter, distance: state.distance, vehicleStatus: state.vehicleStatus, workType: state.workType, expanded: state.expanded, doneOpen: state.doneOpen, scrollY: window.scrollY, view: state.mapOpen ? 'map' : 'list', mapSelected: mapSelected }));
    } catch (e) {}
  }
  function restoreReturnState() {
    if (new URLSearchParams(location.search).get('restore') !== '1' && !/\/maintenance-(task-detail|dynamic-order-detail|materials)\.html(?:\?|$)/.test(document.referrer)) return;
    try {
      var key = 'kuwash-today-return-' + project.id + '-' + role;
      var saved = JSON.parse(sessionStorage.getItem(key) || 'null');
      sessionStorage.removeItem(key);
      if (!saved) return;
      state.workType = saved.workType || state.workType;
      state.filter = STATUS_LABELS[saved.filter] ? saved.filter : 'all';
      state.distance = DISTANCE_LABELS[saved.distance] ? saved.distance : (DISTANCE_LABELS[saved.filter] ? saved.filter : '');
      state.vehicleStatus = VEHICLE_STATUS_KEYS[saved.vehicleStatus] ? saved.vehicleStatus : '';
      state.expanded = saved.expanded || {};
      state.doneOpen = !!saved.doneOpen;
      history.replaceState(null, '', backUrlWithFilter());
      render();
      // 从车辆今日任务页返回时恢复地图模式、选中车辆和筛选。
      if (saved.view === 'map') openMap(saved.mapSelected || '');
      else requestAnimationFrame(function () { window.scrollTo(0, saved.scrollY || 0); });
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
      if (e.target.closest('a.today-task, a.done-task, #locationTasks')) saveReturnState();
    }, true);
    var mapEntry = document.getElementById('todayMapEntry');
    if (mapEntry) mapEntry.addEventListener('click', function () { openMap(''); });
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
      if (state.filter !== 'all' || state.distance || state.vehicleStatus) {
        url += '&vehicles=' + encodeURIComponent(state.materialKeys.join(',')) + '&scopeLabel=' + encodeURIComponent(scopeLabel().replace(/^，当前筛选/, ''));
      }
      location.href = url;
    });
    document.getElementById('todayHero').addEventListener('click', function (e) {
      var tab = e.target.closest('[data-work-type]');
      if (tab) { state.workType = tab.dataset.workType; state.filter = 'all'; state.distance = ''; state.vehicleStatus = ''; render(); return; }
      var button = e.target.closest('[data-hero-filter]');
      if (!button) return;
      var key = button.dataset.heroFilter;
      // 状态筛选停留在当前工作类型；全部工作下同时筛选周期运维与即时运维。
      state.filter = state.filter === key ? 'all' : key;
      render();
    });
    document.getElementById('todayFilters').addEventListener('click', function (e) {
      if (e.target.closest('[data-filter-open]')) { openFilterSheet(); return; }
      if (e.target.closest('[data-clear-task-filter]')) { state.filter = 'all'; render(); return; }
      if (e.target.closest('[data-clear-distance]')) { state.distance = ''; render(); return; }
      if (e.target.closest('[data-clear-vehicle-status]')) { state.vehicleStatus = ''; render(); return; }
    });
    document.addEventListener('keydown', function (e) {
      var sheet = document.getElementById('filterSheet');
      if (!sheet || sheet.hidden) return;
      if (e.key === 'Escape') { closeFilterSheet(); return; }
      if (e.key !== 'Tab') return;
      var buttons = sheet.querySelectorAll('.filter-sheet button');
      var first = buttons[0], last = buttons[buttons.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    });
    var filterSheet = document.getElementById('filterSheet');
    if (filterSheet) filterSheet.addEventListener('click', function (e) {
      if (e.target.closest('[data-filter-close]')) { closeFilterSheet(); return; }
      if (e.target.closest('[data-filter-reset]')) { filterDraft.distance = ''; filterDraft.vehicleStatus = ''; renderFilterSheet(lastData); return; }
      if (e.target.closest('[data-filter-done]')) {
        state.distance = filterDraft.distance;
        state.vehicleStatus = filterDraft.vehicleStatus;
        closeFilterSheet();
        render();
        return;
      }
      var option = e.target.closest('[data-filter-key]');
      if (!option) return;
      var key = option.dataset.filterKey;
      var value = option.dataset.filterValue || '';
      if (key === 'distance') filterDraft.distance = value;
      else if (key === 'vehicleStatus') filterDraft.vehicleStatus = value;
      renderFilterSheet(lastData);
      var next = filterSheet.querySelector('[data-filter-key="' + key + '"][data-filter-value="' + value + '"]');
      if (next) next.focus({ preventScroll: true });
    });
    document.getElementById('todayDone').addEventListener('click', function (e) {
      if (!e.target.closest('[data-toggle-done]')) return;
      state.doneOpen = !state.doneOpen;
      render();
    });
    document.getElementById('todayContent').addEventListener('click', function (e) {
      if (e.target.closest('[data-clear-filters]')) { state.filter = 'all'; state.distance = ''; state.vehicleStatus = ''; render(); return; }
      var locateTrigger = e.target.closest('[data-vehicle-locate]');
      if (locateTrigger) { e.preventDefault(); e.stopPropagation(); if (window.MaintenanceVehicleLocation) window.MaintenanceVehicleLocation.open(locateTrigger.dataset.vehicleLocate, locateTrigger.dataset.locateLabel); return; }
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
    var mapEntry = document.getElementById('todayMapEntry');
    if (mapEntry) mapEntry.hidden = true;
    document.getElementById('todayFilters').innerHTML = '';
    document.getElementById('todayContent').innerHTML = '<div class="today-empty">' + ICON.empty + '<strong>当前角色没有今日运维权限</strong><p>请选择项目经理或应急运维员后查看今日任务</p><a class="task-action view" href="city-steward-home.html?choose=1">选择工作角色</a></div>';
    document.getElementById('todayResultCount').hidden = true;
  }
  document.addEventListener('DOMContentLoaded', function () {
    TopCapsule.mount(document.getElementById('capsule'), {
      title: '今日运维',
      back: function () { location.href = 'maintenance-workspace.html?tab=service&role=' + encodeURIComponent(role); },
      onExit: function () { location.href = 'maintenance-workspace.html?tab=service&role=' + encodeURIComponent(role); }
    });
    if (!api || !ALLOWED.includes(role)) { permissionView(); return; }
    initFilterFromUrl();
    bind();
    render();
    restoreReturnState();
  });
  window.MaintenanceToday = window.MaintenanceToday || {};
  window.MaintenanceToday.saveReturnState = saveReturnState;
})();
