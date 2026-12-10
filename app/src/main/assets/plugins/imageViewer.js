/*
 * @file       plugins/imageViewer.js
 * @description 全局图片查看器，支持手势缩放、导航与图片选择器原生握手预览
 * @version     1.2.1
 *
 * ============================================================
 *  BaiyunStudio 全局统一插件
 * ============================================================
 *
 * 【插件名称】全局图片预览器
 * 【功能概述】以单一浮层复用 DOM 的方式提供全局图片预览能力，支持单张与图片
 *             列表、双击缩放、双指捏合、放大后拖拽平移、左右滑动切换、键盘
 *             导航与缩略图跳转；图片异步解码后淡入，加载失败显示占位提示。
 * 【引入方式】<script src="plugins/imageViewer.js"></script>
 *
 * 【快速使用】
 *   // 示例 1：初始化（可选，open 内部会自动 init）
 *   BaiyunStudio.ImageViewer.init();
 *
 *   // 示例 2：预览单张（http(s) / blob: / data: / file:// 均可）
 *   BaiyunStudio.ImageViewer.open({ src: 'https://example.com/a.jpg', title: '风景' });
 *
 *   // 示例 3：预览图片列表，从第 3 张开始（索引从 0 计）
 *   BaiyunStudio.ImageViewer.open({
 *       sources: ['file:///.../a.jpg', 'file:///.../b.jpg', 'blob:...'],
 *       index: 2,
 *       title: '相册'
 *   });
 *
 *   // 示例 4：数组简写 + 指定索引
 *   BaiyunStudio.ImageViewer.open(['a.jpg', 'b.jpg'], 1);
 *
 *   // 示例 5：返回键链中调用（由使用方在 cascade.js 的返回逻辑里接入）
 *   // if (BaiyunStudio.ImageViewer.cancel()) { return; }
 *
 * 【暴露 API】
 *   - init(options)                  初始化插件（幂等，返回 this）
 *   - update(options)                运行时更新配置（返回 this）
 *   - destroy()                      销毁：移除 DOM、样式、事件与定时器
 *   - getVersion()                   获取版本号 '1.0.0'
 *   - isInitialized()                是否已初始化
 *   - open(input, indexOrOptions)    打开预览（单张或列表，返回 this）
 *   - close()                        关闭预览（返回 this）
 *   - cancel()                       关闭并返回 boolean（true 表示已处理，供返回键链调用）
 *   - isOpen()                       当前是否处于打开状态
 *   - prev() / next()                上一张 / 下一张（到边界停住）
 *   - goTo(index)                    跳转到指定索引
 *
 * 【依赖说明】
 *   - 无外部依赖。
 *   - 可选私有接口（均做存在性检测与 try-catch 保护，缺失时自动降级）：
 *     webapp.night() / webapp.toast()
 *
 * 【兼容性】
 *   - 现代浏览器 / WebApp WebView / Android 5.0+
 *   - 导航到边界停住（不循环）；图片数 > 1 时显示底部缩略图条
 *
 * 【变更记录】
 *   1.2.1 回归修复（用户实测三项）：
 *         1) 握手增强只允许在图片选择器内的预览生效——「选择/整合」操作条、
 *            倍率徽标、缩略图勾选标记全部限定在 .iv-root.handshake 下，
 *            普通看图（编辑器预览区点图片）完全回到 1.1.1 表现；
 *         2) 修复底部缩略图条跑到画面中央：.iv-thumbs 曾被误放进 .iv-stage
 *            内部，被 stage 的 flex 居中规则当成子项居中，已恢复为 .iv-root
 *            的直接子项（排在 .iv-stage 之后），贴屏幕底部；
 *         3) 点击底部缩略图恢复自动居中：_goTo 对「点的是当前项」不再直接
 *            return，改为仍执行居中；滚动定位改为按几何直接算目标 scrollLeft，
 *            不再依赖 scrollIntoView；同时移除容器的 scroll-behavior/snap 与
 *            项的 scroll-snap-align，避免把手动拖动动画化或异常吸附。
 *   1.2.0 查看器握手 UI 修复：选择/整合按钮并入放大按钮左侧；缩略图条支持
 *         Pointer Events 拖动、惯性与边界回弹；缩略图勾选居中柔和显示；
 *         放大按钮升级为“适应 / 100% 原图 / 放大”三态并显示实时倍率；
 *         描述统一为“图片查看器”。
 *   1.1.1 握手即时生效修复:脚本加载即向 BaiyunStudio.registry 发布预览控制器,
 *         并主动回填先注册的图片选择器;任意脚本引入顺序均在首次打开前完成握手。
 *
 * ============================================================
 */
