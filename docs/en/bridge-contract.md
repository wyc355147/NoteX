<!--
  @file docs/en/bridge-contract.md
  @description Contract between the WebView frontend and the native bridge (window.webapp)
  @version 1.1.0
-->
# The `webapp` bridge contract

The frontend reaches native capabilities through `window.webapp`, implemented with
`@JavascriptInterface`. This document is the single source of truth for the native side: method
names, parameters, and callback signatures all follow this table. A new or changed method
updates this document **before** the code changes.

Detection idiom:

```js
var hasWebapp = typeof window.webapp === 'object' && window.webapp !== null;
if (hasWebapp && typeof webapp.xxx === 'function') { /* call */ }
```

Never test `typeof webapp.xxx` directly: when the object is not injected that expression throws
`ReferenceError`.

---

## 1. Method inventory

**44 real methods** (`renew` and `circle`, called by the historical Web APP platform bootstrap script, are
included; `xxx` and `json` are not methods and are excluded; the last 12 are the download and in-app
update group).

| Method | Call style | Parameters | Return / callback signature | Main call sites | Degradation when absent |
|---|---|---|---|---|---|
| `runJava` | Fire and forget (the script itself registers JS callbacks) | `(String javaSource)` | No direct return; the script calls `webview.evaluateJavascript` → `window[cb](...)` | bridge.js:152,159; backupIO.js:270-282; updateChecker.js:122-133; dataManage.js:563-577; licensesViewer.js:52-56; albumPicker.js:1014; lock.html:35-63 | Every use has a fallback (see §3): insets→CSS, chunked read→disabled or whole file, HTTP→fetch, storage probe→directory API, open link→`browse`/`window.open`, album→MediaStore JS, lock screen bars→`color` only |
| `pickfile` | Callback | `(String defaultDir, String callbackName)` | `window[cb](String selectedPath)`; cancellation needs confirmation | backupImport.js:186-198; filePicker.js:1678-1690; backupIO.js:318-321 (detection) | backupImport falls back to the FilePicker plugin or pasted text; filePicker falls back to its built-in directory browser |
| `gainfile` | Synchronous | `(String path) -> String` (Base64) | Base64 of the file; null on failure | backupIO.js:80-84; notes.js:170-172 (`noteFile`); albumPicker.js:2228; filePicker.js:2156 | backupIO cannot read the backup and reports an error; `noteFile` needs confirmation |
| `stayfile` | Synchronous | `(String path) -> Boolean` | true when the directory exists | backupIO.js:55-62; albumPicker.js:1042; filePicker.js (detection) | backupIO cannot confirm the directory and goes through `savefile` to create it; albumPicker filesystem scan degrades |
| `toast` | Fire and forget | `(String msg)` | None | bridge.js (wrapper), backupIO.js:344, imageViewer.js:238-244 | Falls back to each module's own DOM toast |
| `listfile` | Synchronous | `(String path) -> String` | Child names separated by `\`; directories end with `/` | backupIO.js:76-79; albumPicker.js:1042; filePicker.js:357,390 | Directory browsing is limited; albumPicker's `isSupported` depends on `listfile\|\|stayfile` |
| `getdira` | Synchronous | `() -> String` | External/public storage root, starts with `/` | backupIO.js:26-37; albumPicker.js:1026+; filePicker.js:340,1325 | Falls back to `/storage/emulated/0/` |
| `getdirb` | Synchronous | `() -> String` | App-specific external directory, starts with `/` | notes.js:113-127; filePicker.js:340; dataManage.js:626-654 | notes falls back to `getdirc()`; others need confirmation |
| `getdirc` | Synchronous | `() -> String` | Internal data directory, starts with `/` | notes.js:113-127; dataManage.js:626-654; filePicker.js:340 | Needs confirmation |
| `color` | Fire and forget | `(String hexColor)` | None | bridge.js:133,177-185; lock.html:64 | System bars are not tinted; the CSS theme still applies |
| `savefile` | Synchronous | `(String path, String base64OrNull) -> Boolean` | Writes a file; a null second argument creates a directory | backupIO.js:55-89,433-452; notes.js:157-200 | External backup and sharing unavailable; notes falls back to `navigator.share` |
| `notify` | Fire and forget (return value read) | `(Number id, String title, String text, String clickJs) -> Boolean` | `clickJs` is the JavaScript run when the notification is tapped | bridge.js:200-274; backupIO.js:332-345 | `canNotify()` returns false and notifications are disabled |
| `awayfile` | Fire and forget | `(String path)` | None (deletes a file or directory) | backupIO.js:85-89; notes.js:134-144,157-200 | Temporary files are left behind; needs confirmation |
| `secede` | Fire and forget | `()` | None (exits the app) | bridge.js:200-274,285-289 | Falls back to web-side exit handling |
| `remove` | Fire and forget | `(Number id)` | None (removes a notification) | bridge.js:200-274; backupIO.js:347-349 | Notifications stay in the shade |
| `gainsize` | Synchronous | `(String path) -> Number` | Byte size; -1 when missing | dataManage.js:289-298; filePicker.js:422,834,1685 | Size shown as unknown |
| `browse` | Fire and forget | `(String url)` | None (opens the system browser) | licensesViewer.js:58-62; updateChecker.js:208-212 | Falls back to `window.open` |
| `rights` | Fire and forget (triggers an async callback) | `()` | None; requires `behold(cbName)` first, then calls `window[cb](0\|1\|2)` | permission.js:51-76; filePicker.js:2059 | `_permRequest` resolves -1, treated as no permission |
| `readfileChunk` | Callback | `(String path, Number offset, Number length, String cbName)` | `window[cb](String base64, Number bytesRead, Number totalSize)` | backupIO.js:286-313 | Falls back to the `runJava` version `_yjReadChunk` |
| `givefile` | Fire and forget | `(String path)` | None (system file share) | notes.js:157-200 | Falls back to `navigator.share` or text sharing |
| `bestow` | Synchronous | `() -> Boolean` | Whether storage permission is already granted | permission.js:27-30; filePicker.js:2058 | Treated as true outside webapp |
| `share` | Synchronous | `(String text) -> Boolean` | Whether the system text share sheet opened | bridge.js:200-274 (`native.share`) | Falls back to `navigator.share` |
| `revert` | Fire and forget | `(String jsCallbackExpr)` | None (registers the back-key handler expression) | bridge.js:200-274 (`native.bindBack`) | Back key uses the double-tap-to-exit JS logic |
| `night` | Synchronous | `() -> Boolean` | true = light, false = dark (semantics per imageViewer.js:300-313) | imageViewer.js:300-313 | Falls back to `matchMedia('(prefers-color-scheme: dark)')` |
| `getpage` | Synchronous | `() -> String` | App version name | bridge.js:200-274 (`native.versionName`); updateChecker.js:267-275 | Version comparison for update checks breaks |
| `getfile` | Synchronous | `(String path) -> String` (Base64) | Base64 of the file (licence texts and similar) | licensesViewer.js:33-41 | Falls back to `fetch` or needs confirmation |
| `getcode` | Synchronous | `() -> String` | App version code | bridge.js:200-274 (`native.versionCode`) | Needs confirmation |
| `details` | Fire and forget | `()` | None (opens the app permission settings screen) | permission.js:109-111 | No guidance path |
| `behold` | Fire and forget (registers a callback name) | `(String callbackName)` | None | permission.js:51-76 | Permission cannot be requested; resolves -1 |
| `addfile` | Fire and forget | `(String path, String base64) -> Boolean` | Appends to a file (later chunks of a chunked export) | backupIO.js:71-75,433-452 | Chunked export degrades |
| `renew` | Fire and forget | `(Boolean)` | None (platform bootstrap) | historical Web APP platform | No-op is acceptable |
| `circle` | Fire and forget | `(Boolean)` | None (platform bootstrap) | historical Web APP platform | No-op is acceptable |
| `download` | Synchronous | `(String url, String fileName, String cbName) -> Long` | Task id; poll `downloadProgress(id)` | legacy updateChecker (superseded by `update*`) | Falls back to `browse` |
| `downloadProgress` | Synchronous | `(Long id) -> String(JSON)` | Task view (same fields as `updateState`) | legacy | Needs confirmation |
| `installApk` | Synchronous | `(String path) -> Boolean` | Whether the system installer was launched | legacy | Needs confirmation |
| `hasInstallPermission` | Synchronous | `() -> Boolean` | Whether "install unknown apps" is granted | updateDialog.js before install | Treated as denied → open settings |
| `openInstallPermissionSettings` | Synchronous | `() -> Boolean` | Whether the settings page opened | updateDialog.js | Ignore; ask the user to enable it |
| `updateStart` | Synchronous | `(String sourcesJson, String version, String fileName, String sha256) -> Boolean` | Whether accepted (true when a task is already running); `sourcesJson` is `[{"name","url"}]` probe candidates, `sha256` may be empty | updateChecker.js `updStartDownload` | Without it the button opens the release page |
| `updateState` | Synchronous | `() -> String(JSON)` | `{"state":"IDLE\|PROBING\|DOWNLOADING\|PAUSED\|VERIFYING\|DONE\|FAILED","bytes","total","speed","source","error","version","file"}`; `IDLE` when no task exists | updateChecker.js `updPoll` (700 ms) | Treated as IDLE, progress area not rendered |
| `updatePause` | Synchronous | `() -> Boolean` | Whether it paused | updateDialog.js pause | Ignore the click |
| `updateResume` | Synchronous | `() -> Boolean` | Whether it resumed | updateDialog.js resume | Ignore the click |
| `updateCancel` | Synchronous | `() -> Boolean` | Whether it cancelled (temp file removed) | updateDialog.js cancel | Ignore the click |
| `updateReset` | Synchronous | `() -> Boolean` | Clears a finished or failed task | dialog close | Ignore the click |
| `updateInstall` | Synchronous | `() -> Boolean` | Whether the installer launched (opens settings and returns false when the permission is missing) | updateDialog.js install | Without it the button opens the release page |

> **Update group**: in-app updates no longer go through `runJava`; they run on the native
> `UpdateManager` + `UpdateDownloadService` (foreground service, 1 MB chunks, up to 4 lanes, resumable)
> + `UpdateInstaller` (FileProvider). `updateStart` probes every source with Range requests and keeps
> the fastest by measured throughput, then verifies a streaming SHA-256 against the release `digest`
> and compares signing certificates before install. Front-end call sites:
> `js/features/update/updateChecker.js` and `js/features/update/updateDialog.js`.

> `browse` is the last resort after a failed `runJava` ACTION_VIEW in both licensesViewer.js and
> updateChecker.js. `getfile` and `gainfile` are two separate read entry points (licence viewing
> vs backup and notes); both return Base64.

---

## 2. Method details and key call sites

### 2.1 Detection and global conventions (bridge.js)

- `js/core/bridge.js:8`: `var hasWebapp = typeof window.webapp==='object' && window.webapp!==null;`
- `js/core/bridge.js:131-135`: a comment states explicitly that bare `typeof webapp.xxx` is wrong
  because it throws `ReferenceError` when the object is not injected; the correct form is
  `typeof webapp!=='undefined' && webapp && typeof webapp.xxx==='function'`.
- `js/core/bridge.js:133`: `_syncBarsColorOnly()` → `if (typeof webapp!=='undefined' && webapp && typeof webapp.color==='function') webapp.color(_barsBgColor);`

### 2.2 Synchronous return values

**`getdira()` / `getdirb()` / `getdirc()`** return directory path strings; callers generally
require a leading `/`.
- `js/features/backup/backupIO.js:26-37`: `var EXT_ROOT = hasWebapp && ...getdira() ? webapp.getdira().replace(/\/?$/, '/') + 'BaiyunStudio.data/CloudNoteX/' : '/storage/emulated/0/';`
- `js/features/notes/notes.js:113-127`: the share temp directory prefers `webapp.getdirb()`, then
  falls back to `webapp.getdirc()`.
- `js/features/data/dataManage.js:626-654`: `_dmProbeDirs()` uses `getdirc()` (with the trailing
  `/files` stripped) plus `getdirb()`.
- `plugins/filePicker.js:340-342,1325` and `plugins/albumPicker.js:1026+` call them dynamically.

**`color(String hex)`** tints the system and status bars.
- `js/core/bridge.js:177-185`: inside an IIFE, `webapp.color(bg)` with
  `dark ? '#0F110F' : '#F7F5F0'`.
- `lock.html:64`: `webapp.color(bg)`, paired with the `runJava` `_lkEdge` script.

**`rights()` / `bestow()` / `behold(String cbName)`** form the permission group.
- `js/core/permission.js:17-24`: `window.__yunjiPermResult = function(result){...}` where
  `result` is 0 = granted, 1 = denied, 2 = denied permanently.
- `js/core/permission.js:27-30`: `hasStoragePerm()` → synchronous `webapp.bestow()`; outside
  webapp it is treated as true.
- `js/core/permission.js:51-76`: `_permRequest()` resolves -1 without `rights`; resolves 0 when
  the permission is already held; otherwise calls `webapp.behold('__yunjiPermResult')` to register
  the callback name and then `webapp.rights()` to request it, with a 20 second timeout.
- `js/core/permission.js:109-111`: `guideStoragePerm()` → `webapp.details()`.

**`getpage()` / `getcode()`** return the version name and version code.
- `js/core/bridge.js:200-274`: `native.versionName()` → `webapp.getpage()` and
  `native.versionCode()` → `webapp.getcode()`, both returning String.
- `js/features/update/updateChecker.js:267-275`: `_updCurrentVersion()` uses `native.versionName()`.

**`gainsize(String path)`** — `js/features/data/dataManage.js:289-298`: `_dmFileSize()` returns a
number, -1 when the file is missing; also `plugins/filePicker.js:422,834,1685`.

**`night()`** — `plugins/imageViewer.js:300-313`: `_safeCall('night',[],null)` where true means
light and false means dark; falls back to `matchMedia`.

**`share(String text)` / `notify(...)` / `remove(Number id)` / `revert(String js)` / `secede()`** —
the `native` wrappers in bridge.js (200-274):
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
`js/core/bridge.js:285-289`: `_doExit()` → `webapp.secede()`; `nativeBack` implements
double-tap-to-exit.

### 2.3 File IO (synchronous)

- `js/features/backup/backupIO.js:51-89`:
  - `extAvailable()` requires both `savefile` and `listfile` to be functions.
  - `extEnsureDir(path)`: skip when `webapp.stayfile(path)` is true, otherwise
    `webapp.savefile(path, null)`.
  - `extWrite(path, b64)`: `webapp.savefile(path, b64)`.
  - `extAppend(path, b64)`: `webapp.addfile(path, b64)`.
  - `extList(path)`: `webapp.listfile(path)` returns a `\`-separated string with directories
    ending in `/`.
  - `extRead(path)`: `webapp.gainfile(path)` returns Base64.
  - `extDelete(path)`: `webapp.awayfile(path)`.
- `js/features/backup/backupIO.js:433-452` `_writeChunked()`: the first chunk uses `savefile`,
  later chunks use `addfile`, one million characters per chunk.
- `js/features/notes/notes.js:157-200` `_shareAsFile()`:
  `webapp.savefile(path, _utf8ToB64(text))` followed by `webapp.givefile(path)` to open the
  system share sheet; on failure `webapp.awayfile(path)` cleans up; `navigator.share` is the
  fallback.
- `js/features/notes/noteFile.js:170-172`: `webapp.gainfile(item.path)` then UTF-8 decode.
- `js/features/licenses/licensesViewer.js:33-41` `_licReadFile(path)`: `var b64 = webapp.getfile(path)`
  returns Base64 synchronously.

### 2.4 Callback style

**`pickfile(String defaultDir, String cbName)`**
- `js/features/backup/backupImport.js:154-205` `importFromSystem()`: prefers the FilePicker
  plugin; the fallback checks `hasFilePicker()` (which tests
  `typeof webapp.pickfile==='function'`, backupIO.js:318-321), builds
  `cbName='__yunjiPickCb_'+Date.now()` with a 30 second timeout, assigns
  `window[cbName]=function(selectedPath){...}`, then calls `webapp.pickfile(EXT_BACKUP_DIR, cbName)`.
  The callback argument is the selected file path.
- `plugins/filePicker.js:1662-1700` `_nativePick()`: `global.webapp.pickfile(dir||'', cbName)` with
  `cbName='__bycFpPick_'+Date.now()+'_'+random`, a `function(selectedPath)` callback, a 120 second
  timeout plus a focus fallback, and a `gainsize` validation inside the callback.

**`readfileChunk(String path, Number offset, Number length, String cbName)`**
- `js/features/backup/backupIO.js:286-313`: `_hasNativeChunkedRead()` detects it; `_readChunk()`
  prefers `webapp.readfileChunk(path, offset, length, cbName)` with the callback signature
  `window[cb](base64, bytesRead, totalSize)`; without it the code falls back to the `runJava`
  version `_yjReadChunk` (30 second timeout).

**`rights()` + `behold(cbName)`** — the permission request, see 2.2.

### 2.5 Fire and forget

- `toast(msg)`: `js/core/bridge.js` (wrapper), `js/features/backup/backupIO.js:344` (notification
  click JavaScript: `webapp.toast('Backup saved to BaiyunStudio.data/CloudNoteX/backup/');`),
  `plugins/imageViewer.js:238-244` (`_toast`).
- `notify(id,title,text,clickJs)` / `remove(id)`: `js/features/backup/backupIO.js:332-349`,
  notification ID 900001 (backup file location), where `clickJs` is executable JavaScript.
- `browse(url)`: `js/features/licenses/licensesViewer.js:58-62` and
  `js/features/update/updateChecker.js:208-212`, both the fallback after a failed `runJava` link
  open.
- `secede()` / `revert(js)` / `share(text)`: the `native` wrappers in bridge.js.
- `renew(Boolean)` / `circle(Boolean)`: the historical Web APP platform bootstrap script calls
  `webapp.renew(false); webapp.circle(false);`. These are platform-private initialisers; a no-op
  implementation is acceptable.

### 2.6 Dynamic calls inside plugins (`_safeCall` as the common fallback)

- `plugins/albumPicker.js:262-267`: `_safeCall(method,args,fallback)` uses
  `global.webapp[method].apply` inside try/catch.
- `plugins/filePicker.js:269-274`: the same pattern.
- Dynamically called methods: `getdira`, `getdirb`, `getdirc`, `listfile`, `gainsize`, `stayfile`,
  `gainfile`, `bestow`, `rights`, `toast`, `night` — all present in the inventory above; no new
  methods.
- `plugins/albumPicker.js:51-52` declares its dependencies in a header comment:
  `runJava/listfile/stayfile/gainfile/getdira/toast`.
- `plugins/filePicker.js:76-78,89` declares: `listfile/gainfile/gainsize/stayfile/getdira/getdirb/getdirc/bestow/rights/toast`
  plus `pickfile`.
- `plugins/imageViewer.js` depends on `night()` and `toast()`.

---

## 3. `runJava(...)` by purpose (8 scripts, 7 categories)

Common pattern: the frontend passes Java source as a string which the platform compiles and runs
dynamically. Methods defined in that source report results back to JavaScript through
`webview.evaluateJavascript(callbackName + '(' + args + ')')`. The Kotlin compatibility layer
either implements an equivalent `runJava` (dynamic execution) or provides one dedicated method per
purpose and dispatches by script signature inside `runJava`.

1. **System bars / edge-to-edge insets** (`js/core/bridge.js:11-89,146-160`)
   - Script `JAVA_BARS`: `void yunjiEdgeToEdge(boolean enable, boolean dark, String bg, boolean gesture)`
     calls back into `window.__yunjiInsets(top, bottom, edge)`; `_yjPushInsets` computes status bar,
     navigation bar, and gesture inset heights.
   - Call: the first call is `webapp.runJava(JAVA_BARS + call)` which sets `_barsJavaLoaded`; later
     calls only send `call='yunjiEdgeToEdge('+enable+','+dark+',"'+bg+'",'+gesture+');'`. A failure
     re-sends the full source.
   - Retry schedule `[300,800,1500,2400,3600]` ms (bridge.js:140); a `visibilitychange` handler
     re-sends when returning to the foreground (190-197).
   - Callback: `window.__yunjiInsets(top,bottom,edge)` → `_syncInsetsCss()` (bridge.js:120-127) sets
     the CSS variables `--sat` and `--sab`; without webapp the variables are removed.
   - Kotlin equivalent: set immersive/edge-to-edge, compute insets, then call back into
     `__yunjiInsets`.

2. **Chunked file read** (`js/features/backup/backupIO.js:192-238,260-282`)
   - Script `JAVA_FILE_IO`: `void yunjiReadFileChunk(String path, int offset, int length, String callbackName)`
     reads with `RandomAccessFile`, encodes with `Base64.NO_WRAP`, and posts through
     `webview.post` → `evaluateJavascript(_cb+"('"+_b64+"',"+_read+","+_total+")")`.
   - Call: `webapp.runJava('yunjiReadFileChunk("'+escPath+'",'+offset+','+length+',"'+cbName+'");')`
     with `cbName='__yjChunk_'+Date.now()+'_'+random` and a 30 second timeout.
   - Callback: `window[cb](base64, bytesRead, totalSize)`; `_doRestoreChunked()` reassembles in 1 MB
     pieces (`backupImport.js:44-124`).
   - Used when the dedicated `readfileChunk` method is missing.

3. **Update check HTTP GET** (`js/features/update/updateChecker.js:56-137`)
   - Script `_updJavaSource()`: `void yunjiHttpGet(String reqUrl, String callbackName)` performs an
     `HttpURLConnection` request and calls
     `evaluateJavascript(_cb+"("+_c+","+org.json.JSONObject.quote(_b)+")")` →
     `window[cb](httpCode, bodyString)`.
   - Call: the first call is `runJava(_updJavaSource())` which sets `_updJavaLoaded`, then
     `runJava('yunjiHttpGet("'+esc+'","'+cb+'");')` with `cb='__updHttp_'+Date.now()+'_'+random`
     and a 15 second timeout.
   - Why Java: `fetch` from a `file://` page is blocked cross-origin.
   - Kotlin equivalent: OkHttp or `HttpURLConnection` GET, then call back with `(httpCode, body)`.

