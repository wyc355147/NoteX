# NoteX for Android

A local-first, privacy-focused notes and mail application for Android.

## Features

- **Notes** — Markdown editing with a live preview, tags, colors, pinning, and archiving.
- **Mail** — in-app mail with unread tracking, selection actions, and message reading.
- **Privacy Space** — separate protected space with its own notes, mail, locked by password/biometrics.
- **Backup & Restore** — encrypted whole-space import/export, plus settings import/export.
- **Trash** — soft-delete with retention control and one-tap recovery.
- **Privacy-first** — no accounts, no analytics, no network traffic; everything stays on device.

## Architecture

A clean multi-module Android project (Kotlin + Kotlin DSL):

| Module | Role |
| --- | --- |
| `app` | Application shell: MainActivity, WebView host, activity result / picker launcher |
| `core:common` | Shared primitives (results, dispatchers, common helpers) |
| `core:model` | Domain models (`Note`, `Tag`, `Mail`, `Settings`, …) |
| `core:database` | Room database, entities, DAOs (the single data layer) |
| `core:crypto` | Key management (Android Keystore KBKDF), XXTEA, backup codecs |
| `core:storage` | File storage / asset storage services |
| `core:security` | App lock, privacy space gating, auth state |
| `data` | Repositories implementing the domain interfaces |
| `domain` | Use cases and repository interfaces |
| `feature:*` | Native feature screens (currently thin; migration in progress) |
| `webview` | The JS bridge host and native-call routing |
| `i18n` | In-app localization resources (zh-CN, en, ja, ru, zh-TW) |
| `nativeui` | Shared native UI utilities (blur, theme tokens) |
| `engine` | Markdown engine and rendering primitives |

The current display layer is a WebView for the note list, editor, settings, etc.; the JS bridge contract lives in [bridge contract](docs/en/bridge-contract.md).

> The 30+ interface API contract (`docs/en/bridge-contract.md`) is being reorganized into 32 domain contracts with explicit permission levels, error codes, and response shapes. See the contract document for the live status.

## Build

Requirements: Android SDK (compileSdk 35), JDK 21, Gradle 8.11.1. An ARM (aarch64) Android device with Termux-compatible environment is supported by the on-device toolchain used during development.

```bash
./gradlew assembleDebug        # debug
./gradlew assembleRelease      # release (needs signing config)
./gradlew testDebugUnitTest    # unit tests
```

On-device builds in this project use the local toolchain and helper scripts (see `migration/tools/build.sh` in the workspace, if present). CI builds `assembleDebug` on GitHub Actions.

## Testing

Unit tests use JUnit 4 + Robolectric + MockK (see `docs/en/development.md`). Domain/migration tests live next to the code; the vault migration path has regression tests for its golden vectors.

## Documentation

- [architecture](docs/en/architecture.md) — architecture and migration plan (9 phases)
- [bridge contract](docs/en/bridge-contract.md) — JS bridge contract (32 interfaces)
- [development conventions](docs/en/development.md) — engineering conventions
- CONTRIBUTING.md, SECURITY.md, CODE_OF_CONDUCT.md, CHANGELOG.md

## License

[待定——见 WORKSPACE 的 license 决策]（仓库当前未包含 LICENSE 文件，发布前需确定许可证，通常为 Apache-2.0 或 MIT）。
