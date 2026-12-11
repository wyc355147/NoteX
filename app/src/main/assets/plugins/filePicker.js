/*
 * @file       plugins/filePicker.js
 * @description 通用文件选择器，UI 对齐相册选择器并深度适配文件场景；标题区只保留单行标题，
 *             目录内搜索递归覆盖子目录，快捷路径按「应用/存储/常用」语义分组
 * @version     2.1.0
 *
 * ============================================================
 *  BaiyunStudio 全局统一插件
 * ============================================================
 *
 * 【插件名称】文件选择器
 * 【功能概述】基于 WebApp 私有文件接口实现的通用文件选择器。支持从指定默认目录
 *             进入、逐级浏览子目录、按扩展名（含语义预设）与自定义函数过滤、
 *             单选/多选文件与目录选择；支持「全局检录」（递归检索并只显示确实
 *             含符合要求文件的目录）、关键词搜索、粘贴路径直接跳转。
 *             UI 采用 MD3 风格并由插件内部注入样式，不依赖任何外部资源；
 *             确认按钮位于顶栏右上（与相册选择器「完成」同位置），
 *             移动端与 ≥900px 平板（侧栏）双形态自适应。
 * 【引入方式】<script src="plugins/filePicker.js"></script>
 *
 * 【快速使用】
 *   // 示例 1：选择 Markdown 或 TXT 笔记文件（返回绝对路径数组）
 *   BaiyunStudio.FilePicker.open({
 *       defaultDir: '/storage/emulated/0/Documents',
 *       extensions: ['.md', '.markdown', '.txt'],
 *       title: '导入笔记'
 *   }).then(function (files) { console.log(files); });
 *
 *   // 示例 2：自定义过滤函数 + 多选
 *   BaiyunStudio.FilePicker.open({
 *       multiple: true,
 *       filter: function (entry) { return entry.size < 1024 * 1024; }
 *   }).then(function (files) { console.log(files.length); });
 *
 *   // 示例 3：读取选中文件文本（base64 解码由插件完成）
 *   BaiyunStudio.FilePicker.readText('/storage/emulated/0/a.md')
 *       .then(function (text) { console.log(text); });
 *
 *   // 示例 4：全局检录 + 通用文本格式（只显示确实含文本文件的目录）
 *   BaiyunStudio.FilePicker.open({
 *       scope: 'global',
 *       extensions: 'text',
 *       title: '导入笔记'
 *   });
 *
 *   // 示例 5：独立使用检录/搜索/跳转（不打开面板）
 *   BaiyunStudio.FilePicker.scan('/storage/emulated/0/', { extensions: '.nox' })
 *       .then(function (res) { console.log(res.files, res.dirs); });
 *   BaiyunStudio.FilePicker.search('日记', { scope: 'global' });
 *   BaiyunStudio.FilePicker.jumpTo('/storage/emulated/0/Download/');
 *
 * 【暴露 API】
 *   - init(options)              初始化插件（幂等，返回 this）
 *   - destroy()                  销毁：移除 DOM、样式、事件与回调
 *   - update(options)            运行时更新配置
 *   - getVersion()               获取版本号
 *   - isInitialized()            是否已初始化
 *   - isSupported()              当前环境是否可用
 *   - open(options?)             打开文件选择器，返回 Promise<文件条目数组>
 *   - close()                    关闭当前选择器（按取消处理）
 *   - setDefaultDir(path)        设置默认进入目录
 *   - readFile(path)             读取文件，返回 Promise<base64 字符串>
 *   - readText(path)             读取文本文件，返回 Promise<字符串>
 *   - scan(rootDir?, options?)   全局检录：递归找出符合要求的文件，返回
 *                                Promise<{root,files,dirs,dirHits,truncated,scannedDirs}>
 *   - search(keyword, options?)  关键词检索（2.1.0 起递归覆盖子目录），返回
 *                                Promise<{keyword,scope,hits,total,truncated}>；
 *                                hits 中目录条目带 isDir:true 与 hit（命中数）
 *   - jumpTo(path)               路径跳转，返回 Promise<{ok,isDir,path,error?}>
 *   - PRESETS                    扩展名预设表（text/note/image/audio/video/document）
 *   - getState()                 只读状态快照（当前目录、作用域、检录统计、已选路径）
 *
 * 【依赖说明】
 *   - 无外部依赖。
 *   - 私有接口（均做存在性检测与 try-catch 保护，缺失时降级为浏览器 input）：
 *     webapp.listfile / webapp.gainfile / webapp.gainsize / webapp.stayfile /
 *     webapp.getdira / webapp.getdirb / webapp.getdirc /
 *     webapp.bestow / webapp.rights / webapp.toast
 *
 * 【兼容性】
 *   - 现代浏览器 / WebApp WebView / Android 5.0+
 *   - 无 webapp 目录接口时：open() 使用隐藏 input[type=file] 降级，
 *     返回条目的 path 为空字符串并附带 file 对象，调用方需按 FileReader 处理。
 *
 * 【变更记录】
 *   1.0.0 首版：目录浏览、扩展名/自定义过滤、多选、默认目录、文本读取与降级通道。
 *   1.1.0 修复目录被 filter 误滤（目录始终可见可导航，filter/extensions 仅约束文件）；
 *         目录不可读时不再静默降级为 input，改为面板内错误态并给出「使用系统文件选择器」；
 *         新增 pickNative()，降级链优先走原生 webapp.pickfile；isSupported 兼容 stayfile。
 *   1.2.0 UI 全面对齐相册选择器：顶栏 38px 关闭/38px 完成按钮、38px 图标行、
 *         11-12px 圆角阶梯、.18s/.16s/.2s cubic-bezier(.2,0,0,1) 动效，
 *         令牌统一为 --surface/--ink/--ink2/--line/--bg2/--accent/--font-b/--sat；
 *         ≥900px 采用侧栏（常用目录/快捷入口）+ 主区，窄屏为底部抽屉+文件夹按钮，
 *         选中态使用与相册同源的 12% 强调色 + inset 2px 强调描边 + 20px 圆形徽标；
 *         文件场景深度适配：路径栏、体积、扩展名、目录进入箭头、错误态与重试/原生出口。
 *   2.0.0 信息架构按用户实测反馈重做：确认按钮上移到顶栏右上（与相册「完成」同位置，
 *         修「选好文件却找不到确认按钮」）；删除底部切换目录栏与整块占位工具行
 *         （修「底部切换目录没用且挡视野」）；工具条改为路径按钮 + 上级/搜索/帮助，
 *         搜索与粘贴路径改为按需展开的输入区；新增 scope:'global' 全局检录
 *         （BFS + 时间预算/数量上限，只保留含命中文件的目录及其祖先链）、
 *         关键词搜索（面板内 + API）、粘贴路径跳转（面板内 + API）、
 *         extensions 支持 'text'/'note' 等语义预设（通用文本格式不再只有 md/txt）、
 *         帮助「?」弹层（解释为什么有些文件夹不显示，文案可由 hint 覆盖）、
 *         row 高度 38→44px、安全区统一 env() 兜底、新增 scan/search/jumpTo/PRESETS/getState。
 *   2.1.0 按用户实测反馈收敛顶栏与检索能力：删除标题下方的简介小字（DOM 节点、
 *         字段、拼接逻辑、样式规则一并移除，顶栏回归「关闭 / 标题 / 确认」三段式）；
 *         目录内搜索改为递归覆盖当前目录及全部子目录（复用检录引擎并按
 *         「根目录 + 过滤条件」缓存，命中结果的副行标注父目录相对当前目录的位置，
 *         命中的子目录行带该目录命中数）；快捷路径重做为「应用 / 存储 / 常用」三组
 *         语义分组（只列 listfile 探测确实可读的目录、全局去重、带命中计数，
 *         桌面侧栏与移动抽屉共用同一份数据源），并补上窄屏顶栏目录入口
 *         （2.0.0 的 _openSheet 无任何调用点，移动端根本没有快捷路径入口）；
 *         修切换快捷目录时清空跨目录已选、Escape/返回键越过弹层、检录截断提示
 *         无处显示等体验问题，补加载态/空态文案、焦点管理与完整文件名提示。
 *
 * ============================================================
 */