(function (global) {
    'use strict';

    global.BaiyunStudio = global.BaiyunStudio || {};

    /* @region 常量与运行时状态 */
    /* ========== 常量与配置 ========== */

    /** 插件版本号 */
    var VERSION = '1.2.1';
    /** 注入样式表使用的 DOM id（以变量引用，避免静态检查误报） */
    var STYLE_ID = 'byc-image-viewer-style';
    /** 默认配置（可通过 init / update / open 覆盖） */
    var DEFAULTS = {
        loop: false,           // 到边界停住，不循环
        minScale: 0.5,         // 捏合最小倍率
        maxScale: 4,           // 捏合最大倍率
        doubleScale: 2.5,      // 双击目标倍率
        swipeThreshold: 56,    // 滑动翻页的最小水平位移（px）
        thumbsAt: 2,           // 图片数 >= 该值时显示缩略图条
        preloadNext: 1,        // 预加载相邻张数（左右各 N 张）
        theme: 'auto'          // light / dark / auto
    };

    /* ========== 运行时状态 ========== */

    /** 合并后的配置 */
    var _options = {};
    /** 是否已初始化 */
    var _inited = false;
    /** 是否处于打开状态 */
    var _isOpen = false;
    /** 浮层根节点 */
    var _root = null;
    /** 常用子节点引用 */
    var _els = {};
    /** 当前图片源数组（已规范化） */
    var _sources = [];
    /** 当前索引 */
    var _index = 0;
    /** 当前标题 */
    var _title = '';
    /** 当前缩放倍率（1 表示适应屏幕） */
    var _scale = 1;
    /** 当前平移偏移 */
    var _tx = 0;
    var _ty = 0;
    /** 加载令牌（防止异步竞态） */
    var _loadToken = 0;
    /** 预加载缓存：src -> Image */
    var _preloads = {};
    /** 受控定时器集合 */
    var _timers = [];
    /** 动画帧句柄 */
    var _raf = 0;
    /** 当前按下的指针：pointerId -> {x,y} */
    var _pointers = {};
    /** 手势状态 */
    var _gesture = null;
    /** 键盘监听引用 */
    var _keyHandler = null;
    /** 窗口尺寸监听引用 */
    var _resizeHandler = null;
    /** 缩放模式标记：'fit' 适应屏 | 'double' 放大 | 'actual' 100% 原图像素 */
    var _zoomMode = 'fit';
    /** 缩略图拖动状态：pointerId / 起点 / 速度 / moved / 惯性帧句柄 */
    var _thumbDrag = null;
    /** 上次轻触的时间与位置（用于触屏双击检测） */
    var _lastTap = { t: 0, x: 0, y: 0 };
    /** 上次触发双击缩放的时间（避免 dblclick 与双触重复触发） */
    var _lastToggleAt = 0;
    /** 打开前的焦点元素（关闭后归还） */
    var _lastFocus = null;
    /** 当前主题 */
    var _theme = 'light';
    /** 握手模式：来自图片选择器的缩略图地址数组 */
    var _thumbs = [];
    /** 握手模式：标题映射 */
    var _titles = [];
    /** 握手模式：已选原始路径集合 */
    var _selected = {};
    /** 握手模式：勾选切换回调 */
    var _onToggle = null;
    /** 握手模式：关闭回调 */
    var _onClose = null;
    /** 握手模式：宿主“整合”回调（可选） */
    var _onMerge = null;
    /** 握手模式：选中的原始路径数组（用于回写选择器） */
    var _paths = [];
    /** 是否已向注册中心发布预览控制器 */
    var _handshakeRegistered = false;
    /* @endregion */

    /* @region 私有工具函数 */
    /* ========== 私有工具函数 ========== */

    /**
     * 描述：合并配置（浅合并，后者覆盖前者）
     * @param {Object} base - 基础配置
     * @param {Object} extra - 覆盖配置
     * @returns {Object} 合并后的新对象
     */
    function _merge(base, extra) {
        var out = {};
        var key;
        for (key in base) {
            if (Object.prototype.hasOwnProperty.call(base, key)) out[key] = base[key];
        }
        if (extra && typeof extra === 'object') {
            for (key in extra) {
                if (Object.prototype.hasOwnProperty.call(extra, key)) out[key] = extra[key];
            }
        }
        return out;
    }

    /**
     * 描述：HTML 转义，避免标题等外部文本注入
     * @param {string} text - 原始文本
     * @returns {string} 转义后的文本
     */
    function _esc(text) {
        return String(text == null ? '' : text)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    /**
     * 描述：判断当前是否处于 WebApp 环境
     * @returns {boolean} 是否可用
     */
    function _isWebapp() {
        return typeof global.webapp !== 'undefined' && global.webapp !== null;
    }

    /**
     * 描述：安全调用 webapp 私有接口（存在性检测 + 异常兜底）
     * @param {string} method - 接口名
     * @param {Array} args - 参数列表
     * @param {*} fallback - 不可用或抛错时的返回值
     * @returns {*} 接口返回值或降级值
     */
    function _safeCall(method, args, fallback) {
        if (!_isWebapp() || typeof global.webapp[method] !== 'function') return fallback;
        try {
            return global.webapp[method].apply(global.webapp, args || []);
        } catch (e) {
            console.warn('[ImageViewer] webapp.' + method + ' 调用失败:', e);
            return fallback;
        }
    }

    /**
     * 描述：统一提示（优先原生 Toast，其次控制台）
     * @param {string} msg - 提示文本
     */
    function _toast(msg) {
        if (_isWebapp() && typeof global.webapp.toast === 'function') {
            _safeCall('toast', [msg], null);
            return;
        }
        if (typeof console !== 'undefined' && console.info) console.info('[ImageViewer] ' + msg);
    }

    /**
     * 描述：数值区间限制
     * @param {number} value - 输入值
     * @param {number} min - 下限
     * @param {number} max - 上限
     * @returns {number} 限制后的值
     */
    function _clamp(value, min, max) {
        return Math.min(max, Math.max(min, value));
    }

    /**
     * 描述：注册受控定时器（关闭/销毁时统一清理）
     * @param {Function} fn - 回调
     * @param {number} ms - 延时
     * @returns {number} 定时器句柄
     */
    function _later(fn, ms) {
        var id = setTimeout(fn, ms || 0);
        _timers.push(id);
        return id;
    }

    /**
     * 描述：清理所有受控定时器与动画帧
     */
    function _clearTimers() {
        var i;
        for (i = 0; i < _timers.length; i++) clearTimeout(_timers[i]);
        _timers.length = 0;
        if (_raf) {
            cancelAnimationFrame(_raf);
            _raf = 0;
        }
    }

    /**
     * 描述：在下一帧执行回调（受控，返回句柄供取消）
     * @param {Function} fn - 回调
     * @returns {number} 动画帧句柄
     */
    function _frame(fn) {
        var handle = requestAnimationFrame(function () {
            if (_raf === handle) _raf = 0;
            fn();
        });
        _raf = handle;
        return handle;
    }

    /**
     * 描述：解析当前应使用的主题（WebApp 原生优先，媒体查询降级）
     * @returns {string} 'light' 或 'dark'
     */
    function _resolveTheme() {
        var pref = _options.theme || DEFAULTS.theme;
        if (pref === 'light' || pref === 'dark') return pref;
        // webapp.night() 返回 false 表示深色状态
        var night = _safeCall('night', [], null);
        if (night === true) return 'light';
        if (night === false) return 'dark';
        try {
            if (global.matchMedia && global.matchMedia('(prefers-color-scheme: dark)').matches) return 'dark';
        } catch (e) {
            // 忽略：保持浅色兜底
        }
        return 'light';
    }
    /* @endregion */

    /* @region 样式与图标注入 */
    /* ========== 样式注入（MD3 + 主题变量） ========== */

    /**
     * 描述：注入插件样式（仅一次），Light/Dark 变量在根节点上按主题覆盖
     */
    function _injectStyle() {
        if (document.getElementById(STYLE_ID)) return;
        var css = [
            '.iv-root,.iv-root *{box-sizing:border-box;-webkit-tap-highlight-color:transparent}',
            '.iv-root{position:fixed;inset:0;z-index:1150;display:flex;flex-direction:column;',
            '--iv-backdrop:#FCFBF7;--iv-ink:#141414;--iv-ink2:#6B6B63;',
            '--iv-line:#E3DFD6;--iv-panel:#FFFFFF;--iv-accent:#F2521B;',
            'background:var(--iv-backdrop);color:var(--iv-ink);',
            'font-family:var(--font-b,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif);',
            'opacity:0;pointer-events:none;transition:opacity 0.24s cubic-bezier(0.2,0,0,1)}',
            '.iv-root.open{opacity:1;pointer-events:auto}',
            '.iv-root[data-theme="dark"]{--iv-backdrop:#0B0B0C;--iv-ink:#E6E1E5;',
            '--iv-ink2:#B0A9B0;--iv-line:#3A3A3D;--iv-panel:#1C1B1F;--iv-accent:#FFB4A2}',
            '.iv-head{flex:none;display:flex;align-items:center;gap:8px;',
            'padding:calc(var(--sat,0px) + 8px) 12px 8px;background:var(--iv-panel);',
            'border-bottom:1px solid var(--iv-line);box-shadow:0 1px 3px rgba(0,0,0,0.06)}',
            '.iv-btn{width:44px;height:44px;flex:none;display:grid;place-items:center;',
            'border:0;border-radius:12px;background:transparent;color:var(--iv-ink);cursor:pointer;',
            'transition:background-color 0.2s cubic-bezier(0.2,0,0,1),transform 0.2s cubic-bezier(0.2,0,0,1)}',
            '.iv-btn:hover{background:color-mix(in srgb,var(--iv-ink) 8%,transparent)}',
            '.iv-btn:active{transform:scale(0.94)}',
            '.iv-btn:focus-visible,.iv-thumb:focus-visible{outline:2px solid var(--iv-accent);outline-offset:2px}',
            '.iv-titles{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px;text-align:center}',
            '.iv-title{font:600 15px/1.25 var(--font-d,var(--font-b,sans-serif));color:var(--iv-ink);',
            'overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
            '.iv-count{font:500 11px/1.2 var(--font-b,sans-serif);color:var(--iv-ink2)}',
            '.iv-stage{position:relative;flex:1;min-height:0;overflow:hidden;display:flex;',
            'align-items:center;justify-content:center;touch-action:none;',
            'user-select:none;-webkit-user-select:none}',
            '.iv-image{max-width:100%;max-height:100%;width:auto;height:auto;object-fit:contain;',
            'display:block;opacity:0;transform:translate(0,0) scale(1);transform-origin:center center;',
            'transition:opacity 0.26s cubic-bezier(0.2,0,0,1),transform 0.26s cubic-bezier(0.2,0,0,1);',
            'will-change:transform;pointer-events:none}',
            '.iv-image.ready{opacity:1}',
            /* 拖拽时关闭 transform 过渡，保证跟手；仅保留淡入过渡 */
            '.iv-image.dragging{transition:opacity 0.26s cubic-bezier(0.2,0,0,1)}',
            '.iv-spin{position:absolute;width:36px;height:36px;border-radius:50%;',
            'border:3px solid var(--iv-line);border-top-color:var(--iv-accent);',
            'animation:ivSpin 0.8s linear infinite;pointer-events:none;opacity:0;',
            'transition:opacity 0.2s cubic-bezier(0.2,0,0,1)}',
            '.iv-spin.on{opacity:1}',
            '@keyframes ivSpin{to{transform:rotate(360deg)}}',
            '.iv-error{position:absolute;max-width:80%;padding:16px 20px;border-radius:16px;',
            'background:var(--iv-panel);color:var(--iv-ink2);text-align:center;',
            'font:400 13px/1.6 var(--font-b,sans-serif);box-shadow:0 6px 20px rgba(0,0,0,0.12);',
            'opacity:0;pointer-events:none;transition:opacity 0.2s cubic-bezier(0.2,0,0,1)}',
            '.iv-error.on{opacity:1}',
            '.iv-nav{position:absolute;top:50%;z-index:2;width:44px;height:44px;border-radius:50%;',
            'transform:translateY(-50%);display:grid;place-items:center;cursor:pointer;',
            'background:color-mix(in srgb,var(--iv-panel) 86%,transparent);color:var(--iv-ink);',
            'border:1px solid var(--iv-line);box-shadow:0 2px 10px rgba(0,0,0,0.12);',
            'transition:opacity 0.2s cubic-bezier(0.2,0,0,1),transform 0.2s cubic-bezier(0.2,0,0,1)}',
            '.iv-nav.prev{left:12px}',
            '.iv-nav.next{right:12px}',
            '.iv-nav:hover{transform:translateY(-50%) scale(1.06)}',
            '.iv-nav:active{transform:translateY(-50%) scale(0.96)}',
            '.iv-nav[disabled]{opacity:0.35;cursor:default}',
            /* 底部缩略图条：Pointer Events 手动拖动、边界回弹；保留原生 overflow 兜底 */
            /* 横向滚动与位置属性保持 1.1.1 基线：不加 scroll-behavior（会把手动拖动的
               scrollLeft 赋值变成动画，拖动不跟手），不加 scroll-snap（容器无 snap-type 时
               部分 WebView 会产生异常吸附，且与拖动争抢滚动位置） */
            '.iv-thumbs{flex:none;display:none;gap:8px;overflow-x:auto;overflow-y:hidden;',
            /* pan-y：水平手势交给下面的 Pointer 拖动逻辑（跟手+惯性+回弹），
               垂直仍可交还页面；不加 scroll-behavior 以免拖动被动画化 */
            'overscroll-behavior-x:contain;touch-action:pan-y;',
            'padding:10px 12px calc(var(--sab,0px) + 10px);background:var(--iv-panel);',
            'border-top:1px solid var(--iv-line);scrollbar-width:thin;',
            'user-select:none;-webkit-user-select:none;cursor:grab}',
            '.iv-thumbs.dragging{cursor:grabbing}',
            '.iv-thumbs::-webkit-scrollbar{height:6px}',
            '.iv-thumbs::-webkit-scrollbar-thumb{background:var(--iv-line);border-radius:6px}',
            '.iv-root.with-thumbs .iv-thumbs{display:flex}',
            '.iv-thumb{flex:none;width:52px;height:52px;padding:0;border:2px solid transparent;',
            'border-radius:10px;overflow:hidden;background:var(--iv-line);cursor:pointer;opacity:0.62;',
            'position:relative;touch-action:manipulation;',
            'transition:opacity 0.2s cubic-bezier(0.2,0,0,1),border-color 0.2s cubic-bezier(0.2,0,0,1),',
            'transform 0.2s cubic-bezier(0.2,0,0,1)}',
            '.iv-thumb img{width:100%;height:100%;object-fit:cover;display:block;pointer-events:none}',
            /* 握手态选中标记：缩略图右下角小圆点，不遮挡图片中心。
               选中态同时由 .iv-thumb.sel 的 2px 边框表达（见下一行 CSS）。
               仅在握手态生效——普通看图的缩略图条不表达任何选择语义。 */
            '.iv-root.handshake .iv-thumb.sel{border-color:var(--iv-accent)}',
            '.iv-root.handshake .iv-thumb.sel::after{content:"";position:absolute;right:3px;bottom:3px;width:12px;height:12px;',
            'border-radius:50%;background:var(--iv-accent);border:2px solid var(--iv-panel);z-index:2}',
            /* 握手操作条：位于顶栏内、放大按钮左侧，44px 触控区。
               默认不显示——只有图片选择器握手打开预览时才出现（普通看图不得出现） */
            '.iv-stage-pick{display:none;gap:6px;flex:none;align-items:center;margin-right:8px}',
            '.iv-root.handshake .iv-stage-pick{display:flex}',
            '.iv-stage-pick button{min-width:88px;min-height:44px;padding:0 16px;border-radius:22px;border:0;',
            'background:var(--iv-accent);color:#fff;cursor:pointer;',
            'font:600 13px/1 var(--font-b,sans-serif);touch-action:manipulation}',
            /* 整合按钮（宿主自定义入口，无回调时自动隐藏） */
            '.iv-merge-btn{min-width:44px;min-height:44px;padding:0 12px;',
            'background:color-mix(in srgb,var(--iv-panel) 86%,transparent);color:var(--iv-ink);',
            'border:1px solid var(--iv-line)}',
            '.iv-stage-pick button:disabled{opacity:.45;cursor:default}',
            '.iv-zoom-chip{position:absolute;right:18px;top:16px;z-index:5;min-width:52px;height:28px;',
            'padding:0 8px;border-radius:14px;display:grid;place-items:center;pointer-events:none;',
            'background:color-mix(in srgb,var(--iv-panel) 86%,transparent);color:var(--iv-ink2);',
            'font:600 11px/1 var(--font-b,sans-serif);font-variant-numeric:tabular-nums}',
            '.iv-root:not(.handshake) .iv-merge-btn,.iv-root:not(.handshake) .iv-zoom-chip{display:none}',
            '.iv-thumb.on{opacity:1;border-color:var(--iv-accent);transform:translateY(-2px)}',
            /* 握手态里「当前查看项」与「已勾选项」必须可区分：
               边框只用来表达勾选（橙色+右下圆点），当前项改用抬起+不透明表达 */
            '.iv-root.handshake .iv-thumb.on{border-color:transparent}',
            '.iv-root.handshake .iv-thumb.on.sel{border-color:var(--iv-accent)}',
            'body.iv-open{overflow:hidden}',
            '@media (max-width:600px){',
            '.iv-nav{width:38px;height:38px}',
            '.iv-nav.prev{left:6px}.iv-nav.next{right:6px}',
            '.iv-thumb{width:44px;height:44px}',
            '}',
            '@media (prefers-reduced-motion:reduce){',
            '.iv-root,.iv-image,.iv-btn,.iv-nav,.iv-thumb,.iv-spin,.iv-image.dragging{transition:none;animation:none}',
            '}'
        ].join('');

        var style = document.createElement('style');
        style.id = STYLE_ID;
        style.type = 'text/css';
        style.appendChild(document.createTextNode(css));
        (document.head || document.documentElement).appendChild(style);
    }

    /**
     * 描述：生成内联 SVG 图标字符串（Material Symbols 风格）
     * @param {string} name - 图标名
     * @param {number} size - 像素尺寸
     * @returns {string} SVG 字符串
     */
    function _icon(name, size) {
        var box = size || 24;
        var paths = {
            close: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
            prev: '<path d="m15 18-6-6 6-6"/>',
            next: '<path d="m9 18 6-6-6-6"/>'
        };
        return '<svg viewBox="0 0 24 24" width="' + box + '" height="' + box + '" fill="none" ' +
            'stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" ' +
            'aria-hidden="true">' + (paths[name] || '') + '</svg>';
    }
    /* @endregion */

    /* @region DOM 构建与事件绑定 */
    /* ========== DOM 构建 ========== */

    /**
     * 描述：构建浮层骨架（幂等，已存在则直接复用）
     * @returns {Element} 根节点
     */
    function _build() {
        if (_root && document.body.contains(_root)) return _root;
        _injectStyle();

        var root = document.createElement('div');
        root.className = 'iv-root';
        root.setAttribute('role', 'dialog');
        root.setAttribute('aria-modal', 'true');
        root.setAttribute('aria-hidden', 'true');
        root.setAttribute('aria-label', '图片查看器');
        root.setAttribute('data-theme', _theme);
        root.innerHTML = [
            '<header class="iv-head">',
            '<button class="iv-btn" type="button" data-act="close" aria-label="关闭预览">', _icon('close', 22), '</button>',
            '<div class="iv-titles">',
            '<div class="iv-title" data-role="title"></div>',
            '<div class="iv-count" data-role="count" aria-live="polite"></div>',
            '</div>',
            /* 握手操作：橙色“选择”+“整合”放进顶栏，紧邻放大按钮左侧 */
            '<div class="iv-stage-pick">',
            '<button class="iv-merge-btn" type="button" data-act="merge" aria-label="整合当前图片" hidden>整合</button>',
            '<button class="iv-pick-btn" type="button" data-act="pick" aria-label="切换勾选"></button>',
            '</div>',
            '<button class="iv-btn" type="button" data-act="zoom" aria-label="放大预览">',
            '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" ',
            'stroke-width="2" stroke-linecap="round" aria-hidden="true">',
            '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5"/>',
            '<path d="M10.5 7.5v6M7.5 10.5h6"/></svg>',
            '</button>',
            '</header>',
            '<div class="iv-stage" data-role="stage">',
            '<img class="iv-image" data-role="image" alt="" draggable="false">',
            '<div class="iv-spin" data-role="spin" aria-hidden="true"></div>',
            '<div class="iv-error" data-role="error" role="status"></div>',
            '<button class="iv-nav prev" type="button" data-act="prev" aria-label="上一张">', _icon('prev', 24), '</button>',
            '<button class="iv-nav next" type="button" data-act="next" aria-label="下一张">', _icon('next', 24), '</button>',
            '<div class="iv-zoom-chip" data-role="zoomchip" aria-live="polite">100%</div>',
            '</div>',
            /* 底部缩略图条必须是 .iv-root 的直接子项（排在 .iv-stage 之后）：
               .iv-root 是 flex column，这条才会自然贴在屏幕底部；
               若误放进 .iv-stage 内，会被 stage 的 align-items/justify-content:center
               当成 flex 子项放到画面中央（历史上出过这个错）。 */
            '<div class="iv-thumbs" data-role="thumbs" role="listbox" aria-label="图片缩略图"></div>'
        ].join('');

        document.body.appendChild(root);
        _root = root;
        _els = {
            title: root.querySelector('[data-role="title"]'),
            count: root.querySelector('[data-role="count"]'),
            stage: root.querySelector('[data-role="stage"]'),
            image: root.querySelector('[data-role="image"]'),
            spin: root.querySelector('[data-role="spin"]'),
            error: root.querySelector('[data-role="error"]'),
            thumbs: root.querySelector('[data-role="thumbs"]'),
            zoomchip: root.querySelector('[data-role="zoomchip"]'),
            prev: root.querySelector('[data-act="prev"]'),
            next: root.querySelector('[data-act="next"]')
        };
        _bind();
        return root;
    }

    /**
     * 描述：绑定浮层内部事件（点击委托 + 指针手势 + 双击）
     */
    function _bind() {
        _root.addEventListener('click', _handleClick);
        _els.stage.addEventListener('pointerdown', _handlePointerDown);
        _els.stage.addEventListener('pointermove', _handlePointerMove);
        _els.stage.addEventListener('pointerup', _handlePointerUp);
        _els.stage.addEventListener('pointercancel', _handlePointerUp);
        _els.stage.addEventListener('dblclick', _handleDblClick);
        /* 底部缩略图条：手动拖动/惯性/边界回弹（Pointer Events，不用 passive 监听） */
        _els.thumbs.addEventListener('pointerdown', _handleThumbPointerDown);
        _els.thumbs.addEventListener('pointermove', _handleThumbPointerMove);
        _els.thumbs.addEventListener('pointerup', _handleThumbPointerUp);
        _els.thumbs.addEventListener('pointercancel', _handleThumbPointerUp);
    }

    /**
     * 描述：浮层点击事件委托
     * @param {Event} e - 点击事件
     */
    function _handleClick(e) {
        var actEl = e.target.closest ? e.target.closest('[data-act]') : null;
        var dragInFlight = !!(_thumbDrag && (_thumbDrag.moved || _thumbDrag.inertial || _thumbDrag.justDragged));
        if (actEl && dragInFlight) return; // 拖动/惯性中的 click 一律不算勾选
        if (actEl) {
            var act = actEl.getAttribute('data-act');
            if (act === 'close') _close();
            else if (act === 'prev') _prev();
            else if (act === 'next') _next();
            else if (act === 'zoom') _toggleZoom(e);
            else if (act === 'pick') _togglePick(_index);
            else if (act === 'merge') _mergeCurrent();
            return;
        }
        if (dragInFlight) return; // 拖动未落在控件上时也不误选图
        var thumb = e.target.closest ? e.target.closest('[data-index]') : null;
        if (thumb && thumb.parentNode === _els.thumbs) {
            _goTo(parseInt(thumb.getAttribute('data-index'), 10));
        }
    }

    /**
     * 描述：指针按下，记录起点并判定手势模式
     * @param {PointerEvent} e - 指针事件
     */
    function _handlePointerDown(e) {
        if (!_isOpen) return;
        // 导航按钮上的指针交给 click 处理，避免误触翻页
        if (e.target.closest && e.target.closest('[data-act]')) return;
        _pointers[e.pointerId] = { x: e.clientX, y: e.clientY };
        var ids = Object.keys(_pointers);
        if (ids.length === 1) {
            _gesture = {
                mode: 'pending',
                startX: e.clientX,
                startY: e.clientY,
                startTx: _tx,
                startTy: _ty,
                startScale: _scale,
                dist: 0,
                moved: false
            };
        } else if (ids.length === 2) {
            var p1 = _pointers[ids[0]];
            var p2 = _pointers[ids[1]];
            _gesture.mode = 'pinch';
            _gesture.dist = Math.sqrt(Math.pow(p2.x - p1.x, 2) + Math.pow(p2.y - p1.y, 2));
            _gesture.startScale = _scale;
        }
        try { _els.stage.setPointerCapture(e.pointerId); } catch (err) { /* 忽略不支持捕获的环境 */ }
    }

    /**
     * 描述：指针移动，执行平移 / 捏合 / 滑动跟手
     * @param {PointerEvent} e - 指针事件
     */
    function _handlePointerMove(e) {
        if (!_isOpen || !_gesture || !_pointers[e.pointerId]) return;
        _pointers[e.pointerId] = { x: e.clientX, y: e.clientY };
        var ids = Object.keys(_pointers);

        if (ids.length >= 2 && _gesture.mode === 'pinch') {
            var p1 = _pointers[ids[0]];
            var p2 = _pointers[ids[1]];
            var dist = Math.sqrt(Math.pow(p2.x - p1.x, 2) + Math.pow(p2.y - p1.y, 2));
            if (_gesture.dist > 0) {
                var next = _clamp(_gesture.startScale * dist / _gesture.dist, _options.minScale, _options.maxScale);
                _setScale(next, true);
                _zoomMode = Math.abs(_scale - 1) < 0.01 ? 'fit' : 'custom';
            }
            _gesture.moved = true;
            return;
        }

        if (ids.length !== 1) return;
        var dx = e.clientX - _gesture.startX;
        var dy = e.clientY - _gesture.startY;
        if (!_gesture.moved && Math.abs(dx) + Math.abs(dy) > 6) _gesture.moved = true;

        if (_scale > 1.001) {
            // 放大后：拖动平移，边界由 _applyTransform 统一 clamp
            _gesture.mode = 'pan';
            _tx = _gesture.startTx + dx;
            _ty = _gesture.startTy + dy;
            _applyTransform(true);
        } else {
            // 适应屏：水平滑动跟手（带阻尼），抬起后决定是否翻页
            _gesture.mode = 'swipe';
            var damp = Math.abs(dx) > Math.abs(dy) ? dx * 0.42 : 0;
            _els.image.style.transform = 'translate(' + damp + 'px,0) scale(1)';
        }
    }

    /**
     * 描述：指针抬起，结束手势（可能触发翻页或回弹）
     * @param {PointerEvent} e - 指针事件
     */
    function _handlePointerUp(e) {
        if (!_isOpen) return;
        delete _pointers[e.pointerId];
        try { _els.stage.releasePointerCapture(e.pointerId); } catch (err) { /* 忽略 */ }
        var ids = Object.keys(_pointers);
        if (ids.length > 0) {
            // 仍有手指：重置基准，剩余手指继续控制
            if (_gesture) {
                _gesture.startX = _pointers[ids[0]].x;
                _gesture.startY = _pointers[ids[0]].y;
                _gesture.startTx = _tx;
                _gesture.startTy = _ty;
                _gesture.startScale = _scale;
                if (ids.length >= 2) {
                    var a = _pointers[ids[0]];
                    var b = _pointers[ids[1]];
                    _gesture.dist = Math.sqrt(Math.pow(b.x - a.x, 2) + Math.pow(b.y - a.y, 2));
                    _gesture.mode = 'pinch';
                } else {
                    _gesture.mode = 'pan';
                }
            }
            return;
        }
        if (!_gesture) return;
        var g = _gesture;
        _gesture = null;
        if (g.mode === 'swipe' && g.moved) {
            var dx = e.clientX - g.startX;
            var dy = e.clientY - g.startY;
            if (Math.abs(dx) >= _options.swipeThreshold && Math.abs(dx) > Math.abs(dy) * 1.2) {
                // 左滑下一张，右滑上一张；到边界停住
                if (dx < 0) _next();
                else _prev();
                return;
            }
        }
        if (!g.moved && g.mode === 'pending' && Math.abs(_tx - g.startTx) < 2) {
            // 触屏原生 dblclick 在部分 WebView 不可靠，用两次轻触模拟双击
            var now = Date.now();
            var near = Math.abs(e.clientX - _lastTap.x) < 40 && Math.abs(e.clientY - _lastTap.y) < 40;
            if (now - _lastTap.t < 300 && near) {
                _lastTap.t = 0;
                _toggleZoom();
                return;
            }
            _lastTap.t = now;
            _lastTap.x = e.clientX;
            _lastTap.y = e.clientY;
        }
        // 未达阈值：回弹到当前变换
        _applyTransform(false);
    }

    /**
     * 描述：双击切换缩放（1x ↔ doubleScale）
     * @param {Event} e - 双击事件
     */
    function _handleDblClick(e) {
        if (!_isOpen) return;
        if (e.target.closest && e.target.closest('[data-act]')) return;
        _toggleZoom();
    }
    /* @endregion */

    /* @region 图片加载与解码 */
    /* ========== 图片加载 ========== */

    /**
     * 描述：加载并显示当前图片（异步解码，完成淡入，失败占位）
     * @param {number} token - 本次加载令牌
     */
    function _loadImage(token) {
        var src = _sources[_index];
        var img = _els.image;
        // 复用 DOM 节点：仅替换 src 与状态，不重建浮层
        img.classList.remove('ready');
        img.style.transform = '';
        img.alt = _title || ('第 ' + (_index + 1) + ' 张图片');
        _els.error.classList.remove('on');
        _els.spin.classList.add('on');

        if (!src) {
            _showError('图片地址为空');
            return;
        }

        var loader = new Image();
        loader.onload = function () {
            if (token !== _loadToken) return; // 已被更新的请求取代
            _preloads[src] = loader;
            _trimPreloads();
            img.src = src;
            _els.spin.classList.remove('on');
            _applyTransform(false);
            _frame(function () {
                if (token === _loadToken) img.classList.add('ready');
            });
        };
        loader.onerror = function () {
            if (token !== _loadToken) return;
            _showError('图片加载失败');
        };
        loader.src = src;
    }

    /**
     * 描述：显示加载失败占位提示
     * @param {string} msg - 提示文本
     */
    function _showError(msg) {
        _els.spin.classList.remove('on');
        _els.error.textContent = msg;
        _els.error.classList.add('on');
    }

    /**
     * 描述：预加载相邻图片（默认左右各 N 张）
     */
    function _preloadNeighbors() {
        var step = _options.preloadNext || 0;
        var d;
        for (d = -step; d <= step; d++) {
            if (d === 0) continue;
            var i = _index + d;
            if (i < 0 || i >= _sources.length) continue;
            var src = _sources[i];
            if (!src || _preloads[src]) continue;
            var im = new Image();
            im.src = src;
            _preloads[src] = im;
        }
        _trimPreloads();
    }

    /**
     * 描述：限制预加载缓存大小，避免内存无限增长
     */
    function _trimPreloads() {
        var keys = Object.keys(_preloads);
        var limit = 24;
        while (keys.length > limit) {
            delete _preloads[keys.shift()];
        }
    }
    /* @endregion */

    /* @region 缩放与变换 */
    /* ========== 缩放与边界 ========== */

    /**
     * 描述：计算当前图片在 X 方向允许的最大平移量
     * @returns {number} 最大平移（px）
     */
    function _boundX() {
        if (!_els.image || !_els.stage) return 0;
        var w = (_els.image.offsetWidth || 0) * _scale;
        return Math.max(0, (w - _els.stage.clientWidth) / 2);
    }

    /**
     * 描述：计算当前图片在 Y 方向允许的最大平移量
     * @returns {number} 最大平移（px）
     */
    function _boundY() {
        if (!_els.image || !_els.stage) return 0;
        var h = (_els.image.offsetHeight || 0) * _scale;
        return Math.max(0, (h - _els.stage.clientHeight) / 2);
    }

    /**
     * 描述：应用当前变换到图片
     * @param {boolean} dragging - 拖拽中关闭 transform 过渡以保证跟手
     */
    function _applyTransform(dragging) {
        var img = _els.image;
        if (!img) return;
        _tx = _clamp(_tx, -_boundX(), _boundX());
        _ty = _clamp(_ty, -_boundY(), _boundY());
        if (dragging) img.classList.add('dragging');
        else img.classList.remove('dragging');
        img.style.transform = 'translate(' + _tx + 'px,' + _ty + 'px) scale(' + _scale + ')';
    }

    /**
     * 描述：设置缩放倍率并同步边界
     * @param {number} value - 目标倍率
     * @param {boolean} dragging - 是否处于拖拽中
     */
    function _setScale(value, dragging) {
        var prev = _scale;
        _scale = _clamp(value, _options.minScale, _options.maxScale);
        if (Math.abs(_scale - prev) < 0.0001) return;
        _applyTransform(dragging);
        _syncZoomButton();
    }

    function _thumbMaxScroll() {
        return Math.max(0, _els.thumbs.scrollWidth - _els.thumbs.clientWidth);
    }

    /**
     * 描述：收紧缩略图水平滚动位置；超出可滚区间时返回越界量供回弹动画使用
     * @param {number} value - 期望的 scrollLeft
     * @returns {number} 越界量（正数表示超过右界，负数表示超过左界）
     */
    function _clampThumbScroll(value) {
        var max = _thumbMaxScroll();
        var target = _clamp(value, 0, max);
        _els.thumbs.scrollLeft = target;
        return value - target;
    }

    /**
     * 描述：用 requestAnimationFrame 做惯性滑动与边界阻尼回弹
     * @param {number} velocity - 松手速度（px/帧，正值向右拖）
     */
    function _startThumbInertia(velocity) {
        var v = velocity;
        var step = function () {
            if (!_thumbDrag || !_thumbDrag.inertial) return;
            var cur = _els.thumbs.scrollLeft;
            var next = cur - v;
            var over = _clampThumbScroll(next);
            if (over !== 0) {
                // 边界：越界量越大阻尼越强，快速收敛回 0
                v *= 0.35;
                if (Math.abs(over) < 0.6) {
                    _clampThumbScroll(over > 0 ? _thumbMaxScroll() : 0);
                    _endThumbDrag();
                    return;
                }
            }
            v *= 0.93;
            if (Math.abs(v) < 0.25 && over === 0) {
                _endThumbDrag();
                return;
            }
            _thumbDrag.raf = _frame(step);
        };
        step();
    }

    /**
     * 描述：缩略图按下，记录起点；不调用 preventDefault，保留原生 overflow 滚动兜底
     * @param {PointerEvent} e - 指针事件
     */
    function _handleThumbPointerDown(e) {
        if (!_isOpen || (e.pointerType === 'mouse' && e.button !== 0)) return;
        if (_thumbDrag && _thumbDrag.raf) _frame(null, _thumbDrag.raf);
        var el = _els.thumbs;
        _thumbDrag = {
            id: e.pointerId,
            x: e.clientX,
            y: e.clientY,
            at: Date.now(),
            base: el.scrollLeft,
            velocity: 0,
            moved: false,
            inertial: false,
            justDragged: false,
            raf: 0
        };
        el.classList.remove('dragging');
        try { el.setPointerCapture(e.pointerId); } catch (err) { /* 忽略不支持捕获的环境 */ }
    }

    /**
     * 描述：缩略图拖动，位移超过 8px 认定为拖动（与点击勾选区分）
     * @param {PointerEvent} e - 指针事件
     */
    function _handleThumbPointerMove(e) {
        if (!_thumbDrag || _thumbDrag.id !== e.pointerId || _thumbDrag.inertial) return;
        var dx = e.clientX - _thumbDrag.x;
        var dy = e.clientY - _thumbDrag.y;
        if (!_thumbDrag.moved && Math.abs(dx) >= 8 && Math.abs(dx) > Math.abs(dy)) {
            _thumbDrag.moved = true;
            _els.thumbs.classList.add('dragging');
        }
        if (!_thumbDrag.moved) return;
        var now = Date.now();
        var dt = Math.max(1, now - _thumbDrag.at);
        var raw = _thumbDrag.velocity;
        var instant = (dx - (_thumbDrag.lastX === undefined ? 0 : _thumbDrag.lastX - _thumbDrag.x)) / dt * 16;
        _thumbDrag.velocity = raw * 0.6 + instant * 0.4;
        _thumbDrag.at = now;
        _thumbDrag.lastX = e.clientX;
        var target = _thumbDrag.base - dx;
        var max = _thumbMaxScroll();
        // 拖到两端时按 0.35 阻尼，给出可感知但不过冲的回弹手感
        if (target < 0) target = target * 0.35;
        else if (target > max) target = max + (target - max) * 0.35;
        _els.thumbs.scrollLeft = target;
    }

    /**
     * 描述：缩略图抬手/取消；结束捕获，按速度进入惯性，无位移时保留点击行为
     * @param {PointerEvent} e - 指针事件
     */
    function _handleThumbPointerUp(e) {
        if (!_thumbDrag || _thumbDrag.id !== e.pointerId) return;
        var drag = _thumbDrag;
        /* justDragged 在本次 click 派发期间保持 true，派发后清除；
           inertial 保留到惯性结束，避免惯性途中的伪点击 */
        var moved = drag.moved;
        drag.moved = false;
        drag.justDragged = moved;
        try { _els.thumbs.releasePointerCapture(e.pointerId); } catch (err) { /* 忽略 */ }
        _els.thumbs.classList.remove('dragging');
        global.setTimeout(function () {
            if (_thumbDrag === drag) drag.justDragged = false;
        }, 0);
        if (!moved || e.type === 'pointercancel') {
            if (drag.raf) cancelAnimationFrame(drag.raf);
            if (_thumbDrag === drag) _thumbDrag = null;
            return;
        }
        drag.inertial = true;
        if (Math.abs(drag.velocity) > 0.4) _startThumbInertia(drag.velocity);
        else if (_thumbDrag === drag) {
            drag.inertial = false;
            global.setTimeout(function () {
                if (_thumbDrag === drag) _thumbDrag = null;
            }, 60);
        }
    }

    /** 描述：清理缩略图拖动状态（取消/重置时） */
    function _endThumbDrag() {
        if (_thumbDrag && _thumbDrag.raf) cancelAnimationFrame(_thumbDrag.raf);
        _thumbDrag = null;
        _els.thumbs.classList.remove('dragging');
    }

    /**
     * 描述：切换缩放（1x / doubleScale / 100% 原图像素循环）
     * @param {Event} [e] - zoom 按钮点击事件，用于以点击处为缩放锚点
     */
    function _naturalScale() {
        var img = _els.image;
        var stage = _els.stage;
        var w = img && img.naturalWidth;
        var h = img && img.naturalHeight;
        if (!w || !h || !stage) return 0; // 原图尚未解码：本轮按放大档处理，不谎称 100%
        /* 100% 以“1 原图像素 = 1 CSS 像素”为准；stage 尺寸为布局像素，
           若 WebView 存在 devicePixelRatio 缩放，image 的 offsetWidth 会反映 CSS 像素 */
        return _clamp(Math.max(w, h) / Math.max(1, Math.max(stage.clientWidth, stage.clientHeight)), 1, _options.maxScale);
    }

    function _toggleZoom(e) {
        // 500ms 内只切换一次，避免原生 dblclick 与模拟双触叠加导致来回跳
        var now = Date.now();
        if (now - _lastToggleAt < 500) return;
        _lastToggleAt = now;
        var target = _zoomMode === 'fit' ? 'actual' : 'fit';
        _zoomMode = target;
        if (target === 'fit') {
            _scale = 1;
            _tx = 0;
            _ty = 0;
        } else {
            var natural = _naturalScale();
            /* 原图尚未解码：退化为放大档，不谎称 100% 原图 */
            if (!natural) {
                _zoomMode = 'double';
                _scale = _options.doubleScale;
            } else {
                _scale = natural;
            }
            _tx = 0;
            _ty = 0;
        }
        _applyTransform(false);
        _syncZoomButton();
    }

    /** 描述：握手模式下把当前图片交给宿主的“整合”回调（未配置则按钮自动隐藏） */
    function _mergeCurrent() {
        if (!_root || !_root.classList.contains('handshake') || typeof _onMerge !== 'function') return;
        var path = _paths[_index];
        if (!path) return;
        try { _onMerge(path, _index); } catch (err) { /* 忽略宿主回调异常 */ }
    }
    /* @endregion */

    /* @region 导航与渲染同步 */
    /* ========== 导航与界面同步 ========== */

    /**
     * 描述：重置当前图片的缩放与平移
     */
    function _resetView() {
        _scale = 1;
        _zoomMode = 'fit';
        _tx = 0;
        _ty = 0;
        _syncZoomButton();
    }

    /**
     * 描述：刷新标题、计数、导航按钮与缩略图选中态
     */
    function _syncUI() {
        var total = _sources.length;
        var thumbs;
        var i;
        _els.title.textContent = _title || '图片查看器';
        _els.count.textContent = total ? ((_index + 1) + ' / ' + total) : '0 / 0';
        if (_root.classList.contains('handshake')) {
            var pickBtn = _root.querySelector('[data-act="pick"]');
            if (pickBtn) {
                var curPath = _paths[_index];
                var checked = !!(curPath && _selected[curPath]);
                pickBtn.textContent = checked ? '✓ 已选' : '+ 选择';
                pickBtn.setAttribute('aria-pressed', checked ? 'true' : 'false');
            }
            var mergeBtn = _root.querySelector('[data-act="merge"]');
            if (mergeBtn) mergeBtn.hidden = typeof _onMerge !== 'function';
        }
        _els.prev.disabled = !_options.loop && _index <= 0;
        _els.next.disabled = !_options.loop && _index >= total - 1;
        thumbs = _els.thumbs.querySelectorAll('[data-index]');
        for (i = 0; i < thumbs.length; i++) {
            var on = parseInt(thumbs[i].getAttribute('data-index'), 10) === _index;
            if (on) {
                thumbs[i].classList.add('on');
                thumbs[i].setAttribute('aria-current', 'true');
            } else {
                thumbs[i].classList.remove('on');
                thumbs[i].removeAttribute('aria-current');
            }
        }
    }

    /**
     * 描述：构建底部缩略图条（仅在图片数 >= thumbsAt 时显示）
     */
    function _renderThumbs() {
        var total = _sources.length;
        var html = [];
        var i;
        if (total < _options.thumbsAt) {
            _root.classList.remove('with-thumbs');
            _els.thumbs.innerHTML = '';
            return;
        }
        _root.classList.add('with-thumbs');
        for (i = 0; i < total; i++) {
            /* 握手模式复用选择器已生成的 240px 缩略图，避免缩略图条一次性解码上千张原图 */
            var thumbSrc = _root.classList.contains('handshake') && _thumbs[i] ? _thumbs[i] : _sources[i];
            var path = _paths[i];
            var sel = path && _selected[path];
            html.push('<button class="iv-thumb' + (sel ? ' sel' : '') + '" type="button" role="option" data-index="' + i + '" ' +
                'aria-label="第 ' + (i + 1) + ' 张" title="第 ' + (i + 1) + ' 张">' +
                '<img src="' + _esc(thumbSrc) + '" alt="" loading="lazy" decoding="async" draggable="false">' +
                '</button>');
        }
        _els.thumbs.innerHTML = html.join('');
    }

    /**
     * 描述：滚动缩略图条，使当前项水平居中
     * 说明：不依赖 scrollIntoView——它在「容器刚结束拖动（scrollLeft 刚被赋值）」
     * 或「容器带 padding」时定位不准，且会把整个页面卷动。这里直接按几何算
     * 目标 scrollLeft = 项左边 - (容器可视宽 - 项宽) / 2，再夹到可滚区间。
     */
    function _scrollThumbIntoView() {
        var bar = _els.thumbs;
        if (!bar) return;
        var cur = bar.querySelector('[data-index="' + _index + '"].on');
        if (!cur) return;
        var max = _thumbMaxScroll();
        if (max <= 0) {
            bar.scrollLeft = 0;
            return;
        }
        var target = cur.offsetLeft - (bar.clientWidth - cur.offsetWidth) / 2;
        target = _clamp(target, 0, max);
        if (typeof bar.scrollTo === 'function') {
            try { bar.scrollTo({ left: target, behavior: 'smooth' }); return; } catch (err) { /* 忽略 */ }
        }
        bar.scrollLeft = target;
    }

    /**
     * 描述：同步缩放按钮的无障碍标签
     */
    function _syncZoomButton() {
        var btn = _root && _root.querySelector('[data-act="zoom"]');
        var chip = _els.zoomchip || (_root && _root.querySelector('[data-role="zoomchip"]'));
        var label = _zoomMode === 'fit' ? '放大' : (_zoomMode === 'custom' ? '适应屏幕' : '恢复适应屏幕');
        if (btn) {
            btn.setAttribute('aria-label', label);
            btn.title = label + '（当前 ' + Math.round(_scale * 100) + '%）';
        }
        if (chip) chip.textContent = Math.round(_scale * 100) + '%  ' +
            (_zoomMode === 'fit' ? '适应' : (_zoomMode === 'actual' ? '原图' : (_zoomMode === 'custom' ? '手势' : (_zoomMode === 'double' ? '放大' : '适应'))));
    }

    /**
     * 描述：握手模式下切换当前图片的勾选状态，并回调图片选择器
     * @param {number} index - 图片索引
     */
    function _togglePick(index) {
        if (!_root || !_root.classList.contains('handshake') || !_onToggle) return;
        var path = _paths[index];
        if (!path) return;
        var next = !!_onToggle(path);
        _selected[path] = next;
        _renderThumbs();
        _syncUI();
        _scrollThumbIntoView();
    }

    /**
     * 描述：向 BaiyunStudio 注册中心发布预览控制器，供图片选择器自动握手
     */
    function _registerHandshake() {
        if (_handshakeRegistered || !global.BaiyunStudio) return;
        var registry = global.BaiyunStudio.registry || (global.BaiyunStudio.registry = {});
        var controller = {
            name: 'ImageViewerPreview',
            open: function (context, options) {
                if (!context || !context.paths || !context.paths.length) return;
                var opt = options || {};
                _thumbs = Array.isArray(opt.thumbs) ? opt.thumbs.slice() : [];
                /* _sources 需要 file:// 地址供 <img> 加载；_paths 保留原始路径供勾选回调回写选择器 */
                _paths = context.paths.map(function (p) {
                    return String(p).indexOf('file://') === 0 ? String(p).slice(7) : String(p);
                });
                _titles = Array.isArray(context.titles) ? context.titles.slice() : [];
                _selected = {};
                var sel = Array.isArray(opt.selected) ? opt.selected : [];
                for (var i = 0; i < sel.length; i++) {
                    var p = sel[i].indexOf('file://') === 0 ? sel[i].slice(7) : sel[i];
                    _selected[p] = true;
                }
                _onToggle = typeof opt.onToggle === 'function' ? opt.onToggle : null;
                _onClose = typeof opt.onClose === 'function' ? opt.onClose : null;
                _onMerge = typeof opt.onMerge === 'function' ? opt.onMerge : null;
                /* 先标记握手态再 open：IV.open 内部会渲染缩略图与同步 UI,
                   若标记落后一步,预览页首屏的勾选按钮和角标不会显示 */
                if (_root) _root.classList.add('handshake');
                IV.open({
                    sources: context.paths.slice(),
                    index: context.index || 0,
                    title: opt.title || context.title || ''
                });
                if (_root) _root.classList.add('handshake');
                _renderThumbs();
                _syncUI();
            },
            close: function () { IV.close(); },
            isOpen: function () { return IV.isOpen(); },
            bindPicker: function (handle) {
                if (!handle || typeof handle.setController !== 'function') return;
                handle.setController(controller);
            }
        };
        _handshakeRegistered = true;
        registry.ImageViewerPreview = controller;
        /* 选择器先加载时已留下握手对象，立即回填控制器 */
        var picker = registry.AlbumPickerPreview;
        if (picker && typeof picker.setController === 'function') {
            try { picker.setController(controller); } catch (e) { /* 忽略 */ }
        }
    }

    /**
     * 描述：切换到指定索引
     * @param {number} index - 目标索引
     */
    function _goTo(index) {
        if (!_sources.length) return;
        var i = _clamp(index, 0, _sources.length - 1);
        /* 点了当前正在看的那一张：不重复加载，但仍要把缩略图条滚回居中
           （手动拖动过列表之后，点击当前项必须恢复居中，这是用户明确要求的行为） */
        if (i === _index) {
            _scrollThumbIntoView();
            return;
        }
        _index = i;
        _resetView();
        _loadToken++;
        _loadImage(_loadToken);
        _syncUI();
        _preloadNeighbors();
        _scrollThumbIntoView();
    }

    /**
     * 描述：上一张（到边界停住）
     */
    function _prev() {
        if (!_sources.length) return;
        if (_index <= 0) {
            if (!_options.loop) return;
            _goTo(_sources.length - 1);
        } else {
            _goTo(_index - 1);
        }
    }

    /**
     * 描述：下一张（到边界停住）
     */
    function _next() {
        if (!_sources.length) return;
        if (_index >= _sources.length - 1) {
            if (!_options.loop) return;
            _goTo(0);
        } else {
            _goTo(_index + 1);
        }
    }
    /* @endregion */

    /* @region 主题与生命周期 */
    /* ========== 主题与生命周期 ========== */

    /**
     * 描述：应用主题到浮层根节点
     */
    function _applyTheme() {
        _theme = _resolveTheme();
        if (_root) _root.setAttribute('data-theme', _theme);
    }

    /**
     * 描述：文档级键盘导航（打开期间生效）
     * @param {KeyboardEvent} e - 键盘事件
     */
    function _handleKey(e) {
        if (!_isOpen) return;
        var key = e.key;
        if (key === 'Escape') {
            e.preventDefault();
            _close();
        } else if (key === 'ArrowLeft') {
            e.preventDefault();
            _prev();
        } else if (key === 'ArrowRight') {
            e.preventDefault();
            _next();
        } else if (key === 'Home') {
            e.preventDefault();
            _goTo(0);
        } else if (key === 'End') {
            e.preventDefault();
            _goTo(_sources.length - 1);
        } else if (key === 'Enter' && !(e.target && e.target.tagName === 'BUTTON')) {
            e.preventDefault();
            _toggleZoom();
        }
    }

    /**
     * 描述：窗口尺寸变化时重新约束平移边界
     */
    function _handleResize() {
        if (!_isOpen) return;
        _applyTransform(false);
    }

    /**
     * 描述：规范化 open 的输入，得到 sources / index / title / 局部配置
     * @param {*} input - 用户传入的单张、列表或配置对象
     * @param {*} indexOrOptions - 索引或额外配置
     * @returns {Object} 规范化结果
     */
    function _normalizeInput(input, indexOrOptions) {
        var localOptions = null;
        var srcList = null;
        var startIndex = 0;
        var title = '';
        var sources = [];
        var i;

        if (typeof input === 'string') {
            srcList = [input];
        } else if (Array.isArray(input)) {
            srcList = input;
        } else if (input && typeof input === 'object') {
            if (input.src != null) srcList = [input.src];
            else if (input.sources != null) srcList = input.sources;
            else if (input.list != null) srcList = input.list;
            if (input.index != null) startIndex = input.index;
            if (input.title != null) title = input.title;
            localOptions = input;
        }

        if (typeof indexOrOptions === 'number') {
            startIndex = indexOrOptions;
        } else if (indexOrOptions && typeof indexOrOptions === 'object') {
            localOptions = indexOrOptions;
            if (indexOrOptions.index != null) startIndex = indexOrOptions.index;
            if (indexOrOptions.title != null) title = indexOrOptions.title;
        }

        // 逐项规范化：允许字符串或 {src,title} 对象
        if (srcList) {
            for (i = 0; i < srcList.length; i++) {
                var item = srcList[i];
                var s = typeof item === 'string' ? item : (item && item.src);
                if (typeof s === 'string' && s) sources.push(s);
            }
        }
        return {
            sources: sources,
            index: startIndex,
            title: title,
            options: localOptions
        };
    }

    /**
     * 描述：关闭预览（保留 DOM 以便下次复用）
     */
    function _close() {
        if (!_isOpen) return;
        _isOpen = false;
        _clearTimers();
        _gesture = null;
        _pointers = {};
        _endThumbDrag();
        _lastTap.t = 0;
        if (_els.image) {
            _els.image.classList.remove('ready');
            _els.image.classList.remove('dragging');
            _els.image.style.transform = '';
        }
        if (_els.spin) _els.spin.classList.remove('on');
        if (_els.error) _els.error.classList.remove('on');
        if (_root) {
            _root.classList.remove('open');
            _root.setAttribute('aria-hidden', 'true');
        }
        document.body.classList.remove('iv-open');
        if (_root) _root.classList.remove('handshake');
        if (_onClose) {
            try { _onClose(); } catch (err) { /* 忽略 */ }
            _onClose = null;
        }
        _onToggle = null;
        _onMerge = null;
        if (_keyHandler) {
            document.removeEventListener('keydown', _keyHandler);
            _keyHandler = null;
        }
        if (_resizeHandler) {
            global.removeEventListener('resize', _resizeHandler);
            _resizeHandler = null;
        }
        // 归还打开前的焦点
        if (_lastFocus && typeof _lastFocus.focus === 'function') {
            try { _lastFocus.focus(); } catch (err) { /* 忽略 */ }
        }
        _lastFocus = null;
    }
    /* @endregion */

    /* @region 插件对象与对外接口 */
    /* ========== 插件对象 ========== */

    /**
     * 插件主体：所有对外能力均挂在此对象上
     */
    var IV = {
        /**
         * 初始化插件（幂等）
         * @param {Object} options - 自定义配置
         * @returns {Object} 插件实例
         */
        init: function (options) {
            _options = _merge(DEFAULTS, options);
            _applyTheme();
            if (_inited) return this;
            _inited = true;
            _registerHandshake();
            _injectStyle();
            _build();
            return this;
        },

        /**
         * 运行时更新配置
         * @param {Object} options - 新配置
         * @returns {Object} 插件实例
         */
        update: function (options) {
            _options = _merge(_options, options);
            _applyTheme();
            if (_isOpen) {
                _renderThumbs();
                _syncUI();
            }
            return this;
        },

        /**
         * 销毁插件：关闭预览、移除 DOM 与样式、解绑事件与定时器
         */
        destroy: function () {
            _close();
            _clearTimers();
            if (_root && _root.parentNode) _root.parentNode.removeChild(_root);
            _root = null;
            _els = {};
            _sources = [];
            _index = 0;
            _title = '';
            _preloads = {};
            _pointers = {};
            _gesture = null;
            _lastTap.t = 0;
            _thumbs = [];
            _titles = [];
            _paths = [];
            _selected = {};
            _onToggle = null;
            _onClose = null;
            var style = document.getElementById(STYLE_ID);
            if (style && style.parentNode) style.parentNode.removeChild(style);
            _inited = false;
        },

        /**
         * 获取版本号
         * @returns {string} 语义化版本号
         */
        getVersion: function () {
            return VERSION;
        },

        /**
         * 是否已初始化
         * @returns {boolean} 初始化状态
         */
        isInitialized: function () {
            return _inited;
        },

        /**
         * 打开图片预览
         * @param {*} input - 单张地址 / 地址数组 / {src,sources,index,title} 配置对象
         * @param {number|Object} indexOrOptions - 起始索引或额外配置
         * @returns {Object} 插件实例
         */
        open: function (input, indexOrOptions) {
            var parsed = _normalizeInput(input, indexOrOptions);
            var keys = ['loop', 'minScale', 'maxScale', 'doubleScale', 'swipeThreshold', 'thumbsAt', 'preloadNext', 'theme'];
            var picked = {};
            var k;
            // 允许 open 时临时覆盖部分配置
            if (parsed.options) {
                for (k = 0; k < keys.length; k++) {
                    if (parsed.options[keys[k]] != null) picked[keys[k]] = parsed.options[keys[k]];
                }
                _options = _merge(_options, picked);
            }
            if (!parsed.sources.length) {
                _toast('没有可预览的图片');
                return this;
            }
            this.init(_options);
            _applyTheme();
            if (_isOpen) _close();

            _sources = parsed.sources;
            _index = _clamp(parsed.index, 0, _sources.length - 1);
            _title = parsed.title || '';
            _resetView();
            _build();

            // 记录打开前焦点，便于关闭后归还
            _lastFocus = document.activeElement || null;
            _root.setAttribute('data-theme', _theme);
            _root.classList.add('open');
            _root.setAttribute('aria-hidden', 'false');
            document.body.classList.add('iv-open');
            _isOpen = true;

            _renderThumbs();
            _loadToken++;
            _loadImage(_loadToken);
            _syncUI();
            _preloadNeighbors();

            if (!_keyHandler) {
                _keyHandler = _handleKey;
                document.addEventListener('keydown', _keyHandler);
            }
            if (!_resizeHandler) {
                _resizeHandler = _handleResize;
                global.addEventListener('resize', _resizeHandler);
            }
            _frame(function () {
                var closeBtn = _root && _root.querySelector('[data-act="close"]');
                if (closeBtn && typeof closeBtn.focus === 'function') closeBtn.focus();
            });
            return this;
        },

        /**
         * 关闭预览（返回 this）
         * @returns {Object} 插件实例
         */
        close: function () {
            _close();
            return this;
        },

        /**
         * 关闭并返回是否处理（供返回键链调用）
         * @returns {boolean} true 表示本次预览已处理并返回
         */
        cancel: function () {
            if (!_isOpen) return false;
            _close();
            return true;
        },

        /**
         * 当前是否处于打开状态
         * @returns {boolean} 打开状态
         */
        isOpen: function () {
            return _isOpen;
        },

        /**
         * 上一张
         * @returns {Object} 插件实例
         */
        prev: function () {
            _prev();
            return this;
        },

        /**
         * 下一张
         * @returns {Object} 插件实例
         */
        next: function () {
            _next();
            return this;
        },

        /**
         * 跳转到指定索引
         * @param {number} index - 目标索引
         * @returns {Object} 插件实例
         */
        goTo: function (index) {
            _goTo(index);
            return this;
        }
    };

    /* ========== 挂载至全局命名空间 ========== */
    global.BaiyunStudio.ImageViewer = IV;
    // 加载即握手：不依赖 ImageViewer.open/init，用户点开选择器时已可被发现
    _registerHandshake();

    /* @endregion */
})(window);
