<!--
  @file docs/en/architecture.md
  @description Architecture of Note X: hybrid native Kotlin backend + WebView frontend
  @version 1.0.0
-->
# Architecture

Note 𝗫 uses a **native Kotlin backend with a WebView frontend**. This document covers layer
responsibilities, bridge design, and the constraints that shaped them. Method-level details
live in the [bridge contract](bridge-contract.md).

## 1. Design goals

1. **Unchanged UI and interaction.** The frontend carries over the implementation used since
   1.0, so the visual result and the way things feel stay identical.
2. **System capabilities in native code.** File IO, notifications, photo library, edge-to-edge
   insets, and update checks are implemented in Kotlin instead of relying on private functions
   and a fixed SDK version of the Web App platform.
3. **Data stays in the frontend.** Notes, mail, and settings are owned by the frontend
   (IndexedDB and localStorage). The native layer holds no business data, which rules out
   duplicate sources of truth and the migration risk that comes with them.

## 2. Layers

| Layer | Responsibility | Location |
|---|---|---|
| Frontend | UI, business logic, data storage | `app/src/main/assets/` |
| Bridge | `window.webapp` compatibility layer injected via `@JavascriptInterface` | `app/src/main/java/com/baiyunstudio/notex/bridge/` |
| Host | WebView container, permissions, lifecycle | `MainActivity.kt` |

Call flow: the frontend calls a bridge method synchronously, the bridge performs the work in
Kotlin, and the result either returns immediately or is delivered back on the main thread
through `evaluateJavascript` to a callback the frontend registered.

## 3. Bridge design principles

- **Shape compatibility.** Method names, parameters, and return shapes follow the existing
  call sites exactly. Frontend code is not modified to accommodate the bridge.
- **Thread consistency.** When a `@JavascriptInterface` method does slow work off the main
  thread, the callback is always dispatched back to the main thread, so frontend callbacks
  observe a predictable order.
- **Predictable failure.** A missing file, an absent permission, or an unsupported system
  returns an empty value or an explicit error. Exceptions never leak into JavaScript.
- **Path safety.** File operations stay inside the app-private directory or a subdirectory of
  public Downloads. Traversal via `..` and illegal file names are rejected.

## 4. Repository layout

```
.
├── README.md
├── LICENSE                        GPL-3.0
├── build.gradle.kts               Root build script
├── settings.gradle.kts            Single module: :app
├── gradle.properties
├── gradle/wrapper/
├── app/
│   ├── build.gradle.kts
│   └── src/main/
│       ├── AndroidManifest.xml
│       ├── java/com/baiyunstudio/notex/
│       │   ├── MainActivity.kt    WebView host
│       │   └── bridge/            webapp.* compatibility layer
│       ├── res/                   Icons, app name, theme
│       └── assets/                Frontend (HTML / CSS / JS / fonts / vendor libs)
├── docs/
│   ├── en/                        English documentation
│   └── zh-CN/                     Chinese documentation
├── scripts/zipalign.py            4-byte alignment tool for aarch64 hosts
└── .github/workflows/build.yml    CI: build debug APK
```

## 5. Build environment

Standard setup: JDK 17 or newer, Android SDK Platform 35 with Build-Tools 35.0.0, then
`./gradlew assembleDebug`.

On aarch64 hosts (Termux and similar) there is no official x86-64 `aapt2`. Point Gradle at a
local build in `~/.gradle/gradle.properties` or on the command line with
`-Pandroid.aapt2FromMavenOverride=/path/to/aapt2`. The repository never embeds absolute paths
from a developer machine.

## 6. Risks and mitigations

| Risk | Why it matters | Mitigation |
|---|---|---|
| IndexedDB on `file://` | Storage stability when the WebView loads local pages | Enable `databaseEnabled` and `domStorageEnabled`; `WebViewAssetLoader` with a virtual origin if needed |
| Bridge coverage | The frontend calls into a wide surface of system capabilities | The contract lists every method; anything missing is assessed for its degradation impact |
| Callback threading | JS callbacks and Kotlin threading models differ | Single main-thread dispatch plus `evaluateJavascript` |
| Font size | 68 MB of bundled fonts | Subsetting is under evaluation; correctness comes first for now |
| Backup compatibility | Backups must move between versions | The format is versioned, and new versions must import data written by older ones |

## 7. Deliberate trade-offs

- **No Compose.** The UI is carried by the WebView, which avoids visual drift from a rewrite
  and the cost of maintaining two implementations.
- **No Room or DataStore in native code.** A single data source owned by the frontend keeps
  migration complexity low.
- **Search stays in JavaScript.** In-memory filtering in the frontend; the native layer does
  not duplicate the retrieval logic.
