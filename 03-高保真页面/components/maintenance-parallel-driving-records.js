/* 平行驾驶请求记录页：进行中优先，展示接单驾驶员并调用宿主 APP 通话能力。 */
(function () {
  'use strict';

  var store = window.MaintenanceParallelDrivingStore;
  var params = new URLSearchParams(location.search);
  var pid = store ? store.projectId() : '';
  var ACTIVE_STATUS = { pending: true, accepted: true };
  var STATUS = {
    pending: { label: '待受理', tone: 'warning' },
    accepted: { label: '已接单', tone: 'success' },
    completed: { label: '已完成', tone: 'muted' },
    canceled: { label: '已取消', tone: 'muted' },
    timeout: { label: '已超时', tone: 'danger' }
  };
  var ICON_PHONE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M7 4 4 7c0 7 6 13 13 13l3-3-4-3-2 2c-2-1-4-3-5-5l2-2-4-4Z"/></svg>';
  var ICON_EMPTY = '<div class="pd-empty-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M7 4h10a2 2 0 0 1 2 2v14H5V6a2 2 0 0 1 2-2Z"/><path d="M9 9h6M9 13h6M9 17h3"/></svg></div>';
  var ICON_LOCK = '<div class="pd-empty-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3M12 15v2"/></svg></div>';
  var state = {
    tab: params.get('tab') === 'active' ? 'active' : 'all',
    highlight: params.get('highlight') || '',
    highlighted: false,
    signature: '',
    tabsHtml: '',
    cancelId: '',
    cancelTrigger: null,
    callId: '',
    callState: 'idle',
    callDuration: 0,
    callStartedAt: 0,
    callTrigger: null,
    pollTimer: null,
    durationTimer: null,
    callTimer: null,
    toastTimer: null
  };

  function $(id) { return document.getElementById(id); }
  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (char) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char];
    });
  }
  function pad(value) {
    return value < 10 ? '0' + value : String(value);
  }
  function isActive(record) {
    return !!(record && ACTIVE_STATUS[record.status]);
  }
  function roleAllowed() {
    var roleId = params.get('role');
    if (!roleId) {
      try {
        var role = window.CityStewardRole && CityStewardRole.getCurrentRole ? CityStewardRole.getCurrentRole() : null;
        roleId = role && role.id;
      } catch (ignore) {}
    }
    return !roleId || roleId === 'project-manager' || roleId === 'safety-officer';
  }
  function backUrl() {
    var raw = params.get('returnUrl');
    if (raw) {
      try {
        var url = new URL(raw, location.href);
        if (url.origin === location.origin && !/maintenance-parallel-driving-records\.html$/.test(url.pathname)) return url.href;
      } catch (ignore) {}
    }
    return 'maintenance-today.html?restore=1' + (params.get('role') ? '&role=' + encodeURIComponent(params.get('role')) : '');
  }
  function goBack() {
    location.href = backUrl();
  }
  function notify(message) {
    var el = $('toast');
    if (!el) return;
    el.textContent = message;
    el.classList.add('show');
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(function () { el.classList.remove('show'); }, 2600);
  }
  function hideToast() {
    var el = $('toast');
    if (el) el.classList.remove('show');
  }

  function clock(value) {
    try {
      return new Intl.DateTimeFormat('zh-CN', {
        timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', hour12: false, hourCycle: 'h23'
      }).format(new Date(value));
    } catch (ignore) {
      var date = new Date(value);
      return pad(date.getHours()) + ':' + pad(date.getMinutes());
    }
  }
  function dateKey(value) {
    try {
      return new Intl.DateTimeFormat('sv-SE', {
        timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit'
      }).format(new Date(value));
    } catch (ignore) {
      return new Date(value).toISOString().slice(0, 10);
    }
  }
  function formatWhen(value) {
    if (!value) return '—';
    var key = dateKey(value);
    if (key === dateKey(new Date())) return '今天 ' + clock(value);
    if (key === dateKey(new Date(Date.now() - 86400000))) return '昨天 ' + clock(value);
    try {
      var monthDay = new Intl.DateTimeFormat('zh-CN', {
        timeZone: 'Asia/Shanghai', month: '2-digit', day: '2-digit'
      }).format(new Date(value)).replace(/\//g, '-');
      return monthDay + ' ' + clock(value);
    } catch (ignore) {
      return key.slice(5) + ' ' + clock(value);
    }
  }
  function callDurationText(seconds) {
    seconds = Math.max(0, Math.floor(seconds || 0));
    var minutes = Math.floor(seconds / 60);
    return (minutes < 10 ? '0' + minutes : minutes) + ':' + pad(seconds % 60);
  }

  function renderTabs(counts) {
    var html = '<button type="button" class="pd-tab' + (state.tab === 'all' ? ' active' : '') + '" data-tab="all" role="tab" aria-selected="' + (state.tab === 'all') + '">全部<span class="pd-tab-count">' + counts.all + '</span></button>' +
      '<button type="button" class="pd-tab' + (state.tab === 'active' ? ' active' : '') + '" data-tab="active" role="tab" aria-selected="' + (state.tab === 'active') + '">进行中<span class="pd-tab-count">' + counts.active + '</span></button>';
    if (html !== state.tabsHtml) {
      state.tabsHtml = html;
      $('pdTabs').innerHTML = html;
    }
  }
  function syncUrl() {
    try {
      var url = new URL(location.href);
      url.searchParams.set('tab', state.tab);
      if (state.highlighted || !state.highlight) url.searchParams.delete('highlight');
      if (url.href !== location.href) history.replaceState(null, '', url.href);
    } catch (ignore) {}
  }

  function driverBlock(record) {
    if (record.status === 'pending') return '';
    if (!record.driver) {
      if (record.status === 'accepted' || record.status === 'completed') {
        return '<div class="pd-driver is-syncing"><span class="pd-avatar" aria-hidden="true">?</span><div class="pd-driver-main"><strong>驾驶员信息同步中</strong><span>请稍后刷新</span></div></div>';
      }
      return '';
    }
    var call = record.status === 'accepted' || record.status === 'completed'
      ? '<button type="button" class="pd-call" data-call="' + esc(record.id) + '" aria-label="联系驾驶员 ' + esc(record.driver.name) + '">' + ICON_PHONE + '<span>联系驾驶员</span></button>'
      : '';
    return '<div class="pd-driver' + (record.status === 'completed' ? ' is-finished' : '') + '">' +
      '<span class="pd-avatar" aria-hidden="true">' + esc(record.driver.initial || String(record.driver.name || '驾').slice(0, 1)) + '</span>' +
      '<div class="pd-driver-main"><strong>' + esc(record.driver.name || '平行驾驶员') + '</strong>' +
      '<span>' + (record.acceptedAt ? '· 接管 ' + esc(formatWhen(record.acceptedAt)) : '') + '</span></div>' +
      call + '</div>';
  }
  function card(record) {
    var status = STATUS[record.status] || STATUS.pending;
    var cancel = record.status === 'pending'
      ? '<button type="button" class="pd-cancel-link" data-cancel="' + esc(record.id) + '" aria-label="取消请求">取消</button>'
      : '';
    return '<article class="pd-card" data-request-id="' + esc(record.id) + '">' +
      '<div class="pd-card-head"><div class="pd-vehicle"><strong>' + esc(record.network || '车辆') + '</strong></div>' +
      '<span class="pd-status tone-' + esc(status.tone) + '">' + esc(status.label) + '</span></div>' +
      '<div class="pd-meta"><span class="pd-requester"><i>请求人</i>' + esc(record.requester || '—') + '</span>' +
      '<span class="pd-sep" aria-hidden="true">·</span>' +
      '<span class="pd-time">提交 ' + esc(formatWhen(record.createdAt)) + '</span>' + cancel + '</div>' +
      driverBlock(record) +
      '</article>';
  }
  function emptyBlock(counts) {
    if (state.tab === 'active') {
      var hasHistory = counts && counts.all > counts.active;
      return '<div class="pd-empty">' + ICON_EMPTY + '<strong>暂无进行中的请求</strong><p>' +
        (hasHistory ? '当前没有待受理或已接单的请求，可查看全部记录。' : '从今日运维地图的车辆卡片发起请求，受理后可在这里查看接单驾驶员并联系。') +
        '</p><div>' + (hasHistory ? '<button type="button" class="pd-empty-btn secondary" data-switch-all>查看全部记录</button>' : '') +
        '<button type="button" class="pd-empty-btn" data-back>返回今日运维</button></div></div>';
    }
    return '<div class="pd-empty">' + ICON_EMPTY + '<strong>暂无请求记录</strong><p>近 7 天暂无请求，发起后会出现在这里。</p>' +
      '<button type="button" class="pd-empty-btn" data-back>返回今日运维</button></div>';
  }
  function renderList(records, counts) {
    var list = $('pdList');
    if (!records.length) {
      list.innerHTML = emptyBlock(counts);
      return;
    }
    list.innerHTML = records.map(card).join('');
  }
  function render() {
    if (!store) {
      renderError();
      return;
    }
    if (!roleAllowed()) {
      renderPermission();
      return;
    }
    var tabbar = $('pdTabbar');
    if (tabbar) tabbar.hidden = false;
    var counts = store.counts(pid);
    renderTabs(counts);
    var records = store.list(pid, state.tab);
    var signature = state.tab + '|' + records.map(function (record) {
      return [record.id, record.status, record.updatedAt, record.acceptedAt || '', record.endedAt || '', record.driver && record.driver.name || ''].join(':');
    }).join('|');
    if (signature !== state.signature) {
      state.signature = signature;
      renderList(records, counts);
    }
    syncUrl();
    if (state.highlight && !state.highlighted) highlightCard();
  }
  function highlightCard() {
    var id = state.highlight;
    state.highlighted = true;
    var cardEl = Array.prototype.slice.call(document.querySelectorAll('[data-request-id]')).find(function (el) {
      return el.getAttribute('data-request-id') === id;
    });
    if (!cardEl) {
      syncUrl();
      return;
    }
    cardEl.classList.add('is-highlight');
    if (cardEl.scrollIntoView) cardEl.scrollIntoView({ block: 'center', behavior: 'smooth' });
    setTimeout(function () { cardEl.classList.remove('is-highlight'); }, 2600);
    syncUrl();
  }
  function renderPermission() {
    var tabbar = $('pdTabbar');
    if (tabbar) tabbar.hidden = true;
    state.tabsHtml = '';
    $('pdTabs').innerHTML = '';
    $('pdList').innerHTML = '<div class="pd-empty">' + ICON_LOCK + '<strong>当前角色无法查看平行驾驶请求</strong><p>请使用项目经理或应急运维员角色查看本人请求。</p><button type="button" class="pd-empty-btn" data-back>返回</button></div>';
  }
  function renderError() {
    var tabbar = $('pdTabbar');
    if (tabbar) tabbar.hidden = true;
    state.tabsHtml = '';
    $('pdTabs').innerHTML = '';
    $('pdList').innerHTML = '<div class="pd-empty">' + ICON_LOCK + '<strong>请求记录加载失败</strong><p>请求数据模块未加载，请重新加载页面。</p><div><button type="button" class="pd-empty-btn secondary" data-back>返回</button><button type="button" class="pd-empty-btn" data-retry>重新加载</button></div></div>';
  }

  function openCancel(id) {
    var record = store && store.get(pid, id);
    if (!record || record.status !== 'pending') {
      notify('该请求已不在待受理状态');
      render();
      return;
    }
    state.cancelId = id;
    state.cancelTrigger = document.activeElement;
    var wrap = $('pdCancelDialog');
    wrap.innerHTML = '<button type="button" class="pd-dialog-backdrop" data-cancel-close aria-label="关闭"></button>' +
      '<section class="pd-dialog" role="dialog" aria-modal="true" aria-labelledby="pdCancelTitle">' +
      '<h2 id="pdCancelTitle" tabindex="-1">取消本次请求？</h2>' +
      '<p>取消后平行驾驶平台将不再处理该请求，已填写内容不会保留。</p>' +
      '<div class="pd-dialog-actions"><button type="button" data-cancel-close id="pdCancelBack">返回</button><button type="button" class="danger" id="pdCancelConfirm">确认取消</button></div>' +
      '</section>';
    wrap.hidden = false;
    syncLock();
    hideToast();
    setTimeout(function () { var target = $('pdCancelBack'); if (target) target.focus({ preventScroll: true }); }, 0);
  }
  function closeCancel() {
    var wrap = $('pdCancelDialog');
    if (!wrap) return;
    wrap.hidden = true;
    wrap.innerHTML = '';
    state.cancelId = '';
    syncLock();
    if (state.cancelTrigger && state.cancelTrigger.isConnected) state.cancelTrigger.focus({ preventScroll: true });
    state.cancelTrigger = null;
  }
  function confirmCancel() {
    if (!store || !state.cancelId) return;
    var button = $('pdCancelConfirm');
    if (button) { button.disabled = true; button.textContent = '处理中…'; }
    var result = store.cancel(pid, state.cancelId);
    if (result.ok) {
      closeCancel();
      render();
      notify('请求已取消');
      return;
    }
    if (button) { button.disabled = false; button.textContent = '确认取消'; }
    notify(result.error === 'state' ? '请求状态已更新，暂不可取消' : '取消失败，请重试');
    render();
  }

  function openCall(id) {
    if (!store) return;
    var record = store.get(pid, id);
    if (!record) {
      notify('请求不存在或已更新');
      render();
      return;
    }
    if ((record.status !== 'accepted' && record.status !== 'completed') || !record.driver) {
      notify('驾驶员信息暂不可用，请稍后重试');
      render();
      return;
    }
    state.callId = id;
    state.callState = 'confirm';
    state.callDuration = 0;
    state.callStartedAt = 0;
    state.callTrigger = document.activeElement;
    renderCallSheet();
    $('pdCallSheet').hidden = false;
    syncLock();
    hideToast();
  }
  function renderCallSheet() {
    if (!store) return;
    var record = store.get(pid, state.callId);
    var wrap = $('pdCallSheet');
    if (!record || !record.driver || !wrap) {
      closeCall();
      return;
    }
    var driver = record.driver;
    var canClose = state.callState === 'confirm' || state.callState === 'ended';
    var title = state.callState === 'connected' ? '通话中' : state.callState === 'calling' ? '正在呼叫' : state.callState === 'ended' ? '通话已结束' : '联系驾驶员';
    var stateHtml;
    var actions;
    if (state.callState === 'calling') {
      stateHtml = '<div class="pd-call-state"><strong>正在呼叫 ' + esc(driver.name) + '…</strong><span>请稍候</span></div>';
      actions = '<button type="button" id="pdCallCancel">取消呼叫</button>';
    } else if (state.callState === 'connected') {
      stateHtml = '<div class="pd-call-state"><span class="pd-call-timer" id="pdCallTimer">' + callDurationText(state.callDuration) + '</span><span>通话中</span></div>';
      actions = '<button type="button" class="danger" id="pdCallHangup">挂断</button>';
    } else if (state.callState === 'ended') {
      stateHtml = '<div class="pd-call-state"><span class="pd-call-timer">' + callDurationText(state.callDuration) + '</span><span>通话时长</span></div>';
      actions = '<button type="button" class="primary" id="pdCallDone">完成</button>';
    } else {
      stateHtml = '<div class="pd-call-state"><strong>通过 APP 通话能力联系</strong><span>号码对双方保密，请在安全位置操作</span></div>';
      actions = '<button type="button" data-call-close>取消</button><button type="button" class="primary" id="pdCallConfirm">' + ICON_PHONE + '呼叫</button>';
    }
    wrap.innerHTML = '<button type="button" class="pd-call-backdrop" data-call-close aria-label="关闭"></button>' +
      '<section class="pd-call-sheet" role="dialog" aria-modal="true" aria-labelledby="pdCallTitle" data-state="' + esc(state.callState) + '">' +
      '<div class="pd-call-head"><h2 id="pdCallTitle"' + (canClose ? '' : ' tabindex="-1"') + '>' + title + '</h2>' +
      (canClose ? '<button type="button" class="pd-call-close" data-call-close aria-label="关闭">×</button>' : '') + '</div>' +
      '<div class="pd-call-driver"><span class="pd-call-avatar" aria-hidden="true">' + esc(driver.initial || String(driver.name || '驾').slice(0, 1)) + '</span><strong>' + esc(driver.name) + '</strong><span>' + esc(driver.role || '平行驾驶员') + (record.acceptedAt ? ' · 接管于 ' + esc(formatWhen(record.acceptedAt)) : '') + '</span></div>' +
      stateHtml +
      '<p class="pd-call-note">正式接入后由宿主 APP 发起通话，本页不展示真实号码。</p>' +
      '<div class="pd-call-actions">' + actions + '</div>' +
      '<p class="pd-call-demo">原型演示：通话为本地模拟</p>' +
      '</section>';
    wrap.hidden = false;
    setTimeout(function () {
      var target = wrap.querySelector('#pdCallConfirm, #pdCallCancel, #pdCallHangup, #pdCallDone');
      if (target) target.focus({ preventScroll: true });
    }, 0);
  }
  function hostCall(record) {
    // 正式接入点：宿主 APP 通过统一通话能力接收请求编号、驾驶员标识并完成呼叫。
    var host = window.CityStewardHost;
    if (!host || typeof host.callDriver !== 'function') return false;
    try {
      host.callDriver({
        requestId: record.id,
        driverId: record.driver && record.driver.id,
        driverName: record.driver && record.driver.name,
        network: record.network
      });
      return true;
    } catch (ignore) {
      return false;
    }
  }
  function startCall() {
    if (!store || state.callState !== 'confirm') return;
    if (navigator.onLine === false) {
      notify('网络异常，通话发起失败，请重试');
      return;
    }
    var record = store.get(pid, state.callId);
    if (!record || (record.status !== 'accepted' && record.status !== 'completed') || !record.driver) {
      notify('驾驶员信息暂不可用，请稍后重试');
      closeCall();
      return;
    }
    if (hostCall(record)) {
      notify('已调用 APP 通话能力');
      closeCall();
      return;
    }
    state.callState = 'calling';
    renderCallSheet();
    clearTimeout(state.callTimer);
    state.callTimer = setTimeout(function () {
      state.callTimer = null;
      state.callState = 'connected';
      state.callStartedAt = Date.now();
      state.callDuration = 0;
      renderCallSheet();
      startDurationTimer();
    }, 1600);
  }
  function cancelCall() {
    if (state.callState !== 'calling') return;
    clearTimeout(state.callTimer);
    state.callTimer = null;
    state.callState = 'confirm';
    renderCallSheet();
  }
  function startDurationTimer() {
    clearInterval(state.durationTimer);
    state.durationTimer = setInterval(function () {
      if (state.callState !== 'connected') return;
      state.callDuration = Math.floor((Date.now() - state.callStartedAt) / 1000);
      var timer = $('pdCallTimer');
      if (timer) timer.textContent = callDurationText(state.callDuration);
    }, 1000);
  }
  function hangup() {
    if (state.callState !== 'connected') return;
    state.callDuration = Math.max(0, Math.floor((Date.now() - state.callStartedAt) / 1000));
    clearInterval(state.durationTimer);
    state.durationTimer = null;
    state.callState = 'ended';
    renderCallSheet();
  }
  function closeCall() {
    clearTimeout(state.callTimer);
    clearInterval(state.durationTimer);
    state.callTimer = null;
    state.durationTimer = null;
    state.callState = 'idle';
    state.callId = '';
    var wrap = $('pdCallSheet');
    if (wrap) {
      wrap.hidden = true;
      wrap.innerHTML = '';
    }
    syncLock();
    if (state.callTrigger && state.callTrigger.isConnected) state.callTrigger.focus({ preventScroll: true });
    state.callTrigger = null;
  }
  function syncLock() {
    var open = ($('pdCallSheet') && !$('pdCallSheet').hidden) || ($('pdCancelDialog') && !$('pdCancelDialog').hidden);
    document.body.classList.toggle('pd-lock', !!open);
  }

  function trapFocus(event, container) {
    if (event.key !== 'Tab') return;
    var focusables = Array.prototype.slice.call(container.querySelectorAll('button:not([disabled]):not(.pd-call-backdrop):not(.pd-dialog-backdrop), a[href], [tabindex]:not([tabindex="-1"])')).filter(function (el) {
      return el.getClientRects().length;
    });
    if (!focusables.length) return;
    var first = focusables[0];
    var last = focusables[focusables.length - 1];
    if (event.shiftKey && (document.activeElement === first || !container.contains(document.activeElement))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (document.activeElement === last || !container.contains(document.activeElement))) {
      event.preventDefault();
      first.focus();
    }
  }
  function onKeydown(event) {
    var cancelWrap = $('pdCancelDialog');
    if (cancelWrap && !cancelWrap.hidden) {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeCancel();
        return;
      }
      trapFocus(event, cancelWrap);
      return;
    }
    var callWrap = $('pdCallSheet');
    if (!callWrap || callWrap.hidden) return;
    if (event.key === 'Escape') {
      if (state.callState === 'confirm' || state.callState === 'ended') {
        event.preventDefault();
        closeCall();
      }
      return;
    }
    trapFocus(event, callWrap);
  }
  function onDocumentClick(event) {
    if (event.target.closest('[data-back]')) { goBack(); return; }
    if (event.target.closest('[data-retry]')) { location.reload(); return; }
    if (!store) return;
    var tab = event.target.closest('[data-tab]');
    if (tab) {
      state.tab = tab.getAttribute('data-tab') === 'all' ? 'all' : 'active';
      state.signature = '';
      render();
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    var switchAll = event.target.closest('[data-switch-all]');
    if (switchAll) {
      state.tab = 'all';
      state.signature = '';
      render();
      return;
    }
    var call = event.target.closest('[data-call]');
    if (call) { openCall(call.getAttribute('data-call')); return; }
    var cancel = event.target.closest('[data-cancel]');
    if (cancel) { openCancel(cancel.getAttribute('data-cancel')); return; }
    if (event.target.closest('[data-call-close]')) {
      if (state.callState === 'confirm' || state.callState === 'ended') closeCall();
      return;
    }
    if (event.target.closest('#pdCallConfirm')) { startCall(); return; }
    if (event.target.closest('#pdCallCancel')) { cancelCall(); return; }
    if (event.target.closest('#pdCallHangup')) { hangup(); return; }
    if (event.target.closest('#pdCallDone')) { closeCall(); return; }
    if (event.target.closest('[data-cancel-close]')) { closeCancel(); return; }
    if (event.target.closest('#pdCancelConfirm')) { confirmCancel(); }
  }
  function onAccepted(event) {
    var record = event.detail && event.detail.record;
    if (!record || document.hidden) return;
    if (!overlayOpen()) {
      var name = record.driver && record.driver.name || '驾驶员';
      notify(name + '已接单，可联系驾驶员');
    }
    setTimeout(render, 0);
  }
  function onChanged(event) {
    var detail = event.detail || {};
    if (detail.type === 'timeout' && !document.hidden && !overlayOpen()) notify('请求超时未受理，可返回地图重新发起');
    setTimeout(render, 0);
  }
  function overlayOpen() {
    return !!($('pdCallSheet') && !$('pdCallSheet').hidden) || !!($('pdCancelDialog') && !$('pdCancelDialog').hidden);
  }
  function startPolling() {
    clearInterval(state.pollTimer);
    state.pollTimer = setInterval(function () {
      if (document.hidden || !store) return;
      if ($('pdCallSheet') && !$('pdCallSheet').hidden) return;
      store.sync(pid);
      render();
    }, 5000);
  }
  function cleanup() {
    clearInterval(state.pollTimer);
    clearInterval(state.durationTimer);
    clearTimeout(state.callTimer);
    clearTimeout(state.toastTimer);
  }
  function bind() {
    document.addEventListener('click', onDocumentClick);
    document.addEventListener('keydown', onKeydown);
    window.addEventListener('parallel-driving:accepted', onAccepted);
    window.addEventListener('parallel-driving:changed', onChanged);
    window.addEventListener('storage', function (event) {
      if (event.key && event.key.indexOf('kuwash-parallel-driving-requests-v1:') === 0) setTimeout(render, 0);
    });
    window.addEventListener('pageshow', function () {
      if (!store || !roleAllowed()) return;
      render();
      startPolling();
    });
    document.addEventListener('visibilitychange', function () {
      if (!store || !roleAllowed()) return;
      if (document.hidden) {
        clearInterval(state.pollTimer);
        return;
      }
      store.sync(pid);
      render();
      startPolling();
    });
    window.addEventListener('pagehide', cleanup);
  }

  document.addEventListener('DOMContentLoaded', function () {
    TopCapsule.mount($('capsule'), { title: '平行驾驶请求', back: goBack, onExit: goBack });
    bind();
    if (!store) { renderError(); return; }
    if (!roleAllowed()) { renderPermission(); return; }
    if (state.highlight) {
      var target = store.get(pid, state.highlight);
      if (target && !isActive(target)) state.tab = 'all';
    }
    render();
    startPolling();
  });
})();