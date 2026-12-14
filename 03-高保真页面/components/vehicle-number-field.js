/**
 * 车辆编号输入组件
 * - 支持手动填写车牌号或车辆编号（网联编号）
 * - 支持扫码识别当前项目车辆
 * - 支持开启周边车辆弹窗（enableNearby），按距离由近到远选择当前项目车辆
 * - project 模式：仅接受当前项目车辆，用于即时运维任务上报
 * - repair 模式：允许手动录入未建档车牌，用于故障报修
 */
(function (window, document) {
    'use strict';

    var QR_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3M21 14v7M17 21h4M14 18h3"/></svg>';
    var PIN_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M12 21s7-5.2 7-11a7 7 0 1 0-14 0c0 5.8 7 11 7 11Z"/><circle cx="12" cy="10" r="2.5"/></svg>';
    var seq = 0;

    function esc(value) {
        return String(value == null ? '' : value).replace(/[&<>"']/g, function (character) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character];
        });
    }

    function normalize(value) {
        return String(value == null ? '' : value).replace(/[\s·•\-]/g, '').toUpperCase();
    }

    function isPlate(value) {
        return /^[一-龥][A-Z][A-Z0-9挂学警港澳领使]{5,6}$/.test(normalize(value));
    }

    function isNetwork(value) {
        return /^\d{3,}$/.test(String(value == null ? '' : value).trim());
    }

    function currentProjectId() {
        try {
            var raw = window.localStorage.getItem('cityStewardCurrentProject');
            if (raw) {
                var parsed = JSON.parse(raw);
                if (parsed && parsed.id) return parsed.id;
            }
        } catch (error) {}
        return 'sz-ns';
    }

    function vehiclesMap() {
        return (window.MAINTENANCE_LOCATION && window.MAINTENANCE_LOCATION.vehicles) || {};
    }

    function toVehicle(network, record) {
        return {
            network: String(network),
            plate: record.plate || '',
            vehicleType: record.vehicleType || record.vehicle || '',
            projectId: record.projectId || ''
        };
    }

    function projectVehicles(projectId) {
        var map = vehiclesMap();
        return Object.keys(map).filter(function (key) {
            return map[key] && map[key].projectId === projectId;
        }).map(function (key) {
            return toVehicle(key, map[key]);
        });
    }

    function findProjectVehicle(value, projectId) {
        var raw = String(value == null ? '' : value).trim();
        if (!raw) return null;
        var map = vehiclesMap();
        if (isNetwork(raw) && map[raw] && map[raw].projectId === projectId) {
            return toVehicle(raw, map[raw]);
        }
        var key = normalize(raw);
        var keys = Object.keys(map);
        for (var i = 0; i < keys.length; i += 1) {
            var record = map[keys[i]];
            if (record && record.projectId === projectId && normalize(record.plate) === key) {
                return toVehicle(keys[i], record);
            }
        }
        return null;
    }

    function findProjectByNetwork(network, projectId) {
        var key = String(network == null ? '' : network).trim();
        if (!key) return null;
        var map = vehiclesMap();
        if (map[key] && map[key].projectId === projectId) return toVehicle(key, map[key]);
        return null;
    }

    function findProjectByPlate(plate, projectId) {
        var key = normalize(plate);
        if (!key) return null;
        var map = vehiclesMap();
        var keys = Object.keys(map);
        for (var i = 0; i < keys.length; i += 1) {
            var record = map[keys[i]];
            if (record && record.projectId === projectId && normalize(record.plate) === key) {
                return toVehicle(keys[i], record);
            }
        }
        return null;
    }

    function findAnyByNetwork(network) {
        var key = String(network == null ? '' : network).trim();
        if (!key) return null;
        var map = vehiclesMap();
        return map[key] ? toVehicle(key, map[key]) : null;
    }

    function findAnyByPlate(plate) {
        var key = normalize(plate);
        if (!key) return null;
        var map = vehiclesMap();
        var keys = Object.keys(map);
        for (var i = 0; i < keys.length; i += 1) {
            var record = map[keys[i]];
            if (record && normalize(record.plate) === key) return toVehicle(keys[i], record);
        }
        return null;
    }

    function findVehicleAnyProject(value) {
        var raw = String(value == null ? '' : value).trim();
        if (!raw) return null;
        var map = vehiclesMap();
        if (isNetwork(raw) && map[raw]) return toVehicle(raw, map[raw]);
        var key = normalize(raw);
        var keys = Object.keys(map);
        for (var i = 0; i < keys.length; i += 1) {
            if (normalize(map[keys[i]].plate) === key) return toVehicle(keys[i], map[keys[i]]);
        }
        return null;
    }

    function findDemoVehicle(value, demos) {
        var key = normalize(value);
        for (var i = 0; i < demos.length; i += 1) {
            if (normalize(demos[i].plateNo) === key) return demos[i];
        }
        return null;
    }

    function mount(host, options) {
        if (!host) return null;
        if (host.__vehicleNumberField) return host.__vehicleNumberField;

        options = options || {};
        var mode = options.mode === 'repair' ? 'repair' : 'project';
        var enableNearby = options.enableNearby === true;
        var projectId = options.projectId || currentProjectId();
        var binding = options.binding || null;
        var bindingPlate = binding && binding.plateNo ? binding.plateNo : '';
        var demos = Array.isArray(options.demoVehicles) ? options.demoVehicles : [];
        var notify = typeof options.onNotify === 'function' ? options.onNotify : function () {};
        var onChange = typeof options.onChange === 'function' ? options.onChange : function () {};
        var boundProjectVehicle = bindingPlate ? findProjectVehicle(bindingPlate, projectId) : null;
        var inputMode = mode === 'repair' ? 'plate' : 'network';
        var initial = mode === 'repair' ? bindingPlate : (boundProjectVehicle ? boundProjectVehicle.network : '');
        var fieldId = 'vnInput' + (++seq);
        var state = { resolved: null, touched: false, scanTimer: null, scanning: false, initialKey: '', modeDrafts: { network: '', plate: '' } };

        function defaultHint() {
            return (inputMode === 'plate' ? '支持手动输入或扫码获取车牌号' : '支持手动输入或扫码获取车辆编号') + (enableNearby ? '，也可从周边车辆选择' : '');
        }

        host.classList.add('vehicle-number-field');
        host.innerHTML =
            '<div class="vn-label-row">' +
                '<span class="vn-label"><span class="vn-required">*</span><span class="vn-label-text">车辆编号</span></span>' +
                '<span class="vn-mode-toggle" role="group" aria-label="车辆录入方式">' +
                    '<button type="button" class="vn-mode-btn is-active" data-vn-mode="network" aria-pressed="true">车辆编号</button>' +
                    '<button type="button" class="vn-mode-btn" data-vn-mode="plate" aria-pressed="false">车牌号</button>' +
                '</span>' +
            '</div>' +
            '<div class="vn-field is-empty">' +
                '<div class="vn-main">' +
                    '<div class="vn-row">' +
                        '<input type="text" class="vn-input" id="' + fieldId + '" placeholder="请输入车辆编号" maxlength="32" autocomplete="off" aria-label="车辆编号">' +
                        '<span class="vn-source" hidden></span>' +
                    '</div>' +
                    '<span class="vn-meta" hidden></span>' +
                '</div>' +
                (enableNearby ? '<button type="button" class="vn-nearby" aria-label="获取周边车辆">' + PIN_ICON + '<span>周边</span></button>' : '') +
                '<button type="button" class="vn-scan" aria-label="扫描车辆二维码">' + QR_ICON + '扫码</button>' +
            '</div>' +
            '<p class="vn-hint">' + defaultHint() + '</p>' +
            '<button type="button" class="vn-restore" hidden>恢复绑定车辆</button>';

        var field = host.querySelector('.vn-field');
        var input = host.querySelector('.vn-input');
        var sourceTag = host.querySelector('.vn-source');
        var meta = host.querySelector('.vn-meta');
        var hint = host.querySelector('.vn-hint');
        var restore = host.querySelector('.vn-restore');
        var scanButton = host.querySelector('.vn-scan');
        var nearbyButton = host.querySelector('.vn-nearby');

        var nearby = document.createElement('div');
        nearby.className = 'vn-nearby-overlay';
        nearby.hidden = true;
        nearby.setAttribute('role', 'dialog');
        nearby.setAttribute('aria-modal', 'true');
        nearby.setAttribute('aria-label', '周边车辆');
        nearby.innerHTML =
            '<div class="vn-nearby-sheet">' +
                '<div class="vn-nearby-head"><div class="vn-nearby-heading"><strong>周边车辆</strong><span class="vn-nearby-sub">按距离由近到远</span></div><button type="button" class="vn-nearby-close" aria-label="关闭周边车辆">×</button></div>' +
                '<p class="vn-nearby-tip">点击车辆，将' + (inputMode === 'plate' ? '车牌号' : '车辆编号') + '填入上报页</p>' +
                '<div class="vn-nearby-list"></div>' +
            '</div>';
        if (enableNearby) (host.closest('dialog') || document.body).appendChild(nearby);

        var overlay = document.createElement('div');
        overlay.className = 'vn-scan-overlay';
        overlay.hidden = true;
        overlay.setAttribute('role', 'dialog');
        overlay.setAttribute('aria-modal', 'true');
        overlay.setAttribute('aria-label', '扫描车辆二维码');
        overlay.innerHTML =
            '<div class="vn-scan-head">' +
                '<button type="button" class="vn-scan-back" aria-label="关闭扫码"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M15 18l-6-6 6-6"/></svg></button>' +
                '<span>扫描车辆二维码</span>' +
            '</div>' +
            '<div class="vn-scan-body">' +
                '<div class="vn-scan-frame">' +
                    '<i class="corner tl"></i><i class="corner tr"></i><i class="corner bl"></i><i class="corner br"></i>' +
                    '<span class="vn-scan-line"></span>' +
                    '<div class="vn-scan-busy" hidden><i></i><span>正在识别车辆二维码…</span></div>' +
                '</div>' +
                '<p class="vn-scan-tip">将车辆二维码放入框内，即可自动识别</p>' +
                '<div class="vn-scan-error" hidden>' +
                    '<strong>无法识别车辆二维码</strong>' +
                    '<p>请对准车辆二维码，保持画面稳定后重试。</p>' +
                    '<button type="button" class="vn-scan-retry">重新扫描</button>' +
                '</div>' +
            '</div>' +
            '<div class="vn-scan-sheet">' +
                '<div class="vn-scan-sheet-title">演示入口 · 选择要识别的车辆</div>' +
                '<div class="vn-scan-options"></div>' +
                '<div class="vn-scan-actions">' +
                    '<label class="vn-scan-album" for="' + fieldId + 'File">相册识别</label>' +
                    '<input type="file" id="' + fieldId + 'File" accept="image/*" hidden>' +
                    '<button type="button" class="vn-scan-cancel">取消</button>' +
                '</div>' +
            '</div>';
        (host.closest('dialog') || document.body).appendChild(overlay);

        var optionsEl = overlay.querySelector('.vn-scan-options');
        var busyEl = overlay.querySelector('.vn-scan-busy');
        var tipEl = overlay.querySelector('.vn-scan-tip');
        var errorEl = overlay.querySelector('.vn-scan-error');
        var fileInput = overlay.querySelector('input[type="file"]');
        var nearbyListEl = nearby.querySelector('.vn-nearby-list');
        var nearbySubEl = nearby.querySelector('.vn-nearby-sub');

        function resolve(raw) {
            raw = String(raw == null ? '' : raw).trim();
            if (!raw) return null;
            var projectVehicle = inputMode === 'plate' ? findProjectByPlate(raw, projectId) : findProjectByNetwork(raw, projectId);
            var isBound = projectVehicle
                ? (!!boundProjectVehicle && String(boundProjectVehicle.network) === String(projectVehicle.network))
                : (!!bindingPlate && inputMode === 'plate' && normalize(bindingPlate) === normalize(raw));
            if (projectVehicle) {
                return {
                    network: projectVehicle.network,
                    plate: projectVehicle.plate,
                    vehicleType: isBound && binding.vehicleType ? binding.vehicleType : projectVehicle.vehicleType,
                    source: isBound ? 'bound' : 'manual',
                    matched: true
                };
            }
            if (mode === 'repair' && inputMode === 'plate' && isPlate(raw)) {
                var demo = findDemoVehicle(raw, demos);
                return {
                    network: '',
                    plate: raw,
                    vehicleType: isBound && binding.vehicleType ? binding.vehicleType : (demo ? demo.vehicleType : ''),
                    source: isBound ? 'bound' : 'manual',
                    matched: false
                };
            }
            var anyVehicle = inputMode === 'plate' ? findAnyByPlate(raw) : findAnyByNetwork(raw);
            if (anyVehicle) return { invalidReason: 'other-project', raw: raw };
            if (inputMode === 'plate') return { invalidReason: isPlate(raw) ? 'not-found' : 'format', raw: raw };
            return { invalidReason: isNetwork(raw) ? 'not-found' : 'format', raw: raw };
        }

        function isValid(resolved) {
            if (!resolved || resolved.invalidReason || !resolved.plate) return false;
            return mode === 'repair' ? true : !!resolved.network;
        }

        function errorMessage(resolved) {
            if (resolved && resolved.invalidReason === 'other-project') return '该车辆不属于当前项目';
            if (inputMode === 'plate') {
                if (resolved && resolved.invalidReason === 'format') return '请输入正确的车牌号';
                return '未找到当前项目车辆，请核对车牌号';
            }
            if (resolved && resolved.invalidReason === 'format') return '请输入有效的车辆编号';
            return '未找到当前项目车辆，请核对车辆编号';
        }

        // ---- 周边车辆：按距离由近到远列出当前项目车辆，点击填入车辆编号 ----
        function nearbyStatusView(status) {
            if (!status) return { text: '', cls: '' };
            var online = String(status.onlineStatus || '').toLowerCase();
            var vehicleStatus = String(status.vehicleStatus || '').toLowerCase();
            if (online === 'offline') return { text: '离线', cls: 'is-off' };
            if (online === 'location-error') return { text: '定位异常', cls: 'is-error' };
            if (vehicleStatus === 'sleeping' || vehicleStatus === 'sleep') return { text: '休眠', cls: 'is-off' };
            if (vehicleStatus === 'charging') return { text: '充电中', cls: 'is-charge' };
            if (String(status.operationStatus || '').toLowerCase() === 'working') return { text: '作业中', cls: 'is-working' };
            if (online === 'online') return { text: '在线', cls: 'is-online' };
            return { text: '', cls: '' };
        }

        function nearbyDistanceText(status) {
            if (!status || status.distance == null) return '距离未知';
            var value = status.distance;
            return (value < 1000 ? value + ' 米' : (value / 1000).toFixed(1) + ' 公里') +
                (status.distanceSource === 'last' ? ' · 末次位置' : '');
        }

        function nearbyVehicles() {
            var map = vehiclesMap();
            var location = window.MAINTENANCE_LOCATION;
            var list = Object.keys(map).filter(function (key) {
                return map[key] && map[key].projectId === projectId;
            }).map(function (key) {
                var record = map[key];
                var status = location && typeof location.getVehicleStatus === 'function'
                    ? location.getVehicleStatus(key, projectId)
                    : null;
                return {
                    network: String(key),
                    plate: record.plate || '',
                    vehicleType: record.vehicleType || record.vehicle || '',
                    status: status
                };
            });
            list.sort(function (a, b) {
                var da = a.status && a.status.distance != null ? a.status.distance : Infinity;
                var db = b.status && b.status.distance != null ? b.status.distance : Infinity;
                if (da !== db) return da - db;
                return a.network.localeCompare(b.network);
            });
            return list;
        }

        function renderNearby() {
            var list = nearbyVehicles();
            if (nearbySubEl) nearbySubEl.textContent = list.length ? '共 ' + list.length + ' 辆 · 按距离由近到远' : '按距离由近到远';
            if (!list.length) {
                nearbyListEl.innerHTML = '<div class="vn-nearby-empty">当前项目暂无可选车辆，请手动填写或扫码获取</div>';
                return;
            }
            var currentNetwork = state.resolved && state.resolved.network ? String(state.resolved.network) : '';
            nearbyListEl.innerHTML = list.map(function (item) {
                var statusView = nearbyStatusView(item.status);
                var isCurrent = !!currentNetwork && currentNetwork === item.network;
                return '<button type="button" class="vn-nearby-item' + (isCurrent ? ' is-current' : '') + '" data-network="' + esc(item.network) + '" data-plate="' + esc(item.plate) + '" data-type="' + esc(item.vehicleType) + '">' +
                    '<span class="vn-nearby-main"><strong>' + esc(item.plate || '编号 ' + item.network) + '</strong><small>编号 ' + esc(item.network) + (item.vehicleType ? ' · ' + esc(item.vehicleType) : '') + (isCurrent ? '<i class="vn-nearby-cur">已选</i>' : '') + '</small></span>' +
                    '<span class="vn-nearby-side"><b>' + esc(nearbyDistanceText(item.status)) + '</b>' + (statusView.text ? '<em class="' + statusView.cls + '">' + statusView.text + '</em>' : '') + '</span>' +
                    '</button>';
            }).join('');
        }

        function openNearby() {
            if (!enableNearby) return;
            renderNearby();
            nearby.hidden = false;
            document.body.classList.add('vn-scan-lock');
            var closeButton = nearby.querySelector('.vn-nearby-close');
            if (closeButton) closeButton.focus();
        }

        function closeNearby() {
            if (nearby.hidden) return;
            nearby.hidden = true;
            document.body.classList.remove('vn-scan-lock');
            if (nearbyButton) nearbyButton.focus();
        }

        function pickNearby(network, plate, vehicleType) {
            input.value = inputMode === 'plate' ? (plate || network) : (network || plate);
            state.modeDrafts[inputMode] = input.value;
            state.resolved = {
                network: network || '',
                plate: plate || '',
                vehicleType: vehicleType || '',
                source: 'nearby',
                matched: true
            };
            state.touched = true;
            render();
            closeNearby();
            notify('已填入车辆 ' + (plate || network) + (network ? ' · 编号 ' + network : ''));
        }

        function identityKey(resolved, raw) {
            if (resolved && isValid(resolved)) {
                return mode === 'repair' ? 'plate:' + normalize(resolved.plate) : 'network:' + String(resolved.network);
            }
            return 'raw:' + String(raw == null ? '' : raw).trim();
        }

        function syncModeUi() {
            var labelText = host.querySelector('.vn-label-text');
            if (labelText) labelText.textContent = inputMode === 'plate' ? '车牌号' : '车辆编号';
            host.querySelectorAll('[data-vn-mode]').forEach(function (button) {
                var active = button.getAttribute('data-vn-mode') === inputMode;
                button.classList.toggle('is-active', active);
                button.setAttribute('aria-pressed', String(active));
            });
            input.setAttribute('aria-label', inputMode === 'plate' ? '车牌号' : '车辆编号');
            input.setAttribute('placeholder', inputMode === 'plate' ? '请输入车牌号' : '请输入车辆编号');
            scanButton.setAttribute('aria-label', inputMode === 'plate' ? '扫描车辆二维码识别车牌号' : '扫描车辆二维码识别车辆编号');
            var nearbyTip = nearby.querySelector('.vn-nearby-tip');
            if (nearbyTip) nearbyTip.textContent = '点击车辆，将' + (inputMode === 'plate' ? '车牌号' : '车辆编号') + '填入上报页';
        }

        function setInputMode(nextMode) {
            if (nextMode !== 'network' && nextMode !== 'plate') return;
            if (nextMode === inputMode) return;
            var currentRaw = input.value.trim();
            state.modeDrafts[inputMode] = currentRaw;
            var currentResolved = currentRaw ? resolve(currentRaw) : null;
            inputMode = nextMode;
            var nextValue = currentResolved && isValid(currentResolved)
                ? (inputMode === 'plate' ? (currentResolved.plate || '') : (currentResolved.network || ''))
                : (state.modeDrafts[inputMode] || '');
            input.value = nextValue;
            state.modeDrafts[inputMode] = nextValue;
            state.touched = false;
            state.resolved = nextValue ? resolve(nextValue) : null;
            render();
        }

        function render() {
            syncModeUi();
            var raw = input.value.trim();
            var resolved = state.resolved;
            var valid = isValid(resolved);
            field.classList.toggle('is-empty', !raw);
            field.classList.toggle('is-invalid', !!raw && state.touched && !valid);

            if (raw && valid) {
                sourceTag.hidden = false;
                sourceTag.textContent = resolved.source === 'scan' ? '扫码识别' : (resolved.source === 'nearby' ? '周边选择' : (resolved.source === 'bound' ? '当前绑定' : '手动填写'));
                sourceTag.className = 'vn-source' + (resolved.source === 'bound' ? '' : (resolved.source === 'nearby' ? ' is-nearby' : ' is-scan'));
                var parts = [];
                if (resolved.plate && normalize(resolved.plate) !== normalize(raw)) parts.push(resolved.plate);
                if (resolved.network && normalize(resolved.network) !== normalize(raw)) parts.push('编号 ' + resolved.network);
                if (resolved.vehicleType) parts.push(resolved.vehicleType);
                meta.textContent = parts.join(' · ');
                meta.hidden = !parts.length;
            } else {
                sourceTag.hidden = true;
                meta.hidden = true;
                meta.textContent = '';
            }

            var currentPlate = resolved && resolved.plate ? resolved.plate : raw;
            var canRestore = !!bindingPlate && normalize(bindingPlate) !== normalize(currentPlate) &&
                (mode === 'repair' || !!boundProjectVehicle);
            restore.hidden = !canRestore;
            if (canRestore) restore.textContent = '恢复绑定车辆 ' + bindingPlate;

            if (!raw) {
                hint.textContent = defaultHint();
                hint.classList.remove('is-error');
                hint.hidden = false;
            } else if (!valid && state.touched) {
                hint.textContent = errorMessage(resolved);
                hint.classList.add('is-error');
                hint.hidden = false;
            } else {
                hint.hidden = true;
                hint.classList.remove('is-error');
                hint.textContent = '';
            }

            onChange({
                raw: raw,
                value: mode === 'repair' ? (resolved && resolved.plate ? resolved.plate : '') : (resolved && resolved.network ? resolved.network : ''),
                plate: resolved && resolved.plate ? resolved.plate : '',
                network: resolved && resolved.network ? resolved.network : '',
                valid: !!raw && valid,
                resolved: resolved
            });
        }

        function refreshResolved() {
            state.resolved = resolve(input.value);
            render();
        }

        function openScanner() {
            resetScanner();
            renderScanOptions();
            overlay.hidden = false;
            document.body.classList.add('vn-scan-lock');
        }

        function closeScanner() {
            clearTimer();
            overlay.hidden = true;
            document.body.classList.remove('vn-scan-lock');
            resetScanner();
        }

        function clearTimer() {
            if (state.scanTimer) {
                clearTimeout(state.scanTimer);
                state.scanTimer = null;
            }
            state.scanning = false;
        }

        function resetScanner() {
            clearTimer();
            busyEl.hidden = true;
            errorEl.hidden = true;
            tipEl.hidden = false;
        }

        function scanCandidates() {
            var list = [];
            var seen = {};
            function push(item) {
                var key = normalize(item.plate);
                if (!key || seen[key]) return;
                seen[key] = true;
                list.push(item);
            }
            if (bindingPlate && (mode === 'repair' || boundProjectVehicle)) {
                push({
                    plate: mode === 'repair' ? bindingPlate : boundProjectVehicle.plate,
                    vehicleType: binding.vehicleType || (boundProjectVehicle ? boundProjectVehicle.vehicleType : ''),
                    network: boundProjectVehicle ? boundProjectVehicle.network : '',
                    tag: '当前绑定车辆'
                });
            }
            projectVehicles(projectId).forEach(function (vehicle) {
                push({ plate: vehicle.plate, vehicleType: vehicle.vehicleType, network: vehicle.network, tag: '项目车辆' });
            });
            if (mode === 'repair') {
                demos.forEach(function (vehicle) {
                    push({ plate: vehicle.plateNo, vehicleType: vehicle.vehicleType, network: '', tag: '演示车辆' });
                });
            }
            return list;
        }

        function renderScanOptions() {
            var html = scanCandidates().map(function (vehicle) {
                var isBound = !!boundProjectVehicle && String(boundProjectVehicle.network) === String(vehicle.network);
                var primary = vehicle.network || vehicle.plate;
                var metaText = [vehicle.network ? vehicle.plate : '', vehicle.vehicleType, isBound ? '当前绑定车辆' : vehicle.tag].filter(Boolean).join(' · ');
                return '<button type="button" class="vn-scan-option" data-plate="' + esc(vehicle.plate) + '" data-type="' + esc(vehicle.vehicleType) + '" data-network="' + esc(vehicle.network) + '">' +
                    '<span class="vn-scan-option-icon">' + QR_ICON + '</span>' +
                    '<span class="vn-scan-option-main"><strong>' + esc(primary) + '</strong><small>' + esc(metaText) + '</small></span>' +
                    (isBound ? '<span class="vn-scan-option-tag">当前绑定</span>' : '') +
                    '</button>';
            }).join('');
            html += '<button type="button" class="vn-scan-option" data-invalid="1">' +
                '<span class="vn-scan-option-icon is-danger">' + QR_ICON + '</span>' +
                '<span class="vn-scan-option-main"><strong>无法识别的二维码</strong><small>模拟非车辆码或模糊二维码</small></span>' +
                '<span class="vn-scan-option-tag danger">无效</span>' +
                '</button>';
            optionsEl.innerHTML = html;
        }

        function scanVehicle(plate, vehicleType, network) {
            if (state.scanning) return;
            state.scanning = true;
            busyEl.hidden = false;
            tipEl.hidden = true;
            errorEl.hidden = true;
            state.scanTimer = setTimeout(function () {
                state.scanTimer = null;
                state.scanning = false;
                busyEl.hidden = true;
                var isBound = !!boundProjectVehicle && String(boundProjectVehicle.network) === String(network);
                input.value = inputMode === 'plate' ? plate : (network || plate);
                state.modeDrafts[inputMode] = input.value;
                state.resolved = {
                    network: network || '',
                    plate: plate,
                    vehicleType: vehicleType || '',
                    source: isBound ? 'bound' : 'scan',
                    matched: true
                };
                state.touched = true;
                render();
                closeScanner();
                notify(isBound ? '已识别当前绑定车辆 ' + plate : '已识别车辆 ' + plate + (network ? ' · 编号 ' + network : ''));
            }, 700);
        }

        function scanInvalid() {
            if (state.scanning) return;
            state.scanning = true;
            busyEl.hidden = false;
            tipEl.hidden = true;
            errorEl.hidden = true;
            state.scanTimer = setTimeout(function () {
                state.scanTimer = null;
                state.scanning = false;
                busyEl.hidden = true;
                tipEl.hidden = true;
                errorEl.hidden = false;
            }, 700);
        }

        input.addEventListener('input', function () {
            state.touched = false;
            refreshResolved();
        });
        input.addEventListener('blur', function () {
            state.touched = true;
            render();
        });
        scanButton.addEventListener('click', openScanner);
        host.querySelectorAll('[data-vn-mode]').forEach(function (button) {
            button.addEventListener('click', function () {
                setInputMode(button.getAttribute('data-vn-mode'));
            });
        });
        if (enableNearby && nearbyButton) {
            nearbyButton.addEventListener('click', openNearby);
            nearby.querySelector('.vn-nearby-close').addEventListener('click', closeNearby);
            nearby.addEventListener('click', function (event) {
                if (event.target === nearby) { closeNearby(); return; }
                var item = event.target.closest('[data-network]');
                if (!item) return;
                pickNearby(item.dataset.network, item.dataset.plate, item.dataset.type);
            });
        }
        restore.addEventListener('click', function () {
            var plate = mode === 'repair' ? bindingPlate : (boundProjectVehicle ? boundProjectVehicle.plate : '');
            if (!plate) return;
            var value = inputMode === 'plate' ? plate : (boundProjectVehicle ? boundProjectVehicle.network : plate);
            input.value = value;
            state.modeDrafts[inputMode] = value;
            state.touched = true;
            refreshResolved();
            notify('已恢复绑定车辆 ' + plate);
        });
        overlay.querySelector('.vn-scan-back').addEventListener('click', closeScanner);
        overlay.querySelector('.vn-scan-cancel').addEventListener('click', closeScanner);
        overlay.querySelector('.vn-scan-retry').addEventListener('click', resetScanner);
        optionsEl.addEventListener('click', function (event) {
            var option = event.target.closest('[data-plate],[data-invalid]');
            if (!option) return;
            if (option.hasAttribute('data-invalid')) {
                scanInvalid();
                return;
            }
            scanVehicle(option.dataset.plate, option.dataset.type, option.dataset.network);
        });
        fileInput.addEventListener('change', function (event) {
            var file = event.target.files && event.target.files[0];
            event.target.value = '';
            if (!file) return;
            var first = scanCandidates()[0];
            if (first) scanVehicle(first.plate, first.vehicleType, first.network);
            else scanInvalid();
        });
        document.addEventListener('keydown', function (event) {
            if (event.key !== 'Escape') return;
            if (!overlay.hidden) {
                event.preventDefault();
                event.stopPropagation();
                closeScanner();
                return;
            }
            if (!nearby.hidden) {
                event.preventDefault();
                event.stopPropagation();
                closeNearby();
            }
        });

        input.value = initial;
        state.modeDrafts[inputMode] = input.value;
        state.resolved = resolve(initial);
        state.initialKey = identityKey(state.resolved, initial);
        render();

        var instance = {
            getValue: function () {
                var raw = input.value.trim();
                var resolved = raw ? resolve(raw) : null;
                if (!isValid(resolved)) return '';
                return mode === 'repair' ? resolved.plate : resolved.network;
            },
            getPlate: function () {
                var raw = input.value.trim();
                var resolved = raw ? resolve(raw) : null;
                return resolved && !resolved.invalidReason ? resolved.plate : '';
            },
            getNetwork: function () {
                var raw = input.value.trim();
                var resolved = raw ? resolve(raw) : null;
                return resolved && !resolved.invalidReason ? resolved.network : '';
            },
            isDirty: function () {
                var raw = input.value.trim();
                var resolved = raw ? resolve(raw) : null;
                return identityKey(resolved, raw) !== state.initialKey;
            },
            validate: function () {
                var raw = input.value.trim();
                if (!raw) {
                    state.touched = true;
                    state.resolved = null;
                    render();
                    var label = inputMode === 'plate' ? '车牌号' : '车辆编号';
                    return {
                        ok: false,
                        message: mode === 'project'
                            ? (enableNearby ? '请填写、扫码或从周边车辆选择' + label : '请填写或扫码获取' + label)
                            : (inputMode === 'plate' ? '请输入车牌号或车辆编号，或扫描车辆二维码' : '请输入车辆编号或车牌号，或扫描车辆二维码')
                    };
                }
                state.resolved = resolve(raw);
                if (!isValid(state.resolved)) {
                    state.touched = true;
                    render();
                    return { ok: false, message: errorMessage(state.resolved) };
                }
                render();
                return { ok: true };
            },
            reset: function () {
                inputMode = mode === 'repair' ? 'plate' : 'network';
                state.modeDrafts = { network: '', plate: '' };
                input.value = initial;
                state.modeDrafts[inputMode] = input.value;
                state.touched = false;
                state.resolved = resolve(initial);
                state.initialKey = identityKey(state.resolved, initial);
                render();
            },
            focus: function () { input.focus(); },
            refresh: function () {
                projectId = options.projectId || currentProjectId();
                boundProjectVehicle = bindingPlate ? findProjectVehicle(bindingPlate, projectId) : null;
                refreshResolved();
            },
            element: host
        };
        host.__vehicleNumberField = instance;
        return instance;
    }

    window.VehicleNumberField = {
        mount: mount,
        normalize: normalize,
        isPlate: isPlate,
        currentProjectId: currentProjectId
    };
})(window, document);