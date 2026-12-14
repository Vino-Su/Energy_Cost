/** 今日运维原型定位数据：正式接入车辆定位、站点围栏与设备定位后替换本文件。 */
(function () {
  'use strict';
  var params = new URLSearchParams(location.search);
  var mode = params.get('loc');
  // 高保真演示：人员位置与车辆保持约 2–3 公里，便于展示实时位置与驾车路线。
  var USER_NEAR = { lat: 22.51680, lng: 113.95850, accuracy: 12 };
  var USER_FAR = { lat: 22.56000, lng: 113.98000, accuracy: 20 };
  var STATIONS = [
    { id: 'station-ns-01', name: '南山环卫停车场', projectId: 'sz-ns', lat: 22.53330, lng: 113.94500, radius: 300, type: '自营站点' },
    { id: 'station-ns-02', name: '科技园中转站', projectId: 'sz-ns', lat: 22.54050, lng: 113.95200, radius: 180, type: '协议站点' }
  ];
  function stamp(offsetMinutes) {
    var d = new Date(Date.now() + (offsetMinutes || 0) * 60000);
    return d.toLocaleString('sv-SE', { timeZone: 'Asia/Shanghai' }).slice(0, 19);
  }
  // 电量、水量为车辆实时状态百分比，速度单位 km/h；演示值随位置刷新同步，正式接入由车辆遥测服务返回。
  var VEHICLES = {
    '14234': { plate: '粤B·A2381', projectId: 'sz-ns', lat: 22.53360, lng: 113.94540, onlineStatus: 'online', operationStatus: 'idle', lastLocatedAt: stamp(-1), battery: 76, water: 58, speed: 0 },
    '14235': { plate: '粤B·C5720', projectId: 'sz-ns', lat: 22.54980, lng: 113.96050, onlineStatus: 'working', operationStatus: 'working', lastLocatedAt: stamp(-2), battery: 64, water: 42, speed: 12, destination: { name: '滨海大道东段收车点', lat: 22.55000, lng: 113.97000 } },
    '14236': { plate: '粤B·E1168', projectId: 'sz-ns', lat: 22.53410, lng: 113.94570, onlineStatus: 'online', operationStatus: 'idle', lastLocatedAt: stamp(-3), battery: 88, water: 71, speed: 0 },
    '14237': { plate: '粤B·F8820', projectId: 'sz-ns', lat: 22.53820, lng: 113.94920, onlineStatus: 'online', operationStatus: 'idle', lastLocatedAt: stamp(-4), battery: 57, water: 33, speed: 0 },
    '14238': { plate: '粤B·G6230', projectId: 'sz-ns', lat: 22.57000, lng: 113.98000, onlineStatus: 'offline', operationStatus: 'unknown', lastLocatedAt: stamp(-120), battery: 23, water: 18, speed: 0 },
    '14239': { plate: '粤B·H3516', projectId: 'sz-ns', lat: null, lng: null, onlineStatus: 'online', operationStatus: 'idle', lastLocatedAt: stamp(-2), battery: 69, water: 50, speed: 0, destination: { name: '后海作业段终点', lat: 22.54550, lng: 113.96450 } },
    '14240': { plate: '粤B·J8026', projectId: 'sz-ns', lat: 22.53820, lng: 113.94920, onlineStatus: 'working', operationStatus: 'working', lastLocatedAt: stamp(-1), battery: 45, water: 27, speed: 9 },
    '99999': { plate: '粤A·X0001', projectId: 'gz-tianhe', lat: 23.13000, lng: 113.32000, onlineStatus: 'online', operationStatus: 'idle', lastLocatedAt: stamp(-5), battery: 81, water: 62, speed: 0 },
    '11532': { plate: '沪AAB124', projectId: 'sz-ns', lat: 22.53300, lng: 113.94460, onlineStatus: 'online', operationStatus: 'idle', lastLocatedAt: stamp(-1), battery: 72, water: 64, speed: 0, destination: { name: '滨海大道东段收车点', lat: 22.55000, lng: 113.97000 } },
    '11533': { plate: '沪AAB125', projectId: 'sz-ns', lat: 22.53350, lng: 113.94520, onlineStatus: 'online', operationStatus: 'idle', vehicleStatus: 'sleeping', lastLocatedAt: stamp(-1), battery: 91, water: 77, speed: 0, destination: { name: '科技园收车点', lat: 22.53345, lng: 113.94530 } },
    '11534': { plate: '沪AAB126', projectId: 'sz-ns', lat: 22.53370, lng: 113.94570, onlineStatus: 'online', operationStatus: 'idle', lastLocatedAt: stamp(-2), battery: 53, water: 38, speed: 0, destination: { name: '后海作业段终点', lat: 22.54550, lng: 113.96450 } },
    '11535': { plate: '沪AAB127', projectId: 'sz-ns', lat: 22.53400, lng: 113.94610, onlineStatus: 'online', operationStatus: 'idle', lastLocatedAt: stamp(-1), battery: 67, water: 49, speed: 0 },
    '11536': { plate: '沪AAB128', projectId: 'sz-ns', lat: 22.53600, lng: 113.94800, onlineStatus: 'working', operationStatus: 'working', vehicleStatus: 'charging', lastLocatedAt: stamp(-2), battery: 34, water: 52, speed: 0 },
    '11537': { plate: '沪AAB129', projectId: 'sz-ns', lat: 22.53380, lng: 113.94530, onlineStatus: 'online', operationStatus: 'idle', lastLocatedAt: stamp(-3), battery: 78, water: 66, speed: 0 },
    '11538': { plate: '沪AAB130', projectId: 'sz-ns', lat: 22.53390, lng: 113.94490, onlineStatus: 'online', operationStatus: 'working', lastLocatedAt: stamp(-1), battery: 41, water: 22, speed: 14, destination: { name: '科技园收车点', lat: 22.54050, lng: 113.95200 } },
    '11539': { plate: '沪AAB131', projectId: 'sz-ns', lat: 22.54100, lng: 113.95500, onlineStatus: 'offline', operationStatus: 'unknown', lastLocatedAt: stamp(-90), battery: 15, water: 9, speed: 0, destination: { name: '蛇口作业段终点', lat: 22.51000, lng: 113.93500 } },
    '11540': { plate: '沪AAB132', projectId: 'sz-ns', lat: 22.54500, lng: 113.95800, onlineStatus: 'online', operationStatus: 'idle', lastLocatedAt: stamp(-5), battery: 85, water: 73, speed: 0,
      supplyPoint: { name: '科技园补给站', address: '深圳市南山区科技园科苑路，站点东侧入口', lat: 22.54050, lng: 113.95200 } }
  };
  var user = mode === 'none' ? null : mode === 'far' ? USER_FAR : USER_NEAR;
  function validCoord(item) {
    return !!item && item.lat != null && item.lng != null && item.lat !== '' && item.lng !== '' && isFinite(item.lat) && isFinite(item.lng) && Math.abs(Number(item.lat)) <= 90 && Math.abs(Number(item.lng)) <= 180 && !(Number(item.lat) === 0 && Number(item.lng) === 0);
  }
  // 高保真演示：模拟车辆在作业中持续移动；正式接入时由车辆定位服务返回最新坐标。
  var SIM_STATE = {};
  function simulateVehicleMove(network, meters) {
    var vehicle = VEHICLES[network];
    if (!vehicle || !validCoord(vehicle)) return false;
    var vehicleStatus = String(vehicle.vehicleStatus || '').toLowerCase();
    var onlineStatus = String(vehicle.onlineStatus || '').toLowerCase();
    if (onlineStatus === 'offline' || onlineStatus === 'location-error' || vehicleStatus === 'sleeping' || vehicleStatus === 'sleep' || vehicleStatus === 'charging') return false;
    var sim = SIM_STATE[network];
    if (!sim) {
      sim = SIM_STATE[network] = {
        heading: (String(network).charCodeAt(String(network).length - 1) * 47) % 360,
        origin: { lat: vehicle.lat, lng: vehicle.lng }
      };
    }
    var step = meters || 90;
    var rad = sim.heading * Math.PI / 180;
    var dLat = (step * Math.cos(rad)) / 111320;
    var dLng = (step * Math.sin(rad)) / (111320 * Math.cos(vehicle.lat * Math.PI / 180));
    var nextLat = vehicle.lat + dLat;
    var nextLng = vehicle.lng + dLng;
    // 演示区域限制：避免车辆在长时间预览后漂出示意地图范围。
    if (Math.abs(nextLat - sim.origin.lat) > 0.0045 || Math.abs(nextLng - sim.origin.lng) > 0.006) {
      sim.heading = (sim.heading + 150 + Math.random() * 60) % 360;
      return false;
    }
    sim.heading = (sim.heading + (Math.random() * 18 - 9) + 360) % 360;
    vehicle.lat = Number(nextLat.toFixed(6));
    vehicle.lng = Number(nextLng.toFixed(6));
    vehicle.lastLocatedAt = stamp(0);
    // 行驶中同步演示速度；静止、充电、休眠和离线车辆速度保持为0。
    vehicle.speed = 6 + Math.round(Math.random() * 10);
    return true;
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
  // 车辆实时状态：电量、水量、速度、采集时间；无有效坐标或字段缺失返回 null，由展示层统一显示“—”。
  // 离线车辆电量/水量取末次上报值，速度不可信返回 null，采集时间取末次定位时间。
  function getTelemetry(network) {
    var empty = { battery: null, water: null, speed: null, at: '' };
    var vehicle = VEHICLES[network];
    if (!vehicle || !validCoord(vehicle)) return empty;
    var offline = String(vehicle.onlineStatus || '').toLowerCase() === 'offline';
    return {
      battery: vehicle.battery != null && isFinite(vehicle.battery) ? Number(vehicle.battery) : null,
      water: vehicle.water != null && isFinite(vehicle.water) ? Number(vehicle.water) : null,
      speed: offline || vehicle.speed == null || !isFinite(vehicle.speed) ? null : Number(vehicle.speed),
      at: vehicle.lastLocatedAt || ''
    };
  }
  window.MAINTENANCE_LOCATION = {
    stations: STATIONS,
    getProjectStations: function (projectId) { return STATIONS.filter(function (s) { return !projectId || s.projectId === projectId; }).map(function (s) { return { id: s.id, name: s.name, projectId: s.projectId }; }); },
    vehicles: VEHICLES,
    getVehicle: function (network) { return VEHICLES[network] || null; },
    // 车辆预计前往的补给点；只读展示，独立于班次终点与车辆当前所在运维站。
    getSupplyPoint: function (network) {
      var point = VEHICLES[network] && VEHICLES[network].supplyPoint;
      return point ? { name: point.name || '补给点', address: point.address || '', lat: point.lat, lng: point.lng } : null;
    },
    // 车辆本班次作业终点（收车点）；正式接入取车辆作业计划或调度系统，原型使用演示数据。
    getDestination: function (network) {
      var vehicle = VEHICLES[network];
      var destination = vehicle && vehicle.destination;
      if (!validCoord(destination)) return null;
      return { name: destination.name || '车辆终点', lat: Number(destination.lat), lng: Number(destination.lng) };
    },
    getUserLocation: function () { return user; },
    getVehicleStatus: getVehicleStatus,
    getTelemetry: getTelemetry,
    checkDistance: checkDistance,
    distance: distance,
    simulateVehicleMove: simulateVehicleMove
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
