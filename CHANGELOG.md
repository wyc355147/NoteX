<!--
  @file CHANGELOG.md
  @description Release history, newest first
  @version 1.0.0
-->
# Changelog

English | [简体中文](CHANGELOG.zh-CN.md)

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project adheres to
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

Because 2.0 replaces the previous Web App platform with a native host, the version is a major
bump even though the interface is unchanged.

## [Unreleased]

Nothing yet.

## [2.0.0-alpha01] — 2026-12-12

First open-source pre-release. The interface carries over from 1.x; the runtime underneath is
new.

### Added

- Native Kotlin host with a WebView frontend, replacing the Web App platform runtime.
- `window.webapp` bridge providing 32 methods for file IO, notifications, permissions, photo
  library access, edge-to-edge insets, storage probing, and version queries. The contract is
  documented in [`docs/en/bridge-contract.md`](docs/en/bridge-contract.md).
- Notes with tags, instant search, note colours, and a trash with a retention warning.
- Mail module with its own storage and deletion records.
- Backup export and import in a versioned NDJSON format. Image assets travel with the backup, so
  restored notes keep their pictures on a new device.
- App lock with a PIN, recovery, and session state; privacy notes kept separately from ordinary
  notes.
- Photo library picker backed by MediaStore, file picker with a built-in directory browser, and a
  full-screen image viewer that follows the theme.
- Theme selection (light, dark, follow system) with animated transitions, and personalisation for
  corner radius and motion.
- In-app update check and an open-source licence page.
- Bilingual documentation: English in `docs/en/`, Chinese in `docs/zh-CN/`.

### Changed

- Backup files are written to a subdirectory of public Downloads rather than app-private storage,
  so they survive uninstall and are reachable from a file manager.
- Edge-to-edge is permanent; insets are pushed to CSS variables so content can scroll under the
  status bar without layout jitter.
- Device-bound keys for app lock and privacy are held by the Android Keystore.

### Fixed

- Media library access adapted to scoped storage on Android 13 and newer.
- File IO failures return an explicit error instead of throwing into JavaScript.
- Status bar overlap when insets reported zero.
- Stale fullscreen flags left behind after edge-to-edge was disabled.

### Known limitations

- Pre-release: backup format compatibility is guaranteed within the 2.0 line, not against 1.x.
- Bundled fonts add roughly 68 MB to the APK; subsetting is under evaluation.
- Release signing requires maintainer credentials; CI produces debug builds only.

[Unreleased]: https://github.com/wyc355147/NoteX/compare/v2.0.0-alpha01...HEAD
[2.0.0-alpha01]: https://github.com/wyc355147/NoteX/releases/tag/v2.0.0-alpha01