(function (global) {
    'use strict';

    global.BaiyunStudio = global.BaiyunStudio || {};

    /* ========== 常量与默认配置 ========== */

    /** 插件版本号 */
    var VERSION = '2.1.0';
    /** 动态样式 id */
    var STYLE_ID = 'byc-file-picker-style';
    /** 浮层根节点 id */
    var ROOT_ID = 'bycFilePicker';
    /** 单次最多计算大小的条目数，避免大目录卡顿 */
    var MAX_SIZE_PROBES = 300;
    /** 默认每页最多渲染条目，超出时提示收窄目录 */
    var MAX_RENDER = 600;
    /** 全局检录的时间预算（毫秒）：超时即返回已完成部分并标记 truncated */
    var SCAN_TIME_BUDGET = 4000;

    /**
     * 扩展名预设：调用方可以直接写 'text' 这样的预设名，
     * 也可以传自己的数组；预设只是常见集合，不限制调用方能力。
     */
    var EXT_PRESETS = {
        /* 通用文本格式：只要宿主能当文本读出来，就应当能导入 */
        text: ['.txt', '.text', '.md', '.markdown', '.mdown', '.mkd', '.mdx', '.log', '.json', '.jsonl',
            '.csv', '.tsv', '.ini', '.cfg', '.conf', '.properties', '.yaml', '.yml', '.toml', '.xml',
            '.html', '.htm', '.css', '.scss', '.less', '.js', '.mjs', '.cjs', '.ts', '.jsx', '.tsx',
            '.py', '.rb', '.java', '.kt', '.kts', '.c', '.h', '.cc', '.cpp', '.hpp', '.cs', '.go',
            '.rs', '.php', '.swift', '.m', '.mm', '.sql', '.sh', '.bash', '.zsh', '.bat', '.cmd',
            '.ps1', '.rtf', '.srt', '.vtt', '.ass', '.tex', '.org', '.adoc', '.rst', '.gql', '.graphql'],
        /* 笔记：比 text 更窄，用于「导入笔记」这类语义明确的入口 */
        note: ['.md', '.markdown', '.mdown', '.mkd', '.txt', '.text', '.rtf'],
        image: ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp', '.svg', '.heic', '.heif', '.avif'],
        audio: ['.mp3', '.wav', '.flac', '.m4a', '.ogg', '.aac', '.opus'],
        video: ['.mp4', '.mkv', '.mov', '.webm', '.avi', '.m4v'],
        document: ['.pdf', '.doc', '.docx', '.odt', '.xls', '.xlsx', '.ods', '.ppt', '.pptx', '.odp', '.epub'],
        archive: ['.zip', '.rar', '.7z', '.tar', '.gz', '.tgz', '.bz2', '.xz']
    };

    /** 默认配置（init / update / open 均可覆盖） */
    var DEFAULTS = {
        defaultDir: '',
        title: '选择文件',
        confirmText: '确定',
        cancelText: '取消',
        multiple: false,
        mode: 'file',
        extensions: [],
        filter: null,
        showHidden: false,
        /* 'dir' 只看当前目录；'global' 递归检录，只保留含命中文件的目录 */
        scope: 'dir',
        /* 是否提供搜索入口；关闭后界面不出现放大镜，但 API search() 仍可用 */
        searchable: true,
        /* 是否允许点路径栏粘贴路径跳转 */
        pathJump: true,
        /* 帮助文案：字符串或 { title, body }，点顶部 ? 展示 */
        hint: null,
        /* 全局检录上限，防止在超大目录树上卡死 */
        maxScanDepth: 6,
        maxScanDirs: 800,
        maxScanFiles: 4000,
        onConfirm: null,
        onCancel: null,
        onError: null
    };

    /** 内联 SVG 图标：关闭（与相册选择器同款 Material Symbols 线性图标） */
    var ICON_CLOSE = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" ' +
        'stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
        '<path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>';
    /** 内联 SVG 图标：目录 */
    var ICON_FOLDER = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">' +
        '<path fill="currentColor" d="M10 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-8l-2-2z"/></svg>';
    /** 内联 SVG 图标：文件 */
    var ICON_FILE = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">' +
        '<path fill="currentColor" d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6zm0 2.5L17.5 8H14V4.5z"/></svg>';
    /** 内联 SVG 图标：返回上级 */
    var ICON_UP = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">' +
        '<path fill="currentColor" d="M12 6l6 6h-4v6h-4v-6H6l6-6z"/></svg>';
    /** 内联 SVG 图标：进入子目录 */
    var ICON_NEXT = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">' +
        '<path fill="currentColor" d="M9 6l6 6-6 6V6z"/></svg>';
    /** 内联 SVG 图标：文件夹抽屉箭头（与相册选择器 chevron 一致） */
    var ICON_CHEVRON = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" ' +
        'stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
        '<path d="m6 9 6 6 6-6"/></svg>';
    /** 内联 SVG 图标：搜索 */
    var ICON_SEARCH = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" ' +
        'stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
        '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>';
    /** 内联 SVG 图标：帮助 */
    var ICON_HELP = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" ' +
        'stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
        '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.2a2.6 2.6 0 1 1 3.6 2.4c-.7.3-1.1 1-1.1 1.8v.3"/>' +
        '<path d="M12 17.2h.01"/></svg>';

    /* ========== 运行时状态 ========== */

    /** 合并后的全局配置 */
    var _options = {};
    /** 是否已初始化 */
    var _inited = false;
    /** 浮层根节点 */
    var _root = null;
    /** 常用子节点引用 */
    var _els = {};
    /** 当前打开时的临时配置 */
    var _current = null;
    /** 当前目录 */
    var _currentDir = '';
    /** 当前目录条目 */
    var _entries = [];
    /** 已选条目（跨目录保留，按 path 去重） */
    var _selected = [];
    /** 当前 Promise 的 resolve / reject */
    var _pending = null;
    /** 打开状态 */
    var _isOpen = false;
    /** document 级键盘监听引用，destroy 时移除 */
    var _keyHandler = null;
    /** 降级 input 引用 */
    var _fallbackInput = null;
    /** 文件大小缓存：path -> size */
    var _sizeCache = {};
    /** 全局检录结果：{ root, files, dirs, truncated, scannedDirs } */
    var _scan = null;
    /** 当前搜索关键词（空串表示未搜索） */
    var _searchKeyword = '';
    /** 搜索输入防抖计时器 */
    var _searchTimer = null;
    /** 搜索命中列表（搜索结果在列表区的呈现源） */
    var _searchHits = null;
    /** 搜索是否正在检录（列表据此显示加载态而不是空态） */
    var _searchLoading = false;
    /** 在飞的检录任务：{ root, sig, filterRef, promise }，搜索连打时复用同一次检录 */
    var _scanPending = null;
    /** 快捷路径探测结果缓存（每次打开面板重建，避免反复 listfile） */
    var _shortList = null;

    /* ========== 内部工具函数 ========== */

    /**
     * 安全调用 WebApp 私有接口。
     * @param {string} method - 接口名
     * @param {Array} args - 参数数组
     * @param {*} fallback - 缺失或异常时的返回值
     * @returns {*} 调用结果或降级值
     */
    function _safeCall(method, args, fallback) {
        if (global.webapp && typeof global.webapp[method] === 'function') {
            try {
                return global.webapp[method].apply(global.webapp, args || []);
            } catch (e) {
                console.warn('[BaiyunStudio.FilePicker] webapp.' + method + ' 调用失败:', e);
                return fallback;
            }
        }
        return fallback;
    }

    /**
     * 统一目录路径格式：反斜杠转正斜杠，并确保以 / 结尾。
     * @param {string} path - 原始路径
     * @returns {string} 规范化目录路径
     */
    function _normalizeDir(path) {
        var p = String(path || '');
        if (!p) return '';
        p = p.replace(/\\/g, '/');
        if (p.charAt(p.length - 1) !== '/') p += '/';
        return p;
    }

    /**
     * 取父目录；根目录返回空字符串。
     * @param {string} dir - 当前目录
     * @returns {string} 父目录
     */
    function _parentDir(dir) {
        var p = String(dir || '');
        if (!p || p === '/') return '';
        var trimmed = p.replace(/\/$/, '');
        var idx = trimmed.lastIndexOf('/');
        if (idx < 0) return '';
        return trimmed.slice(0, idx + 1);
    }

    /**
     * 从路径中提取末段名称。
     * @param {string} path - 路径
     * @returns {string} 名称
     */
    function _baseName(path) {
        var p = String(path || '').replace(/\/$/, '');
        if (!p) return '/';
        var idx = p.lastIndexOf('/');
        return idx >= 0 ? p.slice(idx + 1) : p;
    }

    /**
     * 求 path 相对 base 的路径（不在 base 之下时原样返回，便于搜索结果显示位置）。
     * @param {string} base - 基准目录
     * @param {string} path - 目标路径
     * @returns {string} 相对路径（无首尾斜杠）；与 base 同层时返回空串
     */
    function _relPath(base, path) {
        var b = _normalizeDir(base);
        var p = _normalizeDir(path);
        if (!b) return p.replace(/\/+$/, '');
        if (p.indexOf(b) !== 0) return p.replace(/\/+$/, '');
        return p.slice(b.length).replace(/^\/+/, '').replace(/\/+$/, '');
    }

    /**
     * 获取候选根目录列表（外部存储优先）。
     * @returns {Array<string>} 根目录数组
     */
    function _rootDirs() {
        var list = [];
        var a = _safeCall('getdira', [], '');
        var b = _safeCall('getdirb', [], '');
        var c = _safeCall('getdirc', [], '');
        [a, b, c, '/storage/emulated/0/'].forEach(function (p) {
            var dir = _normalizeDir(p);
            if (dir && list.indexOf(dir) < 0) list.push(dir);
        });
        return list;
    }

    /**
     * 判断目录是否可列出。
     * @param {string} dir - 目录
     * @returns {boolean} 是否可用
     */
    function _dirReadable(dir) {
        if (!dir) return false;
        var raw = _safeCall('listfile', [dir], null);
        return raw !== null && raw !== undefined;
    }

    /**
     * 解析初始目录：优先默认目录，不可读时逐级回退，再尝试各根目录。
     * @param {string} preferred - 期望目录
     * @returns {string} 可用目录；全部不可用时返回空字符串
     */
    function _resolveInitialDir(preferred) {
        var dir = _normalizeDir(preferred);
        var guard = 0;
        while (dir && guard++ < 24) {
            if (_dirReadable(dir)) return dir;
            var parent = _parentDir(dir);
            if (!parent || parent === dir) break;
            dir = parent;
        }
        var roots = _rootDirs();
        for (var i = 0; i < roots.length; i++) {
            if (_dirReadable(roots[i])) return roots[i];
        }
        return '';
    }

    /**
     * 列出目录下的条目。
     * webapp.listfile 返回格式为「名称/」表示目录、「名称」表示文件，条目以反斜杠分隔；
     * 空目录返回 "/"，路径错误返回 null。
     * @param {string} dir - 目录
     * @returns {Array<{name:string,path:string,isDir:boolean,size:number}>|null} 条目数组
     */
    function _listEntries(dir) {
        var raw = _safeCall('listfile', [dir], null);
        if (raw === null || raw === undefined) return null;
        var text = String(raw);
        if (text === '\\' || text === '') return [];
        var parts = text.split('\\');
        var out = [];
        parts.forEach(function (part) {
            var name = String(part || '');
            if (!name) return;
            var isDir = name.charAt(name.length - 1) === '/';
            if (isDir) name = name.slice(0, -1);
            if (!name) return;
            out.push({
                name: name,
                path: _normalizeDir(dir) + name,
                isDir: isDir,
                size: -1
            });
        });
        /* 目录在前、文件在后，同类按名称排序 */
        out.sort(function (a, b) {
            if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
            return a.name.localeCompare(b.name);
        });
        /* 仅对前若干个文件探测大小，避免大目录因 gainsize 调用过多而卡顿 */
        var probed = 0;
        out.forEach(function (item) {
            if (item.isDir) return;
            if (probed++ < MAX_SIZE_PROBES) {
                if (Object.prototype.hasOwnProperty.call(_sizeCache, item.path)) {
                    item.size = _sizeCache[item.path];
                } else {
                    var size = _safeCall('gainsize', [item.path], -1);
                    item.size = typeof size === 'number' ? size : -1;
                    _sizeCache[item.path] = item.size;
                }
            }
        });
        return out;
    }

    /**
     * 归一化扩展名配置：既接受预设名（如 'text'），也接受数组与混合写法。
     * @param {string|Array<string>} ext - 扩展名配置
     * @returns {Array<string>} 归一化后的扩展名数组（均带前导点、小写）
     */
    function _resolveExtensions(ext) {
        var list = [];
        if (!ext) return list;
        var push = function (v) {
            var s = String(v || '').trim().toLowerCase();
            if (!s) return;
            if (Object.prototype.hasOwnProperty.call(EXT_PRESETS, s)) {
                EXT_PRESETS[s].forEach(function (e) {
                    if (list.indexOf(e) < 0) list.push(e);
                });
                return;
            }
            s = s.replace(/^\*/, '');
            if (s.charAt(0) !== '.') s = '.' + s;
            if (list.indexOf(s) < 0) list.push(s);
        };
        if (Array.isArray(ext)) ext.forEach(push);
        else push(ext);
        return list;
    }

    /**
     * 判断文件名是否命中扩展名集合。
     * @param {string} name - 文件名
     * @param {Array<string>} extensions - 扩展名数组
     * @returns {boolean} 是否命中（集合为空视为全部命中）
     */
    function _matchExt(name, extensions) {
        if (!extensions || !extensions.length) return true;
        var lower = String(name || '').toLowerCase();
        for (var i = 0; i < extensions.length; i++) {
            var e = extensions[i];
            if (e && lower.slice(-e.length) === e) return true;
        }
        return false;
    }

    /**
     * 判断条目是否应显示。
     * @param {Object} entry - 条目
     * @param {Object} opts - 当前配置
     * @returns {boolean} 是否显示
     */
    function _entryVisible(entry, opts) {
        if (!opts.showHidden && entry.name.charAt(0) === '.') return false;
        /* 目录始终可见可进入：filter 与 extensions 只约束文件。
           否则调用方传 filter: entry => !entry.isDir（导入笔记/导入备份都这么写）
           会把所有目录滤掉，用户永远无法逐级导航到目标目录，
           表现为「目录里只剩零散文件、进不去子文件夹」。 */
        if (entry.isDir) return true;
        if (opts.mode === 'dir') return false;
        if (!_matchExt(entry.name, opts.extensions)) return false;
        if (typeof opts.filter === 'function') {
            try {
                if (!opts.filter({
                    name: entry.name,
                    path: entry.path,
                    isDir: entry.isDir,
                    size: entry.size
                })) return false;
            } catch (e) {
                console.warn('[BaiyunStudio.FilePicker] filter 执行失败:', e);
            }
        }
        return true;
    }

    /**
     * 全局检录：递归找出所有符合要求的文件，只保留「含命中文件」的目录。
     *
     * 为什么不用一次性递归：真实相册/仓库动辄上千目录，同步递归会把主线程锁死，
     * 表现为点开面板后整页卡住。这里每帧只处理少量目录，并用时间预算与数量上限
     * 双重截断，超出时把 truncated 标记回传给界面（界面据此提示结果不完整）。
     *
     * @param {string} rootDir - 检录根目录
     * @param {Object} opts - 当前配置（extensions / filter / showHidden / maxScan*）
     * @returns {Promise<{root:string,files:Array,dirs:Array,dirHits:Object,truncated:boolean,scannedDirs:number}>}
     */
    function _scanTree(rootDir, opts) {
        var root = _normalizeDir(rootDir);
        var maxDirs = Math.max(1, Number(opts.maxScanDirs) || DEFAULTS.maxScanDirs);
        var maxFiles = Math.max(1, Number(opts.maxScanFiles) || DEFAULTS.maxScanFiles);
        var maxDepth = Math.max(0, Number(opts.maxScanDepth) || DEFAULTS.maxScanDepth);
        var deadline = Date.now() + SCAN_TIME_BUDGET;
        var files = [];
        var dirHits = {};
        var scannedDirs = 0;
        var truncated = false;
        var queue = [{ dir: root, depth: 0, chain: [root] }];

        return new Promise(function (resolve) {
            function step() {
                var budget = 12;
                while (queue.length && budget-- > 0) {
                    if (scannedDirs >= maxDirs || Date.now() > deadline || files.length >= maxFiles) {
                        truncated = true;
                        break;
                    }
                    var node = queue.shift();
                    var list = _listEntries(node.dir);
                    scannedDirs++;
                    if (!list) continue;
                    var hitsHere = 0;
                    list.forEach(function (item) {
                        if (item.isDir) {
                            if (node.depth < maxDepth) {
                                if (opts.showHidden || item.name.charAt(0) !== '.') {
                                    queue.push({
                                        dir: _normalizeDir(item.path),
                                        depth: node.depth + 1,
                                        chain: node.chain.concat([_normalizeDir(item.path)])
                                    });
                                }
                            }
                            return;
                        }
                        if (!_entryVisible(item, opts)) return;
                        files.push(item);
                        hitsHere++;
                        node.chain.forEach(function (d) {
                            dirHits[d] = (dirHits[d] || 0) + 1;
                        });
                    });
                }
                if (queue.length && !truncated) {
                    setTimeout(step, 0);
                    return;
                }
                if (queue.length) truncated = true;
                var dirs = Object.keys(dirHits);
                dirs.sort();
                resolve({
                    root: root,
                    files: files,
                    dirs: dirs,
                    dirHits: dirHits,
                    truncated: truncated,
                    scannedDirs: scannedDirs
                });
            }
            step();
        });
    }

    /**
     * 检录配置指纹：根目录之外，只有这些项会改变检录结果。
     * @param {Object} conf - 配置
     * @returns {string} 指纹
     */
    function _scanSig(conf) {
        var c = conf || {};
        return [
            (_resolveExtensions(c.extensions) || []).join(','),
            c.showHidden ? '1' : '0',
            c.mode || 'file',
            Number(c.maxScanDepth) || DEFAULTS.maxScanDepth,
            Number(c.maxScanDirs) || DEFAULTS.maxScanDirs,
            Number(c.maxScanFiles) || DEFAULTS.maxScanFiles
        ].join('|');
    }

    /**
     * 取某目录的递归检录结果：根与指纹都一致时直接复用缓存，同一目标的并发请求合并成一次扫描。
     * 目录内搜索、全局检录、公开 API 共用这一入口，避免同一目录被反复扫。
     * @param {string} rootDir - 检录根目录
     * @param {Object} conf - 配置
     * @returns {Promise<Object>} 检录结果
     */
    function _scanFor(rootDir, conf) {
        var root = _normalizeDir(rootDir);
        if (!root) return Promise.resolve({ root: '', files: [], dirs: [], dirHits: {}, truncated: false, scannedDirs: 0 });
        var sig = root + '#' + _scanSig(conf);
        if (_scan && _scan.root === root && _scan.sig === sig) return Promise.resolve(_scan);
        if (_scanPending && _scanPending.sig === sig) return _scanPending.promise;
        var settle = function () {
            if (_scanPending && _scanPending.sig === sig) _scanPending = null;
        };
        var promise = _scanTree(root, conf).then(function (scan) {
            scan.sig = sig;
            _scan = scan;
            settle();
            return scan;
        }, function (err) {
            settle();
            throw err;
        });
        _scanPending = { sig: sig, promise: promise };
        return promise;
    }

    /**
     * 在检录结果上按关键词过滤：命中的目录排在文件之前（同名文件遍布多层时必须先看出位置）。
     * @param {Object} scan - 检录结果
     * @param {string} kw - 关键词（已转小写）
     * @param {number} limit - 结果上限
     * @returns {Array} 条目数组
     */
    function _filterScanList(scan, kw, limit) {
        var out = [];
        if (!scan || !kw) return out;
        var max = Math.max(1, Number(limit) || MAX_RENDER);
        (scan.dirs || []).forEach(function (dir) {
            if (out.length >= max) return;
            if (_relPath(scan.root, dir).toLowerCase().indexOf(kw) >= 0) {
                out.push({
                    name: _baseName(dir),
                    path: dir,
                    isDir: true,
                    size: -1,
                    hit: (scan.dirHits && scan.dirHits[dir]) || 0
                });
            }
        });
        (scan.files || []).forEach(function (file) {
            if (out.length >= max) return;
            if (String(file.name).toLowerCase().indexOf(kw) >= 0 ||
                String(file.path).toLowerCase().indexOf(kw) >= 0) {
                out.push(file);
            }
        });
        return out;
    }

    /**
     * 判断目录是否仍在检录范围内（global 模式下防止用户上溯到未被检录的区域）。
     * @param {string} dir - 目录
     * @returns {boolean} 是否在范围内
     */
    function _inScanScope(dir) {
        if (!_current || _current.scope !== 'global') return true;
        if (!_scan || !_scan.root) return true;
        var d = _normalizeDir(dir);
        return d.indexOf(_scan.root) === 0;
    }

    /**
     * 当前列表的数据源：搜索命中优先，否则是当前目录条目。
     * @returns {Array} 条目数组
     */
    function _listSource() {
        return _searchHits || _entries;
    }

    /**
     * 按下标取当前列表条目（列表可能来自搜索命中，不能直接用 _entries）。
     * @param {number} index - 行下标
     * @returns {Object|null} 条目
     */
    function _entryAt(index) {
        var src = _listSource();
        if (!(index >= 0) || index >= src.length) return null;
        return src[index];
    }

    /**
     * 关键词检索：dir 作用域递归覆盖当前目录及其所有子目录，global 作用域在整个检录根里找。
     * @param {string} keyword - 关键词
     * @param {Object} [opts] - { scope: 'global'|'dir', limit, dir }
     * @returns {Promise<{keyword:string,hits:Array,total:number,truncated:boolean,scope:string}>}
     */
    function _searchAll(keyword, opts) {
        var kw = String(keyword || '').trim().toLowerCase();
        var conf = opts || {};
        var scope = conf.scope || (_current && _current.scope) || 'dir';
        var limit = Math.max(1, Number(conf.limit) || MAX_RENDER);
        var base = _current || {};
        var root = scope === 'global'
            ? ((_scan && _scan.root) || base.defaultDir || _currentDir || '')
            : (conf.dir || _currentDir || '');
        return _scanFor(root, base).then(function (scan) {
            var hits = _filterScanList(scan, kw, limit);
            return {
                keyword: String(keyword || ''),
                scope: scope,
                hits: hits,
                total: hits.length,
                truncated: !!scan.truncated || hits.length >= limit
            };
        });
    }

    /**
     * 在当前目录（或检录结果）里按关键词过滤并渲染；目录内搜索是递归的，覆盖全部子目录。
     * @param {string} keyword - 关键词
     */
    function _applySearch(keyword) {
        var kw = String(keyword || '').trim();
        _searchKeyword = kw;
        if (!kw) {
            _searchHits = null;
            _searchLoading = false;
            _renderList();
            _syncHead();
            return;
        }
        if (!_current) return;
        var conf = _current;
        var root = _normalizeDir(conf.scope === 'global'
            ? ((_scan && _scan.root) || conf.defaultDir || _currentDir || '')
            : _currentDir);
        var cached = !!(_scan && _scan.root === root);
        if (!cached) {
            _searchLoading = true;
            _searchHits = null;
            _renderList('正在搜索「' + kw + '」…');
            _syncHead();
        }
        var apply = function (scan) {
            if (!_isOpen || _current !== conf) return;
            _searchLoading = false;
            /* 扫描期间关键词可能已改：一律用最新关键词重算，避免结果闪回旧值 */
            var now = _searchKeyword;
            if (!now) { _searchHits = null; _renderList(); _syncHead(); return; }
            _searchHits = _filterScanList(scan, now.toLowerCase(), MAX_RENDER);
            _renderList(_searchHits.length ? '' : '没有找到匹配「' + now + '」的文件');
            _renderShortcuts();
            _syncHead();
        };
        _scanFor(root, conf).then(apply, function () {
            if (!_isOpen || _current !== conf) return;
            _searchLoading = false;
            _searchHits = null;
            _renderList('搜索失败：无法读取该目录，请检查存储权限');
            _syncHead();
        });
    }

    /** 清空搜索状态（不触发重新加载） */
    function _clearSearch() {
        if (_searchTimer) { clearTimeout(_searchTimer); _searchTimer = null; }
        _searchKeyword = '';
        _searchHits = null;
        _searchLoading = false;
        if (_els.searchInput) _els.searchInput.value = '';
    }

    /** 展开/收起搜索输入区 */
    function _toggleSearchField() {
        var open = _els.searchField.classList.contains('open');
        if (open) { _closeSearchField(); return; }
        _closeJumpField();
        _els.searchField.classList.add('open');
        if (_els.searchBtn) _els.searchBtn.classList.add('on');
        setTimeout(function () { try { _els.searchInput.focus(); } catch (e) {} }, 30);
    }

    /** 收起搜索输入区并清空关键词 */
    function _closeSearchField() {
        _els.searchField.classList.remove('open');
        if (_els.searchBtn) _els.searchBtn.classList.remove('on');
        if (_searchKeyword || _searchHits) {
            _clearSearch();
            _load();
        }
    }

    /** 展开路径跳转输入区（预填当前路径，方便用户在当前路径上改） */
    function _toggleJumpField() {
        if (_current && _current.pathJump === false) return;
        var open = _els.jumpField.classList.contains('open');
        if (open) { _closeJumpField(); return; }
        _closeSearchField();
        _els.jumpField.classList.add('open');
        _els.jumpInput.value = _currentDir || '';
        setTimeout(function () {
            try {
                _els.jumpInput.focus();
                var len = _els.jumpInput.value.length;
                _els.jumpInput.setSelectionRange(len, len);
            } catch (e) {}
        }, 30);
    }

    /** 收起路径跳转输入区 */
    function _closeJumpField() {
        _els.jumpField.classList.remove('open');
    }

    /**
     * 执行路径跳转：目录则进入，文件则选中并跳到其所在目录。
     * @param {string} rawPath - 用户输入或调用方传入的路径
     * @returns {Promise<Object>} { ok, isDir, path, error }
     */
    function _doJump(rawPath) {
        var raw = String(rawPath || '').trim();
        if (!raw) return Promise.resolve({ ok: false, error: 'empty' });
        var path = raw.replace(/\\/g, '/');
        if (path.charAt(path.length - 1) === '/') {
            var dir = _normalizeDir(path);
            if (_dirReadable(dir)) {
                _currentDir = dir;
                _clearSearch();
                _closeJumpField();
                _load();
                return Promise.resolve({ ok: true, isDir: true, path: dir });
            }
            return Promise.resolve({ ok: false, isDir: true, path: dir, error: 'unreadable' });
        }
        var size = _safeCall('gainsize', [path], -1);
        if (typeof size === 'number' && size >= 0) {
            var parent = _parentDir(path);
            var fileItem = {
                name: _baseName(path),
                path: path,
                isDir: false,
                size: size
            };
            if (_inScanScope(parent) || (_current && _current.scope !== 'global')) {
                _currentDir = parent;
                _clearSearch();
                _closeJumpField();
                _load();
                _toggleSelect(fileItem);
                return Promise.resolve({ ok: true, isDir: false, path: path });
            }
        }
        /* 也可能是用户粘贴了一个没带尾斜杠的目录 */
        var asDir = _normalizeDir(path);
        if (_dirReadable(asDir)) {
            _currentDir = asDir;
            _clearSearch();
            _closeJumpField();
            _load();
            return Promise.resolve({ ok: true, isDir: true, path: asDir });
        }
        if (typeof toast === 'function') toast('路径不存在或无法读取');
        return Promise.resolve({ ok: false, path: path, error: 'not-found' });
    }

    /**
     * 帮助文案：优先用调用方配置的 hint，否则给一段与模式匹配的默认说明。
     * @returns {{title:string,body:string}} 帮助内容
     */
    function _helpContent() {
        var hint = _current && _current.hint;
        if (typeof hint === 'string' && hint) return { title: '说明', body: hint };
        if (hint && typeof hint === 'object') {
            return { title: hint.title || '说明', body: hint.body || '' };
        }
        if (_current && _current.scope === 'global') {
            return {
                title: '为什么只能看到部分文件夹',
                body: '当前为「只显示符合要求的文件」模式：系统会先检索所有子目录，' +
                    '只保留确实包含符合要求文件的文件夹。没有符合文件的文件夹不会出现在列表里，' +
                    '所以看起来比文件管理器少。想找具体文件，可用顶部放大镜搜索，' +
                    '或点路径栏直接粘贴完整路径跳转。'
            };
        }
        return {
            title: '使用说明',
            body: '点顶部放大镜可按文件名搜索；点路径栏可以粘贴完整路径直接跳转；' +
                '右上角是确认按钮，未选中文件时为灰色不可点。点目录行可进入下一级，' +
                '点左侧箭头可快速进入该目录。'
        };
    }

    /** 打开帮助弹层 */
    function _openHelp() {
        if (!_els.helpWrap) return;
        var c = _helpContent();
        _els.helpTitle.textContent = c.title;
        _els.helpBody.innerHTML = '';
        String(c.body || '').split('\n').forEach(function (line) {
            var p = document.createElement('p');
            p.textContent = line;
            _els.helpBody.appendChild(p);
        });
        _els.helpWrap.classList.add('open');
    }

    /** 关闭帮助弹层 */
    function _closeHelp() {
        if (_els.helpWrap) _els.helpWrap.classList.remove('open');
    }

    /**
     * 格式化文件大小。
     * @param {number} size - 字节数
     * @returns {string} 展示文本
     */
    function _formatSize(size) {
        if (typeof size !== 'number' || size < 0) return '';
        if (size < 1024) return size + ' B';
        if (size < 1024 * 1024) return (size / 1024).toFixed(1) + ' KB';
        return (size / 1024 / 1024).toFixed(1) + ' MB';
    }

    /**
     * base64（可带 data: 前缀）解码为 UTF-8 文本。
     * @param {string} b64 - base64 字符串
     * @returns {string} 文本，失败返回空串
     */
    function _b64ToText(b64) {
        var s = String(b64 || '');
        var comma = s.indexOf(',');
        if (s.indexOf('data:') === 0 && comma >= 0) s = s.slice(comma + 1);
        try {
            var bin = atob(s.replace(/\s+/g, ''));
            var bytes = new Uint8Array(bin.length);
            for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
            if (typeof TextDecoder === 'function') return new TextDecoder('utf-8').decode(bytes);
            var out = '';
            for (var j = 0; j < bytes.length; j++) out += String.fromCharCode(bytes[j]);
            return out;
        } catch (e) {
            return '';
        }
    }

    /* ========== 样式与 DOM 构建 ========== */

    /* @region 样式与图标注入：对齐相册选择器 */
    /**
     * 插件样式文本：令牌、圆角、字号、动效与 albumPicker 同源。
     * 结构对齐相册选择器的信息架构：确认按钮在顶栏右上（与 .ap-ok 同位置同尺寸），
     * 页面底部不再有任何常驻占位元素，列表因此多出两行可视高度。
     * 文件场景的专属能力：面包屑路径（点按可粘贴路径跳转）、搜索、帮助、
     * 全局检录命中目录、体积与扩展名提示。配色全部取自项目令牌。
     */
    var STYLE_TEXT = [
        '#' + ROOT_ID + ',#' + ROOT_ID + ' *{box-sizing:border-box}',
        '#' + ROOT_ID + '{position:fixed;inset:0;z-index:1140;display:flex;flex-direction:column;',
        'background:var(--surface,#FCFBF7);color:var(--ink,#141414);',
        'font-family:var(--font-b,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif);',
        'opacity:0;pointer-events:none;transition:opacity .2s cubic-bezier(.2,0,0,1)}',
        '#' + ROOT_ID + '.open{opacity:1;pointer-events:auto}',
        '#' + ROOT_ID + ' .byc-fp-panel{flex:1;min-height:0;display:flex;flex-direction:column;',
        'background:var(--surface,#FCFBF7);overflow:hidden;outline:none}',
        /* 顶栏：与相册 .ap-head/.ap-btn/.ap-titles/.ap-ok 完全同构 */
        '#' + ROOT_ID + ' .byc-fp-head{display:flex;align-items:center;gap:10px;flex:none;',
        'padding:calc(var(--sat,env(safe-area-inset-top,0px)) + 10px) 12px 10px;',
        'border-bottom:1px solid var(--line,#E3DFD6)}',
        '#' + ROOT_ID + ' .byc-fp-close{width:38px;height:38px;flex:none;display:grid;place-items:center;',
        'border:0;border-radius:11px;background:transparent;color:var(--ink,#141414);',
        'transition:background-color .18s cubic-bezier(.2,0,0,1)}',
        '#' + ROOT_ID + ' .byc-fp-close:hover{background:var(--bg2,#EFECE4)}',
        '#' + ROOT_ID + ' .byc-fp-close:active{transform:scale(.94)}',
        /* 标题区只保留标题本身：2.1.0 删除副行（用户判定为「缺乏专业性」的次级小字） */
        '#' + ROOT_ID + ' .byc-fp-titles{flex:1;min-width:0;display:flex;align-items:center}',
        '#' + ROOT_ID + ' .byc-fp-title{font:700 16px/1.2 var(--font-d,var(--font-b,sans-serif));',
        'overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
        /* 确认按钮：与相册「完成」同位置（顶栏右上）、同尺寸、同禁用态 */
        '#' + ROOT_ID + ' .byc-fp-ok{height:38px;flex:none;max-width:42vw;padding:0 16px;border:0;border-radius:11px;',
        'background:var(--accent,#F2521B);color:#fff;font:600 13px/1 var(--font-b,sans-serif);',
        'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;',
        'transition:opacity .18s cubic-bezier(.2,0,0,1)}',
        '#' + ROOT_ID + ' .byc-fp-ok[disabled]{opacity:.4}',
        '#' + ROOT_ID + ' .byc-fp-ok:not([disabled]):active{transform:scale(.97)}',
        /* 工具条：面包屑路径（点按 = 粘贴路径跳转）+ 上级 + 搜索 + 帮助 */
        '#' + ROOT_ID + ' .byc-fp-bar{display:flex;align-items:center;gap:6px;flex:none;',
        'padding:8px 12px;border-bottom:1px solid var(--line,#E3DFD6)}',
        '#' + ROOT_ID + ' .byc-fp-path{display:flex;align-items:center;gap:6px;flex:1;min-width:0;height:36px;',
        'padding:0 10px;border:0;border-radius:11px;background:var(--bg2,#EFECE4);',
        'color:var(--ink,#141414);text-align:left;font:500 12px/1.2 var(--font-b,sans-serif);',
        'transition:background-color .16s cubic-bezier(.2,0,0,1)}',
        '#' + ROOT_ID + ' .byc-fp-path:hover{background:var(--line,#E3DFD6)}',
        '#' + ROOT_ID + ' .byc-fp-path .byc-fp-path-t{flex:1;min-width:0;overflow:hidden;',
        'text-overflow:ellipsis;white-space:nowrap;direction:rtl;text-align:left}',
        '#' + ROOT_ID + ' .byc-fp-path .byc-fp-path-c{flex:none;color:var(--ink2,#6B6B63);font-size:11px}',
        '#' + ROOT_ID + ' .byc-fp-icon-btn{width:36px;height:36px;flex:none;display:grid;place-items:center;',
        'border:0;border-radius:11px;background:var(--bg2,#EFECE4);color:var(--ink,#141414);',
        'cursor:pointer;transition:background-color .16s cubic-bezier(.2,0,0,1)}',
        '#' + ROOT_ID + ' .byc-fp-icon-btn:hover{background:var(--line,#E3DFD6)}',
        '#' + ROOT_ID + ' .byc-fp-icon-btn.on{background:color-mix(in srgb,var(--accent,#F2521B) 16%,transparent);',
        'color:var(--accent,#F2521B)}',
        /* 窄屏专属目录入口：≥900px 由侧栏承担（桌面不需要抽屉按钮） */
        '#' + ROOT_ID + ' .byc-fp-dirbtn{display:grid;touch-action:manipulation}',
        /* 搜索 / 粘贴路径：按需展开，收起时不占任何常驻空间 */
        '#' + ROOT_ID + ' .byc-fp-field{display:none;align-items:center;gap:8px;flex:none;padding:8px 12px;',
        'border-bottom:1px solid var(--line,#E3DFD6);background:var(--surface,#FCFBF7)}',
        '#' + ROOT_ID + ' .byc-fp-field.open{display:flex}',
        '#' + ROOT_ID + ' .byc-fp-field input{flex:1;min-width:0;height:36px;padding:0 12px;',
        'border:1px solid var(--line,#E3DFD6);border-radius:11px;background:var(--bg2,#EFECE4);',
        'color:var(--ink,#141414);font:500 13px/1 var(--font-b,sans-serif);outline:none}',
        '#' + ROOT_ID + ' .byc-fp-field input:focus{border-color:var(--accent,#F2521B)}',
        '#' + ROOT_ID + ' .byc-fp-field-btn{height:36px;flex:none;padding:0 14px;border:0;border-radius:11px;',
        'background:var(--accent,#F2521B);color:#fff;font:600 12.5px/1 var(--font-b,sans-serif)}',
        '#' + ROOT_ID + ' .byc-fp-field-tip{flex:none;font:400 11px/1.3 var(--font-b,sans-serif);',
        'color:var(--ink2,#6B6B63);max-width:38%}',
        /* 主体：≥900px 侧栏 + 主区（与相册桌面布局一致） */
        '#' + ROOT_ID + ' .byc-fp-body{flex:1;min-height:0;position:relative;display:flex}',
        '#' + ROOT_ID + ' .byc-fp-side{display:none;width:clamp(220px,26%,300px);flex:none;',
        'overflow-y:auto;overscroll-behavior:contain;background:var(--bg2,#EFECE4);',
        'border-right:1px solid var(--line,#E3DFD6)}',
        '#' + ROOT_ID + ' .byc-fp-side-title{padding:14px 12px 6px;font:600 11px/1 var(--font-b,sans-serif);',
        'color:var(--ink2,#6B6B63);letter-spacing:.04em}',
        '#' + ROOT_ID + ' .byc-fp-shortcut{display:flex;align-items:center;gap:8px;width:100%;',
        'min-height:42px;padding:9px 12px;border:0;background:transparent;color:var(--ink,#141414);',
        'text-align:left;cursor:pointer;',
        'font:500 13px/1.2 var(--font-b,sans-serif);transition:background-color .16s cubic-bezier(.2,0,0,1)}',
        '#' + ROOT_ID + ' .byc-fp-shortcut.on{background:color-mix(in srgb,var(--accent,#F2521B) 12%,transparent);',
        'box-shadow:inset 2px 0 0 var(--accent,#F2521B)}',
        '#' + ROOT_ID + ' .byc-fp-shortcut .byc-fp-shortcut-t{flex:1;min-width:0;',
        'overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
        '#' + ROOT_ID + ' .byc-fp-shortcut .byc-fp-shortcut-c{color:var(--ink2,#6B6B63);font-size:11px;flex:none}',
        '#' + ROOT_ID + ' .byc-fp-main{flex:1;min-width:0;overflow-y:auto;overscroll-behavior:contain;',
        'padding-bottom:calc(24px + env(safe-area-inset-bottom,0px))}',
        /* 列表行：与相册 .ap-fi/.ap-cell.sel/.ap-badge 同源选中态 */
        '#' + ROOT_ID + ' .byc-fp-list{min-height:120px}',
        '#' + ROOT_ID + ' .byc-fp-row{position:relative;display:flex;align-items:center;gap:10px;',
        'width:100%;min-height:44px;padding:6px 12px;border:0;background:transparent;color:var(--ink,#141414);',
        'text-align:left;font:500 13px/1.2 var(--font-b,sans-serif);cursor:pointer;',
        'transition:background-color .16s cubic-bezier(.2,0,0,1)}',
        '#' + ROOT_ID + ' .byc-fp-row:hover{background:var(--bg2,#EFECE4)}',
        '#' + ROOT_ID + ' .byc-fp-row.selected{background:color-mix(in srgb,var(--accent,#F2521B) 12%,transparent);',
        'box-shadow:inset 2px 0 0 var(--accent,#F2521B)}',
        '#' + ROOT_ID + ' .byc-fp-ic{display:grid;place-items:center;width:22px;height:22px;flex:none;',
        'color:var(--accent,#F2521B)}',
        '#' + ROOT_ID + ' .byc-fp-meta{flex:1;min-width:0;display:flex;flex-direction:column;gap:1px}',
        '#' + ROOT_ID + ' .byc-fp-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
        '#' + ROOT_ID + ' .byc-fp-hint{font:400 10.5px/1.2 var(--font-b,sans-serif);',
        'color:var(--ink2,#6B6B63);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
        '#' + ROOT_ID + ' .byc-fp-size{font:400 11px/1 var(--font-b,sans-serif);',
        'color:var(--ink2,#6B6B63);flex:none}',
        '#' + ROOT_ID + ' .byc-fp-check{width:20px;height:20px;border-radius:50%;flex:none;',
        'display:grid;place-items:center;background:var(--accent,#F2521B);color:#fff;',
        'font:600 11px/1 var(--font-b,sans-serif);opacity:0;transform:scale(.7);',
        'transition:opacity .16s,transform .16s cubic-bezier(.2,0,0,1)}',
        '#' + ROOT_ID + ' .byc-fp-row.selected .byc-fp-check{opacity:1;transform:none}',
        '#' + ROOT_ID + ' .byc-fp-enter{width:30px;height:30px;flex:none;margin-right:-6px;border:0;',
        'background:transparent;color:var(--ink2,#6B6B63);cursor:pointer;display:grid;place-items:center;',
        'border-radius:15px;touch-action:manipulation}',
        '#' + ROOT_ID + ' .byc-fp-enter:hover{background:var(--bg2,#EFECE4)}',
        '#' + ROOT_ID + ' .byc-fp-empty{padding:44px 20px;text-align:center;color:var(--ink2,#6B6B63);',
        'font:400 12.5px/1.6 var(--font-b,sans-serif)}',
        /* 检索/检录进行中的加载提示：只做呼吸，不引入转圈资源 */
        '#' + ROOT_ID + ' .byc-fp-loading{animation:byc-fp-pulse 1.1s ease-in-out infinite}',
        '@keyframes byc-fp-pulse{0%,100%{opacity:.45}50%{opacity:1}}',
        '#' + ROOT_ID + ' .byc-fp-actions{display:flex;gap:8px;justify-content:center;flex-wrap:wrap;margin-top:14px}',
        '#' + ROOT_ID + ' .byc-fp-btn{height:38px;flex:none;padding:0 16px;border:0;border-radius:11px;',
        'background:var(--bg2,#EFECE4);color:var(--ink,#141414);',
        'font:600 13px/1 var(--font-b,sans-serif);cursor:pointer;',
        'transition:opacity .18s cubic-bezier(.2,0,0,1)}',
        '#' + ROOT_ID + ' .byc-fp-btn:hover{background:var(--line,#E3DFD6)}',
        '#' + ROOT_ID + ' .byc-fp-btn:active{transform:scale(.97)}',
        '#' + ROOT_ID + ' .byc-fp-btn.primary{background:var(--accent,#F2521B);color:#fff}',
        '#' + ROOT_ID + ' .byc-fp-btn.primary[disabled]{opacity:.4}',
        /* 目录抽屉：贴屏幕底部（body 是最后一段），打开时只覆盖列表，不遮顶栏与确认按钮 */
        '#' + ROOT_ID + ' .byc-fp-mask{position:absolute;inset:0;z-index:3;',
        'background:color-mix(in srgb,var(--ink,#141414) 26%,transparent);opacity:0;pointer-events:none;',
        'transition:opacity .22s cubic-bezier(.2,0,0,1)}',
        '#' + ROOT_ID + ' .byc-fp-mask.open{opacity:1;pointer-events:auto}',
        '#' + ROOT_ID + ' .byc-fp-sheet{position:absolute;left:0;right:0;bottom:0;z-index:4;',
        'max-height:72%;display:flex;flex-direction:column;background:var(--surface,#FCFBF7);',
        'border-radius:20px 20px 0 0;box-shadow:var(--shadow,0 -12px 34px rgba(0,0,0,.18));',
        'transform:translateY(101%);transition:transform .28s cubic-bezier(.2,0,0,1)}',
        '#' + ROOT_ID + ' .byc-fp-sheet.open{transform:none}',
        '#' + ROOT_ID + ' .byc-fp-sheet-head{display:flex;align-items:center;gap:8px;padding:12px;',
        'border-bottom:1px solid var(--line,#E3DFD6)}',
        '#' + ROOT_ID + ' .byc-fp-sheet-title{flex:1;min-width:0;font:600 13px/1.2 var(--font-b,sans-serif);',
        'overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
        '#' + ROOT_ID + ' .byc-fp-sheet-body{overflow-y:auto;overscroll-behavior:contain;',
        'padding-bottom:calc(env(safe-area-inset-bottom,0px) + 10px)}',
        /* 帮助弹层：解释「为什么有些文件夹看不到」，只在点 ? 时出现 */
        '#' + ROOT_ID + ' .byc-fp-help-wrap{position:absolute;inset:0;z-index:6;display:none;',
        'align-items:center;justify-content:center;padding:24px}',
        '#' + ROOT_ID + ' .byc-fp-help-wrap.open{display:flex}',
        '#' + ROOT_ID + ' .byc-fp-help-mask{position:absolute;inset:0;',
        'background:color-mix(in srgb,var(--ink,#141414) 32%,transparent)}',
        '#' + ROOT_ID + ' .byc-fp-help{position:relative;max-width:420px;width:100%;',
        'max-height:70%;overflow-y:auto;background:var(--surface,#FCFBF7);color:var(--ink,#141414);',
        'border-radius:20px;padding:18px 18px 14px;box-shadow:var(--shadow,0 18px 48px rgba(0,0,0,.24))}',
        '#' + ROOT_ID + ' .byc-fp-help h4{margin:0 0 8px;font:700 14px/1.3 var(--font-d,var(--font-b,sans-serif))}',
        '#' + ROOT_ID + ' .byc-fp-help p{margin:0 0 8px;font:400 12.5px/1.7 var(--font-b,sans-serif);',
        'color:var(--ink2,#6B6B63)}',
        '#' + ROOT_ID + ' .byc-fp-help .byc-fp-btn{width:100%;margin-top:6px}',
        'body.byc-fp-open{overflow:hidden}',
        '@media (min-width:900px){',
        '#' + ROOT_ID + ' .byc-fp-side{display:block}',
        '#' + ROOT_ID + ' .byc-fp-dirbtn{display:none}',
        '}',
        '@media (prefers-reduced-motion:reduce){#' + ROOT_ID + ',#' + ROOT_ID + ' *{transition:none}}'
    ].join('\n');
    /* @endregion */
    /* @region 浮层构建与事件绑定 */

    /**
     * 注入插件样式（幂等）。
     */
    function _ensureStyle() {
        if (document.getElementById(STYLE_ID)) return;
        var style = document.createElement('style');
        style.id = STYLE_ID;
        style.textContent = STYLE_TEXT;
        (document.head || document.documentElement).appendChild(style);
    }

    /**
     * 资源管理器式返回：按「帮助弹层 → 目录抽屉 → 搜索框 → 路径框 → 关闭面板」逐层退出。
     *
     * Escape 与 Android 返回键（宿主最终都以 keydown Escape 或 close() 落到这里）
     * 必须按同一顺序处理，否则在帮助弹层里按返回会直接把整个选择器关掉。
     * @returns {boolean} 是否消费了这次返回
     */
    function _handleBack() {
        if (_els.helpWrap && _els.helpWrap.classList.contains('open')) { _closeHelp(); return true; }
        if (_els.sheet && _els.sheet.classList.contains('open')) { _closeSheet(); return true; }
        if (_els.searchField && _els.searchField.classList.contains('open')) { _closeSearchField(); return true; }
        if (_els.jumpField && _els.jumpField.classList.contains('open')) { _closeJumpField(); return true; }
        return false;
    }

    /**
     * 聚焦元素（容器/按钮都可），失败静默：WebView 上 focus 偶发抛错不能中断流程。
     * @param {HTMLElement} el - 目标元素
     */
    function _focusEl(el) {
        if (!el || typeof el.focus !== 'function') return;
        try { el.focus({ preventScroll: true }); } catch (e) { try { el.focus(); } catch (e2) {} }
    }

    /**
     * 构建浮层 DOM（单例复用）。
     * 结构：顶栏（关闭 / 标题 + 当前路径 / 确认）+ 工具条（路径面包屑 / 上级 / 搜索 / 帮助）
     * + 两个按需展开的输入区 + 主体（侧栏 / 列表 / 目录抽屉）+ 帮助弹层。
     * 底部不再有常驻栏位，确认按钮与相册选择器的「完成」同位置。
     */
    function _buildRoot() {
        if (_root) return;
        _root = document.createElement('div');
        _root.id = ROOT_ID;
        _root.setAttribute('role', 'dialog');
        _root.setAttribute('aria-modal', 'true');
        /* 可编程聚焦：打开面板后焦点落在面板容器，键盘/返回键无需先点一下才生效 */
        _root.tabIndex = -1;
        _root.innerHTML =
            '<div class="byc-fp-panel">' +
            '<header class="byc-fp-head">' +
            '<button class="byc-fp-close" type="button" data-act="close" aria-label="关闭">' + ICON_CLOSE + '</button>' +
            '<div class="byc-fp-titles"><div class="byc-fp-title"></div></div>' +
            '<button class="byc-fp-ok" type="button" data-act="confirm" disabled></button>' +
            '</header>' +
            '<div class="byc-fp-bar">' +
            '<button class="byc-fp-path" type="button" data-act="path" aria-label="当前路径，点按可粘贴路径跳转">' +
            '<span class="byc-fp-path-t"></span><span class="byc-fp-path-c"></span></button>' +
            '<button class="byc-fp-icon-btn byc-fp-dirbtn" type="button" data-act="dirs" aria-label="切换目录">' + ICON_FOLDER + '</button>' +
            '<button class="byc-fp-icon-btn" type="button" data-act="up" aria-label="返回上级">' + ICON_UP + '</button>' +
            '<button class="byc-fp-icon-btn" type="button" data-act="search" aria-label="搜索文件">' + ICON_SEARCH + '</button>' +
            '<button class="byc-fp-icon-btn" type="button" data-act="help" aria-label="使用说明">' + ICON_HELP + '</button>' +
            '</div>' +
            '<div class="byc-fp-field" data-field="search">' +
            '<input type="text" class="byc-fp-search-input" placeholder="输入文件名关键词" aria-label="搜索关键词">' +
            '<button class="byc-fp-field-btn" type="button" data-act="search-clear">清除</button>' +
            '</div>' +
            '<div class="byc-fp-field" data-field="jump">' +
            '<input type="text" class="byc-fp-jump-input" placeholder="粘贴完整路径后回车" aria-label="路径跳转">' +
            '<button class="byc-fp-field-btn" type="button" data-act="jump-go">跳转</button>' +
            '</div>' +
            '<div class="byc-fp-body">' +
            '<aside class="byc-fp-side" aria-label="快捷目录"></aside>' +
            '<main class="byc-fp-main"><div class="byc-fp-list" role="listbox" aria-label="文件列表"></div></main>' +
            '<div class="byc-fp-mask"></div>' +
            '<div class="byc-fp-sheet" role="listbox" aria-label="目录快捷入口">' +
            '<div class="byc-fp-sheet-head"><span class="byc-fp-sheet-title">切换目录</span>' +
            '<button class="byc-fp-icon-btn" type="button" data-act="sheet-close" aria-label="关闭目录面板">' +
            ICON_CLOSE + '</button></div>' +
            '<div class="byc-fp-sheet-body"></div>' +
            '</div>' +
            '</div>' +
            '<div class="byc-fp-help-wrap" role="dialog" aria-modal="true" aria-label="使用说明">' +
            '<div class="byc-fp-help-mask" data-act="help-close"></div>' +
            '<div class="byc-fp-help"><h4></h4><div class="byc-fp-help-body"></div>' +
            '<button class="byc-fp-btn" type="button" data-act="help-close">知道了</button></div>' +
            '</div>' +
            '</div>';
        document.body.appendChild(_root);

        _els.title = _root.querySelector('.byc-fp-title');
        _els.ok = _root.querySelector('[data-act="confirm"]');
        _els.dirBtn = _root.querySelector('[data-act="dirs"]');
        _els.pathBtn = _root.querySelector('[data-act="path"]');
        _els.pathText = _root.querySelector('.byc-fp-path-t');
        _els.pathCount = _root.querySelector('.byc-fp-path-c');
        _els.searchBtn = _root.querySelector('[data-act="search"]');
        _els.searchField = _root.querySelector('[data-field="search"]');
        _els.searchInput = _root.querySelector('.byc-fp-search-input');
        _els.jumpField = _root.querySelector('[data-field="jump"]');
        _els.jumpInput = _root.querySelector('.byc-fp-jump-input');
        _els.side = _root.querySelector('.byc-fp-side');
        _els.sheet = _root.querySelector('.byc-fp-sheet');
        _els.sheetBody = _root.querySelector('.byc-fp-sheet-body');
        _els.mask = _root.querySelector('.byc-fp-mask');
        _els.list = _root.querySelector('.byc-fp-list');
        _els.helpWrap = _root.querySelector('.byc-fp-help-wrap');
        _els.helpTitle = _root.querySelector('.byc-fp-help h4');
        _els.helpBody = _root.querySelector('.byc-fp-help-body');

        _els.mask.addEventListener('click', function () { _closeSheet(); });
        _root.querySelector('[data-act="close"]').addEventListener('click', function () { _cancel(); });
        _root.querySelector('[data-act="sheet-close"]').addEventListener('click', function () { _closeSheet(); });
        _els.ok.addEventListener('click', function () { _confirm(); });
        _els.pathBtn.addEventListener('click', function () { _toggleJumpField(); });
        if (_els.dirBtn) _els.dirBtn.addEventListener('click', function () { _openSheet(); });
        _root.querySelector('[data-act="up"]').addEventListener('click', function () {
            if (!_currentDir) return;
            var up = _parentDir(_currentDir);
            if (!up || up === _currentDir) return;
            if (!_inScanScope(up)) {
                /* 越出检录根时退回检录根，避免用户迷失在未被检录的目录里 */
                up = (_scan && _scan.root) || up;
            }
            _currentDir = up;
            _clearSearch();
            _load();
        });
        _els.searchBtn.addEventListener('click', function () { _toggleSearchField(); });
        _root.querySelector('[data-act="search-clear"]').addEventListener('click', function () {
            _els.searchInput.value = '';
            _clearSearch();
            _load();
        });
        _root.querySelector('[data-act="jump-go"]').addEventListener('click', function () {
            _doJump(_els.jumpInput.value);
        });
        _els.jumpInput.addEventListener('keydown', function (e) {
            if (e.key === 'Enter') {
                e.preventDefault();
                _doJump(_els.jumpInput.value);
            }
        });
        _els.searchInput.addEventListener('input', function () {
            if (_searchTimer) clearTimeout(_searchTimer);
            /* 输入防抖 140ms：避免每个字符都重建整张列表 */
            _searchTimer = setTimeout(function () {
                _searchTimer = null;
                _applySearch(_els.searchInput.value);
            }, 140);
        });
        _root.querySelectorAll('[data-act="help-close"]').forEach(function (btn) {
            btn.addEventListener('click', function () { _closeHelp(); });
        });
        _root.querySelector('[data-act="help"]').addEventListener('click', function () { _openHelp(); });
        _els.list.addEventListener('click', function (e) {
            var enterBtn = e.target.closest ? e.target.closest('[data-act="enter"]') : null;
            if (enterBtn) {
                e.stopPropagation();
                var indexEnter = Number(enterBtn.getAttribute('data-index'));
                var itemEnter = _entryAt(indexEnter);
                if (itemEnter && itemEnter.isDir) {
                    _currentDir = _normalizeDir(itemEnter.path);
                    _clearSearch();
                    _load();
                }
                return;
            }
            var row = e.target.closest ? e.target.closest('.byc-fp-row') : null;
            if (!row) return;
            var index = Number(row.getAttribute('data-index'));
            var act = row.getAttribute('data-act');
            var item = act === 'up'
                ? { name: '..', path: _parentDir(_currentDir), isDir: true, size: -1 }
                : _entryAt(index);
            if (!item) return;
            if (item.isDir && (!_current || _current.mode !== 'dir')) {
                if (!item.path) return;
                /* 搜索结果里的目录行带 jump：直接跳过去而不是当成选中 */
                _currentDir = _normalizeDir(item.path);
                _clearSearch();
                _load();
            } else {
                _toggleSelect(item);
            }
        });
        _root.addEventListener('keydown', function (e) {
            if (e.key !== 'Escape') return;
            if (_handleBack()) return;
            _cancel();
        });
    }

    /**
     * 判定存储根：取 getdira/getdirb 中不含应用标记的那一个。
     * 本项目的 webapp.getdira() 返回的是内存卡根（见 js/features/backup/backupIO.js），
     * 因此「应用目录」不能直接拿它当结论，必须拼好再用 listfile 校验。
     * @returns {string} 存储根（带尾斜杠）
     */
    function _storageRoot() {
        var roots = _rootDirs();
        for (var i = 0; i < roots.length; i++) {
            if (!/BaiyunStudio\.data|CloudNoteX/.test(roots[i])) return roots[i];
        }
        return '/storage/emulated/0/';
    }

    /**
     * 应用数据目录：getdira 已给出应用目录时直接采信，否则由存储根拼接后探测可读性。
     * @returns {string} 应用数据目录；不存在时返回空字符串
     */
    function _appDataDir() {
        var given = _normalizeDir(_safeCall('getdira', [], ''));
        /* 原生 getdira() 就是"应用数据目录"的权威来源，直接采信即可。
           旧实现要求返回值匹配 BaiyunStudio.data|CloudNoteX 正则才认可，
           但 Android 11+ 分区存储下原生已改为返回应用专属外部目录
           （/storage/emulated/0/Android/data/<包名>/files/），
           不匹配该正则会被丢弃，转而猜测一个在 10+ 上不可写的旧公共路径。 */
        if (given) return given;
        var guess = _normalizeDir(_storageRoot() + 'BaiyunStudio.data/CloudNoteX/');
        return _dirReadable(guess) ? guess : '';
    }

    /**
     * 快捷路径的命中计数（检录结果里有该目录时才有值）。
     * @param {string} dir - 目录
     * @returns {number} 命中数
     */
    function _shortcutCount(dir) {
        if (!_scan || !_scan.dirHits || !dir) return 0;
        return _scan.dirHits[dir] || 0;
    }

    /**
     * 构建快捷路径分组：语义按「应用 / 存储 / 常用」划分，只列真实可读的目录并全局去重。
     * 桌面侧栏与窄屏抽屉共用这一份数据源。
     * @returns {Array<Object>} 分组数组
     */
    function _buildShortcutGroups() {
        var groups = [];
        var seen = {};
        function push(group, name, path, hint) {
            var dir = _normalizeDir(path);
            if (!dir || seen[dir]) return;
            seen[dir] = true;
            group.items.push({ name: name, path: dir, hint: hint || '' });
        }

        var app = { title: '应用', items: [] };
        push(app, '笔记数据', _appDataDir());
        if (app.items.length) groups.push(app);

        var storage = { title: '存储', items: [] };
        var root = _storageRoot();
        push(storage, '内部存储', root);
        ['Download', 'Documents', 'Pictures', 'DCIM', 'Movies', 'Music'].forEach(function (name) {
            var dir = _normalizeDir(root + name + '/');
            if (_dirReadable(dir)) push(storage, name, dir);
        });
        _rootDirs().forEach(function (dir) {
            if (dir === root || !_dirReadable(dir)) return;
            push(storage, _baseName(dir) || dir, dir);
        });
        if (storage.items.length) groups.push(storage);

        var common = { title: '常用', items: [] };
        push(common, '默认目录', (_current && _current.defaultDir) || '', '默认');
        push(common, '当前目录', _currentDir, '当前');
        if (common.items.length) groups.push(common);

        return groups;
    }

    /**
     * 取快捷路径分组：探测结果按「探测时的当前目录」缓存，
     * 当前目录变了才重建（否则「当前目录」项会一直停在打开面板那一刻）。
     * @returns {Array<Object>} 分组数组
     */
    function _shortcutGroups() {
        if (!_shortList || _shortList.dir !== _currentDir) {
            _shortList = { dir: _currentDir, groups: _buildShortcutGroups() };
        }
        return _shortList.groups;
    }

    /**
     * 跳转到快捷路径：不清空已选（跨目录多选必须保留），并收起搜索态再加载。
     * @param {string} path - 目标目录
     */
    function _gotoShortcut(path) {
        var dir = _normalizeDir(path);
        _closeSheet();
        if (!dir || dir === _currentDir) return;
        _currentDir = dir;
        _clearSearch();
        _closeSearchField();
        _load();
    }

    /** 打开窄屏目录抽屉：同步点亮顶栏入口，并把焦点交给第一个快捷项 */
    function _openSheet() {
        if (!_els.sheet) return;
        _renderSheet();
        _els.sheet.classList.add('open');
        _els.mask.classList.add('open');
        if (_els.dirBtn) _els.dirBtn.classList.add('on');
        _focusEl(_els.sheetBody ? _els.sheetBody.querySelector('.byc-fp-shortcut') : null);
    }

    /** 关闭窄屏目录抽屉：熄灭顶栏入口状态，焦点还给入口按钮 */
    function _closeSheet() {
        if (!_els.sheet) return;
        var wasOpen = _els.sheet.classList.contains('open');
        _els.sheet.classList.remove('open');
        _els.mask.classList.remove('open');
        if (_els.dirBtn) {
            _els.dirBtn.classList.remove('on');
            if (wasOpen) _focusEl(_els.dirBtn);
        }
    }

    /**
     * 渲染快捷路径到指定容器：桌面侧栏与窄屏抽屉共用同一实现，保证两处数据一致。
     * @param {HTMLElement} host - 容器
     */
    function _renderShortcutHost(host) {
        if (!host) return;
        host.innerHTML = '';
        var groups = _shortcutGroups();
        groups.forEach(function (group) {
            var title = document.createElement('div');
            title.className = 'byc-fp-side-title';
            title.textContent = group.title;
            host.appendChild(title);
            group.items.forEach(function (item) {
                var btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'byc-fp-shortcut';
                btn.setAttribute('data-path', item.path);
                btn.title = item.path;
                var name = document.createElement('span');
                name.className = 'byc-fp-shortcut-t';
                name.textContent = item.name;
                var right = document.createElement('span');
                right.className = 'byc-fp-shortcut-c';
                var count = _shortcutCount(item.path);
                right.textContent = count > 0 ? count + ' 项' : (item.hint || '目录');
                btn.appendChild(name);
                btn.appendChild(right);
                if (item.path === _currentDir) btn.classList.add('on');
                btn.addEventListener('click', function () { _gotoShortcut(item.path); });
                host.appendChild(btn);
            });
        });
    }

    /** 渲染桌面侧栏快捷路径 */
    function _renderShortcuts() {
        _renderShortcutHost(_els.side);
    }

    /** 渲染窄屏目录抽屉内容 */
    function _renderSheet() {
        _renderShortcutHost(_els.sheetBody);
    }

    /**
     * 为行补一条副行说明：搜索结果里同名文件可能遍布多个目录，必须标出父目录位置。
     * @param {HTMLElement} row - 行元素
     * @param {Object} item - 条目
     */
    function _fillRowHint(row, item) {
        var text = '';
        var searching = !!(_searchHits && _searchKeyword);
        if (item.isDir && item.hit) {
            /* 搜索结果里的目录行：先标位置再标命中数，否则同名目录分不清在哪一层 */
            var place = searching ? _relPath(_currentDir, item.path) : '';
            text = (place ? place + ' · ' : '') + item.hit + ' 个符合要求的文件';
        } else if (searching && item.path) {
            var rel = _relPath(_currentDir, _parentDir(item.path));
            text = rel || '当前目录';
        }
        if (!text) return;
        var meta = row.querySelector('.byc-fp-meta');
        if (!meta) return;
        var hint = document.createElement('span');
        hint.className = 'byc-fp-hint';
        hint.textContent = text;
        meta.appendChild(hint);
    }

    /**
     * 构建单个列表行。
     * @param {Object} item - 条目
     * @param {number} index - 条目索引
     * @param {boolean} isUp - 是否为「上级」行
     * @returns {HTMLElement} 行元素
     */
    function _makeRow(item, index, isUp) {
        var row = document.createElement('button');
        row.type = 'button';
        row.className = 'byc-fp-row';
        row.setAttribute('role', 'option');
        row.setAttribute('data-index', String(index));
        if (isUp) row.setAttribute('data-act', 'up');
        var selected = !isUp && _isSelected(item);
        if (selected) row.classList.add('selected');
        var icon = isUp ? ICON_UP : (item.isDir ? ICON_FOLDER : ICON_FILE);
        var check = (_current && _current.multiple && !isUp)
            ? '<span class="byc-fp-check">' + (selected ? '✓' : '') + '</span>' : '';
        var enter = (!isUp && item.isDir)
            ? '<span class="byc-fp-enter" data-act="enter" data-index="' + index + '" aria-label="进入目录">' + ICON_NEXT + '</span>' : '';
        row.innerHTML =
            '<span class="byc-fp-ic">' + icon + '</span>' +
            '<span class="byc-fp-meta"><span class="byc-fp-name"></span></span>' +
            '<span class="byc-fp-size">' + (isUp ? '' : _formatSize(item.size)) + '</span>' +
            check + enter;
        row.querySelector('.byc-fp-name').textContent = isUp ? '..' : item.name;
        /* 长文件名靠 CSS 省略号截断，这里补完整路径的工具提示，避免只能看到半截名 */
        row.title = isUp ? ('返回 ' + _parentDir(_currentDir)) : String(item.path || item.name);
        if (!isUp) _fillRowHint(row, item);
        return row;
    }

    /* ========== 选择与加载逻辑 ========== */

    /**
     * 判断条目是否已选。
     * @param {Object} item - 条目
     * @returns {boolean} 是否已选
     */
    function _isSelected(item) {
        for (var i = 0; i < _selected.length; i++) {
            if (_selected[i].path === item.path) return true;
        }
        return false;
    }

    /**
     * 切换条目选中状态。
     * @param {Object} item - 条目
     */
    function _toggleSelect(item) {
        var existing = -1;
        for (var i = 0; i < _selected.length; i++) {
            if (_selected[i].path === item.path) { existing = i; break; }
        }
        if (existing >= 0) {
            _selected.splice(existing, 1);
        } else {
            if (!(_current && _current.multiple)) _selected = [];
            _selected.push({
                path: item.path,
                name: item.name,
                size: item.size,
                isDir: item.isDir
            });
        }
        _renderList();
        _syncHead();
    }

    /**
     * 加载当前目录内容。
     */
    function _load() {
        if (!_root || !_current) return;
        if (_current.scope === 'global' && !_searchHits) {
            _loadGlobal();
            return;
        }
        var list = _listEntries(_currentDir);
        if (list === null) {
            _entries = [];
            _clearSearch();
            if (_els.pathText) _els.pathText.textContent = _currentDir || '（无可用目录）';
            _renderList('无法读取该目录，请返回上级或检查存储权限', true);
            _renderShortcuts();
            _syncHead();
            return;
        }
        _entries = list.filter(function (item) { return _entryVisible(item, _current); });
        if (_els.pathText) _els.pathText.textContent = _currentDir || '/';
        _renderList();
        _renderShortcuts();
        _syncHead();
    }

    /**
     * 全局检录视图加载：首次（或根变化）先扫描，之后目录切换只是过滤已检录结果。
     */
    function _loadGlobal() {
        if (!_current) return;
        var base = _normalizeDir((_scan && _scan.root) ? _scan.root
            : (_current.defaultDir || _currentDir || ''));
        if (!_scan || _scan.root !== base) {
            _entries = [];
            if (_els.pathText) _els.pathText.textContent = base || '/';
            _renderList('正在检录符合要求的文件…');
            _syncHead();
            var conf = _current;
            _scanFor(base, conf).then(function (scan) {
                if (!_isOpen || _current !== conf) return;
                if (!_currentDir) _currentDir = scan.root;
                _loadGlobalRender();
            });
            return;
        }
        _loadGlobalRender();
    }

    /** 用检录结果渲染当前目录层级。 */
    function _loadGlobalRender() {
        if (!_scan || !_current) return;
        if (!_currentDir) _currentDir = _scan.root;
        _entries = _entriesForDir(_currentDir);
        if (_els.pathText) _els.pathText.textContent = _currentDir || _scan.root;
        _renderList((_scan.files && _scan.files.length) ? '' : '没有找到符合要求的文件');
        _renderShortcuts();
        _syncHead();
    }

    /**
     * 全局检录模式下某一层级的可见条目：只保留含命中文件的目录与命中文件本身。
     * @param {string} dir - 目录路径
     * @returns {Array} 条目数组（目录在前，按名称排序）
     */
    function _entriesForDir(dir) {
        var out = [];
        if (!_scan) return out;
        var norm = _normalizeDir(dir);
        (_scan.dirs || []).forEach(function (d) {
            if (!d) return;
            if (_normalizeDir(_parentDir(d)) !== norm) return;
            out.push({ name: _baseName(d), path: d, isDir: true, size: -1,
                hit: (_scan.dirHits && _scan.dirHits[d]) || 0 });
        });
        (_scan.files || []).forEach(function (f) {
            if (_normalizeDir(_parentDir(f.path)) !== norm) return;
            out.push(f);
        });
        out.sort(function (a, b) {
            if (!!a.isDir !== !!b.isDir) return a.isDir ? -1 : 1;
            return String(a.name).localeCompare(String(b.name), 'zh-Hans-CN');
        });
        return out;
    }

    /**
     * 调用宿主原生文件选择器（webapp.pickfile），返回统一条目数组。
     * 原生选择器在未实现目录接口的宿主上仍然可用，是真正可靠的降级通道。
     * @param {string} dir - 初始目录
     * @returns {Promise<Array>} 条目数组；取消或不可用时为空数组
     */
    function _nativePick(dir) {
        return new Promise(function (resolve) {
            if (!(global.webapp && typeof global.webapp.pickfile === 'function')) {
                resolve([]);
                return;
            }
            var cbName = '__bycFpPick_' + Date.now() + '_' + Math.floor(Math.random() * 1000);
            var settled = false;
            var timer = null;
            var onFocus = null;
            var done = function (arr) {
                if (settled) return;
                settled = true;
                if (timer) clearTimeout(timer);
                if (onFocus) global.removeEventListener('focus', onFocus);
                try { delete global[cbName]; } catch (e) { global[cbName] = undefined; }
                resolve(arr || []);
            };
            /* 原生回调只在选中时触发，取消只能靠窗口焦点回归兜底 */
            timer = setTimeout(function () { done([]); }, 120000);
            onFocus = function () { setTimeout(function () { done([]); }, 1200); };
            global[cbName] = function (selectedPath) {
                if (!selectedPath) { done([]); return; }
                var size = _safeCall('gainsize', [selectedPath], -1);
                done([{
                    path: String(selectedPath),
                    name: _baseName(selectedPath),
                    size: typeof size === 'number' ? size : -1,
                    isDir: false
                }]);
            };
            global.addEventListener('focus', onFocus);
            try {
                global.webapp.pickfile(dir || '', cbName);
            } catch (e) {
                done([]);
            }
        });
    }

    /**
     * 在空态区域渲染可操作按钮：重试、使用系统文件选择器。
     * @param {HTMLElement} host - 空态容器
     */
    function _renderEmptyActions(host) {
        if (!host) return;
        var row = document.createElement('div');
        row.className = 'byc-fp-actions';
        var retry = document.createElement('button');
        retry.type = 'button';
        retry.className = 'byc-fp-btn';
        retry.textContent = '重试';
        retry.addEventListener('click', function () {
            var again = _resolveInitialDir((_current && _current.defaultDir) || '');
            if (again) {
                _currentDir = again;
                _load();
            } else {
                _renderError('仍无法读取存储目录：请先在系统设置中授予本应用存储权限');
            }
        });
        row.appendChild(retry);
        if (global.webapp && typeof global.webapp.pickfile === 'function') {
            var nativeBtn = document.createElement('button');
            nativeBtn.type = 'button';
            nativeBtn.className = 'byc-fp-btn primary';
            nativeBtn.textContent = '使用系统文件选择器';
            nativeBtn.addEventListener('click', function () {
                _nativePick(_currentDir || '').then(function (entries) {
                    if (!entries || !entries.length) return;
                    _finish(entries, 'confirm');
                });
            });
            row.appendChild(nativeBtn);
        }
        host.appendChild(row);
    }

    /**
     * 渲染不可用/不可读的错误态，并附带可操作入口。
     * @param {string} text - 错误文案
     */
    function _renderError(text) {
        if (!_els.list) return;
        _els.list.innerHTML = '';
        var box = document.createElement('div');
        box.className = 'byc-fp-empty';
        box.textContent = text;
        _els.list.appendChild(box);
        _renderEmptyActions(box);
    }

    /**
     * 渲染条目列表。
     * @param {string} emptyText - 空态文案
     * @param {boolean} withActions - 空态是否附带重试/原生选择器入口
     */
    function _renderList(emptyText, withActions) {
        if (!_els.list) return;
        _els.list.innerHTML = '';
        var source = _listSource();
        /* 搜索结果是跨目录的平铺列表，「..」在这里没有意义（当前目录已由路径栏说明） */
        var searching = !!(_searchHits || _searchKeyword);
        var base = (_current && _current.scope === 'global' && _scan && _scan.root) ? _scan.root : _currentDir;
        if (base && !searching) {
            _els.list.appendChild(_makeRow({ name: '..', path: _parentDir(base), isDir: true, size: -1 }, -1, true));
        }
        if (!source.length) {
            var empty = document.createElement('div');
            empty.className = 'byc-fp-empty' + (_searchLoading ? ' byc-fp-loading' : '');
            empty.textContent = emptyText || (_searchHits ? '没有匹配的文件' : '此目录中没有符合条件的文件');
            _els.list.appendChild(empty);
            /* 只有「读不到目录」才给重试/原生选择器入口；
               正常的空目录不该出现这些按钮，避免误导 */
            if (withActions) _renderEmptyActions(empty);
            return;
        }
        var limit = Math.min(source.length, MAX_RENDER);
        /* 批量插入：逐条 appendChild 会让每次插入都触发一次样式重算，
           600 项的目录在低端机上能卡出明显白帧；Fragment 一次性挂载只算一次 */
        var frag = document.createDocumentFragment();
        for (var i = 0; i < limit; i++) {
            frag.appendChild(_makeRow(source[i], i, false));
        }
        _els.list.appendChild(frag);
        var more = null;
        if (source.length > limit) {
            more = '仅显示前 ' + limit + ' 项，请用搜索或粘贴路径缩小范围';
        } else if (_scan && _scan.truncated && (_searchHits || (_current && _current.scope === 'global'))) {
            more = '检录结果过多已截断：可缩小默认目录，或改用搜索缩小范围';
        }
        if (more) {
            var tail = document.createElement('div');
            tail.className = 'byc-fp-empty';
            tail.textContent = more;
            _els.list.appendChild(tail);
        }
    }

    /**
     * 同步顶栏标题、路径与确认按钮（确认按钮位置与相册顶栏「完成」一致）。
     * 2.1.0 起标题区只有标题本身，不再拼副行文案。
     */
    function _syncHead() {
        if (!_current) return;
        if (_els.title) _els.title.textContent = _current.title || '选择文件';
        if (_els.pathText) _els.pathText.textContent = _currentDir || '/';
        if (_els.pathCount) {
            var cnt = _listSource().length;
            _els.pathCount.textContent = cnt ? String(cnt) + ' 项' : '';
        }
        if (_els.ok) {
            var label = _current.confirmText || _current.cancelText;
            if (_current.multiple && _selected.length) label = (_current.confirmText || '确定') + '（' + _selected.length + '）';
            _els.ok.textContent = label;
            var canConfirm = _current.mode === 'dir' ? !!(_currentDir && _currentDir.length) : _selected.length > 0;
            _els.ok.disabled = !canConfirm;
            _els.ok.title = canConfirm ? '' : (_current.mode === 'dir' ? '请先进入目标目录' : '请先选择文件');
        }
    }

    /* ========== 打开 / 关闭流程 ========== */

    /**
     * 完成并关闭选择器。
     * @param {Array} result - 结果数组
     * @param {string} type - confirm / cancel
     */
    function _finish(result, type) {
        if (!_isOpen) return;
        var pending = _pending;
        var opts = _current;
        _isOpen = false;
        _pending = null;
        _current = null;
        if (_root) {
            _root.classList.remove('open');
            _closeSheet();
            document.body.classList.remove('byc-fp-open');
            if (_root.parentNode) _root.parentNode.removeChild(_root);
        }
        if (_keyHandler) {
            document.removeEventListener('keydown', _keyHandler);
            _keyHandler = null;
        }
        if (_searchTimer) { clearTimeout(_searchTimer); _searchTimer = null; }
        _searchKeyword = '';
        _searchHits = null;
        _scan = null;
        _searchLoading = false;
        _scanPending = null;
        _shortList = null;
        if (pending) pending.resolve(result || []);
        if (opts) {
            if (type === 'confirm' && typeof opts.onConfirm === 'function') {
                try { opts.onConfirm(result || []); } catch (e) { console.warn(e); }
            } else if (type === 'cancel' && typeof opts.onCancel === 'function') {
                try { opts.onCancel(); } catch (e) { console.warn(e); }
            }
        }
    }

    /** 取消选择器（按取消处理，返回空数组） */
    function _cancel() {
        _finish([], 'cancel');
    }

    /** 确认选择 */
    function _confirm() {
        var opts = _current;
        if (!opts) return;
        var result = _selected.slice();
        if (!result.length && opts.mode === 'dir' && _currentDir) {
            result = [{
                path: _normalizeDir(_currentDir),
                name: _baseName(_currentDir),
                size: -1,
                isDir: true
            }];
        }
        _finish(result, 'confirm');
    }

    /**
     * 浏览器降级通道：无目录浏览接口时使用隐藏 input。
     * @param {Object} opts - 当前配置
     * @returns {Promise<Array>} 文件条目数组
     */
    function _fallbackOpen(opts) {
        /* 降级优先级：原生 pickfile（返回真实路径，可直接 gainfile 读取）
           → 浏览器 input[type=file]（返回 File 对象，由调用方 FileReader 处理） */
        if (global.webapp && typeof global.webapp.pickfile === 'function') {
            return _nativePick((opts && opts.defaultDir) || '');
        }
        return new Promise(function (resolve) {
            var inp = document.createElement('input');
            inp.type = 'file';
            inp.multiple = !!opts.multiple;
            var accept = [];
            (opts.extensions || []).forEach(function (ext) {
                var e = String(ext);
                if (e.charAt(0) !== '.') e = '.' + e;
                accept.push(e);
            });
            if (accept.length) inp.accept = accept.join(',');
            inp.style.display = 'none';
            document.body.appendChild(inp);
            _fallbackInput = inp;
            var settled = false;
            var cleanup = function () {
                if (inp.parentNode) inp.parentNode.removeChild(inp);
                if (_fallbackInput === inp) _fallbackInput = null;
                window.removeEventListener('focus', onFocus);
            };
            var done = function (files) {
                if (settled) return;
                settled = true;
                cleanup();
                resolve(files);
            };
            var onFocus = function () {
                setTimeout(function () { done([]); }, 400);
            };
            inp.addEventListener('change', function () {
                var files = [];
                var list = inp.files || [];
                for (var i = 0; i < list.length; i++) {
                    files.push({
                        path: '',
                        name: list[i].name,
                        size: list[i].size,
                        isDir: false,
                        file: list[i]
                    });
                }
                done(files);
            });
            window.addEventListener('focus', onFocus);
            inp.click();
        });
    }

    /* ========== 公开 API ========== */

    var API = {
        /**
         * 初始化插件（幂等）。
         * @param {Object} options - 配置
         * @returns {Object} 插件实例
         */
        init: function (options) {
            if (options && typeof options === 'object') {
                Object.keys(DEFAULTS).forEach(function (key) {
                    if (Object.prototype.hasOwnProperty.call(options, key)) {
                        _options[key] = options[key];
                    }
                });
            } else if (!_inited) {
                _options = {};
                Object.keys(DEFAULTS).forEach(function (key) { _options[key] = DEFAULTS[key]; });
            }
            _inited = true;
            _ensureStyle();
            return API;
        },

        /**
         * 销毁插件：关闭浮层、移除 DOM 与样式、清理状态。
         */
        destroy: function () {
            if (_isOpen) _finish([], 'cancel');
            document.body.classList.remove('byc-fp-open');
            if (_root && _root.parentNode) _root.parentNode.removeChild(_root);
            _root = null;
            _els = {};
            var style = document.getElementById(STYLE_ID);
            if (style && style.parentNode) style.parentNode.removeChild(style);
            if (_fallbackInput && _fallbackInput.parentNode) {
                _fallbackInput.parentNode.removeChild(_fallbackInput);
            }
            _fallbackInput = null;
            _options = {};
            _current = null;
            _entries = [];
            _selected = [];
            _currentDir = '';
            _sizeCache = {};
            _inited = false;
        },

        /**
         * 运行时更新配置。
         * @param {Object} options - 新配置
         * @returns {Object} 插件实例
         */
        update: function (options) {
            if (!options || typeof options !== 'object') return API;
            Object.keys(options).forEach(function (key) {
                if (Object.prototype.hasOwnProperty.call(options, key)) {
                    _options[key] = options[key];
                }
            });
            if (_isOpen && _current) {
                if (options.title) _els.title.textContent = options.title;
                if (options.confirmText || options.cancelText) _syncHead();
            }
            return API;
        },

        /** @returns {string} 版本号 */
        getVersion: function () { return VERSION; },

        /** @returns {boolean} 是否已初始化 */
        isInitialized: function () { return _inited; },

        /**
         * 当前环境是否支持目录浏览。
         * @returns {boolean} 支持返回 true
         */
        isSupported: function () {
            /* 目录浏览依赖 listfile；部分宿主只注入 stayfile 作为等价能力，
               与 AlbumPicker 的判定口径保持一致，避免误判为「不支持」 */
            return !!global.webapp && (typeof global.webapp.listfile === 'function' ||
                typeof global.webapp.stayfile === 'function');
        },

        /**
         * 打开文件选择器。
         * @param {Object} options - 本次调用配置（覆盖全局配置）
         * @returns {Promise<Array>} 文件条目数组；取消返回空数组
         */
        open: function (options) {
            if (!_inited) API.init();
            if (_isOpen) _finish([], 'cancel');
            var merged = {};
            Object.keys(DEFAULTS).forEach(function (key) { merged[key] = DEFAULTS[key]; });
            Object.keys(_options).forEach(function (key) { merged[key] = _options[key]; });
            if (options && typeof options === 'object') {
                Object.keys(options).forEach(function (key) { merged[key] = options[key]; });
            }
            merged.mode = merged.mode === 'dir' ? 'dir' : 'file';
            merged.multiple = !!merged.multiple;
            merged.scope = merged.scope === 'global' ? 'global' : 'dir';
            merged.extensions = _resolveExtensions(merged.extensions);
            /* 每次打开都重置检索/检录状态，避免上一次的结果泄漏到这一次 */
            _searchKeyword = '';
            _searchHits = null;
            _scan = null;
            _searchLoading = false;
            _scanPending = null;
            _shortList = null;

            if (!API.isSupported()) {
                if (typeof merged.onError === 'function') {
                    try { merged.onError(new Error('当前环境不支持目录浏览，已降级为浏览器文件选择')); } catch (e) {}
                }
                return _fallbackOpen(merged);
            }

            /* 存储权限由调用方统一管理；此处仅做提示，不抢占权限流程 */
            var bestow = _safeCall('bestow', [], true);
            if (bestow === false) _safeCall('rights', [], null);

            /* 原生优先：Android 11+ 分区存储下自绘面板 listfile 公共目录基本为空，
               用户翻半天看不到自己的文件。文件模式直接交给系统文档选择器——
               秒开、能访问所有位置、选中后自动复制到应用私有目录。
               目录模式仍用自绘面板（SAF 目录树授权不返回真实路径，映射代价大）。 */
            if (merged.mode !== 'dir' &&
                typeof global.webapp !== 'undefined' &&
                typeof global.webapp.pickfile === 'function' &&
                !merged.panelOnly) {
                return _nativePick(merged.defaultDir || _options.defaultDir || '');
            }

            var initial = _resolveInitialDir(merged.defaultDir || _options.defaultDir);
            if (!initial) {
                /* 目录全不可读时不静默降级：Android WebView 未实现
                   onShowFileChooser 时 input.click() 完全无反馈，
                   用户只会看到「点了没反应」。这里改为打开面板展示错误态，
                   并提供「重试」与「使用系统文件选择器」两个可操作入口。 */
                _current = merged;
                _currentDir = '';
                _selected = [];
                _entries = [];
                _buildRoot();
                _els.title.textContent = merged.title;
                _root.classList.add('open');
                document.body.classList.add('byc-fp-open');
                document.body.appendChild(_root);
                _isOpen = true;
                if (_els.pathText) _els.pathText.textContent = '（无法读取存储目录）';
                _renderError('无法读取存储目录：请检查本应用的存储权限');
                _syncHead();
                _focusEl(_root);
                _keyHandler = function (e) {
                    if (e.key !== 'Escape') return;
                    if (_handleBack()) return;
                    _cancel();
                };
                document.addEventListener('keydown', _keyHandler);
                if (typeof merged.onError === 'function') {
                    try { merged.onError(new Error('无法读取任何目录')); } catch (e) {}
                }
                return new Promise(function (resolve) {
                    _pending = { resolve: resolve, reject: function () {} };
                });
            }

            _current = merged;
            _currentDir = initial;
            _selected = [];
            _entries = [];
            _searchKeyword = '';
            _searchHits = null;
            _scan = null;
            _searchLoading = false;
            _scanPending = null;
            _shortList = null;
            _buildRoot();
            _els.title.textContent = merged.title;
            _root.classList.add('open');
            document.body.classList.add('byc-fp-open');
            document.body.appendChild(_root);
            _isOpen = true;
            _load();
            _syncHead();
            /* 焦点落到面板容器：桌面端键盘可直接操作，返回键分层处理也才有落点 */
            _focusEl(_root);
            _keyHandler = function (e) {
                if (e.key !== 'Escape') return;
                if (_handleBack()) return;
                _cancel();
            };
            document.addEventListener('keydown', _keyHandler);
            return new Promise(function (resolve, reject) {
                _pending = { resolve: resolve, reject: reject };
            });
        },

        /** 关闭当前选择器（按取消处理） */
        close: function () { if (_isOpen) _cancel(); },

        /**
         * 直接调用宿主原生文件选择器（不经过自绘面板）。
         * 适用于自绘面板不可用或调用方只想弹系统选择器的场景。
         * @param {string} dir - 初始目录
         * @returns {Promise<Array>} 条目数组；取消返回空数组
         */
        pickNative: function (dir) {
            return _nativePick(dir || _options.defaultDir || '');
        },

        /**
         * 设置默认目录。
         * @param {string} path - 目录路径
         * @returns {Object} 插件实例
         */
        setDefaultDir: function (path) {
            _options.defaultDir = _normalizeDir(path);
            return API;
        },

        /**
         * 读取文件为 base64。
         * @param {string} path - 文件路径
         * @returns {Promise<string>} base64 字符串
         */
        readFile: function (path) {
            if (!path) return Promise.resolve('');
            return Promise.resolve(_safeCall('gainfile', [path], null) || '');
        },

        /**
         * 读取文本文件为 UTF-8 字符串。
         * @param {string} path - 文件路径
         * @returns {Promise<string>} 文本内容
         */
        readText: function (path) {
            return API.readFile(path).then(function (b64) {
                return _b64ToText(b64);
            });
        },

        /**
         * 全局检录：递归扫描 rootDir 下所有符合 extensions/filter 的文件。
         * 使用方可在打开面板前预检、或用自己的 UI 呈现结果。
         * @param {string} [rootDir] - 扫描根目录（缺省用 defaultDir）
         * @param {Object} [options] - 同 open() 的筛选项：extensions/filter/showHidden/maxScan*
         * @returns {Promise<{root:string,files:Array,dirs:Array,dirHits:Object,truncated:boolean,scannedDirs:number}>}
         */
        scan: function (rootDir, options) {
            if (!_inited) API.init();
            var conf = {};
            Object.keys(DEFAULTS).forEach(function (k) { conf[k] = DEFAULTS[k]; });
            Object.keys(_options).forEach(function (k) { conf[k] = _options[k]; });
            if (options && typeof options === 'object') {
                Object.keys(options).forEach(function (k) { conf[k] = options[k]; });
            }
            conf.extensions = _resolveExtensions(conf.extensions);
            var root = rootDir || conf.defaultDir || _resolveInitialDir('') || '';
            return _scanTree(root, conf);
        },

        /**
         * 检索文件：scope:'global' 在检录结果里搜，scope:'dir' 在当前目录里搜。
         * @param {string} keyword - 关键词
         * @param {Object} [options] - { scope, limit }
         * @returns {Promise<{keyword:string,scope:string,hits:Array,total:number,truncated:boolean}>}
         */
        search: function (keyword, options) {
            if (!_inited) API.init();
            return _searchAll(keyword, options);
        },

        /**
         * 路径跳转：目录则返回该目录，文件则返回其所在目录并选中。
         * @param {string} path - 完整路径
         * @returns {Promise<{ok:boolean,isDir:boolean,path:string,error?:string}>}
         */
        jumpTo: function (path) {
            if (!_inited) API.init();
            return _doJump(path);
        },

        /** 扩展名预设表：把 'text' / 'note' 等语义名交给 extensions 即可展开 */
        PRESETS: EXT_PRESETS,

        /**
         * 状态快照（只读，不触发任何副作用）。
         * @returns {Object} 当前面板与检录状态
         */
        getState: function () {
            var src = _listSource();
            return {
                open: _isOpen,
                dir: _currentDir,
                scope: (_current && _current.scope) || 'dir',
                entries: src.length,
                selected: _selected.map(function (s) { return s.path; }),
                searching: !!_searchKeyword,
                searchLoading: !!_searchLoading,
                scanning: !!(_scanPending || (_current && _current.scope === 'global' && !_scan)),
                shortcuts: (_shortList ? _shortList.groups : []).map(function (group) {
                    return {
                        title: group.title,
                        items: group.items.map(function (item) { return item.path; })
                    };
                }),
                scan: _scan ? {
                    root: _scan.root,
                    sig: _scan.sig || '',
                    files: _scan.files.length,
                    dirs: _scan.dirs.length,
                    truncated: _scan.truncated,
                    scannedDirs: _scan.scannedDirs
                } : null
            };
        },

        /**
         * 诊断快照：供开发期 UI 对齐实测读取几何与令牌，不参与业务选择流程。
         * @returns {Object} 关键控件 rect、CSS 变量值与断点信息
         */
        __uiProbe: function () {
            if (!_root || !_isOpen) return { open: false };
            var tokens = ['--surface', '--ink', '--ink2', '--line', '--bg2', '--accent',
                '--font-b', '--font-d', '--sat', '--sab'];
            var style = getComputedStyle(document.documentElement);
            var values = {};
            tokens.forEach(function (t) { values[t] = style.getPropertyValue(t).trim(); });
            var rects = {};
            var sels = {
                root: '#' + ROOT_ID,
                head: '.byc-fp-head',
                close: '.byc-fp-close',
                title: '.byc-fp-title',
                ok: '.byc-fp-ok',
                bar: '.byc-fp-bar',
                path: '.byc-fp-path',
                dirBtn: '[data-act="dirs"]',
                up: '[data-act="up"]',
                searchBtn: '[data-act="search"]',
                searchField: '[data-field="search"]',
                jumpField: '[data-field="jump"]',
                side: '.byc-fp-side',
                main: '.byc-fp-main',
                list: '.byc-fp-list',
                sheet: '.byc-fp-sheet',
                mask: '.byc-fp-mask',
                help: '.byc-fp-help'
            };
            Object.keys(sels).forEach(function (k) {
                var el = k === 'root' ? _root : _root.querySelector(sels[k]);
                if (!el) { rects[k] = null; return; }
                var r = el.getBoundingClientRect();
                var cs = getComputedStyle(el);
                rects[k] = {
                    x: Math.round(r.x), y: Math.round(r.y),
                    w: Math.round(r.width), h: Math.round(r.height),
                    radius: cs.borderRadius, font: cs.fontSize,
                    display: cs.display
                };
            });
            return {
                open: true,
                viewport: { w: window.innerWidth, h: window.innerHeight },
                breakpoint900: window.matchMedia('(min-width:900px)').matches,
                tokens: values,
                rects: rects,
                styleIdPresent: !!document.getElementById(STYLE_ID)
            };
        }
    };

    /* @endregion */
    /* ========== 挂载命名空间 ========== */
    global.BaiyunStudio.FilePicker = API;

})(window);
