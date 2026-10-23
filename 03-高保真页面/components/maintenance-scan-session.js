/* 维护扫码核验会话：扫码结果短期有效，开始任务成功后再写入任务记录。 */
(function () {
  'use strict';
  var TTL = 5 * 60 * 1000;
  var VEHICLE_KEY = 'kuwash-maintenance-scan-vehicle';
  function now() { return Date.now(); }
  function read(key) { try { return JSON.parse(sessionStorage.getItem(key) || 'null'); } catch (e) { return null; } }
  function write(key, value) { try { sessionStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* 会话存储不可用时仅当前页面生效 */ } }
  function remove(key) { try { sessionStorage.removeItem(key); } catch (e) { /* 忽略 */ } }
  function verificationKey(taskId) { return 'kuwash-maintenance-scan-verify-' + taskId; }
  function valid(record) { return !!record && !!record.expiresAt && record.expiresAt >= now(); }
  function timeLabel(date) {
    return (date || new Date()).toLocaleTimeString('zh-CN', { timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', hour12: false });
  }
  function saveVerification(taskId, data) {
    var record = Object.assign({}, data, { taskId: taskId, savedAt: now(), atText: data.atText || timeLabel(), expiresAt: now() + (data.ttl || TTL) });
    write(verificationKey(taskId), record);
    return record;
  }
  function readVerification(taskId) {
    var record = read(verificationKey(taskId));
    if (!valid(record)) { if (record) remove(verificationKey(taskId)); return null; }
    return record;
  }
  function clearVerification(taskId) { remove(verificationKey(taskId)); }
  function saveVehicleScan(data) {
    var record = Object.assign({}, data, { savedAt: now(), atText: data.atText || timeLabel(), expiresAt: now() + (data.ttl || TTL) });
    write(VEHICLE_KEY, record);
    return record;
  }
  function readVehicleScan() {
    var record = read(VEHICLE_KEY);
    if (!valid(record)) { if (record) remove(VEHICLE_KEY); return null; }
    return record;
  }
  function clearVehicleScan() { remove(VEHICLE_KEY); }
  window.MaintenanceScanSession = {
    TTL: TTL,
    timeLabel: timeLabel,
    saveVerification: saveVerification,
    readVerification: readVerification,
    clearVerification: clearVerification,
    saveVehicleScan: saveVehicleScan,
    readVehicleScan: readVehicleScan,
    clearVehicleScan: clearVehicleScan
  };
})();
