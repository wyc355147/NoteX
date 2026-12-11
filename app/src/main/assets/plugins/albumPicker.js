/*
 * @file       plugins/albumPicker.js
 * @description 系统相册图片选择器,支持多选、缩略图懒加载与图片预览插件原生握手
 * @version     1.3.2
 *
 * ============================================================
 *  BaiyunStudio 全局统一插件
 * ============================================================
 *
 * 【插件名称】相册选择器
 * 【功能概述】以系统 MediaStore 索引为主通道、目录遍历为降级通道,读取设备内
 *             全部图片并按文件夹与日期分组展示;支持多选、懒加载与图片读取
 *             (含等比压缩),对外只暴露一个干净的 Promise 接口。与 ImageViewer
 *             同时加载且配置时,通过 BaiyunStudio 注册中心自动握手:长按单元格
 *             或点按预览按钮进入全屏预览,预览页可直接勾选且状态与主网格同步。
 * 【引入方式】<script src="plugins/albumPicker.js"></script>
 *
 * 【快速使用】
 *   // 示例 1:选择图片(返回绝对路径数组,取消返回空数组)
 *   BaiyunStudio.AlbumPicker.pick({ max: 9 }).then(function (paths) {
 *       console.log(paths);
 *   });
 *
 *   // 示例 2:直接读取为可直接用于 <img src> 的数据地址
 *   BaiyunStudio.AlbumPicker.toDataURL('/storage/emulated/0/DCIM/a.jpg', {
 *       edge: 1280, quality: 0.82
 *   }).then(function (dataURL) { console.log(dataURL.length); });
 *
 *   // 示例 3:回调式打开(兼容老代码)
 *   BaiyunStudio.AlbumPicker.init().open({ max: 1 }, function (paths) {});
 *
 * 【暴露 API】
 *   - init(options)                  初始化插件(幂等,返回 this)
 *   - update(options)                运行时更新配置
 *   - destroy()                      销毁:移除 DOM、样式、事件与定时器
 *   - getVersion()                   获取版本号
 *   - isInitialized()                是否已初始化
 *   - isSupported()                  当前环境能否读取相册
 *   - pick(options)                  打开选择器,返回 Promise<路径数组>
 *   - open(options, callback)        回调式打开
 *   - close()                        关闭选择器
 *   - toDataURL(path, options)       读取图片为数据地址(默认等比压缩)
 *   - getPreviewContext()            握手协议:返回当前可见图片与勾选状态
 *   - togglePath(path)               握手协议:与网格共用同一套勾选逻辑
 *   - registerPreviewController(c)   握手协议:注册预览控制器
 *   - isPreviewAvailable()           是否已与图片预览插件握手
 *
 * 【依赖说明】
 *   - 无外部依赖。
 *   - 私有接口(均做存在性检测与 try-catch 保护,缺失时自动降级):
 *     webapp.runJava / webapp.listfile / webapp.stayfile /
 *     webapp.gainfile / webapp.getdira / webapp.toast
 *
 * 【兼容性】
 *   - 现代浏览器 / WebApp WebView / Android 5.0+
 *   - 非 WebApp 环境:isSupported() 返回 false,调用方应自行降级
 *
  * 【变更记录】
  *   1.3.2 稳定性修复(快速切文件夹全灰):
  *     1) 活跃 job 改为显式集合 + 网格重建时强制结算,probe/单元格图片双超时兜底,
  *        切文件夹不再因脱离文档的 img 不派发 load/error 而泄漏并发槽位。
  *     2) 缩略图 Blob URL 按网格代次归属,淘汰只回收未引用的旧代 URL;
  *        熔断改为时间窗退避且每次重建自动复位,不再永久走原图。
  *     3) 实测确认 createImageBitmap 需要 gainfile base64,在本项目 10MB 图上
  *        反而增加字符串拷贝开销,不引入;保留已生效的 decoding=async 与小图缓存。
  *   1.3.1 握手即时生效修复:
 *     1) 脚本加载即向 BaiyunStudio.registry 发布握手对象,不再依赖 open/init 调用;
 *        双方任意脚本顺序都能在首次打开选择器时握上手,预览入口立即可见。
 *     2) 浮层重建时重新应用已握手的预览控制器,重开后入口不会消失。
 *   1.3.0 性能优化 + 插件握手(接口向后兼容):
 *     1) 缩略图生成结果由 canvas.toDataURL 改为 Blob URL(WebP/JPEG 优先),
 *        取消 base64 编码与多份大字符串拷贝;缓存淘汰、重建与 destroy 时统一
 *        URL.revokeObjectURL,避免内存泄漏;不支持 Blob 时熔断回退原图。
 *     2) 缩略图加载队列改双优先级:视口内任务优先出队,视口外任务每帧最多放行
 *        2 个,IntersectionObserver 命中带输入框内优先标记,滚动时不再被远处
 *        排队任务抢走解码带宽;保留 6 路并发与 token 作废机制。
 *     3) 通过 BaiyunStudio 注册中心与 ImageViewer 自动握手:单元格右上角新增
 *        预览按钮与长按手势,进入全屏预览;预览页支持勾选、前后导航,勾选直接
 *        调用本插件 togglePath,与主网格、顶栏计数双向同步。
 *   1.2.0 性能专项(接口与行为保持兼容):
 *     1) 新增缩略图生成与内存 LRU 缓存(短边约 240px):网格不再把原图直接塞给
 *        <img>,改为离屏解码一次→缩到小图→缓存数据地址;缓存命中时零解码。
 *        老 WebView 上 canvas 被 taint 或 dataURL 不可用时自动熔断,回退原
 *        file:// 加载,界面与 1.1.3 一致,不会白屏。
 *     2) 选择计数 _selCount 与可见数 _visibleCount 改为增量维护,_syncUI 不再
 *        遍历全部单元格;点击只重绘自身与该序号之后的徽标。
 *     3) 侧栏文件夹列表与抽屉列表按签名短路,内容未变时不重建 innerHTML。
 *     4) 压缩与缩略图统一复用同一个离屏 canvas,不再逐张 createElement。
 *   1.1.3 压缩链路稳定性修复。
 *
 * ============================================================
 */
