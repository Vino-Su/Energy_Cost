(function () {
  'use strict';
  var api = window.MaintenanceTasks;
  var params = new URLSearchParams(location.search);
  var role = api ? api.role : (params.get('role') || 'project-manager');
  var id = params.get('id') || '';
  var project = window.CityStewardCommon ? CityStewardCommon.getCurrentProject() : null;
  var order = null;
  var objectUrls = [];
  var dialogLayer = document.getElementById('dynamicDialogLayer');
  // 完成情况在开始后常驻正文：说明与语音同屏，确认完成直接提交。
  var completeState = { remark: '' };

  function esc(value) { return api && api.esc ? api.esc(value) : String(value == null ? '' : value).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function toast(message) { var el = document.getElementById('toast'); clearTimeout(toast.timer); el.textContent = message; el.classList.add('show'); toast.timer = setTimeout(function () { el.classList.remove('show'); }, 2600); }
  function icon(name) { return api && api.icon ? api.icon(name) : ''; }
  function statusLabel(status) { return { pending: '待处理', running: '进行中', overdue: '已逾期', completed: '已完成', 'late-completed': '逾期完成', invalid: '已失效' }[status] || status || '待处理'; }
  function repairLabel(status) { return { repaired: '已修复', cancelled: '已取消', 'not-fixed': '未修复' }[status] || '已报修'; }
  function finished(t) { return ['completed', 'late-completed', 'invalid'].indexOf(t.status) > -1; }
  function canWrite(t) { return !finished(t) && !!t.ownerId && !!api && t.ownerId === api.actor.id; }
  function activeRepairOf(t) { var repair = api && api.dynamicRepair ? api.dynamicRepair(t) : null; return repair && ['cancelled', 'not-fixed'].indexOf(repair.status) < 0 ? repair : null; }
  function info(key, value) { return '<div class="dynamic-info-row"><span>' + esc(key) + '</span><span>' + esc(value || '—') + '</span></div>'; }
  function infoList(rows) { return '<div class="dynamic-info-list">' + rows.join('') + '</div>'; }
  function revokeUrls() { objectUrls.forEach(function (url) { try { URL.revokeObjectURL(url); } catch (e) {} }); objectUrls = []; }
  function run(action) { return Promise.resolve().then(action).catch(function (error) { toast(error.message); }); }

  function ordersUrl() { return 'maintenance-dynamic-orders.html?role=' + encodeURIComponent(role); }
  function detailBack() {
    var target = params.get('returnUrl');
    if (target) {
      try {
        var url = new URL(target, location.href);
        if (url.origin === location.origin && /\/maintenance-(today|vehicle-tasks|dynamic-orders|task-detail|issue-detail)\.html$/.test(url.pathname)) {
          if (url.pathname.endsWith('/maintenance-today.html')) url.searchParams.set('restore', '1');
          return url.href;
        }
      } catch (e) {}
    }
    return params.get('from') === 'today' && api ? api.todayUrl() : ordersUrl();
  }
  function cleanupScanParam() {
    try {
      var url = new URL(location.href);
      url.searchParams.delete('scanResult');
      history.replaceState(null, '', url.href);
    } catch (e) {}
  }
  function readVerification() { return window.MaintenanceScanSession ? window.MaintenanceScanSession.readVerification(id) : null; }

  function actionOf(t) {
    if (t.action) return t.action;
    var title = String(t.title || t.plan || '');
    var actions = ['更换', '调整', '加注', '清理'];
    for (var i = 0; i < actions.length; i++) if (title.indexOf(actions[i]) === 0) return actions[i];
    return '—';
  }
  function vehicleLabel(t) { return [t.plate, t.network].filter(Boolean).join(' · ') || '未记录'; }

  function prepActions(t) {
    var tools = api && api.taskTools ? api.taskTools(t) : [];
    var materials = api && api.taskMaterials ? api.taskMaterials(t) : [];
    if (!tools.length && !materials.length) return '';
    var items = '';
    if (tools.length) items += '<button type="button" class="identity-action" data-dynamic-tools aria-haspopup="dialog" aria-label="查看所需工具清单">' + icon('wrench') + '</button>';
    if (materials.length) {
      var summary = window.MaintenanceMaterials ? window.MaintenanceMaterials.summarize(materials) : { count: materials.length };
      items += '<button type="button" class="identity-action identity-action-material" data-dynamic-materials aria-label="查看所需物料清单，共 ' + summary.count + ' 项">' + icon('box') + '<span class="identity-action-badge" aria-hidden="true">' + summary.count + '</span></button>';
    }
    return '<div class="identity-actions" role="group" aria-label="作业准备">' + items + '</div>';
  }

  function renderChrome(t) {
    var element = document.getElementById('dynamicDetailChrome');
    element.innerHTML = '<section class="vehicle-identity" aria-label="工单概要"><div class="identity-main"><div class="identity-meta"><span class="identity-network">' + esc(t.network || '—') + '</span><span class="identity-divider" aria-hidden="true">·</span><span class="identity-type">动态运维</span><span class="tag ' + esc(t.status) + '">' + esc(statusLabel(t.status)) + '</span></div><p class="identity-plan">' + esc(t.title || t.plan || '动态运维工单') + '</p></div>' + prepActions(t) + '</section>';
  }

  function completeSection(t) {
    var overdue = t.status === 'overdue';
    var repair = activeRepairOf(t);
    return '<section class="dynamic-detail-section dynamic-complete-section" aria-label="完成情况录入">' +
      '<div class="complete-section-head"><h2 class="dynamic-section-title">完成情况</h2><span class="complete-optional">选填</span></div>' +
      (overdue ? '<div class="notice warning">该工单已逾期，完成后将记为逾期完成。</div>' : '') +
      '<div class="field"><div class="voice-field"><textarea id="dynamicCompletionRemark" maxlength="200" rows="4" placeholder="可记录处置结果或需要说明的情况" aria-label="完成情况">' + esc(completeState.remark) + '</textarea>' + voiceButtonHtml('dynamicCompletionRemark', '完成情况', '已按维护标准完成处置，部件安装牢固，功能正常') + '</div><p class="field-hint voice-hint">点击语音按钮，说出完成情况即可自动填入</p></div>' +
      '<div class="complete-counter"><span data-completion-count>' + completeState.remark.length + '</span>/200</div>' +
      (repair ? '<p class="field-hint">已关联报修单 ' + esc(repair.no) + '，确认完成后工单将归档。</p>' : '') +
      '</section>';
  }

  function renderBody(t) {
    var orderRows = [
      info('工单号', t.orderNo || t.id),
      info('零部件', t.partName || '未填写'),
      info('运维动作', actionOf(t)),
      info('问题描述', t.description || '未填写'),
      info('上报人', t.reporter || '—'),
      info('上报时间', t.reportedAt || '—'),
      info('截止时间', t.deadline || '未设置')
    ];
    var reportMedia = t.reportMedia || [];
    if (reportMedia.length) {
      orderRows.push('<div class="dynamic-info-row"><span>现场材料</span><span class="dynamic-repair-media">' + reportMedia.map(function (file, index) {
        var video = String(file.type || '').indexOf('video/') === 0;
        return '<button type="button" class="issue-media" data-report-media="' + index + '">' + icon(video ? 'video' : 'camera') + '现场' + (video ? '视频' : '照片') + ' ' + (index + 1) + '</button>';
      }).join('') + '</span></div>');
    }
    var html = '<section class="dynamic-detail-section"><h2 class="dynamic-section-title">工单信息</h2>' + infoList(orderRows) + '</section>';

    var execution = [
      info('执行人', t.executor && t.executor !== '—' ? t.executor : '待认领'),
      info('开始时间', t.startedAt || '—'),
      info('车辆核验', t.scanVerifiedAt || (t.scanned ? '已核验' : '—'))
    ];
    if (finished(t)) {
      execution.push(info('完成人', t.completedBy || t.executor || '—'));
      execution.push(info('完成时间', t.completedAt || '—'));
      if (t.endedByRepair) execution.push(info('结束方式', '发起报修'));
      if (t.completionRemark) execution.push(info('完成说明', t.completionRemark));
    }
    html += '<section class="dynamic-detail-section"><h2 class="dynamic-section-title">执行信息</h2>' + infoList(execution) + '</section>';

    if (canWrite(t)) html += completeSection(t);

    var repair = api && api.dynamicRepair ? api.dynamicRepair(t) : null;
    if (repair) {
      var media = repair.media || [];
      var mediaHtml = media.length ? '<div class="dynamic-info-row"><span>现场材料</span><span class="dynamic-repair-media">' + media.map(function (file, index) {
        var video = String(file.type || '').indexOf('video/') === 0;
        return '<button type="button" class="issue-media" data-repair-media="' + index + '">' + icon(video ? 'video' : 'camera') + '现场' + (video ? '视频' : '照片') + ' ' + (index + 1) + '</button>';
      }).join('') + '</span></div>' : '';
      html += '<section class="dynamic-detail-section"><div class="dynamic-repair-head"><h2 class="dynamic-section-title">报修信息</h2><span class="dynamic-repair-status">' + esc(repairLabel(repair.status)) + '</span></div>' + infoList([
        info('报修单号', repair.no),
        info('故障描述', repair.description),
        info('报修人', repair.reporter || '—'),
        info('报修时间', repair.createdAt || '—')
      ]) + mediaHtml + '</section>';
    }
    document.getElementById('dynamicDetailBody').innerHTML = html;
  }

  function renderBar(t) {
    var bar = document.getElementById('dynamicActionBar');
    bar.hidden = false;
    if (finished(t)) {
      var doneRepair = api.dynamicRepair ? api.dynamicRepair(t) : null;
      bar.innerHTML = '<div class="readonly-note">' + (t.status === 'invalid' ? '工单已失效，仅支持查看' : t.endedByRepair && doneRepair ? '已发起报修 · 报修单 ' + esc(doneRepair.no) + '，工单已结束，记录已归档' : '工单已完成' + (t.completedAt ? ' · ' + esc(t.completedAt) : '') + '，记录已归档') + '</div>';
      return;
    }
    if (t.ownerId && t.ownerId !== api.actor.id) {
      bar.innerHTML = '<div class="readonly-note">由 ' + esc(t.executor || '其他人员') + ' 执行，当前仅支持查看</div>';
      return;
    }
    if (!t.ownerId) {
      bar.innerHTML = '<div class="action-hint">点击开始工单，扫码核验目标车辆后开始</div><div class="action-buttons"><button class="primary" type="button" data-start-order>开始工单</button></div>';
      return;
    }
    var repair = activeRepairOf(t);
    bar.innerHTML = '<div class="action-hint">' + (repair ? '已关联报修单 ' + esc(repair.no) + '，请核对处理结果' : '完成情况请在页面中填写，无法现场处理时可发起报修') + '</div><div class="action-buttons">' + (repair ? '' : '<button class="secondary" type="button" data-repair-order>发起报修</button>') + '<button class="primary" type="button" data-confirm-complete>确认完成</button></div>';
  }

  function render() {
    voiceStop(false);
    try {
      order = api ? api.get(id) : null;
      if (!order || order.workOrderType !== 'dynamic' || (project && order.projectId !== project.id)) {
        showEmpty('工单不存在或不属于当前项目', '返回动态运维工单列表', ordersUrl());
        return;
      }
      renderChrome(order);
      renderBody(order);
      renderBar(order);
    } catch (error) {
      showEmpty('工单加载失败', '请刷新后重试', ordersUrl());
      toast(error.message);
    }
  }

  function showEmpty(title, description, href, label) {
    document.getElementById('dynamicDetailChrome').innerHTML = '';
    document.getElementById('dynamicDetailBody').innerHTML = '<div class="dynamic-detail-empty">' + icon('empty') + '<strong>' + esc(title) + '</strong><p>' + esc(description) + '</p>' + (href ? '<a href="' + esc(href) + '">' + esc(label || '返回工单列表') + '</a>' : '') + '</div>';
    var bar = document.getElementById('dynamicActionBar');
    bar.innerHTML = '';
    bar.hidden = true;
  }

  function openDialog(title, content, action, onAction) {
    closeDialog();
    var actions = action ? '<div class="sheet-actions"><button type="button" class="secondary" data-close>取消</button><button type="button" class="primary" data-confirm>' + esc(action) + '</button></div>' : '';
    dialogLayer.innerHTML = '<div class="overlay"><section class="sheet" role="dialog" aria-modal="true" aria-labelledby="dynamicDialogTitle"><div class="sheet-header"><h2 id="dynamicDialogTitle">' + esc(title) + '</h2><button type="button" class="sheet-close" data-close aria-label="关闭弹窗">×</button></div><div class="sheet-body">' + content + '</div>' + actions + '</section></div>';
    document.body.classList.add('modal-open');
    var closeButton = dialogLayer.querySelector('[data-close]');
    if (closeButton) closeButton.focus();
    if (onAction) {
      dialogLayer.querySelector('[data-confirm]').addEventListener('click', function (event) {
        run(function () { return onAction(event.currentTarget); });
      });
    }
  }
  function closeDialog() {
    voiceStop(false);
    revokeUrls();
    dialogLayer.innerHTML = '';
    document.body.classList.remove('modal-open');
  }

  function showTools() {
    var t = api.get(id);
    var tools = api.taskTools(t);
    if (!tools.length) { toast('当前工单暂无所需工具'); return; }
    openDialog('所需工具', '<p>' + esc(vehicleLabel(t)) + '</p><div class="tool-list">' + tools.map(function (name) { return '<div class="tool-list-item">' + icon('wrench') + '<span>' + esc(name) + '</span></div>'; }).join('') + '</div><p class="field-hint">请开始处理前备齐上述工具。</p>');
  }
  function openMaterials() {
    location.href = 'maintenance-materials.html?scope=task&id=' + encodeURIComponent(id) + '&role=' + encodeURIComponent(role) + '&return=' + encodeURIComponent(location.href);
  }

  async function startOrder(button) {
    var verification = readVerification();
    if (!verification) {
      location.href = api.scanUrl('task', id);
      return;
    }
    if (button) { button.disabled = true; button.textContent = '开始中…'; }
    try {
      await api.startTask(id, verification);
      if (window.MaintenanceScanSession) MaintenanceScanSession.clearVerification(id);
      cleanupScanParam();
      render();
      toast('工单已开始，车辆核验通过');
    } catch (error) {
      order = api.get(id);
      render();
      throw error;
    }
  }

  async function confirmComplete(button) {
    var fresh = api.get(id);
    if (!fresh) throw new Error('工单不存在');
    var field = document.getElementById('dynamicCompletionRemark');
    var remark = field ? field.value : completeState.remark;
    completeState.remark = remark;
    button.disabled = true;
    button.textContent = '提交中…';
    try {
      await api.completeDynamic(id, remark);
    } catch (error) {
      button.disabled = false;
      button.textContent = '确认完成';
      order = api.get(id);
      voiceStop(false);
      render();
      throw error;
    }
    completeState.remark = '';
    voiceStop(false);
    render();
    toast('工单已完成');
  }

  // 问题描述语音输入：以按钮状态和固定转写文本模拟语音录入，与日常维护报修保持一致。
  var voiceState = null;
  function voiceButtonHtml(inputId, label, text) {
    return '<button type="button" class="voice-btn" data-voice-input="' + inputId + '" data-voice-text="' + esc(text || '现场发现部件存在异常，需检查后处置') + '" aria-label="语音输入' + esc(label) + '" aria-pressed="false">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M9 21h6"/></svg>' +
      '<span class="voice-text">语音</span><span class="voice-dot" hidden></span></button>';
  }
  function voiceHintOf(button) { var field = button.closest('.field'); return field && field.querySelector('.voice-hint'); }
  function voiceStop(append) {
    if (!voiceState) return;
    var state = voiceState;
    voiceState = null;
    clearTimeout(state.timer);
    state.button.classList.remove('voice-btn-rec');
    state.button.setAttribute('aria-pressed', 'false');
    state.button.querySelector('.voice-text').textContent = '语音';
    var dot = state.button.querySelector('.voice-dot');
    if (dot) dot.hidden = true;
    if (state.hint) state.hint.textContent = '点击语音按钮，说出内容即可自动填入';
    if (append && state.input) {
      var limit = Number(state.input.getAttribute('maxlength')) || 500;
      var addition = state.button.dataset.voiceText || '现场发现部件存在异常，需检查后处置';
      var current = state.input.value.trim();
      state.input.value = (current ? current + ' ' + addition : addition).slice(0, limit);
      try { state.input.dispatchEvent(new Event('input', { bubbles: true })); } catch (e) {}
      toast('语音已识别并填入');
    }
  }
  function voiceToggle(button) {
    if (voiceState && voiceState.button === button) { voiceStop(true); return; }
    if (voiceState) voiceStop(true);
    var input = document.getElementById(button.dataset.voiceInput);
    if (!input) return;
    var hint = voiceHintOf(button);
    button.classList.add('voice-btn-rec');
    button.setAttribute('aria-pressed', 'true');
    button.querySelector('.voice-text').textContent = '结束';
    button.querySelector('.voice-dot').hidden = false;
    if (hint) hint.textContent = '正在聆听，请说出内容……';
    voiceState = { button: button, input: input, hint: hint, timer: setTimeout(function () { voiceStop(true); }, 4000) };
  }
  // 动态工单发起报修与日常维护统一：单弹窗、顶部基础信息、问题描述必填、材料选填，单步提交。
  function openRepairDialog() {
    var t = api.get(id);
    if (!t) { toast('工单不存在'); return; }
    if (finished(t)) { toast('工单已结束，当前仅支持查看'); return; }
    if (!t.ownerId) { toast('请先开始工单'); return; }
    if (t.ownerId !== api.actor.id) { toast('工单由其他人员执行，当前仅支持查看'); return; }
    var picked = [];
    var content = '<div class="report-form"><div class="report-base info-list">' +
      '<div class="info-row"><span>车辆</span><span>' + esc(vehicleLabel(t)) + '</span></div>' +
      '<div class="info-row"><span>工单号</span><span>' + esc(t.orderNo || t.id) + '</span></div>' +
      '<div class="info-row"><span>工单内容</span><span>' + esc(t.title || t.plan || '—') + '</span></div>' +
      '</div>' +
      '<label class="field"><span><b class="required">*</b>问题描述</span><div class="voice-field"><textarea id="dynamicRepairNote" aria-label="问题描述" maxlength="500" rows="4" placeholder="说明现场发现的问题和需要的处置">' + esc(t.description || '') + '</textarea>' + voiceButtonHtml('dynamicRepairNote', '问题描述') + '</div><p class="field-hint voice-hint">点击语音按钮，说出内容即可自动填入</p></label>' +
      '<div class="field"><span>现场照片 / 视频 <span class="optional">选填</span></span><div class="capture-actions">' +
      '<label class="capture-label">' + icon('camera') + '上传照片<input class="capture-input" type="file" accept="image/*" multiple data-repair-capture="photo" aria-label="上传照片"></label>' +
      '<label class="capture-label">' + icon('video') + '上传视频<input class="capture-input" type="file" accept="video/*" multiple data-repair-capture="video" aria-label="上传视频"></label>' +
      '</div><div class="media-grid" id="dynamicRepairMedia"></div></div>' +
      '<p class="field-hint">' + (t.status === 'overdue' ? '该工单已逾期，提交报修后记为逾期完成。' : '提交后生成报修单，工单立即结束，后续由售后处理。') + '</p></div>';
    openDialog('故障报修', content, '提交报修', async function (button) {
      var field = document.getElementById('dynamicRepairNote');
      var note = field ? field.value.trim() : '';
      if (!note) {
        if (field) {
          field.focus();
          field.classList.add('error-target');
          setTimeout(function () { field.classList.remove('error-target'); }, 2500);
        }
        toast('请填写问题描述');
        return;
      }
      if (note.length > 500) { toast('问题描述最多500字'); return; }
      button.disabled = true;
      button.textContent = '提交中…';
      try {
        await api.repairDynamic(id, { description: note, files: picked.map(function (item) { return item.file; }) });
      } catch (error) {
        button.disabled = false;
        button.textContent = '提交报修';
        throw error;
      }
      closeDialog();
      render();
      toast('报修已提交，工单已结束');
    });
    var grid = dialogLayer.querySelector('#dynamicRepairMedia');
    function drawFiles() {
      if (!grid) return;
      grid.innerHTML = picked.map(function (item, index) {
        var video = String(item.file.type || '').indexOf('video/') === 0;
        return '<div class="media-tile">' + (video ? '<video muted playsinline preload="metadata" src="' + item.url + '"></video>' : '<img alt="待提交现场照片" src="' + item.url + '">') + '<span class="media-kind">' + (video ? '视频' : '照片') + '</span><button type="button" class="media-delete" data-remove-repair-file="' + index + '" aria-label="移除现场材料">×</button></div>';
      }).join('');
    }
    dialogLayer.querySelectorAll('[data-repair-capture]').forEach(function (input) {
      input.addEventListener('change', function () {
        var kind = input.dataset.repairCapture;
        Array.prototype.slice.call(input.files || []).forEach(function (file) {
          if (picked.length >= 6) { toast('最多添加 6 份现场材料'); return; }
          var type = String(file.type || '');
          if (kind === 'video' ? type.indexOf('video/') !== 0 : type.indexOf('image/') !== 0) { toast('请选择对应的照片或视频'); return; }
          var url = URL.createObjectURL(file);
          objectUrls.push(url);
          picked.push({ file: file, url: url });
        });
        input.value = '';
        drawFiles();
      });
    });
    grid.addEventListener('click', function (event) {
      var button = event.target.closest('[data-remove-repair-file]');
      if (!button) return;
      var removed = picked.splice(Number(button.dataset.removeRepairFile), 1)[0];
      if (removed) { try { URL.revokeObjectURL(removed.url); } catch (e) {} }
      drawFiles();
    });
  }

  // 先打开弹窗再创建预览地址，避免 openDialog 关闭旧弹窗时提前释放新地址。
  async function previewReportMedia(index) {
    var t = api.get(id);
    var file = t && (t.reportMedia || [])[index];
    if (!file) throw new Error('现场材料不存在');
    var blob = await api.mediaStore('get', file.key);
    if (!blob) throw new Error('现场附件不可用，请重新上传');
    var video = String(file.type || '').indexOf('video/') === 0;
    openDialog('现场材料', '<div id="dynamicPreviewHolder"></div>');
    var holder = document.getElementById('dynamicPreviewHolder');
    if (!holder) return;
    var url = URL.createObjectURL(blob);
    objectUrls.push(url);
    holder.innerHTML = video ? '<video class="preview-media" controls playsinline src="' + url + '"></video>' : '<img class="preview-media" alt="现场材料" src="' + url + '">';
  }

  async function previewRepairMedia(index) {
    var t = api.get(id);
    var repair = api.dynamicRepair(t);
    var file = repair && (repair.media || [])[index];
    if (!file) throw new Error('现场材料不存在');
    var blob = await api.mediaStore('get', file.key);
    if (!blob) throw new Error('现场附件不可用，请重新上传');
    var video = String(file.type || '').indexOf('video/') === 0;
    openDialog('现场材料', '<div id="dynamicPreviewHolder"></div>');
    var holder = document.getElementById('dynamicPreviewHolder');
    if (!holder) return;
    var url = URL.createObjectURL(blob);
    objectUrls.push(url);
    holder.innerHTML = video ? '<video class="preview-media" controls playsinline src="' + url + '"></video>' : '<img class="preview-media" alt="现场材料" src="' + url + '">';
  }

  function bind() {
    document.getElementById('dynamicActionBar').addEventListener('click', function (event) {
      var button = event.target.closest('button');
      if (!button) return;
      if (button.hasAttribute('data-start-order')) run(function () { return startOrder(button); });
      else if (button.hasAttribute('data-confirm-complete')) run(function () { return confirmComplete(button); });
      else if (button.hasAttribute('data-repair-order')) openRepairDialog();
    });
    document.getElementById('dynamicDetailChrome').addEventListener('click', function (event) {
      var button = event.target.closest('button');
      if (!button) return;
      if (button.hasAttribute('data-dynamic-tools')) showTools();
      else if (button.hasAttribute('data-dynamic-materials')) openMaterials();
    });
    document.getElementById('dynamicDetailBody').addEventListener('click', function (event) {
      var voiceButton = event.target.closest('[data-voice-input]');
      if (voiceButton) { voiceToggle(voiceButton); return; }
      var button = event.target.closest('button');
      if (!button) return;
      if (button.hasAttribute('data-report-media')) run(function () { return previewReportMedia(Number(button.dataset.reportMedia)); });
      else if (button.hasAttribute('data-repair-media')) run(function () { return previewRepairMedia(Number(button.dataset.repairMedia)); });
    });
    document.getElementById('dynamicDetailBody').addEventListener('input', function (event) {
      var field = event.target.closest('#dynamicCompletionRemark');
      if (!field) return;
      completeState.remark = field.value;
      var count = document.querySelector('[data-completion-count]');
      if (count) count.textContent = String(field.value.length);
    });
    dialogLayer.addEventListener('click', function (event) {
      if (event.target.closest('[data-close]') || event.target.classList.contains('overlay')) { closeDialog(); return; }
      var voiceButton = event.target.closest('[data-voice-input]');
      if (voiceButton) voiceToggle(voiceButton);
    });
    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && dialogLayer.children.length) closeDialog();
    });
    window.addEventListener('storage', function (event) {
      if (api && event.key === api.key) {
        if (dialogLayer.children.length || completeState.remark) { toast('工单状态已变化，提交前将重新校验'); return; }
        render();
      }
    });
    window.addEventListener('pageshow', function (event) { if (event.persisted) render(); });
  }

  document.addEventListener('DOMContentLoaded', function () {
    if (window.TopCapsule) {
      var goBack = function () { location.href = detailBack(); };
      TopCapsule.mount(document.getElementById('capsule'), { title: '动态运维工单详情', back: goBack, onExit: goBack });
    }
    if (!api || !['project-manager', 'safety-officer'].includes(role)) {
      showEmpty('当前角色没有动态运维工单权限', '请选择项目经理或应急运维员后查看', 'city-steward-home.html?choose=1', '选择工作角色');
      return;
    }
    bind();
    render();
    if (params.get('scanResult') === '1') {
      var verification = readVerification();
      if (verification && order && !order.ownerId) {
        run(function () { return startOrder(null); });
      } else if (verification) {
        cleanupScanParam();
        toast('车辆核验通过');
      }
    }
  });
})();
