/** 今日维护原型定位数据：正式接入车辆定位、站点围栏与设备定位后替换本文件。 */
(function () {
  'use strict';
  var params = new URLSearchParams(location.search);
  var mode = params.get('loc');
  var USER_NEAR = { lat: 22.53345, lng: 113.94505, accuracy: 12 };
  var USER_FAR = { lat: 22.56000, lng: 113.98000, accuracy: 20 };
  var STATIONS = [
    { id: 'station-ns-01', name: '南山环卫停车场', projectId: 'sz-ns', lat: 22.53330, lng: 113.94500, radius: 300, type: '自营站点' },
    { id: 'station-ns-02', name: '科技园中转站', projectId: 'sz-ns', lat: 22.54050, lng: 113.95200, radius: 180, type: '协议站点' }
  ];
  function stamp(offsetMinutes) {
    var d = new Date(Date.now() + (offsetMinutes || 0) * 60000);
    return d.toLocaleString('sv-SE', { timeZone: 'Asia/Shanghai' }).slice(0, 16);
  }
  var VEHICLES = {
    '14234': { plate: '粤B·A2381', projectId: 'sz-ns', lat: 22.53360, lng: 113.94540, onlineStatus: 'online', operationStatus: 'idle', lastLocatedAt: stamp(-1) },
    '14235': { plate: '粤B·C5720', projectId: 'sz-ns', lat: 22.54980, lng: 113.96050, onlineStatus: 'working', operationStatus: 'working', lastLocatedAt: stamp(-2) },
    '14236': { plate: '粤B·E1168', projectId: 'sz-ns', lat: 22.53410, lng: 113.94570, onlineStatus: 'online', operationStatus: 'idle', lastLocatedAt: stamp(-3) },
    '14237': { plate: '粤B·F8820', projectId: 'sz-ns', lat: 22.53820, lng: 113.94920, onlineStatus: 'online', operationStatus: 'idle', lastLocatedAt: stamp(-4) },
    '14238': { plate: '粤B·G6230', projectId: 'sz-ns', lat: 22.57000, lng: 113.98000, onlineStatus: 'offline', operationStatus: 'unknown', lastLocatedAt: stamp(-120) },
    '14239': { plate: '粤B·H3516', projectId: 'sz-ns', lat: null, lng: null, onlineStatus: 'online', operationStatus: 'idle', lastLocatedAt: stamp(-2) },
    '14240': { plate: '粤B·J8026', projectId: 'sz-ns', lat: 22.53820, lng: 113.94920, onlineStatus: 'working', operationStatus: 'working', lastLocatedAt: stamp(-1) },
    '99999': { plate: '粤A·X0001', projectId: 'gz-tianhe', lat: 23.13000, lng: 113.32000, onlineStatus: 'online', operationStatus: 'idle', lastLocatedAt: stamp(-5) },
    '11532': { plate: '沪AAB124', projectId: 'sz-ns', lat: 22.53300, lng: 113.94460, onlineStatus: 'online', operationStatus: 'idle', lastLocatedAt: stamp(-1) },
    '11533': { plate: '沪AAB125', projectId: 'sz-ns', lat: 22.53350, lng: 113.94520, onlineStatus: 'online', operationStatus: 'idle', vehicleStatus: 'sleeping', lastLocatedAt: stamp(-1) },
    '11534': { plate: '沪AAB126', projectId: 'sz-ns', lat: 22.53370, lng: 113.94570, onlineStatus: 'online', operationStatus: 'idle', lastLocatedAt: stamp(-2) },
    '11535': { plate: '沪AAB127', projectId: 'sz-ns', lat: 22.53400, lng: 113.94610, onlineStatus: 'online', operationStatus: 'idle', lastLocatedAt: stamp(-1) },
    '11536': { plate: '沪AAB128', projectId: 'sz-ns', lat: 22.53600, lng: 113.94800, onlineStatus: 'working', operationStatus: 'working', vehicleStatus: 'charging', lastLocatedAt: stamp(-2) },
    '11537': { plate: '沪AAB129', projectId: 'sz-ns', lat: 22.53380, lng: 113.94530, onlineStatus: 'online', operationStatus: 'idle', lastLocatedAt: stamp(-3) },
    '11538': { plate: '沪AAB130', projectId: 'sz-ns', lat: 22.53390, lng: 113.94490, onlineStatus: 'online', operationStatus: 'working', lastLocatedAt: stamp(-1) },
    '11539': { plate: '沪AAB131', projectId: 'sz-ns', lat: 22.54100, lng: 113.95500, onlineStatus: 'offline', operationStatus: 'unknown', lastLocatedAt: stamp(-90) },
    '11540': { plate: '沪AAB132', projectId: 'sz-ns', lat: 22.54500, lng: 113.95800, onlineStatus: 'online', operationStatus: 'idle', lastLocatedAt: stamp(-5) }
  };
  var user = mode === 'none' ? null : mode === 'far' ? USER_FAR : USER_NEAR;
  function validCoord(item) {
    return !!item && item.lat != null && item.lng != null && item.lat !== '' && item.lng !== '' && isFinite(item.lat) && isFinite(item.lng) && Math.abs(Number(item.lat)) <= 90 && Math.abs(Number(item.lng)) <= 180 && !(Number(item.lat) === 0 && Number(item.lng) === 0);
  }
  function distance(a, b) {
    if (!validCoord(a) || !validCoord(b)) return null;
    var rad = Math.PI / 180;
    var dLat = (b.lat - a.lat) * rad;
    var dLng = (b.lng - a.lng) * rad;
    var h = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return Math.round(6371000 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h)));
  }
  function stationFor(item, projectId) {
    var projectStations = STATIONS.filter(function (s) { return !projectId || s.projectId === projectId; });
    if (!projectStations.length) return { state: 'unknown', station: null };
    var hit = projectStations.find(function (s) {
      var d = distance(item, s);
      return d != null && d <= s.radius;
    });
    return hit ? { state: 'in', station: hit } : { state: 'out', station: null };
  }
  function getVehicleStatus(network, projectId) {
    var vehicle = VEHICLES[network];
    var result = {
      network: network || '',
      plate: vehicle ? vehicle.plate : '',
      onlineStatus: vehicle ? vehicle.onlineStatus : 'unknown',
      vehicleStatus: vehicle ? vehicle.vehicleStatus || (vehicle.onlineStatus === 'working' ? 'online' : vehicle.onlineStatus) : '',
      operationStatus: vehicle ? vehicle.operationStatus : 'unknown',
      lastLocatedAt: vehicle ? vehicle.lastLocatedAt : '',
      stationState: 'unknown',
      stationId: '',
      stationName: '',
      distance: null,
      distanceSource: 'none',
      vehicleLocated: false,
      currentLocated: false,
      displayLocated: false,
      userLocated: !!user,
      reason: ''
    };
    if (!vehicle) { result.reason = '无车辆定位'; return result; }
    var currentValid = vehicle.onlineStatus !== 'offline' && vehicle.onlineStatus !== 'location-error' && validCoord(vehicle);
    var lastValid = validCoord(vehicle);
    var coords = null;
    if (currentValid) {
      coords = vehicle;
      result.currentLocated = true;
      result.vehicleLocated = true;
      result.displayLocated = true;
      result.distanceSource = 'current';
      var station = stationFor(vehicle, projectId);
      result.stationState = station.state;
      result.stationId = station.station ? station.station.id : '';
      result.stationName = station.station ? station.station.name : '';
      if (station.state === 'unknown') result.reason = '站点未配置';
    } else if (vehicle.onlineStatus === 'offline' && lastValid) {
      // 离线车辆不推断在站状态，仅用最近一次上报位置计算展示距离。
      coords = vehicle;
      result.vehicleLocated = true;
      result.displayLocated = true;
      result.distanceSource = 'last';
      result.reason = '车辆离线，使用最后上报位置';
    } else {
      result.reason = vehicle.onlineStatus === 'offline' ? '车辆离线，无有效定位' : (vehicle.onlineStatus === 'location-error' || !lastValid ? '定位异常' : '无车辆定位');
      return result;
    }
    result.distance = user ? distance(user, coords) : null;
    if (!user) result.reason = '当前定位不可用';
    else if (result.distance == null) result.reason = '距离无法计算';
    return result;
  }
  function checkDistance(network, projectId) {
    // 距离和站点仅用于展示、筛选与排序，不再阻断开始或核验；保留方法兼容旧调用。
    return { ok: true, status: getVehicleStatus(network, projectId), message: '' };
  }
  window.MAINTENANCE_LOCATION = {
    stations: STATIONS,
    getProjectStations: function (projectId) { return STATIONS.filter(function (s) { return !projectId || s.projectId === projectId; }).map(function (s) { return { id: s.id, name: s.name, projectId: s.projectId }; }); },
    vehicles: VEHICLES,
    getVehicle: function (network) { return VEHICLES[network] || null; },
    getUserLocation: function () { return user; },
    getVehicleStatus: getVehicleStatus,
    checkDistance: checkDistance,
    distance: distance
  };
  // 原型接口适配层：正式环境替换 list(projectId) 为项目运维站查询接口。
  window.MaintenanceStationService = window.MaintenanceStationService || {
    list: function (projectId) {
      return Promise.resolve(STATIONS.filter(function (s) { return s.projectId === projectId; }).map(function (s) {
        return { id: s.id, name: s.name, projectId: s.projectId };
      }));
    }
  };
})();
