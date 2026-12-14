/* 平行驾驶请求：仅保存当前项目、当前用户发起的请求；本期使用本地演示数据模拟受理与接单。 */
(function () {
  'use strict';

  var STORAGE_PREFIX = 'kuwash-parallel-driving-requests-v1:';
  var HISTORY_DAYS = 7;
  var TIMEOUT_MS = 5 * 60 * 1000;
  var DEMO_ACCEPT_MS = 8000;
  var ACTIVE_STATUS = { pending: true, accepted: true };
  var DRIVERS = [
    { id: 'pd-wang', name: '王建国', role: '平行驾驶员', initial: '王' },
    { id: 'pd-li', name: '李海峰', role: '平行驾驶员', initial: '李' },
    { id: 'pd-zhou', name: '周明', role: '平行驾驶员', initial: '周' }
  ];
  var memory = Object.create(null);

  function pad(value) {
    return value < 10 ? '0' + value : String(value);
  }
  function nowIso() {
    return new Date().toISOString();
  }
  function dayKey(value) {
    try {
      return new Intl.DateTimeFormat('sv-SE', {
        timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit'
      }).format(new Date(value == null ? Date.now() : value));
    } catch (ignore) {
      return new Date(value == null ? Date.now() : value).toISOString().slice(0, 10);
    }
  }
  function compactDay(value) {
    return dayKey(value).replace(/-/g, '');
  }
  function currentProject() {
    try {
      return window.CityStewardCommon && CityStewardCommon.getCurrentProject ? CityStewardCommon.getCurrentProject() : null;
    } catch (ignore) {
      return null;
    }
  }
  function projectId() {
    var project = currentProject();
    return project && project.id ? project.id : 'sz-ns';
  }
  function storageKey(pid) {
    return STORAGE_PREFIX + pid;
  }
  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }
  function isActive(record) {
    return !!(record && ACTIVE_STATUS[record.status]);
  }
  function driverById(id) {
    var driver = DRIVERS.find(function (item) { return item.id === id; });
    return driver ? clone(driver) : null;
  }
  function emit(name, detail) {
    try {
      window.dispatchEvent(new CustomEvent(name, { detail: detail || {} }));
    } catch (ignore) {}
  }
  function shortName(value) {
    return String(value || '').replace(/（[^）]*）/g, '').replace(/\([^)]*\)/g, '').trim();
  }
  function requesterName() {
    try {
      if (window.MaintenanceTasks && MaintenanceTasks.actor && MaintenanceTasks.actor.name) {
        return shortName(MaintenanceTasks.actor.name) || '本人';
      }
    } catch (ignore) {}
    var role = '';
    try { role = new URLSearchParams(location.search).get('role') || ''; } catch (ignore) {}
    if (!role && window.CityStewardRole && CityStewardRole.getCurrentRole) {
      try {
        var current = CityStewardRole.getCurrentRole();
        role = current && current.id || '';
      } catch (ignore) {}
    }
    return role === 'safety-officer' ? '王莉' : '陈志远';
  }

  function normalize(record) {
    if (!record || !record.id) return null;
    record.projectId = record.projectId || projectId();
    record.status = record.status || 'pending';
    record.network = String(record.network || '');
    record.plate = String(record.plate || '');
    record.content = String(record.content || '');
    record.requester = record.requester || requesterName();
    record.createdAt = record.createdAt || nowIso();
    record.updatedAt = record.updatedAt || record.createdAt;
    record.createdBy = record.createdBy || 'self';
    return record;
  }

  function readStore(pid) {
    try {
      var raw = localStorage.getItem(storageKey(pid));
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && parsed.version === 1 && Array.isArray(parsed.records)) {
          parsed.records = parsed.records.map(normalize).filter(Boolean);
          return parsed;
        }
      }
    } catch (ignore) {}
    return memory[pid] || null;
  }

  function writeStore(pid, data) {
    memory[pid] = data;
    try {
      localStorage.setItem(storageKey(pid), JSON.stringify(data));
      return true;
    } catch (ignore) {
      return false;
    }
  }

  function seedRecord(pid, day, seq, network, plate, content, status, createdAt, acceptedAt, driverId, source, endedAt) {
    var record = {
      id: 'PD-' + day + '-' + String(seq).padStart(4, '0'),
      projectId: pid,
      network: network,
      plate: plate,
      content: content,
      requester: requesterName(),
      source: source,
      createdBy: 'self',
      createdAt: new Date(createdAt).toISOString(),
      updatedAt: new Date(endedAt || acceptedAt || createdAt).toISOString(),
      status: status,
      seed: true,
      demo: true,
      demoAcceptAt: '',
      demoDriverId: driverId || ''
    };
    if (acceptedAt) {
      record.acceptedAt = new Date(acceptedAt).toISOString();
      record.driver = driverById(driverId);
    }
    if (endedAt) {
      record.endedAt = new Date(endedAt).toISOString();
      record.endReason = status === 'completed' ? 'completed' : status === 'canceled' ? 'user' : 'timeout';
    }
    return record;
  }

  function buildSeed(pid) {
    var now = Date.now();
    var day = compactDay(now);
    return [
      seedRecord(pid, day, 1, '11538', '沪AAB130', '车辆在主干道异常停靠，请协助远程接管并驶离主路。', 'accepted', now - 22 * 60000, now - 20 * 60000, 'pd-wang', 'today-map'),
      seedRecord(pid, day, 2, '11532', '沪AAB124', '车辆无法正常启动，请协助远程接管完成起步并靠边等待。', 'pending', now - 2 * 60000, 0, '', 'today-map'),
      seedRecord(pid, day, 3, '11534', '沪AAB126', '车辆滚刷异响，请协助驶回维保点检查。', 'completed', now - 180 * 60000, now - 175 * 60000, 'pd-li', 'vehicle-map', now - 150 * 60000),
      seedRecord(pid, day, 4, '11536', '沪AAB128', '车辆在作业区被护栏挡住，请协助脱困。', 'canceled', now - 240 * 60000, 0, '', 'today-map', now - 235 * 60000),
      seedRecord(pid, day, 5, '11540', '沪AAB132', '车辆电量过低，请求协助驶回充电站。', 'timeout', now - 360 * 60000, 0, '', 'today-map', now - 355 * 60000)
    ];
  }

  function reseed(data, pid) {
    var kept = (data.records || []).map(normalize).filter(function (record) { return record && !record.seed; });
    data.version = 1;
    data.seedDate = dayKey();
    data.records = buildSeed(pid).concat(kept);
    return data;
  }

  function acceptRecord(record, at) {
    var driver = driverById(record.demoDriverId) || DRIVERS[0];
    record.status = 'accepted';
    record.acceptedAt = at || nowIso();
    record.driver = clone(driver);
    record.updatedAt = record.acceptedAt;
    record.demoAcceptAt = '';
  }

  function simulate(data) {
    var accepted = [];
    var timeouts = [];
    var now = Date.now();
    data.records.forEach(function (record) {
      if (record.status !== 'pending') return;
      var created = Date.parse(record.createdAt);
      if (record.demoAcceptAt) {
        var acceptAt = Date.parse(record.demoAcceptAt);
        if (acceptAt && now >= acceptAt) {
          acceptRecord(record, new Date(acceptAt).toISOString());
          accepted.push(clone(record));
        }
        return;
      }
      if (created && now - created >= TIMEOUT_MS) {
        record.status = 'timeout';
        record.endedAt = new Date(created + TIMEOUT_MS).toISOString();
        record.endReason = 'timeout';
        record.updatedAt = record.endedAt;
        timeouts.push(clone(record));
      }
    });
    return { changed: accepted.length > 0 || timeouts.length > 0, accepted: accepted, timeouts: timeouts };
  }

  function ensure(pid) {
    var data = readStore(pid);
    if (!data) data = { version: 1, seedDate: '', records: [] };
    if (data.seedDate !== dayKey()) {
      reseed(data, pid);
      writeStore(pid, data);
    }
    var result = simulate(data);
    // 先落盘再广播，避免监听方同步读取到旧状态后重复模拟接单。
    if (result.changed) writeStore(pid, data);
    result.accepted.forEach(function (record) {
      emit('parallel-driving:accepted', { record: record });
    });
    result.timeouts.forEach(function (record) {
      emit('parallel-driving:changed', { type: 'timeout', record: record });
    });
    return data;
  }

  function activeSort(a, b) {
    if (a.status !== b.status) return a.status === 'pending' ? -1 : 1;
    if (a.status === 'pending') return String(a.createdAt).localeCompare(String(b.createdAt));
    return String(b.acceptedAt || b.updatedAt).localeCompare(String(a.acceptedAt || a.updatedAt));
  }
  function historySort(a, b) {
    return String(b.endedAt || b.updatedAt).localeCompare(String(a.endedAt || a.updatedAt));
  }

  function list(pid, mode) {
    var data = ensure(pid);
    var active = data.records.filter(isActive).sort(activeSort);
    if (mode === 'active') return active.map(clone);
    var cutoff = Date.now() - HISTORY_DAYS * 24 * 60 * 60 * 1000;
    var history = data.records.filter(function (record) {
      return !isActive(record) && Date.parse(record.createdAt) >= cutoff;
    }).sort(historySort);
    return active.concat(history).map(clone);
  }

  function counts(pid) {
    var data = ensure(pid);
    var active = data.records.filter(isActive);
    var cutoff = Date.now() - HISTORY_DAYS * 24 * 60 * 60 * 1000;
    var history = data.records.filter(function (record) {
      return !isActive(record) && Date.parse(record.createdAt) >= cutoff;
    });
    return {
      active: active.length,
      pending: active.filter(function (record) { return record.status === 'pending'; }).length,
      accepted: active.filter(function (record) { return record.status === 'accepted'; }).length,
      all: active.length + history.length
    };
  }

  function activeCount(pid) {
    return counts(pid).active;
  }

  function activeForVehicle(pid, network) {
    var record = ensure(pid).records.filter(function (item) {
      return isActive(item) && String(item.network) === String(network);
    }).sort(activeSort)[0];
    return record ? clone(record) : null;
  }

  function get(pid, id) {
    var record = ensure(pid).records.find(function (item) { return String(item.id) === String(id); });
    return record ? clone(record) : null;
  }

  function nextId(data, now) {
    var prefix = 'PD-' + compactDay(now) + '-';
    var max = 0;
    data.records.forEach(function (record) {
      if (String(record.id).indexOf(prefix) !== 0) return;
      var value = parseInt(String(record.id).slice(prefix.length), 10);
      if (value > max) max = value;
    });
    return prefix + String(max + 1).padStart(4, '0');
  }

  function create(pid, payload) {
    payload = payload || {};
    var content = String(payload.content || '').trim();
    if (!content) return { ok: false, error: 'empty' };
    var data = ensure(pid);
    var now = Date.now();
    var todayCount = data.records.filter(function (record) {
      return compactDay(record.createdAt) === compactDay(now);
    }).length;
    var record = {
      id: nextId(data, now),
      projectId: pid,
      network: String(payload.network || ''),
      plate: String(payload.plate || ''),
      content: content,
      requester: requesterName(),
      source: payload.source || 'today-map',
      createdBy: 'self',
      createdAt: new Date(now).toISOString(),
      updatedAt: new Date(now).toISOString(),
      status: 'pending',
      demo: true,
      demoAcceptAt: new Date(now + DEMO_ACCEPT_MS).toISOString(),
      demoDriverId: DRIVERS[todayCount % DRIVERS.length].id
    };
    data.records.unshift(record);
    if (!writeStore(pid, data)) return { ok: false, error: 'storage' };
    emit('parallel-driving:changed', { type: 'created', record: clone(record) });
    return { ok: true, record: clone(record) };
  }

  function cancel(pid, id) {
    var data = ensure(pid);
    var record = data.records.find(function (item) { return String(item.id) === String(id); });
    if (!record || record.status !== 'pending') return { ok: false, error: 'state' };
    record.status = 'canceled';
    record.endedAt = nowIso();
    record.endReason = 'user';
    record.updatedAt = record.endedAt;
    record.demoAcceptAt = '';
    if (!writeStore(pid, data)) return { ok: false, error: 'storage' };
    emit('parallel-driving:changed', { type: 'canceled', record: clone(record) });
    return { ok: true, record: clone(record) };
  }

  function sync(pid) {
    ensure(pid);
    return true;
  }

  function resetDemo(pid) {
    try { localStorage.removeItem(storageKey(pid)); } catch (ignore) {}
    delete memory[pid];
  }

  window.MaintenanceParallelDrivingStore = {
    projectId: projectId,
    list: list,
    counts: counts,
    activeCount: activeCount,
    activeForVehicle: activeForVehicle,
    get: get,
    create: create,
    cancel: cancel,
    sync: sync,
    resetDemo: resetDemo,
    drivers: DRIVERS.slice(),
    HISTORY_DAYS: HISTORY_DAYS,
    TIMEOUT_MS: TIMEOUT_MS
  };
})();