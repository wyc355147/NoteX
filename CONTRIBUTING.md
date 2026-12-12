<!--
  @file CONTRIBUTING.md
  @description How to contribute to Note X: workflow, standards, and review expectations
  @version 1.0.0
-->
# Contributing to Note 𝗫

English | [简体中文](CONTRIBUTING.zh-CN.md)

Thanks for taking the time to contribute. This guide covers the workflow, the standards a change
has to meet, and what review will look for.

## Before you start

- **Bugs and small fixes** — open an issue or send a pull request directly.
- **New features or behaviour changes** — open an issue first so the design can be agreed before
  code is written. This avoids work that cannot be merged.
- **Security problems** — do **not** open a public issue. Follow [SECURITY.md](SECURITY.md).

By participating you agree to the [Code of Conduct](CODE_OF_CONDUCT.md).

## Development setup

Requirements: JDK 17 or newer, Android SDK Platform 35 with Build-Tools 35.0.0.

```bash
git clone https://github.com/wyc355147/NoteX.git
cd NoteX
./gradlew assembleDebug
```

The APK lands in `app/build/outputs/apk/debug/app-debug.apk`. No signing configuration is needed
for development; release signing is maintainer-only and never lives in the repository.

On an aarch64 host (Termux and similar) point Gradle at a local `aapt2` through
`android.aapt2FromMavenOverride` in `~/.gradle/gradle.properties`. Never commit that path.

## What to work on

Good entry points:

- Issues labelled `good first issue` — small, well scoped, with context.
- Issues labelled `help wanted` — confirmed and unclaimed.
- Documentation gaps: the Chinese and English docs must stay in step, so a missing translation is
  a real contribution.

Comment on the issue before starting so two people do not build the same thing.

## Standards

Read [`docs/en/development.md`](docs/en/development.md) before your first pull request. The parts
that most often need correcting:

1. **File headers.** Every source file starts with `@file`, `@description`, and `@version`.
2. **Offline by default.** No CDN, remote API, external font, or any dependency that needs a
   network connection to run. Two exceptions only: an explicit user request, or a feature that
   genuinely requires the network and has been agreed in the issue.
3. **Single data source.** The native layer provides system capabilities and holds no business
   data. Notes, mail, and settings belong to the frontend.
4. **Contract first.** A new system capability updates
   [`docs/en/bridge-contract.md`](docs/en/bridge-contract.md) before the implementation and the
   frontend call sites.
5. **Bilingual docs.** A change to `docs/en/` needs the matching change in `docs/zh-CN/`, and the
   other way round.
6. **Comments explain why.** Source comments are in Chinese and explain intent, not mechanics.

## Pull requests

- One logical change per pull request. Split unrelated cleanups out.
- Write the commit message as `type(scope): summary` — `feat(bridge): add notification click callback`.
  Common types: `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`.
- Describe what changed and **why**. If the change has a visible effect, include a screenshot.
- Make sure `./gradlew assembleDebug` passes locally. CI runs the same build on every pull request.
- Keep the diff reviewable. A large reformat mixed with a behavioural fix cannot be reviewed.

A maintainer reviews every pull request. Expect comments about the standards above rather than
about style preferences — the goal is a codebase that stays consistent as it grows.

## Documentation

- Chinese: [`docs/zh-CN/`](docs/zh-CN/) · English: [`docs/en/`](docs/en/)
- Markdown files carry their metadata in an HTML comment at the top, matching the source-file
  header format.
- When a document describes code, reference the path and line so a reader can verify it, and
  re-check those references when the code moves.

## Reporting bugs

Include:

- App version (Settings → About, or the APK file name)
- Android version and device model
- Steps to reproduce, expected result, actual result
- A screenshot or screen recording when the problem is visual
- Logcat output when the app crashes

Redact personal data before attaching anything. A backup file may contain your notes.

## Licence

By contributing you agree that your contribution is licensed under **GPL-3.0**, the licence of
this project.
