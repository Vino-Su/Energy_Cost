/* 维护扫码页：支持车找任务（mode=vehicle）与任务找车（mode=task&id=...）。 */
(function () {
  'use strict';
  var params = new URLSearchParams(location.search);
  var mode = params.get('mode') === 'task' ? 'task' : 'vehicle';
  var taskId = params.get('id');
  var returnUrl = params.get('returnUrl') || '';
  var api = window.MaintenanceTasks;
  var loc = window.MAINTENANCE_LOCATION;
  var session = window.MaintenanceScanSession;
  var project = window.CityStewardCommon ? CityStewardCommon.getCurrentProject() : null;
  var task = mode === 'task' && taskId && api ? api.get(taskId) : null;
  var busy = false;
  var status = document.getElementById('scanStatus');
  var options = document.getElementById('scanOptions');
  var camera = document.getElementById('scanCamera');
  var cameraButton = document.getElementById('scanCameraButton');
  var DEMO = ['14234', '14235', '14238', '14239', '11532', '11537'];
  var ICON = {
    qr: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3M21 14v7M17 21h4M14 18h3"/></svg>',
    car: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M4 16h16M6 16l1.5-5h9L18 16"/><path d="M6 16v3M18 16v3"/><circle cx="8" cy="16" r="1.4"/><circle cx="16" cy="16" r="1.4"/></svg>',
    invalid: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M4 4l16 16"/><path d="M9 4h5v5M20 9v11H9M4 9v11h5"/></svg>'
  };
  function esc(v) { return api ? api.esc(v) : String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function locSuffix() { var value = params.get('loc'); return value ? '&loc=' + encodeURIComponent(value) : ''; }
  // 调用方指定车辆今日任务页默认工作类型（如即时任务列表扫码默认即时运维）；缺省时沿用原行为。
  function typeSuffix() { var value = params.get('type'); return ['plan', 'dynamic'].indexOf(value) > -1 ? '&type=' + encodeURIComponent(value) : ''; }
  function safeReturnUrl() {
    if (!returnUrl) return '';
    try { var target = new URL(returnUrl, location.href); return target.origin === location.origin ? target.href : ''; } catch (error) { return ''; }
  }
  function goBack() { var target = safeReturnUrl(); if (target) location.href = target; else if (history.length > 1) history.back(); else location.href = 'maintenance-today.html?role=' + encodeURIComponent(api ? api.role : 'project-manager'); }
  function toast(message) { var el = document.getElementById('toast'); if (!el) return; el.textContent = message; el.classList.add('show'); clearTimeout(toast.timer); toast.timer = setTimeout(function () { el.classList.remove('show'); }, 2400); }
  function vehicleWorkSummary(network, plate) {
    function matches(t) { return t.network === network || (!t.network && t.plate === plate); }
    var plans = api.all().filter(function (t) { return api.inToday(t) && matches(t); });
    var orders = api.dynamicAll().filter(function (t) { return ['pending', 'running', 'overdue'].includes(t.status) && matches(t); });
    return '周期运维 ' + plans.length + ' 项 · 即时运维 ' + orders.length + ' 项';
  }
  function taskNetwork() {
    if (!task) return '';
    if (task.network) return task.network;
    var keys = loc && loc.vehicles ? Object.keys(loc.vehicles) : [];
    var hit = keys.find(function (key) { return loc.vehicles[key] && loc.vehicles[key].plate === task.plate; });
    return hit || task.plate || '';
  }
  function vehicleTag(network) {
    var vehicle = loc && loc.vehicles ? loc.vehicles[network] : null;
    if (!vehicle) return { text: '未知', cls: '' };
    if (vehicle.onlineStatus === 'offline') return { text: '离线', cls: 'warn' };
    if (vehicle.onlineStatus === 'working' || vehicle.operationStatus === 'working') return { text: '作业中', cls: 'warn' };
    return { text: '在线', cls: '' };
  }
  function optionHtml(attrs, icon, title, sub, tag, tagClass, cls) {
    return '<button type="button" class="scan-option' + (cls ? ' ' + cls : '') + '" ' + attrs + '><span class="scan-option-icon">' + icon + '</span><span class="scan-option-main"><strong>' + esc(title) + '</strong><small>' + esc(sub) + '</small></span>' + (tag ? '<span class="scan-option-tag' + (tagClass ? ' ' + tagClass : '') + '">' + esc(tag) + '</span>' : '') + '</button>';
  }
  function renderOptions() {
    if (!options) return;
    var html = '';
    if (mode === 'vehicle') {
      var networks = DEMO.slice();
      api.dynamicAll().forEach(function (order) {
        var network = order.network || Object.keys(loc.vehicles).find(function (key) { return loc.vehicles[key].plate === order.plate; });
        if (network && networks.indexOf(network) < 0 && ['pending', 'running', 'overdue'].includes(order.status)) networks.push(network);
      });
      networks.forEach(function (network) {
        var vehicle = loc.vehicles[network];
        if (!vehicle) return;
        var tag = vehicleTag(network);
        html += optionHtml('data-network="' + esc(network) + '"', ICON.qr, vehicle.plate, network + ' · ' + vehicleWorkSummary(network, vehicle.plate), tag.text, tag.cls);
      });
      var cross = loc.vehicles['99999'];
      if (cross) html += optionHtml('data-network="99999"', ICON.car, cross.plate, '非当前项目车辆 · 用于验证跨项目扫码拦截', '跨项目', 'danger', 'other');
    } else if (task) {
      var targetNetwork = taskNetwork();
      var targetVehicle = targetNetwork && loc.vehicles[targetNetwork] ? loc.vehicles[targetNetwork] : null;
      var targetPlate = task.plate || (targetVehicle ? targetVehicle.plate : '') || '未记录';
      html += optionHtml('data-scan-kind="target"', ICON.qr, targetPlate, '任务目标车辆 · ' + (targetNetwork || '网联编号未记录'), '目标', '', '');
      var otherNetwork = DEMO.find(function (network) { return network !== targetNetwork && loc.vehicles[network]; });
      if (otherNetwork) {
        var other = loc.vehicles[otherNetwork];
        html += optionHtml('data-scan-kind="other"', ICON.car, other.plate, '其他车辆 · ' + otherNetwork, '其他', '', 'other');
      }
      html += optionHtml('data-scan-kind="project"', ICON.car, '非当前项目车辆', '用于验证跨项目扫码拦截', '跨项目', 'danger', 'other');
    }
    html += optionHtml(mode === 'task' ? 'data-scan-kind="invalid"' : 'data-invalid="1"', ICON.invalid, '无法识别的二维码', '模拟非车辆码或模糊二维码', '无效', 'danger', 'invalid');
    options.innerHTML = html || '<div class="scan-empty">暂无可演示车辆，请返回重试。</div>';
  }
  function scanning(label, callback) {
    if (busy) return;
    busy = true;
    status.innerHTML = '<div class="scan-progress"><i aria-hidden="true"></i><span>正在识别' + esc(label || '车辆二维码') + '…</span></div>';
    setTimeout(function () { busy = false; status.innerHTML = ''; callback(); }, 650);
  }
  function errorPanel(title, message, allowRetry) {
    status.innerHTML = '<div class="scan-error"><strong>' + esc(title) + '</strong><p>' + esc(message) + '</p><div class="scan-error-actions"><button type="button" class="retry" data-retry>重新扫描</button><button type="button" class="cancel" data-cancel>取消</button></div></div>';
    if (!allowRetry) status.querySelector('[data-retry]').hidden = true;
  }
  function mismatchPanel(vehicle, network) {
    status.innerHTML = '<div class="scan-error"><strong>车辆与任务不一致</strong><p>任务目标车辆：' + esc((task.plate || '未记录') + ' · ' + (task.network || '网联编号未记录')) + '</p><p>当前扫描车辆：' + esc((vehicle.plate || '未记录') + ' · ' + (network || '未记录')) + '</p><p>请扫描任务目标车辆二维码后重试。</p><div class="scan-error-actions"><button type="button" class="retry" data-retry>重新扫描</button><button type="button" class="cancel" data-cancel>取消</button></div></div>';
  }
  function projectMismatchPanel(vehicle, network) {
    status.innerHTML = '<div class="scan-error"><strong>车辆不属于当前项目</strong><p>扫描车辆：' + esc((vehicle.plate || '未记录') + ' · ' + (network || '未记录')) + '</p><p>当前项目：' + esc(project ? project.name : '未选择') + '</p><p>请切换项目或扫描当前项目车辆。</p><div class="scan-error-actions"><button type="button" class="retry" data-retry>重新扫描</button><button type="button" class="cancel" data-cancel>取消</button></div></div>';
  }
  function performScan(network) {
    if (!network) { errorPanel('无法识别车辆二维码', '请对准车辆二维码，保持画面稳定后重试。'); return; }
    var vehicle = loc.vehicles ? loc.vehicles[network] : null;
    if (!vehicle) { errorPanel('未找到车辆信息', '该二维码未关联有效车辆，请核对车辆档案后重试。'); return; }
    if (vehicle.projectId && project && vehicle.projectId !== project.id) { projectMismatchPanel(vehicle, network); return; }
    if (mode === 'task') {
      if (!task) { errorPanel('任务不可用', '任务不存在或不属于当前项目，请返回任务列表重新打开。'); return; }
      var matched = task.network ? task.network === network : (task.plate && task.plate === vehicle.plate);
      if (!matched) { mismatchPanel(vehicle, network); return; }
      var status = loc.getVehicleStatus(taskNetwork(), project.id);
      session.saveVerification(task.id, { network: network, plate: vehicle.plate, actorId: api.actor.id, distance: status && status.distance != null ? status.distance : null, source: 'task' });
      if (returnUrl) {
        try {
          var target = new URL(returnUrl, location.href);
          if (target.origin === location.origin) {
            target.searchParams.set('scanResult', '1');
            location.replace(target.href);
            return;
          }
        } catch (error) { /* 返回地址不可用时回退到任务详情。 */ }
      }
      location.replace('maintenance-task-detail.html?id=' + encodeURIComponent(task.id) + '&role=' + encodeURIComponent(api.role) + locSuffix() + '&scanResult=1');
      return;
    }
    session.saveVehicleScan({ network: network, plate: vehicle.plate, actorId: api.actor.id, source: 'vehicle', returnUrl: returnUrl });
    location.replace('maintenance-vehicle-tasks.html?network=' + encodeURIComponent(network) + '&plate=' + encodeURIComponent(vehicle.plate) + '&role=' + encodeURIComponent(api.role) + locSuffix() + typeSuffix());
  }
  function scanKind(kind) {
    if (kind === 'invalid') { scanning('二维码', function () { errorPanel('无法识别车辆二维码', '请对准车辆二维码，保持画面稳定后重试。'); }); return; }
    if (kind === 'project') { scanning('车辆二维码', function () { var network = '99999'; var vehicle = loc.vehicles[network] || { plate: '粤A·X0001' }; projectMismatchPanel(vehicle, network); }); return; }
    var network = kind === 'target' ? taskNetwork() : (DEMO.find(function (item) { return item !== taskNetwork() && loc.vehicles[item]; }) || '');
    scanning('车辆二维码', function () { performScan(network); });
  }
  function fatal(message) {
    if (options) options.innerHTML = '';
    if (cameraButton) cameraButton.hidden = true;
    if (status) status.innerHTML = '<div class="scan-error"><strong>无法开始扫码</strong><p>' + esc(message) + '</p><div class="scan-error-actions"><button type="button" class="cancel" data-cancel>返回</button></div></div>';
  }
  document.addEventListener('DOMContentLoaded', function () {
    if (window.TopCapsule && document.getElementById('capsule')) {
      TopCapsule.mount(document.getElementById('capsule'), { title: '扫描车辆二维码', back: goBack, onExit: goBack });
    }
    if (!api || !loc || !session || !project) { fatal('定位或任务数据不可用，请刷新后重试。'); return; }
    if (!['project-manager', 'safety-officer'].includes(api.role)) { fatal('当前角色没有维护扫码权限，请切换项目经理或应急运维员。'); return; }
    if (mode === 'task' && (!task || task.projectId !== project.id)) { fatal('任务不存在或不属于当前项目，请返回任务列表重新打开。'); return; }
    renderOptions();
    options.addEventListener('click', function (event) {
      var button = event.target.closest('[data-network],[data-scan-kind],[data-invalid]');
      if (!button) return;
      if (button.hasAttribute('data-invalid')) { scanning('二维码', function () { errorPanel('无法识别车辆二维码', '请对准车辆二维码，保持画面稳定后重试。'); }); return; }
      if (button.hasAttribute('data-scan-kind')) { scanKind(button.dataset.scanKind); return; }
      var network = button.dataset.network;
      scanning('车辆二维码', function () { performScan(network); });
    });
    status.addEventListener('click', function (event) {
      if (event.target.closest('[data-retry]')) { status.innerHTML = ''; busy = false; return; }
      if (event.target.closest('[data-cancel]')) goBack();
    });
    cameraButton.addEventListener('click', function () { camera.click(); });
    camera.addEventListener('change', function () {
      if (!camera.files || !camera.files[0]) return;
      camera.value = '';
      var network = mode === 'task' && task ? taskNetwork() : '14234';
      toast('原型已模拟相机识别');
      scanning('车辆二维码', function () { performScan(network); });
    });
  });
})();
