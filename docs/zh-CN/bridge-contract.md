<!--
  @file docs/zh-CN/bridge-contract.md
  @description webapp 桥接契约：方法与调用点
  @version 1.1.0
-->
# webapp 接口契约

前端通过 `window.webapp` 调用原生能力，桥接层以 `@JavascriptInterface` 实现。本文是原生实现的
唯一依据：方法名、参数、回调签名均以本表为准，新增或修改方法须先更新本文再改代码。

检测范式：

```js
var hasWebapp = typeof window.webapp === 'object' && window.webapp !== null;
if (hasWebapp && typeof webapp.xxx === 'function') { /* 调用 */ }
```

不使用 `typeof webapp.xxx` 直接判断——未注入时该表达式抛 `ReferenceError`。

---

## ① 方法总表

共 **44 个真实方法**（历史 Web APP 平台启动脚本调用 `renew`/`circle` 已计入；`xxx`、`json` 为非方法，排除；末 12 项为下载与应用内更新组）。

| 方法名 | 调用范式 | 参数 | 返回/回调签名 | 主要出现位置 | hasWebapp=false / 无该方法时的降级 |
|---|---|---|---|---|---|
| `runJava` | 即发即弃（脚本内含 JS 回调注册） | `(String javaSource)` | 无直接返回；脚本内经 `webview.evaluateJavascript` 回调 `window[cb](...)` | bridge.js:152,159; backupIO.js:270-282; updateChecker.js:122-133; dataManage.js:563-577; licensesViewer.js:52-56; albumPicker.js:1014; lock.html:35-63 | 各用途均有对应回退路径（见 §3）：Insets→CSS、分块读→禁用/整文件、HTTP→fetch、存储探测→目录 API、打开链接→`browse`/`window.open`、相册→MediaStore JS、锁屏边栏→仅 color |
| `pickfile` | 回调 | `(String defaultDir, String callbackName)` | `window[cb](String selectedPath)`；取消需确认 | backupImport.js:186-198; filePicker.js:1678-1690; backupIO.js:318-321(检测) | backupImport 退到 FilePicker 插件/文本粘贴；filePicker 退到内置目录浏览 UI |
| `gainfile` | 同步 | `(String path) -> String(base64)` | 返回文件内容的 Base64，失败返回 null/需确认 | backupIO.js:80-84; notes.js:170-172(file noteFile); albumPicker.js:2228; filePicker.js:2156 | backupIO 读备份失败→备份流程报错；noteFile 读失败需确认 |
| `stayfile` | 同步 | `(String path) -> Boolean` | 目录存在返回 true，否则 false（用于决定是否创建） | backupIO.js:55-62; albumPicker.js:1042; filePicker.js(检测) | backupIO 无法确认目录→走 savefile 创建；albumPicker 文件系统扫描受影响 |
| `toast` | 即发 | `(String msg)` | 无返回 | bridge.js(封装)、backupIO.js:344、imageViewer.js:238-244、albumPicker/filePicker 注释与兜底 | 退到自定义 DOM toast（各 UI 模块自带） |
| `listfile` | 同步 | `(String path) -> String` | 子项名以 `\` 分隔，目录项以 `/` 结尾 | backupIO.js:76-79; albumPicker.js:1042; filePicker.js:357,390 | 退到目录浏览受限；albumPicker isSupported 依赖 `listfile||stayfile` |
| `getdira` | 同步 | `() -> String` | 外置/公共存储根（需以 `/` 开头） | backupIO.js:26-37; albumPicker.js:1026+; filePicker.js:340,1325 | 回退 `/storage/emulated/0/` |
| `getdirb` | 同步 | `() -> String` | 应用专属外部目录（需以 `/` 开头） | notes.js:113-127; filePicker.js:340; dataManage.js:626-654 | notes 回退 `getdirc()`；其它需确认 |
| `getdirc` | 同步 | `() -> String` | 内部数据目录（需以 `/` 开头） | notes.js:113-127; dataManage.js:626-654; filePicker.js:340 | 回退需确认 |
| `color` | 即发 | `(String hexColor)` | 无返回 | bridge.js:133,177-185; lock.html:64 | 跳过系统栏着色，仅保留 CSS 主题 |
| `savefile` | 同步 | `(String path, String base64OrNull) -> Boolean/需确认` | 写文件；第二参为 null 时建目录 | backupIO.js:55-89,433-452; notes.js:157-200 | 外部备份/分享功能不可用；notes 退到 navigator.share |
| `notify` | 即发（返回 bool 被读取） | `(Number id, String title, String text, String clickJs) -> Boolean` | clickJs 是点击通知时执行的 JS 字符串 | bridge.js:200-274; backupIO.js:332-345 | `canNotify()` 返回 false，notification 功能关闭 |
| `awayfile` | 即发 | `(String path)` | 无返回（删除文件/目录） | backupIO.js:85-89; notes.js:134-144,157-200 | 临时文件残留，需确认 |
| `secede` | 即发 | `()` | 无返回（退出应用） | bridge.js:200-274,285-289 | 退到 Web 端退出逻辑/需确认 |
| `remove` | 即发 | `(Number id)` | 无返回（移除通知） | bridge.js:200-274; backupIO.js:347-349 | 通知残留 |
| `gainsize` | 同步 | `(String path) -> Number` | 文件字节数，不存在返回 -1 | dataManage.js:289-298; filePicker.js:422,834,1685 | UI 显示未知大小 |
| `browse` | 即发 | `(String url)` | 无返回（系统浏览器打开） | licensesViewer.js:58-62; updateChecker.js:208-212 | 退到 `window.open` |
| `rights` | 即发（触发异步回调） | `()` | 无返回；需先 `behold(cbName)` 注册，结果回调 `window[cb](0|1|2)` | permission.js:51-76; filePicker.js:2059 | `_permRequest` resolve(-1)，视为无权限 |
| `readfileChunk` | 回调 | `(String path, Number offset, Number length, String cbName)` | `window[cb](String base64, Number bytesRead, Number totalSize)` | backupIO.js:286-313 | 无此方法时退到 `runJava` 版 `_yjReadChunk` |
| `givefile` | 即发 | `(String path)` | 无返回（系统分享文件） | notes.js:157-200 | 退到 navigator.share / 文本分享 |
| `bestow` | 同步 | `() -> Boolean` | 是否已有存储权限 | permission.js:27-30; filePicker.js:2058 | 非 webapp 环境视为 true（放行） |
| `share` | 同步 | `(String text) -> Boolean` | 是否成功调起系统文本分享 | bridge.js:200-274（native.share） | 退到 navigator.share |
| `revert` | 即发 | `(String jsCallbackExpr)` | 无返回（注册返回键拦截表达式） | bridge.js:200-274（native.bindBack） | 返回键走双击退出 JS 逻辑 |
| `night` | 同步 | `() -> Boolean` | true=浅色 / false=深色（语义见 imageViewer.js:300-313） | imageViewer.js:300-313 | 退到 `matchMedia('(prefers-color-scheme: dark)')` |
| `getpage` | 同步 | `() -> String` | 应用版本名 | bridge.js:200-274（native.versionName）; updateChecker.js:267-275 | 更新检查版本比较失效/需确认 |
| `getfile` | 同步 | `(String path) -> String(base64)` | 读取文件 Base64（协议文本等） | licensesViewer.js:33-41 | 退到 fetch/需确认 |
| `getcode` | 同步 | `() -> String` | 应用版本号 | bridge.js:200-274（native.versionCode） | 需确认 |
| `details` | 即发 | `()` | 无返回（打开应用权限设置页） | permission.js:109-111 | 无引导，需确认 |
| `behold` | 即发（注册回调名） | `(String callbackName)` | 无返回 | permission.js:51-76 | 无法申请权限，resolve(-1) |
| `addfile` | 即发 | `(String path, String base64) -> Boolean/需确认` | 追加写文件（分块导出后续块） | backupIO.js:71-75,433-452 | 分块导出退化 |
| `renew` | 即发 | `(Boolean)` | 无返回（平台启动脚本） | 历史 Web APP 平台 | 需确认（平台初始化，可忽略/空实现） |
| `circle` | 即发 | `(Boolean)` | 无返回（平台启动脚本） | 历史 Web APP 平台 | 需确认（平台初始化，可忽略/空实现） |
| `download` | 同步 | `(String url, String fileName, String cbName) -> Long` | 返回任务 id，进度经 `downloadProgress(id)` 轮询 | 旧版 updateChecker（已被 `update*` 取代） | 退到 `browse` 打开浏览器 |
| `downloadProgress` | 同步 | `(Long id) -> String(JSON)` | 任务视图（同 `updateState` 字段） | 同上 | 需确认 |
| `installApk` | 同步 | `(String path) -> Boolean` | 是否调起系统安装器 | 同上 | 需确认 |
| `hasInstallPermission` | 同步 | `() -> Boolean` | 是否已获"安装未知应用"权限 | updateDialog.js 安装前检测 | 视为无权限→跳设置页 |
| `openInstallPermissionSettings` | 同步 | `() -> Boolean` | 是否成功跳转系统设置页 | updateDialog.js | 忽略（提示用户手动设置） |
| `updateStart` | 同步 | `(String sourcesJson, String version, String fileName, String sha256) -> Boolean` | 是否受理（已在下载返回 true）；`sourcesJson` 为 `[{"name","url"}]` 测速候选，`sha256` 可为空 | updateChecker.js `updStartDownload` | 无该方法→按钮改为打开发布页 |
| `updateState` | 同步 | `() -> String(JSON)` | `{"state":"IDLE\|PROBING\|DOWNLOADING\|PAUSED\|VERIFYING\|DONE\|FAILED","bytes","total","speed","source","error","version","file"}`；无任务为 `IDLE` | updateChecker.js `updPoll`（700 ms） | 视为 IDLE，进度区不渲染 |
| `updatePause` | 同步 | `() -> Boolean` | 是否已暂停 | updateDialog.js 暂停 | 忽略点击 |
| `updateResume` | 同步 | `() -> Boolean` | 是否已继续 | updateDialog.js 继续下载 | 忽略点击 |
| `updateCancel` | 同步 | `() -> Boolean` | 是否已取消（删除临时文件） | updateDialog.js 取消 | 忽略点击 |
| `updateReset` | 同步 | `() -> Boolean` | 清理已完成/失败任务 | 弹窗关闭 | 忽略点击 |
| `updateInstall` | 同步 | `() -> Boolean` | 是否调起系统安装器（缺权限时跳设置页并返回 false） | updateDialog.js 安装更新 | 无该方法→打开发布页 |

> **更新组说明**：应用内更新不再走 `runJava`，改由原生 `UpdateManager` + `UpdateDownloadService`（前台服务、1 MB 分片、最多 4 线程、可续传）+ `UpdateInstaller`（FileProvider）承载。
> `updateStart` 内部对各 `sources` 并发做 Range 探测按实测吞吐择优；完成后流式 SHA-256 与发行资产 `digest` 比对，安装前再比对签名证书，避免装了无法覆盖的包。前端调用点：`js/features/update/updateChecker.js`、`js/features/update/updateDialog.js`。

> 注：`browse` 在 licensesViewer.js 与 updateChecker.js 均为 runJava ACTION_VIEW 失败后的兜底；`getfile`/`gainfile` 是两套独立的读文件入口（协议查看 vs 备份/笔记），返回均为 Base64。

---

## ② 各方法详细说明与关键代码片段

### 2.1 检测与全局约定（bridge.js）

- `js/core/bridge.js:8`：`var hasWebapp = typeof window.webapp==='object' && window.webapp!==null;`
- `js/core/bridge.js:131-135`：注释明确说明不能用裸 `typeof webapp.xxx`（未注入时抛 `ReferenceError`），正确写法是 `typeof webapp!=='undefined' && webapp && typeof webapp.xxx==='function'`。
- `js/core/bridge.js:133`：`_syncBarsColorOnly()` → `if (typeof webapp!=='undefined' && webapp && typeof webapp.color==='function') webapp.color(_barsBgColor);`

### 2.2 同步返回值型

**`getdira()` / `getdirb()` / `getdirc()`** — 返回目录路径字符串，调用方普遍要求以 `/` 开头。
- `js/features/backup/backupIO.js:26-37`：`var EXT_ROOT = hasWebapp && ...getdira() ? webapp.getdira().replace(/\/?$/, '/') + 'BaiyunStudio.data/CloudNoteX/' : '/storage/emulated/0/';`
- `js/features/notes/notes.js:113-127`：分享临时目录优先 `webapp.getdirb()`，回退 `webapp.getdirc()`。
- `js/features/data/dataManage.js:626-654`：`_dmProbeDirs()` 用 `getdirc()`（截掉末尾 `/files`）+ `getdirb()`。
- `plugins/filePicker.js:340-342,1325`、`plugins/albumPicker.js:1026+` 动态调用。

**`color(String hex)`** — 系统栏/状态栏着色。
- `js/core/bridge.js:177-185`：IIFE 中 `webapp.color(bg)`；`dark ? '#0F110F' : '#F7F5F0'`。
- `lock.html:64`：`webapp.color(bg)`（与 runJava `_lkEdge` 配合）。

**`rights()` / `bestow()` / `behold(String cbName)` — 权限组。**
- `js/core/permission.js:17-24`：`window.__yunjiPermResult = function(result){...}`，`result` 0=允许、1=拒绝、2=拒绝且不再询问。
- `js/core/permission.js:27-30`：`hasStoragePerm()` → `webapp.bestow()` 同步布尔；非 webapp 视为 true。
- `js/core/permission.js:51-76`：`_permRequest()`：无 `rights` resolve(-1)；已有权限 resolve(0)；否则 `webapp.behold('__yunjiPermResult')` 注册回调名，再 `webapp.rights()` 发起申请；20 秒超时兜底。
- `js/core/permission.js:109-111`：`guideStoragePerm()` → `webapp.details()`。

**`getpage()` / `getcode()`** — 版本名/版本号。
- `js/core/bridge.js:200-274`：`native.versionName()` → `webapp.getpage()`；`native.versionCode()` → `webapp.getcode()`，均返回 String。
- `js/features/update/updateChecker.js:267-275`：`_updCurrentVersion()` 用 `native.versionName()`。

**`gainsize(String path)`** — `js/features/data/dataManage.js:289-298`：`_dmFileSize()` 返回 number，不存在返回 -1；`plugins/filePicker.js:422,834,1685`。

**`night()`** — `plugins/imageViewer.js:300-313`：`_safeCall('night',[],null)`，语义 true=浅色 / false=深色；回退 `matchMedia`。

**`share(String text)` / `notify(...)` / `remove(Number id)` / `revert(String js)` / `secede()`** — bridge.js native 封装（200-274）：
```js
share(text)      -> webapp.share(text)                                   // Boolean
bindBack()       -> webapp.revert('window.nativeBack&&window.nativeBack()')
exit()           -> webapp.secede()
versionName()    -> webapp.getpage()
versionCode()    -> webapp.getcode()
canNotify()      -> typeof webapp.notify==='function'
notify(id,title,text,clickJs) -> webapp.notify(Number(id)||0, String(title||''), String(text||''), String(clickJs||'')) // Boolean
removeNotify(id) -> webapp.remove(Number(id)||0)
```
`js/core/bridge.js:285-289` `_doExit()` → `webapp.secede()`；nativeBack 双击退出。

### 2.3 文件 IO 型（同步）

- `js/features/backup/backupIO.js:51-89`：
  - `extAvailable()` 需要 `savefile` + `listfile` 两个 function。
  - `extEnsureDir(path)`：`webapp.stayfile(path)` 为 true 则跳过，否则 `webapp.savefile(path, null)` 建目录。
  - `extWrite(path, b64)`：`webapp.savefile(path, b64)`。
  - `extAppend(path, b64)`：`webapp.addfile(path, b64)`。
  - `extList(path)`：`webapp.listfile(path)` 返回以 `\` 分隔的字符串，目录项以 `/` 结尾。
  - `extRead(path)`：`webapp.gainfile(path)` 返回 Base64。
  - `extDelete(path)`：`webapp.awayfile(path)`。
- `js/features/backup/backupIO.js:433-452` `_writeChunked()`：首块 `savefile`，后续 `addfile`，每块 100 万字符。
- `js/features/notes/notes.js:157-200` `_shareAsFile()`：`webapp.savefile(path, _utf8ToB64(text))` + `webapp.givefile(path)` 调起系统分享；失败则 `webapp.awayfile(path)` 清理；降级 `navigator.share`。
- `js/features/notes/noteFile.js:170-172`：`webapp.gainfile(item.path)` 读 Base64 后 UTF-8 解码。
- `js/features/licenses/licensesViewer.js:33-41` `_licReadFile(path)`：`var b64 = webapp.getfile(path)` 同步返回 Base64。

### 2.4 回调型

**`pickfile(String defaultDir, String cbName)`**
- `js/features/backup/backupImport.js:154-205` `importFromSystem()`：首选 FilePicker 插件；fallback：`hasFilePicker()`（检测 `typeof webapp.pickfile==='function'`，backupIO.js:318-321）→ `cbName='__yunjiPickCb_'+Date.now()`，30 秒超时降级，`window[cbName]=function(selectedPath){...}`，调用 `webapp.pickfile(EXT_BACKUP_DIR, cbName)`。回调参数=选中文件路径字符串。
- `plugins/filePicker.js:1662-1700` `_nativePick()`：`global.webapp.pickfile(dir||'', cbName)`，`cbName='__bycFpPick_'+Date.now()+'_'+random`，回调 `function(selectedPath)`，120 秒超时+focus 兜底；回调内用 `gainsize` 校验。

**`readfileChunk(String path, Number offset, Number length, String cbName)`**
- `js/features/backup/backupIO.js:286-313`：`_hasNativeChunkedRead()` 检测；`_readChunk()` 优先 `webapp.readfileChunk(path, offset, length, cbName)`；回调签名 `window[cb](base64, bytesRead, totalSize)`；无此方法退到 `runJava` 版 `_yjReadChunk`（30 秒超时）。

**`rights()` + `behold(cbName)`（权限申请，见 2.2）**。

### 2.5 即发即弃型

- `toast(msg)`：`js/core/bridge.js`（封装）、`js/features/backup/backupIO.js:344`（通知点击 JS 字符串 `webapp.toast('备份文件位于 BaiyunStudio.data/CloudNoteX/backup/');`）、`plugins/imageViewer.js:238-244`（`_toast`）。
- `notify(id,title,text,clickJs)` / `remove(id)`：`js/features/backup/backupIO.js:332-349`：通知 ID 900001（备份文件位置），clickJs 为可执行的 JS 字符串。
- `browse(url)`：`js/features/licenses/licensesViewer.js:58-62`、`js/features/update/updateChecker.js:208-212`，均为 runJava 打开链接失败后的兜底。
- `secede()` / `revert(js)` / `share(text)`：bridge.js native 封装。
- `renew(Boolean)` / `circle(Boolean)`：历史 Web APP 平台启动脚本 `webapp.renew(false); webapp.circle(false);`（平台私有初始化，需确认语义；可先空实现）。

### 2.6 插件中的动态调用（`_safeCall` 统一兜底）

- `plugins/albumPicker.js:262-267`：`_safeCall(method,args,fallback)` 用 `global.webapp[method].apply` 并 try/catch 兜底。
- `plugins/filePicker.js:269-274`：同上。
- 动态调用方法：`getdira`、`getdirb`、`getdirc`、`listfile`、`gainsize`、`stayfile`、`gainfile`、`bestow`、`rights`、`toast`、`night`——均已在方法全集中，无新增方法。
- `plugins/albumPicker.js:51-52` 顶部注释声明依赖：`runJava/listfile/stayfile/gainfile/getdira/toast`。
- `plugins/filePicker.js:76-78,89` 顶部注释声明依赖：`listfile/gainfile/gainsize/stayfile/getdira/getdirb/getdirc/bestow/rights/toast`，外加 `pickfile`。
- `plugins/imageViewer.js` 注释依赖：`night()` / `toast()`。

---

## ③ `runJava(...)` 用途专章（共 7 种）

统一模式：前端传入一段 BeanShell/Java 源码字符串，平台动态编译执行；源码里定义的方法通过 `webview.evaluateJavascript(callbackName + '(' + args + ')')` 把结果回调到 JS。原生 Kotlin 兼容层要么实现等价的 `runJava`（动态执行），要么为每种用途提供专用方法并在 `runJava` 里按脚本特征分派到等价 Kotlin 实现。

1. **系统栏 / 边到边 Insets**（`js/core/bridge.js:11-89,146-160`）
   - 脚本 `JAVA_BARS`：`void yunjiEdgeToEdge(boolean enable, boolean dark, String bg, boolean gesture)`，调用 `window.__yunjiInsets(top, bottom, edge)` 回调；内部 `_yjPushInsets` 计算状态栏/导航栏高度与手势区。
   - 调用：首次 `webapp.runJava(JAVA_BARS + call)` 置 `_barsJavaLoaded`，后续仅 `webapp.runJava(call)`；`call='yunjiEdgeToEdge('+enable+','+dark+',"'+bg+'",'+gesture+');'`；失败重发全量。
   - 重试时序 `[300,800,1500,2400,3600]`ms（bridge.js:140）；`visibilitychange` 回前台补发（190-197）。
   - 回调用途：`window.__yunjiInsets(top,bottom,edge)` → `_syncInsetsCss()`（bridge.js:120-127）设 CSS 变量 `--sat`/`--sab`；无 webapp 时删除变量。
   - 等价 Kotlin：设置系统栏 immersive/edge-to-edge + 计算 insets 后 evaluateJavascript 回调 `__yunjiInsets`。

2. **文件分块读取**（`js/features/backup/backupIO.js:192-238,260-282`）
   - 脚本 `JAVA_FILE_IO`：`void yunjiReadFileChunk(String path, int offset, int length, String callbackName)`，`RandomAccessFile` 分块读，`Base64.NO_WRAP`，`webview.post` → `evaluateJavascript(_cb+"('"+_b64+"',"+_read+","+_total+")")`。
   - 调用：`webapp.runJava('yunjiReadFileChunk("'+escPath+'",'+offset+','+length+',"'+cbName+'");')`，`cbName='__yjChunk_'+Date.now()+'_'+random`，30 秒超时。
   - 回调：`window[cb](base64, bytesRead, totalSize)` → 备份恢复 `_doRestoreChunked()` 按 1MB 拼装（`backupImport.js:44-124`）。
   - 若无 `readfileChunk` 专用方法则走此路径；等价 Kotlin：分块读文件并回调 base64/长度/总长。

3. **更新检查 HTTP GET**（`js/features/update/updateChecker.js:56-137`）
   - 脚本 `_updJavaSource()`：`void yunjiHttpGet(String reqUrl, String callbackName)`，`HttpURLConnection` 请求，`evaluateJavascript(_cb+"("+_c+","+org.json.JSONObject.quote(_b)+")")` → `window[cb](httpCode, bodyString)`。
   - 调用：首次 `runJava(_updJavaSource())` 置 `_updJavaLoaded`，再 `runJava('yunjiHttpGet("'+esc+'","'+cb+'");')`，`cb='__updHttp_'+Date.now()+'_'+random`，15 秒超时。
   - 回调用途：解析更新 JSON（版本号、下载地址等）。Java 兜底原因：`file://` 页面 `fetch` 跨源被拦。
   - 等价 Kotlin：用 OkHttp/HttpURLConnection GET 后 evaluateJavascript 回调 `(httpCode, body)`。