4. **Photo library media scan** (`plugins/albumPicker.js:942-1020`)
   - Script: queries MediaStore for images (`DATA`, `BUCKET_DISPLAY_NAME`, `DATE_MODIFIED`),
     assembles a `JSONArray` of `{path,folder,mtime}`, Base64-encodes it, and calls back through
     `webview.evaluateJavascript("window.BaiyunStudio.AlbumPicker._cb['"+cbName+"']('"+payload+"')")`.
   - `cbName='g'+seq+'_'+Date.now().slice(-6)`, timeout `_options.javaTimeout`, failure payload
     `'ERROR:'+msg`.
   - Call: one `webapp.runJava(java)` (albumPicker.js:1014).

5. **Storage usage probe** (`js/features/data/dataManage.js:465-579`)
   - Script `_dmJavaSource()`: `dmDirSize(File)` plus `void dmScanSize(String cb)`; `StatFs('/data')`
     for total and available bytes, then recursive sums over the package code path, its directory,
     `dataDir`, and `externalFilesDir`.
   - Callback: `"window."+_cb+"('"+_t+"','"+_f+"','"+_a+"','"+_d+"','"+_x+"','"+_ad+"')"` →
     `window[cb](total,free,apk,data,ext,body)`, all numeric strings.
   - Call: `cb='__dmSize_'+Date.now()+'_'+random`, `DM_PROBE_TIMEOUT=9000` ms; the first call is
     `runJava(_dmJavaSource())` which sets `_dmJavaReady`, then `runJava('dmScanSize("'+cb+'");')`.
   - Result: `{totalBytes,freeBytes,apkBytes,dataBytes,extBytes,bodyBytes,ok}`.

