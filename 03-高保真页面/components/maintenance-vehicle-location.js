/* 今日运维：即时运维车辆实时位置查看。高保真原型使用 SVG/CSS 示意地图，正式接入替换为地图 SDK。 */
(function () {
  'use strict';
  var loc = window.MAINTENANCE_LOCATION;
  var currentProject = window.CityStewardCommon && typeof CityStewardCommon.getCurrentProject === 'function'
    ? CityStewardCommon.getCurrentProject()
    : { id: '' };
  var REFRESH_MS = 5000;
  var REFRESH_SECONDS = Math.round(REFRESH_MS / 1000);
  // 车辆与终点距离小于该值时视为已到达，终点不再作为会合参考。
  var DESTINATION_REACHED_METERS = 150;
  var state = { open: false, network: '', label: '', timer: null, returnFocus: null };

  function $(id) { return document.getElementById(id); }
  function validCoord(item) {
    return !!item && item.lat != null && item.lng != null && item.lat !== '' && item.lng !== '' &&
      isFinite(item.lat) && isFinite(item.lng) &&
      Math.abs(Number(item.lat)) <= 90 && Math.abs(Number(item.lng)) <= 180 &&
      !(Number(item.lat) === 0 && Number(item.lng) === 0);
  }
  function formatDistance(meters) {
    if (meters == null || !isFinite(meters)) return '距离未知';
    return meters < 1000 ? Math.round(meters) + ' 米' : (meters / 1000).toFixed(1) + ' 公里';
  }
  function identityOf(record, network) {
    var values = [network, record && record.plate];
    var list = [];
    values.forEach(function (value) {
      var text = String(value == null ? '' : value).trim();
      if (text && text !== '—' && text !== '-' && list.indexOf(text) === -1) list.push(text);
    });
    return list.join(' · ') || '目标车辆';
  }
  function statusText(record) {
    if (!record) return '未知';
    var vehicleStatus = String(record.vehicleStatus || '').toLowerCase();
    var onlineStatus = String(record.onlineStatus || '').toLowerCase();
    if (vehicleStatus === 'sleeping' || vehicleStatus === 'sleep') return '休眠';
    if (vehicleStatus === 'charging') return '充电';
    if (onlineStatus === 'offline') return '离线';
    if (onlineStatus === 'location-error') return '定位异常';
    return '在线';
  }
  function statusClass(label) {
    if (label === '离线') return 'offline';
    if (label === '休眠') return 'sleep';
    if (label === '充电') return 'charging';
    if (label === '定位异常') return 'error';
    return 'online';
  }
  function notify(message) {
    var el = $('toast');
    if (!el) return;
    el.textContent = message;
    el.classList.add('show');
    clearTimeout(notify.timer);
    notify.timer = setTimeout(function () { el.classList.remove('show'); }, 2600);
  }
  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }
  function todayKey() {
    return new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Shanghai' });
  }
  var WORK_ORDER = { overdue: 0, running: 1, pending: 2, done: 3 };
  var mapState = { map: null, tiles: null, vehicle: null, user: null, line: null, fitted: false, destination: null, destinationMarker: null, destinationReached: false, destLine: null };
  var supplyMarker = null;
  var routeState = { key: '', lastAt: 0, token: 0, loading: false, line: null, casing: null, failed: false, fittedOnce: false };
  var ROUTE_MIN_INTERVAL = 15000;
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
    var el = $('locationRouteInfo');
    if (!el) return;
    if (!text) {
      el.hidden = true;
      el.textContent = '';
      return;
    }
    el.hidden = false;
    el.textContent = text;
    el.className = 'location-route-info' + (cls ? ' is-' + cls : '');
  }
  function clearRoute() {
    if (routeState.line && mapState.map && mapState.map.hasLayer(routeState.line)) mapState.map.removeLayer(routeState.line);
    if (routeState.casing && mapState.map && mapState.map.hasLayer(routeState.casing)) mapState.map.removeLayer(routeState.casing);
    routeState.line = null;
    routeState.casing = null;
  }
  function resetRoute() {
    routeState.token += 1;
    routeState.key = '';
    routeState.lastAt = 0;
    routeState.loading = false;
    routeState.failed = false;
    routeState.fittedOnce = false;
    clearRoute();
    routeChip('');
  }
  function drawRoute(points) {
    if (!mapState.map || !points || points.length < 2) return;
    if (!routeState.casing) {
      routeState.casing = L.polyline(points, { color: '#ffffff', weight: 8, opacity: .92, interactive: false }).addTo(mapState.map);
      routeState.line = L.polyline(points, { color: '#1677ff', weight: 5, opacity: .9, lineCap: 'round', lineJoin: 'round', interactive: false }).addTo(mapState.map);
    } else {
      routeState.casing.setLatLngs(points);
      routeState.line.setLatLngs(points);
      if (!mapState.map.hasLayer(routeState.casing)) routeState.casing.addTo(mapState.map);
      if (!mapState.map.hasLayer(routeState.line)) routeState.line.addTo(mapState.map);
    }
    if (mapState.line && mapState.map.hasLayer(mapState.line)) mapState.map.removeLayer(mapState.line);
    if (!routeState.fittedOnce) {
      // 路线取景同时包含车辆终点，避免终点标记落在视野外。
      var fitPoints = points.slice();
      if (mapState.destination && validCoord(mapState.destination)) {
        fitPoints.push([Number(mapState.destination.lat), Number(mapState.destination.lng)]);
      }
      var supply = window.MaintenanceSupplyPoint && MaintenanceSupplyPoint.getPoint(state.network);
      if (validCoord(supply)) fitPoints.push([Number(supply.lat), Number(supply.lng)]);
      var sidePad = validCoord(supply) ? 100 : 36;
      mapState.map.fitBounds(L.latLngBounds(fitPoints), {
        paddingTopLeft: [sidePad, 84],
        paddingBottomRight: [sidePad, bottomPad()],
        maxZoom: 17
      });
      routeState.fittedOnce = true;
    }
  }
  function planRoute(record, user, force) {
    if (!validCoord(record) || !validCoord(user) || !mapState.map) return;
    var key = [Number(record.lat).toFixed(5), Number(record.lng).toFixed(5), Number(user.lat).toFixed(5), Number(user.lng).toFixed(5)].join(',');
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
      routeState.failed = true;
      routeChip('路线规划失败，显示直线连接', 'error');
      return;
    }
    var from = gcjToWgs(user.lat, user.lng);
    var to = gcjToWgs(record.lat, record.lng);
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
      routeState.failed = false;
      routeChip('驾车 ' + formatDistance(route.distance) + ' · 约 ' + formatDuration(route.duration), 'ok');
      finish();
    }).catch(function () {
      if (token !== routeState.token) { finish(); return; }
      routeState.failed = true;
      clearRoute();
      routeChip('路线规划失败，显示直线连接', 'error');
      // 恢复两点直线连接，避免路线请求失败时地图缺少方位参考。
      render();
      finish();
    });
  }

  function ensureMap() {
    if (mapState.map || typeof window.L === 'undefined') return mapState.map;
    var el = $('locationMap');
    if (!el) return null;
    try {
      mapState.map = L.map(el, {
        zoomControl: false,
        attributionControl: true,
        preferCanvas: true,
        minZoom: 12,
        maxZoom: 19,
        scrollWheelZoom: false
      }).setView([22.535, 113.949], 15);
      // 高德栅格底图在国内网络可直接访问；正式接入时按地图 SDK 坐标系统一转换。
      mapState.tiles = L.tileLayer('https://webrd0{s}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8&x={x}&y={y}&z={z}', {
        subdomains: '1234',
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.amap.com/" target="_blank" rel="noopener">高德地图</a>'
      }).addTo(mapState.map);
      // 底图瓦片失败时保留点位，并提示仅显示位置点位。
      mapState.tiles.on('tileerror', function () {
        mapState.tileErrors = (mapState.tileErrors || 0) + 1;
        if (mapState.tileErrors >= 4) {
          var tip = $('locationTileTip');
          if (tip) tip.hidden = false;
        }
      });
      mapState.tiles.on('tileload', function () {
        var tip = $('locationTileTip');
        if (tip) tip.hidden = true;
      });
    } catch (error) {
      mapState.map = null;
    }
    return mapState.map;
  }
  function vehicleIcon(offline) {
    return L.divIcon({
      className: 'location-vehicle-pin' + (offline ? ' offline' : ''),
      iconSize: [38, 38],
      iconAnchor: [19, 19],
      html: '<span class="location-vehicle-icon" aria-hidden="true"><svg viewBox="0 0 32 32"><rect x="6" y="11" width="20" height="11" rx="3" fill="currentColor"/><rect x="18" y="8" width="6" height="5" rx="1.5" fill="currentColor" opacity=".55"/><circle cx="11" cy="24" r="3" fill="#fff" stroke="currentColor" stroke-width="2"/><circle cx="22" cy="24" r="3" fill="#fff" stroke="currentColor" stroke-width="2"/></svg></span>'
    });
  }
  function userIcon() {
    return L.divIcon({
      className: 'location-user-pin',
      iconSize: [16, 16],
      iconAnchor: [8, 8],
      html: '<span class="location-user-pulse" aria-hidden="true"></span><span class="location-user-dot" aria-hidden="true"></span>'
    });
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
  // 车辆本班次作业终点：作为会合参考展示，点击终点标记直接导航到终点。
  function renderDestination(record, user) {
    var map = mapState.map;
    if (!map) return;
    var destination = loc && typeof loc.getDestination === 'function' ? loc.getDestination(state.network) : null;
    if (!destination || !validCoord(destination)) { clearDestination(); return; }
    mapState.destination = destination;
    var hasVehicle = validCoord(record);
    var vehicleDistance = hasVehicle ? loc.distance(record, destination) : null;
    var userDistance = validCoord(user) ? loc.distance(user, destination) : null;
    var reached = vehicleDistance != null && vehicleDistance <= DESTINATION_REACHED_METERS;
    mapState.destinationReached = reached;
    var latlng = [Number(destination.lat), Number(destination.lng)];
    var html = destinationTooltip(destination, userDistance, vehicleDistance, reached);
    if (!mapState.destinationMarker) {
      mapState.destinationMarker = L.marker(latlng, { icon: destinationIcon(reached), zIndexOffset: 150, keyboard: false }).addTo(map);
      mapState.destinationMarker.bindTooltip(html, { permanent: true, direction: 'bottom', offset: [0, 14], className: 'map-destination-tip', opacity: 1 });
      mapState.destinationMarker.on('click', function (event) {
        if (event && event.originalEvent && typeof L !== 'undefined' && L.DomEvent) L.DomEvent.stopPropagation(event.originalEvent);
        navigateDestination(mapState.destination, mapState.destinationReached);
      });
    } else {
      mapState.destinationMarker.setLatLng(latlng);
      mapState.destinationMarker.setIcon(destinationIcon(reached));
      if (mapState.destinationMarker.getTooltip()) mapState.destinationMarker.setTooltipContent(html);
      if (!map.hasLayer(mapState.destinationMarker)) mapState.destinationMarker.addTo(map);
    }
    // 车辆到终点用虚线示意，已到达时不再绘制。
    if (hasVehicle && !reached) {
      var linePoints = [[Number(record.lat), Number(record.lng)], latlng];
      if (!mapState.destLine) {
        mapState.destLine = L.polyline(linePoints, { color: '#722ed1', weight: 2, opacity: .6, dashArray: '4 6', interactive: false }).addTo(map);
      } else {
        mapState.destLine.setLatLngs(linePoints);
        if (!map.hasLayer(mapState.destLine)) mapState.destLine.addTo(map);
      }
    } else if (mapState.destLine && map.hasLayer(mapState.destLine)) {
      map.removeLayer(mapState.destLine);
      mapState.destLine = null;
    }
  }
  function clearDestination() {
    if (mapState.destinationMarker && mapState.map && mapState.map.hasLayer(mapState.destinationMarker)) mapState.map.removeLayer(mapState.destinationMarker);
    if (mapState.destLine && mapState.map && mapState.map.hasLayer(mapState.destLine)) mapState.map.removeLayer(mapState.destLine);
    mapState.destinationMarker = null;
    mapState.destLine = null;
    mapState.destination = null;
    mapState.destinationReached = false;
  }
  function navigateDestination(destination, reached) {
    if (!destination || !validCoord(destination)) { notify('终点位置不可用，无法导航'); return; }
    if (reached) { notify('车辆已到达该终点，可导航到车辆位置'); return; }
    var user = loc && typeof loc.getUserLocation === 'function' ? loc.getUserLocation() : null;
    var distance = validCoord(user) ? loc.distance(user, destination) : null;
    notify(distance != null ? '前往终点：' + destination.name + ' · 距您 ' + formatDistance(distance) : '前往终点：' + destination.name);
    openAmap(destination.lng, destination.lat, destination.name || '车辆终点');
  }
  // 底部信息卡高度随内容自适应，取景下边距按实际卡片高度计算，避免固定值产生遮挡或过度留白。
  function bottomPad() {
    var card = document.querySelector('#vehicleLocationSheet .location-bottom');
    var height = card ? card.getBoundingClientRect().height : 0;
    return height > 0 ? Math.round(height) + 24 : 300;
  }
  function fitMap(points) {
    if (!mapState.map || !points.length) return;
    if (points.length === 1) { mapState.map.setView(points[0], 16); return; }
    var supply = window.MaintenanceSupplyPoint && MaintenanceSupplyPoint.getPoint(state.network);
    var sidePad = validCoord(supply) ? 100 : 36;
    mapState.map.fitBounds(L.latLngBounds(points), {
      paddingTopLeft: [sidePad, 84],
      paddingBottomRight: [sidePad, bottomPad()],
      maxZoom: 17
    });
  }
  function renderMap(record, status, user) {
    var empty = $('locationMapEmpty');
    var fallback = $('locationMapFallback');
    var hasVehicle = status ? !!status.vehicleLocated && validCoord(record) : validCoord(record);
    var hasUser = validCoord(user);
    // 车辆无位置但有计划终点时仍展示终点参考，不显示全屏无位置空态。
    var destination = loc && typeof loc.getDestination === 'function' ? loc.getDestination(state.network) : null;
    var hasDestination = !!destination && validCoord(destination);
    var supply = window.MaintenanceSupplyPoint && MaintenanceSupplyPoint.getPoint(state.network);
    var hasSupply = validCoord(supply);
    if (empty) empty.hidden = hasVehicle || hasDestination || hasSupply;
    var map = ensureMap();
    if (!map) {
      if (fallback) fallback.hidden = false;
      return;
    }
    if (fallback) fallback.hidden = true;
    var labelText = statusText(record);
    var offline = labelText === '离线' || labelText === '定位异常';
    var points = [];
    if (hasVehicle) {
      var vehicleLatLng = [Number(record.lat), Number(record.lng)];
      points.push(vehicleLatLng);
      var name = identityOf(record, state.network);
      if (!mapState.vehicle) {
        mapState.vehicle = L.marker(vehicleLatLng, { icon: vehicleIcon(offline), zIndexOffset: 100, keyboard: false }).addTo(map);
        mapState.vehicle.bindTooltip(name, { permanent: true, direction: 'bottom', offset: [0, 16], className: 'location-pin-tip', opacity: 1 });
      } else {
        mapState.vehicle.setLatLng(vehicleLatLng);
        mapState.vehicle.setIcon(vehicleIcon(offline));
        if (mapState.vehicle.getTooltip()) mapState.vehicle.setTooltipContent(name);
        if (!map.hasLayer(mapState.vehicle)) mapState.vehicle.addTo(map);
      }
    } else if (mapState.vehicle) {
      map.removeLayer(mapState.vehicle);
      mapState.vehicle = null;
    }
    if (hasUser) {
      var userLatLng = [Number(user.lat), Number(user.lng)];
      if (hasVehicle || hasSupply) points.push(userLatLng);
      if (!mapState.user) {
        mapState.user = L.marker(userLatLng, { icon: userIcon(), zIndexOffset: 200, keyboard: false }).addTo(map);
        mapState.user.bindTooltip('我的位置', { permanent: true, direction: 'bottom', offset: [0, 12], className: 'location-pin-tip', opacity: 1 });
      } else {
        mapState.user.setLatLng(userLatLng);
        if (!map.hasLayer(mapState.user)) mapState.user.addTo(map);
      }
    } else if (mapState.user) {
      map.removeLayer(mapState.user);
      mapState.user = null;
    }
    var hasRoute = !!(routeState.line && map.hasLayer(routeState.line));
    if (hasVehicle && hasUser && !hasRoute) {
      var linePoints = [[Number(user.lat), Number(user.lng)], [Number(record.lat), Number(record.lng)]];
      if (!mapState.line) {
        mapState.line = L.polyline(linePoints, { color: '#1677ff', weight: 2, opacity: .75, dashArray: '6 5', interactive: false }).addTo(map);
      } else {
        mapState.line.setLatLngs(linePoints);
        if (!map.hasLayer(mapState.line)) mapState.line.addTo(map);
      }
    } else if (mapState.line && map.hasLayer(mapState.line)) {
      map.removeLayer(mapState.line);
    }
    // 终点标记与车辆→终点虚线；车辆无位置时仅展示终点，供运维员前往会合。
    renderDestination(record, user);
    if (hasDestination) points.push([Number(destination.lat), Number(destination.lng)]);
    if (window.MaintenanceSupplyPoint) supplyMarker = MaintenanceSupplyPoint.syncMarker(map, supplyMarker, state.network);
    if (hasSupply) points.push([Number(supply.lat), Number(supply.lng)]);
    if (!hasVehicle || !hasUser) {
      if (routeState.line || routeState.casing || routeState.loading) {
        routeState.token += 1;
        routeState.loading = false;
        routeState.key = '';
        clearRoute();
        routeChip('');
      }
    }
    if (!mapState.fitted && points.length) {
      fitMap(points);
      mapState.fitted = true;
    }
    if (hasVehicle && hasUser) planRoute(record, user, false);
  }
  // 第3行实时状态：电量、水量、速度、采集时间；与全局车辆地图卡片共用同一降级口径。
  function renderTelemetry() {
    var telemetry = loc && typeof loc.getTelemetry === 'function' ? loc.getTelemetry(state.network) : null;
    var battery = $('locationBattery');
    var water = $('locationWater');
    var speed = $('locationSpeed');
    var at = $('locationTelemetryAt');
    if (battery) battery.textContent = telemetry && telemetry.battery != null ? Math.round(telemetry.battery) + '%' : '—';
    if (water) water.textContent = telemetry && telemetry.water != null ? Math.round(telemetry.water) + '%' : '—';
    if (speed) speed.textContent = telemetry && telemetry.speed != null ? Math.round(telemetry.speed) + ' km/h' : '—';
    if (at) at.textContent = telemetry && telemetry.at ? String(telemetry.at).slice(11, 19) : '—';
  }
  function renderInfo(record, status, user) {
    var identity = $('locationIdentity');
    var distance = $('locationDistance');
    var chip = $('locationStatus');
    var hint = $('locationHint');
    var navigate = $('locationNavigate');
    var label = statusText(record);
    var hasVehicle = status ? !!status.vehicleLocated : validCoord(record);
    // 顶部信息卡与全局车辆地图卡片同构：第1行车辆标识、车牌与距离、状态标签。
    var networkLabel = String(state.network || '').trim();
    var plate = record && record.plate ? String(record.plate).trim() : '';
    if (identity) identity.textContent = networkLabel || plate || '车辆';
    if (chip) {
      chip.textContent = label;
      chip.className = 'location-status-tag ' + statusClass(label);
    }
    if (distance) {
      var distanceText = status && status.distance != null ? '距您 ' + formatDistance(status.distance) : '距您 距离未知';
      distance.textContent = (plate && plate !== networkLabel ? plate + ' · ' : '') + distanceText;
    }
    renderTelemetry();
    var supplyContainer = $('locationSupplyPoint');
    var supplyHtml = window.MaintenanceSupplyPoint ? MaintenanceSupplyPoint.cardHtml(state.network) : '';
    if (supplyContainer && supplyContainer.innerHTML !== supplyHtml) supplyContainer.innerHTML = supplyHtml;
    if (hint) {
      var destination = loc && typeof loc.getDestination === 'function' ? loc.getDestination(state.network) : null;
      var supply = window.MaintenanceSupplyPoint && MaintenanceSupplyPoint.getPoint(state.network);
      if (!hasVehicle) hint.textContent = validCoord(supply) ? '暂无车辆位置，仍可查看预计补给点并导航前往' : destination ? '暂无车辆位置，地图展示车辆终点，可点击终点前往会合' : '暂无车辆位置，可稍后刷新重试';
      else if (label === '离线') hint.textContent = '车辆离线，地图显示最后定位位置，位置不再更新';
      else if (!validCoord(user)) hint.textContent = '无法获取您的位置，仅显示车辆位置';
      else hint.textContent = '位置每 ' + REFRESH_SECONDS + ' 秒自动刷新，请在安全位置查看';
    }
    if (navigate) navigate.disabled = !hasVehicle;
  }
  function currentSnapshot() {
    var record = loc && typeof loc.getVehicle === 'function' ? loc.getVehicle(state.network) : null;
    var status = loc && typeof loc.getVehicleStatus === 'function' ? loc.getVehicleStatus(state.network, currentProject.id) : null;
    return { record: record, status: status };
  }
  function render() {
    var snapshot = currentSnapshot();
    var user = loc && typeof loc.getUserLocation === 'function' ? loc.getUserLocation() : null;
    renderMap(snapshot.record, snapshot.status, user);
    renderInfo(snapshot.record, snapshot.status, user);
  }
  function tick(manual) {
    if (!state.open) return;
    if (document.hidden) return;
    if (loc && typeof loc.simulateVehicleMove === 'function') {
      var before = currentSnapshot();
      var online = before.status && before.status.onlineStatus !== 'offline' && before.status.vehicleLocated;
      if (online) loc.simulateVehicleMove(state.network, manual ? 110 : 80);
    }
    render();
    if (manual) {
      var snapshot = currentSnapshot();
      var userNow = loc && typeof loc.getUserLocation === 'function' ? loc.getUserLocation() : null;
      if (snapshot.record && userNow) planRoute(snapshot.record, userNow, true);
      if (!snapshot.record || !snapshot.status || !snapshot.status.vehicleLocated) notify('暂无车辆位置，请稍后重试');
      else if (snapshot.status.onlineStatus === 'offline') notify('车辆离线，显示最后定位位置');
      else notify('位置已更新');
    }
  }
  function startTimer() {
    stopTimer();
    state.timer = setInterval(function () { tick(false); }, REFRESH_MS);
  }
  function stopTimer() {
    if (state.timer) {
      clearInterval(state.timer);
      state.timer = null;
    }
  }
  function open(network, label) {
    if (!network || !$('vehicleLocationSheet')) return;
    state.network = String(network);
    state.label = label || '';
    state.returnFocus = document.activeElement;
    $('vehicleLocationSheet').hidden = false;
    document.body.classList.add('location-sheet-open');
    state.open = true;
    mapState.fitted = false;
    resetRoute();
    render();
    renderTools();
    startTimer();
    // 全屏容器渲染后再校正地图尺寸，并按车辆与自身位置重新取景。
    [0, 60, 220].forEach(function (delay) {
      setTimeout(function () {
        if (!mapState.map || !state.open) return;
        mapState.map.invalidateSize(false);
        if (delay === 220) {
          mapState.fitted = false;
          render();
        }
      }, delay);
    });
    requestAnimationFrame(function () {
      var closeButton = $('vehicleLocationSheet').querySelector('[data-location-close]');
      if (closeButton) closeButton.focus();
    });
  }
  function close() {
    if (!state.open) return;
    state.open = false;
    if (supplyMarker && mapState.map) { mapState.map.removeLayer(supplyMarker); supplyMarker = null; }
    stopTimer();
    var sheet = $('vehicleLocationSheet');
    if (sheet) sheet.hidden = true;
    document.body.classList.remove('location-sheet-open');
    if (state.returnFocus && typeof state.returnFocus.focus === 'function') state.returnFocus.focus();
    state.returnFocus = null;
  }
  function openAmap(lng, lat, name) {
    var url = 'https://uri.amap.com/navigation?to=' + Number(lng).toFixed(6) + ',' + Number(lat).toFixed(6) + ',' + encodeURIComponent(name) +
      '&mode=car&policy=1&coordinate=gaode&callnative=1&src=kuwashi-city-steward';
    window.open(url, '_blank', 'noopener,noreferrer');
  }
  function navigate() {
    var snapshot = currentSnapshot();
    if (!snapshot.record || !snapshot.status || !snapshot.status.vehicleLocated || !validCoord(snapshot.record)) {
      notify('暂无车辆位置，无法导航');
      return;
    }
    // 导航前重新获取车辆最新坐标；正式接入时替换为实时定位接口。
    var record = snapshot.record;
    var label = identityOf(record, state.network) || state.label || '目标车辆';
    if (snapshot.status.onlineStatus === 'offline') notify('车辆离线，按末次位置导航');
    openAmap(record.lng, record.lat, label);
  }
  function taskApi() { return window.MaintenanceTasks || null; }
  function taskKindOf(task) {
    var api = taskApi();
    return api && typeof api.taskKind === 'function' ? api.taskKind(task) : (task && task.status) || 'pending';
  }
  function orderKind(order) {
    if (!order) return 'pending';
    if (['completed', 'late-completed'].indexOf(order.status) > -1) return 'done';
    if (order.status === 'overdue') return 'overdue';
    if (order.status === 'running') return 'running';
    return 'pending';
  }
  // 车辆今日工作：周期运维沿用今日运维口径（今日、当前执行人范围），即时任务保留该车辆今日全部有效任务。
  function vehicleWorks() {
    var api = taskApi();
    var result = { tasks: [], orders: [], total: 0, failed: false };
    if (!api || !api.all || !state.network) return result;
    var today = todayKey();
    var vehicle = loc && typeof loc.getVehicle === 'function' ? loc.getVehicle(state.network) : null;
    var plate = vehicle && vehicle.plate || '';
    try {
      (api.all() || []).forEach(function (task) {
        if (!task || String(task.network || '') !== state.network) return;
        if (typeof api.inToday === 'function' && !api.inToday(task)) return;
        if (typeof api.isMineTask === 'function' && !api.isMineTask(task)) return;
        result.tasks.push(task);
      });
    } catch (error) { result.failed = true; }
    try {
      // 即时任务按车辆获取：网联编号优先，缺失网联编号的历史任务按车牌兜底。
      var orders = typeof api.dynamicForVehicle === 'function'
        ? api.dynamicForVehicle(state.network, plate)
        : (api.dynamicAll ? api.dynamicAll() : []);
      (orders || []).forEach(function (order) {
        if (!order) return;
        var orderNet = String(order.network || '').trim();
        var belongs = orderNet ? orderNet === state.network : (!!plate && String(order.plate || '').trim() === String(plate).trim());
        if (!belongs) return;
        if (['invalid', 'cancelled'].indexOf(order.status) > -1) return;
        if (['completed', 'late-completed'].indexOf(order.status) > -1 && String(order.completedAt || '').slice(0, 10) !== today) return;
        result.orders.push(order);
      });
    } catch (error) { result.failed = true; }
    result.tasks.sort(function (a, b) {
      var diff = (WORK_ORDER[taskKindOf(a)] || 0) - (WORK_ORDER[taskKindOf(b)] || 0);
      return diff || String(a.deadline || '9999').localeCompare(String(b.deadline || '9999'));
    });
    result.orders.sort(function (a, b) {
      var diff = (WORK_ORDER[orderKind(a)] || 0) - (WORK_ORDER[orderKind(b)] || 0);
      return diff || String(a.deadline || '9999').localeCompare(String(b.deadline || '9999'));
    });
    result.total = result.tasks.length + result.orders.length;
    return result;
  }
  function renderTools() {
    var badge = $('locationTaskCount');
    if (!badge) return;
    var count = vehicleWorks().total;
    badge.textContent = count > 99 ? '99+' : String(count);
    badge.hidden = !count;
  }
  // 车辆今日任务：跳转车辆维度任务页，不在此处打开弹层；返回时恢复今日运维筛选与滚动位置。
  function openTasks() {
    var api = taskApi();
    var snapshot = currentSnapshot();
    var plate = snapshot.record && snapshot.record.plate || '';
    var back = new URL(location.href);
    back.searchParams.set('restore', '1');
    var url = 'maintenance-vehicle-tasks.html?from=today&network=' + encodeURIComponent(state.network) +
      '&role=' + encodeURIComponent(api && api.role ? api.role : '') +
      (plate ? '&plate=' + encodeURIComponent(plate) : '') +
      '&returnUrl=' + encodeURIComponent(back.href);
    var todayParams = new URLSearchParams(location.search);
    var locParam = todayParams.get('loc');
    if (locParam) url += '&loc=' + encodeURIComponent(locParam);
    var workType = todayParams.get('workType');
    if (workType) url += '&workType=' + encodeURIComponent(workType);
    location.href = url;
  }
  function bind() {
    var sheet = $('vehicleLocationSheet');
    if (!sheet) return;
    sheet.addEventListener('click', function (event) {
      if (event.target.closest('[data-location-close]')) { close(); return; }
      if (event.target.closest('#locationRefresh')) { tick(true); return; }
      if (event.target.closest('#locationNavigate')) { navigate(); return; }
      if (event.target.closest('#locationParallelDriving')) {
        var snapshot = currentSnapshot();
        var plate = snapshot && snapshot.record && snapshot.record.plate || '';
        window.MaintenanceParallelDriving.open(state.network, { plate: plate, source: 'vehicle-map' });
        return;
      }
      if (event.target.closest('#locationTasks')) { openTasks(); return; }
    });
    document.addEventListener('keydown', function (event) {
      if (!state.open || event.defaultPrevented || (window.MaintenanceParallelDriving && MaintenanceParallelDriving.isOpen())) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        close();
        return;
      }
      if (event.key !== 'Tab') return;
      var scope = sheet;
      var focusables = scope.querySelectorAll('button:not([disabled]), a[href]');
      if (!focusables.length) return;
      var first = focusables[0], last = focusables[focusables.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    });
    document.addEventListener('visibilitychange', function () {
      if (!state.open) return;
      if (document.hidden) { stopTimer(); return; }
      tick(false);
      startTimer();
    });
    window.addEventListener('pagehide', stopTimer);
  }
  document.addEventListener('DOMContentLoaded', bind);
  window.MaintenanceVehicleLocation = {
    open: open,
    close: close,
    refresh: function () { tick(true); }
  };
})();
