(function () {
  'use strict';

  var api = window.RepairRecords;
  var params = new URLSearchParams(location.search);
  var role = api ? api.role() : (params.get('role') || 'driver');
  var state = {
    status: params.get('status') || 'pending',
    range: params.get('range') || 'all',
    start: params.get('start') || '',
    end: params.get('end') || '',
    type: params.get('type') || ''
  };

  var TIME_FILTERS = [
    { key: 'all', label: '全部时间', days: null },
    { key: '7', label: '近7天', days: 7 },
    { key: '30', label: '近30天', days: 30 },
    { key: '180', label: '近半年', days: 180 },
    { key: 'custom', label: '自定义时间段', days: null }
  ];
  var TYPE_FILTERS = [
    { key: '', label: '全部类型' },
    { key: '维修', label: '维修' },
    { key: '救援', label: '救援' }
  ];

  function validGroup(key) {
    return api && api.GROUPS.some(function (group) { return group.key === key; });
  }
  function validTime(key) {
    return TIME_FILTERS.some(function (item) { return item.key === key; });
  }
  function validType(key) {
    return TYPE_FILTERS.some(function (item) { return item.key === key; });
  }

  if (!validGroup(state.status)) state.status = 'pending';
  if (!validTime(state.range)) state.range = 'all';
  if (state.range === 'custom' && (!state.start || !state.end)) state.range = 'all';
  if (!validType(state.type)) state.type = '';

  function esc(value) {
    return api && api.esc ? api.esc(value) : String(value == null ? '' : value);
  }

  function icon(name) {
    var paths = {
      empty: '<path d="M6 3h12l3 4v14H3V7l3-4ZM3 7h18M8 12h8M8 16h5"/>',
      lock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3M12 15v2"/>'
    };
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">' + (paths[name] || paths.empty) + '</svg>';
  }

  function isoDay(offset) {
    var today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Shanghai' });
    var date = new Date(today + 'T12:00:00Z');
    date.setUTCDate(date.getUTCDate() + offset);
    return date.toISOString().slice(0, 10);
  }

  function timeRange() {
    if (state.range === 'all') return { from: '', to: '', label: '全部时间' };
    if (state.range === 'custom') return { from: state.start, to: state.end, label: state.start + ' 至 ' + state.end };
    var item = TIME_FILTERS.find(function (option) { return option.key === state.range; }) || TIME_FILTERS[0];
    return { from: isoDay(-(item.days - 1)), to: isoDay(0), label: item.label };
  }

  function inTimeRange(record) {
    var range = timeRange();
    if (!range.from || !range.to) return true;
    var date = String(record.reportedAt || '').slice(0, 10);
    return !!date && date >= range.from && date <= range.to;
  }

  function matchesType(record) {
    return !state.type || record.repairType === state.type;
  }

  function currentGroup() {
    return api.GROUPS.find(function (group) { return group.key === state.status; }) || api.GROUPS[0];
  }

  function currentType() {
    return TYPE_FILTERS.find(function (item) { return item.key === state.type; }) || TYPE_FILTERS[0];
  }

  function baseRecords() {
    return api.all(role).filter(function (record) {
      return matchesType(record) && inTimeRange(record);
    });
  }

  function renderTabs(source) {
    document.getElementById('statusTabs').innerHTML = api.GROUPS.map(function (group) {
      var active = state.status === group.key;
      var count = source.filter(function (record) { return group.statuses.indexOf(record.status) >= 0; }).length;
      return '<button type="button" class="state-tab' + (active ? ' active' : '') + '" data-status="' + group.key + '" role="tab" aria-selected="' + active + '">' + group.label + '<small>' + count + '</small></button>';
    }).join('');
  }

  function card(record) {
    var status = api.statusInfo(record.status);
    var time = api.timeLine(record);
    var vehicle = record.network || '';
    var type = record.repairType || '—';
    var description = record.description || '—';
    var title = vehicle + ' - ' + type;
    var href = 'repair-record-detail.html?id=' + encodeURIComponent(record.id) + '&role=' + encodeURIComponent(role) + '&returnUrl=' + encodeURIComponent(location.href);
    return '<a class="repair-record-card" href="' + href + '" data-id="' + esc(record.id) + '">' +
      '<div class="repair-card-top">' +
        '<span class="repair-card-title" title="' + esc(title) + '">' +
          '<span class="repair-card-vehicle">' + esc(vehicle) + '</span>' +
          '<span class="repair-card-sep" aria-hidden="true">-</span>' +
          '<span class="repair-card-type">' + esc(type) + '</span>' +
        '</span>' +
        '<span class="repair-status tone-' + esc(status.tone) + '">' + esc(status.label) + '</span>' +
      '</div>' +
      '<div class="repair-card-desc" title="' + esc(description) + '">' + esc(description) + '</div>' +
      (time ? '<div class="repair-card-time">' + esc(time.label) + ' ' + esc(time.value) + '</div>' : '') +
    '</a>';
  }

  function render() {
    var source = baseRecords();
    renderTabs(source);
    var group = currentGroup();
    var items = source.filter(function (record) { return group.statuses.indexOf(record.status) >= 0; });
    document.getElementById('listCount').textContent = '共 ' + items.length + ' 项';
    document.getElementById('recordList').innerHTML = items.length
      ? items.map(card).join('')
      : '<div class="repair-empty">' + icon('empty') + '<strong>暂无符合条件的维修记录</strong><p>可切换状态分组，或调整上报时间、维修类型查看其他工单</p></div>';
  }

  function renderPermissionEmpty() {
    document.getElementById('statusTabs').innerHTML = '';
    document.getElementById('listCount').textContent = '';
    document.getElementById('recordList').innerHTML = '<div class="repair-empty">' + icon('lock') + '<strong>当前角色没有维修记录查看权限</strong><p>请使用驾驶员、项目经理或应急运维员角色查看本人提交的工单</p></div>';
  }

  function syncUrl() {
    var url = new URL(location.href);
    url.searchParams.set('status', state.status);
    if (state.range === 'all') {
      url.searchParams.delete('range');
      url.searchParams.delete('start');
      url.searchParams.delete('end');
    } else {
      url.searchParams.set('range', state.range);
      if (state.range === 'custom') {
        url.searchParams.set('start', state.start);
        url.searchParams.set('end', state.end);
      } else {
        url.searchParams.delete('start');
        url.searchParams.delete('end');
      }
    }
    if (state.type) url.searchParams.set('type', state.type);
    else url.searchParams.delete('type');
    history.replaceState(null, '', url.href);
  }

  function notify(message) {
    var toast = document.getElementById('toast');
    toast.textContent = message;
    toast.classList.add('show');
    clearTimeout(notify.timer);
    notify.timer = setTimeout(function () { toast.classList.remove('show'); }, 2400);
  }

  function renderTimeLabel() {
    document.getElementById('timeLabel').textContent = timeRange().label;
  }

  function renderTimeOptions() {
    document.getElementById('timeOptions').innerHTML = TIME_FILTERS.map(function (item) {
      return '<button type="button" class="dynamic-time-option' + (state.range === item.key ? ' active' : '') + '" data-range="' + item.key + '"><span>' + item.label + '</span><span class="dynamic-time-check">✓</span></button>';
    }).join('');
  }

  function openTimeSheet() {
    renderTimeOptions();
    document.getElementById('customError').textContent = '';
    document.getElementById('customPanel').classList.remove('show');
    document.getElementById('timeSheet').classList.add('show');
  }

  function closeTimeSheet() {
    document.getElementById('timeSheet').classList.remove('show');
    document.getElementById('customPanel').classList.remove('show');
    document.getElementById('customError').textContent = '';
  }

  function applyTime(range, start, end) {
    state.range = range;
    state.start = start || '';
    state.end = end || '';
    renderTimeLabel();
    syncUrl();
    render();
  }

  function bindTimeFilter() {
    document.getElementById('timeChip').addEventListener('click', openTimeSheet);
    document.getElementById('closeTime').addEventListener('click', closeTimeSheet);
    document.getElementById('cancelCustom').addEventListener('click', closeTimeSheet);
    var sheet = document.getElementById('timeSheet');
    sheet.addEventListener('click', function (event) { if (event.target === sheet) closeTimeSheet(); });
    document.getElementById('timeOptions').addEventListener('click', function (event) {
      var item = event.target.closest('[data-range]');
      if (!item) return;
      var key = item.dataset.range;
      if (key === 'custom') {
        document.getElementById('customStart').value = state.range === 'custom' ? state.start : '';
        document.getElementById('customEnd').value = state.range === 'custom' ? state.end : '';
        document.getElementById('customError').textContent = '';
        document.getElementById('customPanel').classList.add('show');
        return;
      }
      applyTime(key, '', '');
      closeTimeSheet();
    });
    document.getElementById('confirmCustom').addEventListener('click', function () {
      var start = document.getElementById('customStart').value;
      var end = document.getElementById('customEnd').value;
      var error = document.getElementById('customError');
      if (!start || !end) { error.textContent = '请选择起止日期'; return; }
      if (start > end) { error.textContent = '起始日期不能晚于结束日期'; return; }
      error.textContent = '';
      applyTime('custom', start, end);
      closeTimeSheet();
    });
  }

  function renderTypeLabel() {
    document.getElementById('typeLabel').textContent = currentType().label;
  }

  function renderTypeOptions() {
    document.getElementById('typeOptions').innerHTML = TYPE_FILTERS.map(function (item) {
      return '<button type="button" class="filter-sheet-item' + (state.type === item.key ? ' active' : '') + '" data-type-key="' + esc(item.key) + '"><span>' + esc(item.label) + '</span><span class="filter-sheet-check">✓</span></button>';
    }).join('');
  }

  function openTypeSheet() {
    renderTypeOptions();
    document.getElementById('typeSheet').classList.add('show');
  }

  function closeTypeSheet() {
    document.getElementById('typeSheet').classList.remove('show');
  }

  function bindTypeFilter() {
    document.getElementById('typeChip').addEventListener('click', openTypeSheet);
    document.getElementById('closeType').addEventListener('click', closeTypeSheet);
    var sheet = document.getElementById('typeSheet');
    sheet.addEventListener('click', function (event) { if (event.target === sheet) closeTypeSheet(); });
    document.getElementById('typeOptions').addEventListener('click', function (event) {
      var item = event.target.closest('[data-type-key]');
      if (!item) return;
      state.type = item.dataset.typeKey;
      renderTypeLabel();
      syncUrl();
      render();
      closeTypeSheet();
    });
  }

  function back() {
    location.href = api ? api.backUrl(role) : 'vehicle-management.html?tab=service';
  }

  function bind() {
    renderTimeLabel();
    renderTypeLabel();
    bindTimeFilter();
    bindTypeFilter();
    document.getElementById('statusTabs').addEventListener('click', function (event) {
      var button = event.target.closest('[data-status]');
      if (!button) return;
      state.status = button.dataset.status;
      syncUrl();
      render();
      window.scrollTo(0, 0);
    });
    document.getElementById('recordList').addEventListener('click', function (event) {
      var link = event.target.closest('a.repair-record-card');
      if (!link) return;
      var target = new URL(link.href);
      target.searchParams.set('returnUrl', location.href);
      link.href = target.href;
    });
    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape') {
        closeTimeSheet();
        closeTypeSheet();
      }
    });
    window.addEventListener('storage', function (event) {
      if (event.key === 'kuwash-repair-reports-v1' || event.key === 'kuwash-maintenance-v2') render();
    });
    window.addEventListener('pageshow', render);
  }

  document.addEventListener('DOMContentLoaded', function () {
    TopCapsule.mount(document.getElementById('capsule'), { title: '维修记录', back: back, onExit: back });
    if (!api || !api.isSupportedRole(role)) {
      renderPermissionEmpty();
      return;
    }
    bind();
    render();
  });
})();