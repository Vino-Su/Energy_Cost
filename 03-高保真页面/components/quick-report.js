/**
 * 快捷上报入口：底部导航居中「＋」，按当前项目角色并集展示上报类型。
 * 上报类型来自 tab-apps-data.js 中声明了 quickReport 的功能，避免第二套权限表。
 */
(function () {
    'use strict';

    var overlay = null;
    var fab = null;
    var listEl = null;
    var lastFocus = null;
    var bound = false;

    var CHEVRON = '<svg class="quick-report-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>';

    function entries() {
        if (!window.TabAppsData || !TabAppsData.getQuickReportFunctions) return [];
        return TabAppsData.getQuickReportFunctions();
    }

    function returnUrl() {
        // 当前工作空间地址已包含 Tab 与地图场景，直接作为返回落点。
        return location.href;
    }

    function targetUrl(item) {
        var url = new URL(item.target || '', location.href);
        url.searchParams.set('source', 'quick-report');
        url.searchParams.set('returnUrl', returnUrl());
        if (item.roleId) url.searchParams.set('role', item.roleId);
        return url.href;
    }

    function close() {
        if (!overlay) return;
        overlay.classList.remove('show');
        overlay.setAttribute('aria-hidden', 'true');
        document.body.classList.remove('quick-report-lock');
        if (lastFocus && typeof lastFocus.focus === 'function') lastFocus.focus();
    }

    function buildList() {
        if (!listEl) return [];
        listEl.textContent = '';
        var list = entries();
        list.forEach(function (item) {
            var button = document.createElement('button');
            button.type = 'button';
            button.className = 'quick-report-item';
            button.dataset.funcKey = item.funcKey;

            var icon = document.createElement('span');
            icon.className = 'quick-report-icon quick-report-icon--' + (item.tint || 'info');
            icon.innerHTML = TabAppsData.svg(item.icon);

            var copy = document.createElement('span');
            copy.className = 'quick-report-copy';
            var name = document.createElement('strong');
            name.textContent = item.name;
            copy.appendChild(name);

            button.appendChild(icon);
            button.appendChild(copy);
            button.insertAdjacentHTML('beforeend', CHEVRON);
            button.addEventListener('click', function () {
                var target = targetUrl(item);
                close();
                location.href = target;
            });
            listEl.appendChild(button);
        });
        return list;
    }

    function ensureOverlay() {
        if (overlay) return overlay;
        overlay = document.createElement('div');
        overlay.className = 'quick-report-overlay';
        overlay.id = 'quickReportOverlay';
        overlay.setAttribute('aria-hidden', 'true');
        overlay.innerHTML =
            '<section class="quick-report-sheet" role="dialog" aria-modal="true" aria-labelledby="quickReportTitle">' +
                '<div class="quick-report-head">' +
                    '<h2 class="quick-report-title" id="quickReportTitle">快捷上报</h2>' +
                    '<button type="button" class="quick-report-close" aria-label="关闭">×</button>' +
                '</div>' +
                '<div class="quick-report-list" id="quickReportList"></div>' +
            '</section>';
        document.body.appendChild(overlay);
        listEl = overlay.querySelector('#quickReportList');
        overlay.querySelector('.quick-report-close').addEventListener('click', close);
        overlay.addEventListener('click', function (event) {
            if (event.target === overlay) close();
        });
        document.addEventListener('keydown', function (event) {
            if (event.key === 'Escape' && overlay.classList.contains('show')) close();
        });
        return overlay;
    }

    function open() {
        ensureOverlay();
        var list = buildList();
        if (!list.length) return;
        lastFocus = document.activeElement;
        overlay.classList.add('show');
        overlay.setAttribute('aria-hidden', 'false');
        document.body.classList.add('quick-report-lock');
        var first = listEl.querySelector('.quick-report-item');
        if (first) first.focus();
    }

    function refresh() {
        if (!fab) return;
        var available = entries().length > 0;
        fab.hidden = !available;
        var bar = fab.closest('.app-tabbar');
        if (bar) bar.classList.toggle('no-report', !available);
        // 项目或角色变化时，已打开的弹层同步刷新类型。
        if (overlay && overlay.classList.contains('show')) {
            if (!buildList().length) close();
        }
    }

    function mount(button) {
        fab = typeof button === 'string' ? document.querySelector(button) : button;
        if (!fab || bound) return;
        bound = true;
        fab.addEventListener('click', open);
        refresh();
        ['city-steward-role-change', 'city-steward-functions-change', 'projectChanged'].forEach(function (name) {
            window.addEventListener(name, refresh);
        });
    }

    window.QuickReport = { mount: mount, refresh: refresh };
})();