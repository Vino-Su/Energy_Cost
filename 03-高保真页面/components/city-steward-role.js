/**
 * 城市管家角色与地图场景注册表。
 *
 * 角色只作为权限来源与地图场景来源，不再作为全局导航上下文：
 * - 当前项目下的角色集合由 projectRoleMap 决定（演示数据，后续由服务端返回）；
 * - 服务、待办、快捷入口按角色并集展示；
 * - 只有地图存在角色互斥，因此地图页保留“地图角色/场景”切换。
 */
(function () {
    'use strict';

    var ACTIVE_ROLE_KEY = 'cityStewardActiveRole';
    var SCENE_PREFIX = 'cityStewardMapScene.';
    var EXECUTING_KEY = 'cityStewardExecutingMapRole';

    // hasMap：是否具备地图能力；mapPage：该角色地图页（嵌入统一工作空间）。
    var roleRegistry = [
        {
            id: 'driver',
            name: '驾驶员',
            description: '用车任务、车务上报与车辆维保',
            workspace: 'vehicle-management.html',
            hasMap: true,
            mapPage: 'map-workbench.html',
            icon: '<path d="M5 17H3V9l2-5h14l2 5v8h-2M5 17v3M19 17v3M3 9h18M5 17h14"/><circle cx="7" cy="13" r="1"/><circle cx="17" cy="13" r="1"/>'
        },
        {
            id: 'inspector',
            name: '巡查员',
            description: '巡查任务、品质事件与车务上报',
            workspace: 'vehicle-management.html',
            hasMap: true,
            mapPage: 'inspection-map.html',
            icon: '<rect x="4" y="4" width="16" height="17" rx="2"/><path d="M9 3h6v4H9zM8 12l3 3 5-5"/>'
        },
        {
            id: 'project-manager',
            name: '项目经理',
            description: '车辆日常维护任务与执行记录',
            workspace: 'vehicle-management.html',
            hasMap: false,
            icon: '<rect x="3" y="6" width="18" height="15" rx="2"/><path d="M8 6V3h8v3M3 12h18M10 12v3h4v-3"/>'
        },
        {
            id: 'safety-officer',
            name: '应急运维员',
            description: '车辆日常检查与异常处置',
            workspace: 'vehicle-management.html',
            hasMap: false,
            icon: '<path d="M12 3 4 6v6c0 5 8 9 8 9s8-4 8-9V6l-8-3Z"/><path d="m8 12 3 3 5-6"/>'
        }
    ];

    // 演示账号在各项目下拥有的角色；真实实现由服务端按“项目-用户-角色”返回。
    var projectRoleMap = {
        'sz-ns': ['driver', 'inspector', 'project-manager', 'safety-officer'],
        'gz-th': ['driver', 'inspector', 'project-manager'],
        'sh-pd': ['inspector', 'project-manager', 'safety-officer'],
        'bj-cy': ['driver', 'safety-officer'],
        'hz-xh': ['inspector']
    };

    var scriptUrl = document.currentScript && document.currentScript.src;
    var pageBase = new URL('../', scriptUrl || new URL('components/city-steward-role.js', window.location.href));
    var memoryRole = null;

    function readStorage(key) {
        try { return sessionStorage.getItem(key); } catch (e) { return null; }
    }
    function writeStorage(key, value) {
        try { sessionStorage.setItem(key, value); } catch (e) {}
    }
    function removeStorage(key) {
        try { sessionStorage.removeItem(key); } catch (e) {}
    }
    function getRole(id) {
        return roleRegistry.find(function (role) { return role.id === id; }) || null;
    }
    function currentProjectId() {
        if (window.CityStewardCommon && CityStewardCommon.getCurrentProject) {
            var project = CityStewardCommon.getCurrentProject();
            if (project && project.id) return project.id;
        }
        return null;
    }
    function getRolesForProject(projectId) {
        var ids = projectRoleMap[projectId];
        if (!ids) return roleRegistry.slice();
        return roleRegistry.filter(function (role) { return ids.indexOf(role.id) >= 0; });
    }
    function getCurrentProjectRoles() {
        return getRolesForProject(currentProjectId());
    }
    function getMapRoles(projectId) {
        return getRolesForProject(projectId).filter(function (role) { return role.hasMap; });
    }
    function getCurrentMapRoles() {
        return getMapRoles(currentProjectId());
    }
    function isRoleAvailable(id, projectId) {
        return getRolesForProject(projectId || currentProjectId()).some(function (role) { return role.id === id; });
    }
    function sceneStorageKey(projectId) {
        return SCENE_PREFIX + (projectId || 'default');
    }
    function getSceneRole(projectId) {
        var sceneId = readStorage(sceneStorageKey(projectId));
        if (!sceneId) return null;
        return getMapRoles(projectId).some(function (role) { return role.id === sceneId; }) ? sceneId : null;
    }
    function setSceneRole(id) {
        var role = getRole(id);
        if (!role || !role.hasMap) return null;
        var projectId = currentProjectId();
        if (!isRoleAvailable(id, projectId)) return null;
        writeStorage(sceneStorageKey(projectId), id);
        writeStorage(ACTIVE_ROLE_KEY, id);
        memoryRole = id;
        window.dispatchEvent(new CustomEvent('city-steward-scene-change', { detail: { role: role, projectId: projectId } }));
        return role;
    }
    function getStoredRole() {
        return readStorage(ACTIVE_ROLE_KEY) || memoryRole;
    }
    function getCurrentRole() {
        // 最近一次显式使用的角色优先（地图场景或维保业务角色），其次回退到项目内首个角色。
        var roles = getCurrentProjectRoles();
        var stored = getStoredRole();
        if (stored) {
            var storedRole = roles.find(function (role) { return role.id === stored; });
            if (storedRole) return storedRole;
        }
        var sceneId = getSceneRole(currentProjectId());
        if (sceneId) return getRole(sceneId);
        return roles[0] || roleRegistry[0];
    }
    function getRoles() {
        return getCurrentProjectRoles();
    }
    function hasSelection() {
        return getCurrentProjectRoles().length > 0;
    }
    function setRole(id) {
        var role = getRole(id);
        if (!role) return null;
        var previous = getCurrentRole();
        memoryRole = role.id;
        writeStorage(ACTIVE_ROLE_KEY, role.id);
        // 地图角色同步地图场景；非地图角色仅保留兼容性，不作为全局权限开关。
        if (role.hasMap && isRoleAvailable(role.id, currentProjectId())) {
            writeStorage(sceneStorageKey(currentProjectId()), role.id);
        }
        window.dispatchEvent(new CustomEvent('city-steward-role-change', { detail: { role: role, previousRole: previous } }));
        return role;
    }
    function getDefaultMapScene(projectId) {
        var mapRoles = getMapRoles(projectId);
        if (!mapRoles.length) return null;
        var executing = getExecutingMapRole();
        if (executing && mapRoles.some(function (role) { return role.id === executing; })) return executing;
        var last = getSceneRole(projectId);
        if (last) return last;
        return mapRoles[0].id;
    }
    function getExecutingMapRole() {
        return readStorage(EXECUTING_KEY);
    }
    function setExecutingMapRole(id) {
        if (!id) return;
        writeStorage(EXECUTING_KEY, id);
        window.dispatchEvent(new CustomEvent('city-steward-executing-change', { detail: { roleId: id } }));
    }
    function clearExecutingMapRole(id) {
        if (id && getExecutingMapRole() !== id) return;
        removeStorage(EXECUTING_KEY);
        window.dispatchEvent(new CustomEvent('city-steward-executing-change', { detail: { roleId: null } }));
    }
    function getWorkspaceUrl(roleId, tab) {
        var role = getRole(roleId) || getCurrentRole();
        var serviceOnly = !role || !role.hasMap || tab === 'service';
        var url = new URL('vehicle-management.html', pageBase);
        url.searchParams.set('tab', serviceOnly ? 'service' : 'map');
        if (!serviceOnly) url.searchParams.set('scene', role.id);
        return url.href;
    }
    function registerRole(role) {
        if (!role || !role.id || !role.name) return false;
        var index = roleRegistry.findIndex(function (item) { return item.id === role.id; });
        if (index < 0) roleRegistry.push(role); else roleRegistry[index] = role;
        window.dispatchEvent(new CustomEvent('city-steward-role-change', { detail: { role: role, previousRole: null } }));
        return true;
    }

    window.CityStewardRole = {
        getRole: getRole,
        getRoles: getRoles,
        getRolesForProject: getRolesForProject,
        getCurrentProjectRoles: getCurrentProjectRoles,
        getMapRoles: getMapRoles,
        getCurrentMapRoles: getCurrentMapRoles,
        isRoleAvailable: isRoleAvailable,
        getCurrentRole: getCurrentRole,
        hasSelection: hasSelection,
        setRole: setRole,
        getSceneRole: getSceneRole,
        setSceneRole: setSceneRole,
        getDefaultMapScene: getDefaultMapScene,
        getExecutingMapRole: getExecutingMapRole,
        setExecutingMapRole: setExecutingMapRole,
        clearExecutingMapRole: clearExecutingMapRole,
        getWorkspaceUrl: getWorkspaceUrl,
        getUserScopeKey: function () { return 'user'; },
        registerRole: registerRole
    };
})();
