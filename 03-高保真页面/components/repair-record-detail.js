(function () {
  'use strict';

  var api = window.RepairRecords;
  var params = new URLSearchParams(location.search);
  var role = api ? api.role() : (params.get('role') || 'driver');
  var id = params.get('id') || '';
  var activeTab = params.get('tab') === 'repair' ? 'repair' : 'report';
  var record = api ? api.find(id, role) : null;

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

  function valueOrDash(value) {
    return value == null || value === '' ? '—' : value;
  }

  function responseCell(value) {
    return esc(valueOrDash(value));
  }

  function infoRow(label, value, options) {
    options = options || {};
    var content = options.html ? options.html : responseCell(value);
    return '<div class="repair-info-row"><span class="repair-info-label">' + esc(label) + '</span><span class="repair-info-value' + (options.multiline ? ' is-multiline' : '') + '">' + content + '</span></div>';
  }

  function section(title, rows) {
    return '<section class="repair-detail-section"><h2 class="repair-section-title">' + esc(title) + '</h2>' + rows + '</section>';
  }

  function statusTag(statusKey) {
    var status = api.statusInfo(statusKey);
    return '<span class="repair-status tone-' + esc(status.tone) + '">' + esc(status.label) + '</span>';
  }

  function renderSummary() {
    var summary = document.getElementById('detailSummary');
    if (!record) { summary.hidden = true; return; }
    summary.hidden = false;
    summary.innerHTML = '<div class="repair-summary-main">' +
      '<span class="repair-summary-vehicle">' + esc(record.network || '—') + '</span>' +
      '<div class="repair-summary-meta"><span>' + esc(record.plate || '—') + '</span><span class="sep" aria-hidden="true">·</span><span>' + esc(record.repairType || '—') + '</span></div>' +
      '</div>' + statusTag(record.status);
  }

  function renderTabs() {
    document.querySelectorAll('[data-tab]').forEach(function (button) {
      var active = button.dataset.tab === activeTab;
      button.classList.toggle('active', active);
      button.setAttribute('aria-selected', String(active));
      button.setAttribute('tabindex', active ? '0' : '-1');
    });
  }

  function reportContent() {
    var mileage = record.mileage == null || record.mileage === '' ? '—' : record.mileage + ' km';
    return section('车辆信息',
      infoRow('车辆编号', record.network) +
      infoRow('车牌号', record.plate) +
      infoRow('行驶里程', mileage)
    ) + section('故障信息',
      infoRow('维修工单类型', record.repairType) +
      infoRow('故障地址', record.faultAddress, { multiline: true }) +
      infoRow('故障描述', record.description, { multiline: true })
    ) + section('联系信息',
      infoRow('联系人', record.contactName) +
      infoRow('手机号码', record.contactPhone)
    ) + section('服务信息',
      infoRow('服务站编号', record.stationCode) +
      infoRow('服务站名称', record.stationName) +
      infoRow('服务站类型', record.stationType)
    );
  }

  function repairContent() {
    return section('维修信息',
      infoRow('维修工单编号', record.workOrderNo) +
      infoRow('维修单状态', '', { html: statusTag(record.status) }) +
      infoRow('接单时间', record.acceptedAt) +
      infoRow('处理完成时间', record.completedAt) +
      infoRow('维修完工人', record.repairer) +
      infoRow('结算&索赔申请单号', record.settlementNo, { multiline: true })
    );
  }

  function renderBody() {
    var body = document.getElementById('detailBody');
    body.dataset.tab = activeTab;
    if (!api || !api.isSupportedRole(role)) {
      body.innerHTML = '<div class="repair-empty">' + icon('lock') + '<strong>当前角色没有维修记录查看权限</strong><p>请使用驾驶员、项目经理或应急运维员角色查看本人提交的工单</p></div>';
      return;
    }
    if (!record) {
      body.innerHTML = '<div class="repair-empty">' + icon('empty') + '<strong>工单不存在或无权查看</strong><p>该维修工单可能已被删除，或不属于当前登录用户</p><a href="' + esc(backUrl()) + '">返回维修记录</a></div>';
      return;
    }
    body.innerHTML = activeTab === 'repair' ? repairContent() : reportContent();
  }

  function backUrl() {
    var returnUrl = params.get('returnUrl');
    if (returnUrl) {
      try {
        var url = new URL(returnUrl, location.href);
        if (url.origin === location.origin) return url.href;
      } catch (error) {}
    }
    return 'repair-records.html?role=' + encodeURIComponent(role);
  }

  function back() {
    location.href = backUrl();
  }

  function scrollToTabs() {
    var tabs = document.getElementById('detailTabs');
    if (!tabs) return;
    var top = tabs.getBoundingClientRect().top + window.scrollY - 56;
    window.scrollTo(0, Math.max(0, top));
  }

  function setTab(tab, updateUrl) {
    if (tab !== 'report' && tab !== 'repair') return;
    activeTab = tab;
    renderTabs();
    renderBody();
    if (updateUrl) {
      var url = new URL(location.href);
      url.searchParams.set('tab', tab);
      history.replaceState(null, '', url.href);
    }
    scrollToTabs();
  }

  function bind() {
    document.getElementById('detailTabs').addEventListener('click', function (event) {
      var button = event.target.closest('[data-tab]');
      if (!button) return;
      setTab(button.dataset.tab, true);
    });
    document.getElementById('detailTabs').addEventListener('keydown', function (event) {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      setTab(event.key === 'ArrowRight' ? 'repair' : 'report', true);
      var next = document.querySelector('[data-tab="' + activeTab + '"]');
      if (next) next.focus();
    });
    document.getElementById('detailBody').addEventListener('click', function (event) {
      var link = event.target.closest('a');
      if (link && link.getAttribute('href')) link.href = backUrl();
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    TopCapsule.mount(document.getElementById('capsule'), { title: '维修工单详情', back: back, onExit: back });
    renderSummary();
    renderTabs();
    renderBody();
    bind();
  });
})();