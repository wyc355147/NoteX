<!--
  @file README.md
  @description Project overview, build instructions, and project documents (English)
  @version 1.0.0
-->
# Note 𝗫

**A note-taking app built for personal records on Android.**

English | [简体中文](README.zh-CN.md)

[![Platform](https://img.shields.io/badge/platform-Android-3DDC84)](https://www.android.com)
[![minSdk](https://img.shields.io/badge/minSdk-24-blue)](https://developer.android.com)
[![targetSdk](https://img.shields.io/badge/targetSdk-35-blue)](https://developer.android.com)
[![License](https://img.shields.io/badge/license-GPL--3.0-orange)](LICENSE)
[![Build](https://github.com/wyc355147/NoteX/actions/workflows/build.yml/badge.svg)](https://github.com/wyc355147/NoteX/actions/workflows/build.yml)

---

Note 𝗫 is a personal Android note app: capture quickly, organise with tags, search instantly,
protect what is sensitive, and export data you can carry to another device. It runs fully offline —
your content never leaves the device.

## Download

| Version | Notes |
|---|---|
| `2.0.0-alpha01` | Current pre-release, see [Releases](https://github.com/wyc355147/NoteX/releases) |

- **Platform**: Android 7.0 (API 24) and newer
- **Install**: download the APK and install it; upgrading over an existing install keeps your data
- **Signing**: every release is signed with the same maintainer certificate, so builds upgrade each other

Confirm the source is the release page above before installing. Exporting a backup before an
upgrade is always the safe habit.

## Architecture

A hybrid design: **native Kotlin backend with a WebView frontend**.

| Layer | Technology | Location |
|---|---|---|
| Frontend (UI, business logic, data) | HTML + CSS + JavaScript | [`app/src/main/assets/`](app/src/main/assets/) |
| Backend (container, system capabilities) | Kotlin + Android SDK | [`app/src/main/java/com/baiyunstudio/notex/`](app/src/main/java/com/baiyunstudio/notex/) |
| Bridge | `@JavascriptInterface` compatibility layer | [`app/src/main/java/com/baiyunstudio/notex/bridge/`](app/src/main/java/com/baiyunstudio/notex/bridge/) |

The frontend carries the UI and interaction implementation used since 1.0, while the native layer
provides system capabilities only (file IO, notifications, photo library, edge-to-edge insets,
update checks). That keeps the interface identical and frees system access from the private
functions and version constraints of the Web App platform.

- Design details: [`docs/en/architecture.md`](docs/en/architecture.md)
- Method contract between native and frontend: [`docs/en/bridge-contract.md`](docs/en/bridge-contract.md)
- Coding and commit conventions: [`docs/en/development.md`](docs/en/development.md)
- Third-party components and licences: [`docs/en/third-party.md`](docs/en/third-party.md)
- Two-repository model, language policy and release checklist: [`docs/en/repository-guide.md`](docs/en/repository-guide.md)
- Full documentation index: [`docs/README.md`](docs/README.md)

## Languages

The app ships in **five languages, all first-class**: Simplified Chinese (`zh-CN`, baseline),
English (`en`), Japanese (`ja`), Russian (`ru`) and Traditional Chinese (`zh-TW`).

- **Where to switch** — the first onboarding step asks for the language right away, and
  Settings → Appearance & Layout → Language (`auto | zh-CN | en | ja | ru | zh-TW`) can change
  it at any time. `auto` follows the system locale (`navigator.languages`), and the first frame
  is resolved before the skeleton renders, so the UI never flashes the wrong language.
- **Language names are endonyms** — the selector always shows "简体中文 / English / 日本語 /
  Русский / 繁體中文", so users can find their language even when the current UI is in another
  one.
- **Two translation layers, both bidirectional** — native strings live in `res/values/` and
  `res/values-{en,ja,ru,zh-TW}/strings.xml`; the web UI is translated through
  `i18n/{en,ja,ru,zh-TW}.json` (keyed by the Chinese source string, the gettext msgid approach)
  and compiled to `i18n/{en,ja,ru,zh-TW}.js` by `scripts/i18n_build.py`. Text rendered from JS
  (toasts, counters, composed labels) is frozen to the language in effect when it was rendered
  and re-translated when the language changes (see `js/core/i18nDom.js`); user content is never
  translated.
- **Every layer is checked in CI** — `i18n_build.py --check` verifies key-set parity across all
  four packs (currently 1,487 keys, 99.9% render coverage), `check_native_i18n.py` keeps native
  strings keyed, and `i18n_audit.py` lists any web string still missing a translation.

The full contributor policy (adding a language, editing a translation) is in
[`docs/en/development.md`](docs/en/development.md).

## Build

### Requirements

- JDK 17 or newer
- Android SDK Platform 35 with Build-Tools 35.0.0
- No manual Gradle install; the wrapper ships with the repository

### Command line

```bash
git clone https://github.com/wyc355147/NoteX.git
cd NoteX

./gradlew assembleDebug     # Linux / macOS
gradlew.bat assembleDebug   # Windows
```

Output: `app/build/outputs/apk/debug/app-debug.apk`.
`bash build.sh` is equivalent to `./gradlew --no-daemon assembleDebug`.

### Android Studio

`File → Open`, pick the repository root, and let Gradle sync.

### aarch64 hosts (Termux and similar)

Official `aapt2` builds are x86-64 only, so an aarch64 host must point Gradle at a local build.
Never commit that path:

```bash
# local ~/.gradle/gradle.properties
android.aapt2FromMavenOverride=/path/to/aapt2
```

### Release signing (maintainers only)

Day-to-day development and pull requests need `assembleDebug` and **no signing configuration**.
Release builds are signed with the studio certificate, which is not in this repository:

```bash
./gradlew assembleRelease
python3 scripts/zipalign.py app/build/outputs/apk/release/app-release-unsigned.apk aligned.apk
bash /path/to/shared/signing/sign_apk.sh aligned.apk NoteX-signed.apk
```

`signingConfigs.shared` only applies when `NOTEX_STOREPASS` and `NOTEX_KEYPASS` are set. Without
them the release build stays **unsigned** rather than silently falling back to the debug key.

> `scripts/zipalign.py` is a pure-Python 4-byte alignment implementation for aarch64 hosts, whose
> Build-Tools `zipalign` is x86-64 only. On x86-64 use `zipalign -f -p 4` directly.

## Project layout

```
.
├── app/
│   ├── build.gradle.kts          App module build configuration
│   └── src/main/
│       ├── AndroidManifest.xml
│       ├── assets/               Frontend (HTML / CSS / JS)
│       ├── java/com/baiyunstudio/notex/
│       │   ├── MainActivity.kt   WebView container entry point
│       │   └── bridge/           webapp.* compatibility layer
│       └── res/                  Icons, strings, theme
├── docs/
│   ├── README.md                 Documentation index
│   ├── en/                       English documentation
│   └── zh-CN/                    Chinese documentation
├── scripts/                      Build helpers, repository self-checks, release export
├── .github/                      CI workflow, issue forms, PR template
├── build.sh                      Convenience build entry point
├── gradle/wrapper/
├── build.gradle.kts / settings.gradle.kts / gradle.properties
├── README.md / README.zh-CN.md   Project overview, both languages
├── CONTRIBUTING.md               Contribution workflow and standards
├── CODE_OF_CONDUCT.md            Community expectations
├── SECURITY.md                   Vulnerability reporting
├── CHANGELOG.md                  Release history
└── LICENSE                       GPL-3.0
```

## Contributing

Issues, suggestions, and pull requests are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) and
[`docs/en/development.md`](docs/en/development.md) before submitting.

- Bug reports: [GitHub Issues](https://github.com/wyc355147/NoteX/issues)
- Discussion: [GitHub Discussions](https://github.com/wyc355147/NoteX/discussions)
- Email: wyc_355147@petalmail.com

When filing an issue, include the app version, Android version and device model, reproduction
steps, and the expected versus actual result. Redact any personal data first.

## Third-party components

| Component | Purpose | Licence |
|---|---|---|
| [markdown-it](https://github.com/markdown-it/markdown-it) | Markdown rendering | MIT |
| [LXGW WenKai](https://github.com/lxgw/LxgwWenKai) | Body text font | SIL Open Font License 1.1 |
| [MiSans](https://hyperos.mi.com/font) | Interface font | MiSans font licence |

The full inventory is in [`docs/en/third-party.md`](docs/en/third-party.md) and in the in-app
"Open source licences" page.

## Project documents

| Document | Purpose |
|---|---|
| [CONTRIBUTING.md](CONTRIBUTING.md) | Workflow, standards, and what review looks for |
| [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) | Community expectations |
| [SECURITY.md](SECURITY.md) | Private vulnerability reporting and scope |
| [CHANGELOG.md](CHANGELOG.md) | Release history |

## Licence

Released under the **GNU General Public License v3.0**; the full text is in [LICENSE](LICENSE).

You may use, modify, and distribute this project freely, but **any distributed modified version
must also be open source under GPL-3.0** and keep the copyright notice.

```
Copyright (C) 2026 Baiyun Studio

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU General Public License as published by
the Free Software Foundation, either version 3 of the License, or
(at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
GNU General Public License for more details.

You should have received a copy of the GNU General Public License
along with this program.  If not, see <https://www.gnu.org/licenses/>.
```

## Acknowledgements

Thanks to everyone who has filed issues, suggested improvements, or contributed code.
