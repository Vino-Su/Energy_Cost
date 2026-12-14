/* 两张地图共用请求弹窗，并提供请求记录入口与进行中角标；受理和驾驶处理属于外部平行驾驶平台。 */
(function () {
  'use strict';
  var state = { open: false, network: '', plate: '', source: 'today-map', projectId: '', returnFocus: null, submitting: false, timer: null, recognition: null, lastRequest: null, drafts: Object.create(null) };
  var badgeTimer = null;
  function $(id) { return document.getElementById(id); }
  function draftKey() { return state.projectId + ':' + state.network; }
  function module() { return window.MaintenanceParallelDrivingStore; }
  function projectId() {
    var api = module();
    if (api) return api.projectId();
    var project = window.CityStewardCommon && CityStewardCommon.getCurrentProject ? CityStewardCommon.getCurrentProject() : null;
    return project && project.id ? project.id : 'sz-ns';
  }
  function notify(message) {
    var el = $('toast');
    if (!el) return;
    el.textContent = message;
    el.classList.add('show');
    clearTimeout(notify.timer);
    notify.timer = setTimeout(function () { el.classList.remove('show'); }, 2600);
  }
  function openRecords(options) {
    options = options || {};
    if (window.MaintenanceToday && typeof window.MaintenanceToday.saveReturnState === 'function') {
      try { window.MaintenanceToday.saveReturnState(); } catch (ignore) {}
    }
    var back = new URL(location.href);
    if (/maintenance-today\.html$/.test(location.pathname)) back.searchParams.set('restore', '1');
    var url = new URL('maintenance-parallel-driving-records.html', location.href);
    url.searchParams.set('returnUrl', back.href);
    var role = new URLSearchParams(location.search).get('role');
    if (!role && window.CityStewardRole && CityStewardRole.getCurrentRole) {
      var current = CityStewardRole.getCurrentRole();
      role = current && current.id;
    }
    if (role) url.searchParams.set('role', role);
    if (options.highlight) url.searchParams.set('highlight', options.highlight);
    if (options.network) url.searchParams.set('network', options.network);
    location.href = url.href;
  }
  function refreshEntryBadges() {
    var api = module();
    var count = api ? api.activeCount(projectId()) : 0;
    document.querySelectorAll('[data-parallel-records]').forEach(function (button) {
      var badge = button.querySelector('[data-parallel-records-badge]');
      if (!badge) return;
      badge.textContent = count > 99 ? '99+' : String(count);
      badge.hidden = !count;
      button.setAttribute('aria-label', count ? '查看平行驾驶请求记录，进行中 ' + count + ' 项' : '查看平行驾驶请求记录');
    });
  }
  function bindRecordsEntry() {
    document.addEventListener('click', function (event) {
      if (!event.target.closest('[data-parallel-records]')) return;
      event.preventDefault();
      openRecords();
    });
    refreshEntryBadges();
    clearInterval(badgeTimer);
    badgeTimer = setInterval(function () {
      if (document.hidden) return;
      var api = module();
      if (api) api.sync(projectId());
      refreshEntryBadges();
    }, 10000);
    window.addEventListener('parallel-driving:changed', function () { refreshEntryBadges(); });
    window.addEventListener('parallel-driving:accepted', function (event) {
      setTimeout(refreshEntryBadges, 0);
      var record = event.detail && event.detail.record;
      if (record && record.driver && !document.hidden) notify(record.driver.name + '已接单，可查看请求记录并联系驾驶员');
    });
    window.addEventListener('storage', function (event) {
      if (event.key && event.key.indexOf('kuwash-parallel-driving-requests-v1:') === 0) refreshEntryBadges();
    });
    window.addEventListener('pageshow', refreshEntryBadges);
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) return;
      var api = module();
      if (api) api.sync(projectId());
      refreshEntryBadges();
    });
  }
  function viewRecord() {
    var record = state.lastRequest;
    var id = record && record.id;
    close();
    openRecords({ highlight: id });
  }
  function error(message) {
    $('parallelDrivingError').textContent = message || '';
    $('parallelDrivingError').hidden = !message;
  }
  function updateCount() {
    $('parallelDrivingCount').textContent = $('parallelDrivingContent').value.length + '/500';
  }
  function voiceStatus(active, message) {
    var button = $('parallelDrivingVoice');
    button.setAttribute('aria-pressed', String(active));
    button.setAttribute('aria-label', active ? '结束语音录入' : '语音录入请求内容');
    $('parallelDrivingVoiceLabel').textContent = active ? '结束' : '语音';
    $('parallelDrivingVoiceHint').textContent = message || '支持语音录入，识别后可继续编辑';
    $('parallelDrivingContent').readOnly = active || state.submitting;
    $('parallelDrivingSubmit').disabled = active || state.submitting;
  }
  function stopVoice() {
    var recognition = state.recognition;
    state.recognition = null;
    if (recognition) {
      recognition.onstart = recognition.onresult = recognition.onerror = recognition.onend = null;
      try { recognition.abort(); } catch (ignore) {}
    }
    voiceStatus(false);
  }
  function toggleVoice() {
    if (state.submitting) return;
    if (state.recognition) {
      $('parallelDrivingVoiceHint').textContent = '正在完成识别…';
      try { state.recognition.stop(); } catch (ignore) { stopVoice(); }
      return;
    }
    var Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Recognition) {
      voiceStatus(false, '当前环境不支持语音识别，请使用键盘或系统语音输入');
      $('parallelDrivingContent').focus();
      return;
    }
    error('');
    var recognition;
    try {
      recognition = new Recognition();
      state.recognition = recognition;
      recognition.lang = 'zh-CN';
      recognition.continuous = false;
      recognition.interimResults = false;
      var feedback = '';
      recognition.onstart = function () {
        if (state.recognition !== recognition) return;
        voiceStatus(true, '正在聆听，请说出请求内容，点击「结束」完成');
      };
      recognition.onresult = function (event) {
        if (state.recognition !== recognition || !state.open) return;
        var parts = [];
        for (var i = event.resultIndex || 0; i < event.results.length; i++) {
          if (event.results[i].isFinal) parts.push(event.results[i][0].transcript);
        }
        var text = parts.join('').trim();
        if (!text) return;
        var input = $('parallelDrivingContent');
        var current = input.value.trim();
        var combined = current ? current + ' ' + text : text;
        input.value = combined.slice(0, 500);
        input.setAttribute('aria-invalid', 'false');
        state.drafts[draftKey()] = input.value;
        feedback = combined.length > 500 ? '内容已达500字，请核对识别结果后提交' : '语音已填入，可继续编辑或提交';
        updateCount();
      };
      recognition.onerror = function (event) {
        if (state.recognition !== recognition) return;
        var messages = {
          'not-allowed': '未获得麦克风权限，请允许权限或手动输入',
          'service-not-allowed': '语音服务不可用，请手动输入',
          'audio-capture': '未检测到可用麦克风，请手动输入',
          'no-speech': '未识别到语音，请重试或手动输入',
          network: '语音识别连接失败，请重试或手动输入'
        };
        feedback = messages[event.error] || '语音识别未完成，请重试或手动输入';
        stopVoice();
        voiceStatus(false, feedback);
      };
      recognition.onend = function () {
        if (state.recognition !== recognition) return;
        state.recognition = null;
        voiceStatus(false, feedback || '未识别到语音，请重试或手动输入');
      };
      voiceStatus(true, '正在开启麦克风…');
      recognition.start();
    } catch (ignore) {
      stopVoice();
      voiceStatus(false, '无法启动语音识别，请重试或手动输入');
    }
  }
  function setSubmitting(active) {
    state.submitting = active;
    $('parallelDrivingForm').setAttribute('aria-busy', String(active));
    $('parallelDrivingSubmit').textContent = active ? '提交中…' : '提交请求';
    $('parallelDrivingSubmit').disabled = active;
    $('parallelDrivingVoice').disabled = active;
    $('parallelDrivingContent').readOnly = active;
    $('parallelDrivingSheet').querySelectorAll('[data-parallel-close]').forEach(function (button) { button.disabled = active; });
  }
  function submit(event) {
    event.preventDefault();
    if (state.submitting || state.recognition || !state.open) return;
    var input = $('parallelDrivingContent');
    var content = input.value.trim();
    if (!content || content.length > 500) {
      error(content ? '请求内容不能超过500字' : '请填写或语音录入请求内容');
      input.setAttribute('aria-invalid', 'true');
      input.focus();
      return;
    }
    error('');
    setSubmitting(true);
    // 高保真原型把请求写入本地演示记录；正式接入在此替换为外部平台的请求创建接口。
    state.timer = setTimeout(function () {
      state.timer = null;
      var api = module();
      if (!api) {
        setSubmitting(false);
        error('请求记录服务不可用，请稍后重试；已填写的内容已保留');
        return;
      }
      var result = api.create(state.projectId || projectId(), {
        network: state.network,
        plate: state.plate,
        content: content,
        source: state.source
      });
      if (!result.ok) {
        setSubmitting(false);
        error(result.error === 'storage' ? '提交失败，请检查浏览器存储后重试；已填写的内容已保留' : '提交失败，请重试；已填写的内容已保留');
        return;
      }
      state.lastRequest = result.record;
      delete state.drafts[draftKey()];
      setSubmitting(false);
      $('parallelDrivingForm').hidden = true;
      $('parallelDrivingSuccess').hidden = false;
      $('parallelDrivingSuccessVehicle').textContent = '车辆 ' + state.network + (state.plate ? ' · ' + state.plate : '');
      var idEl = $('parallelDrivingSuccessId');
      if (idEl) idEl.textContent = '请求编号 ' + result.record.id;
      var view = $('parallelDrivingViewRecord');
      (view || $('parallelDrivingDone')).focus({ preventScroll: true });
    }, 450);
  }
  function open(network, options) {
    if (state.open || !network || !$('parallelDrivingSheet')) return;
    options = options || {};
    state.returnFocus = document.activeElement;
    state.network = String(network);
    state.plate = options.plate ? String(options.plate) : '';
    state.source = options.source ? String(options.source) : 'today-map';
    state.lastRequest = null;
    var project = window.CityStewardCommon && CityStewardCommon.getCurrentProject();
    state.projectId = project && project.id || '';
    state.open = true;
    $('parallelDrivingVehicle').value = state.network;
    $('parallelDrivingContent').value = state.drafts[draftKey()] || '';
    $('parallelDrivingContent').setAttribute('aria-invalid', 'false');
    $('parallelDrivingForm').hidden = false;
    $('parallelDrivingSuccess').hidden = true;
    error('');
    stopVoice();
    setSubmitting(false);
    updateCount();
    $('parallelDrivingSheet').hidden = false;
    document.body.classList.add('parallel-driving-open');
    $('parallelDrivingTitle').focus({ preventScroll: true });
  }
  function close() {
    if (!state.open || state.submitting) return;
    if (!$('parallelDrivingForm').hidden) state.drafts[draftKey()] = $('parallelDrivingContent').value;
    stopVoice();
    state.open = false;
    $('parallelDrivingSheet').hidden = true;
    document.body.classList.remove('parallel-driving-open');
    var trigger = state.returnFocus;
    if (!trigger || !trigger.isConnected) trigger = document.querySelector('#todayMapView:not([hidden]) [data-map-parallel]') || $('locationParallelDriving');
    if (trigger) trigger.focus({ preventScroll: true });
    state.returnFocus = null;
  }
  function bind() {
    bindRecordsEntry();
    var wrap = $('parallelDrivingSheet');
    if (!wrap) return;
    wrap.addEventListener('click', function (event) {
      if (event.target.closest('[data-parallel-close]')) close();
    });
    $('parallelDrivingForm').addEventListener('submit', submit);
    $('parallelDrivingVoice').addEventListener('click', toggleVoice);
    var view = $('parallelDrivingViewRecord');
    if (view) view.addEventListener('click', viewRecord);
    $('parallelDrivingContent').addEventListener('input', function () {
      state.drafts[draftKey()] = this.value;
      this.setAttribute('aria-invalid', 'false');
      error('');
      updateCount();
    });
    document.addEventListener('keydown', function (event) {
      if (!state.open) return;
      if (event.key === 'Escape') { event.preventDefault(); close(); return; }
      if (event.key !== 'Tab') return;
      var focusables = Array.from(wrap.querySelectorAll('button:not([disabled]), textarea:not([disabled]), input:not([disabled])')).filter(function (el) { return el.getClientRects().length; });
      var first = focusables[0], last = focusables[focusables.length - 1];
      if (!first) { event.preventDefault(); return; }
      if (event.shiftKey && (document.activeElement === first || !focusables.includes(document.activeElement))) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && (document.activeElement === last || !focusables.includes(document.activeElement))) { event.preventDefault(); first.focus(); }
    });
    document.addEventListener('visibilitychange', function () { if (document.hidden && state.open) stopVoice(); });
    window.addEventListener('pagehide', function () { if (state.timer) clearTimeout(state.timer); if (state.open) stopVoice(); });
  }
  document.addEventListener('DOMContentLoaded', bind);
  window.MaintenanceParallelDriving = { open: open, close: close, isOpen: function () { return state.open; }, openRecords: openRecords, refreshEntryBadges: refreshEntryBadges };
})();
