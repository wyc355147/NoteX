<!--
  @file docs/en/development.md
  @description Coding and contribution conventions for Note X
  @version 1.0.0
-->
# Development conventions

These rules apply to every source file and document in Note 𝗫, including changes produced
with AI assistance.

## 1. File headers

Each source file opens with a block comment holding its metadata, `@file` first:

```kotlin
/*
 * @file MainActivity.kt
 * @description WebView container entry point
 * @version 1.1.0
 */
```

| Field | Required | Meaning |
|---|---|---|
| `@file` | Yes | Path relative to the repository root, e.g. `app/src/main/java/.../MainActivity.kt` |
| `@description` | Yes | One line stating the file's responsibility, at most 30 words |
| `@version` | Yes | Semantic version; increment when content changes materially |

Markdown files carry the same fields in an HTML comment (`<!-- ... -->`).

## 2. Versions and changes

- Increment `@version` when a file changes materially: the patch position for corrections, the
  minor position for new behaviour.
- Pure formatting and wording tweaks do not bump the version.
- One commit does one thing, and its message says what changed and why.

## 3. Region markers

Complex files use `/* @region name */` and `/* @endregion */` to delimit functional blocks, which
makes them easy to locate and edit in isolation. Whether to split is decided by actual
complexity; there is no mandate and no line limit.

## 4. Naming

| Kind | Convention | Example |
|---|---|---|
| Kotlin class | UpperCamelCase | `WebAppBridge` |
| Kotlin function or property | lowerCamelCase | `openFile` |
| Constant | UPPER_SNAKE_CASE | `MAX_CHUNK_SIZE` |
| Private JS variable | Leading underscore | `_notesReadyPromise` |
| Resource file | lower_snake_case | `ic_launcher` |

## 5. Layout

The frontend lives under `app/src/main/assets/`, entered through `index.html`. Paths in `@file`
are prefixed with `app/src/main/assets/`, and internal references are relative to that root.
Native code lives under `app/src/main/java/com/baiyunstudio/notex/`.

## 6. Stack constraints

- The native layer provides system capabilities only (file IO, notifications, photo library,
  update checks). It carries **no business data layer**.
- Data is owned by the frontend (IndexedDB, localStorage). Room and DataStore are not used.
- Compose is not used; the WebView carries the entire UI.
- A new system capability updates the [bridge contract](bridge-contract.md) first, then gets
  implemented, then the frontend call sites follow.

## 7. Network and offline behaviour

**Offline by default.** Code must not contain CDN references, remote APIs, external fonts, or any
dependency that needs a network connection to work.

There are two exceptions: an explicit user request, or a feature that genuinely needs the
network and has been agreed with the user. Any third-party resource added must also be recorded
in [third-party.md](third-party.md) with a licence compatible with GPL-3.0.

## 8. Commit messages

Use `type(scope): summary`:

```
feat(bridge): add notification click callback
fix(file): fix out-of-range chunk read
docs: update bridge contract
chore: clean up build script
```

Common types: `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`.

## 9. Comments and language

- Source comments are written in Chinese and explain *why* to a maintainer; they never restate
  what the code already says.
- Public functions and bridge methods document parameters, return shape, and behaviour on
  failure.
- Security-sensitive logic (cryptography, signing, path construction) must comment on the threat
  it defends against and the countermeasure.
- Documentation is maintained in both Chinese (`docs/zh-CN/`) and English (`docs/en/`). Keep the
  two in step: a change to one is a change to both.

## 10. Localization (five languages)

The app ships in five languages, all first-class: Simplified Chinese (baseline), English,
Japanese, Russian and Traditional Chinese.

### Adding or changing UI copy

- Web UI: write the Chinese source text directly in the code — the Chinese string *is* the
  translation key (gettext msgid approach). After adding copy, run
  `python3 scripts/i18n_build.py` to regenerate the four locale packs; a missing translation
  falls back to Chinese, and `scripts/i18n_audit.py` lists any uncovered phrase.
- Editing translations: change only `i18n/<lang>.json`; never hand-edit the generated
  `i18n/<lang>.js`.
- Native UI: strings live in `res/values/strings.xml` (Chinese baseline) and
  `res/values-{en,ja,ru,zh-TW}/strings.xml`; a missing key or a leftover Chinese literal is
  rejected by `scripts/check_native_i18n.py`.
- Live language switching: text rendered from JS (toasts, counters, composed labels) is frozen
  to the language in effect when rendered and re-translated when the language changes
  (`js/core/i18nDom.js`); user content (notes, mail bodies) is never translated.

### Checks before committing

```
python3 scripts/i18n_build.py --check     # key parity across all four packs + coverage
python3 scripts/check_native_i18n.py --check
python3 scripts/i18n_audit.py --check
```

### Adding a language

1. Add `i18n/<lang>.json` with exactly the same key set as `en.json`.
2. Register the code in `I18N_SUPPORTED`, `I18N_LOCALE_NAMES` and `i18nLocaleTag()` in
   `js/core/i18n.js`, in `norm()` in `i18nBoot.js`, in the Settings language segment
   (`settingsSkeleton.js`), in the onboarding language cards (`skeleton.js`) and in
   `_langToastNames` (`app.js`).
3. Add `res/values-<tag>/strings.xml`.
4. Run `i18n_build.py` plus the three checks above.
5. Mention it in the README Languages section.
