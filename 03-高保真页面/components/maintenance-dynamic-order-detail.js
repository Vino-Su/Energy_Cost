(function () {
  'use strict';
  var api = window.MaintenanceTasks;
  var params = new URLSearchParams(location.search);
  var role = api ? api.role : (params.get('role') || 'project-manager');
  var id = params.get('id') || '';
  var project = window.CityStewardCommon ? CityStewardCommon.getCurrentProject() : null;
  var order = null;
  var objectUrls = [];
  var repairForm = null;
  var repairMedia = null;
  var dialogDirtyCheck = null;
  var dialogSubmitting = false;
  var dialogLayer = document.getElementById('dynamicDialogLayer');
  // 完成情况改为点击确认完成后在弹窗内填写；草稿保留到提交成功或任务转派/终止。
  var completeState = { remark: '' };

  function esc(value) { return api && api.esc ? api.esc(value) : String(value == null ? '' : value).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function toast(message) { var el = document.getElementById('toast'); clearTimeout(toast.timer); el.textContent = message; el.classList.add('show'); toast.timer = setTimeout(function () { el.classList.remove('show'); }, 2600); }
  function icon(name) { return api && api.icon ? api.icon(name) : ''; }
  function statusLabel(status) { return { pending: '待处理', running: '进行中', overdue: '已逾期', completed: '已完成', 'late-completed': '逾期完成', transferred: '已转派', terminated: '已终止', invalid: '已失效' }[status] || status || '待处理'; }
  function repairLabel(status) { return { repaired: '已修复', cancelled: '已取消', 'not-fixed': '未修复' }[status] || '已报修'; }
  function finished(t) { return ['completed', 'late-completed', 'transferred', 'terminated', 'invalid'].indexOf(t.status) > -1; }
  // 转派 / 终止操作记录：随任务持久化，用于详情回显原因、操作人与操作时间。
  function actionRecordOf(t) { return api && api.taskActionRecord ? api.taskActionRecord(t) : null; }
  function canWrite(t) { return !finished(t) && !!t.ownerId && !!api && t.ownerId === api.actor.id; }
  function activeRepairOf(t) { var repair = api && api.dynamicRepair ? api.dynamicRepair(t) : null; return repair && ['cancelled', 'not-fixed'].indexOf(repair.status) < 0 ? repair : null; }
  function info(key, value) { return '<div class="dynamic-info-row"><span>' + esc(key) + '</span><span>' + esc(value || '—') + '</span></div>'; }
  function infoHtml(key, html) { return '<div class="dynamic-info-row"><span>' + esc(key) + '</span><span>' + html + '</span></div>'; }
  // 任务等级：紧急/一般；存量缺失或非法值按一般兜底展示。
  function levelKey(t) { return t && (t.orderLevel === 'urgent' || t.orderLevel === '紧急') ? 'urgent' : 'normal'; }
  function levelHtml(t) { var urgent = levelKey(t) === 'urgent'; return '<span class="dynamic-level' + (urgent ? ' is-urgent' : '') + '">' + (urgent ? '紧急' : '一般') + '</span>'; }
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

  // 上报方按来源展示人员、车辆或系统；车机上报展示车辆，原AI识别来源归入车机上报。
  function reportParty(t) {
    var reporter = String(t.reporter || '').trim();
    if (reporter && reporter !== '系统') return reporter;
    var source = t.sourceType === 'ai' ? 'vehicle-fault' : t.sourceType;
    if (source === 'vehicle-fault') return '车辆 ' + (t.network || t.plate || '—');
    if (source === 'supply') return '补给预警系统';
    return reporter || '—';
  }
  
  // 车辆实时位置与物料入口：工具清单统一在物料清单中查看，不再单设工具按钮。
  function prepActions(t) {
    var materials = api && api.taskMaterials ? api.taskMaterials(t) : [];
    var items = '';
    if (t.network) items += '<button type="button" class="identity-action" data-dynamic-location aria-label="查看车辆实时位置">' + icon('locate') + '</button>';
    if (materials.length) {
      var summary = window.MaintenanceMaterials ? window.MaintenanceMaterials.summarize(materials) : { count: materials.length };
      items += '<button type="button" class="identity-action identity-action-material" data-dynamic-materials aria-label="查看所需物料清单，共 ' + summary.count + ' 项">' + icon('box') + '<span class="identity-action-badge" aria-hidden="true">' + summary.count + '</span></button>';
    }
    if (!items) return '';
    return '<div class="identity-actions" role="group" aria-label="车辆快捷入口">' + items + '</div>';
  }

  function renderChrome(t) {
    var element = document.getElementById('dynamicDetailChrome');
    element.innerHTML = '<section class="vehicle-identity" aria-label="任务概要"><div class="identity-main"><div class="identity-meta"><span class="identity-network">' + esc(t.network || '—') + '</span><span class="identity-divider" aria-hidden="true">·</span><span class="identity-type">即时运维</span>' + (api.dynamicTypeTag ? api.dynamicTypeTag(t) : '') + '<span class="tag ' + esc(t.status) + '">' + esc(statusLabel(t.status)) + '</span></div><p class="identity-plan">' + esc(t.title || t.plan || '即时运维任务') + '</p></div>' + prepActions(t) + '</section>';
  }

  function completeDialogHtml(t) {
    var overdue = t.status === 'overdue';
    var repair = activeRepairOf(t);
    return '<div class="complete-dialog">' +
      '<p class="complete-dialog-task"><span>' + esc(t.orderNo || t.id) + '</span>' + esc(t.title || t.plan || '即时运维任务') + '</p>' +
      (overdue ? '<div class="notice warning">该任务已逾期，完成后将记为逾期完成。</div>' : '') +
      '<div class="field"><span>完成情况<span class="optional">选填</span></span>' +
      '<div class="voice-field"><textarea id="dynamicCompletionRemark" maxlength="200" rows="4" placeholder="可记录处置结果或需要说明的情况" aria-label="完成情况">' + esc(completeState.remark) + '</textarea>' + voiceButtonHtml('dynamicCompletionRemark', '完成情况', '已按维护标准完成处置，部件安装牢固，功能正常') + '</div>' +
      '<p class="field-hint voice-hint">点击语音按钮，说出完成情况即可自动填入</p></div>' +
      '<div class="complete-counter"><span data-completion-count>' + completeState.remark.length + '</span>/200</div>' +
      (repair ? '<p class="field-hint">已关联报修单 ' + esc(repair.no) + '，确认完成后任务将归档。</p>' : '') +
      '</div>';
  }
  function openCompleteDialog() {
    var t = api.get(id);
    if (!t) { toast('任务不存在'); return; }
    if (finished(t)) { toast('任务已结束，当前仅支持查看'); return; }
    if (!t.ownerId) { toast('请先开始任务'); return; }
    if (t.ownerId !== api.actor.id) { toast('任务由其他人员执行，当前仅支持查看'); return; }
    openDialog('确认完成', completeDialogHtml(t), '确认完成', submitCompletion);
  }
  async function submitCompletion(button) {
    button.disabled = true;
    button.textContent = '提交中…';
    dialogSubmitting = true;
    try {
      await api.completeDynamic(id, completeState.remark);
    } catch (error) {
      dialogSubmitting = false;
      button.disabled = false;
      button.textContent = '确认完成';
      voiceStop(false);
      order = api.get(id);
      if (order) { renderChrome(order); renderBody(order); renderBar(order); }
      throw error;
    }
    completeState.remark = '';
    closeDialog();
    render();
    revealCompletion();
    toast('任务已完成');
  }

  // 非本人执行或已结束时，有完成说明才只读展示；无完成说明整块隐藏。
  function completedSection(t) {
    var remark = String(t.completionRemark || '').trim();
    return '<section class="dynamic-detail-section dynamic-complete-section is-readonly" aria-label="完成情况">' +
      '<div class="complete-section-head"><h2 class="dynamic-section-title">完成情况</h2></div>' +
      '<div class="complete-readonly' + (remark ? '' : ' is-empty') + '">' + esc(remark || '未填写') + '</div>' +
      '</section>';
  }

  // 确认完成后定位到完成情况，确保刚填写的完成内容在详情中直接可见。
  function revealCompletion() {
    var section = document.querySelector('.dynamic-complete-section');
    if (!section || !section.scrollIntoView) return;
    var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    section.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' });
  }

  // 分配信息由站内系统写入，APP 只读展示；无分配记录时整块隐藏，任务截止时间不单独展示。
  function assignmentSection(t) {
    if (!t.assignedAt && !t.assignedBy) return '';
    var rows = [
      info('分配人', t.assignedBy || '—'),
      info('分配方式', t.assignType === 'smart' ? '智能分配' : '人工分配'),
      info('分配时间', t.assignedAt || '—'),
      info('执行人', t.executor && t.executor !== '—' ? t.executor : '—'),
      info('任务截止时间', t.deadline || '未设置')
    ];
    return '<section class="dynamic-detail-section" aria-label="分配信息"><h2 class="dynamic-section-title">分配信息</h2>' + infoList(rows) + '</section>';
  }

  function hasCompletionRemark(t) { return String(t && t.completionRemark || '').trim().length > 0; }

  function mediaChip(file, index, attr, labelIndex) {
    var video = String(file && file.type || '').indexOf('video/') === 0;
    return '<button type="button" class="issue-media" data-' + attr + '="' + index + '">' + icon(video ? 'video' : 'camera') + '现场' + (video ? '视频' : '照片') + ' ' + ((labelIndex == null ? index : labelIndex) + 1) + '</button>';
  }
  function mediaChips(list, attr, wrapper) {
    if (!list || !list.length) return '';
    var tag = wrapper || 'div';
    return '<' + tag + ' class="timeline-media">' + list.map(function (file, index) {
      return mediaChip(file, index, attr);
    }).join('') + '</' + tag + '>';
  }
  // 现场照片、现场视频拆分为独立字段：按类型筛选并用原材料下标预览，标签分别从 1 编号。
  function typedMediaChips(t, kind, attr) {
    var list = t && t.reportMedia ? t.reportMedia : [], items = [];
    list.forEach(function (file, index) {
      var video = String(file && file.type || '').indexOf('video/') === 0;
      if ((kind === 'video') === video) items.push({ file: file, index: index });
    });
    if (!items.length) return '未上传';
    return '<span class="timeline-media">' + items.map(function (item, i) {
      return mediaChip(item.file, item.index, attr, i);
    }).join('') + '</span>';
  }

  function timelineNode(kind, title, meta, detail, badge) {
    return '<li class="timeline-item is-' + kind + '">' +
      '<span class="timeline-dot" aria-hidden="true"></span>' +
      '<div class="timeline-body">' +
      '<div class="timeline-head"><span class="timeline-title">' + esc(title) + '</span>' + (badge || '') + '</div>' +
      (meta ? '<p class="timeline-meta">' + meta + '</p>' : '') +
      (detail || '') +
      '</div></li>';
  }

  // 时间线仅展示已发生事件，按实际发生时间倒序；同一时间按结束、转派/终止、报修、执行、分配、上报倒排。
  function timelineHtml(t) {
    var events = [];
    var sourceTag = api.dynamicSourceTag ? api.dynamicSourceTag(t) : '';
    events.push({
      seq: 1,
      at: t.reportedAt || '',
      html: timelineNode('report', '任务上报', esc(t.reportedAt || '—') + ' · ' + esc(reportParty(t)),
        (sourceTag ? '<div class="timeline-tags">' + sourceTag + '</div>' : '') + mediaChips(t.reportMedia, 'report-media'))
    });
    if (t.assignedAt) {
      var executor = t.executor && t.executor !== '—' ? t.executor : '待认领';
      var assignDetail = '分配人 ' + esc(t.assignedBy || '—') + ' → 执行人 ' + esc(executor) + ' · ' + (t.assignType === 'smart' ? '智能分配' : '人工分配');
      events.push({
        seq: 2,
        at: t.assignedAt,
        html: timelineNode('assign', '任务分配', esc(t.assignedAt) + ' · ' + esc(executor), '<p class="timeline-text">' + assignDetail + '</p>')
      });
    }
    if (t.startedAt) {
      var verified = t.scanVerifiedAt ? '已核验 · ' + t.scanVerifiedAt : t.scannedAt ? '已核验 · ' + t.scannedAt : t.scanned ? '已核验' : '—';
      events.push({
        seq: 3,
        at: t.startedAt,
        html: timelineNode('execute', '任务执行', esc(t.startedAt) + ' · ' + esc(t.executor || '—'), '<p class="timeline-text">车辆核验：' + esc(verified) + '</p>')
      });
    }
    var repair = api.dynamicRepair ? api.dynamicRepair(t) : null;
    if (repair) {
      var repairDetail = '<p class="timeline-text">' + esc(repair.description || '未填写故障描述') + '</p>' +
        '<p class="timeline-text">报修人 ' + esc(repair.reporter || '—') + ' · 状态 ' + esc(repairLabel(repair.status)) + '</p>' +
        RepairReport.summary(repair) + mediaChips(repair.media, 'repair-media');
      events.push({
        seq: 4,
        at: repair.createdAt || '',
        html: timelineNode('repair', '故障报修', esc(repair.createdAt || '—') + ' · 报修单 ' + esc(repair.no || '—'), repairDetail)
      });
    }
    if (t.completedAt) {
      var badge = t.status === 'late-completed' ? '<span class="timeline-badge">逾期完成</span>' : '';
      var completionText = String(t.completionRemark || '').trim();
      events.push({
        seq: 5,
        at: t.completedAt,
        html: timelineNode('end', '任务结束', esc(t.completedAt) + ' · ' + esc(t.completedBy || t.executor || '—'), '<p class="timeline-text">结束方式：' + (t.endedByRepair ? '发起报修' : '确认完成') + '</p>' + (completionText ? '<p class="timeline-text">完成情况：' + esc(completionText).replace(/\n/g, '<br>') + '</p>' : ''), badge)
      });
    }
    var actionRecord = actionRecordOf(t);
    if (actionRecord) {
      events.push({
        seq: 6,
        at: actionRecord.at || '',
        html: timelineNode('action', actionRecord.type === 'transfer' ? '任务转派' : '任务终止', esc(actionRecord.at || '—') + ' · ' + esc(actionRecord.operator || '—'), '<p class="timeline-text">' + esc(actionRecord.reason) + '</p>')
      });
    }
    events.sort(function (a, b) {
      var byTime = String(b.at).localeCompare(String(a.at));
      return byTime || (b.seq - a.seq);
    });
    return '<ol class="dynamic-timeline" aria-label="任务事件时间线">' + events.map(function (event) { return event.html; }).join('') + '</ol>';
  }

  function renderBody(t) {
    var orderRows = [
      info('任务编号', t.orderNo || t.id),
      info('任务类型', api.dynamicType ? api.dynamicType(t).label : '车辆运维类'),
      info('任务来源', api.dynamicSource ? api.dynamicSource(t).label : '人工上报'),
      infoHtml('紧急程度', levelHtml(t)),
      info('零部件', t.partName || '未填写'),
      info('问题描述', t.description || '未填写'),
      infoHtml('现场照片', typedMediaChips(t, 'image', 'report-media')),
      infoHtml('现场视频', typedMediaChips(t, 'video', 'report-media')),
      info('上报方', reportParty(t)),
      info('上报时间', t.reportedAt || '—')
    ];
    var actionRecord = actionRecordOf(t);
    if (actionRecord) {
      orderRows.push(info(actionRecord.type === 'transfer' ? '转派原因' : '终止原因', actionRecord.reason));
      orderRows.push(info('操作人', actionRecord.operator || '—'));
      orderRows.push(info('操作时间', actionRecord.at || '—'));
    }
    var supplyInfo = t.sourceType === 'supply' && window.MaintenanceSupplyPoint
      ? MaintenanceSupplyPoint.cardHtml(t.network, { view: true, showEmpty: true }) : '';
    var html = '<section class="dynamic-detail-section"><h2 class="dynamic-section-title">任务信息</h2>' + supplyInfo + infoList(orderRows) + '</section>';
    html += assignmentSection(t);
    if (hasCompletionRemark(t)) html += completedSection(t);
    html += '<section class="dynamic-detail-section"><h2 class="dynamic-section-title">任务时间线</h2>' + timelineHtml(t) + '</section>';
    document.getElementById('dynamicDetailBody').innerHTML = html;
  }

  // 更多操作：待处理与进行中任务均可转派或终止，菜单在操作栏上方展开。
  function taskMoreHtml() {
    return '<div class="action-more">' +
      '<button type="button" class="action-more__btn" data-order-more aria-label="更多任务操作" aria-haspopup="menu" aria-expanded="false" title="更多操作">' +
        '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>' +
      '</button>' +
      '<div class="action-more__menu" data-order-more-menu role="menu" hidden>' +
        '<button type="button" role="menuitem" data-order-action="transfer">转派任务</button>' +
        '<button type="button" role="menuitem" data-order-action="terminate">终止任务</button>' +
      '</div></div>';
  }
  function openTaskAction(type) {
    var isTransfer = type === 'transfer';
    api.openTaskActionDialog({
      title: isTransfer ? '转派任务' : '终止任务',
      desc: isTransfer ? '提交后任务将转派给其他运维人员，当前任务不再由本人执行。' : '提交后任务将终止，终止操作不可恢复，请确认原因填写准确。',
      label: isTransfer ? '转派原因' : '终止原因',
      danger: !isTransfer,
      successText: isTransfer ? '任务已转派' : '任务已终止',
      onSubmit: function (reason) {
        return api.actionTask(id, type, reason).then(function () { completeState.remark = ''; render(); });
      }
    });
  }
  function closeOrderMenu() {
    var bar = document.getElementById('dynamicActionBar');
    if (!bar) return;
    bar.querySelectorAll('[data-order-more-menu]').forEach(function (menu) { menu.hidden = true; });
    bar.querySelectorAll('[data-order-more]').forEach(function (button) { button.setAttribute('aria-expanded', 'false'); });
  }
  function toggleOrderMenu(button) {
    var more = button.closest('.action-more'), menu = more && more.querySelector('[data-order-more-menu]');
    if (!menu) return;
    var open = menu.hidden;
    closeOrderMenu();
    if (open) { menu.hidden = false; button.setAttribute('aria-expanded', 'true'); }
  }

  function renderBar(t) {
    var bar = document.getElementById('dynamicActionBar');
    bar.hidden = false;
    if (finished(t)) {
      var doneRepair = api.dynamicRepair ? api.dynamicRepair(t) : null;
      var record = actionRecordOf(t), note;
      if (t.status === 'invalid') note = '任务已失效，仅支持查看';
      else if (t.status === 'transferred') note = '任务已转派' + (record && record.at ? ' · ' + record.at : '') + '，记录已归档';
      else if (t.status === 'terminated') note = '任务已终止' + (record && record.at ? ' · ' + record.at : '') + '，记录已归档';
      else note = t.endedByRepair && doneRepair ? '已发起报修 · 报修单 ' + esc(doneRepair.no) + '，任务已结束，记录已归档' : '任务已完成' + (t.completedAt ? ' · ' + esc(t.completedAt) : '') + '，记录已归档';
      bar.innerHTML = '<div class="readonly-note">' + note + '</div>';
      return;
    }
    if (t.ownerId && t.ownerId !== api.actor.id) {
      bar.innerHTML = '<div class="readonly-note">由 ' + esc(t.executor || '其他人员') + ' 执行，当前仅支持查看</div>';
      return;
    }
    if (!t.ownerId) {
      bar.innerHTML = '<div class="action-hint">点击开始任务，扫码核验目标车辆后开始</div><div class="action-buttons">' + taskMoreHtml() + '<button class="primary" type="button" data-start-order>开始任务</button></div>';
      return;
    }
    var repair = activeRepairOf(t);
    bar.innerHTML = '<div class="action-hint">' + (repair ? '已关联报修单 ' + esc(repair.no) + '，请核对处理结果' : '点击确认完成填写完成情况，无法现场处理时可发起报修') + '</div><div class="action-buttons">' + taskMoreHtml() + (repair ? '' : '<button class="secondary" type="button" data-repair-order>发起报修</button>') + '<button class="primary" type="button" data-confirm-complete>确认完成</button></div>';
  }

  function render() {
    voiceStop(false);
    try {
      order = api ? api.get(id) : null;
      if (!order || order.workOrderType !== 'dynamic' || (project && order.projectId !== project.id)) {
        showEmpty('任务不存在或不属于当前项目', '返回即时运维任务列表', ordersUrl());
        return;
      }
      if (!dialogLayer.children.length && !canWrite(order)) completeState.remark = '';
      renderChrome(order);
      renderBody(order);
      renderBar(order);
    } catch (error) {
      showEmpty('任务加载失败', '请刷新后重试', ordersUrl());
      toast(error.message);
    }
  }

  function showEmpty(title, description, href, label) {
    document.getElementById('dynamicDetailChrome').innerHTML = '';
    document.getElementById('dynamicDetailBody').innerHTML = '<div class="dynamic-detail-empty">' + icon('empty') + '<strong>' + esc(title) + '</strong><p>' + esc(description) + '</p>' + (href ? '<a href="' + esc(href) + '">' + esc(label || '返回任务列表') + '</a>' : '') + '</div>';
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
    dialogDirtyCheck = null;
    dialogSubmitting = false;
    if (repairForm) { repairForm.destroy(); repairForm = null; }
    if (repairMedia) { repairMedia.destroy(); repairMedia = null; }
    revokeUrls();
    dialogLayer.innerHTML = '';
    document.body.classList.remove('modal-open');
  }

  function openLocation() {
    var t = api.get(id);
    if (!t.network) { toast('车辆编号缺失，无法查看实时位置'); return; }
    if (!window.MaintenanceVehicleLocation) { toast('车辆实时位置暂不可用'); return; }
    window.MaintenanceVehicleLocation.open(t.network, t.plate || '');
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
      toast('任务已开始，车辆核验通过');
    } catch (error) {
      order = api.get(id);
      render();
      throw error;
    }
  }

  // 问题描述语音输入：以按钮状态和固定转写文本模拟语音录入，与周期运维报修保持一致。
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
  // 即时任务发起报修与周期运维统一：单弹窗、顶部基础信息、问题描述必填、材料选填，单步提交。
  function openRepairDialog() {
    var t = api.get(id);
    if (!t) { toast('任务不存在'); return; }
    if (finished(t)) { toast('任务已结束，当前仅支持查看'); return; }
    if (!t.ownerId) { toast('请先开始任务'); return; }
    if (t.ownerId !== api.actor.id) { toast('任务由其他人员执行，当前仅支持查看'); return; }
    var problemHtml = '<label class="rr-field"><span class="rr-label"><span class="rr-required">*</span>问题描述</span>' +
      '<div class="voice-field"><textarea class="textarea-field" id="dynamicRepairNote" aria-label="问题描述" maxlength="300" rows="4" placeholder="说明现场发现的问题和需要的处置">' + esc(t.description || '') + '</textarea>' + voiceButtonHtml('dynamicRepairNote', '问题描述') + '</div>' +
      '<p class="rr-hint voice-hint">点击语音按钮，说出内容即可自动填入</p><span class="rr-error" data-rr-error="description" hidden></span></label>' +
      RepairReport.mediaHtml({ max: 6, label: '现场照片 / 视频', hint: '选填，最多 6 份' });
    var content = '<div class="report-form">' + RepairReport.html({
      mode: 'sheet',
      lockVehicle: true,
      network: String(t.network),
      contextHtml: '<p class="rr-hint">任务编号：' + esc(t.orderNo || t.id) + '</p><p class="rr-hint">任务内容：' + esc(t.title || t.plan || '—') + '</p>',
      problemHtml: problemHtml
    }) + '</div>';
    openDialog('故障报修', content, '提交报修', async function (button) {
      var field = document.getElementById('dynamicRepairNote');
      var note = field ? field.value.trim() : '';
      var slot = dialogLayer.querySelector('[data-rr-error="description"]');
      var descInvalid = note.length < 10 || note.length > 300, report = null, formError = null;
      if (slot) { slot.textContent = '请填写 10~300 字的问题描述'; slot.hidden = !descInvalid; }
      if (field) field.classList.toggle('error-target', descInvalid);
      try { report = repairForm.read(); } catch (error) { formError = error; }
      if (descInvalid || formError) {
        if (descInvalid && formError) toast('请完善报修信息：' + formError.message + '；问题描述需 10~300 字');
        else if (formError) toast(formError.message);
        else { toast('请填写 10~300 字的问题描述'); if (field) field.focus(); }
        return;
      }
      button.disabled = true;
      button.textContent = '提交中…';
      dialogSubmitting = true;
      try {
        await api.repairDynamic(id, { description: note, report: report, files: repairMedia ? repairMedia.getFiles() : [] });
      } catch (error) {
        dialogSubmitting = false;
        button.disabled = false;
        button.textContent = '提交报修';
        throw error;
      }
      var saved = api.dynamicRepair(api.get(id));
      closeDialog();
      render();
      toast('报修已提交' + (saved && saved.no ? ' · ' + saved.no : '') + '，当前任务状态保持不变');
    });
    repairForm = RepairReport.mount(dialogLayer, { network: String(t.network), lockVehicle: true, contactName: api.actor.name, contactPhone: api.actor.phone, toast: toast });
    repairMedia = RepairReport.mountMedia(dialogLayer, { max: 6, toast: toast });
    dialogSubmitting = false;
    dialogDirtyCheck = function () { return !!((repairForm && repairForm.isDirty()) || (repairMedia && repairMedia.count() > 0)); };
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
      var more = event.target.closest('[data-order-more]');
      if (more) { event.stopPropagation(); toggleOrderMenu(more); return; }
      var action = event.target.closest('[data-order-action]');
      if (action) { event.stopPropagation(); closeOrderMenu(); openTaskAction(action.dataset.orderAction); return; }
      var button = event.target.closest('button');
      if (!button) return;
      if (button.hasAttribute('data-start-order')) run(function () { return startOrder(button); });
      else if (button.hasAttribute('data-confirm-complete')) openCompleteDialog();
      else if (button.hasAttribute('data-repair-order')) openRepairDialog();
    });
    document.addEventListener('click', function (event) { if (!event.target.closest('.action-more')) closeOrderMenu(); });
    document.getElementById('dynamicDetailChrome').addEventListener('click', function (event) {
      var button = event.target.closest('button');
      if (!button) return;
      if (button.hasAttribute('data-dynamic-location')) openLocation();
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
    dialogLayer.addEventListener('input', function (event) {
      var field = event.target.closest('#dynamicCompletionRemark');
      if (!field) return;
      completeState.remark = field.value;
      var count = dialogLayer.querySelector('[data-completion-count]');
      if (count) count.textContent = String(field.value.length);
    });
    dialogLayer.addEventListener('click', function (event) {
      if (event.target.closest('[data-close]') || event.target.classList.contains('overlay')) {
        if (dialogSubmitting) { toast('正在提交，请稍候'); return; }
        if (dialogDirtyCheck && dialogDirtyCheck()) { RepairReport.confirmDiscard(function () { closeDialog(); }, '已填写的内容不会保留'); return; }
        closeDialog();
        return;
      }
      var voiceButton = event.target.closest('[data-voice-input]');
      if (voiceButton) voiceToggle(voiceButton);
    });
    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && dialogLayer.children.length) {
        if (dialogSubmitting) { toast('正在提交，请稍候'); return; }
        if (dialogDirtyCheck && dialogDirtyCheck()) { RepairReport.confirmDiscard(function () { closeDialog(); }, '已填写的内容不会保留'); return; }
        closeDialog();
      }
      if (event.key === 'Escape') closeOrderMenu();
    });
    window.addEventListener('storage', function (event) {
      if (api && event.key === api.key) {
        if (dialogLayer.children.length) { toast('任务状态已变化，提交前将重新校验'); return; }
        render();
      }
    });
    window.addEventListener('pageshow', function (event) { if (event.persisted) render(); });
  }

  document.addEventListener('DOMContentLoaded', function () {
    if (window.TopCapsule) {
      var goBack = function () { location.href = detailBack(); };
      TopCapsule.mount(document.getElementById('capsule'), { title: '即时运维任务详情', back: goBack, onExit: goBack });
    }
    if (!api || !['project-manager', 'safety-officer'].includes(role)) {
      showEmpty('当前角色没有即时运维任务权限', '请选择项目经理或应急运维员后查看', 'city-steward-home.html?choose=1', '选择工作角色');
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