6. **Opening external links (licence viewer)** (`js/features/licenses/licensesViewer.js:44-62`)
   - Script: `Intent _licIntent=new Intent(Intent.ACTION_VIEW,Uri.parse("'+safeUrl+'"));`
     `_licIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK); context.startActivity(_licIntent);`
     using the `context` variable the platform injects into the BeanShell scope; on failure it
     falls back to `webapp.browse(url)`, then `window.open`.

7. **Opening external links (update check)** (`js/features/update/updateChecker.js:192-214`)
   - Same ACTION_VIEW script as 6, with the same fallback chain.

8. **Lock screen system bars** (`lock.html:30-66`)
   - `syncEdge()` returns early when `window.webapp` is absent; otherwise
     `runJava(java + '_lkEdge('+(isDark?'true':'false')+',"'+bg+'");')`.
   - Script `void _lkEdge(boolean dark, String bg)`: finds the Activity through
     `webview.getContext()`, applies `setSystemUiVisibility` with a transparent status and
     navigation bar (lock.html:36-60).
   - Then `webapp.color(bg)` (lock.html:64); `ThemeBoot.onChange` calls `syncEdge` again.

> Summary: 8 `runJava` uses across 7 categories — "open external link" is two independent scripts,
> in licensesViewer and updateChecker. The cheapest native implementation dispatches inside
> `runJava` by matching script signature; the cleaner one exposes a dedicated
> `@JavascriptInterface` method per category and has `runJava` recognise and forward.

