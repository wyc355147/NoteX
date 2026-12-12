<!--
  @file SECURITY.md
  @description Security policy: supported versions, private reporting, and scope
  @version 1.0.0
-->
# Security policy

English | [简体中文](SECURITY.zh-CN.md)

## Supported versions

| Version | Supported |
|---|---|
| `2.0.x` (pre-release) | Yes — fixes land on the current pre-release line |
| `1.x` | No |

Only the latest release of a supported line receives security fixes. Because every release is
signed with the same maintainer certificate, a fix always ships as an upgrade over the previous
build.

## Reporting a vulnerability

**Do not open a public issue, discussion, or pull request for a security problem.**

Report privately through either channel:

1. **GitHub Security Advisories** — the repository's *Security* tab → *Report a vulnerability*.
   This keeps the report, the fix, and the disclosure timeline in one place.
2. **Email** — wyc_355147@petalmail.com, with `[SECURITY]` in the subject.

Please include:

- Affected version (`2.0.0-alpha01`, or the commit if you built from source)
- Android version and device model
- A description of the issue and its impact — what an attacker gains
- Reproduction steps or a proof of concept
- Any suggested fix

## What to expect

| Stage | Target |
|---|---|
| Acknowledgement | Within 7 days |
| Initial assessment and severity | Within 14 days |
| Fix or mitigation plan | Within 30 days for high severity |
| Public disclosure | Coordinated, after a fix ships |

We will credit you in the advisory unless you prefer otherwise. If a report is out of scope we
will say so and explain why.

## Scope

In scope:

- The Android app (Kotlin host, WebView bridge, frontend JavaScript)
- Data handling: notes, mail, backups, the app lock, and privacy features
- The bridge surface exposed to page content (`window.webapp`)
- Path handling in file operations, including traversal and symlink issues
- Cryptographic implementation in the frontend (`js/core/crypto.js`, `js/core/zkCrypto.js`)

Out of scope:

- Vulnerabilities that require a rooted device or an already-compromised OS
- Issues in third-party dependencies that are already public and have an upstream fix pending —
  report those upstream, and tell us so we can bump the dependency
- Social engineering, physical access, and denial of service against your own device
- Missing hardening that has no demonstrated impact (for example, absent certificate pinning on a
  feature that is offline by design)

## Design notes that matter for triage

- **Offline by design.** The app contains no analytics, no telemetry, and no remote API. Data
  leaves the device only when the user exports or shares it.
- **The native layer holds no business data.** Notes, mail, and settings live in the WebView
  frontend's storage; the Kotlin side provides system capabilities.
- **File operations are sandboxed.** The bridge confines reads and writes to the app-private
  directory and a subdirectory of public Downloads, and rejects `..` traversal.
- **Backups are user-controlled.** A backup file is a plain archive of the user's data. Treat a
  shared backup as sensitive — the app does not encrypt backups at rest, so the file's protection
  is whatever storage the user chose.

## Hardening already in place

- Release builds are signed with a maintainer certificate that is not in the repository.
- `signingConfigs.shared` applies only when the password environment variables are set; otherwise
  the release output stays unsigned instead of silently falling back to the debug key.
- The WebView bridge validates paths and returns explicit failures instead of throwing into
  JavaScript.
- App lock and privacy features use device-bound keys; see
  [`docs/en/bridge-contract.md`](docs/en/bridge-contract.md) §5 for the storage layout.

Thank you for helping keep Note 𝗫 and its users safe.
