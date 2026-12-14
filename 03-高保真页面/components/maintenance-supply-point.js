/* 预计补给点：详情与车辆地图共用同一车辆点位，仅提供查看和导航。 */
(function () {
  'use strict';
  var loc = window.MAINTENANCE_LOCATION;
  var dialog = null;
  var detailMap = null;
  var mapResizeObserver = null;
  var resizeFrame = null;
  var returnFocus = null;
  var previousOverflow = '';

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }
  function validCoord(point) {
    return !!point && point.lat != null && point.lng != null && point.lat !== '' && point.lng !== '' &&
      isFinite(point.lat) && isFinite(point.lng) && Math.abs(Number(point.lat)) <= 90 &&
      Math.abs(Number(point.lng)) <= 180 && !(Number(point.lat) === 0 && Number(point.lng) === 0);
  }
  function getPoint(network) {
    return loc && typeof loc.getSupplyPoint === 'function' ? loc.getSupplyPoint(network) : null;
  }
  function navigationUrl(point) {
    if (!validCoord(point)) return '';
    return 'https://uri.amap.com/navigation?to=' + Number(point.lng).toFixed(6) + ',' + Number(point.lat).toFixed(6) +
      ',' + encodeURIComponent(point.name || '补给点') + '&mode=car&policy=1&coordinate=gaode&callnative=1&src=kuwashi-city-steward';
  }
  function cardHtml(network, options) {
    options = options || {};
    var point = getPoint(network);
    if (!point && !options.showEmpty) return '';
    var canNavigate = validCoord(point);
    var action = '';
    if (options.view) {
      action = '<button type="button" class="supply-point-action" data-supply-view="' + esc(network) + '"' +
        (canNavigate ? '' : ' disabled') + '>查看地图</button>';
    } else if (canNavigate) {
      action = '<a class="supply-point-action" href="' + esc(navigationUrl(point)) +
        '" target="_blank" rel="noopener noreferrer" data-supply-navigation>导航到补给点</a>';
    }
    return '<section class="supply-point-card" aria-label="预计补给点"><div class="supply-point-main">' +
      '<span class="supply-point-label">预计补给点</span><strong>' + esc(point ? point.name || '补给点' : '暂未提供预计补给点') + '</strong>' +
      (point ? '<span class="supply-point-address">' + esc(point.address || '详细地址未提供') + '</span>' : '') +
      (point && !canNavigate ? '<span class="supply-point-address">点位坐标不可用，暂无法查看地图或导航</span>' : '') +
      '</div>' + action + '</section>';
  }
  function pointIcon() {
    return L.divIcon({
      className: 'supply-point-pin', iconSize: [32, 36], iconAnchor: [16, 32],
      html: '<span aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">' +
        '<path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0Z"/><path d="M12 6v8M8 10h8"/></svg></span>'
    });
  }
  function syncMarker(map, marker, network) {
    var point = getPoint(network);
    if (!map || !validCoord(point)) {
      if (marker && map) map.removeLayer(marker);
      return null;
    }
    var latlng = [Number(point.lat), Number(point.lng)];
    var tooltip = '补给点 · ' + esc(point.name || '补给点');
    if (!marker) {
      marker = L.marker(latlng, { icon: pointIcon(), zIndexOffset: 180, title: '预计补给点' }).addTo(map);
      marker.bindTooltip(tooltip, { permanent: true, direction: 'top', offset: [0, -30], className: 'supply-point-tooltip', opacity: 1 });
    } else {
      marker.setLatLng(latlng);
      marker.setTooltipContent(tooltip);
      if (!map.hasLayer(marker)) marker.addTo(map);
    }
    var popup = '<strong>' + esc(point.name || '补给点') + '</strong><p>' + esc(point.address || '详细地址未提供') + '</p>' +
      '<a href="' + esc(navigationUrl(point)) + '" target="_blank" rel="noopener noreferrer">导航到补给点</a>';
    if (marker.getPopup()) marker.setPopupContent(popup);
    else marker.bindPopup(popup);
    return marker;
  }
  function ensureDialog() {
    if (dialog) return dialog;
    dialog = document.createElement('dialog');
    dialog.className = 'supply-point-dialog';
    dialog.setAttribute('aria-labelledby', 'supplyPointMapTitle');
    dialog.innerHTML = '<header class="supply-point-map-header"><button type="button" data-supply-close aria-label="返回任务详情">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m15 5-7 7 7 7"/></svg></button>' +
      '<strong id="supplyPointMapTitle">预计补给点</strong></header><div class="supply-point-map" id="supplyPointMap"></div>' +
      '<p class="supply-point-map-fallback" hidden>地图加载失败，仍可查看地址或导航前往</p>' +
      '<div class="supply-point-map-card"></div>';
    document.body.appendChild(dialog);
    dialog.querySelector('[data-supply-close]').addEventListener('click', function () { dialog.close(); });
    dialog.addEventListener('close', function () {
      if (mapResizeObserver) { mapResizeObserver.disconnect(); mapResizeObserver = null; }
      if (resizeFrame != null) { cancelAnimationFrame(resizeFrame); resizeFrame = null; }
      if (detailMap) { detailMap.remove(); detailMap = null; }
      document.body.style.overflow = previousOverflow;
      if (returnFocus && returnFocus.isConnected) returnFocus.focus({ preventScroll: true });
      returnFocus = null;
    });
    return dialog;
  }
  function open(network) {
    var point = getPoint(network);
    if (!validCoord(point)) return;
    var panel = ensureDialog();
    if (panel.open) return;
    returnFocus = document.activeElement;
    previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    panel.querySelector('.supply-point-map-card').innerHTML = cardHtml(network);
    panel.querySelector('.supply-point-map-fallback').hidden = true;
    panel.showModal();
    if (!window.L) { panel.querySelector('.supply-point-map-fallback').hidden = false; return; }
    try {
      detailMap = L.map('supplyPointMap', { zoomControl: false, scrollWheelZoom: false }).setView([Number(point.lat), Number(point.lng)], 16);
      var tiles = L.tileLayer('https://webrd0{s}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8&x={x}&y={y}&z={z}', {
        subdomains: '1234', maxZoom: 19, attribution: '&copy; <a href="https://www.amap.com/" target="_blank" rel="noopener">高德地图</a>'
      }).addTo(detailMap);
      tiles.on('tileerror', function () { panel.querySelector('.supply-point-map-fallback').hidden = false; });
      tiles.on('tileload', function () { panel.querySelector('.supply-point-map-fallback').hidden = true; });
      syncMarker(detailMap, null, network);
      var points = [[Number(point.lat), Number(point.lng)]];
      var vehicle = loc.getVehicle(network);
      var vehicleStatus = loc.getVehicleStatus(network);
      if (validCoord(vehicle) && vehicleStatus.vehicleLocated) {
        points.push([Number(vehicle.lat), Number(vehicle.lng)]);
        L.circleMarker(points[points.length - 1], { radius: 8, color: '#fff', weight: 3, fillColor: '#1677ff', fillOpacity: 1 }).addTo(detailMap)
          .bindTooltip('车辆 ' + esc(network) + (vehicle.onlineStatus === 'offline' ? '（末次位置）' : ''), { permanent: true, direction: 'bottom' });
      }
      var user = loc.getUserLocation();
      if (validCoord(user)) {
        points.push([Number(user.lat), Number(user.lng)]);
        L.circleMarker(points[points.length - 1], { radius: 5, color: '#fff', weight: 2, fillColor: '#1677ff', fillOpacity: 1 }).addTo(detailMap)
          .bindTooltip('我的位置', { permanent: true, direction: 'bottom' });
      }
      // 地图只占标题和信息卡之间的可用空间，尺寸变化后按实际容器重新取景。
      var map = detailMap;
      function scheduleFit() {
        if (resizeFrame != null) cancelAnimationFrame(resizeFrame);
        resizeFrame = requestAnimationFrame(function () {
          resizeFrame = null;
          if (detailMap !== map || !panel.open) return;
          map.invalidateSize({ animate: false });
          map.fitBounds(L.latLngBounds(points), { paddingTopLeft: [96, 52], paddingBottomRight: [96, 40], maxZoom: 16, animate: false });
        });
      }
      if (window.ResizeObserver) {
        mapResizeObserver = new ResizeObserver(scheduleFit);
        mapResizeObserver.observe(panel.querySelector('.supply-point-map'));
      }
      scheduleFit();
    } catch (error) {
      panel.querySelector('.supply-point-map-fallback').hidden = false;
    }
  }
  document.addEventListener('click', function (event) {
    var button = event.target.closest('[data-supply-view]');
    if (button && !button.disabled) open(button.dataset.supplyView);
  });
  window.MaintenanceSupplyPoint = { getPoint: getPoint, cardHtml: cardHtml, syncMarker: syncMarker, open: open };
})();