4. **相册媒体扫描**（`plugins/albumPicker.js:942-1020`）
   - 脚本：MediaStore 查询图片（`DATA`/`BUCKET_DISPLAY_NAME`/`DATE_MODIFIED`），JSONArray 组装 `{path,folder,mtime}`，Base64 编码，回调 `webview.evaluateJavascript("window.BaiyunStudio.AlbumPicker._cb['"+cbName+"']('"+payload+"')")`。
   - `cbName='g'+seq+'_'+Date.now().slice(-6)`，超时 `_options.javaTimeout`，失败 payload=`'ERROR:'+msg`。
   - 调用：`webapp.runJava(java)` 一次（albumPicker.js:1014）。
   - 等价 Kotlin：ContentResolver 查 MediaStore + 拼 JSON + Base64 → 回调插件内部 `_cb`。

5. **数据管理 / 存储占用探测**（`js/features/data/dataManage.js:465-579`）
   - 脚本 `_dmJavaSource()`：`dmDirSize(File)` + `void dmScanSize(String cb)`；`StatFs('/data')` 取 totalBytes/availableBytes，包名 codePath 及目录、dataDir、externalFilesDir 递归求和。
   - 回调：`"window."+_cb+"('"+_t+"','"+_f+"','"+_a+"','"+_d+"','"+_x+"','"+_ad+"')"` → `window[cb](total,free,apk,data,ext,body)`（全数字串）。
   - 调用：`cb='__dmSize_'+Date.now()+'_'+random`，`DM_PROBE_TIMEOUT=9000ms`，首次 `runJava(_dmJavaSource())` 置 `_dmJavaReady`，再 `runJava('dmScanSize("'+cb+'");')`。
   - 回调用途：组装 `{totalBytes,freeBytes,apkBytes,dataBytes,extBytes,bodyBytes,ok}` 展示存储占用。
   - 等价 Kotlin：`StatFs` + 目录递归求和 → evaluateJavascript 回调 6 个数字串。