(function (global) {
    'use strict';

    global.BaiyunStudio = global.BaiyunStudio || {};

    /* @region 常量与运行时状态 */
    /* ========== 常量与配置 ========== */

    /** 插件版本号 */
    var VERSION = '1.3.2';
    /** 注入样式表使用的 DOM id */
    var STYLE_ID = 'byc-album-picker-style';
    /** 浮层根节点 id */
    var ROOT_ID = 'bycAlbumPicker';
    /** 默认配置(可通过 init/update/pick 覆盖) */
    var DEFAULTS = {
        max: 9,                     // 单次最多可选张数
        mediaLimit: 3000,           // MediaStore 单次最多读取条数
        cacheMs: 30000,             // 索引缓存有效期
        javaTimeout: 6000,          // Java 桥接超时(毫秒)
        scanDepth: 5,               // 目录遍历降级时的最大深度
        scanFiles: 1200,            // 目录遍历降级时的最多文件数
        readEdge: 1280,             // 读取图片时的长边上限(px)
        readQuality: 0.82,          // JPEG 质量
        readMaxBytes: 1200 * 1024,  // 数据地址长度上限,超出再压一轮
        title: '选择图片',
        preview: true            // 与 ImageViewer 握手后是否启用单元格预览入口
    };
    /** 目录遍历降级时需要跳过的目录关键字(小写匹配) */
    var BLACKLIST = [
        'android', 'tencent', 'lost+found', 'system', 'data',
        'miui', 'com.', 'alipay', 'thumbnails', 'cache'
    ];
    /** 图片扩展名 */
    var IMAGE_RE = /\.(jpe?g|png|webp|gif|bmp)$/i;
    /** 文件名中的时间戳(用于降级扫描时排序) */
    var TIME_RE = /(20\d{2})[-_]?(\d{2})[-_]?(\d{2})[-_]?(\d{2})[-_]?(\d{2})[-_]?(\d{2})/;

    /* ========== 运行时状态 ========== */

    /** 合并后的配置 */
    var _options = {};
    /** 是否已初始化 */
    var _inited = false;
    /** 浮层根节点 */
    var _root = null;
    /** 常用子节点引用 */
    var _els = {};
    /** 当前索引到的图片 [{path,folder,mtime}] */
    var _files = [];
    /** 文件夹统计 [{name,count}] */
    var _folders = [];
    /** 索引缓存时间戳与配置键(配置变化即失效) */
    var _cacheAt = 0;
    var _cacheKey = '';
    /** 已选路径(保留顺序,决定徽标序号) */
    var _selected = [];
    /** 已选数量(与 _selected.length 同步的增量计数器,供 O(1) 同步 UI) */
    var _selCount = 0;
    /** 单元格索引 path -> element */
    var _cells = {};
    /** 当前文件夹过滤('all' 或文件夹名) */
    var _folder = 'all';
    /** 当前文件夹下的图片数(渲染时算一次,_syncUI 直接读,避免反复过滤) */
    var _visibleCount = 0;
    /** 侧栏文件夹列表 / 抽屉列表的渲染签名(相同则跳过重建) */
    var _foldersSig = '';
    var _sheetSig = '';
    /** 打开状态 */
    var _isOpen = false;
    /** 结果回调 */
    var _callback = null;
    /** Java 回调序号 */
    var _javaSeq = 0;
    /** 懒加载观察器 */
    var _observer = null;
    var _lazyTimer = null;
    var _renderToken = 0;
    /* 原图解码并发闸门:相册动辄上千张,一次性把 src 全赋给 img 会让
       WebView 同时解码上千张原图,中低端机直接卡死;排队后按上限放行 */
    var _loadQueue = [];
    var _loading = 0;
    var LOAD_MAX = 6;
    /** 活跃 job 集合(Set 仅用于精确结算:重建时逐个强制 settle,不依赖 img 事件) */
    var _activeJobs = new Set();
    /** 单个缩略图任务最长等待:超时后归还槽位并回退原图,避免 WebView 不回调导致永久卡死 */
    var LOAD_TIMEOUT = 8000;
    /** 放行循环重入保护:缓存命中会同步结算,避免 settle 里递归再进 while */
    var _pumping = false;
    /* 单帧最多铺 48 个单元格:相册动辄上千张,一次性建 DOM 会卡住主线程 */
    var RENDER_CHUNK = 48;
    /** 每帧最多放行的视口外缩略图任务,避免把解码带宽全给远处预取项 */
    var BACKGROUND_PER_FRAME = 2;

    /* 缩略图:网格里直接把原图 file:// 路径赋给 <img> 时,WebView 必须解码
       4000px 的原图(几十 MB/张),上千个单元格叠在一起必然卡顿甚至 OOM。
       改为离屏解码一次 → 缩到短边 240px → 数据地址交回网格,原图位图随即可回收;
       再次滚回同一张时直接命中缓存,零解码 */
    /** 缩略图目标短边(px) */
    var THUMB_EDGE = 240;
    /** 缩略图画布总像素上限(超长宽比特大图的兜底守护,避免画布本身撑爆内存) */
    var THUMB_MAX_PIXELS = 640 * 640;
    /** 缩略图编码质量 */
    var THUMB_QUALITY = 0.7;
    /** 压缩/缩略图共用的画布长边硬顶:调用方传超大 edge 也不会画出千万像素的画布 */
    var MAX_CANVAS_EDGE = 2048;
    /** 缩略图内存缓存上限:240px 小图约 8~15KB,120 项合计约 1.5MB */
    var THUMB_CACHE_MAX = 120;
    /** 缩略图缓存 key -> {url,blob,gen,refs}(Map 按插入序,命中后重插即为 LRU 效果) */
    var _thumbCache = new Map();
    /** 当前网格代次:缓存项与 Blob URL 按代归属,重建时统一回收上一代 */
    var _thumbGen = 0;
    /** 缩略图退避熔断:连续失败达到阈值后暂停一段时间再试,不再永久走原图 */
    var _thumbFails = 0;
    var THUMB_FAIL_MAX = 3;
    var THUMB_BACKOFF_MS = 8000;
    var _thumbBrokenUntil = 0;
    /** 缩略图通道是否处于退避期(原 _thumbBroken 改为可恢复) */
    function _thumbBroken() { return Date.now() < _thumbBrokenUntil; }
    /** 复用的离屏 canvas 与上下文(逐张 createElement 会不断触发 GC) */
    var _canvas = null;
    var _ctx = null;
    /** 搜索防抖句柄 */
    var _searchTimer = 0;
    /** 文档级键盘监听(打开期间才挂载) */
    var _onKeyDown = null;
    /** 文档级长按计时器与当前目标(按住单元格进入预览,不误触勾选) */
    var _pressTimer = 0;
    var _pressPath = '';
    /** 当前已握手的预览控制器 */
    var _previewController = null;
    /** 已注册到 BaiyunStudio 的握手对象 */
    var _handshakeRegistered = false;
    /** 注册中心使用的握手名(与 ImageViewer 约定) */
    var HANDSHAKE_NAME = 'AlbumPickerPreview';

    /* @endregion */
    /* @region 私有工具函数 */
    /* ========== 私有工具函数 ========== */

    /**
     * 描述:HTML 转义,避免文件夹名等外部文本注入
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
     * 描述:判断当前是否处于可读取本地文件的 WebApp 环境
     * @returns {boolean} 是否可用
     */
    function _isWebapp() {
        return typeof global.webapp !== 'undefined' && global.webapp !== null;
    }

    /**
     * 描述:安全调用 webapp 私有接口(统一做存在性检测与异常兜底)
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
            console.warn('[AlbumPicker] webapp.' + method + ' 调用失败:', e);
            return fallback;
        }
    }

    /**
     * 描述:统一提示,优先使用原生 Toast,其次控制台
     * @param {string} message - 提示文案
     */
    function _toast(message) {
        var handled = false;
        if (_isWebapp() && typeof global.webapp.toast === 'function') {
            try {
                global.webapp.toast(message);
                handled = true;
            } catch (e) {
                handled = false;
            }
        }
        if (!handled && global.console) console.info('[AlbumPicker] ' + message);
    }

    /**
     * 描述:合并配置(浅合并,未提供的项保持原值)
     * @param {Object} base - 基础配置
     * @param {Object} extra - 覆盖配置
     * @returns {Object} 合并结果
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
     * 描述:把毫秒时间戳格式化为中文日期(用于分组标题)
     * @param {number} mtime - 毫秒时间戳
     * @returns {string} 形如「2026年10月31日」
     */
    function _dateLabel(mtime) {
        var d = new Date(mtime || 0);
        if (isNaN(d.getTime()) || (mtime || 0) <= 0) return '未知日期';
        return d.getFullYear() + '年' + (d.getMonth() + 1) + '月' + d.getDate() + '日';
    }

    /**
     * 描述:按扩展名推导图片 MIME
     * @param {string} path - 文件路径
     * @returns {string} MIME 字符串
     */
    /**
     * 描述:调用原生缩放解码(webapp.readImageScaled),回传 data:image/jpeg;base64,…
     * 解码、采样与压缩全部在原生 IO 线程完成,只把压好的小图交给 WebView。
     * @param {string} path - 图片路径或 content:// 地址
     * @param {number} edge - 目标长边
     * @param {number} quality - JPEG 质量 0–1
     * @returns {Promise<string>} 成功返回数据地址,失败/超时返回空串
     */
    function _nativeScaled(path, edge, quality) {
        return new Promise(function (resolve) {
            var cbName = 's' + (++_javaSeq) + '_' + String(Date.now()).slice(-6);
            var done = false;
            var timer = 0;

            function finish(payload) {
                if (done) return;
                done = true;
                if (timer) { clearTimeout(timer); timer = 0; }
                delete AP._cb[cbName];
                var s = typeof payload === 'string' ? payload : '';
                if (!s || s.indexOf('ERROR:') === 0) { resolve(''); return; }
                resolve(s.indexOf('data:') === 0 ? s : '');
            }

            AP._cb[cbName] = finish;
            timer = setTimeout(function () { finish(''); }, 20000);
            try {
                global.webapp.readImageScaled(path, edge, Math.round(quality * 100), cbName);
            } catch (e) {
                finish('');
            }
        });
    }

    function _mimeOf(path) {
        var lower = String(path || '').toLowerCase();
        if (/\.png$/.test(lower)) return 'image/png';
        if (/\.webp$/.test(lower)) return 'image/webp';
        if (/\.gif$/.test(lower)) return 'image/gif';
        if (/\.bmp$/.test(lower)) return 'image/bmp';
        return 'image/jpeg';
    }

    /**
     * 描述:base64 转 UTF-8 文本(Java 侧以 UTF-8 编码 JSON 后 Base64 回传)
     * @param {string} base64 - Base64 字符串
     * @returns {string} 解码后的文本,失败返回 ERROR 前缀串
     */
    function _decodeBase64(base64) {
        try {
            var binary = global.atob(base64);
            var bytes = new Uint8Array(binary.length);
            var i;
            for (i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
            return new TextDecoder('utf-8').decode(bytes);
        } catch (e) {
            console.error('[AlbumPicker] Base64 解码失败:', e);
            return 'ERROR:decode';
        }
    }

    /**
     * 描述:把图片数据地址等比压缩(先铺白底,避免 PNG 透明区在深色主题下发黑)
     * @param {string} dataURL - 原始数据地址
     * @param {number} edge - 长边上限
     * @param {number} quality - JPEG 质量
     * @returns {Promise<string>} 压缩后的数据地址,失败返回空串
     */
    function _downscale(dataURL, edge, quality) {
        return new Promise(function (resolve) {
            var img = new Image();
            img.onload = function () {
                img.onload = null;
                img.onerror = null;
                try {
                    var w = img.naturalWidth || img.width;
                    var h = img.naturalHeight || img.height;
                    if (!w || !h) {
                        resolve(dataURL);
                        return;
                    }
                    /* 长边上限再夹一层硬顶:edge 由调用方给,不能让它把画布撑爆 */
                    var limit = Math.min(edge > 0 ? edge : DEFAULTS.readEdge, MAX_CANVAS_EDGE);
                    var scale = Math.min(1, limit / Math.max(w, h));
                    if (scale >= 1 && /^data:image\/jpeg/.test(dataURL)) {
                        resolve(dataURL);
                        return;
                    }
                    var cw = Math.max(1, Math.round(w * scale));
                    var ch = Math.max(1, Math.round(h * scale));
                    /* 复用同一个离屏画布:每张图都 createElement 会持续制造垃圾 */
                    var canvas = _getCanvas(cw, ch);
                    if (!canvas) {
                        resolve(dataURL);
                        return;
                    }
                    _ctx.fillStyle = '#FFFFFF';
                    _ctx.fillRect(0, 0, cw, ch);
                    _ctx.drawImage(img, 0, 0, cw, ch);
                    var out = canvas.toDataURL('image/jpeg', quality);
                    /* 断开解码位图引用:原图可能有几十 MB,早一点让 WebView 回收 */
                    img.src = 'data:,';
                    resolve(out);
                } catch (e) {
                    console.warn('[AlbumPicker] 压缩失败,回退原图:', e);
                    resolve(dataURL);
                }
            };
            img.onerror = function () {
                resolve('');
            };
            img.src = dataURL;
        });
    }

    /**
     * 描述:取得复用的离屏画布并按需设定尺寸(重设尺寸会清空画布内容)
     * @param {number} w - 目标宽
     * @param {number} h - 目标高
     * @returns {HTMLCanvasElement|null} 画布,环境不支持 2D 上下文时返回 null
     */
    function _getCanvas(w, h) {
        /* 约定:"取画布 → 绘制 → toDataURL"必须在同一个同步块内完成。
           JS 单线程保证期间不会有别的回调插进来改画布尺寸,因此可以安全复用 */
        if (!_canvas) {
            try {
                _canvas = document.createElement('canvas');
                _ctx = _canvas.getContext('2d');
            } catch (e) {
                _canvas = null;
                _ctx = null;
            }
        }
        if (!_canvas || !_ctx) return null;
        _canvas.width = w;
        _canvas.height = h;
        return _canvas;
    }

    /**
     * 描述:按短边目标计算缩略图尺寸(不放大原图,并对超长宽比做总像素守护)
     * @param {number} w - 原图宽
     * @param {number} h - 原图高
     * @returns {{w: number, h: number}} 目标尺寸(至少 1px)
     */
    function _thumbRect(w, h) {
        var scale = 1;
        var shortEdge = Math.min(w, h);
        if (shortEdge > THUMB_EDGE) scale = THUMB_EDGE / shortEdge;
        var cw = Math.max(1, Math.round(w * scale));
        var ch = Math.max(1, Math.round(h * scale));
        var pixels = cw * ch;
        /* 长截图/全景这类极端宽高比:按短边算很合理,但总像素仍可能失控 */
        if (pixels > THUMB_MAX_PIXELS) {
            var ratio = Math.sqrt(THUMB_MAX_PIXELS / pixels);
            cw = Math.max(1, Math.round(cw * ratio));
            ch = Math.max(1, Math.round(ch * ratio));
        }
        return { w: cw, h: ch };
    }

    /**
     * 描述:记一次缩略图失败,连续失败达到阈值即熔断整条缩略图通道
     * @param {string} note - 失败原因(仅用于日志)
     */
    function _thumbFail(note) {
        _thumbFails++;
        var until = Date.now() + THUMB_BACKOFF_MS * Math.min(4, Math.ceil(_thumbFails / THUMB_FAIL_MAX));
        /* 只在进入退避的这一次报日志:并发 6 路同时失败时不该刷屏。
           退避到期会自动重试,网格重建也立即复位,不再是永久熔断 */
        if (!_thumbBroken() && until > _thumbBrokenUntil) {
            _thumbBrokenUntil = until;
            console.warn('[AlbumPicker] 缩略图暂不可用,' + Math.round(THUMB_BACKOFF_MS / 1000) +
                '秒后重试,期间回退原图:', note);
        } else if (_thumbBrokenUntil < until) {
            _thumbBrokenUntil = until;
        }
    }

    /**
     * 描述:把已解码的原图缩成缩略图 Blob URL(优先 webp/jpeg,老 WebView 退 dataURL)
     * @param {HTMLImageElement} img - 已触发 onload 的原图(尺寸已就绪)
     * @returns {Object|null} {url,blob};失败或画布被污染时返回 null
     */
    function _makeThumb(img) {
        try {
            var w = img.naturalWidth || img.width;
            var h = img.naturalHeight || img.height;
            if (!w || !h) return null;
            var rect = _thumbRect(w, h);
            var canvas = _getCanvas(rect.w, rect.h);
            if (!canvas) return null;
            /* 铺白底:PNG 透明区在深色主题下不会发黑 */
            _ctx.fillStyle = '#FFFFFF';
            _ctx.fillRect(0, 0, rect.w, rect.h);
            _ctx.drawImage(img, 0, 0, rect.w, rect.h);

            /* 先探测 webp 是否真的可用(部分 WebView 收到 webp 参数会静默回 PNG) */
            var mime = 'image/jpeg';
            try {
                if (canvas.toDataURL('image/webp', THUMB_QUALITY).indexOf('data:image/webp') === 0) {
                    mime = 'image/webp';
                }
            } catch (eProbe) { /* 不支持 webp */ }

            /* canvas→Blob→ObjectURL:网格里直接挂 blob: 短地址,不再把几十 KB 的
               base64 字符串重复存进 Map 和 DOM 属性。必须在同一同步块内完成编码,
               才能安全复用离屏画布(异步 toBlob 回调时画布可能已被别的任务改尺寸) */
            if (typeof canvas.toBlob === 'function' &&
                typeof global.URL !== 'undefined' && typeof global.URL.createObjectURL === 'function') {
                var blob = null;
                try {
                    var data = canvas.toDataURL(mime, THUMB_QUALITY);
                    var parts = data.split(',');
                    if (parts.length === 2 && parts[0].indexOf('base64') >= 0 && global.atob && global.Blob) {
                        var binary = global.atob(parts[1]);
                        var bytes = new Uint8Array(binary.length);
                        var i;
                        for (i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
                        blob = new global.Blob([bytes], { type: mime });
                    }
                } catch (eBlob) { blob = null; }
                if (blob) {
                    var url = global.URL.createObjectURL(blob);
                    if (url) {
                        _thumbFails = 0;
                        _thumbBrokenUntil = 0;
                        return { url: url, blob: true, gen: _thumbGen, refs: 0 };
                    }
                }
            }

            /* 老 WebView 无 Blob/ObjectURL:保留 dataURL 通道,行为等价 1.2.0 */
            var out = '';
            try {
                out = canvas.toDataURL('image/jpeg', THUMB_QUALITY);
            } catch (e2) {
                out = '';
            }
            if (!out || out.indexOf('data:') !== 0) {
                _thumbFail('编码结果为空');
                return null;
            }
            _thumbFails = 0;
            _thumbBrokenUntil = 0;
            return { url: out, blob: false, gen: _thumbGen, refs: 0 };
        } catch (e) {
            /* file:// 图片在部分 WebView 上会把画布标记为 tainted,toDataURL 抛
               SecurityError。计次熔断:连续失败若干张后判定环境不支持缩略图,
               此后直接加载原图,不再逐张白试一遍(等价于 1.1.3 的行为) */
            _thumbFail(e);
            return null;
        }
    }

    /**
     * 描述:构造缩略图缓存键(路径 + 修改时间,同名文件被覆盖后自动失效)
     * @param {string} path - 图片路径
     * @param {number} mtime - 修改时间(毫秒)
     * @returns {string} 缓存键
     */
    function _thumbKey(path, mtime) {
        return String(path || '') + '|' + String(mtime || 0);
    }

    /** 当前代已淘汰、但 DOM 可能仍引用的 blob URL,等网格重建时统一回收 */
    var _retiredUrls = [];

    /**
     * 描述:释放一个缓存项(Blob URL 必须主动 revoke,否则页面关闭前一直占内存)
     * 注意:仍属于当前网格代次的 URL 不能 revoke —— 它可能还挂在已渲染单元格的
     * img.src 上,提前回收会让那些单元格永久显示"加载失败"。这类项只从缓存移除,
     * 由网格重建时的 _thumbCollect 统一回收。
     * @param {Object} entry - {url,blob,gen}
     * @param {boolean} force - destroy/强制清理时忽略代次直接回收
     */
    function _thumbRelease(entry, force) {
        if (!entry || !entry.blob || !global.URL || typeof global.URL.revokeObjectURL !== 'function') return;
        if (!force && entry.gen >= _thumbGen) {
            _retiredUrls.push(entry.url);
            return;
        }
        try { global.URL.revokeObjectURL(entry.url); } catch (e) { /* 忽略 */ }
    }

    /**
     * 描述:回收所有已不属于当前网格代次的 Blob URL(含被 LRU 淘汰但仍被 DOM 引用的)
     */
    function _thumbCollect() {
        _thumbCache.forEach(function (entry, key) {
            if (!entry || entry.gen >= _thumbGen) return;
            _thumbRelease(entry, true);
            _thumbCache.delete(key);
        });
        for (var i = 0; i < _retiredUrls.length; i++) {
            try { global.URL.revokeObjectURL(_retiredUrls[i]); } catch (e) { /* 忽略 */ }
        }
        _retiredUrls.length = 0;
    }

    /**
     * 描述:读取缩略图缓存,命中后把该项移到 Map 末尾以维持 LRU 顺序
     * @param {string} key - 缓存键
     * @returns {Object|null} {url,blob},未命中返回 null
     */
    function _thumbGet(key) {
        if (!key || !_thumbCache.has(key)) return null;
        var value = _thumbCache.get(key);
        _thumbCache.delete(key);
        _thumbCache.set(key, value);
        return value || null;
    }

    /**
     * 描述:写入缩略图缓存,超出上限时淘汰最久未命中的一项并释放 Blob URL
     * @param {string} key - 缓存键
     * @param {Object} entry - {url,blob}
     */
    function _thumbPut(key, entry) {
        if (!key || !entry || !entry.url) return;
        if (_thumbCache.has(key)) _thumbRelease(_thumbCache.get(key), true);
        _thumbCache.delete(key);
        _thumbCache.set(key, entry);
        while (_thumbCache.size > THUMB_CACHE_MAX) {
            var oldest = _thumbCache.keys().next();
            if (oldest.done) break;
            _thumbRelease(_thumbCache.get(oldest.value));
            _thumbCache.delete(oldest.value);
        }
    }

    /**
     * 描述:清空缩略图缓存并回收全部 Blob URL,复位画布与熔断状态
     */
    function _thumbClear() {
        _thumbCache.forEach(function (entry) { _thumbRelease(entry, true); });
        _thumbCache.clear();
        _retiredUrls.length = 0;
        _canvas = null;
        _ctx = null;
        _thumbFails = 0;
        _thumbBrokenUntil = 0;
    }

    /* @endregion */
    /* @region 样式与图标注入 */
    /* ========== 样式注入(MD3 + 项目令牌) ========== */

    /**
     * 描述:注入插件样式(仅一次)。配色全部取自项目令牌,令牌缺失时使用 MD3 兜底色,
     *       因此 Light/Dark 主题随宿主 html[data-theme] 自动适配。
     */
    function _injectStyle() {
        if (document.getElementById(STYLE_ID)) return;
        var css = [
            '.ap-root,.ap-root *{box-sizing:border-box}',
            '.ap-root{position:fixed;inset:0;z-index:1140;display:flex;flex-direction:column;',
            'background:var(--surface,#FCFBF7);color:var(--ink,#141414);',
            'font-family:var(--font-b,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif);',
            'opacity:0;pointer-events:none;transition:opacity .2s cubic-bezier(.2,0,0,1)}',
            '.ap-root.open{opacity:1;pointer-events:auto}',
            '.ap-head{display:flex;align-items:center;gap:10px;flex:none;',
            'padding:calc(var(--sat,0px) + 10px) 12px 10px;border-bottom:1px solid var(--line,#E3DFD6)}',
            '.ap-btn{width:38px;height:38px;flex:none;display:grid;place-items:center;border:0;border-radius:12px;',
            'background:transparent;color:var(--ink,#141414);transition:background-color .18s cubic-bezier(.2,0,0,1)}',
            '.ap-btn:hover{background:var(--bg2,#EFECE4)}',
            '.ap-btn:active{transform:scale(.94)}',
            '.ap-titles{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}',
            '.ap-title{font:700 16px/1.2 var(--font-d,var(--font-b,sans-serif));',
            'overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
            '.ap-sub{font:400 11px/1.2 var(--font-b,sans-serif);color:var(--ink2,#6B6B63);',
            'overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
            '.ap-ok{height:38px;flex:none;padding:0 16px;border:0;border-radius:12px;',
            'background:var(--accent,#F2521B);color:#fff;font:600 13px/1 var(--font-b,sans-serif);',
            'transition:opacity .18s cubic-bezier(.2,0,0,1)}',
            '.ap-ok[disabled]{opacity:.4}',
            '.ap-ok:not([disabled]):active{transform:scale(.97)}',
            '.ap-tools{display:flex;align-items:center;gap:8px;flex:none;padding:8px 12px;',
            'border-bottom:1px solid var(--line,#E3DFD6)}',
            '.ap-folder-btn{flex:1;min-width:0;display:flex;align-items:center;gap:8px;height:36px;padding:0 12px;',
            'border:0;border-radius:11px;background:var(--bg2,#EFECE4);color:var(--ink,#141414);',
            'font:600 12.5px/1 var(--font-b,sans-serif)}',
            '.ap-folder-btn .ap-folder-name{flex:1;min-width:0;text-align:left;',
            'overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
            '.ap-folder-btn .ap-folder-count{color:var(--ink2,#6B6B63);font-weight:500}',
            '.ap-body{flex:1;min-height:0;position:relative;display:flex}',
            '.ap-side{display:none;width:clamp(220px,26%,300px);flex:none;overflow-y:auto;',
            'overscroll-behavior:contain;background:var(--bg2,#EFECE4);border-right:1px solid var(--line,#E3DFD6)}',
            '.ap-main{flex:1;min-width:0;overflow-y:auto;overscroll-behavior:contain;padding-bottom:24px}',
            '.ap-folder{padding:14px 12px 6px;font:600 11px/1 var(--font-b,sans-serif);',
            'color:var(--ink2,#6B6B63);letter-spacing:.04em}',
            '.ap-fi{display:flex;align-items:center;gap:10px;width:100%;padding:9px 12px;border:0;',
            'background:transparent;color:var(--ink,#141414);text-align:left;',
            'font:500 13px/1.2 var(--font-b,sans-serif);border-radius:0;',
            'transition:background-color .16s cubic-bezier(.2,0,0,1)}',
            '.ap-fi .ap-fi-t{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
            '.ap-fi .ap-fi-c{font:400 11px/1 var(--font-b,sans-serif);color:var(--ink2,#6B6B63)}',
            '.ap-fi.on{background:color-mix(in srgb,var(--accent,#F2521B) 12%,transparent);',
            'box-shadow:inset 2px 0 0 var(--accent,#F2521B)}',
            '.ap-date{position:sticky;top:0;z-index:2;padding:12px 12px 6px;',
            'font:700 12px/1 var(--font-b,sans-serif);color:var(--ink2,#6B6B63);',
            'background:color-mix(in srgb,var(--surface,#FCFBF7) 92%,transparent);',
            'backdrop-filter:blur(6px)}',
            '.ap-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:4px;padding:0 12px}',
            '.ap-cell{position:relative;aspect-ratio:1/1;border-radius:10px;overflow:hidden;',
            'content-visibility:auto;contain-intrinsic-size:120px 120px;',
            'background:var(--bg2,#EFECE4);cursor:pointer}',
            '.ap-cell img{width:100%;height:100%;object-fit:cover;display:block;opacity:0;',
            'transition:opacity .2s cubic-bezier(.2,0,0,1)}',
            '.ap-cell img.ready{opacity:1}',
            '.ap-ring{position:absolute;inset:0;border-radius:10px;pointer-events:none;',
            'box-shadow:inset 0 0 0 2px var(--accent,#F2521B);opacity:0;transition:opacity .16s}',
            '.ap-cell.sel .ap-ring{opacity:1}',
            '.ap-badge{position:absolute;top:5px;right:5px;width:20px;height:20px;border-radius:50%;',
            'display:grid;place-items:center;background:var(--accent,#F2521B);color:#fff;',
            'font:600 11px/1 var(--font-b,sans-serif);opacity:0;transform:scale(.7);',
            'transition:opacity .16s,transform .16s cubic-bezier(.2,0,0,1)}',
            '.ap-cell.sel .ap-badge{opacity:1;transform:none}',
            /* 握手成功才显示预览入口：未握手时网格结构/样式完全不变 */
            '.ap-preview{display:none}',
            '.ap-root.with-preview .ap-preview{display:grid;place-items:center;position:absolute;',
            'left:5px;top:5px;z-index:3;width:14px;height:14px;border-radius:50%;',
            'background:color-mix(in srgb,var(--surface,#141414) 46%,transparent);',
            'color:var(--ink,#141414);border:0;cursor:pointer;opacity:0;padding:0;touch-action:manipulation;',
            'transition:opacity .15s}',
            /* 图标视觉与勾选徽标一致（20px），另用透明描边补足 44px 触控区 */
            '.ap-root.with-preview .ap-preview::before{content:"";position:absolute;inset:-15px;border-radius:50%}',
            '.ap-root.with-preview .ap-cell:hover .ap-preview,',
            '.ap-root.with-preview .ap-cell .ap-preview:focus-visible{opacity:1}',

            '.ap-status{padding:44px 20px;text-align:center;color:var(--ink2,#6B6B63);',
            'font:400 12.5px/1.6 var(--font-b,sans-serif)}',
            '.ap-spin{width:22px;height:22px;margin:0 auto 12px;border-radius:50%;',
            'border:2px solid var(--line,#E3DFD6);border-top-color:var(--accent,#F2521B);',
            'animation:apSpin .8s linear infinite}',
            '@keyframes apSpin{to{transform:rotate(360deg)}}',
            /* 层级:mask(3) < sheet(4),两者都必须高于吸顶日期头 .ap-date(2),
               否则底部文件夹面板会被日期分组头压住(移动端实测),见下方 z-index 声明 */
            '.ap-mask{position:absolute;inset:0;z-index:3;background:color-mix(in srgb,var(--ink,#141414) 26%,transparent);',
            'opacity:0;pointer-events:none;transition:opacity .22s cubic-bezier(.2,0,0,1)}',
            '.ap-mask.open{opacity:1;pointer-events:auto}',
            '.ap-sheet{position:absolute;left:0;right:0;bottom:0;z-index:4;max-height:72%;display:flex;flex-direction:column;',
            'background:var(--surface,#FCFBF7);border-radius:18px 18px 0 0;',
            'box-shadow:0 -12px 34px rgba(0,0,0,.18);transform:translateY(101%);',
            'transition:transform .28s cubic-bezier(.2,0,0,1)}',
            '.ap-sheet.open{transform:none}',
            '.ap-sheet-head{display:flex;align-items:center;gap:8px;padding:12px;',
            'border-bottom:1px solid var(--line,#E3DFD6)}',
            '.ap-search{flex:1;height:36px;padding:0 12px;border:1px solid var(--line,#E3DFD6);',
            'border-radius:11px;background:var(--bg2,#EFECE4);color:var(--ink,#141414);',
            'font:400 13px/1 var(--font-b,sans-serif);outline:none}',
            '.ap-search:focus{border-color:var(--accent,#F2521B)}',
            '.ap-sheet-body{overflow-y:auto;overscroll-behavior:contain;padding-bottom:calc(env(safe-area-inset-bottom) + 10px)}',
            'body.ap-open{overflow:hidden}',
            '@media (min-width:600px){.ap-grid{grid-template-columns:repeat(5,1fr)}}',
            '@media (min-width:900px){',
            '.ap-grid{grid-template-columns:repeat(6,1fr);gap:6px;padding:0 16px}',
            '.ap-side{display:block}.ap-tools .ap-folder-btn{display:none}',
            '.ap-date{padding:12px 16px 6px}',
            '}',
            '@media (min-width:1280px){.ap-grid{grid-template-columns:repeat(8,1fr)}}',
            '@media (prefers-reduced-motion:reduce){.ap-root,.ap-sheet,.ap-cell img,.ap-badge,.ap-mask{transition:none}}'
        ].join('');

        var style = document.createElement('style');
        style.id = STYLE_ID;
        style.type = 'text/css';
        style.appendChild(document.createTextNode(css));
        (document.head || document.documentElement).appendChild(style);
    }

    /* ========== 图标(内联 SVG,Material Symbols 风格) ========== */

    /**
     * 描述:生成内联 SVG 图标字符串
     * @param {string} name - 图标名
     * @param {number} size - 像素尺寸
     * @returns {string} SVG 字符串
     */
    function _icon(name, size) {
        var box = size || 22;
        var paths = {
            close: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
            folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>',
            grid: '<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/>' +
                '<rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/>',
            chevron: '<path d="m6 9 6 6 6-6"/>'
        };
        return '<svg viewBox="0 0 24 24" width="' + box + '" height="' + box + '" fill="none" ' +
            'stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" ' +
            'aria-hidden="true">' + (paths[name] || '') + '</svg>';
    }

    /* @endregion */
    /* @region 浮层构建与事件绑定 */
    /* ========== DOM 构建 ========== */

    /**
     * 描述:构建浮层骨架(幂等,已存在则直接复用)
     */
    function _build() {
        if (_root && document.body.contains(_root)) return _root;
        _injectStyle();
        /* 新骨架的侧栏与抽屉都是空的,列表签名必须作废,
           否则会被误判为「已渲染过」而跳过填充(destroy 后重开就会空白) */
        _foldersSig = '';
        _sheetSig = '';

        var root = document.createElement('div');
        root.className = 'ap-root';
        root.id = ROOT_ID;
        root.setAttribute('role', 'dialog');
        root.setAttribute('aria-modal', 'true');
        root.setAttribute('aria-hidden', 'true');
        root.setAttribute('aria-label', '相册图片选择器');
        root.innerHTML = [
            '<header class="ap-head">',
            '<button class="ap-btn" type="button" data-act="close" aria-label="关闭">', _icon('close', 20), '</button>',
            '<div class="ap-titles"><div class="ap-title" id="apTitle"></div><div class="ap-sub" id="apSub"></div></div>',
            '<button class="ap-ok" type="button" data-act="ok" disabled>完成</button>',
            '</header>',
            '<div class="ap-tools">',
            '<button class="ap-folder-btn" type="button" data-act="folders" aria-label="选择文件夹">',
            _icon('folder', 17),
            '<span class="ap-folder-name" id="apFolderName">全部图片</span>',
            '<span class="ap-folder-count" id="apFolderCount"></span>',
            _icon('chevron', 16),
            '</button>',
            '</div>',
            '<div class="ap-body">',
            '<aside class="ap-side" id="apSide" aria-label="文件夹列表"></aside>',
            '<main class="ap-main" id="apMain"></main>',
            '<div class="ap-mask" id="apMask"></div>',
            '<div class="ap-sheet" id="apSheet" role="listbox" aria-label="文件夹">',
            '<div class="ap-sheet-head"><input class="ap-search" id="apSearch" type="text" ' +
            'placeholder="搜索文件夹" aria-label="搜索文件夹" autocomplete="off"></div>',
            '<div class="ap-sheet-body" id="apSheetBody"></div>',
            '</div>',
            '</div>'
        ].join('');

        document.body.appendChild(root);
        _root = root;
        /* 浮层重建后重新应用握手态:握手对象在脚本加载期就已存在,
           这里只负责把 with-preview 视觉入口同步到新 DOM */
        _registerPreviewController(_previewController);
        _els = {
            title: root.querySelector('#apTitle'),
            sub: root.querySelector('#apSub'),
            ok: root.querySelector('.ap-ok'),
            main: root.querySelector('#apMain'),
            side: root.querySelector('#apSide'),
            mask: root.querySelector('#apMask'),
            sheet: root.querySelector('#apSheet'),
            sheetBody: root.querySelector('#apSheetBody'),
            search: root.querySelector('#apSearch'),
            folderName: root.querySelector('#apFolderName'),
            folderCount: root.querySelector('#apFolderCount')
        };
        _bind();
        return root;
    }

    /**
     * 描述:绑定浮层内部事件(委托 + 键盘)
     */
    function _bind() {
        _root.addEventListener('click', function (e) {
            var actEl = e.target.closest ? e.target.closest('[data-act]') : null;
            if (actEl) {
                var act = actEl.getAttribute('data-act');
                if (act === 'close') _cancel();
                else if (act === 'ok') _confirm();
                else if (act === 'folders') _openSheet();
                else if (act === 'preview' && _previewAvailable()) {
                    var pc = actEl.closest ? actEl.closest('.ap-cell') : null;
                    if (pc && pc.getAttribute('data-path')) _openPreview(pc.getAttribute('data-path'));
                }
                return;
            }
            if (e.target === _els.mask) {
                _closeSheet();
                return;
            }
            var cell = e.target.closest ? e.target.closest('.ap-cell') : null;
            if (cell && cell.getAttribute('data-path')) {
                _toggle(cell.getAttribute('data-path'));
                return;
            }
            var item = e.target.closest ? e.target.closest('.ap-fi') : null;
            if (item) {
                _setFolder(item.getAttribute('data-folder'));
                return;
            }
            var sheetItem = e.target.closest ? e.target.closest('.ap-si') : null;
            if (sheetItem) {
                _setFolder(sheetItem.getAttribute('data-folder'));
                _closeSheet();
            }
        });

        /* 长按单元格直接打开预览（未握手时无副作用），按住期间不触发勾选 */
        _root.addEventListener('pointerdown', function (e) {
            if (!_previewAvailable()) return;
            var cell = e.target.closest ? e.target.closest('.ap-cell') : null;
            if (!cell || (e.target.closest && e.target.closest('[data-act]'))) return;
            _pressPath = cell.getAttribute('data-path') || '';
            if (_pressTimer) clearTimeout(_pressTimer);
            var path = _pressPath;
            _pressTimer = setTimeout(function () {
                _pressTimer = 0;
                if (path) _openPreview(path);
            }, 520);
        });
        var cancelPress = function () {
            if (_pressTimer) { clearTimeout(_pressTimer); _pressTimer = 0; }
        };
        _root.addEventListener('pointerup', cancelPress);
        _root.addEventListener('pointercancel', cancelPress);
        _root.addEventListener('pointerleave', cancelPress);

        _els.search.addEventListener('input', function () {
            var value = this.value;
            if (_searchTimer) clearTimeout(_searchTimer);
            _searchTimer = setTimeout(function () {
                _renderSheetList(value);
            }, 120);
        });

        _onKeyDown = function (e) {
            if (!_isOpen) return;
            if (e.key === 'Escape') {
                e.preventDefault();
                if (_previewController && typeof _previewController.close === 'function' &&
                    _root.classList.contains('preview-open')) {
                    _previewController.close();
                } else if (_els.sheet.classList.contains('open')) _closeSheet();
                else _cancel();
            }
        };
        document.addEventListener('keydown', _onKeyDown);
    }

    /* @endregion */
    /* @region 相册索引扫描 */
    /* ========== 索引加载 ========== */

    /**
     * 描述:通过 webapp.runJava 查询系统 MediaStore(主通道)
     * @returns {Promise<Array|null>} 图片数组;失败返回 null 以触发降级
     */
    function _scanMediaStore() {
        return new Promise(function (resolve) {
            if (!_isWebapp() || typeof global.webapp.runJava !== 'function') {
                resolve(null);
                return;
            }
            var done = false;
            var cbName = 'g' + (++_javaSeq) + '_' + String(Date.now()).slice(-6);
            var timer = 0;

            function finish(payload) {
                if (done) return;
                done = true;
                if (timer) clearTimeout(timer);
                delete AP._cb[cbName];
                resolve(payload);
            }

            AP._cb[cbName] = finish;
            timer = setTimeout(function () {
                finish(null);
            }, _options.javaTimeout);

            /* 说明:BeanShell 解释执行,禁用注解与 Lambda,必须用匿名内部类切回主线程。
               回调桥接的 Java 语句必须写在同一个字符串字面量内(Java 不允许跨行字符串),
               因此这里单独拼出一整行,再放入 Java 脚本数组。 */
            var evalLine = '  webview.evaluateJavascript("window.BaiyunStudio && BaiyunStudio.AlbumPicker && ' +
                'BaiyunStudio.AlbumPicker._cb && typeof BaiyunStudio.AlbumPicker._cb[\'" + cbn + "\'] === \'function\' && ' +
                'BaiyunStudio.AlbumPicker._cb[\'" + cbn + "\'](\'" + payload + "\')", null);';

            var java = [
                'try {',
                '  android.content.ContentResolver cr = context.getContentResolver();',
                '  String[] proj = { android.provider.MediaStore.Images.Media.DATA,',
                '      android.provider.MediaStore.Images.Media.BUCKET_DISPLAY_NAME,',
                '      android.provider.MediaStore.Images.Media.DATE_MODIFIED };',
                '  android.database.Cursor cur = cr.query(',
                '      android.provider.MediaStore.Images.Media.EXTERNAL_CONTENT_URI, proj, null, null,',
                '      android.provider.MediaStore.Images.Media.DATE_MODIFIED + " DESC");',
                '  org.json.JSONArray arr = new org.json.JSONArray();',
                '  int count = 0;',
                '  if (cur != null) {',
                '    while (cur.moveToNext() && count < ' + _options.mediaLimit + ') {',
                '      String p = cur.getString(0);',
                '      if (p != null && p.length() > 0) {',
                '        org.json.JSONObject o = new org.json.JSONObject();',
                '        o.put("path", p);',
                '        String b = cur.getString(1);',
                '        o.put("folder", (b != null && b.trim().length() > 0) ? b.trim() : "other");',
                '        o.put("mtime", cur.getLong(2) * 1000L);',
                '        arr.put(o);',
                '      }',
                '      count++;',
                '    }',
                '    cur.close();',
                '  }',
                '  String b64 = android.util.Base64.encodeToString(',
                '      arr.toString().getBytes("UTF-8"), android.util.Base64.NO_WRAP);',
                '  final String cbn = "' + cbName + '";',
                '  final String payload = b64;',
                evalLine,
                '} catch (Exception e) {',
                '  String msg = e.getMessage() != null ? e.getMessage() : "unknown";',
                '  String b64 = android.util.Base64.encodeToString(',
                '      ("ERROR:" + msg).getBytes("UTF-8"), android.util.Base64.NO_WRAP);',
                '  final String cbn = "' + cbName + '";',
                '  final String payload = b64;',
                evalLine,
                '}'
            ].join('\n');

            try {
                global.webapp.runJava(java);
            } catch (e) {
                console.warn('[AlbumPicker] runJava 调用失败:', e);
                finish(null);
            }
        });
    }

    /**
     * 描述:目录遍历降级扫描(仅当 MediaStore 通道不可用时使用)
     * @returns {Promise<Array>} 图片数组
     */
    function _scanFileSystem() {
        var root = _safeCall('getdira', [], '/storage/emulated/0') || '/storage/emulated/0';
        var files = [];
        var queue = [{ path: root, depth: 0 }];

        return new Promise(function (resolve) {
            function step() {
                if (!queue.length || files.length >= _options.scanFiles) {
                    resolve(files);
                    return;
                }
                var node = queue.shift();
                if (typeof global.webapp.stayfile !== 'function' || !global.webapp.stayfile(node.path)) {
                    setTimeout(step, 0);
                    return;
                }
                var listStr = _safeCall('listfile', [node.path], null);
                if (!listStr || listStr === '/' || listStr === '\\') {
                    setTimeout(step, 0);
                    return;
                }
                var items = String(listStr).split('\\');
                var i;
                for (i = 0; i < items.length; i++) {
                    if (files.length >= _options.scanFiles) break;
                    var item = items[i];
                    if (!item) continue;
                    if (item.charAt(item.length - 1) === '/') {
                        if (node.depth >= _options.scanDepth) continue;
                        var dirName = item.slice(0, -1);
                        var lower = dirName.toLowerCase();
                        if (dirName.charAt(0) === '.') continue;
                        var blocked = false;
                        var k;
                        for (k = 0; k < BLACKLIST.length; k++) {
                            if (lower.indexOf(BLACKLIST[k]) >= 0) {
                                blocked = true;
                                break;
                            }
                        }
                        if (!blocked) queue.push({ path: node.path + '/' + dirName, depth: node.depth + 1 });
                    } else if (IMAGE_RE.test(item)) {
                        var full = node.path + '/' + item;
                        var parts = full.split('/');
                        var match = full.match(TIME_RE);
                        var mtime = 0;
                        if (match) {
                            mtime = new Date(
                                parseInt(match[1], 10),
                                parseInt(match[2], 10) - 1,
                                parseInt(match[3], 10),
                                parseInt(match[4], 10) || 0,
                                parseInt(match[5], 10) || 0,
                                parseInt(match[6], 10) || 0
                            ).getTime();
                        }
                        files.push({
                            path: full,
                            folder: parts.length > 3 ? parts[parts.length - 2] : '其他图片',
                            mtime: mtime
                        });
                    }
                }
                setTimeout(step, 0);
            }
            step();
        });
    }

    /* @endregion */
    /* @region 索引规范化与加载缓存 */
    /**
     * 描述:把原始条目整理为统一结构,并统计文件夹
     * @param {Array} raw - 原始条目(来自 MediaStore 或目录遍历)
     * @returns {{files: Array, folders: Array}} 整理结果
     */
    function _normalize(raw) {
        var files = [];
        var stats = {};
        var i;
        for (i = 0; i < raw.length; i++) {
            var item = raw[i];
            if (!item || !item.path) continue;
            var folder = item.folder || '其他图片';
            var mtime = item.mtime || 0;
            files.push({ path: item.path, folder: folder, mtime: mtime });
            if (!stats[folder]) stats[folder] = { name: folder, count: 0 };
            stats[folder].count++;
        }
        files.sort(function (a, b) {
            return (b.mtime || 0) - (a.mtime || 0);
        });
        var folders = [];
        var key;
        for (key in stats) {
            if (Object.prototype.hasOwnProperty.call(stats, key)) folders.push(stats[key]);
        }
        folders.sort(function (a, b) {
            if (b.count !== a.count) return b.count - a.count;
            return String(a.name).localeCompare(String(b.name));
        });
        return { files: files, folders: folders };
    }

    /**
     * 描述:加载索引(带缓存),并在主区渲染状态或网格
     * @param {boolean} force - 是否强制重新扫描
     */
    function _load(force) {
        var key = _options.mediaLimit + '|' + _options.scanDepth + '|' + _options.scanFiles;
        var now = Date.now();
        if (!force && _cacheAt > 0 && _cacheKey === key && (now - _cacheAt) < _options.cacheMs) {
            _renderGrid();
            return;
        }
        /* 权限预检:Android 13+ 的 READ_MEDIA_* / 10–12 的 READ_EXTERNAL_STORAGE 缺失时,
           MediaStore 查询静默返回空游标——用户会误以为相册为空。这里先检查并主动申请一次,
           拒绝后给出明确去设置开启的指引,而不是把"无权"伪装成"没有照片"。 */
        if (_isWebapp() && typeof global.webapp.hasMediaPermission === 'function') {
            var _mediaOk = false;
            try { _mediaOk = !!global.webapp.hasMediaPermission(); } catch (e) {}
            if (!_mediaOk) {
                _showStatus('loading', '正在申请照片与视频权限…');
                var _permCb = 'perm' + (++_javaSeq) + '_' + String(Date.now()).slice(-4);
                var _permDone = false;
                AP._cb[_permCb] = function (v) {
                    if (_permDone) return;
                    _permDone = true;
                    delete AP._cb[_permCb];
                    if (v === '0') { _load(force); }
                    else {
                        _showStatus('empty', '需要「照片与视频」权限才能读取相册，请到「设置 → 安全 → 应用权限」中开启后重试。');
                    }
                };
                try {
                    global.webapp.requestMediaPermission(_permCb);
                } catch (e) {
                    _showStatus('empty', '无法申请权限，请到「设置 → 安全 → 应用权限」中开启。');
                }
                return;
            }
        }
        _showStatus('loading', '正在读取系统相册…');

        _scanMediaStore().then(function (payload) {
            var parsed = null;
            if (typeof payload === 'string') {
                if (payload.indexOf('ERROR:') === 0) {
                    console.warn('[AlbumPicker] MediaStore 通道不可用:', payload);
                } else {
                    var text = _decodeBase64(payload);
                    if (text && text.indexOf('ERROR:') !== 0) {
                        try {
                            parsed = JSON.parse(text);
                        } catch (e) {
                            console.warn('[AlbumPicker] 索引解析失败:', e);
                        }
                    }
                }
            } else if (payload && payload.length !== undefined) {
                /* 兼容:回调直接传数组的实现 */
                parsed = payload;
            }

            if (parsed && parsed.length !== undefined) {
                var normalized = _normalize(parsed);
                _files = normalized.files;
                _folders = normalized.folders;
                _cacheAt = Date.now();
                _cacheKey = key;
                /* 索引换了内容,文件夹列表的签名必须作废,否则可能沿用旧列表 */
                _foldersSig = '';
                _sheetSig = '';
                _renderGrid();
                return;
            }
            /* 主通道失败:降级为目录遍历 */
            _scanFileSystem().then(function (list) {
                var normalized2 = _normalize(list);
                _files = normalized2.files;
                _folders = normalized2.folders;
                _cacheAt = Date.now();
                _cacheKey = key;
                _foldersSig = '';
                _sheetSig = '';
                _renderGrid();
            });
        });
    }

    /* @endregion */
    /* @region 状态提示与网格重建 */
    /* ========== 渲染 ========== */

    /**
     * 描述:显示加载/空态
     * @param {string} kind - 'loading' 或 'empty'
     * @param {string} text - 文案
     */
    function _showStatus(kind, text) {
        var html = '';
        if (kind === 'loading') {
            html = '<div class="ap-status"><div class="ap-spin"></div>' + _esc(text) + '</div>';
        } else {
            html = '<div class="ap-status">' + _esc(text) + '</div>';
        }
        /* 主区被状态页覆盖:旧单元格索引与排队任务一并作废。
           否则队列里残留的 img 已脱离文档,却仍会让 WebView 解码原图 */
        _abortLoads();
        _cells = {};
        /* 加载中保留上一次的可见数(此时 _files 还是旧索引,顶栏不必跳动) */
        if (kind !== 'loading') _visibleCount = 0;
        _els.main.innerHTML = html;
        _renderFolders();
        _syncUI();
    }

    /**
     * 描述:按当前文件夹过滤后的图片列表
     * @returns {Array} 过滤后的图片
     */
    function _visibleFiles() {
        if (_folder === 'all') return _files;
        var out = [];
        var i;
        for (i = 0; i < _files.length; i++) {
            if (_files[i].folder === _folder) out.push(_files[i]);
        }
        return out;
    }

    /**
     * 描述:渲染主区网格(按日期分组 + 懒加载)
     */
    function _renderGrid() {
        var list = _visibleFiles();
        /* 可见数只在渲染时过滤一次,_syncUI 之后直接读缓存值,
           避免每次点选都重新遍历 _files 做一次过滤 */
        _visibleCount = list.length;
        /* 两个列表内部按签名短路:内容没变时不会重建 innerHTML */
        _renderFolders();
        _renderSheetList('');
        if (!list.length) {
            _showStatus('empty', _files.length ? '该文件夹暂无图片' : '未在设备中发现图片');
            return;
        }

        /* 目录分组:先算出日期头与空网格骨架,单元格随后分帧填充 */
        var groups = {};
        var order = [];
        var i;
        for (i = 0; i < list.length; i++) {
            var label = _dateLabel(list[i].mtime);
            if (!groups[label]) {
                groups[label] = [];
                order.push(label);
            }
            groups[label].push(list[i]);
        }

        var frag = document.createDocumentFragment();
        var queue = [];
        for (i = 0; i < order.length; i++) {
            var dateEl = document.createElement('div');
            dateEl.className = 'ap-date';
            dateEl.textContent = order[i];
            frag.appendChild(dateEl);

            var gridEl = document.createElement('div');
            gridEl.className = 'ap-grid';
            frag.appendChild(gridEl);
            var row = groups[order[i]];
            var j;
            for (j = 0; j < row.length; j++) queue.push({ box: gridEl, item: row[j] });
        }

        /* 递增代次:分帧填充与排队加载都以它为准,旧网格的残留任务自动失效。
           _abortLoads 先强制结算所有在飞 job,再回收上一代 blob URL 并复位熔断,
           否则脱离文档的 img 没有 load/error 回调时并发槽位会永久泄漏 */
        var token = _abortLoads();
        /* 队列里排的是旧网格的 img,随下面的 innerHTML 一起作废,由新网格重新入队 */
        _loadQueue.length = 0;
        _cells = {};
        _els.main.innerHTML = '';
        _els.main.appendChild(frag);
        _syncUI();

        /* 分帧填充:每帧最多 RENDER_CHUNK 个单元格,
           滚动与点击在填充过程中依然可响应;切换文件夹时旧任务自动作废 */
        var cursor = 0;
        var total = queue.length;

        function fillChunk() {
            if (token !== _renderToken) return;
            var end = Math.min(cursor + RENDER_CHUNK, total);
            var buckets = [];
            var k;
            for (k = cursor; k < end; k++) {
                var entry = queue[k];
                var fragOne = null;
                var b;
                for (b = 0; b < buckets.length; b++) {
                    if (buckets[b].box === entry.box) { fragOne = buckets[b].frag; break; }
                }
                if (!fragOne) {
                    fragOne = document.createDocumentFragment();
                    buckets.push({ box: entry.box, frag: fragOne });
                }
                var cell = _createCell(entry.item);
                if (entry.item.path) {
                    _cells[entry.item.path] = cell;
                    /* 重建骨架会清空原有 cell,已选状态必须随新 cell 补回:
                       否则切换文件夹后网格零高亮,而顶栏仍显示"完成 (N)" */
                    var selIdx = _selected.indexOf(entry.item.path);
                    if (selIdx >= 0) _paintCell(cell, selIdx + 1);
                }
                fragOne.appendChild(cell);
            }
            for (k = 0; k < buckets.length; k++) buckets[k].box.appendChild(buckets[k].frag);

            cursor = end;
            if (cursor < total) {
                if (typeof global.requestAnimationFrame === 'function') global.requestAnimationFrame(fillChunk);
                else global.setTimeout(fillChunk, 16);
                return;
            }
            /* 全部铺完后一次性挂懒加载观察器,避免反复重建观察器 */
            _observeLazyLoad();
            /* 全部单元格就位后再同步一次:保证徽标序号与完成按钮状态准确 */
            _syncUI();
        }

        if (typeof global.requestAnimationFrame === 'function') global.requestAnimationFrame(fillChunk);
        else global.setTimeout(fillChunk, 16);
    }

    /* @endregion */
    /* @region 网格单元与懒加载 */

    /**
     * 描述:创建单个图片单元格
     * @param {Object} item - 图片条目
     * @returns {HTMLElement} 单元格节点
     */
    function _createCell(item) {
        var cell = document.createElement('div');
        cell.className = 'ap-cell';
        cell.setAttribute('data-path', item.path);
        cell.setAttribute('role', 'option');
        cell.setAttribute('aria-selected', 'false');

        var img = document.createElement('img');
        img.alt = '';
        img.decoding = 'async';
        img.loading = 'lazy';
        /* data-src 保存的只是"降级用"的原图地址:正常路径由 _runLoad 生成短边
           240px 的缩略图,原图仅在缩略图不可用(tainted canvas / 无 Blob)
           时才直接加载 */
        /* content:// 已是完整地址,再拼 file:// 会得到无法解析的 URL */
        /* 原生缩略图优先:后端已生成 320px 小图并给出缓存路径,WebView 只解码 ~20KB,
           不必再对 5-15MB 原图做整图解码;拿不到 thumb 时仍回退原图地址 */
        var _thumbSrc = item.thumb ? 'file://' + item.thumb
            : (/^(?:content|file|data|https?):/i.test(item.path) ? item.path : 'file://' + item.path);
        if (item.thumb) img.setAttribute('data-native', '1');
        img.setAttribute('data-src', _thumbSrc);
        /* 缓存键在入队前就固化,加载时不必回头找父节点拼 path + mtime */
        img.setAttribute('data-key', _thumbKey(item.path, item.mtime));

        var ring = document.createElement('div');
        ring.className = 'ap-ring';
        var badge = document.createElement('div');
        badge.className = 'ap-badge';
        /* 预览入口：握手成功后才显示；图标用“展开”语义，放在左上角，
           与右上角勾选徽标完全分离；视觉尺寸对齐徽标(20x20) */
        var preview = document.createElement('button');
        preview.className = 'ap-preview';
        preview.type = 'button';
        preview.setAttribute('data-act', 'preview');
        preview.setAttribute('aria-label', '放大查看');
        preview.innerHTML = '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" ' +
            'stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" ' +
            'aria-hidden="true"><path d="M8 3H3v5M16 3h5v5M21 16v5h-5M3 16v5h5"/></svg>';

        cell.appendChild(img);
        cell.appendChild(ring);
        cell.appendChild(badge);
        cell.appendChild(preview);
        return cell;
    }

    /**
     * 描述:为当前网格挂载/重建懒加载观察器
     */
    function _observeLazyLoad() {
        if (_lazyTimer) {
            global.clearTimeout(_lazyTimer);
            _lazyTimer = null;
        }
        if (_observer) {
            _observer.disconnect();
            _observer = null;
        }
        if (typeof global.IntersectionObserver !== 'function') {
            /* 无观察器时退化为立即加载 */
            var imgs = _els.main.querySelectorAll('img[data-src]');
            var i;
            for (i = 0; i < imgs.length; i++) _loadImage(imgs[i]);
            return;
        }
        _observer = new global.IntersectionObserver(function (entries) {
            var i;
            for (i = 0; i < entries.length; i++) {
                if (entries[i].isIntersecting) {
                    var img = entries[i].target;
                    if (_observer) _observer.unobserve(img);
                    _loadImage(img);
                }
            }
        }, { root: _els.main, rootMargin: '240px' });

        var nodes = _els.main.querySelectorAll('img[data-src]');
        var k;
        for (k = 0; k < nodes.length; k++) _observer.observe(nodes[k]);

        /* 兜底:个别 WebView 的 IntersectionObserver 不回调(容器高度未定或可视区判定异常),
           1.6 秒后把仍未加载的缩略图直接补上,避免网格长期空白 */
        if (_lazyTimer) global.clearTimeout(_lazyTimer);
        _lazyTimer = global.setTimeout(function () {
            _lazyTimer = null;
            if (!_els.main) return;
            /* 只补"此刻在视口内"仍未加载的那批:此前无条件全量补加载,
               等于把懒加载作废,打开相册 1.6 秒后上千张原图一起解码 */
            var left = _els.main.querySelectorAll('img[data-src]');
            if (!left.length) return;
            var box = _els.main.getBoundingClientRect();
            var m;
            for (m = 0; m < left.length; m++) {
                var r = left[m].getBoundingClientRect();
                if (r.bottom < box.top - 240) continue;
                if (r.top > box.bottom + 240) continue;
                _loadImage(left[m]);
            }
        }, 1600);
    }

    /* @endregion */
    /* @region 图片加载与文件夹列表 */
    /**
     * 描述:把缩略图任务入队(单元格进入视口时调用)
     * @param {HTMLImageElement} img - 图片节点
     */
    function _loadImage(img) {
        var src = img.getAttribute('data-src');
        if (!src) return;
        img.removeAttribute('data-src');
        var key = img.getAttribute('data-key') || '';
        img.removeAttribute('data-key');
        /* token 记下入队时的网格代次,重建过的旧网格任务在执行时直接丢弃 */
        _loadQueue.push({ img: img, src: src, key: key, token: _renderToken });
        _pumpLoad();
    }

    /**
     * 描述:判断图片节点当前是否进入(或接近)视口,用于排队优先级
     * @param {HTMLElement} img - 单元格图片
     * @returns {boolean} 是否处于优先加载区
     */
    function _isNearViewport(img) {
        try {
            var box = img.getBoundingClientRect();
            var host = _els.main ? _els.main.getBoundingClientRect() : null;
            if (!host) return false;
            return box.bottom >= host.top - 240 && box.top <= host.bottom + 240;
        } catch (e) {
            return true;
        }
    }

    /**
     * 描述:按并发上限放行排队中的缩略图任务
     */
    function _pumpLoad() {
        /* 防重入:命中缓存的任务会在 _runLoad 里同步结算,结算又回调本函数,
           若不加锁就会与外层 while 递归叠加(每次缓存命中都多压一层调用栈) */
        if (_pumping) return;
        _pumping = true;
        try {
            var slot = 0;
            while (_loading < LOAD_MAX && _loadQueue.length) {
                var pick = -1;
                /* 视口内任务一律优先:IO 的 240px 预取带与兜底补图会混在一起,
                   不区分就会让远处图占住 6 路并发,用户眼前反而空白 */
                for (var i = 0; i < _loadQueue.length; i++) {
                    if (_isNearViewport(_loadQueue[i].img)) { pick = i; break; }
                }
                if (pick < 0) {
                    /* 队列里只剩视口外任务:每帧最多放行 BACKGROUND_PER_FRAME 个,
                       其余留给下一帧,滚动时优先响应新的可见项 */
                    if (slot >= BACKGROUND_PER_FRAME) break;
                    pick = 0;
                    slot++;
                }
                var job = _loadQueue.splice(pick, 1)[0];
                _loading++;
                _runLoad(job);
            }
        } finally {
            _pumping = false;
        }
    }

    /**
     * 描述:作废所有在飞任务并递增网格代次(重建/状态切换的统一入口)
     * 旧实现只 _renderToken++,完全不管已经 _loading++ 的在飞任务;这些任务的
     * img 脱离文档后 load/error 可能永不派发,settle 不执行 → _loading 永久泄漏。
     * 这里逐个强制结算,保证任意时刻在飞任务都能回到 0。
     * @returns {number} 新的渲染代次
     */
    function _abortLoads() {
        /* 先把所有在飞任务结算掉:settle 内部仍看到旧的 _renderToken,
           于是 probe 的 onload/onerror 会正确按"旧网格已作废"处理,
           不会把旧图硬塞进旧 img,也不会把过期任务计入新代缓存 */
        var tasks = [];
        _activeJobs.forEach(function (task) { tasks.push(task); });
        for (var i = 0; i < tasks.length; i++) {
            if (tasks[i].settle) tasks[i].settle();
        }
        _renderToken++;
        _thumbGen = _renderToken;
        _loadQueue.length = 0;
        _activeJobs.clear();
        _loading = 0;
        _pumping = false;
        /* 上一代缓存 URL 此时已安全:本代网格的 innerHTML 即将覆盖旧 DOM。
           复位熔断让新文件夹重新尝试生成缩略图,不再永久走原图 */
        _thumbCollect();
        _thumbFails = 0;
        _thumbBrokenUntil = 0;
        return _renderToken;
    }

    /**
     * 描述:执行单个缩略图任务(缓存命中→直接换图;未命中→离屏解码后缩放)
     * 每个任务只结算一次,且记入活跃集合:网格重建时逐个强制结算,
     * 不再依赖脱离文档的 img 是否会派发 load/error。
     * @param {Object} job - {img, src, key, token}
     */
    function _runLoad(job) {
        var img = job.img;
        var settled = false;
        var timer = 0;
        var probe = null;
        var task = { job: job, settle: null };

        function settle() {
            if (settled) return;
            settled = true;
            if (timer) { global.clearTimeout(timer); timer = 0; }
            if (probe) {
                probe.onload = null;
                probe.onerror = null;
                probe.src = 'data:,';
                probe = null;
            }
            if (img) { img.onload = null; img.onerror = null; }
            _activeJobs.delete(task);
            if (_loading > 0) _loading--;
            _pumpLoad();
        }
        task.settle = settle;
        _activeJobs.add(task);

        if (job.token !== _renderToken) { settle(); return; }

        /* 双兜底:probe 或 img 任意一路 load/error 都不派发时,超时也归还槽位。
           img 此时已在文档中由 IO 触发,不能再设 loading='lazy' 否则会被二次延迟 */
        timer = global.setTimeout(function () {
            timer = 0;
            if (job.token === _renderToken && img && document.body.contains(img) && !img.classList.contains('ready')) {
                _applySrc(img, job.src);
            }
            settle();
        }, LOAD_TIMEOUT);

        /* 原生缩略图已是 320px 小图,直接解码显示;跳过"读原图 -> canvas 再压"的重路径 */
        if (img && img.getAttribute('data-native') === '1') {
            img.removeAttribute('data-native');
            _applySrc(img, job.src, settle);
            return;
        }

        var cached = job.key ? _thumbGet(job.key) : null;
        if (cached) {
            _applySrc(img, cached.url, settle);
            return;
        }

        if (_thumbBroken() || !job.key) {
            _applySrc(img, job.src, settle);
            return;
        }

        probe = new global.Image();
        probe.onload = function () {
            if (settled) return;
            probe.onload = null;
            probe.onerror = null;
            var thumb = null;
            try { thumb = _makeThumb(probe); } catch (eThumb) { thumb = null; }
            probe.src = 'data:,';
            probe = null;
            if (job.token !== _renderToken) { settle(); return; }
            if (thumb) {
                _thumbPut(job.key, thumb);
                _applySrc(img, thumb.url, settle);
                return;
            }
            _applySrc(img, job.src, settle);
        };
        probe.onerror = function () {
            if (settled) return;
            probe.onload = null;
            probe.onerror = null;
            probe.src = 'data:,';
            probe = null;
            if (job.token !== _renderToken) { settle(); return; }
            _applySrc(img, job.src, settle);
        };
        probe.src = job.src;
    }

    /**
     * 描述:把地址赋给单元格图片并在解码完成后淡入(带超时兜底)
     * @param {HTMLImageElement} img - 目标图片
     * @param {string} src - 数据地址或原图 file:// 地址
     * @param {Function} done - 结算回调(可选;不传则调用方自行结算)
     */
    function _applySrc(img, src, done) {
        var finished = false;
        var timer = 0;
        var poll = 0;
        function finish(ok) {
            if (finished) return;
            finished = true;
            if (timer) { global.clearTimeout(timer); timer = 0; }
            if (poll) { global.clearInterval(poll); poll = 0; }
            img.onload = null;
            img.onerror = null;
            if (ok) img.classList.add('ready');
            else img.style.opacity = '0';
            if (done) done();
        }
        img.onload = function () { finish(true); };
        img.onerror = function () { finish(false); };
        /* 单元格创建时被设为 loading=lazy(禁止改动区),但进入本函数说明
           IntersectionObserver 已判定它该加载了;lazy 会让浏览器二次延迟解码,
           脱离文档后更可能永不派发 onload —— 这正是闸门泄漏的第二个入口 */
        img.loading = 'eager';
        timer = global.setTimeout(function () { finish(false); }, LOAD_TIMEOUT);
        /* 轮询 complete:onload 在部分 WebView 对缓存命中的 blob/data URL
           不派发,complete 才是可靠信号(成功看 naturalWidth,失败看 0) */
        poll = global.setInterval(function () {
            if (finished) return;
            if (!img.complete) {
                if (!document.body.contains(img)) finish(false);
                return;
            }
            if (img.naturalWidth > 0) finish(true);
            else finish(false);
        }, 120);
        img.src = src;
    }

    /**
     * 描述:渲染侧栏文件夹列表(≥900px 可见)
     */
    function _renderFolders() {
        /* 顶栏的文件夹名与数量:只遍历文件夹表(几十条),始终同步 */
        var current = null;
        var k;
        for (k = 0; k < _folders.length; k++) {
            if (_folders[k].name === _folder) current = _folders[k];
        }
        _els.folderName.textContent = _folder === 'all' ? '全部图片' : _folder;
        _els.folderCount.textContent = current ? (current.count + ' 张') : (_files.length + ' 张');

        /* 侧栏列表按签名短路:每次点选都重刷 innerHTML,等于把几十个按钮的
           DOM 全丢给 GC 再重建一遍,而内容其实一个字都没变 */
        var sig = _folder + '\u0001' + _files.length + '\u0001' + _folders.length;
        if (sig === _foldersSig) return;
        _foldersSig = sig;

        var html = ['<div class="ap-folder">全部</div>'];
        html.push(_folderItem('all', '全部图片', _files.length, _folder === 'all'));
        html.push('<div class="ap-folder">相册文件夹</div>');
        var i;
        for (i = 0; i < _folders.length; i++) {
            var f = _folders[i];
            html.push(_folderItem(f.name, f.name, f.count, _folder === f.name));
        }
        _els.side.innerHTML = html.join('');
    }

    /**
     * 描述:生成侧栏文件夹条目
     * @param {string} key - 文件夹键('all' 或名称)
     * @param {string} name - 显示名
     * @param {number} count - 图片数
     * @param {boolean} active - 是否选中
     * @returns {string} HTML 字符串
     */
    function _folderItem(key, name, count, active) {
        return '<button class="ap-fi' + (active ? ' on' : '') + '" type="button" data-folder="' + _esc(key) + '">' +
            _icon(key === 'all' ? 'grid' : 'folder', 18) +
            '<span class="ap-fi-t">' + _esc(name) + '</span>' +
            '<span class="ap-fi-c">' + count + '</span>' +
            '</button>';
    }

    /**
     * 描述:渲染移动端文件夹抽屉列表(支持搜索过滤)
     * @param {string} keyword - 搜索关键词
     */
    function _renderSheetList(keyword) {
        var query = String(keyword || '').trim().toLowerCase();
        /* 与侧栏同理:抽屉内容由(当前文件夹, 关键词, 索引规模)唯一确定,
           签名相同就直接跳过,避免每次重绘网格都重建一遍抽屉列表 */
        var sig = _folder + '\u0001' + query + '\u0001' + _files.length + '\u0001' + _folders.length;
        if (sig === _sheetSig) return;
        _sheetSig = sig;

        var html = ['<div class="ap-folder">全部</div>'];
        html.push(_sheetItem('all', '全部图片', _files.length, _folder === 'all'));
        var i;
        for (i = 0; i < _folders.length; i++) {
            var f = _folders[i];
            if (query && String(f.name).toLowerCase().indexOf(query) < 0) continue;
            html.push(_sheetItem(f.name, f.name, f.count, _folder === f.name));
        }
        _els.sheetBody.innerHTML = html.join('');
    }

    /**
     * 描述:生成抽屉中的文件夹条目
     * @param {string} key - 文件夹键
     * @param {string} name - 显示名
     * @param {number} count - 数量
     * @param {boolean} active - 是否当前选中
     * @returns {string} HTML 字符串
     */
    function _sheetItem(key, name, count, active) {
        return '<button class="ap-fi ap-si' + (active ? ' on' : '') + '" type="button" data-folder="' + _esc(key) + '">' +
            _icon(key === 'all' ? 'grid' : 'folder', 18) +
            '<span class="ap-fi-t">' + _esc(name) + '</span>' +
            '<span class="ap-fi-c">' + count + '</span>' +
            '</button>';
    }

    /* @endregion */
    /* @region 预览插件握手 */
/* ========== 握手注册中心与预览入口 ========== */

    /**
     * 描述:从当前过滤后的可见列表中定位路径
     * @param {string} path - 图片绝对路径
     * @returns {number} 当前视图中的索引,未找到返回 -1
     */
    function _visibleIndex(path) {
        var list = _visibleFiles();
        for (var i = 0; i < list.length; i++) {
            if (list[i].path === path) return i;
        }
        return -1;
    }

    /**
     * 描述:组装握手协议的数据源(当前文件夹的可见列表 + 缩略图 + 勾选状态)
     * @returns {Object} {paths, titles, thumbnails, selected, index, title}
     */
    function _previewContext() {
        var list = _visibleFiles();
        var paths = [];
        var titles = [];
        var thumbnails = [];
        var selected = [];
        for (var i = 0; i < list.length; i++) {
            paths.push(list[i].path);
            titles.push(String(list[i].path || '').split('/').pop() || ('第 ' + (i + 1) + ' 张'));
            var entry = _thumbGet(_thumbKey(list[i].path, list[i].mtime));
            thumbnails.push(entry && entry.url ? entry.url : '');
        }
        for (var k = 0; k < _selected.length; k++) {
            if (_visibleIndex(_selected[k]) >= 0) selected.push(_selected[k]);
        }
        return {
            paths: paths,
            titles: titles,
            thumbnails: thumbnails,
            selected: selected,
            index: 0,
            title: _options.title || '选择图片'
        };
    }

    /**
     * 描述:接收预览插件在握手时下发的控制器
     * @param {Object} controller - 预览控制器(需提供 open)
     */
    function _registerPreviewController(controller) {
        _previewController = controller && typeof controller.open === 'function' ? controller : null;
        if (_root) _root.classList.toggle('with-preview', !!_previewController && !!_options.preview);
    }

    /**
     * 描述:当前是否已握手到可用的图片预览控制器
     * @returns {boolean} 是否可用
     */
    function _previewAvailable() {
        return !!_previewController && !!_options.preview;
    }

    /**
     * 描述:把图片交给预览插件打开,并保持勾选状态双向同步
     * @param {string} path - 当前图片的绝对路径
     */
    function _openPreview(path) {
        if (!_previewAvailable()) return;
        var ctx = _previewContext();
        var index = _visibleIndex(path);
        if (index < 0 || index >= ctx.paths.length) return;
        ctx.index = index;
        /* ImageViewer 需要 file:// 地址才能加载本地图片；勾选仍用原始路径 */
        ctx.paths = ctx.paths.map(function (p) { return 'file://' + p; });
        try {
            _previewController.open(ctx, {
                title: ctx.title,
                thumbs: ctx.thumbnails,
                selected: ctx.selected,
                onToggle: function (itemPath) {
                    _toggle(itemPath);
                    return _selected.indexOf(itemPath) >= 0;
                },
                onClose: function () {
                    if (_root) _root.classList.remove('preview-open');
                }
            });
            if (_root) _root.classList.add('preview-open');
        } catch (e) {
            console.warn('[AlbumPicker] 预览握手调用失败:', e);
        }
    }

    /**
     * 描述:向 BaiyunStudio 注册中心发布握手能力;双方任意顺序加载均可完成握手
     */
    function _registerHandshake() {
        if (_handshakeRegistered || !global.BaiyunStudio) return;
        var registry = global.BaiyunStudio.registry || (global.BaiyunStudio.registry = {});
        var handle = {
            name: HANDSHAKE_NAME,
            version: VERSION,
            getContext: _previewContext,
            isSelected: function (path) { return _selected.indexOf(path) >= 0; },
            toggle: function (path) { _toggle(path); return _selected.indexOf(path) >= 0; },
            setController: _registerPreviewController
        };
        _handshakeRegistered = true;
        registry[HANDSHAKE_NAME] = handle;
        /* 预览插件可能先于本插件加载,注册时主动查询它留下的控制器插槽 */
        var viewer = registry.ImageViewerPreview;
        if (viewer && typeof viewer.bindPicker === 'function') {
            try { viewer.bindPicker(handle); } catch (e) { /* 忽略 */ }
        }
    }

    /* @endregion */
    /* @region 多选与确认交互 */
    /* ========== 交互 ========== */

    /**
     * 描述:切换文件夹并重绘
     * @param {string} key - 文件夹键('all' 或名称)
     */
    function _setFolder(key) {
        _folder = key || 'all';
        _renderGrid();
    }

    /**
     * 描述:打开文件夹抽屉
     */
    function _openSheet() {
        _els.mask.classList.add('open');
        _els.sheet.classList.add('open');
        _renderSheetList(_els.search.value || '');
        setTimeout(function () {
            try {
                _els.search.focus();
            } catch (e) { /* 忽略聚焦失败 */ }
        }, 60);
    }

    /**
     * 描述:关闭文件夹抽屉
     */
    function _closeSheet() {
        _els.mask.classList.remove('open');
        _els.sheet.classList.remove('open');
        _els.search.value = '';
    }

    /**
     * 描述:绘制单个单元格的选中态(只碰它自己,不做全表遍历)
     * @param {HTMLElement|null} cell - 目标单元格
     * @param {number} order - 徽标序号;传 0 表示取消选中
     */
    function _paintCell(cell, order) {
        if (!cell) return;
        var badge = cell.querySelector('.ap-badge');
        if (order > 0) {
            cell.classList.add('sel');
            cell.setAttribute('aria-selected', 'true');
            if (badge) badge.textContent = String(order);
            return;
        }
        cell.classList.remove('sel');
        cell.setAttribute('aria-selected', 'false');
        if (badge) badge.textContent = '';
    }

    /**
     * 描述:从指定位置起重排徽标序号(只走已选列表,长度受 max 限制,开销恒定)
     * @param {number} from - 起始下标
     */
    function _repaintBadges(from) {
        var i;
        var start = from > 0 ? from : 0;
        for (i = start; i < _selected.length; i++) {
            var cell = _cells[_selected[i]];
            if (!cell) continue;
            var badge = cell.querySelector('.ap-badge');
            if (badge) badge.textContent = String(i + 1);
        }
    }

    /**
     * 描述:切换选中状态(达到上限时提示)
     * @param {string} path - 图片路径
     */
    function _toggle(path) {
        var index = _selected.indexOf(path);
        var cell = _cells[path];
        if (index >= 0) {
            _selected.splice(index, 1);
            _selCount = _selected.length;
            /* 取消的这张自己熄灭,排在它后面的依次前移一位 */
            _paintCell(cell, 0);
            _repaintBadges(index);
        } else {
            if (_selCount >= _options.max) {
                _toast('最多只能选择 ' + _options.max + ' 张图片');
                return;
            }
            _selected.push(path);
            _selCount = _selected.length;
            _paintCell(cell, _selCount);
        }
        _syncUI();
    }

    /**
     * 描述:同步顶栏文案与完成按钮(单元格的选中态已由点击处就地更新)
     */
    function _syncUI() {
        /* 这里全部是 O(1) 读写:不再遍历 _cells,也不再重新过滤一次可见列表 */
        var count = _selCount;
        _els.ok.disabled = count === 0;
        _els.ok.textContent = count > 0 ? ('完成 (' + count + ')') : '完成';
        _els.title.textContent = _options.title || '选择图片';
        _els.sub.textContent = '共 ' + _visibleCount + ' 张 · 已选 ' + count + ' 张';
    }

    /**
     * 描述:确认选择,关闭并回传路径数组
     */
    function _confirm() {
        if (!_selected.length) return;
        var paths = _selected.slice();
        _finish(paths);
    }

    /**
     * 描述:取消选择
     */
    function _cancel() {
        _finish([]);
    }

    /**
     * 描述:收尾:关闭浮层并回传结果(只回传一次)
     * @param {Array} paths - 结果路径数组
     */
    function _finish(paths) {
        var cb = _callback;
        _callback = null;
        _close();
        if (typeof cb === 'function') {
            try {
                cb(paths);
            } catch (e) {
                console.error('[AlbumPicker] 结果回调异常:', e);
            }
        }
    }

    /**
     * 描述:关闭浮层并复位状态
     */
    function _close() {
        _isOpen = false;
        _selected = [];
        _selCount = 0;
        _visibleCount = 0;
        _closeSheet();
        /* 递增代次并强制结算:仍在排队/进行中的加载任务全部作废,不会被下一次 open
           误当成新网格的任务继续解码;上一代 Blob URL 也在这里统一回收 */
        _abortLoads();
        if (_lazyTimer) {
            global.clearTimeout(_lazyTimer);
            _lazyTimer = null;
        }
        /* 单元格索引直接丢弃:下次打开会重建骨架,旧 DOM 上的高亮随之消失,
           不必再遍历一遍全部单元格逐个摘 .sel(原来那段是 O(N) 的) */
        _cells = {};
        if (_root) {
            _root.classList.remove('open', 'preview-open');
            _root.setAttribute('aria-hidden', 'true');
        }
        document.body.classList.remove('ap-open');
        if (_observer) {
            _observer.disconnect();
            _observer = null;
        }
    }

    /* @endregion */
    /* @region 插件对象与对外接口 */
    /* ========== 插件对象 ========== */

    /**
     * 插件主体:所有对外能力均挂在此对象上
     */
    var AP = {
        /** Java 侧回调容器(以回调名为键,调用后即删除) */
        _cb: {},

        /**
         * 初始化插件(幂等)
         * @param {Object} options - 自定义配置
         * @returns {Object} 插件实例
         */
        init: function (options) {
            _options = _merge(DEFAULTS, options);
            if (_inited) return this;
            _inited = true;
            _registerHandshake();
            _injectStyle();
            _build();
            return this;
        },

        /**
         * 运行时更新配置(配置变化会使索引缓存失效)
         * @param {Object} options - 新配置
         * @returns {Object} 插件实例
         */
        update: function (options) {
            _options = _merge(_options, options);
            /* 索引缓存失效,重新扫描;文件夹列表内容本身没变,签名保留,
               重绘时不会白重建一遍侧栏 */
            _cacheAt = 0;
            /* 上限被调小时,已选超出部分要裁掉,否则「完成」会回传超限结果 */
            if (_options.max > 0 && _selected.length > _options.max) {
                _selected.length = _options.max;
                _selCount = _selected.length;
            }
            /* 缩略图缓存不随索引参数失效:它的键是「路径 + 修改时间」,
               mediaLimit / cacheMs 变化不影响同一张图的缩略图,
               清掉只会让整屏图片重新解码一遍 */
            if (_isOpen) {
                _renderGrid();
            }
            return this;
        },

        /**
         * 销毁插件:关闭浮层、移除 DOM 与样式、解绑事件
         */
        destroy: function () {
            _close();
            _callback = null;
            if (_onKeyDown) {
                document.removeEventListener('keydown', _onKeyDown);
                _onKeyDown = null;
            }
            if (_searchTimer) {
                clearTimeout(_searchTimer);
                _searchTimer = 0;
            }
            if (_root && _root.parentNode) _root.parentNode.removeChild(_root);
            _root = null;
            _els = {};
            var style = document.getElementById(STYLE_ID);
            if (style && style.parentNode) style.parentNode.removeChild(style);
            _inited = false;
            _files = [];
            _folders = [];
            _cacheAt = 0;
            _cells = {};
            /* 缩略图缓存里存的是整屏图片的数据地址,不清就是纯泄漏;
               画布引用与熔断状态一并复位,重建 DOM 后按真实环境重新探测 */
            _thumbClear();
            _foldersSig = '';
            _sheetSig = '';
            _pumping = false;
            if (_pressTimer) { clearTimeout(_pressTimer); _pressTimer = 0; }
        },

        /**
         * 获取版本号
         * @returns {string} 语义化版本号
         */
        getVersion: function () {
            return VERSION;
        },

        /**
         * 调试快照:仅开发期测试页读取,反映并发闸门/队列/缩略图代次状态
         * @returns {Object} loading/queue/generation/activeJobs/thumbCache/brokenUntil
         */
        __debug: function () {
            return {
                loading: _loading,
                queue: _loadQueue.length,
                generation: _renderToken,
                activeJobs: _activeJobs.size,
                thumbGen: _thumbGen,
                thumbCache: _thumbCache.size,
                brokenUntil: _thumbBrokenUntil
            };
        },

        /**
         * 是否已初始化
         * @returns {boolean} 初始化状态
         */
        isInitialized: function () {
            return _inited;
        },

        /**
         * 当前环境能否读取系统相册
         * @returns {boolean} 是否支持
         */
        isSupported: function () {
            if (!_isWebapp()) return false;
            var canJava = typeof global.webapp.runJava === 'function';
            var canList = typeof global.webapp.listfile === 'function' ||
                typeof global.webapp.stayfile === 'function';
            return canJava || canList;
        },

        /**
         * 打开选择器(回调式)
         * @param {Object} options - 本次配置
         * @param {Function} callback - 结果回调,收到路径数组
         * @returns {Object} 插件实例
         */
        open: function (options, callback) {
            this.init(options);
            if (!this.isSupported()) {
                _toast('当前环境不支持读取系统相册');
                if (typeof callback === 'function') callback([]);
                return this;
            }
            if (_isOpen) _finish([]);
            _callback = typeof callback === 'function' ? callback : null;
            _selected = [];
            _selCount = 0;
            _visibleCount = 0;
            _folder = 'all';
            _build();
            _root.classList.add('open');
            _root.setAttribute('aria-hidden', 'false');
            document.body.classList.add('ap-open');
            _isOpen = true;
            _renderFolders();
            _syncUI();
            _load(false);
            return this;
        },

        /**
         * 打开选择器(Promise 式)
         * @param {Object} options - 本次配置
         * @returns {Promise<Array>} 路径数组(取消为空数组)
         */
        pick: function (options) {
            var self = this;
            return new Promise(function (resolve) {
                self.open(options, function (paths) {
                    resolve(paths || []);
                });
            });
        },

        /**
         * 关闭选择器(不触发回调)
         */
        close: function () {
            _callback = null;
            _close();
        },

        /**
         * 描述:取消选择并关闭(以空结果结算已发起的 pick)
         * @returns {Object} 插件自身
         */
        cancel: function () {
            _finish([]);
            return this;
        },

        /**
         * 读取图片为数据地址(默认等比压缩到长边 1280)
         * @param {string} path - 图片路径
         * @param {Object} options - {edge, quality}
         * @returns {Promise<string>} 数据地址;失败返回空串
         */
        toDataURL: function (path, options) {
            var opt = _merge({ edge: _options.readEdge || DEFAULTS.readEdge, quality: _options.readQuality || DEFAULTS.readQuality }, options);
            var self = this;
            /* 原生优先:解码与缩放都在 IO 线程完成,只回传压缩后的小图。
               旧通道要把整张原图搬进 WebView 再 canvas 二次压缩,大图会卡顿甚至 OOM */
            if (_isWebapp() && typeof global.webapp.readImageScaled === 'function') {
                return _nativeScaled(path, opt.edge, opt.quality).then(function (out) {
                    if (out) return out;
                    return self._legacyDataUrl(path, opt);
                });
            }
            return this._legacyDataUrl(path, opt);
        },

        /**
         * 旧通道:gainfile 取整图 → canvas 等比压缩(原生缩放不可用时兜底)
         * @param {string} path - 图片路径
         * @param {Object} opt - {edge, quality}
         * @returns {Promise<string>} 数据地址;失败返回空串
         */
        _legacyDataUrl: function (path, opt) {
            return new Promise(function (resolve) {
                var base64 = _safeCall('gainfile', [path], null);
                if (!base64 || typeof base64 !== 'string') {
                    resolve('');
                    return;
                }
                var raw = base64.indexOf('data:') === 0 ? base64 : ('data:' + _mimeOf(path) + ';base64,' + base64);
                _downscale(raw, opt.edge, opt.quality).then(function (out) {
                    if (!out) {
                        resolve('');
                        return;
                    }
                    /* 仍超限时再压一轮,保证单张图片不会把笔记撑爆 */
                    if (out.length > (_options.readMaxBytes || DEFAULTS.readMaxBytes)) {
                        _downscale(raw, Math.min(1024, opt.edge), 0.7).then(function (smaller) {
                            resolve(smaller || out);
                        });
                        return;
                    }
                    resolve(out);
                });
            });
        }
    };

    /* ========== 挂载至全局命名空间 ========== */
    global.BaiyunStudio.AlbumPicker = AP;
    /* 加载即握手:用户首次打开选择器前就已发布能力并回填对端控制器 */
    _registerHandshake();

    /* @endregion */
})(window);
