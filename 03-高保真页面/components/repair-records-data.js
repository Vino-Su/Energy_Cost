/* 维修记录演示数据：状态分组、当前用户范围、报修记录与售后维修信息映射。正式环境由故障报修、车辆档案、售后服务站与售后平台提供。 */
(function (global) {
  'use strict';

  var GROUPS = [
    { key: 'pending', label: '待维修', statuses: ['new', 'visitor', 'pending', 'withdrawn', 'rejected'] },
    { key: 'repairing', label: '维修中', statuses: ['precheck', 'processing', 'waiting-parts'] },
    { key: 'completed', label: '已完成', statuses: ['repaired', 'claim-review', 'claim-generated', 'settling', 'voided'] }
  ];

  var STATUS = {
    'new': { label: '新建', group: 'pending', tone: 'new' },
    'visitor': { label: '来客登记', group: 'pending', tone: 'visitor' },
    'pending': { label: '待处理', group: 'pending', tone: 'waiting' },
    'withdrawn': { label: '撤回', group: 'pending', tone: 'muted' },
    'rejected': { label: '驳回', group: 'pending', tone: 'danger' },
    'precheck': { label: '预审通过', group: 'repairing', tone: 'info' },
    'processing': { label: '处理中', group: 'repairing', tone: 'processing' },
    'waiting-parts': { label: '待件中', group: 'repairing', tone: 'parts' },
    'repaired': { label: '维修完工', group: 'completed', tone: 'success' },
    'claim-review': { label: '索赔审批中', group: 'completed', tone: 'warning' },
    'claim-generated': { label: '生成索赔', group: 'completed', tone: 'visitor' },
    'settling': { label: '结算中', group: 'completed', tone: 'info' },
    'voided': { label: '作废', group: 'completed', tone: 'muted' }
  };

  var USERS = {
    'driver': { id: 'demo-driver', name: '陈志远', phone: '13800138000' },
    'project-manager': { id: 'demo-manager', name: '陈志远', phone: '13800138000' },
    'safety-officer': { id: 'demo-safety', name: '王莉', phone: '13900139000' }
  };

  var STATIONS = {
    'AS-001': { name: '南山区售后服务站', type: '自营' },
    'AS-002': { name: '深圳市联合服务站', type: '外协' }
  };

  var params = new URLSearchParams(location.search);
  var SEQUENCE = 0;

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (character) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character];
    });
  }

  function pad(value) {
    return value < 10 ? '0' + value : String(value);
  }

  function formatDate(date) {
    return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate()) + ' ' + pad(date.getHours()) + ':' + pad(date.getMinutes());
  }

  function stamp(daysAgo, hour, minute, addDays, addHours) {
    var date = new Date();
    date.setDate(date.getDate() - (daysAgo || 0) + (addDays || 0));
    date.setHours((hour || 0) + (addHours || 0), minute || 0, 0, 0);
    return formatDate(date);
  }

  function normalizeTime(value) {
    if (!value) return '';
    var text = String(value);
    if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/.test(text)) return text.replace('T', ' ').slice(0, 16);
    var date = new Date(text);
    return isNaN(date.getTime()) ? text : formatDate(date);
  }

  function projectId() {
    if (global.CityStewardCommon && CityStewardCommon.getCurrentProject) {
      var project = CityStewardCommon.getCurrentProject();
      if (project && project.id) return project.id;
    }
    try {
      var stored = JSON.parse(localStorage.getItem('cityStewardCurrentProject') || 'null');
      if (stored && stored.id) return stored.id;
    } catch (e) {}
    return 'sz-ns';
  }

  function role() {
    var requested = params.get('role');
    if (requested) return requested;
    if (global.CityStewardRole && CityStewardRole.getCurrentRole) {
      var current = CityStewardRole.getCurrentRole();
      if (current && current.id) return current.id;
    }
    return 'driver';
  }

  function isSupportedRole(value) {
    return Object.prototype.hasOwnProperty.call(USERS, value);
  }

  function currentUser(value) {
    return isSupportedRole(value) ? USERS[value] : null;
  }

  function statusInfo(key) {
    return STATUS[key] || { label: key || '—', group: 'pending', tone: 'muted' };
  }

  function groupOf(key) {
    return statusInfo(key).group;
  }

  function timeLine(record) {
    if (statusInfo(record.status).group !== 'completed') return null;
    if (record.status === 'voided') return record.voidedAt ? { label: '作废时间', value: record.voidedAt } : null;
    return record.completedAt ? { label: '维修完成时间', value: record.completedAt } : null;
  }

  function stationCode(id) {
    if (!id) return '';
    var match = String(id).match(/(\d+)$/);
    return match ? 'AS-' + String(match[1]).padStart(3, '0') : String(id).toUpperCase();
  }

  function resolveVehicle(network, fallbackPlate, fallbackMileage) {
    var vehicle = null;
    if (global.RepairReport && RepairReport.archives) {
      vehicle = RepairReport.archives().find(function (item) { return String(item.network) === String(network); }) || null;
    }
    return {
      network: String(network || ''),
      plate: vehicle && vehicle.plate || fallbackPlate || '',
      mileage: vehicle && vehicle.mileage != null ? vehicle.mileage : fallbackMileage
    };
  }

  function workOrderNo(reportedAt, sequence) {
    var date = String(reportedAt || '').slice(0, 10).replace(/-/g, '') || '00000000';
    return 'WX-' + date + '-' + String(sequence).padStart(3, '0');
  }

  function seedRecord(config, index) {
    var user = USERS[config.role || 'driver'];
    var vehicle = resolveVehicle(config.network, config.plate, config.mileage);
    var station = STATIONS[config.station] || STATIONS['AS-001'];
    var reportedAt = stamp(config.daysAgo, config.hour, config.minute);
    var acceptedAt = '';
    var completedAt = '';
    var voidedAt = '';
    if (config.accepted !== false) acceptedAt = stamp(config.daysAgo, config.hour, config.minute, 0, 1);
    if (config.completeAfterDays != null) completedAt = stamp(config.daysAgo, config.hour, config.minute, -config.completeAfterDays, 2);
    if (config.voidAfterDays != null) voidedAt = stamp(config.daysAgo, config.hour, config.minute, -config.voidAfterDays, 1);
    return {
      id: 'seed-' + (config.role || 'driver') + '-' + config.status + '-' + index,
      submitterId: user.id,
      submitterName: user.name,
      projectId: 'sz-ns',
      workOrderNo: workOrderNo(reportedAt, index + 1),
      status: config.status,
      repairType: config.repairType || '维修',
      network: vehicle.network,
      plate: vehicle.plate,
      mileage: vehicle.mileage,
      faultAddress: config.address || '广东省 深圳市 南山区 科苑南路与海德三道交叉口东侧',
      description: config.description || '未填写故障描述',
      contactName: config.contactName || user.name,
      contactPhone: config.contactPhone || user.phone,
      stationCode: config.station || 'AS-001',
      stationName: station.name,
      stationType: station.type,
      reportedAt: reportedAt,
      acceptedAt: acceptedAt,
      completedAt: completedAt,
      repairer: completedAt ? (config.repairer || '刘师傅') : '',
      settlementNo: config.settlementNo || '',
      voidedAt: voidedAt
    };
  }

  function seedRecords() {
    var configs = [
      { role: 'driver', status: 'new', network: '14234', repairType: '维修', daysAgo: 0, hour: 9, minute: 30, description: '扫刷无法正常旋转，伴随明显异响，清扫效果下降', station: 'AS-001', accepted: false },
      { role: 'driver', status: 'visitor', network: '14235', repairType: '救援', daysAgo: 1, hour: 14, minute: 10, description: '车辆在作业途中无法启动，仪表盘无故障码显示', station: 'AS-002', accepted: false, address: '广东省 深圳市 南山区 滨海大道东段作业点' },
      { role: 'driver', status: 'pending', network: '14236', repairType: '维修', daysAgo: 2, hour: 8, minute: 45, description: '高压喷水嘴出水不均，右侧喷淋压力明显偏低', station: 'AS-001', accepted: false },
      { role: 'driver', status: 'withdrawn', network: '14237', repairType: '维修', daysAgo: 4, hour: 16, minute: 20, description: '故障已自行恢复，申请撤回本次报修', station: 'AS-001', accepted: false },
      { role: 'driver', status: 'rejected', network: '14239', repairType: '救援', daysAgo: 6, hour: 10, minute: 5, description: '轮胎气压异常，现场检查未发现漏气点', station: 'AS-002', accepted: false, address: '广东省 深圳市 南山区 后海作业段终点' },
      { role: 'driver', status: 'precheck', network: '14240', repairType: '维修', daysAgo: 8, hour: 11, minute: 15, description: '滚刷贴地压力不足，清扫后路面残留明显', station: 'AS-001' },
      { role: 'driver', status: 'processing', network: '11532', repairType: '维修', daysAgo: 12, hour: 9, minute: 40, description: '边刷转动出现明显晃动，需现场更换轴套并复核间隙', station: 'AS-001' },
      { role: 'driver', status: 'waiting-parts', network: '11533', repairType: '维修', daysAgo: 18, hour: 15, minute: 30, description: '制动管路接头有轻微渗漏，等待配件到货后更换', station: 'AS-002', address: '广东省 深圳市 南山区 科技园收车点' },
      { role: 'driver', status: 'repaired', network: '11534', repairType: '维修', daysAgo: 26, hour: 8, minute: 20, description: '蓄电池端子防护套老化开裂，已更换并检查端子紧固', station: 'AS-001', completeAfterDays: 2, repairer: '刘师傅' },
      { role: 'driver', status: 'claim-review', network: '11535', repairType: '救援', daysAgo: 40, hour: 13, minute: 25, description: '驱动电机控制器故障导致车辆无法行走，已完成更换', station: 'AS-001', completeAfterDays: 5, repairer: '刘师傅', settlementNo: 'SP-20261102-006' },
      { role: 'driver', status: 'claim-generated', network: '11536', repairType: '维修', daysAgo: 70, hour: 10, minute: 10, description: '左侧边刷电机异响并伴有偶发停转，已完成电机更换', station: 'AS-002', completeAfterDays: 6, repairer: '陈师傅', settlementNo: 'JS-20261028-018、SP-20261028-006' },
      { role: 'driver', status: 'settling', network: '11537', repairType: '维修', daysAgo: 110, hour: 9, minute: 5, description: '滚刷侧边胶皮破损，已完成更换并测试清扫效果', station: 'AS-002', completeAfterDays: 7, repairer: '陈师傅', settlementNo: 'JS-20260920-012' },
      { role: 'driver', status: 'voided', network: '11538', repairType: '维修', daysAgo: 150, hour: 17, minute: 40, description: '重复报修，原工单已覆盖该故障，本单作废', station: 'AS-001', voidAfterDays: 2 },
      { role: 'project-manager', status: 'new', network: '11539', repairType: '维修', daysAgo: 0, hour: 11, minute: 20, description: '高压喷水嘴堵塞，喷淋覆盖不均', station: 'AS-001', accepted: false, address: '广东省 深圳市 南山区 蛇口作业段终点' },
      { role: 'project-manager', status: 'processing', network: '11540', repairType: '救援', daysAgo: 5, hour: 9, minute: 10, description: '车辆作业中突然停机，需现场排查动力系统', station: 'AS-002' },
      { role: 'project-manager', status: 'repaired', network: '14234', repairType: '维修', daysAgo: 33, hour: 8, minute: 50, description: '更换右侧边刷轴套，复测运转间隙正常', station: 'AS-001', completeAfterDays: 3, repairer: '刘师傅' },
      { role: 'project-manager', status: 'settling', network: '14235', repairType: '维修', daysAgo: 95, hour: 14, minute: 30, description: '更换制动管路接头并完成制动复核', station: 'AS-002', completeAfterDays: 4, repairer: '陈师傅', settlementNo: 'JS-20260930-008' },
      { role: 'safety-officer', status: 'visitor', network: '14236', repairType: '维修', daysAgo: 2, hour: 15, minute: 5, description: '垃圾箱前安装支架紧固螺栓松动，需复紧后复核', station: 'AS-001', accepted: false },
      { role: 'safety-officer', status: 'waiting-parts', network: '14237', repairType: '维修', daysAgo: 14, hour: 10, minute: 35, description: '更换滚刷压紧弹簧，配件在途', station: 'AS-002' },
      { role: 'safety-officer', status: 'claim-review', network: '14238', repairType: '救援', daysAgo: 52, hour: 9, minute: 45, description: '车辆无法返程，已完成拖车救援与故障排查', station: 'AS-001', completeAfterDays: 2, repairer: '刘师傅', settlementNo: 'SP-20261018-011' }
    ];
    return configs.map(function (config, index) { return seedRecord(config, index); });
  }

  function readJson(key) {
    try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch (error) { return null; }
  }

  function reportAddress(report) {
    var address = report && report.faultAddress || {};
    return [address.province, address.city, address.district, address.detail].filter(Boolean).join(' ');
  }

  function reportStation(report) {
    var station = report && report.serviceStation || {};
    return {
      code: stationCode(station.id || station.code),
      name: station.name || '',
      type: station.type || ''
    };
  }

  function reportRecord(report, options) {
    options = options || {};
    var createdAt = normalizeTime(options.reportedAt || report && report.createdAt);
    var station = reportStation(report);
    var vehicle = resolveVehicle(options.network || report && report.vehicleNumber, options.plate || report && report.plateNo, report && report.mileage);
    var sequence = ++SEQUENCE + 100;
    return {
      id: options.id || ('local-' + (report && report.no || createdAt || sequence)),
      submitterId: options.submitterId || USERS.driver.id,
      submitterName: options.submitterName || USERS.driver.name,
      projectId: options.projectId || report && report.projectId || projectId(),
      workOrderNo: options.workOrderNo || workOrderNo(createdAt, sequence),
      status: options.status || 'new',
      repairType: report && report.repairType || '维修',
      network: vehicle.network,
      plate: vehicle.plate,
      mileage: vehicle.mileage,
      faultAddress: reportAddress(report),
      description: report && report.description || options.description || '未填写故障描述',
      contactName: report && report.contactName || options.contactName || '',
      contactPhone: report && report.phone || options.contactPhone || '',
      stationCode: station.code,
      stationName: station.name,
      stationType: station.type,
      reportedAt: createdAt,
      acceptedAt: '',
      completedAt: '',
      repairer: '',
      settlementNo: '',
      voidedAt: ''
    };
  }

  function localReports() {
    var reports = readJson('kuwash-repair-reports-v1');
    if (!Array.isArray(reports)) return [];
    var currentProject = projectId();
    return reports.filter(function (report) {
      return report && report.vehicleNumber && (!report.projectId || report.projectId === currentProject);
    }).map(function (report) {
      return reportRecord(report, {
        submitterId: USERS.driver.id,
        submitterName: USERS.driver.name,
        projectId: report.projectId || currentProject
      });
    });
  }

  function dynamicReports() {
    var state = readJson('kuwash-maintenance-v2');
    if (!state || typeof state !== 'object') return [];
    var currentProject = projectId();
    var list = [];
    Object.keys(state).forEach(function (taskId) {
      var task = state[taskId];
      if (!task || !task.repairs || task.projectId && task.projectId !== currentProject) return;
      Object.keys(task.repairs).forEach(function (itemId) {
        var report = task.repairs[itemId];
        if (!report || !report.no) return;
        var submitter = /王莉/.test(report.reporter || '') ? USERS['safety-officer'] : USERS['project-manager'];
        list.push(reportRecord(report, {
          id: 'task-' + taskId + '-' + itemId,
          submitterId: submitter.id,
          submitterName: submitter.name,
          projectId: task.projectId || currentProject,
          network: report.vehicleNumber || task.network,
          plate: report.plateNo || task.plate,
          reportedAt: report.createdAt || task.reportedAt,
          description: report.description || task.description
        }));
      });
    });
    return list;
  }

  function all(roleId) {
    var user = currentUser(roleId);
    if (!user) return [];
    var currentProject = projectId();
    return seedRecords()
      .concat(localReports())
      .concat(dynamicReports())
      .filter(function (record) {
        return record && record.network && record.submitterId === user.id && record.projectId === currentProject;
      })
      .sort(function (a, b) { return String(b.reportedAt || '').localeCompare(String(a.reportedAt || '')); });
  }

  function find(id, roleId) {
    return all(roleId).find(function (record) { return record.id === id; }) || null;
  }

  function backUrl(roleId) {
    var returnUrl = params.get('returnUrl');
    if (returnUrl) return returnUrl;
    if (global.CityStewardRole && CityStewardRole.getWorkspaceUrl) return CityStewardRole.getWorkspaceUrl(roleId, 'service');
    return 'vehicle-management.html?tab=service';
  }

  global.RepairRecords = {
    GROUPS: GROUPS,
    STATUS: STATUS,
    USERS: USERS,
    STATIONS: STATIONS,
    esc: esc,
    role: role,
    isSupportedRole: isSupportedRole,
    currentUser: currentUser,
    statusInfo: statusInfo,
    groupOf: groupOf,
    timeLine: timeLine,
    stationCode: stationCode,
    workOrderNo: workOrderNo,
    projectId: projectId,
    all: all,
    find: find,
    backUrl: backUrl
  };
})(window);