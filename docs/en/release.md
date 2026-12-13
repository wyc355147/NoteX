<!--
  @file docs/en/release.md
  @description Versioning, release flags, update channels, and the in-app update flow
  @version 1.1.0
-->
# Releases and update channels

This document defines how versions are written, how GitHub Releases are published, and how the app
decides which release a user should receive. It complements the commit rules in
[`development.md`](development.md): those govern code, this one governs what ships.

## 1. Version numbers

The project uses semantic versions `MAJOR.MINOR.PATCH` (for example `2.1.0`) with a monotonically
increasing `versionCode`.

| Kind | Form | Example |
|---|---|---|
| Stable | the bare version, **no suffix at all** | `2.1.0` |
| Beta | the version plus an `-alpha` counter suffix | `2.1.0-alpha01` |

Classification looks only at whether the suffix is empty; `alpha` is not hard-coded. Legacy tags
such as `1.0.24_Beta` also carry a non-empty suffix and are therefore beta as well. This
conservative rule guarantees old packages never leak into the stable channel.

## 2. Release flags

**Every release is published as a full release**: GitHub Releases always use `prerelease=false` and
`draft=false`.

The pre-release flag collapses a release into a small "Pre-release" badge on the page and makes
clients that rely on `releases/latest` skip it, while the channel distinction is already carried by
the version suffix. Test status lives in the version string; release status stays "official". The
two responsibilities stay separate and never conflict.

## 3. Release assets

| Asset | Name | Purpose |
|---|---|---|
| APK | `NoteX-<version>-release.apk` | The only install source, signed with the historical release certificate |
| Notes | `RELEASE-NOTES.md` | Same text as the release body, readable offline |

GitHub computes a `digest` (`sha256:…`) for every asset. The in-app downloader verifies against it
after the transfer and discards the file entirely on mismatch; a failed check never reaches the
installer.

## 4. Update channels

"Settings → Other → Update channel" stores a choice in `settings.updateChannel`:

| Channel | Value | Accepts | Typical use |
|---|---|---|---|
| Beta (default) | `alpha` | Every release, highest version wins | Development, early access |
| Stable | `stable` | Only suffix-free releases | Daily use, fewer surprises |

Beta is the default because the current phase needs new builds immediately; flip the default once
the product stabilises. A missing field (users upgrading from an older build) is treated as Beta,
matching what the settings screen displays.

## 5. In-app update flow

1. **Check**: `api.github.com` directly first, then the GitHub accelerator (gh-proxy) API proxy.
   Both failing means the network is unavailable.
2. **Pick**: filter the release list by channel (skipping drafts), take the highest remaining
   version and compare it semantically with the installed `versionName`; when versions tie, an
   official release outranks a pre-release.
3. **Present**: the dialog shows version, current version, APK size, publish date, and the release
   notes rendered from Markdown (headings, lists, bold, links; everything else escaped).
4. **Download**: handed to the native foreground service. Before starting, the direct origin and the
   mirror list are probed concurrently with Range requests and ranked by measured throughput.
   Transfers use 1 MB chunks and up to 4 parallel lanes with pause, resume, and cancel. Speed is the
   sum across lanes, so the display never looks frozen.
5. **Verify**: a streaming SHA-256 is compared with the release asset `digest`; before install the
   signing certificate is compared with the installed app so an un-overwritable APK is never offered.
6. **Install**: FileProvider hands the APK to the system installer. When "install unknown apps" is
   not granted, the app opens the matching settings page instead of failing silently.
7. **Progress**: the dialog and the About-page card render from the same native state and can
   pause, resume, or cancel. If the process is reclaimed, re-entering the app takes over a download
   that is still running.

## 6. Release checklist

1. Bump `versionCode` (strictly increasing) and `versionName` per sections 1–2.
   - If you deliberately lower the version name below the published package to trigger the
     "new version available" path, keep `versionCode` **at or below** the published package:
     Android treats a higher `versionCode` as an upgrade and a lower one as a downgrade and
     refuses to install it, so a higher code makes the last step (install) fail. An equal
     value allows a same-version overwrite.
   - **Delivering to already-installed clients requires bumping the numeric segment**
     (raise `MAJOR`, `MINOR` or `PATCH`); incrementing only the alpha counter is not enough.
     The comparison function of the `2.0.0-alpha01` era compared numeric segments only, so equal
     numbers meant "same version" and were skipped silently — `2.0.0-alpha02` never existed for
     those clients; it had to ship as `2.0.1-alpha02`. This holds as long as old clients remain.
2. Run `bash migration/tools/build.sh`; the output is signed and named after `versionName`.
3. Create the GitHub Release with `prerelease=false` and `draft=false`, then upload the APK and
   `RELEASE-NOTES.md`.
4. Compare `sha256sum` of the local and published assets.
5. Run the previous build, check for updates, and confirm it can detect, download, and install over
   the current version.
