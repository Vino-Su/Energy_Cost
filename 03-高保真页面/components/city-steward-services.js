/** 城市管家服务菜单：按当前项目下用户角色的并集生成，共用功能自动去重。 */
(function () {
    'use strict';
    var mounts = [];
    var SECTION_ORDER = ['任务管理', '品质管理', '车务管理', '运维管理', '数据统计', '常用服务'];

    function resolveRoleIds(roleOrRoles) {
        if (Array.isArray(roleOrRoles)) return roleOrRoles.filter(Boolean);
        if (typeof roleOrRoles === 'string') return [roleOrRoles];
        if (window.CityStewardRole && CityStewardRole.getCurrentProjectRoles) {
            return CityStewardRole.getCurrentProjectRoles().map(function (role) { return role.id; });
        }
        return [];
    }

    function render(target, roleOrRoles) {
        if (!target || !window.TabAppsData) return 0;
        var groups = [];
        var functions = TabAppsData.getAllFunctions(roleOrRoles).filter(function (f) { return f.serviceVisible !== false; });
        functions.forEach(function (f) {
            var name = f.section || '常用服务';
            var group = groups.find(function (item) { return item.name === name; });
            if (!group) { group = { name: name, functions: [] }; groups.push(group); }
            group.functions.push(f);
        });
        groups.sort(function (a, b) {
            var ai = SECTION_ORDER.indexOf(a.name);
            var bi = SECTION_ORDER.indexOf(b.name);
            if (ai < 0) ai = 99;
            if (bi < 0) bi = 99;
            return ai - bi;
        });
        var content = document.createDocumentFragment();
        groups.forEach(function (group) {
            var title = document.createElement('div');
            title.className = 'section-title';
            title.textContent = group.name;
            content.appendChild(title);
            var grid = document.createElement('div');
            grid.className = 'module-grid';
            group.functions.forEach(function (f) {
                var link = document.createElement('a');
                link.className = 'module-item';
                link.href = f.target;
                link.dataset.funcKey = f.funcKey;
                var icon = document.createElement('div');
                icon.className = 'module-icon ' + (f.iconClass || f.icon || 'grid');
                if (!f.iconClass && !['schedule', 'dynamic', 'fuel', 'water', 'charge', 'records', 'repair', 'maintenance'].includes(f.icon)) {
                    icon.style.background = '#e6f4ff';
                    icon.style.color = '#1677ff';
                }
                icon.innerHTML = TabAppsData.svg(f.icon);
                var name = document.createElement('span');
                name.className = 'module-name';
                name.textContent = f.name;
                link.appendChild(icon); link.appendChild(name);
                grid.appendChild(link);
            });
            content.appendChild(grid);
        });
        target.textContent = '';
        target.appendChild(content);
        target.hidden = false;
        return functions.length;
    }

    function mount(target, roleOrRoles) {
        if (typeof target === 'string') target = document.querySelector(target);
        if (!target || !window.TabAppsData) return 0;
        var record = mounts.find(function (item) { return item.target === target; });
        if (!record) { record = { target: target }; mounts.push(record); }
        record.roleOrRoles = roleOrRoles;
        return render(target, roleOrRoles);
    }

    function refreshAll() {
        mounts = mounts.filter(function (record) { return record.target.isConnected; });
        mounts.forEach(function (record) { render(record.target, record.roleOrRoles); });
    }

    window.addEventListener('city-steward-functions-change', refreshAll);
    window.addEventListener('city-steward-role-change', refreshAll);
    window.addEventListener('projectChanged', refreshAll);

    window.CityStewardServices = {
        mount: mount,
        refreshAll: refreshAll,
        resolveRoleIds: resolveRoleIds
    };
})();
