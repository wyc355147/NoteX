<!--
  @file docs/en/third-party.md
  @description Third-party components and licences
  @version 1.0.0
-->
# Third-party components and licences

Note 𝗫 is released under **GPL-3.0**. Every dependency below carries a licence compatible with
it.

## Runtime dependencies (Android)

| Component | Version | Licence |
|---|---|---|
| AndroidX Core KTX | 1.15.0 | Apache-2.0 |
| AndroidX Activity KTX | 1.9.3 | Apache-2.0 |
| Kotlin Standard Library | 2.0.x | Apache-2.0 |
| Android SDK (`android.jar`, WebView) | compile API 35, minSdk 24 | Apache-2.0 (AOSP) |

## Frontend dependencies

| Component | Location | Licence |
|---|---|---|
| markdown-it (UMD bundle) | `app/src/main/assets/libs/markdown-it/` | MIT |

## Font assets

| Asset | Location | Licence |
|---|---|---|
| MiSans | `app/src/main/assets/asset/font/Misans/` | MiSans font licence (Xiaomi) |
| LXGW WenKai | `app/src/main/assets/asset/font/lxgw-wenkai-v1.522/` | SIL Open Font License 1.1 |

The fonts are independent works distributed under their own terms; both permit redistribution
inside an application provided the licence notice is preserved. MiSans is **not** OFL-licensed,
so its own licence text and attribution must travel with any redistribution.

## Build tooling

| Component | Version | Licence |
|---|---|---|
| Gradle | 8.11.1 | Apache-2.0 |
| Android Gradle Plugin | 8.7.3 | Apache-2.0 |

## Maintenance

Adding a dependency means updating this list and confirming licence compatibility
(Apache-2.0, MIT, BSD and OFL are fine; GPL-family licences need their propagation boundary
checked). The in-app "Open source licences" page shows the same inventory, sourced from
`js/resources/licenses.js`.
