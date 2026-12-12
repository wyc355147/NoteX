<!--
  @file .github/pull_request_template.md
  @description Default pull request body
  @version 1.0.1
-->
## What changed

<!-- One or two sentences. A reviewer should know what this does before reading the diff. -->

## Why

<!-- The problem this solves. Link the issue: Fixes #123 -->

## How

<!-- Only where the approach is not obvious from the diff. Note trade-offs you rejected. -->

## Verification

<!-- What you ran and what you saw. Delete lines that do not apply. -->

- [ ] `./gradlew assembleDebug` passes
- [ ] Installed on a device or emulator and exercised the changed flow
- [ ] Backward compatibility: existing data and backups still load
- [ ] No new dependency, or the dependency is recorded in `docs/en/third-party.md`

## Checklist

- [ ] One logical change in this pull request
- [ ] Source files carry `@file`, `@description`, `@version` headers
- [ ] No CDN, remote API, or external font — the app still works offline
- [ ] Bridge changes documented in `docs/en/bridge-contract.md` and `docs/zh-CN/bridge-contract.md` first
- [ ] Documentation updated in **both** `docs/en/` and `docs/zh-CN/`
- [ ] Commit messages follow `type(scope): summary`
- [ ] Screenshots attached for visible changes

## Notes for reviewers

<!-- Anything you are unsure about, or a part you would like reviewed closely. -->