6. **协议 / 许可证查看打开外链**（`js/features/licenses/licensesViewer.js:44-62`）
   - 脚本：`import android.content.Intent; import android.net.Uri; Intent _licIntent=new Intent(Intent.ACTION_VIEW,Uri.parse("'+safeUrl+'")); _licIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK); context.startActivity(_licIntent);`
   - 使用 BeanShell 上下文里的 `context` 变量（平台注入）；失败退到 `webapp.browse(url)`，再退到 `window.open`。
   - 等价 Kotlin：ACTION_VIEW Intent。

7. **更新检查打开外链**（`js/features/update/updateChecker.js:192-214`）
   - 脚本：同 6 的 ACTION_VIEW Intent（用 `context` 变量）；失败退到 `webapp.browse(url)`，再 `window.open`。
   - 等价 Kotlin：同 6。

8. **锁屏页系统栏/边到边**（`lock.html:30-66`）
   - `syncEdge()`：`typeof window.webapp!=='object' || !window.webapp → return;`；runJava 存在则 `runJava(java + '_lkEdge('+(isDark?'true':'false')+',"'+bg+'");')`。
   - 脚本 `void _lkEdge(boolean dark, String bg)`：通过 `webview.getContext()` 找 Activity，`setSystemUiVisibility` + 透明状态栏/导航栏（lock.html:36-60）。
   - 随后 `webapp.color(bg)`（lock.html:64）；`ThemeBoot.onChange` 再次 `syncEdge`。
   - 等价 Kotlin：同 1 的 edge-to-edge + 着色。

