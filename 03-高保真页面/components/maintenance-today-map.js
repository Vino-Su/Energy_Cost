/* 今日运维·全局车辆地图：同图展示当前筛选范围内车辆位置与状态，与列表共用筛选和车辆范围。 */
(function () {
  'use strict';
  var loc = window.MAINTENANCE_LOCATION;
  var REFRESH_MS = 12000;
  var STATUS_CLASS = { '在线': 'online', '离线': 'offline', '休眠': 'sleeping', '充电': 'charging' };
  // 车辆与终点距离小于该值时视为已到达，终点不再作为会合参考。
  var DESTINATION_REACHED_METERS = 150;
  var state = {
    open: false, map: null, tiles: null, markers: {}, user: null, items: [], selected: '',
    opts: null, sheet: 'half', timer: null, fitted: false, tileErrors: 0,
    returnFocus: null
  };
  // 终点仅对选中车辆展示，避免多车终点全部上图导致点位拥挤。
  var destState = { marker: null, line: null, destination: null, reached: false };
  var supplyMarker = null;
  function selectedSupplyPoint() {
    var item = findItem(state.selected);
    return item && window.MaintenanceSupplyPoint ? MaintenanceSupplyPoint.getPoint(item.network) : null;
  }

  function $(id) { return document.getElementById(id); }
  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function validCoord(item) {
    return !!item && item.lat != null && item.lng != null && item.lat !== '' && item.lng !== '' &&
      isFinite(item.lat) && isFinite(item.lng) && Math.abs(Number(item.lat)) <= 90 &&
      Math.abs(Number(item.lng)) <= 180 && !(Number(item.lat) === 0 && Number(item.lng) === 0);
  }
  function formatDistance(meters) {
    if (meters == null || !isFinite(meters)) return '距离未知';
    return meters < 1000 ? Math.round(meters) + ' 米' : (meters / 1000).toFixed(1) + ' 公里';
  }
  function notify(message) {
    var el = $('toast');
    if (!el) return;
    el.textContent = message;
    el.classList.add('show');
    clearTimeout(notify.timer);
    notify.timer = setTimeout(function () { el.classList.remove('show'); }, 2400);
  }
  function statusOf(status) {
    if (!status) return { label: '', cls: 'unknown', offline: false };
    var online = String(status.onlineStatus || '').toLowerCase();
    var vehicleStatus = String(status.vehicleStatus || '').toLowerCase();
    var operation = String(status.operationStatus || '').toLowerCase();
    var label = '';
    if (vehicleStatus === 'charging' || online === 'charging') label = '充电';
    else if (vehicleStatus === 'sleeping' || vehicleStatus === 'sleep' || online === 'sleep' || online === 'sleeping') label = '休眠';
    else if (online === 'offline') label = '离线';
    else if (online === 'online' || online === 'working' || operation === 'working' || operation === 'idle') label = '在线';
    return { label: label, cls: STATUS_CLASS[label] || 'unknown', offline: label === '离线' };
  }
  function getUser() { return loc && typeof loc.getUserLocation === 'function' ? loc.getUserLocation() : null; }
  function findItem(key) {
    for (var i = 0; i < state.items.length; i++) {
      if (String(state.items[i].key) === String(key)) return state.items[i];
    }
    return null;
  }

  // 选中车辆后规划“我的位置 → 车辆”的驾车路线，规则与车辆实时位置弹窗一致。
  var ROUTE_MIN_INTERVAL = 15000;
  var routeState = { token: 0, key: '', lastAt: 0, loading: false, line: null, casing: null, straight: null, fittedKey: '' };
  var MAP_PI = Math.PI;
  var MAP_A = 6378245.0;
  var MAP_EE = 0.00669342162296594323;
  // 演示坐标按高德底图（GCJ-02）解释；调用 WGS-84 路径服务时双向转换。
  function outOfChina(lat, lng) {
    return lng < 72.004 || lng > 137.8347 || lat < 0.8293 || lat > 55.8271;
  }
  function transformLat(x, y) {
    var ret = -100.0 + 2.0 * x + 3.0 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x));
    ret += (20.0 * Math.sin(6.0 * x * MAP_PI) + 20.0 * Math.sin(2.0 * x * MAP_PI)) * 2.0 / 3.0;
    ret += (20.0 * Math.sin(y * MAP_PI) + 40.0 * Math.sin(y / 3.0 * MAP_PI)) * 2.0 / 3.0;
    ret += (160.0 * Math.sin(y / 12.0 * MAP_PI) + 320 * Math.sin(y * MAP_PI / 30.0)) * 2.0 / 3.0;
    return ret;
  }
  function transformLng(x, y) {
    var ret = 300.0 + x + 2.0 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x));
    ret += (20.0 * Math.sin(6.0 * x * MAP_PI) + 20.0 * Math.sin(2.0 * x * MAP_PI)) * 2.0 / 3.0;
    ret += (20.0 * Math.sin(x * MAP_PI) + 40.0 * Math.sin(x / 3.0 * MAP_PI)) * 2.0 / 3.0;
    ret += (150.0 * Math.sin(x / 12.0 * MAP_PI) + 300.0 * Math.sin(x / 30.0 * MAP_PI)) * 2.0 / 3.0;
    return ret;
  }
  function wgsToGcj(lat, lng) {
    if (outOfChina(lat, lng)) return [Number(lat), Number(lng)];
    var dLat = transformLat(lng - 105.0, lat - 35.0);
    var dLng = transformLng(lng - 105.0, lat - 35.0);
    var radLat = lat / 180.0 * MAP_PI;
    var magic = Math.sin(radLat);
    magic = 1 - MAP_EE * magic * magic;
    var sqrtMagic = Math.sqrt(magic);
    dLat = (dLat * 180.0) / ((MAP_A * (1 - MAP_EE)) / (magic * sqrtMagic) * MAP_PI);
    dLng = (dLng * 180.0) / (MAP_A / sqrtMagic * Math.cos(radLat) * MAP_PI);
    return [Number(lat) + dLat, Number(lng) + dLng];
  }
  function gcjToWgs(lat, lng) {
    if (outOfChina(lat, lng)) return [Number(lat), Number(lng)];
    var wLat = Number(lat);
    var wLng = Number(lng);
    for (var i = 0; i < 2; i++) {
      var gcj = wgsToGcj(wLat, wLng);
      wLat += Number(lat) - gcj[0];
      wLng += Number(lng) - gcj[1];
    }
    return [wLat, wLng];
  }
  function formatDuration(seconds) {
    if (seconds == null || !isFinite(seconds)) return '—';
    var mins = Math.max(1, Math.round(seconds / 60));
    if (mins < 60) return mins + ' 分钟';
    var hours = Math.floor(mins / 60);
    var rest = mins % 60;
    return hours + ' 小时' + (rest ? ' ' + rest + ' 分钟' : '');
  }
  function routeChip(text, cls) {
    var el = $('todayMapRoute');
    if (!el) return;
    if (!text) {
      el.hidden = true;
      el.textContent = '';
      el.className = 'location-route-info today-map-route-info';
      return;
    }
    el.hidden = false;
    el.textContent = text;
    el.className = 'location-route-info today-map-route-info' + (cls ? ' is-' + cls : '');
  }
  function removeLayer(ref) {
    if (ref && state.map && state.map.hasLayer(ref)) state.map.removeLayer(ref);
  }
  function clearRoute() {
    removeLayer(routeState.line);
    removeLayer(routeState.casing);
    removeLayer(routeState.straight);
    routeState.line = null;
    routeState.casing = null;
    routeState.straight = null;
  }
  function resetRoute() {
    routeState.token += 1;
    routeState.key = '';
    routeState.lastAt = 0;
    routeState.loading = false;
    routeState.fittedKey = '';
    clearRoute();
    routeChip('');
  }
  function fitPoints(points) {
    if (!state.map || !points || !points.length) return;
    var supply = selectedSupplyPoint();
    if (validCoord(supply)) points = points.concat([[Number(supply.lat), Number(supply.lng)]]);
    if (points.length === 1) { state.map.setView(points[0], 16, { animate: true }); return; }
    var sidePad = validCoord(supply) ? 100 : 32;
    state.map.fitBounds(L.latLngBounds(points), {
      paddingTopLeft: [sidePad, 116],
      paddingBottomRight: [sidePad, sheetPx() + 24],
      maxZoom: 17
    });
  }
  function drawStraight(item, user) {
    if (!state.map) return;
    var points = [[Number(user.lat), Number(user.lng)], [Number(item.lat), Number(item.lng)]];
    if (!routeState.straight) {
      routeState.straight = L.polyline(points, { color: '#1677ff', weight: 2, opacity: .75, dashArray: '6 5', interactive: false }).addTo(state.map);
    } else {
      routeState.straight.setLatLngs(points);
      if (!state.map.hasLayer(routeState.straight)) routeState.straight.addTo(state.map);
    }
  }
  function drawRoute(points) {
    if (!state.map || !points || points.length < 2) return;
    removeLayer(routeState.straight);
    routeState.straight = null;
    if (!routeState.casing) {
      routeState.casing = L.polyline(points, { color: '#ffffff', weight: 8, opacity: .92, interactive: false }).addTo(state.map);
      routeState.line = L.polyline(points, { color: '#1677ff', weight: 5, opacity: .9, lineCap: 'round', lineJoin: 'round', interactive: false }).addTo(state.map);
    } else {
      routeState.casing.setLatLngs(points);
      routeState.line.setLatLngs(points);
      if (!state.map.hasLayer(routeState.casing)) routeState.casing.addTo(state.map);
      if (!state.map.hasLayer(routeState.line)) routeState.line.addTo(state.map);
    }
  }
  function planRoute(item, force) {
    if (!state.map || !item) return;
    var user = getUser();
    // 无车辆位置或无法获取我的位置时不展示路线与路线提示。
    if (!item.located || !validCoord(item) || !validCoord(user)) {
      clearRoute();
      routeChip('');
      return;
    }
    var key = [String(item.key), Number(item.lat).toFixed(5), Number(item.lng).toFixed(5), Number(user.lat).toFixed(5), Number(user.lng).toFixed(5)].join(',');
    if (routeState.loading && routeState.key === key) return;
    var now = Date.now();
    if (!force && (key === routeState.key || now - routeState.lastAt < ROUTE_MIN_INTERVAL)) return;
    routeState.key = key;
    routeState.lastAt = now;
    routeState.loading = true;
    var token = ++routeState.token;
    routeChip('正在规划驾车路线…', 'loading');
    if (typeof fetch !== 'function') {
      routeState.loading = false;
      routeChip('路线规划失败，显示直线连接', 'error');
      clearRoute();
      drawStraight(item, user);
      return;
    }
    var from = gcjToWgs(user.lat, user.lng);
    var to = gcjToWgs(item.lat, item.lng);
    var url = 'https://router.project-osrm.org/route/v1/driving/' +
      from[1].toFixed(6) + ',' + from[0].toFixed(6) + ';' +
      to[1].toFixed(6) + ',' + to[0].toFixed(6) + '?overview=full&geometries=geojson&steps=false';
    var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = controller ? setTimeout(function () { try { controller.abort(); } catch (error) {} }, 8000) : null;
    function finish() {
      if (timer) clearTimeout(timer);
      if (token === routeState.token) routeState.loading = false;
    }
    fetch(url, controller ? { signal: controller.signal } : {}).then(function (response) {
      if (!response.ok) throw new Error('route request failed');
      return response.json();
    }).then(function (data) {
      if (token !== routeState.token) { finish(); return; }
      var route = data && data.routes && data.routes[0];
      if (!route || !route.geometry || !route.geometry.coordinates || route.geometry.coordinates.length < 2) throw new Error('empty route');
      var points = route.geometry.coordinates.map(function (coord) {
        var gcj = wgsToGcj(coord[1], coord[0]);
        return [gcj[0], gcj[1]];
      });
      drawRoute(points);
      routeChip('驾车 ' + formatDistance(route.distance) + ' · 约 ' + formatDuration(route.duration), 'ok');
      // 每次选中车辆后首次规划完成时缩放到完整路线，后续位置刷新不再跳动视野。
      if (routeState.fittedKey !== String(item.key)) {
        // 取景同时包含车辆终点，避免终点标记落在视野外。
        var boundsPoints = points.slice();
        if (item.destination && validCoord(item.destination)) boundsPoints.push([Number(item.destination.lat), Number(item.destination.lng)]);
        fitPoints(boundsPoints);
        routeState.fittedKey = String(item.key);
      }
      finish();
    }).catch(function () {
      if (token !== routeState.token) { finish(); return; }
      routeChip('路线规划失败，显示直线连接', 'error');
      clearRoute();
      drawStraight(item, user);
      finish();
    });
  }
  function syncRoute(force) {
    var item = findItem(state.selected);
    if (!item) { resetRoute(); return; }
    planRoute(item, force === true);
  }

  function ensureMap() {
    if (state.map) return state.map;
    if (typeof window.L === 'undefined') return null;
    var el = $('todayMapCanvas');
    if (!el) return null;
    try {
      state.map = L.map(el, {
        zoomControl: false,
        attributionControl: true,
        preferCanvas: true,
        minZoom: 11,
        maxZoom: 19,
        scrollWheelZoom: false
      }).setView([22.535, 113.949], 14);
      // 高德栅格底图；正式接入时按地图 SDK 坐标系统一转换。
      state.tiles = L.tileLayer('https://webrd0{s}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8&x={x}&y={y}&z={z}', {
        subdomains: '1234',
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.amap.com/" target="_blank" rel="noopener">高德地图</a>'
      }).addTo(state.map);
      state.tiles.on('tileerror', function () {
        state.tileErrors += 1;
        if (state.tileErrors >= 4) {
          var tip = $('todayMapTileTip');
          if (tip) tip.hidden = false;
        }
      });
      state.tiles.on('tileload', function () {
        var tip = $('todayMapTileTip');
        if (tip) tip.hidden = true;
      });
      state.map.on('click', function () { if (state.selected) deselect(); });
    } catch (error) {
      state.map = null;
    }
    return state.map;
  }
  function pinIcon(item) {
    var cls = 'today-map-pin ' + (item.statusClass || 'unknown');
    if (String(item.key) === String(state.selected)) cls += ' is-selected';
    var badge = '';
    if (item.pending > 0) {
      badge = '<span class="today-map-pin-badge' + (item.overdue ? ' overdue' : '') + '">' + (item.pending > 99 ? '99+' : item.pending) + '</span>';
    }
    var html = '<span class="' + cls + '"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">' +
      '<rect x="5" y="8" width="14" height="8" rx="2"/><path d="M8 16v2M16 16v2"/>' +
      '<circle cx="9" cy="12" r="1.1" fill="currentColor" stroke="none"/><circle cx="15" cy="12" r="1.1" fill="currentColor" stroke="none"/>' +
      '</svg>' + badge + '</span>';
    // 选中车辆回归真实坐标，便于定位核对；其余车辆保留少量环形错位便于点选。
    var isSelected = String(item.key) === String(state.selected);
    var dx = isSelected ? 0 : (item.offsetX || 0);
    var dy = isSelected ? 0 : (item.offsetY || 0);
    return L.divIcon({ className: 'today-map-pin-wrap', iconSize: [34, 34], iconAnchor: [17 + dx, 17 + dy], html: html });
  }
  function userIcon() {
    return L.divIcon({
      className: 'today-map-user-pin',
      iconSize: [16, 16],
      iconAnchor: [8, 8],
      html: '<span class="today-map-user-pulse" aria-hidden="true"></span><span class="today-map-user-dot" aria-hidden="true"></span>'
    });
  }
  function selectedDestination() {
    var item = findItem(state.selected);
    if (!item || !item.destination || !validCoord(item.destination)) return null;
    return item.destination;
  }
  function destinationIcon(reached) {
    return L.divIcon({
      className: 'map-destination-pin' + (reached ? ' is-reached' : ''),
      iconSize: [32, 32],
      iconAnchor: [16, 16],
      html: '<span class="map-destination-icon" aria-hidden="true">' +
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">' +
        '<path d="M6 21V4"/><path d="M6 4.6h9.4l-1.8 3.4 1.8 3.4H6z"/></svg></span>'
    });
  }
  function destinationTooltip(destination, userDistance, vehicleDistance, reached) {
    var meta = [];
    if (reached) meta.push('车辆已到达');
    else if (vehicleDistance != null) meta.push('车辆距终点 ' + formatDistance(vehicleDistance));
    else meta.push('车辆暂无位置');
    if (userDistance != null) meta.push('距您 ' + formatDistance(userDistance));
    return '<strong>终点 · ' + esc(destination.name) + '</strong>' +
      (meta.length ? '<span>' + esc(meta.join(' · ')) + '</span>' : '');
  }
  // 选中车辆展示本班次作业终点，点击终点标记直接导航去终点会合。
  function renderDestination() {
    var map = state.map;
    if (!map) return;
    var item = findItem(state.selected);
    if (window.MaintenanceSupplyPoint) supplyMarker = MaintenanceSupplyPoint.syncMarker(map, supplyMarker, item ? item.network : '');
    var destination = selectedDestination();
    if (!destination) { clearDestination(); return; }
    destState.destination = destination;
    var user = getUser();
    var hasVehicle = !!(item && item.located && validCoord(item));
    var vehicleDistance = hasVehicle ? loc.distance(item, destination) : null;
    var userDistance = validCoord(user) ? loc.distance(user, destination) : null;
    var reached = vehicleDistance != null && vehicleDistance <= DESTINATION_REACHED_METERS;
    destState.reached = reached;
    var latlng = [Number(destination.lat), Number(destination.lng)];
    var html = destinationTooltip(destination, userDistance, vehicleDistance, reached);
    if (!destState.marker) {
      destState.marker = L.marker(latlng, { icon: destinationIcon(reached), zIndexOffset: 150, keyboard: false }).addTo(map);
      destState.marker.bindTooltip(html, { permanent: true, direction: 'bottom', offset: [0, 14], className: 'map-destination-tip', opacity: 1 });
      destState.marker.on('click', function (event) {
        if (event && event.originalEvent && typeof L !== 'undefined' && L.DomEvent) L.DomEvent.stopPropagation(event.originalEvent);
        navigateDestination(destState.destination, destState.reached);
      });
    } else {
      destState.marker.setLatLng(latlng);
      destState.marker.setIcon(destinationIcon(reached));
      if (destState.marker.getTooltip()) destState.marker.setTooltipContent(html);
      if (!map.hasLayer(destState.marker)) destState.marker.addTo(map);
    }
    if (hasVehicle && !reached) {
      var linePoints = [[Number(item.lat), Number(item.lng)], latlng];
      if (!destState.line) {
        destState.line = L.polyline(linePoints, { color: '#722ed1', weight: 2, opacity: .6, dashArray: '4 6', interactive: false }).addTo(map);
      } else {
        destState.line.setLatLngs(linePoints);
        if (!map.hasLayer(destState.line)) destState.line.addTo(map);
      }
    } else if (destState.line && map.hasLayer(destState.line)) {
      map.removeLayer(destState.line);
      destState.line = null;
    }
  }
  function clearDestination() {
    if (destState.marker && state.map && state.map.hasLayer(destState.marker)) state.map.removeLayer(destState.marker);
    if (destState.line && state.map && state.map.hasLayer(destState.line)) state.map.removeLayer(destState.line);
    destState.marker = null;
    destState.line = null;
    destState.destination = null;
    destState.reached = false;
  }
  function navigateDestination(destination, reached) {
    if (!destination || !validCoord(destination)) { notify('终点位置不可用，无法导航'); return; }
    if (reached) { notify('车辆已到达该终点，可导航到车辆位置'); return; }
    var user = getUser();
    var distance = validCoord(user) ? loc.distance(user, destination) : null;
    notify(distance != null ? '前往终点：' + destination.name + ' · 距您 ' + formatDistance(distance) : '前往终点：' + destination.name);
    var url = 'https://uri.amap.com/navigation?to=' + Number(destination.lng).toFixed(6) + ',' + Number(destination.lat).toFixed(6) +
      ',' + encodeURIComponent(destination.name || '车辆终点') + '&mode=car&policy=1&src=kuwash-maintenance&coordinate=gaode&callnative=1';
    window.open(url, '_blank', 'noopener,noreferrer');
  }
  // 位置相近或重合的车辆按环形做少量像素错位，保证每辆车都可点选，不修改真实坐标。
  function spread(items) {
    var groups = {};
    items.forEach(function (item) {
      if (!item.located || !validCoord(item)) { item.offsetX = 0; item.offsetY = 0; return; }
      var key = Math.round(Number(item.lat) / 0.0012) + '|' + Math.round(Number(item.lng) / 0.0012);
      if (!groups[key]) groups[key] = [];
      groups[key].push(item);
    });
    Object.keys(groups).forEach(function (key) {
      var list = groups[key];
      if (list.length < 2) { list[0].offsetX = 0; list[0].offsetY = 0; return; }
      var radius = list.length > 2 ? Math.min(46, 26 + (list.length - 2) * 4) : 26;
      list.forEach(function (item, index) {
        var angle = (Math.PI * 2 * index) / list.length - Math.PI / 2;
        item.offsetX = Math.round(Math.cos(angle) * radius);
        item.offsetY = Math.round(Math.sin(angle) * radius);
      });
    });
  }
  function renderMarkers() {
    var map = state.map;
    if (!map) return;
    var seen = {};
    state.items.forEach(function (item) {
      if (!item.located || !validCoord(item)) return;
      seen[item.key] = true;
      var latlng = [Number(item.lat), Number(item.lng)];
      var marker = state.markers[item.key];
      if (!marker) {
        marker = L.marker(latlng, { icon: pinIcon(item), riseOnHover: true, keyboard: false, zIndexOffset: 100 }).addTo(map);
        marker.on('click', function (event) {
          if (event && event.originalEvent && typeof L !== 'undefined' && L.DomEvent) L.DomEvent.stopPropagation(event.originalEvent);
          select(item.key);
        });
        state.markers[item.key] = marker;
      } else {
        marker.setLatLng(latlng);
        marker.setIcon(pinIcon(item));
        if (!map.hasLayer(marker)) marker.addTo(map);
      }
    });
    Object.keys(state.markers).forEach(function (key) {
      if (seen[key]) return;
      map.removeLayer(state.markers[key]);
      delete state.markers[key];
    });
  }
  function renderUser(user) {
    var map = state.map;
    if (!map) return;
    if (validCoord(user)) {
      var latlng = [Number(user.lat), Number(user.lng)];
      if (!state.user) {
        state.user = L.marker(latlng, { icon: userIcon(), zIndexOffset: 200, keyboard: false }).addTo(map);
        state.user.bindTooltip('我的位置', { direction: 'bottom', offset: [0, 12], className: 'today-map-pin-tip', opacity: 1 });
      } else {
        state.user.setLatLng(latlng);
        if (!map.hasLayer(state.user)) state.user.addTo(map);
      }
    } else if (state.user) {
      map.removeLayer(state.user);
      state.user = null;
    }
  }
  // 底部面板高度随内容自适应，浮层与地图取景按实际高度计算，避免固定高度产生空白或遮挡。
  // 取景使用目标高度：半屏最高 40vh、展开固定 76vh，避免高度过渡期间读到中间值导致视野被压缩。
  function sheetPx() {
    var viewport = window.innerHeight;
    if (state.sheet === 'full') return viewport * 0.76;
    var sheet = $('todayMapSheet');
    var measured = sheet ? sheet.getBoundingClientRect().height : 0;
    if (measured > 0) {
      if (state.sheet === 'half') return Math.min(measured, viewport * 0.4);
      return measured;
    }
    if (state.sheet === 'collapsed') return 70;
    return viewport * 0.4;
  }
  function updateSheetMetrics() {
    var shell = document.querySelector('.today-map-shell');
    var sheet = $('todayMapSheet');
    if (!shell || !sheet) return;
    var height = sheet.getBoundingClientRect().height;
    if (height > 0) shell.style.setProperty('--today-sheet-px', Math.round(height) + 'px');
  }
  function locatedPoints() {
    var points = [];
    state.items.forEach(function (item) {
      if (item.located && validCoord(item)) points.push([Number(item.lat), Number(item.lng)]);
    });
    return points;
  }
  function fitAll() {
    if (!state.map) return;
    var points = locatedPoints();
    if (!points.length) return;
    if (points.length === 1) { state.map.setView(points[0], 16); return; }
    state.map.fitBounds(L.latLngBounds(points), {
      paddingTopLeft: [32, 100],
      paddingBottomRight: [32, sheetPx() + 24],
      maxZoom: 16
    });
  }
  function centerSelected() {
    var item = findItem(state.selected);
    if (!item || !state.map || !item.located || !validCoord(item)) return;
    var zoom = Math.max(state.map.getZoom(), 15);
    state.map.setView([Number(item.lat), Number(item.lng)], zoom, { animate: true });
  }
  function renderSummary() {
    var total = state.items.length;
    var located = 0, pending = 0, overdue = 0;
    state.items.forEach(function (item) {
      if (item.located) located += 1;
      pending += item.pending || 0;
      overdue += item.overdue || 0;
    });
    var top = total + ' 辆 · 待办 ' + pending + ' 项' + (overdue ? ' · 逾期 ' + overdue : '');
    var sheet = '共 ' + total + ' 辆' + (located < total ? ' · ' + (total - located) + ' 辆位置未知' : '') + ' · 待办 ' + pending + ' 项';
    var topEl = $('todayMapSummary');
    var sheetEl = $('todayMapSheetSummary');
    if (topEl) topEl.textContent = top;
    if (sheetEl) sheetEl.textContent = sheet;
  }
  // 第3行实时状态：电量、水量、速度、上报时间；与车辆实时位置弹窗共用同一降级口径。
  function telemetryHtml(item) {
    var t = item && loc && typeof loc.getTelemetry === 'function' ? loc.getTelemetry(item.network) : null;
    var battery = t && t.battery != null ? Math.round(t.battery) + '%' : '—';
    var water = t && t.water != null ? Math.round(t.water) + '%' : '—';
    var speed = t && t.speed != null ? Math.round(t.speed) + ' km/h' : '—';
    var at = t && t.at ? String(t.at).slice(11, 19) : '—';
    return '<div class="vehicle-telemetry" aria-label="车辆实时状态">' +
      '<div class="vehicle-telemetry-item"><span>电量</span><strong>' + esc(battery) + '</strong></div>' +
      '<div class="vehicle-telemetry-item"><span>水量</span><strong>' + esc(water) + '</strong></div>' +
      '<div class="vehicle-telemetry-item"><span>速度</span><strong>' + esc(speed) + '</strong></div>' +
      '<div class="vehicle-telemetry-item"><span>上报时间</span><strong>' + esc(at) + '</strong></div></div>';
  }
  // 选中车辆卡片与车辆实时位置弹窗同构：距离与状态、实时状态、刷新与导航、请求平行驾驶/今日任务、刷新提示。
  function detailHtml(item) {
    var statusText = item.statusLabel || '状态未知';
    var distance = item.located ? '距您 ' + formatDistance(item.distance) : '位置未知';
    var hint;
    if (!item.located) hint = '暂无车辆位置，可稍后刷新重试';
    else if (item.offline) hint = '车辆离线，地图显示最后定位位置，位置不再更新';
    else if (!validCoord(getUser())) hint = '无法获取您的位置，仅显示车辆位置';
    else hint = '位置每 ' + Math.round(REFRESH_MS / 1000) + ' 秒自动刷新，请在安全位置查看';
    var navDisabled = item.located ? '' : ' disabled';
    var count = item.taskCount || 0;
    var countText = count > 99 ? '99+' : String(count);
    return '<div class="today-map-detail">' +
      '<div class="today-map-detail-head"><div class="today-map-detail-title"><strong>' + esc(item.label) + '</strong>' +
      '<span>' + (item.plate ? esc(item.plate) + ' · ' : '') + esc(distance) + '</span></div>' +
      '<div class="today-map-detail-head-right"><span class="today-map-status ' + esc(item.statusClass || 'unknown') + '">' + esc(statusText) + '</span>' +
      '<button type="button" class="today-map-detail-close" data-map-deselect aria-label="取消选中">×</button></div></div>' +
      telemetryHtml(item) +
      (window.MaintenanceSupplyPoint ? MaintenanceSupplyPoint.cardHtml(item.network) : '') +
      '<div class="location-actions">' +
      '<button type="button" class="location-refresh" data-map-item-refresh>刷新位置</button>' +
      '<button type="button" class="location-navigate" data-map-nav="' + esc(item.key) + '"' + navDisabled + '>导航到车辆</button></div>' +
      '<div class="location-tools" aria-label="车辆业务功能">' +
      '<button type="button" class="location-tool" data-map-parallel aria-label="请求平行驾驶" aria-haspopup="dialog" aria-controls="parallelDrivingSheet">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="2"/><path d="M4 11h6m4 0h6m-8 3v6"/></svg><span>请求平行驾驶</span></button>' +
      '<button type="button" class="location-tool" data-map-task="' + esc(item.key) + '" aria-label="查看车辆今日任务">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M5 4h14v16H5z"/><path d="M8 9h8M8 13h5M8 17h3"/></svg><span>今日任务</span>' +
      '<em class="location-tool-count"' + (count ? '' : ' hidden') + '>' + countText + '</em></button></div>' +
      '<p class="location-hint">' + esc(hint) + '</p></div>';
  }
  function rowHtml(item) {
    var statusText = item.statusLabel || '状态未知';
    var distance = item.located ? formatDistance(item.distance) : '位置未知';
    var meta = item.pending ? '待办 ' + item.pending : '暂无待办';
    var sub = item.overdue ? '<em class="alert">逾期 ' + item.overdue + '</em>' : (item.offline ? '<em>离线末次</em>' : '');
    return '<button type="button" class="today-map-vehicle' + (String(item.key) === String(state.selected) ? ' is-selected' : '') + (item.located ? '' : ' is-unknown') + '" data-map-key="' + esc(item.key) + '">' +
      '<span class="today-map-state ' + esc(item.statusClass || 'unknown') + '" aria-hidden="true"></span>' +
      '<span class="today-map-vehicle-main"><strong>' + esc(item.label) + '</strong><span>' + esc(statusText + ' · ' + distance) + '</span></span>' +
      '<span class="today-map-vehicle-meta"><b>' + esc(meta) + '</b>' + sub + '</span></button>';
  }
  function orderedItems() {
    var located = [], unknown = [];
    state.items.forEach(function (item) { (item.located ? located : unknown).push(item); });
    return located.concat(unknown);
  }
  function renderSheetBody() {
    var body = $('todayMapSheetBody');
    if (!body) return;
    var selected = findItem(state.selected);
    if (selected) {
      body.innerHTML = detailHtml(selected);
      body.scrollTop = 0;
      updateSheetMetrics();
      return;
    }
    var list = orderedItems();
    if (!list.length) {
      body.innerHTML = '<div class="today-map-empty" style="position:static;left:auto;right:auto;top:auto;bottom:auto;margin-top:8px;padding:24px 12px;box-shadow:none">' +
        '<strong>当前筛选暂无车辆</strong><span>可调整筛选或返回列表查看</span></div>';
      updateSheetMetrics();
      return;
    }
    var top = body.scrollTop;
    body.innerHTML = list.map(rowHtml).join('');
    body.scrollTop = top;
    updateSheetMetrics();
  }
  function updateMarkerStyles() {
    state.items.forEach(function (item) {
      var marker = state.markers[item.key];
      if (marker) marker.setIcon(pinIcon(item));
    });
  }
  function select(key) {
    var item = findItem(key);
    if (!item) return;
    var changed = String(state.selected) !== String(key);
    state.selected = String(key);
    if (changed) resetRoute();
    updateMarkerStyles();
    renderSheetBody();
    setSheet('detail');
    renderDestination();
    if (item.located && validCoord(item)) {
      focusSelected(item);
      planRoute(item, true);
    } else {
      focusSelected(item);
      notify('该车辆暂无有效位置，任务仍可查看');
    }
  }
  function focusSelected(item) {
    if (!item || !state.map) return;
    var supply = selectedSupplyPoint();
    if (!item.located || !validCoord(item)) {
      if (validCoord(supply)) fitPoints([[Number(supply.lat), Number(supply.lng)]]);
      return;
    }
    var user = getUser();
    if (validCoord(user) || validCoord(supply)) {
      var points = [[Number(item.lat), Number(item.lng)]];
      if (validCoord(user)) points.push([Number(user.lat), Number(user.lng)]);
      if (item.destination && validCoord(item.destination)) points.push([Number(item.destination.lat), Number(item.destination.lng)]);
      fitPoints(points);
    } else {
      centerSelected();
    }
  }
  function deselect() {
    if (!state.selected) return;
    state.selected = '';
    resetRoute();
    clearDestination();
    if (supplyMarker && state.map) { state.map.removeLayer(supplyMarker); supplyMarker = null; }
    updateMarkerStyles();
    renderSheetBody();
    setSheet('half');
    fitAll();
  }
  function setSheet(mode) {
    state.sheet = mode;
    var shell = document.querySelector('.today-map-shell');
    if (shell) shell.setAttribute('data-sheet', mode);
    var handle = $('todayMapHandle');
    if (handle) handle.setAttribute('aria-expanded', mode === 'full' ? 'true' : 'false');
    updateSheetMetrics();
    requestAnimationFrame(updateSheetMetrics);
    setTimeout(updateSheetMetrics, 260);
    if (state.map) setTimeout(function () { try { state.map.invalidateSize(); } catch (e) {} }, 240);
  }
  // 详情卡片贴合内容，不再提供展开/收起；列表态保留展开浏览多车。
  function toggleSheet() {
    if (state.sheet === 'detail') return;
    setSheet(state.sheet === 'full' ? 'half' : 'full');
  }

  function openFilter() {
    var wrap = $('todayMapFilter');
    if (!wrap) return;
    renderFilter();
    wrap.hidden = false;
    var close = wrap.querySelector('[data-map-filter-close]');
    if (close) close.focus({ preventScroll: true });
  }
  function closeFilter() {
    var wrap = $('todayMapFilter');
    if (wrap) wrap.hidden = true;
  }
  function filterGroup(title, key, options, current) {
    return '<div class="today-map-filter-group"><span>' + esc(title) + '</span><div class="today-map-filter-options">' +
      options.map(function (option) {
        var active = String(option.value) === String(current);
        return '<button type="button" class="today-map-filter-option' + (active ? ' active' : '') + '" data-map-filter-key="' + esc(key) +
          '" data-map-filter-value="' + esc(option.value) + '" aria-pressed="' + active + '">' + esc(option.label) + '</button>';
      }).join('') + '</div></div>';
  }
  function renderFilter() {
    var body = $('todayMapFilterBody');
    if (!body || !state.opts) return;
    var current = typeof state.opts.getFilters === 'function' ? state.opts.getFilters() : {};
    body.innerHTML =
      filterGroup('工作类型', 'workType', [
        { value: 'all', label: '全部工作' },
        { value: 'plan', label: '周期运维' },
        { value: 'dynamic', label: '即时运维' }
      ], current.workType || 'all') +
      filterGroup('任务状态', 'status', [
        { value: 'all', label: '全部状态' },
        { value: 'running', label: '进行中' },
        { value: 'overdue', label: '已逾期' },
        { value: 'done', label: '已完成' }
      ], current.status || 'all') +
      filterGroup('车辆状态', 'vehicleStatus', [
        { value: '', label: '全部状态' },
        { value: 'online', label: '在线' },
        { value: 'offline', label: '离线' },
        { value: 'sleep', label: '休眠' },
        { value: 'charging', label: '充电' }
      ], current.vehicleStatus || '') +
      filterGroup('距离', 'distance', [
        { value: '', label: '不限距离' },
        { value: 'near', label: '300米内' },
        { value: 'mid', label: '300米–1公里' },
        { value: 'far', label: '1–3公里' },
        { value: 'remote', label: '3公里以上' },
        { value: 'unknown', label: '距离未知' }
      ], current.distance || '');
  }
  function applyFilterPatch(patch) {
    if (!state.opts || typeof state.opts.applyFilter !== 'function') return;
    state.opts.applyFilter(patch);
    renderFilter();
  }
  function openTasks(item) {
    if (!item || !state.opts || typeof state.opts.onOpenTasks !== 'function') return;
    if (!item.network) { notify('车辆标识缺失，无法查看任务'); return; }
    state.opts.onOpenTasks(item);
  }
  function navigate(item) {
    if (!item) return;
    if (!item.located || !validCoord(item)) { notify('暂无车辆位置，无法导航'); return; }
    if (item.offline) notify('车辆离线，按最后定位位置导航');
    var url = 'https://uri.amap.com/navigation?to=' + Number(item.lng).toFixed(6) + ',' + Number(item.lat).toFixed(6) +
      ',' + encodeURIComponent(item.label || '目标车辆') + '&mode=car&policy=1&src=kuwash-maintenance&coordinate=gaode&callnative=1';
    window.open(url, '_blank', 'noopener,noreferrer');
  }
  function simulate() {
    if (!loc || typeof loc.simulateVehicleMove !== 'function') return;
    state.items.forEach(function (item) {
      if (!item.network || !item.located) return;
      loc.simulateVehicleMove(item.network, 90);
    });
  }
  // 自动刷新只更新位置、状态和距离，不重建任务摘要；任务变化由今日运维页刷新后整体同步。
  function refreshPositions(forceRoute) {
    if (!state.items.length) return;
    state.items.forEach(function (item) {
      if (!item.network || !loc) return;
      var record = typeof loc.getVehicle === 'function' ? loc.getVehicle(item.network) : null;
      var status = typeof loc.getVehicleStatus === 'function' ? loc.getVehicleStatus(item.network, item.projectId) : null;
      var info = statusOf(status);
      item.lat = record ? record.lat : null;
      item.lng = record ? record.lng : null;
      item.located = !!(status && status.displayLocated && record);
      item.statusLabel = info.label;
      item.statusClass = info.cls;
      item.offline = info.offline;
      item.distance = status && status.distance != null ? status.distance : null;
      item.lastLocatedAt = status && status.lastLocatedAt ? status.lastLocatedAt : '';
      item.destination = typeof loc.getDestination === 'function' ? loc.getDestination(item.network) : null;
    });
    spread(state.items);
    renderMarkers();
    renderUser(getUser());
    renderSummary();
    renderSheetBody();
    renderDestination();
    var empty = $('todayMapEmpty');
    if (empty) empty.hidden = state.items.length > 0 && (locatedPoints().length > 0 || !!selectedDestination() || validCoord(selectedSupplyPoint()));
    // 选中车辆的路线随位置刷新重新规划，15 秒内不重复请求，手动刷新立即重算。
    syncRoute(forceRoute === true);
  }
  function manualRefresh() {
    simulate();
    refreshPositions(true);
    notify('位置已刷新');
  }
  function refreshItem() {
    var item = findItem(state.selected);
    if (!item) return;
    if (item.network && item.located && loc && typeof loc.simulateVehicleMove === 'function') loc.simulateVehicleMove(item.network, 110);
    refreshPositions(true);
    if (!item.located) notify('暂无车辆位置，请稍后重试');
    else if (item.offline) notify('车辆离线，显示最后定位位置');
    else notify('位置已更新');
  }
  // 平行驾驶请求直接打开共享表单，保留当前运维地图与选中车辆。
  function openParallelDriving() {
    var item = findItem(state.selected);
    if (!item) return;
    if (!item.network) { notify('车辆标识缺失，无法请求平行驾驶'); return; }
    window.MaintenanceParallelDriving.open(item.network, { plate: item.plate, source: 'today-map' });
  }
  function startTimer() {
    stopTimer();
    state.timer = setInterval(function () {
      if (!state.open || document.hidden) return;
      simulate();
      refreshPositions();
    }, REFRESH_MS);
  }
  function stopTimer() {
    if (state.timer) { clearInterval(state.timer); state.timer = null; }
  }

  function sync(items, opts) {
    state.items = items || [];
    // 车辆终点随车辆数据同步，用于选中车辆时展示会合参考。
    state.items.forEach(function (item) {
      item.destination = loc && typeof loc.getDestination === 'function' ? loc.getDestination(item.network) : null;
    });
    if (opts) state.opts = opts;
    if (state.selected && !findItem(state.selected)) {
      state.selected = '';
      resetRoute();
      if (state.sheet === 'detail') setSheet('half');
    }
    if (state.selected && state.open && state.sheet !== 'detail') setSheet('detail');
    spread(state.items);
    var map = ensureMap();
    var fallback = $('todayMapFallback');
    if (!map) {
      if (fallback) fallback.hidden = false;
      renderSummary();
      renderSheetBody();
      return;
    }
    if (fallback) fallback.hidden = true;
    try { map.invalidateSize(); } catch (error) {}
    renderMarkers();
    renderUser(getUser());
    renderSummary();
    renderSheetBody();
    renderDestination();
    var empty = $('todayMapEmpty');
    if (empty) {
      var points = locatedPoints();
      empty.hidden = state.items.length > 0 && (points.length > 0 || !!selectedDestination() || validCoord(selectedSupplyPoint()));
      var title = empty.querySelector('strong');
      var hint = empty.querySelector('span');
      if (state.items.length && !points.length) {
        if (title) title.textContent = '当前车辆暂无可显示位置';
        if (hint) hint.textContent = '任务仍可在下方车辆列表查看';
      } else {
        if (title) title.textContent = '当前筛选暂无可显示车辆';
        if (hint) hint.textContent = '可调整筛选或返回列表查看';
      }
    }
    if (!state.fitted) {
      var selectedItem = findItem(state.selected);
      if (selectedItem && ((selectedItem.located && validCoord(selectedItem)) || validCoord(selectedSupplyPoint()))) focusSelected(selectedItem);
      else fitAll();
      state.fitted = true;
    }
    if ($('todayMapFilter') && !$('todayMapFilter').hidden) renderFilter();
    syncRoute(false);
  }
  function open(items, opts) {
    state.opts = opts || {};
    state.items = items || [];
    state.selected = state.opts.selected || '';
    state.returnFocus = document.activeElement;
    var view = $('todayMapView');
    if (!view) return;
    state.open = true;
    state.fitted = false;
    view.hidden = false;
    document.body.classList.add('today-map-open');
    setSheet(state.selected ? 'detail' : 'half');
    var map = ensureMap();
    if (map) { try { map.invalidateSize(); } catch (error) {} }
    sync(state.items, state.opts);
    setTimeout(function () {
      if (!state.open) return;
      try { if (state.map) state.map.invalidateSize(); } catch (error) {}
      var item = findItem(state.selected);
      if (item) focusSelected(item);
      else fitAll();
    }, 60);
    startTimer();
    var back = view.querySelector('[data-map-close]');
    if (back) back.focus({ preventScroll: true });
  }
  function close() {
    if (!state.open) return;
    state.open = false;
    state.selected = '';
    resetRoute();
    clearDestination();
    if (supplyMarker && state.map) { state.map.removeLayer(supplyMarker); supplyMarker = null; }
    stopTimer();
    closeFilter();
    var view = $('todayMapView');
    if (view) view.hidden = true;
    document.body.classList.remove('today-map-open');
    if (state.opts && typeof state.opts.onClose === 'function') state.opts.onClose();
    var focus = state.returnFocus;
    state.returnFocus = null;
    if (focus && focus.focus) { try { focus.focus({ preventScroll: true }); } catch (error) {} }
  }

  function bind() {
    var view = $('todayMapView');
    if (!view) return;
    view.addEventListener('click', function (event) {
      if (event.target.closest('[data-map-close]')) { close(); return; }
      if (event.target.closest('#todayMapRefresh')) { manualRefresh(); return; }
      if (event.target.closest('[data-map-fit]')) { fitAll(); return; }
      if (event.target.closest('[data-map-locate]')) {
        var user = getUser();
        if (!validCoord(user)) { notify('无法获取您的位置'); return; }
        if (state.map) state.map.setView([Number(user.lat), Number(user.lng)], 16, { animate: true });
        return;
      }
      if (event.target.closest('[data-map-filter-open]')) { openFilter(); return; }
      if (event.target.closest('[data-map-filter-close]') || event.target.closest('[data-map-filter-done]')) { closeFilter(); return; }
      if (event.target.closest('[data-map-filter-reset]')) { applyFilterPatch({ workType: 'all', status: 'all', distance: '', vehicleStatus: '' }); return; }
      var option = event.target.closest('[data-map-filter-key]');
      if (option) {
        var key = option.dataset.mapFilterKey;
        var value = option.dataset.mapFilterValue;
        if (key === 'workType') applyFilterPatch({ workType: value });
        else if (key === 'status') applyFilterPatch({ status: value });
        else if (key === 'distance') applyFilterPatch({ distance: value });
        else if (key === 'vehicleStatus') applyFilterPatch({ vehicleStatus: value });
        return;
      }
      if (event.target.closest('#todayMapHandle')) { toggleSheet(); return; }
      if (event.target.closest('[data-map-deselect]')) { deselect(); return; }
      if (event.target.closest('[data-map-item-refresh]')) { refreshItem(); return; }
      if (event.target.closest('[data-map-parallel]')) { openParallelDriving(); return; }
      var navButton = event.target.closest('[data-map-nav]');
      if (navButton) { navigate(findItem(navButton.dataset.mapNav)); return; }
      var taskButton = event.target.closest('[data-map-task]');
      if (taskButton) { openTasks(findItem(taskButton.dataset.mapTask)); return; }
      var row = event.target.closest('[data-map-key]');
      if (row) { select(row.dataset.mapKey); return; }
    });
    document.addEventListener('keydown', function (event) {
      if (!state.open || event.key !== 'Escape') return;
      // 车辆实时位置或请求弹窗叠在地图之上时，返回键只关闭上层弹窗。
      if (event.defaultPrevented) return;
      if (window.MaintenanceParallelDriving && MaintenanceParallelDriving.isOpen()) return;
      var locationSheet = $('vehicleLocationSheet');
      if (locationSheet && !locationSheet.hidden) return;
      var filter = $('todayMapFilter');
      if (filter && !filter.hidden) { closeFilter(); return; }
      if (state.selected) { deselect(); return; }
      close();
    });
    document.addEventListener('visibilitychange', function () {
      if (!state.open) return;
      if (document.hidden) { stopTimer(); return; }
      simulate();
      refreshPositions();
      startTimer();
    });
    window.addEventListener('resize', function () {
      if (!state.open) return;
      updateSheetMetrics();
      try { if (state.map) state.map.invalidateSize(false); } catch (error) {}
    });
  }

  function init() {
    if (!$('todayMapView')) return;
    bind();
  }

  window.MaintenanceTodayMap = {
    open: open,
    sync: sync,
    close: close,
    isOpen: function () { return state.open; },
    selected: function () { return state.selected; }
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
