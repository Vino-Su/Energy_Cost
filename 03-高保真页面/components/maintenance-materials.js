/* 维保物料领用：任务级/今日级物料汇总、清单编号与领料二维码。 */
(function () {
  'use strict';
  var STORE_KEY = 'kuwash-maintenance-material-lists-v1';
  var ALLOWED = ['project-manager', 'safety-officer'];
  var ICON = {
    box: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M3 7l9-4 9 4v10l-9 4-9-4z"/><path d="M3 7l9 4 9-4M12 11v10"/></svg>',
    search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.5"/><path d="m16 16 4.5 4.5"/></svg>',
    qr: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3M21 14v7M17 21h4M14 18h3"/></svg>',
    empty: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M4 8l8-4 8 4v9l-8 4-8-4z"/><path d="M4 8l8 4 8-4M12 12v9M9 6l6 3"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m5 12 4 4L19 6"/></svg>',
    chevron: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>'
  };
  var state = { scope: 'today', taskId: '', view: 'aggregate', q: '', vehicle: 'all', data: null, record: null, scopeKeys: null, scopeLabel: '' };

  function api() { return window.MaintenanceTasks; }
  function project() { return window.CityStewardCommon ? CityStewardCommon.getCurrentProject() : { id: 'sz-ns', name: '深圳南山智慧环卫项目' }; }
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function trim(v) { return String(v == null ? '' : v).trim(); }
  function todayKey() { return new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Shanghai' }); }
  function stamp() { return new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Shanghai' }).slice(0, 16); }
  function dateLabel() { var ymd = todayKey(), date = new Date(ymd + 'T12:00:00+08:00'), week = '日一二三四五六'[date.getUTCDay()]; return (+ymd.slice(5, 7)) + '月' + (+ymd.slice(8, 10)) + '日 · 周' + week; }
  function finished(t) { return ['completed', 'late-completed', 'invalid'].indexOf(t && t.status) > -1; }
  function unique(list) { var seen = {}, out = []; list.forEach(function (v) { if (v && !seen[v]) { seen[v] = true; out.push(v); } }); return out; }
  function hash32(value) { var h = 2166136261, str = String(value); for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(16).toUpperCase().padStart(8, '0'); }
  function clone(v) { return JSON.parse(JSON.stringify(v)); }
  function toast(msg) { var el = document.getElementById('toast'); if (!el) return; el.textContent = msg; el.classList.add('show'); clearTimeout(toast.timer); toast.timer = setTimeout(function () { el.classList.remove('show'); }, 2600); }

  function normalize(raw, task) {
    var partNumber = trim(raw.partNumber), name = trim(raw.name), version = raw.version == null ? '' : trim(raw.version);
    var category = raw.category === 'consumable' ? 'consumable' : 'replacement';
    var qtyValue = Number(raw.qty);
    var qtyDefaulted = raw.qty == null || raw.qty === '' || !isFinite(qtyValue) || qtyValue <= 0;
    var qty = qtyDefaulted ? (category === 'consumable' ? 0 : 1) : qtyValue;
    var unit = trim(raw.unit);
    var unitDefaulted = !unit;
    if (unitDefaulted && category !== 'consumable') unit = '件';
    return {
      key: [category, partNumber || 'missing', version, unit].join('|'),
      category: category,
      sourceNo: raw.sourceNo == null ? '' : raw.sourceNo,
      system: trim(raw.system) || '未记录',
      sourceItem: trim(raw.sourceItem) || '未记录',
      partNumber: partNumber,
      name: name,
      version: version,
      qty: qty,
      unit: unit,
      qtyDefaulted: qtyDefaulted || raw.qtyConfigured === false,
      unitDefaulted: unitDefaulted || raw.unitConfigured === false,
      incomplete: !partNumber || !name || !version || (category === 'consumable' && (qtyDefaulted || unitDefaulted || raw.qtyConfigured === false || raw.unitConfigured === false)),
      actionType: trim(raw.actionType),
      taskId: task ? task.id : '',
      taskName: task ? (task.plan || task.name || '') : '',
      taskType: task ? task.type : '',
      taskCycle: task ? task.cycle : '',
      taskStatus: task ? task.status : '',
      taskStatusText: task ? task.statusText : '',
      deadline: task ? task.deadline : '',
      plate: task ? task.plate : '',
      network: task ? task.network : '',
      vehicle: task ? task.vehicle : ''
    };
  }

  function rawMaterials(task) {
    if (!task) return [];
    var hasSnapshot = Array.isArray(task.materials);
    var list = hasSnapshot ? task.materials.slice() : [];
    (task.systems || []).forEach(function (system) {
      (system.items || []).forEach(function (item) {
        (item.consumables || []).forEach(function (consumable) {
          list.push(Object.assign({}, consumable, { category: 'consumable', sourceNo: item.sourceNo, system: system.name, sourceItem: item.name, actionType: item.actionType || '' }));
        });
        if (hasSnapshot) return;
        if (trim(item.actionType) !== '更换') return;
        if (/换电/.test(trim(item.name))) return;
        list.push({ sourceNo: item.sourceNo, system: system.name, sourceItem: item.name, partNumber: item.partNumber, name: item.part || item.name, version: item.partVersion, qty: 1, unit: '件', actionType: '更换' });
      });
    });
    return list;
  }

  function taskMaterials(task) {
    var map = {}, list = [];
    rawMaterials(task).forEach(function (raw, index) {
      var item = normalize(raw, task);
      if (!item.partNumber || !item.version) item.key += '|unresolved:' + task.id + ':' + index;
      var current = map[item.key];
      if (!current) {
        current = map[item.key] = item;
        current.sourceNos = [item.sourceNo];
        current.sourceSystems = [item.system];
        current.sourceItems = [item.sourceItem];
        list.push(current);
      } else {
        current.qty = Number((current.qty + item.qty).toFixed(6));
        current.qtyDefaulted = current.qtyDefaulted || item.qtyDefaulted;
        current.unitDefaulted = current.unitDefaulted || item.unitDefaulted;
        current.incomplete = current.incomplete || item.incomplete;
        if (current.sourceNos.indexOf(item.sourceNo) < 0) current.sourceNos.push(item.sourceNo);
        if (current.sourceSystems.indexOf(item.system) < 0) current.sourceSystems.push(item.system);
        if (current.sourceItems.indexOf(item.sourceItem) < 0) current.sourceItems.push(item.sourceItem);
      }
    });
    list.forEach(function (item) {
      item.sourceSystemsText = item.sourceSystems.join('、');
      item.sourceItemsText = item.sourceItems.join('、');
    });
    list.sort(function (a, b) { return String(a.sourceNo).localeCompare(String(b.sourceNo), 'zh-CN', { numeric: true }) || a.name.localeCompare(b.name, 'zh-CN'); });
    return list;
  }

  function summarize(items) {
    var qty = 0, byUnit = {};
    items.forEach(function (item) { qty += Number(item.qty) || 0; if (item.qty > 0 && item.unit) byUnit[item.unit] = Number(((byUnit[item.unit] || 0) + item.qty).toFixed(6)); });
    var units = unique(items.map(function (item) { return item.unit; }));
    return {
      count: items.length,
      qty: units.length > 1 ? null : Number(qty.toFixed(6)),
      quantityByUnit: byUnit,
      quantityText: Object.keys(byUnit).map(function (unit) { return byUnit[unit] + ' ' + unit; }).join('、') || '待确认',
      units: units,
      unitText: units.length === 1 ? units[0] : '多单位',
      complete: items.every(function (item) { return !item.incomplete; }),
      hasDefault: items.some(function (item) { return item.qtyDefaulted || item.unitDefaulted; })
    };
  }

  function aggregateTasks(tasks) {
    var map = {}, list = [];
    tasks.forEach(function (task) {
      taskMaterials(task).forEach(function (item) {
        var current = map[item.key];
        if (!current) {
          current = map[item.key] = clone(item);
          current.qty = 0;
          current.tasks = [];
          current.sourcesText = [];
          list.push(current);
        }
        current.qty = Number((current.qty + item.qty).toFixed(6));
        current.qtyDefaulted = current.qtyDefaulted || item.qtyDefaulted;
        current.unitDefaulted = current.unitDefaulted || item.unitDefaulted;
        current.incomplete = current.incomplete || item.incomplete;
        if (!current.tasks.some(function (t) { return t.id === task.id; })) {
          current.tasks.push({ id: task.id, plan: task.plan || '', plate: task.plate || '', network: task.network || '', vehicle: task.vehicle || '', type: task.type || '', cycle: task.cycle || '', status: task.status, statusText: task.statusText, deadline: task.deadline || '' });
        }
        var source = (task.plate || task.network || '未记录车辆') + ' · ' + (task.plan || task.type || '维护任务');
        if (current.sourcesText.indexOf(source) < 0) current.sourcesText.push(source);
      });
    });
    list.forEach(function (item) { item.sourceText = item.sourcesText.join('；'); });
    list.sort(function (a, b) { return String(a.sourceNo).localeCompare(String(b.sourceNo), 'zh-CN', { numeric: true }) || a.name.localeCompare(b.name, 'zh-CN'); });
    return list;
  }

  function todayTasks(tasks) {
    var source = tasks || (api() ? api().all() : []);
    return source.filter(function (task) { return api().inToday(task) && api().isMineTask(task) && !finished(task); });
  }

  function scopeTasks() {
    var list = todayTasks();
    if (state.scopeKeys === null) return list;
    return list.filter(function (task) {
      var key = task.network || task.plate || task.id;
      return state.scopeKeys.indexOf(key) > -1;
    });
  }

  function todayData(tasks) {
    var allToday = todayTasks(tasks);
    var materialTasks = allToday.filter(function (task) { return taskMaterials(task).length > 0; });
    var vehicleMap = {}, vehicles = [];
    materialTasks.forEach(function (task) {
      var key = task.network || task.plate || task.id;
      if (!vehicleMap[key]) {
        vehicleMap[key] = { key: key, plate: task.plate || '', network: task.network || '', vehicle: task.vehicle || '', tasks: [] };
        vehicles.push(vehicleMap[key]);
      }
      vehicleMap[key].tasks.push(task);
    });
    var aggregate = aggregateTasks(materialTasks);
    return { allToday: allToday, tasks: materialTasks, vehicles: vehicles, aggregate: aggregate, summary: summarize(aggregate) };
  }

  function checkPermission() {
    var current = api();
    if (!ALLOWED.includes(current && current.role)) return { ok: false, reason: '当前角色没有物料清单权限' };
    return { ok: true };
  }

  function canGenerateTask(task) {
    var permission = checkPermission();
    if (!permission.ok) return permission;
    if (!task || task.projectId !== project().id) return { ok: false, reason: '任务不存在或不属于当前项目' };
    if (task.ownerId && task.ownerId !== api().actor.id) return { ok: false, reason: '任务由他人执行，仅支持查看物料清单' };
    var items = taskMaterials(task);
    if (!items.length) return { ok: false, reason: '当前任务无需领取物料' };
    if (!summarize(items).complete) return { ok: false, reason: '物料信息不完整，暂不能生成二维码' };
    return { ok: true };
  }

  function canGenerateToday(data) {
    var permission = checkPermission();
    if (!permission.ok) return permission;
    if (!data || !data.tasks.length) return { ok: false, reason: state.scopeKeys !== null ? (data && data.allToday.length ? '当前筛选任务无需领取物料' : '当前筛选范围暂无未完成任务') : (data && data.allToday.length ? '今日任务无需领取物料' : '今日暂无未完成任务') };
    if (!data.summary.complete) return { ok: false, reason: '部分物料信息不完整，暂不能生成二维码' };
    for (var i = 0; i < data.tasks.length; i++) {
      var check = canGenerateTask(data.tasks[i]);
      if (!check.ok) return check;
    }
    return { ok: true };
  }

  function fingerprint(scope, tasks) {
    var parts = ['prep-v2', scope, project().id, api().actor.id];
    if (scope === 'today') parts.push('S:' + (state.scopeKeys === null ? 'all' : (state.scopeLabel || 'scope')));
    tasks.slice().sort(function (a, b) { return String(a.id).localeCompare(String(b.id)); }).forEach(function (task) {
      parts.push('T:' + task.id);
      taskMaterials(task).forEach(function (item) { parts.push([item.key, item.name, item.category, item.qty, item.unit].join(':')); });
    });
    return parts.join('|');
  }

  function readStore() { try { return JSON.parse(localStorage.getItem(STORE_KEY) || '{}'); } catch (e) { return {}; } }
  function writeStore(value) { try { localStorage.setItem(STORE_KEY, JSON.stringify(value)); } catch (e) { throw new Error('清单编号保存失败，请检查浏览器存储空间'); } }
  function listKey(scope, taskId, itemId) {
    if (scope === 'item') return 'item:' + project().id + ':' + api().actor.id + ':' + taskId + ':' + itemId;
    if (scope !== 'today') return 'task:' + project().id + ':' + api().actor.id + ':' + taskId;
    var key = 'today:' + project().id + ':' + api().actor.id + ':' + todayKey();
    if (state.scopeKeys !== null) key += ':scope-' + hash32(state.scopeKeys.slice().sort().join('|') || 'empty');
    return key;
  }
  function makeCode(scope, fp, store) {
    var base = todayKey().replace(/-/g, '');
    var code;
    do { code = 'WL-' + base + '-' + (scope === 'today' ? 'D' : 'T') + '-' + hash32(Date.now() + '|' + Math.random() + '|' + fp).slice(0, 6); } while (Object.keys(store).some(function (key) { return store[key] && store[key].current && store[key].current.code === code; }));
    return code;
  }
  function qrPayload(code, fp) { return 'KWM1|' + code + '|C:' + hash32(code + '|' + fp).slice(0, 8); }

  function makeRecord(scope, tasks, fp) {
    var items = aggregateTasks(tasks);
    var vehicleKeys = unique(tasks.map(function (task) { return task.network || task.plate || task.id; }));
    var code = makeCode(scope, fp, readStore());
    return {
      code: code,
      scope: scope,
      projectId: project().id,
      projectName: project().name,
      userId: api().actor.id,
      userName: api().actor.name,
      fingerprint: fp,
      scopeLabel: scope === 'today' ? state.scopeLabel : '',
      generatedAt: stamp(),
      vehicleCount: vehicleKeys.length,
      taskCount: tasks.length,
      itemCount: items.length,
      qtyTotal: summarize(items).qty,
      quantityByUnit: summarize(items).quantityByUnit,
      quantityText: summarize(items).quantityText,
      tasks: tasks.map(function (task) { return { id: task.id, plan: task.plan || '', plate: task.plate || '', network: task.network || '', vehicle: task.vehicle || '', type: task.type || '', cycle: task.cycle || '', status: task.status, statusText: task.statusText, deadline: task.deadline || '' }; }),
      items: items.map(function (item) { return { name: item.name, partNumber: item.partNumber, version: item.version, category: item.category, qty: item.qty, unit: item.unit, sourceText: item.sourceText || '' }; }),
      payload: qrPayload(code, fp)
    };
  }

  function generate(scope, tasks, itemId) {
    var permission = checkPermission();
    if (!permission.ok) return { ok: false, message: permission.reason };
    if (!tasks || !tasks.length) return { ok: false, message: '当前清单无物料' };
    var check = scope === 'today' ? canGenerateToday(todayData(scopeTasks())) : canGenerateTask(tasks[0]);
    if (!check.ok) return { ok: false, message: check.reason };
    var fp = fingerprint(scope, tasks);
    var key = listKey(scope, scope === 'today' ? '' : tasks[0].id, itemId);
    var store = readStore(), slot = store[key] || {};
    if (slot.current && slot.current.fingerprint === fp) return { ok: true, record: slot.current, reused: true };
    var record = makeRecord(scope, tasks, fp);
    if (scope === 'item') record.sourceItemId = itemId;
    if (slot.current) record.previousCode = slot.current.code;
    store[key] = { current: record, previous: slot.current || slot.previous || null };
    writeStore(store);
    return { ok: true, record: record, reused: false };
  }

  // 从原始物料快照选取当前检查项，避免同件号在其他检查项中的用量被一并领取。
  function generateItem(task, item, options) {
    var isPlannedReplacement = item && item.actionType === '更换';
    var isAbnormal = task && item && task.answers && task.answers[item.id] && task.answers[item.id].result === 'abnormal';
    var isAbnormalReplacement = isAbnormal && (options && options.action === '更换' || String(item.disposition || '').split('/').some(function (action) { return trim(action) === '更换'; }));
    if (!task || !item || (!isPlannedReplacement && !isAbnormalReplacement)) return { ok: false, message: '该检查项无需领取更换零部件' };
    var materials = rawMaterials(task).filter(function (raw) {
      if (raw.category === 'consumable') return false;
      if (item.sourceNo != null && raw.sourceNo != null) return String(raw.sourceNo) === String(item.sourceNo);
      return raw.system === item.system && raw.sourceItem === item.name && raw.partNumber === item.partNumber;
    });
    // 异常处置更换不进入任务级/今日级物料汇总，作业记录仍需按当前检查项快照出示零部件。
    if (!materials.length && isAbnormalReplacement) materials = [{
      sourceNo: item.sourceNo,
      system: item.system,
      sourceItem: item.name,
      partNumber: item.partNumber,
      name: item.part || item.name,
      version: item.partVersion,
      qty: 1,
      unit: '件',
      actionType: '更换'
    }];
    var scoped = Object.assign({}, task, { systems: [], materials: materials });
    if (!scoped.materials.length) return { ok: false, message: '未配置该检查项的零部件领料信息' };
    return generate('item', [scoped], item.id);
  }

  function makeQrCanvas(content, scale, quiet) {
    if (typeof window.qrcode !== 'function') throw new Error('二维码组件未加载');
    var qr = window.qrcode(0, 'M');
    qr.addData(content);
    qr.make();
    var count = qr.getModuleCount(), margin = (quiet == null ? 4 : quiet) * scale;
    var canvas = document.createElement('canvas');
    canvas.width = canvas.height = count * scale + margin * 2;
    var ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#111111';
    for (var row = 0; row < count; row++) {
      for (var col = 0; col < count; col++) {
        if (qr.isDark(row, col)) ctx.fillRect(margin + col * scale, margin + row * scale, scale, scale);
      }
    }
    return canvas;
  }

  function renderQr(container, record) {
    if (!container) return;
    container.innerHTML = '';
    var canvas = makeQrCanvas(record.payload, 6, 4);
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', '领料二维码 ' + record.code);
    container.appendChild(canvas);
  }

  function saveQr(record) {
    try {
      var qr = window.qrcode(0, 'M'); qr.addData(record.payload); qr.make();
      var count = qr.getModuleCount(), scale = Math.max(4, Math.floor(560 / count)), margin = 4 * scale;
      var size = count * scale + margin * 2, width = 720, height = Math.max(900, 130 + size + 152);
      var canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
      var ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, width, height);
      ctx.fillStyle = '#1677ff'; ctx.fillRect(0, 0, width, 8);
      ctx.fillStyle = '#1f2329'; ctx.font = '600 34px "PingFang SC","Microsoft YaHei",sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('维保物料领料二维码', width / 2, 66);
      ctx.fillStyle = '#86909c'; ctx.font = '20px "PingFang SC","Microsoft YaHei",sans-serif';
      ctx.fillText(record.scope === 'today' ? '今日级物料清单' : '任务级物料清单', width / 2, 100);
      var x = (width - size) / 2, y = 130;
      ctx.fillStyle = '#ffffff'; ctx.fillRect(x - 8, y - 8, size + 16, size + 16);
      ctx.fillStyle = '#111111';
      for (var row = 0; row < count; row++) for (var col = 0; col < count; col++) if (qr.isDark(row, col)) ctx.fillRect(x + margin + col * scale, y + margin + row * scale, scale, scale);
      ctx.fillStyle = '#1f2329'; ctx.font = '600 24px "PingFang SC","Microsoft YaHei",sans-serif';
      ctx.fillText(record.code, width / 2, y + size + 48);
      ctx.fillStyle = '#4e5969'; ctx.font = '20px "PingFang SC","Microsoft YaHei",sans-serif';
      ctx.fillText(record.vehicleCount + ' 辆车 · ' + record.taskCount + ' 项任务 · ' + groupByCategory(record.items).map(function (group) { return group.title + ' ' + group.items.length + ' 项'; }).join(' · '), width / 2, y + size + 82);
      ctx.fillStyle = '#86909c'; ctx.font = '18px "PingFang SC","Microsoft YaHei",sans-serif';
      ctx.fillText('生成时间 ' + record.generatedAt + ' · 请出示给仓储人员扫码', width / 2, y + size + 116);
      canvas.toBlob(function (blob) {
        if (!blob) { toast('二维码保存失败，请重试'); return; }
        var url = URL.createObjectURL(blob), link = document.createElement('a');
        link.href = url; link.download = '领料二维码-' + record.code + '.png'; document.body.appendChild(link); link.click(); link.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
        toast('二维码已保存');
      }, 'image/png');
    } catch (e) { toast(e.message || '二维码保存失败，请重试'); }
  }

  function materialRow(item, options) {
    options = options || {};
    var flags = '';
    if (item.incomplete) flags += '<span class="material-flag error">信息不完整</span>';
    if (item.qtyDefaulted) flags += '<span class="material-flag warn">' + (item.category === 'consumable' ? '用量待确认' : '数量待核对（按1）') + '</span>';
    if (item.unitDefaulted) flags += '<span class="material-flag warn">' + (item.category === 'consumable' ? '领用单位待确认' : '单位待核对（按' + esc(item.unit) + '）') + '</span>';
    return '<div class="material-row" data-material-kind="' + (item.category === 'consumable' ? 'consumable' : 'replacement') + '">' +
      '<div class="material-main"><div class="material-name-line"><strong>' + esc(item.name || '未命名物料') + '</strong><span class="material-qty">' + (item.qty > 0 ? '×' + esc(item.qty) + '<small>' + esc(item.unit || '单位待确认') + '</small>' : '待确认') + '</span></div>' +
      '<div class="material-code">件号 ' + esc(item.partNumber || '—') + ' · 版本 ' + esc(item.version || '—') + '</div>' +
      '<div class="material-source">' + esc(item.sourceSystemsText || item.system || '未记录') + ' · ' + esc(item.sourceItemsText || item.sourceItem || '未记录') + '</div>' +
      (options.showTaskSource && item.sourceText ? '<div class="material-task-source">' + esc(item.sourceText) + '</div>' : '') +
      (flags ? '<div class="material-flags">' + flags + '</div>' : '') +
      '</div></div>';
  }

  function groupByCategory(items) {
    return [{ key: 'replacement', title: '零部件' }, { key: 'consumable', title: '耗材' }].map(function (group) {
      group.items = items.filter(function (item) { return (item.category === 'consumable' ? 'consumable' : 'replacement') === group.key; });
      return group;
    }).filter(function (group) { return group.items.length; });
  }

  function groupTaskMaterials(items, options) {
    return groupByCategory(items).map(function (group) {
      return '<section class="material-system" data-material-category="' + group.key + '"><h3>' + group.title + '<small>' + group.items.length + ' 项 · ' + esc(summarize(group.items).quantityText) + '</small></h3>' + group.items.map(function (item) { return materialRow(item, options); }).join('') + '</section>';
    }).join('');
  }

  function taskCard(task, options) {
    var items = taskMaterials(task), summary = summarize(items);
    return '<article class="material-task" data-task-id="' + esc(task.id) + '">' +
      '<header class="material-task-head"><div class="material-task-title"><strong>' + esc(task.plan || task.type || '维护任务') + '</strong><span>' + esc(task.type || '') + ' · ' + esc(task.cycle || '') + ' · 截止 ' + esc(task.deadline || '未记录') + '</span></div><span class="tag ' + esc(task.status) + '">' + esc(task.statusText) + '</span></header>' +
      '<div class="material-task-meta">' + summary.count + ' 项物料 · ' + esc(summary.quantityText) + '</div>' +
      groupTaskMaterials(items) +
      '</article>';
  }

  function vehicleCard(vehicle, options) {
    return '<section class="material-vehicle">' +
      '<header class="material-vehicle-head"><div><strong>' + esc(vehicle.plate || '未登记车牌') + '</strong><span>' + esc(vehicle.network || '未记录') + ' · ' + esc(vehicle.vehicle || '未记录车型') + '</span></div><span class="material-vehicle-count">' + vehicle.tasks.length + ' 项任务</span></header>' +
      vehicle.tasks.map(function (task) { return taskCard(task, options); }).join('') +
      '</section>';
  }

  function emptyBlock(title, text, action) {
    return '<div class="material-empty">' + ICON.empty + '<strong>' + esc(title) + '</strong><p>' + esc(text) + '</p>' + (action || '') + '</div>';
  }

  function tag(status, text) { return '<span class="tag ' + esc(status) + '">' + esc(text) + '</span>'; }

  function renderTaskHero(task) {
    var hero = document.getElementById('materialsHero');
    hero.innerHTML = '<div class="material-hero-top"><span>' + esc(dateLabel()) + '</span><span>' + esc(project().name) + '</span></div>' +
      '<div class="material-hero-kicker">任务作业准备</div>' +
      '<div class="material-hero-title">' + esc(task.plan || '维护任务') + '</div>' +
      '<div class="material-hero-sub">' + esc(task.plate || '未登记车牌') + ' · ' + esc(task.network || '未记录') + ' · ' + esc(task.vehicle || '未记录车型') + '</div>' +
      '<div class="material-hero-foot"><span>' + esc(task.type || '') + ' · ' + esc(task.cycle || '') + ' · 截止 ' + esc(task.deadline || '未记录') + '</span>' + tag(task.status, task.statusText) + '</div>';
  }

  function renderTodayHero(data) {
    var hero = document.getElementById('materialsHero');
    var scopeNote = state.scopeKeys === null ? '仅汇总本人今日未完成任务 · 不含他人与已完成任务' : '当前筛选：' + esc(state.scopeLabel) + ' · ' + state.scopeKeys.length + ' 辆车 · 仅统计该筛选范围';
    hero.innerHTML = '<div class="material-hero-top"><span>' + esc(dateLabel()) + '</span><span>' + esc(project().name) + '</span></div>' +
      '<div class="material-hero-title">' + (state.scopeKeys && state.scopeKeys.length === 1 ? '车辆作业准备' : '今日作业准备') + '</div>' +
      '<div class="material-hero-sub">' + scopeNote + '</div>' +
      '<div class="material-metrics">' +
      '<div><strong>' + data.vehicles.length + '</strong><span>有物料车辆</span></div>' +
      '<div><strong>' + data.tasks.length + '</strong><span>任务</span></div>' +
      '<div><strong>' + data.aggregate.filter(function (item) { return item.category !== 'consumable'; }).length + '</strong><span>零部件项</span></div>' +
      '<div><strong>' + data.aggregate.filter(function (item) { return item.category === 'consumable'; }).length + '</strong><span>耗材项</span></div>' +
      '</div>';
  }

  function renderTools(tasks) {
    var el = document.getElementById('materialsTools'), seen = {}, tools = [];
    if (!el) return;
    tasks.forEach(function (task) {
      api().taskTools(task).forEach(function (name) { if (!seen[name]) { seen[name] = true; tools.push(name); } });
    });
    el.hidden = !tools.length;
    el.innerHTML = '<h2>工具<span>' + (state.scope === 'today' ? tools.length + ' 项 · ' : '') + '开始检查前备齐</span></h2><div class="material-tools-list">' + tools.map(function (name) { return '<span>' + esc(name) + '</span>'; }).join('') + '</div>';
  }

  function renderTodayToolbar(data) {
    var toolbar = document.getElementById('materialsToolbar');
    toolbar.hidden = false;
    var chips = '<button type="button" class="material-chip' + (state.vehicle === 'all' ? ' active' : '') + '" data-vehicle-filter="all">全部车辆 <small>' + data.vehicles.length + '</small></button>' +
      data.vehicles.map(function (v) { return '<button type="button" class="material-chip' + (state.vehicle === v.key ? ' active' : '') + '" data-vehicle-filter="' + esc(v.key) + '">' + esc(v.plate || v.network) + '</button>'; }).join('');
    toolbar.innerHTML = '<div class="material-view-tabs" role="tablist" aria-label="物料清单视图"><button type="button" data-view="tasks" aria-selected="' + String(state.view === 'tasks') + '">按车辆任务</button><button type="button" data-view="aggregate" aria-selected="' + String(state.view === 'aggregate') + '">按物料汇总</button></div>' +
      '<label class="material-search">' + ICON.search + '<input type="search" data-material-search placeholder="搜索件号、物料、车辆或任务" value="' + esc(state.q) + '" aria-label="搜索物料"></label>' +
      '<div class="material-vehicle-chips" role="group" aria-label="按车辆筛选">' + chips + '</div>';
  }

  function updateToolbar(data) {
    var toolbar = document.getElementById('materialsToolbar');
    if (!toolbar || toolbar.hidden) return;
    toolbar.querySelectorAll('[data-view]').forEach(function (b) { b.setAttribute('aria-selected', String(b.dataset.view === state.view)); });
    toolbar.querySelectorAll('[data-vehicle-filter]').forEach(function (b) { b.classList.toggle('active', b.dataset.vehicleFilter === state.vehicle); });
  }

  function matchItem(item, query, task) {
    if (!query) return true;
    var q = query.toLowerCase();
    return [item.partNumber, item.name, item.version, item.system, item.sourceItem, item.sourceText, task && task.plan, task && task.plate, task && task.network, task && task.vehicle].join(' ').toLowerCase().indexOf(q) > -1;
  }

  function filteredTasks(data) {
    return data.tasks.filter(function (task) {
      if (state.vehicle !== 'all' && (task.network || task.plate || task.id) !== state.vehicle) return false;
      if (!state.q) return true;
      var items = taskMaterials(task);
      return matchItem({ partNumber: '', name: '', version: '', system: '', sourceItem: '', sourceText: '' }, state.q, task) || items.some(function (item) { return matchItem(item, state.q, task); });
    });
  }

  function renderContent(data) {
    var content = document.getElementById('materialsContent');
    if (state.scope === 'task') return;
    renderTools(data.allToday.filter(function (task) { return state.vehicle === 'all' || (task.network || task.plate || task.id) === state.vehicle; }));
    if (!data.tasks.length) {
      if (state.scopeKeys !== null) {
        content.innerHTML = emptyBlock('当前筛选范围无需领取物料', data.allToday.length ? '当前任务均未配置更换配件或作业耗材。' : '当前筛选范围暂无本人未完成的维护任务。', '<a class="material-reset" href="' + esc(returnUrl()) + '">返回调整筛选</a>');
      } else {
        content.innerHTML = emptyBlock('今日无需领取物料', data.allToday.length ? '今日任务均未配置更换配件或作业耗材。' : '今日暂无本人未完成的维护任务。');
      }
      return;
    }
    if (state.view === 'aggregate') {
      var tasks = filteredTasks(data).filter(function (task) { return state.vehicle === 'all' || (task.network || task.plate || task.id) === state.vehicle; });
      var list = state.vehicle === 'all' ? data.aggregate : aggregateTasks(tasks);
      list = list.filter(function (item) { return matchItem(item, state.q, null); });
      if (!list.length) { content.innerHTML = emptyBlock('没有匹配的物料', '请调整搜索关键词或车辆筛选。', '<button type="button" class="material-reset" data-reset-material-filter>清除筛选</button>'); return; }
      content.innerHTML = '<div class="material-agg-head"><span>同类物料按件号、版本与单位合并</span><b>' + list.length + ' 项</b></div><div class="material-agg-list">' + groupTaskMaterials(list, { showTaskSource: true }) + '</div>';
      return;
    }
    var shownTasks = filteredTasks(data);
    if (!shownTasks.length) { content.innerHTML = emptyBlock('没有匹配的物料', '请调整搜索关键词或车辆筛选。', '<button type="button" class="material-reset" data-reset-material-filter>清除筛选</button>'); return; }
    var map = {}, vehicles = [];
    shownTasks.forEach(function (task) {
      var key = task.network || task.plate || task.id;
      if (!map[key]) { map[key] = { key: key, plate: task.plate || '', network: task.network || '', vehicle: task.vehicle || '', tasks: [] }; vehicles.push(map[key]); }
      map[key].tasks.push(task);
    });
    content.innerHTML = vehicles.map(function (v) { return vehicleCard(v); }).join('');
  }

  function renderTaskContent(task) {
    var items = taskMaterials(task), content = document.getElementById('materialsContent'), bar = document.getElementById('materialsBar');
    document.getElementById('materialsToolbar').hidden = true;
    if (!items.length) {
      content.innerHTML = emptyBlock('当前任务无需领取物料', '该任务未配置更换配件或作业耗材。', '<a class="material-reset" href="' + esc(returnUrl()) + '">返回任务详情</a>');
      bar.hidden = true; return;
    }
    content.innerHTML = groupTaskMaterials(items);
    var check = canGenerateTask(task);
    bar.hidden = false;
    bar.innerHTML = check.ok ? '<div class="material-bar-hint">生成后请出示给仓储人员扫码领取</div><button type="button" class="primary material-generate" data-generate>生成领料二维码</button>' : '<div class="material-readonly">' + esc(check.reason) + '</div>';
  }

  function renderBar(data) {
    var bar = document.getElementById('materialsBar');
    if (state.scope === 'task') return;
    if (!data.tasks.length) { bar.hidden = true; return; }
    var check = canGenerateToday(data);
    bar.hidden = false;
    bar.innerHTML = check.ok ? '<div class="material-bar-hint">' + (state.scopeKeys === null ? '今日清单' : '当前筛选清单') + '作为一个整体生成一张二维码</div><button type="button" class="primary material-generate" data-generate>' + (state.scopeKeys === null ? '生成今日领料二维码' : '生成当前清单二维码') + '</button>' : '<div class="material-readonly">' + esc(check.reason) + '</div>';
  }

  function render() {
    if (state.scope === 'task') {
      var task = api() ? api().get(state.taskId) : null;
      if (!task || task.projectId !== project().id) {
        document.getElementById('materialsHero').innerHTML = '';
        document.getElementById('materialsToolbar').hidden = true;
        document.getElementById('materialsBar').hidden = true;
        document.getElementById('materialsTools').hidden = true;
        document.getElementById('materialsHeading').hidden = true;
        document.getElementById('materialsContent').innerHTML = emptyBlock('任务不存在', '任务不存在或不属于当前项目。', '<a class="material-reset" href="' + esc(returnUrl()) + '">返回</a>');
        return;
      }
      renderTaskHero(task);
      renderTools([task]);
      renderTaskContent(task);
      return;
    }
    var data = todayData(scopeTasks());
    state.data = data;
    renderTools(data.allToday);
    renderTodayHero(data);
    if (data.tasks.length) { renderTodayToolbar(data); renderContent(data); } else { document.getElementById('materialsToolbar').hidden = true; renderContent(data); }
    renderBar(data);
  }

  function openQr(record) {
    state.record = record;
    var sheet = document.getElementById('qrSheet');
    var scopeText = record.scope === 'today' ? '今日级物料清单' : '任务级物料清单';
    if (record.scopeLabel) scopeText += ' · ' + record.scopeLabel;
    var items = groupByCategory(record.items).map(function (group) {
      var chips = group.items.slice(0, 3).map(function (item) { return '<span class="qr-item-chip">' + esc(item.name) + ' ×' + esc(item.qty) + ' ' + esc(item.unit) + '</span>'; }).join('');
      if (group.items.length > 3) chips += '<span class="qr-item-chip more">另有 ' + (group.items.length - 3) + ' 项</span>';
      return '<section class="qr-material-group" data-qr-category="' + group.key + '"><h3>' + group.title + '<span>' + group.items.length + ' 项</span></h3><div class="qr-items">' + chips + '</div></section>';
    }).join('');
    sheet.innerHTML = '<section class="material-sheet" role="dialog" aria-modal="true" aria-labelledby="qrTitle">' +
      '<div class="sheet-handle"></div>' +
      '<div class="material-sheet-head"><div><span class="material-sheet-kicker">领料凭证</span><h2 id="qrTitle">' + scopeText + '</h2></div><button type="button" class="material-sheet-close" data-qr-close aria-label="关闭">×</button></div>' +
      '<div class="qr-frame" id="materialQrCanvas"></div>' +
      '<div class="qr-code">清单编号 <b>' + esc(record.code) + '</b><span class="qr-status">' + ICON.check + '已生成 · 待出示</span></div>' +
      '<div class="qr-check">校验码 ' + esc(String(record.payload).split('|C:')[1] || '—') + '</div>' +
      '<div class="qr-meta"><span>' + record.vehicleCount + ' 辆车</span><span>' + record.taskCount + ' 个任务</span><span>' + record.itemCount + ' 项物料</span><span>' + esc(record.quantityText || '') + '</span></div>' +
      items +
      (record.previousCode ? '<div class="qr-warning">原二维码 ' + esc(record.previousCode) + ' 对应清单已更新，请使用本次生成的二维码。</div>' : '') +
      '<p class="qr-tip">' + (record.scopeLabel ? '本清单仅包含当前筛选（' + esc(record.scopeLabel) + '）范围内的车辆。' : '') + '请出示给仓储人员扫码领取，建议当日使用。本期仅生成凭证，不记录核销结果。</p>' +
      '<div class="qr-actions"><button type="button" class="secondary" data-qr-close>关闭</button><button type="button" class="primary" data-qr-save>保存二维码</button></div>' +
      '</section>';
    sheet.classList.add('show'); sheet.setAttribute('aria-hidden', 'false'); document.body.classList.add('modal-open');
    renderQr(document.getElementById('materialQrCanvas'), record);
    sheet.querySelector('[data-qr-close]').focus();
  }

  function closeQr() {
    var sheet = document.getElementById('qrSheet');
    sheet.classList.remove('show'); sheet.setAttribute('aria-hidden', 'true'); document.body.classList.remove('modal-open');
  }

  function returnUrl() {
    var params = new URLSearchParams(location.search), back = params.get('return');
    if (back) return back + (back.indexOf('?') > -1 ? '&' : '?') + 'restore=1';
    if (state.scope === 'task' && api()) return api().detailUrl(state.taskId);
    return api() ? api().todayUrl() : 'maintenance-today.html';
  }

  function goBack() { location.href = returnUrl(); }

  function doGenerate() {
    var result;
    if (state.scope === 'task') {
      var task = api().get(state.taskId);
      var check = canGenerateTask(task);
      if (!check.ok) { toast(check.reason); render(); return; }
      result = generate('task', [task]);
    } else {
      var data = todayData(scopeTasks());
      var todayCheck = canGenerateToday(data);
      if (!todayCheck.ok) { toast(todayCheck.reason); render(); return; }
      result = generate('today', data.tasks);
    }
    if (!result.ok) { toast(result.message); return; }
    render();
    openQr(result.record);
    if (result.reused) toast('清单内容未变化，已展示原二维码');
  }

  function resetFilters() { state.q = ''; state.vehicle = 'all'; render(); }

  function bindPage() {
    var page = document.getElementById('materialsContent');
    if (page) page.addEventListener('click', function (e) {
      var reset = e.target.closest('[data-reset-material-filter]'); if (reset) { resetFilters(); return; }
      var gen = e.target.closest('[data-generate]'); if (gen) { gen.disabled = true; try { doGenerate(); } finally { gen.disabled = false; } }
    });
    var toolbar = document.getElementById('materialsToolbar');
    if (toolbar) {
      toolbar.addEventListener('click', function (e) {
        var view = e.target.closest('[data-view]'); if (view) { state.view = view.dataset.view; updateToolbar(state.data); renderContent(state.data); return; }
        var chip = e.target.closest('[data-vehicle-filter]'); if (chip) { state.vehicle = chip.dataset.vehicleFilter; updateToolbar(state.data); renderContent(state.data); }
      });
      toolbar.addEventListener('input', function (e) { if (!e.target.matches('[data-material-search]')) return; state.q = e.target.value.trim(); renderContent(state.data); });
    }
    var bar = document.getElementById('materialsBar');
    if (bar) bar.addEventListener('click', function (e) { var gen = e.target.closest('[data-generate]'); if (!gen) return; gen.disabled = true; try { doGenerate(); } finally { gen.disabled = false; } });
    var sheet = document.getElementById('qrSheet');
    sheet.addEventListener('click', function (e) {
      if (e.target === sheet || e.target.closest('[data-qr-close]')) { closeQr(); return; }
      if (e.target.closest('[data-qr-save]')) saveQr(state.record);
    });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && sheet.classList.contains('show')) closeQr(); });
    window.addEventListener('storage', function (e) { if (e.key === api().key) render(); });
    window.addEventListener('pageshow', render);
    document.addEventListener('visibilitychange', function () { if (!document.hidden && !sheet.classList.contains('show')) render(); });
    setInterval(function () { if (!sheet.classList.contains('show') && !(document.activeElement && document.activeElement.matches('[data-material-search]'))) render(); }, 30000);
  }

  function initPage() {
    if (!document.body || document.body.dataset.page !== 'materials') return;
    var params = new URLSearchParams(location.search);
    state.scope = params.get('scope') === 'task' ? 'task' : 'today';
    state.taskId = params.get('id') || '';
    state.scopeKeys = params.has('vehicles') ? (params.get('vehicles') || '').split(',').filter(Boolean) : null;
    state.scopeLabel = params.has('vehicles') ? (params.get('scopeLabel') || '筛选范围').slice(0, 20) : '';
    var current = api();
    TopCapsule.mount(document.getElementById('capsule'), { title: '作业准备', back: goBack, onExit: goBack });
    if (!current || !ALLOWED.includes(current.role)) {
      document.getElementById('materialsHero').innerHTML = '';
      document.getElementById('materialsToolbar').hidden = true;
      document.getElementById('materialsBar').hidden = true;
      document.getElementById('materialsTools').hidden = true;
      document.getElementById('materialsHeading').hidden = true;
      document.getElementById('materialsContent').innerHTML = emptyBlock('当前角色没有物料清单权限', '请选择项目经理或应急运维员后查看。', '<a class="material-reset" href="city-steward-home.html?choose=1">选择工作角色</a>');
      return;
    }
    bindPage();
    render();
  }

  window.MaintenanceMaterials = {
    esc: esc,
    icon: ICON,
    taskMaterials: taskMaterials,
    summarize: summarize,
    aggregateTasks: aggregateTasks,
    groupByCategory: groupByCategory,
    todayTasks: todayTasks,
    todayData: todayData,
    canGenerateTask: canGenerateTask,
    canGenerateToday: canGenerateToday,
    generate: generate,
    generateItem: generateItem,
    makeQrCanvas: makeQrCanvas,
    renderQr: renderQr,
    saveQr: saveQr,
    storageKey: STORE_KEY
  };
  document.addEventListener('DOMContentLoaded', initPage);
})();
