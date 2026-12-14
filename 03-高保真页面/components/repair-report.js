/* 报修共用字段。以下档案补充值、定位和售后服务站为原型数据，正式环境由售后与车辆服务提供。 */
(function (global) {
  'use strict';
  var instances = new WeakMap();
  var sequence = 0;
  var projectLocations = {
    'sz-ns': { province: '广东省', city: '深圳市', district: '南山区', detail: '科苑南路与海德三道交叉口东侧', lat: 22.5380, lng: 113.9420 },
    'gz-th': { province: '广东省', city: '广州市', district: '天河区', detail: '天河路208号东侧', lat: 23.1320, lng: 113.3260 },
    'gz-tianhe': { province: '广东省', city: '广州市', district: '天河区', detail: '天河路208号东侧', lat: 23.1320, lng: 113.3260 },
    'sh-pd': { province: '上海市', city: '上海市', district: '浦东新区', detail: '张江路88号南侧', lat: 31.2050, lng: 121.6030 },
    'bj-cy': { province: '北京市', city: '北京市', district: '朝阳区', detail: '朝阳路辅路作业段', lat: 39.9220, lng: 116.4820 },
    'hz-xh': { province: '浙江省', city: '杭州市', district: '西湖区', detail: '文三路与古翠路交叉口', lat: 30.2770, lng: 120.1230 }
  };
  // 原型地址级联数据：正式环境由地址服务提供省/市/区字典。
  var REGIONS = {
    '广东省': { '深圳市': ['南山区', '福田区', '罗湖区', '宝安区', '龙岗区'], '广州市': ['天河区', '越秀区', '海珠区', '番禺区'] },
    '上海市': { '上海市': ['浦东新区', '黄浦区', '徐汇区', '静安区'] },
    '北京市': { '北京市': ['朝阳区', '海淀区', '丰台区', '通州区'] },
    '浙江省': { '杭州市': ['西湖区', '拱墅区', '滨江区', '余杭区'] }
  };
  var IMAGE_EXT = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp', heic: 'image/heic', heif: 'image/heif' };
  function esc(value) { return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function projectId() {
    if (global.CityStewardCommon && CityStewardCommon.getCurrentProject) return CityStewardCommon.getCurrentProject().id;
    try { return JSON.parse(localStorage.getItem('cityStewardCurrentProject') || 'null').id; } catch (e) { return 'sz-ns'; }
  }
  function storageGet(key) { try { return localStorage.getItem(key); } catch (e) { return null; } }
  function storageSet(key, value) { localStorage.setItem(key, value); }
  function archiveList() {
    var map = {};
    var live = global.MAINTENANCE_LOCATION && MAINTENANCE_LOCATION.vehicles || {};
    Object.keys(live).forEach(function (network) { map[network] = Object.assign({ network: network }, live[network]); });
    (global.MAINTENANCE_DATA || []).forEach(function (task) {
      if (!task.network || map[task.network]) return;
      map[task.network] = { network: String(task.network), plate: task.plate, projectId: task.projectId, vin: task.vin, mileage: task.mileage };
    });
    // 兼容驾驶员原有绑定车辆，使用同一网联编号查询档案。
    map['14233'] = Object.assign({ network: '14233', plate: '粤B·D2856', projectId: 'sz-ns' }, map['14233'] || {});
    return Object.keys(map).map(function (key) {
      var vehicle = Object.assign({}, map[key]);
      var serial = String(key).replace(/\D/g, '').padStart(5, '0').slice(-5);
      if (!vehicle.vin) vehicle.vin = 'LKWX1SW00N00' + serial;
      if (vehicle.mileage == null) vehicle.mileage = Math.round((8000 + Number(serial) * 1.37) * 10) / 10;
      return vehicle;
    }).filter(function (vehicle) { return vehicle.projectId === projectId(); });
  }
  function stations() {
    if (global.RepairReportSource && Array.isArray(RepairReportSource.stations)) return RepairReportSource.stations.filter(function (station) { return station.projectId === projectId(); });
    var place = projectLocations[projectId()];
    if (!place) return [];
    return [
      { id: projectId() + '-as-01', name: place.district + '售后服务站', type: '自营', contact: '刘师傅', phone: '13800138006', address: place.province + place.city + place.district + '环卫基地维修中心', projectId: projectId() },
      { id: projectId() + '-as-02', name: place.city + '联合服务站', type: '外协', contact: '陈师傅', phone: '13900139008', address: place.province + place.city + place.district + '科技园服务中心', projectId: projectId() }
    ];
  }
  function required(text) { return '<span><span class="rr-required">*</span>' + text + '</span>'; }
  function field(name, label, attrs, hint) {
    return '<label class="rr-field"><span class="rr-label">' + required(label) + '</span><input class="rr-input" data-rr="' + name + '" aria-label="' + label + '" ' + (attrs || '') + '>' +
      (hint ? '<span class="rr-hint">' + hint + '</span>' : '') +
      '<span class="rr-error" data-rr-error="' + name + '" hidden></span></label>';
  }
  function cameraIcon() { return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>'; }
  function videoIcon() { return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="2" y="5" width="14" height="14" rx="2"/><path d="M16 10l6-3v10l-6-3"/></svg>'; }
  function html(options) {
    options = options || {};
    var mode = options.mode === 'sheet' ? 'sheet' : 'page';
    var locked = !!options.lockVehicle;
    var scanIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M4 8V4h4m8 0h4v4m0 8v4h-4M8 20H4v-4M8 8h8v8H8z"/></svg>';
    var vehicleInput = locked
      ? '<input type="hidden" data-rr="network">'
      : '<div class="rr-field rr-vehicle-field"><div class="rr-label"><span data-rr-vehicle-label><span class="rr-required">*</span>车辆编号</span><span class="rr-vehicle-toggle" role="group" aria-label="车辆录入方式"><button type="button" class="rr-vehicle-toggle-btn is-active" data-rr-vehicle-mode="network" aria-pressed="true">车辆编号</button><button type="button" class="rr-vehicle-toggle-btn" data-rr-vehicle-mode="plate" aria-pressed="false">车牌号</button></span></div><span class="rr-vehicle-entry"><input class="rr-input" data-rr="vehicle" aria-label="车辆编号" placeholder="请输入车辆编号" autocomplete="off" maxlength="32"><button class="rr-scan-button" type="button" data-rr-scan aria-label="扫码识别车辆编号" title="扫码识别">' + scanIcon + '</button></span><p class="rr-hint" data-rr-vehicle-match hidden></p><span class="rr-error" data-rr-error="vehicle" hidden></span></div>';
    // 驾驶员整页只保留车辆编号录入；来源任务的只读车辆卡保留。
    var vehicleCard = locked
      ? '<div class="rr-vehicle-card" data-rr-vehicle-card tabindex="-1"><div class="rr-vehicle-head"><strong class="rr-vehicle-plate" data-rr-plate>—</strong><span class="rr-source" data-rr-source hidden></span></div><div class="rr-vehicle-meta"><span>车辆编号 <b data-rr-network>—</b></span><span>VIN码 <b data-rr-vin>—</b></span></div></div>' +
        '<p class="rr-hint" data-rr-vehicle-hint>来源车辆，不可修改</p>'
      : '';
    return '<div class="repair-fields" data-repair-fields data-mode="' + mode + '">' +
      '<div class="rr-error-summary" data-rr-error-summary role="alert" hidden></div>' +
      '<section class="rr-section rr-section--vehicle"><h3 class="rr-title">车辆信息</h3>' +
      vehicleCard +
      vehicleInput +
      '<label class="rr-field"><span class="rr-label">' + required('行驶里程') + '</span><span class="rr-mileage"><input class="rr-input" data-rr="mileage" aria-label="行驶里程" inputmode="decimal" placeholder="请输入行驶里程"><span class="rr-unit">km</span></span><span class="rr-error" data-rr-error="mileage" hidden></span></label>' +
      (options.contextHtml ? '<div class="rr-context">' + options.contextHtml + '</div>' : '') +
      '</section>' +
      '<section class="rr-section rr-section--fault"><h3 class="rr-title">故障信息</h3>' +
      '<div class="rr-field"><div class="rr-label">' + required('维修类型') + '</div><div class="rr-type-options" role="radiogroup" aria-label="维修类型">' + ['维修', '救援'].map(function (type) {
        return '<label class="rr-type-option"><input type="radio" data-rr="repairType" value="' + type + '"><span class="rr-type-name">' + type + '</span></label>';
      }).join('') + '</div><span class="rr-error" data-rr-error="repairType" hidden></span></div>' +
      '<div class="rr-field"><div class="rr-label">' + required('故障地址') + '<button type="button" class="rr-inline-button" data-rr-locate>重新定位</button></div>' +
      '<button type="button" class="rr-picker" data-rr-address-open aria-label="修改故障地址"><span class="rr-picker-main" data-rr-address-summary>正在获取故障地址…</span><span class="rr-picker-action">修改</span></button>' +
      '<input type="hidden" data-rr="province"><input type="hidden" data-rr="city"><input type="hidden" data-rr="district"><input type="hidden" data-rr="detail">' +
      '<p class="rr-hint" data-rr-location-hint>正在获取故障地址…</p><span class="rr-error" data-rr-error="address" hidden></span></div>' +
      (options.problemHtml || '') +
      '</section>' +
      '<section class="rr-section rr-section--contact"><h3 class="rr-title">联系信息</h3>' +
      '<div class="rr-field"><div class="rr-label">' + required('联系人') + '<button type="button" class="rr-inline-button" data-rr-fill-self>使用本人信息</button></div><input class="rr-input" data-rr="contactName" aria-label="联系人" placeholder="请输入现场联系人" maxlength="50" autocomplete="name"><span class="rr-error" data-rr-error="contactName" hidden></span></div>' +
      field('phone', '手机号码', 'placeholder="请输入手机号码" type="tel" inputmode="tel" maxlength="11" autocomplete="tel"', '') +
      '</section>' +
      '<section class="rr-section rr-section--station"><h3 class="rr-title">服务站</h3>' +
      '<div class="rr-field"><div class="rr-label">' + required('服务站名称') + '</div><button type="button" class="rr-picker is-empty" data-rr-station-open aria-label="选择服务站"><span class="rr-picker-main" data-rr-station-summary>请选择服务站</span><span class="rr-picker-action">选择</span></button><input type="hidden" data-rr="stationId">' +
      '<p class="rr-hint" data-rr-station-hint hidden></p><span class="rr-error" data-rr-error="stationId" hidden></span><div class="rr-station-info" data-rr-station-info hidden></div></div></section>' +
      '</div>';
  }
  function mount(root, options) {
    options = options || {};
    var form = root.matches('[data-repair-fields]') ? root : root.querySelector('[data-repair-fields]');
    if (!form) throw new Error('报修表单未加载');
    var uid = ++sequence;
    var state = { form: form, options: options, vehicle: null, network: '', dirty: false, location: null, locationVersion: 0, scan: null, addressDialog: null, stationDialog: null, mode: 'network', drafts: { network: '', plate: '' } };
    instances.set(form, state);
    function input(name) { return form.querySelector('[data-rr="' + name + '"]'); }
    state.input = input;
    function value(name) { var node = input(name); return node ? node.value.trim() : ''; }
    function notice(text) { if (options.toast) options.toast(text); }
    function hint(selector, text, error) { var node = form.querySelector(selector); if (!node) return; node.textContent = text || ''; node.hidden = !text; node.classList.toggle('is-error', !!error); }
    function errorSlot(name) { return form.querySelector('[data-rr-error="' + name + '"]'); }
    function errorTarget(name) {
      if (name === 'repairType') return form.querySelector('[data-rr="repairType"]');
      if (name === 'address') return form.querySelector('[data-rr-address-open]');
      if (name === 'stationId') return form.querySelector('[data-rr-station-open]');
      if (name === 'network' && options.lockVehicle) return form.querySelector('[data-rr-vehicle-card]');
      return input(name);
    }
    function setFieldError(name, message) {
      var slot = errorSlot(name);
      if (slot) { slot.textContent = message; slot.hidden = false; }
      var target = errorTarget(name);
      if (name === 'repairType') {
        form.querySelectorAll('[data-rr="repairType"]').forEach(function (radio) { radio.setAttribute('aria-invalid', 'true'); });
        form.querySelectorAll('.rr-type-option').forEach(function (item) { item.classList.add('is-error'); });
      } else if (target) {
        target.setAttribute('aria-invalid', 'true');
      }
      if (slot && target) {
        if (!slot.id) slot.id = 'rr-error-' + uid + '-' + name;
        target.setAttribute('aria-describedby', slot.id);
      }
    }
    function clearFieldError(name) {
      var slot = errorSlot(name);
      if (slot) { slot.hidden = true; slot.textContent = ''; }
      var target = errorTarget(name);
      if (name === 'repairType') {
        form.querySelectorAll('[data-rr="repairType"]').forEach(function (radio) { radio.removeAttribute('aria-invalid'); });
        form.querySelectorAll('.rr-type-option').forEach(function (item) { item.classList.remove('is-error'); });
      } else if (target) {
        target.removeAttribute('aria-invalid');
      }
      if (slot && target) target.removeAttribute('aria-describedby');
    }
    function clearAllErrors() {
      ['vehicle', 'network', 'mileage', 'repairType', 'address', 'contactName', 'phone', 'stationId'].forEach(clearFieldError);
      var summary = form.querySelector('[data-rr-error-summary]');
      if (summary) { summary.hidden = true; summary.textContent = ''; }
    }
    function normalizePlate(text) { return String(text == null ? '' : text).replace(/[·\s-]/g, '').toUpperCase(); }
    function vehicleByNetwork(network) {
      var key = String(network == null ? '' : network).trim();
      if (!key) return null;
      return archiveList().find(function (item) { return String(item.network) === key; }) || null;
    }
    function vehicleByPlate(plate) {
      var key = normalizePlate(plate);
      if (!key) return null;
      return archiveList().find(function (item) { return normalizePlate(item.plate) === key; }) || null;
    }
    function vehicleNode() { return input('vehicle'); }
    function updateVehicleMatchHint() {
      var node = form.querySelector('[data-rr-vehicle-match]');
      if (!node) return;
      var text = '';
      if (state.vehicle) text = state.mode === 'plate' ? '对应车辆编号：' + state.vehicle.network : '对应车牌号：' + (state.vehicle.plate || '未登记车牌');
      node.textContent = text;
      node.hidden = !text;
    }
    function clearVehicleState() {
      state.network = '';
      state.vehicle = null;
      var mileage = input('mileage'); if (mileage) mileage.value = '';
      updateVehicleMatchHint();
    }
    function applyVehicle(vehicle, source, displayValue) {
      var network = vehicle ? String(vehicle.network || '') : '';
      var changed = state.network !== network;
      state.network = network;
      state.vehicle = vehicle || null;
      var networkInput = input('network'); if (networkInput) networkInput.value = network;
      var node = vehicleNode();
      if (node) {
        var text = vehicle ? (state.mode === 'plate' ? (vehicle.plate || network) : network) : (displayValue != null ? displayValue : node.value);
        node.value = text;
        state.drafts[state.mode] = node.value;
      }
      var plateNode = form.querySelector('[data-rr-plate]');
      var networkNode = form.querySelector('[data-rr-network]');
      var vinNode = form.querySelector('[data-rr-vin]');
      var sourceNode = form.querySelector('[data-rr-source]');
      if (plateNode) plateNode.textContent = vehicle && vehicle.plate || '—';
      if (networkNode) networkNode.textContent = network || '—';
      if (vinNode) vinNode.textContent = vehicle && vehicle.vin || '—';
      if (changed || !vehicle) { var mileage = input('mileage'); if (mileage) mileage.value = vehicle && vehicle.mileage != null ? vehicle.mileage : ''; }
      if (sourceNode) { sourceNode.textContent = source || '手动填写'; sourceNode.hidden = !vehicle; }
      if (options.lockVehicle) hint('[data-rr-vehicle-hint]', '来源车辆，不可修改', false);
      updateVehicleMatchHint();
      clearFieldError(options.lockVehicle ? 'network' : 'vehicle');
    }
    state.setError = setFieldError;
    state.clearErrors = clearAllErrors;
    state.errorTarget = errorTarget;
    state.setVehicle = function (network, source) {
      network = String(network || '').trim();
      var vehicle = vehicleByNetwork(network);
      applyVehicle(vehicle, source, vehicle ? null : (state.mode === 'network' ? network : ''));
    };
    state.handleVehicleInput = function (text) {
      if (options.lockVehicle) return;
      state.drafts[state.mode] = text;
      var vehicle = state.mode === 'plate' ? vehicleByPlate(text) : vehicleByNetwork(text);
      if (vehicle) applyVehicle(vehicle, '手动填写');
      else { clearVehicleState(); clearFieldError('vehicle'); }
    };
    state.setMode = function (mode) {
      if (options.lockVehicle || (mode !== 'plate' && mode !== 'network') || state.mode === mode) return;
      var node = vehicleNode();
      if (node) state.drafts[state.mode] = node.value;
      state.mode = mode;
      form.querySelectorAll('[data-rr-vehicle-mode]').forEach(function (button) {
        var active = button.getAttribute('data-rr-vehicle-mode') === mode;
        button.classList.toggle('is-active', active);
        button.setAttribute('aria-pressed', String(active));
      });
      var labelNode = form.querySelector('[data-rr-vehicle-label]');
      if (labelNode) labelNode.innerHTML = '<span class="rr-required">*</span>' + (mode === 'plate' ? '车牌号' : '车辆编号');
      if (node) {
        node.setAttribute('aria-label', mode === 'plate' ? '车牌号' : '车辆编号');
        node.setAttribute('placeholder', mode === 'plate' ? '请输入车牌号' : '请输入车辆编号');
        node.value = state.vehicle ? (mode === 'plate' ? (state.vehicle.plate || '') : state.vehicle.network) : (state.drafts[mode] || '');
        state.drafts[mode] = node.value;
      }
      var scanButton = form.querySelector('[data-rr-scan]');
      if (scanButton) scanButton.setAttribute('aria-label', mode === 'plate' ? '扫码识别车牌号' : '扫码识别车辆编号');
      clearFieldError('vehicle');
      updateVehicleMatchHint();
    };
    state.findVehicleByNetwork = vehicleByNetwork;
    state.findVehicleByPlate = vehicleByPlate;
    state.normalizePlate = normalizePlate;
    function addressParts() { return ['province', 'city', 'district'].map(value).filter(Boolean); }
    function updateAddressSummary() {
      var parts = addressParts(), detail = value('detail');
      var node = form.querySelector('[data-rr-address-summary]');
      var trigger = form.querySelector('[data-rr-address-open]');
      var text = parts.length ? parts.join(' ') + (detail ? ' · ' + detail : '') : '请填写故障地址';
      if (node) node.textContent = text;
      if (trigger) trigger.classList.toggle('is-empty', !parts.length);
    }
    function setAddress(data, source) {
      ['province', 'city', 'district', 'detail'].forEach(function (name) { input(name).value = data && data[name] || ''; });
      state.location = Object.assign({}, data || {}, {
        source: source,
        lat: source === 'manual' ? null : (data && data.lat != null ? data.lat : null),
        lng: source === 'manual' ? null : (data && data.lng != null ? data.lng : null)
      });
      updateAddressSummary();
      clearFieldError('address');
    }
    async function locate() {
      var version = ++state.locationVersion;
      var button = form.querySelector('[data-rr-locate]');
      if (button) { button.disabled = true; button.textContent = '定位中…'; }
      hint('[data-rr-location-hint]', '正在获取故障地址…');
      try {
        var locationData;
        if (global.RepairReportSource && RepairReportSource.locate) locationData = await RepairReportSource.locate();
        else locationData = new URLSearchParams(global.location.search).get('loc') === 'none' ? null : projectLocations[projectId()];
        if (version !== state.locationVersion) return;
        if (!locationData) throw new Error('暂时无法获取地址，请手动填写省/市/区和详细地址');
        setAddress(locationData, 'auto');
        hint('[data-rr-location-hint]', '');
      } catch (error) {
        if (version === state.locationVersion) hint('[data-rr-location-hint]', error.message, true);
      } finally {
        if (button) { button.disabled = false; button.textContent = '重新定位'; }
      }
    }
    state.locate = locate;
    function closeAddressPicker() {
      if (!state.addressDialog) return;
      var dialog = state.addressDialog;
      state.addressDialog = null;
      try { dialog.close(); } catch (e) {}
    }
    function openAddressPicker() {
      closeAddressPicker();
      var dialog = document.createElement('dialog');
      dialog.className = 'rr-picker-dialog';
      dialog.setAttribute('aria-label', '修改故障地址');
      var current = { province: value('province'), city: value('city'), district: value('district'), detail: value('detail') };
      dialog.innerHTML = '<div class="rr-picker-handle"></div><div class="rr-picker-head"><h3>故障地址</h3><button type="button" class="rr-picker-close" data-close aria-label="关闭">×</button></div><div class="rr-picker-body">' +
        '<label class="rr-picker-field"><span>省/直辖市</span><select data-address="province" aria-label="省/直辖市"></select></label>' +
        '<label class="rr-picker-field"><span>城市</span><select data-address="city" aria-label="城市"></select></label>' +
        '<label class="rr-picker-field"><span>区/县</span><select data-address="district" aria-label="区/县"></select></label>' +
        '<label class="rr-picker-field"><span>详细地址</span><input data-address="detail" maxlength="200" placeholder="街道、门牌号等" aria-label="详细地址"></label>' +
        '<p class="rr-picker-error" data-address-error hidden></p><p class="rr-hint">修改后将按手动地址提交，不再使用定位坐标。</p></div>' +
        '<div class="rr-picker-actions"><button type="button" class="rr-btn-secondary" data-close>取消</button><button type="button" class="rr-btn-primary" data-confirm>确定</button></div>';
      document.body.appendChild(dialog);
      state.addressDialog = dialog;
      var provinceSelect = dialog.querySelector('[data-address="province"]');
      var citySelect = dialog.querySelector('[data-address="city"]');
      var districtSelect = dialog.querySelector('[data-address="district"]');
      var detailInput = dialog.querySelector('[data-address="detail"]');
      detailInput.value = current.detail || '';
      function buildOptions(values, selected) {
        var list = values.slice();
        if (selected && list.indexOf(selected) < 0) list.unshift(selected);
        if (!list.length) list = [selected || ''];
        return list.map(function (item) { return '<option value="' + esc(item) + '"' + (item === selected ? ' selected' : '') + '>' + esc(item || '请选择') + '</option>'; }).join('');
      }
      function citiesOf(province) { return REGIONS[province] ? Object.keys(REGIONS[province]) : []; }
      function districtsOf(province, city) { return REGIONS[province] && REGIONS[province][city] ? REGIONS[province][city].slice() : []; }
      function fillCities(selected) { citySelect.innerHTML = buildOptions(citiesOf(provinceSelect.value), selected); }
      function fillDistricts(selected) { districtSelect.innerHTML = buildOptions(districtsOf(provinceSelect.value, citySelect.value), selected); }
      provinceSelect.innerHTML = buildOptions(Object.keys(REGIONS), current.province);
      fillCities(current.city);
      fillDistricts(current.district);
      provinceSelect.addEventListener('change', function () { fillCities(''); fillDistricts(''); dialog.querySelector('[data-address-error]').hidden = true; });
      citySelect.addEventListener('change', function () { fillDistricts(''); dialog.querySelector('[data-address-error]').hidden = true; });
      dialog.querySelectorAll('[data-close]').forEach(function (button) { button.addEventListener('click', function () { dialog.close(); }); });
      dialog.querySelector('[data-confirm]').addEventListener('click', function () {
        var next = { province: provinceSelect.value, city: citySelect.value, district: districtSelect.value, detail: detailInput.value.trim() };
        var error = dialog.querySelector('[data-address-error]');
        if (!next.province || !next.city || !next.district || !next.detail) { error.hidden = false; error.textContent = '请选择省/市/区并填写详细地址'; return; }
        var changed = ['province', 'city', 'district', 'detail'].some(function (name) { return value(name) !== next[name]; });
        ['province', 'city', 'district', 'detail'].forEach(function (name) { input(name).value = next[name]; });
        if (changed || !state.location) {
          state.location = { source: 'manual', lat: null, lng: null };
          state.dirty = true;
        }
        hint('[data-rr-location-hint]', '');
        updateAddressSummary();
        clearFieldError('address');
        dialog.close();
      });
      dialog.addEventListener('close', function () { if (state.addressDialog === dialog) state.addressDialog = null; dialog.remove(); });
      dialog.addEventListener('click', function (event) { if (event.target === dialog) dialog.close(); });
      dialog.showModal();
    }
    function renderStationInfo(station) {
      var host = form.querySelector('[data-rr-station-info]');
      host.hidden = !station;
      host.innerHTML = station ? [['服务站类型', station.type], ['联系人', station.contact], ['联系电话', station.phone], ['服务站地址', station.address]].map(function (row) { return '<div class="rr-station-row"><span>' + row[0] + '</span><span>' + esc(row[1] || '—') + '</span></div>'; }).join('') : '';
    }
    function selectStation(id, silent) {
      var station = stations().find(function (item) { return item.id === id; });
      if (!station) return false;
      input('stationId').value = id;
      form.querySelector('[data-rr-station-summary]').textContent = station.name;
      form.querySelector('[data-rr-station-open]').classList.remove('is-empty');
      hint('[data-rr-station-hint]', '');
      renderStationInfo(station);
      clearFieldError('stationId');
      if (!silent) state.dirty = true;
      return true;
    }
    function closeStationPicker() {
      if (!state.stationDialog) return;
      var dialog = state.stationDialog;
      state.stationDialog = null;
      try { dialog.close(); } catch (e) {}
    }
    function openStationPicker() {
      closeStationPicker();
      var list = stations();
      var last = storageGet('kuwash-repair-last-station.' + projectId());
      var dialog = document.createElement('dialog');
      dialog.className = 'rr-picker-dialog';
      dialog.setAttribute('aria-label', '选择服务站');
      dialog.innerHTML = '<div class="rr-picker-handle"></div><div class="rr-picker-head"><h3>选择服务站</h3><button type="button" class="rr-picker-close" data-close aria-label="关闭">×</button></div><div class="rr-picker-body">' +
        '<label class="rr-station-search"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg><input type="search" data-station-search placeholder="搜索服务站名称或地址" aria-label="搜索服务站"></label>' +
        '<div class="rr-station-list" data-station-list></div><p class="rr-station-empty" data-station-empty hidden>没有匹配的服务站</p><p class="rr-hint">选择后将带入服务站联系人、电话和地址。</p></div>';
      document.body.appendChild(dialog);
      state.stationDialog = dialog;
      var listNode = dialog.querySelector('[data-station-list]');
      var empty = dialog.querySelector('[data-station-empty]');
      function draw(query) {
        var q = String(query || '').trim().toLowerCase();
        var filtered = list.filter(function (item) {
          if (!q) return true;
          return [item.name, item.address, item.contact].join(' ').toLowerCase().indexOf(q) >= 0;
        });
        var current = value('stationId');
        listNode.innerHTML = filtered.map(function (station) {
          var selected = station.id === current;
          var mark = station.id === last ? '上次使用' : selected ? '已选择' : '';
          return '<button type="button" class="rr-station-option' + (selected ? ' is-selected' : '') + '" data-station-id="' + esc(station.id) + '"><span class="rr-station-option-main"><strong>' + esc(station.name) + '</strong><small>' + esc([station.type, station.contact, station.phone].filter(Boolean).join(' · ')) + '</small><small>' + esc(station.address || '') + '</small></span>' + (mark ? '<span class="rr-station-mark">' + mark + '</span>' : '') + '</button>';
        }).join('');
        empty.hidden = !!filtered.length;
      }
      draw('');
      dialog.querySelector('[data-station-search]').addEventListener('input', function (event) { draw(event.target.value); });
      listNode.addEventListener('click', function (event) {
        var button = event.target.closest('[data-station-id]');
        if (!button) return;
        selectStation(button.getAttribute('data-station-id'));
        dialog.close();
      });
      dialog.querySelectorAll('[data-close]').forEach(function (button) { button.addEventListener('click', function () { dialog.close(); }); });
      dialog.addEventListener('close', function () { if (state.stationDialog === dialog) state.stationDialog = null; dialog.remove(); });
      dialog.addEventListener('click', function (event) { if (event.target === dialog) dialog.close(); });
      dialog.showModal();
    }
    var lastStation = storageGet('kuwash-repair-last-station.' + projectId());
    if (lastStation && stations().some(function (station) { return station.id === lastStation; })) selectStation(lastStation, true);
    else if (lastStation) hint('[data-rr-station-hint]', '上次报修的服务站当前不可用，请重新选择');
    updateAddressSummary();
    form.querySelectorAll('[data-rr="repairType"]').forEach(function (radio) { radio.name = 'repair-type-' + uid; });
    var defaultType = form.querySelector('[data-rr="repairType"][value="维修"]');
    if (defaultType) defaultType.checked = true;
    var selfName = String(options.contactName || '').replace(/（.*$/, '');
    var selfPhone = String(options.contactPhone || '');
    if (selfName) input('contactName').value = selfName;
    if (selfPhone) input('phone').value = selfPhone;
    var fillSelf = form.querySelector('[data-rr-fill-self]');
    if (!selfName && !selfPhone) fillSelf.hidden = true;
    else fillSelf.addEventListener('click', function () {
      if (selfName) input('contactName').value = selfName;
      if (selfPhone) input('phone').value = selfPhone;
      state.dirty = true;
      clearFieldError('contactName');
      clearFieldError('phone');
      notice('已带入本人联系信息');
    });
    form.querySelector('[data-rr-locate]').addEventListener('click', function () { state.dirty = true; locate(); });
    form.querySelector('[data-rr-address-open]').addEventListener('click', openAddressPicker);
    form.querySelector('[data-rr-station-open]').addEventListener('click', openStationPicker);
    form.addEventListener('input', function (event) {
      var name = event.target.dataset.rr;
      if (!name) return;
      state.dirty = true;
      clearFieldError(name);
      if (name === 'vehicle') state.handleVehicleInput(event.target.value);
      else if (name === 'network') state.setVehicle(event.target.value, '手动填写');
    });
    form.addEventListener('change', function (event) {
      var name = event.target.dataset.rr;
      if (!name) return;
      state.dirty = true;
      clearFieldError(name);
    });
    var initialNetwork = options.network || '';
    if (!initialNetwork && global.VehicleDemoState) {
      var binding = VehicleDemoState.getBinding();
      var bound = binding && archiveList().find(function (vehicle) { return String(vehicle.plate).replace(/[·\s-]/g, '') === String(binding.plateNo).replace(/[·\s-]/g, ''); });
      if (bound) initialNetwork = bound.network;
      else if (!binding && VehicleDemoState.defaultVehicle) {
        var fallback = archiveList().find(function (vehicle) { return String(vehicle.plate).replace(/[·\s-]/g, '') === String(VehicleDemoState.defaultVehicle.plateNo).replace(/[·\s-]/g, ''); });
        initialNetwork = fallback && fallback.network || '';
      }
    }
    state.setVehicle(initialNetwork, options.lockVehicle ? '关联车辆' : (initialNetwork ? '当前绑定' : '手动填写'));
    locate();
    var scanButton = form.querySelector('[data-rr-scan]');
    if (scanButton) scanButton.addEventListener('click', function () { openScanner(state, notice); });
    form.querySelectorAll('[data-rr-vehicle-mode]').forEach(function (button) {
      button.addEventListener('click', function () { state.setMode(button.getAttribute('data-rr-vehicle-mode')); });
    });
    state.dirty = false;
    return {
      read: function () { return read(form); },
      isDirty: function () { return state.dirty; },
      destroy: function () {
        state.locationVersion++;
        if (state.scan) { state.scan.close(); state.scan = null; }
        closeAddressPicker();
        closeStationPicker();
        instances.delete(form);
      }
    };
  }
  function openScanner(state, notice) {
    var dialog = document.createElement('dialog'); dialog.className = 'rr-scan-dialog';
    var modeLabel = state.mode === 'plate' ? '车牌号' : '车辆编号';
    dialog.setAttribute('aria-label', '扫描车辆二维码');
    dialog.innerHTML = '<div class="rr-scan-head"><span>扫描车辆二维码</span><button type="button" class="rr-scan-close" aria-label="关闭扫码">×</button></div><label class="rr-scan-capture">拍摄或选择车辆二维码<input type="file" accept="image/*" capture="environment"></label><p class="rr-scan-caption">自动识别' + modeLabel + ' · 也可从当前项目车辆中选择</p><div class="rr-scan-list">' + archiveList().map(function (vehicle) {
      return '<button type="button" class="rr-scan-option" data-network="' + esc(vehicle.network) + '" data-plate="' + esc(vehicle.plate || '') + '"><span class="rr-scan-vehicle-main">' + esc(vehicle.plate || '未登记车牌') + '</span><small>车辆编号 ' + esc(vehicle.network) + '</small></button>';
    }).join('') + '</div><p class="rr-scan-caption" data-scan-hint></p>';
    document.body.appendChild(dialog); state.scan = dialog;
    function accept(network, plate) {
      var vehicle = (network && state.findVehicleByNetwork(network)) || (plate && state.findVehicleByPlate(plate));
      if (!vehicle) { dialog.querySelector('[data-scan-hint]').textContent = '未识别到当前项目车辆，请重新扫描或手动填写'; return; }
      state.dirty = true;
      state.setVehicle(vehicle.network, '扫码识别');
      dialog.close();
      notice('已识别车辆 ' + (state.mode === 'plate' ? (vehicle.plate || vehicle.network) : vehicle.network));
    }
    dialog.addEventListener('close', function () { state.scan = null; dialog.remove(); });
    dialog.querySelector('.rr-scan-close').addEventListener('click', function () { dialog.close(); });
    dialog.querySelectorAll('[data-network]').forEach(function (button) { button.addEventListener('click', function () { accept(button.dataset.network, button.dataset.plate); }); });
    dialog.querySelector('input').addEventListener('change', async function (event) {
      var file = event.target.files[0]; if (!file) return;
      var bitmap;
      try {
        if (!global.BarcodeDetector) throw new Error('暂时无法识别二维码，请手动填写' + modeLabel);
        bitmap = await createImageBitmap(file);
        var detected = await new BarcodeDetector({ formats: ['qr_code'] }).detect(bitmap);
        var value = String(detected[0] && detected[0].rawValue || '').trim();
        var data = {};
        try { var parsed = JSON.parse(value); if (parsed && typeof parsed === 'object') data = parsed; } catch (e) {}
        var network = String(data.network || data.vehicleNumber || data.vehicleNo || '').trim();
        var plate = String(data.plate || data.plateNo || '').trim();
        // 兼容纯编号/纯车牌二维码：优先按编号匹配，其次按车牌匹配，最后按当前录入方式回填待校验。
        if (!network && !plate && value) {
          if (state.findVehicleByNetwork(value)) network = value;
          else if (state.findVehicleByPlate(value)) plate = value;
          else if (state.mode === 'plate') plate = value;
          else network = value;
        }
        accept(network, plate);
      } catch (error) { dialog.querySelector('[data-scan-hint]').textContent = error.message; }
      finally { if (bitmap) bitmap.close(); event.target.value = ''; }
    });
    dialog.showModal();
  }
  function read(root) {
    var form = root.matches('[data-repair-fields]') ? root : root.querySelector('[data-repair-fields]');
    var state = instances.get(form); if (!state) throw new Error('请重新打开报修表单');
    function value(name) { return state.input(name).value.trim(); }
    var errors = [];
    var vehicle = null;
    var lockedVehicle = !!state.options.lockVehicle;
    var vehicleMode = lockedVehicle ? 'network' : state.mode;
    var vehicleName = lockedVehicle ? 'network' : 'vehicle';
    var vehicleLabel = vehicleMode === 'plate' ? '车牌号' : '车辆编号';
    var vehicleValue = value(vehicleName);
    if (!vehicleValue) errors.push({ name: vehicleName, message: '请输入或扫码获取' + vehicleLabel });
    else if (vehicleMode === 'plate' && !/^[一-龥][A-Z][A-Z0-9挂学警港澳领使]{5,6}$/.test(state.normalizePlate(vehicleValue))) errors.push({ name: vehicleName, message: '请输入正确的车牌号' });
    else {
      vehicle = vehicleMode === 'plate' ? state.findVehicleByPlate(vehicleValue) : state.findVehicleByNetwork(vehicleValue);
      if (!vehicle) errors.push({ name: vehicleName, message: '未找到当前项目车辆，请核对' + vehicleLabel });
      else if (!/^[A-HJ-NPR-Z0-9]{17}$/.test(vehicle.vin || '')) errors.push({ name: vehicleName, message: '车辆档案缺少有效VIN码，请完善档案后重试' });
    }
    var mileage = value('mileage');
    if (!/^\d+(\.\d+)?$/.test(mileage) || !isFinite(Number(mileage))) errors.push({ name: 'mileage', message: '请输入有效的行驶里程（非负数）' });
    var type = form.querySelector('[data-rr="repairType"]:checked');
    if (!type) errors.push({ name: 'repairType', message: '请选择维修类型' });
    var province = value('province'), city = value('city'), district = value('district'), detail = value('detail');
    var missing = [];
    if (!province) missing.push('省/直辖市');
    if (!city) missing.push('城市');
    if (!district) missing.push('区/县');
    if (!detail) missing.push('详细地址');
    if (missing.length) errors.push({ name: 'address', message: '请补充故障地址：' + missing.join('、') });
    var contactName = value('contactName'), phone = value('phone');
    if (!contactName) errors.push({ name: 'contactName', message: '请输入联系人' });
    if (!/^1[3-9]\d{9}$/.test(phone)) errors.push({ name: 'phone', message: '请输入正确的11位手机号码' });
    var station = stations().find(function (item) { return item.id === value('stationId'); });
    if (!station) errors.push({ name: 'stationId', message: '请选择服务站' });
    if (errors.length) {
      state.clearErrors();
      errors.forEach(function (error) { state.setError(error.name, error.message); });
      var labels = { vehicle: '车辆编号/车牌号', network: '车辆编号', mileage: '行驶里程', repairType: '维修类型', address: '故障地址', contactName: '联系人', phone: '手机号码', stationId: '服务站' };
      var text = '请完善 ' + errors.length + ' 项：' + errors.map(function (error) { return labels[error.name]; }).join('、');
      var summary = form.querySelector('[data-rr-error-summary]');
      if (summary) { summary.hidden = false; summary.textContent = text; }
      var first = state.errorTarget(errors[0].name);
      if (first) {
        try { first.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) {}
        try { first.focus({ preventScroll: true }); } catch (e) { try { first.focus(); } catch (ignore) {} }
      }
      throw new Error(text);
    }
    return {
      vehicleNumber: vehicle.network, plateNo: vehicle.plate || '', vin: vehicle.vin, mileage: Number(mileage), repairType: type.value,
      faultAddress: Object.assign({}, state.location || {}, { province: province, city: city, district: district, detail: detail }),
      contactName: contactName, phone: phone, serviceStation: Object.assign({}, station), projectId: projectId()
    };
  }
  function remember(report) {
    // 默认值记忆失败不回滚已经成功保存的报修单。
    try { storageSet('kuwash-repair-last-station.' + report.projectId, report.serviceStation.id); } catch (e) {}
  }
  function summary(report) {
    if (!report || !report.vehicleNumber) return '';
    var address = report.faultAddress || {};
    return '<div class="rr-summary"><p>' + esc(report.repairType) + ' · 车辆编号 ' + esc(report.vehicleNumber) + '</p><p>车牌号：' + esc(report.plateNo || '—') + ' · VIN码：' + esc(report.vin || '—') + '</p><p>行驶里程：' + esc(report.mileage) + ' km</p><p>故障地址：' + esc([address.province, address.city, address.district, address.detail].filter(Boolean).join(' ')) + '</p><p>联系人：' + esc(report.contactName) + ' · ' + esc(report.phone) + '</p><p>服务站：' + esc(report.serviceStation && report.serviceStation.name) + '</p></div>';
  }
  function fileExt(name) { var match = String(name || '').toLowerCase().match(/\.([a-z0-9]+)$/); return match ? match[1] : ''; }
  function fileIsImage(file) { return !!(file && String(file.type || '').indexOf('image/') === 0); }
  // 部分浏览器（含微信内嵌页）上传 jpg 时不给 MIME，按扩展名补齐。
  function asImage(file) {
    if (!file) return null;
    if (fileIsImage(file)) return file;
    var type = IMAGE_EXT[fileExt(file.name)];
    if (!type) return null;
    try { return new File([file], file.name, { type: type, lastModified: file.lastModified || Date.now() }); } catch (e) { return file; }
  }
  function mediaHtml(options) {
    options = options || {};
    var max = options.max || 6;
    var photoOnly = !!options.photoOnly;
    var existing = options.existing || [];
    var label = options.label || (photoOnly ? '现场照片' : '现场照片 / 视频');
    var hint = options.hint != null ? options.hint : (photoOnly ? '最多 ' + max + ' 张，建议包含整车、故障部位和铭牌' : '照片或视频，最多 ' + max + ' 份');
    var existingHtml = existing.length ? '<div class="rr-media-existing"><span class="rr-media-existing-label">已记录现场材料（随本次提交）</span><div class="rr-media-grid">' + existing.map(function (file) {
      var video = String(file.type || '').indexOf('video/') === 0;
      return '<div class="rr-media-tile">' + (video ? '<video muted playsinline preload="metadata" data-media-key="' + esc(file.key) + '"></video>' : '<img alt="已记录现场照片" data-media-key="' + esc(file.key) + '">') + '</div>';
    }).join('') + '</div></div>' : '';
    return '<div class="rr-media-field" data-rr-media-field data-max="' + max + '">' +
      '<div class="rr-media-head"><span class="rr-media-label">' + esc(label) + ' <span class="rr-optional">选填</span></span><span class="rr-media-count" data-rr-media-count>0/' + max + '</span></div>' +
      existingHtml +
      '<div class="rr-capture-actions"><label class="rr-capture">' + cameraIcon() + '上传照片<input type="file" accept="image/*,.jpg,.jpeg,.png,.webp,.gif,.bmp,.heic,.heif" multiple data-rr-media-capture="photo" aria-label="上传照片"></label>' +
      (photoOnly ? '' : '<label class="rr-capture">' + videoIcon() + '上传视频<input type="file" accept="video/*" multiple data-rr-media-capture="video" aria-label="上传视频"></label>') +
      '</div><div class="rr-media-grid" data-rr-media-grid></div>' + (hint ? '<p class="rr-hint">' + esc(hint) + '</p>' : '') + '</div>';
  }
  function mountMedia(root, options) {
    options = options || {};
    var field = root.querySelector('[data-rr-media-field]');
    if (!field) throw new Error('现场材料控件未加载');
    var max = Number(field.getAttribute('data-max')) || 6;
    var grid = field.querySelector('[data-rr-media-grid]');
    var count = field.querySelector('[data-rr-media-count]');
    var picked = [];
    var toast = options.toast || function () {};
    function draw() {
      grid.innerHTML = picked.map(function (item, index) {
        var video = String(item.file.type || '').indexOf('video/') === 0;
        return '<div class="rr-media-tile">' + (video ? '<video muted playsinline preload="metadata" src="' + item.url + '"></video>' : '<img alt="待提交现场照片" src="' + item.url + '">') + '<button type="button" class="rr-media-remove" data-rr-media-remove="' + index + '" aria-label="移除现场材料">×</button></div>';
      }).join('');
      count.textContent = picked.length + '/' + max;
    }
    field.querySelectorAll('[data-rr-media-capture]').forEach(function (input) {
      input.addEventListener('change', function () {
        var kind = input.getAttribute('data-rr-media-capture');
        Array.from(input.files || []).forEach(function (file) {
          if (picked.length >= max) { toast('最多添加 ' + max + ' 份现场材料'); return; }
          var type = String(file.type || '');
          if (kind === 'photo') {
            file = asImage(file);
            if (!file) { toast('请选择图片文件'); return; }
          } else if (type.indexOf('video/') !== 0) { toast('请选择视频文件'); return; }
          picked.push({ file: file, url: URL.createObjectURL(file) });
        });
        input.value = '';
        draw();
      });
    });
    grid.addEventListener('click', function (event) {
      var button = event.target.closest('[data-rr-media-remove]');
      if (!button) return;
      var removed = picked.splice(Number(button.getAttribute('data-rr-media-remove')), 1)[0];
      if (removed) { try { URL.revokeObjectURL(removed.url); } catch (e) {} }
      draw();
    });
    draw();
    return {
      getFiles: function () { return picked.map(function (item) { return item.file; }); },
      count: function () { return picked.length; },
      destroy: function () { picked.forEach(function (item) { try { URL.revokeObjectURL(item.url); } catch (e) {} }); picked = []; }
    };
  }
  function successHtml(report, options) {
    options = options || {};
    if (!report) return '';
    var address = report.faultAddress || {};
    var station = report.serviceStation || {};
    var rows = [
      ['报修车辆', [report.plateNo, report.vehicleNumber].filter(Boolean).join(' · ') || '—'],
      ['维修类型', report.repairType || '—'],
      ['服务站', station.name || '—'],
      ['现场联系人', [report.contactName, report.phone].filter(Boolean).join(' · ') || '—'],
      ['故障地址', [address.province, address.city, address.district, address.detail].filter(Boolean).join(' ') || '—']
    ];
    return '<div class="rr-success"><div class="rr-success-icon">✓</div><h2>' + esc(options.title || '报修已提交') + '</h2>' +
      '<p class="rr-success-order">报修单号 <strong>' + esc(report.no || '—') + '</strong></p>' +
      '<dl class="rr-success-list">' + rows.map(function (row) { return '<dt>' + row[0] + '</dt><dd>' + esc(row[1]) + '</dd>'; }).join('') + '</dl>' +
      '<p class="rr-success-note">' + esc(options.note || '售后人员将根据服务站信息联系现场联系人；本次报修不影响当前任务状态。') + '</p></div>';
  }
  function confirmDiscard(onDiscard, message) {
    var dialog = document.createElement('dialog');
    dialog.className = 'rr-confirm-dialog';
    dialog.innerHTML = '<div class="rr-confirm-card"><h3>放弃本次报修？</h3><p>' + esc(message || '已填写的内容不会保留') + '</p><div class="rr-confirm-actions"><button type="button" data-cancel>继续填写</button><button type="button" data-confirm>放弃报修</button></div></div>';
    document.body.appendChild(dialog);
    dialog.querySelector('[data-cancel]').addEventListener('click', function () { dialog.close(); });
    dialog.querySelector('[data-confirm]').addEventListener('click', function () { dialog.close(); if (onDiscard) onDiscard(); });
    dialog.addEventListener('click', function (event) { if (event.target === dialog) dialog.close(); });
    dialog.addEventListener('close', function () { dialog.remove(); });
    dialog.showModal();
  }
  global.RepairReport = { html: html, mount: mount, read: read, remember: remember, summary: summary, successHtml: successHtml, confirmDiscard: confirmDiscard, mediaHtml: mediaHtml, mountMedia: mountMedia, archives: archiveList, stations: stations };
})(window);