---

## 4. The `window.webapp` shape the frontend expects

> Priority: without the method the core flows (startup, editing, files, back key) break = P0;
> important but degradable = P1; nice to have or platform bootstrap = P2.
> **Method counts: 44 total — P0 = 27, P1 = 3, P2 = 2, update group = 12** (`download` trio + 2 install
> permissions + 7 `update*`, all implemented natively and wired into the front end).

### P0 — required for core use
1. `getdira()` / `getdirb()` / `getdirc()` → String paths starting with `/`
2. `gainfile(path)` → String Base64
3. `savefile(path, base64OrNull)` / `addfile(path, base64)` / `awayfile(path)`
4. `listfile(path)` → String (`\` separated, directories end with `/`)
5. `stayfile(path)` → Boolean
6. `gainsize(path)` → Number (-1 when missing)
7. `pickfile(defaultDir, cbName)` → callback `window[cb](selectedPath)`
8. `runJava(javaSource)` → fire and forget (dispatches the 8 script categories in §3; without it
   system bars, chunked read, update check, photo library, storage probe, external links, and lock
   screen bars all fail or degrade)
9. `color(hex)` → fire and forget (used by both bridge and lock screen)
10. `toast(msg)` → fire and forget
11. `share(text)` → Boolean; `givefile(path)` → fire and forget
12. `revert(jsExpr)` → fire and forget (back key); `secede()` → fire and forget (exit)
13. `rights()` / `bestow()` / `behold(cbName)` / `details()` → permission group
14. `notify(id,title,text,clickJs)` / `remove(id)` → notification group
15. `getpage()` / `getcode()` → String (update checks depend on these)
16. `browse(url)` → fire and forget (external link fallback)

### P1 — important (backup, updates, photo library, theme)
17. `readfileChunk(path, offset, length, cbName)` → callback
    `window[cb](base64, bytesRead, totalSize)`; without it chunked read must go through `runJava`
18. `getfile(path)` → String Base64 (licence viewing)
19. `night()` → Boolean (image viewer theme, degradable to `matchMedia`)
20. `renew(Boolean)` / `circle(Boolean)` — implement as no-ops if the platform bootstrap script
    must keep working without a `TypeError`

### P2 — optional / needs confirmation
21. `renew(false)` / `circle(false)`: platform-private initialisation whose exact semantics need
    confirmation; a no-op avoids `TypeError`.
22. Dedicated Kotlin methods for the §3 scripts would let `runJava` become optional, but the
    frontend tests for `runJava` directly (bridge, lock screen, albumPicker `isSupported`), so
    `runJava` itself stays P0.

**Degradation rule**: the frontend tests each method individually with
`typeof webapp.xxx==='function'`, so the compatibility layer may inject a subset; missing methods
take the frontend's existing fallback path. `runJava`, `pickfile`, `gainfile`/`savefile`/`listfile`,
`color`, and the `rights` group have no good fallback and are implemented first.

---

## 5. Frontend localStorage keys (for native reference)

> Keys only. `yunji.*` keys are literal; `store.*()` values pass through `js/core/storage.js`,
> which encrypts them and stores them under `localStorage['yunji.'+k]` (the older `liubai.` prefix
> is migrated).

**Literal keys**
- `yunji.agreed`, `yunji.agreementVer`, `yunji.applock`, `yunji.applock.back`, `yunji.applock.log`,
  `yunji.applock.notice`, `yunji.applock.session`, `yunji.dk.v2`, `yunji.onboarded`,
  `yunji.privacy`, `yunji.privacy.attempt`, `yunji.privacy.pendingIn`, `yunji.privacy.visited`,
  `yunji.sq.attempt.`, `yunji.sq.main`, `yunji.sq.pin`, `yunji.sq.recover`, `yunji.theme`,
  `yunji.theme.pref`, `yunji.zkdevice`
- `notex.filter`, `notex.filter.privacy`
- `SC_DEVICE_KEY_STORE` / `ZK_DEVICE_KEY_STORE` (`js/core/crypto.js:212,232`,
  `js/core/zkCrypto.js:204,215`; the exact literals need confirmation)

**`store` logical keys (stored as `yunji.` + name, XXTEA-encrypted)**
- `applock`, `careState`, `mails`, `mailsDeleted`, `noteColors`, `permFirstAsked`, `privacyGhosts`,
  `profile`, `qsBottom`, `qsSide`, `settings`, `tagMeta`, `tagMeta.privacy`, `trashWarnDay`, `ui`

**Possibly shared with native**: `yunji.applock*` (app lock state), `yunji.theme` /
`yunji.theme.pref` (theme), `settings` (encrypted via `store`, stored as `yunji.settings`),
`permFirstAsked` (stored as `yunji.permFirstAsked`). These values are mostly XXTEA-encrypted JSON,
so any native sharing must handle the same encryption.

---

*Produced from a static analysis of the current frontend snapshot. Line numbers refer to the file
state at analysis time and need re-checking after source changes.*