> 归纳：8 处 `runJava` 用途（用户列的 7 类，其中「打开外链」实为 licensesViewer 与 updateChecker 两处独立脚本，故脚本用途计 8 处 / 7 类）。原生侧最省事的实现：`runJava` 内按脚本特征字符串匹配分派；或为每类提供专用 `@JavascriptInterface` 方法 + `runJava` 识别后转调。

---

## ④ 前端期望的 `window.webapp` 对象形状（原生注入层实现清单）

> 排序依据：不实现则核心功能（启动、编辑、文件、返回键）直接失效=P0；影响重要功能但可降级=P1；锦上添花/平台初始化=P2。
> **方法级计数（共 44 个）：P0 = 27 个，P1 = 3 个，P2 = 2 个，更新组 = 12 个**（`download` 系 3 项 + 安装权限 2 项 + `update*` 7 项，由原生更新服务实现，前端已全部接入）。

### P0 必备（核心可用）
1. `getdira()` / `getdirb()` / `getdirc()` → String 路径（`/` 开头）
2. `gainfile(path)` → String Base64
3. `savefile(path, base64OrNull)` / `addfile(path, base64)` / `awayfile(path)`
4. `listfile(path)` → String（`\` 分隔，目录 `/` 结尾）
5. `stayfile(path)` → Boolean
6. `gainsize(path)` → Number（不存在 -1）
7. `pickfile(defaultDir, cbName)` → 回调 `window[cb](selectedPath)`
8. `runJava(javaSource)` → 即发（按 §3 分派 8 类脚本；若不实现，系统栏/分块读/更新/相册/存储探测/外链/锁屏全部失效或降级）
9. `color(hex)` → 即发（系统栏着色，bridge/lock 均用）
10. `toast(msg)` → 即发
11. `share(text)` → Boolean；`givefile(path)` → 即发（分享）
12. `revert(jsExpr)` → 即发（返回键）；`secede()` → 即发（退出）
13. `rights()` / `bestow()` / `behold(cbName)` / `details()` → 权限组
14. `notify(id,title,text,clickJs)` / `remove(id)` → 通知组
15. `getpage()` / `getcode()` → String（版本，更新检查依赖）
16. `browse(url)` → 即发（外链兜底）

### P1 重要（影响备份/更新/相册/主题）
17. `readfileChunk(path, offset, length, cbName)` → 回调 `window[cb](base64, bytesRead, totalSize)`（无则必须靠 runJava 分块读）
18. `getfile(path)` → String Base64（协议查看）
19. `night()` → Boolean（图片查看器主题，可 matchMedia 降级）
20. `renew(Boolean)` / `circle(Boolean)`：若需与平台启动脚本兼容则实现（见 P2，实际由历史 Web APP 平台触发，可能必须空实现以防报错）

### P2 可选 / 需确认
21. `renew(false)` / `circle(false)`：平台私有初始化，语义需确认；建议空实现避免 `TypeError`。
22. 所有 §3 中 runJava 脚本对应的**专用 Kotlin 方法**若实现，可将 runJava 降级为可选——但当前前端强依赖 runJava 存在性（bridge/lock/albumPicker/isSupported），故 runJava 本身仍列 P0。

**降级原则**：前端普遍用 `typeof webapp.xxx==='function'` 逐方法检测，因此兼容层可以只注入部分方法；未注入的方法会走前端既有降级路径。但 `runJava`、`pickfile`、`gainfile/savefile/listfile`、`color`、`rights` 组属于无良好降级的核心，优先实现。

---

## ⑤ 附加：前端 localStorage key（供原生共享参考）

> 仅列 key 名。`yunji.*` 为直接字面量 key；`store.*()` 系列经 `js/core/storage.js` 加密后统一落为 `localStorage['yunji.'+k]`（迁移旧 `liubai.` 前缀）。

**直接字面量 key**
- `yunji.agreed`, `yunji.agreementVer`, `yunji.applock`, `yunji.applock.back`, `yunji.applock.log`, `yunji.applock.notice`, `yunji.applock.session`, `yunji.dk.v2`, `yunji.onboarded`, `yunji.privacy`, `yunji.privacy.attempt`, `yunji.privacy.pendingIn`, `yunji.privacy.visited`, `yunji.sq.attempt.`, `yunji.sq.main`, `yunji.sq.pin`, `yunji.sq.recover`, `yunji.theme`, `yunji.theme.pref`, `yunji.zkdevice`
- `notex.filter`, `notex.filter.privacy`
- `SC_DEVICE_KEY_STORE` / `ZK_DEVICE_KEY_STORE`（`js/core/crypto.js:212,232`、`js/core/zkCrypto.js:204,215`；具体字面量值需确认）

**store 逻辑 key（实际落 `yunji.` + 此名，XXTEA 加密）**
- `applock`, `careState`, `mails`, `mailsDeleted`, `noteColors`, `permFirstAsked`, `privacyGhosts`, `profile`, `qsBottom`, `qsSide`, `settings`, `tagMeta`, `tagMeta.privacy`, `trashWarnDay`, `ui`

**可能与原生共享**：`yunji.applock*`（应用锁状态）、`yunji.theme`/`yunji.theme.pref`（主题）、`settings`（经 store 加密，落 `yunji.settings`）、`permFirstAsked`（权限询问标记，落 `yunji.permFirstAsked`）。注意这些值多为 XXTEA 加密 JSON，原生共享前需确认加解密（需确认）。

---

*文档生成：基于当前前端源码快照的静态分析；所有行号对应分析时文件状态，源码变更后需复核。*
