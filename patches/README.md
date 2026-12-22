# Patches

`scripts/apply-overlay.sh`는 새 파일만 복사합니다. Firefox의 기존 파일을 고쳐야 하는 변경은 모두 여기에 패치로 둡니다.

| 패치 | 수정 파일 | 역할 |
| :--- | :--- | :--- |
| `0001-load-sherry-chrome.patch` | `browser/base/content/browser.xhtml` | `sherry-chrome.css`를 마지막 스타일시트로 연결 |
| | `browser/base/content/browser-main.js` | `sherry-bootstrap.mjs`를 동기 로드 |
| | `browser/base/jar.mn` | `chrome/` 파일을 `chrome://browser/content/sherry/`로 패키징 |
| `0002-sherry-newtab.patch` | `browser/base/jar.mn` | `pages/dist/`의 `newtab.html`과 `assets/`를 `chrome://browser/content/sherry/newtab/`로 패키징 |
| | `browser/components/newtab/AboutNewTabRedirector.sys.mjs` | `about:newtab`과 `about:home`을 Sherry 시작 페이지로 연결하고 Activity Stream 스크립트 주입을 중단 |
| | `browser/actors/AboutNewTabParent.sys.mjs` | 최근 7일 차단 수 조회, `about:protections` 열기 |
| | `toolkit/modules/RemotePageAccessManager.sys.mjs`, `AsyncPrefs.sys.mjs` | 시작 페이지에 pref 7개의 읽기·쓰기 허용 |
| `0003-default-etp-strict.patch` | `browser/components/protections/ContentBlockingPrefs.sys.mjs` | 새 프로필의 추적 방지를 엄격(Strict)으로 시작 |
| `0004-default-home-button.patch` | `browser/components/customizableui/CustomizableUI.sys.mjs` | 새 프로필의 툴바에 홈 버튼을 기본 배치 |
| `0005-monochrome-settings.patch` | `browser/components/preferences/preferences.xhtml`, `browser/base/jar.mn` | 설정 페이지에 `sherry-settings.css` 연결 |
| | `toolkit/mozapps/extensions/content/aboutaddons.html` | 부가 기능 페이지에 같은 스타일 연결 |
| | `browser/themes/shared/sidebar/firefox.svg` | 설정과 사이드바의 Firefox 글리프를 Sherry "S"로 교체 |
| `0006-moz-select-keep-value.patch` | `toolkit/content/widgets/moz-select/moz-select.mjs` | 옵션 순서가 바뀌어도 드롭다운의 선택값 유지 |
| `0007-sherry-brand-l10n-priority.patch` | `toolkit/components/extensions/Extension.sys.mjs`, `browser/base/jar.mn` | 언어팩의 브랜드 이름보다 Sherry `brand.ftl`을 우선 적용 |
| `0008-monochrome-sidebar-and-internal-pages.patch` | `browser/components/sidebar/sidebar.css`, `sidebar-main.css`, `browser/base/jar.mn` | 모든 사이드바 패널과 왼쪽 아이콘 레일에 `sherry-sidebar-panels.css` 연결 |
| | `browser/components/places/content/bookmarksSidebar.xhtml` | `sidebar.css`를 쓰지 않는 북마크 패널에 같은 스타일 연결 |
| | `browser/components/protections/content/protections.html`, `browser/components/privatebrowsing/content/aboutPrivateBrowsing.html` | 보호 대시보드와 사생활 보호 창에 `sherry-settings.css` 연결 |
| `0009-sherry-feature-names.patch` | `toolkit/locales/en-US/toolkit/branding/brandings.ftl` | Labs, Suggest, Home, View의 "Firefox"를 "Sherry"로 변경(영어) |
| | `toolkit/components/extensions/Extension.sys.mjs`, `browser/base/jar.mn` | 한국어 언어팩보다 `chrome/l10n/ko/`의 `brandings.ftl`을 우선 적용 |
| `0010-package-distribution.patch` | `browser/installer/package-manifest.in` | `mach package`에 `distribution/`(정책, uBlock Origin) 포함 |
| | `browser/base/jar.mn` | `0007`의 `brand.ftl` 항목을 별도 섹션으로 분리해 `mach package`의 en-US 언어팩 단계 오류(`Unknown type browser`) 해결 |
| `0011-sherry-app-vendor.patch` | `browser/moz.configure` | `application.ini`의 `Vendor`를 `Sherry`로 변경 |
| `0012-macos-min-version-13.patch` | `browser/app/macbuild/Contents/Info.plist.in` | `LSMinimumSystemVersion`을 `13.0`으로 변경. `--enable-macos-target`과 맞춰 유지 |

기준 버전은 `FIREFOX_162_0_2_RELEASE`입니다.

## 1. 적용 방법

`pages/`를 빌드하고 오버레이를 적용한 뒤 패치를 적용합니다. `jar.mn`이 가리키는 파일이 없으면 빌드가 실패합니다.

```bash
(cd pages && bun install && bun run build)

scripts/apply-overlay.sh --dry-run
scripts/apply-overlay.sh

git -C .engine/firefox apply --3way "$PWD"/patches/*.patch
```

- 되돌리기: `git -C .engine/firefox apply -R "$PWD"/patches/<패치>`. `0001`, `0002`, `0005`, `0007`, `0008`, `0009`, `0010`은 모두 `jar.mn`을 고치므로 번호가 큰 것부터 되돌립니다.
- `pages/`만 고쳤다면 `bun run build` → `scripts/apply-overlay.sh` → `./mach build` 순서로 반영합니다. 패치는 다시 적용하지 않습니다.
- 오버레이는 여러 번 실행해도 되지만 패치는 한 번만 적용합니다.
- 새 Firefox 버전에서 충돌하면 체크아웃에서 해결한 뒤 `git diff --full-index HEAD -- <수정 파일>`로 diff를 다시 만들고, 패치 머리말의 기준 버전을 갱신합니다.
- `chrome/`에 파일을 추가하면 패치의 `jar.mn` 목록에도 추가합니다.

### 이 위치에서 로드하는 이유

- **CSS**: Firefox 스타일시트와 우선순위가 같을 때 이기려면 `<head>`의 마지막 시트여야 합니다. `browser-shared.css`에서 `@import`하면 뒤에 오는 `panelUI.css` 등에 밀립니다.
- **스크립트**: `<script type="module">`은 비동기로 로드되어 첫 레이아웃보다 늦을 수 있습니다. `browser-main.js`의 `importESModule(..., { global: "current" })`은 동기 실행이라 `data-sherry-*` 속성이 항상 먼저 설정됩니다(FOUC 방지).
- **패키지**: `skin` 패키지에서는 스크립트를 실행할 수 없으므로 `browser/themes/shared/jar.inc.mn` 대신 `content` 패키지에 CSS와 스크립트를 함께 둡니다.

### 시작 페이지 동작 방식

- **진입점**: `pages/newtab.html`이 Firefox용, `pages/index.html`이 브라우저 셸 미리보기용입니다. 둘 다 `src/main.jsx`를 쓰고, `about:`·`chrome:`·`resource:` 주소이거나 `?embedded=1`이면 시작 페이지만 렌더링합니다.
- **경로**: 문서 주소가 `about:newtab`이라 상대 경로를 해석할 수 없습니다. `newtab.html`의 `<base>`가 `chrome://browser/content/sherry/newtab/`을 가리킵니다.
- **CSP**: 스크립트·스타일·이미지는 `chrome:`만 허용합니다. Vite가 붙이는 `crossorigin` 속성은 Gecko가 `chrome://` 스타일시트를 차단하게 만들므로 빌드에서 제거합니다.
- **권한**: 페이지는 `privilegedabout` 프로세스의 비특권 문서입니다. `RPM*` 함수로 `sherry.theme`, `sherry.blur.enabled`, `sherry.blur.intensity`, `sherry.blur.opacity`, `sherry.favorites`, `sherry.tor.enabled`, `sidebar.verticalTabs`만 읽고 쓸 수 있습니다. 프록시 pref는 열지 않고 `sherry-bootstrap.mjs`가 대신 설정합니다([`docs/TOR-MODE.md`](../docs/TOR-MODE.md)).
- **시작 캐시**: `browser.startup.homepage.abouthome_cache.enabled`는 `false`여야 합니다. 켜면 `about:home`이 캐시된 Mozilla 페이지로 열립니다.
- **Activity Stream**: 백그라운드에서 계속 실행되지만 pref로 설정·상단 사이트 피드만 남기고, Mozilla 광고 서버(MARS) 요청을 껐습니다. [`docs/PRIVACY-AND-PERFORMANCE.md`](../docs/PRIVACY-AND-PERFORMANCE.md)를 참고하세요.

## 2. 남은 브랜딩 정리

아직 패치하지 않은 항목입니다. 경로는 162.0.2 기준입니다.

### 앱 메뉴 Sync 배너의 여우 아이콘

- 앱 메뉴(`#appMenu-fxa-sign-in-promo`)와 계정 패널(`#PanelUI-fxa-menu-sign-in-promo`)의 여우 그림은 `sherry-panels.css`가 모노크롬 `sync.svg`로 바꿉니다. 패치는 필요 없습니다.
- 계정 버튼에는 여우 변형(`browser/themes/shared/fxa/avatar-fox.svg`, `avatar-fox-circle.svg`)도 있습니다. `fxa-avatar-icon-variant` 속성이 있을 때만 나타납니다.
- 기본 브라우저 안내는 `browser/components/asrouter/content/assets/fox-with-checkmark.svg`를 씁니다.

### 언어팩의 "Firefox" 이름

- 브랜드 이름은 `0007`이 해결합니다. 언어팩이 시작·설치·갱신될 때마다 `en-US`의 Sherry `brand.ftl`을 언어팩보다 우선 등록하고, 언어팩의 `brand.properties`는 등록하지 않습니다.
- 기능 이름("Sherry 실험실", "Sherry 제안", "Sherry 홈", "Sherry View")은 `0009`가 영어와 한국어에서 해결합니다. 주소창의 "Firefox 제안" 라벨도 같은 이름을 씁니다. 다른 언어는 아직 "Firefox"로 나옵니다.
- 한국어 `brandings.ftl`은 언어팩의 파일 전체를 대신합니다. Firefox 버전을 올릴 때 언어팩에 새 용어가 생겼는지 확인합니다.
- Firefox Monitor, Relay 등 Mozilla가 운영하는 서비스 이름은 바꾸지 않습니다.

아래 한국어 문자열에는 "Firefox"가 직접 적혀 있습니다. 전체 빌드에서 언어팩을 직접 만들 때 정리합니다. 괄호 안은 줄 수입니다.

| 언어팩 파일 | 남은 문구 |
| :--- | :--- |
| `browser/.../browser/appstrings.properties` (12), `global/appstrings.properties` (1) | 네트워크 오류 등 페이지 오류 문구 |
| `browser/policies/policies-descriptions.ftl` (5) | `about:policies`의 정책 설명 |
| `browser/profile/default-bookmarks.ftl` (4) | "Mozilla Firefox", "Firefox 사용자 지정", "Firefox Nightly 리소스", "Firefox Nightly 블로그" |
| `toolkit/about/aboutAddons.ftl` (3) | "Firefox가 …추천하는" 확장 기능 안내, "Firefox는 보안 및 성능 표준을 충족하는 확장 기능만 추천합니다", "Firefox Color로 나만의 테마를 만들어 보세요." |
| `toolkit/about/aboutTelemetry.ftl` (3) | `about:telemetry` |
| `browser/newtab/onboarding.ftl` (1) | "모바일용 Firefox와 탐색을 동기화하세요." |
| `browser/appExtensionFields.ftl` (1) | 테마 이름 "Firefox Alpenglow" |
| `devtools/client/*` (8) | 개발자 도구, `about:debugging`, JSON 뷰어 |

### 앱 아이콘과 로고

오버레이 스크립트는 `browser/branding/unofficial`을 복사한 뒤 `branding/sherry/`를 덮어씁니다. 이름은 `configure.sh`와 `locales/en-US/`에서 "Sherry"로 바꿨습니다. 아래 파일을 추가하기 전까지 아이콘과 로고, Windows 설치 프로그램은 Nightly 것을 씁니다.

| `branding/sherry/`에 추가할 파일 | 내용 |
| :--- | :--- |
| `firefox.icns`, `document.icns`, `disk.icns`, `Assets.car` | macOS 아이콘 |
| `firefox.ico`, `firefox64.ico`, `document.ico`, `VisualElements_*.png`, `msix/` | Windows 아이콘 |
| `default16.png` ~ `default256.png` | Linux 및 `chrome://branding` 아이콘 |
| `content/about-logo*`, `about-wordmark.svg`, `firefox-wordmark.svg` | 정보 창과 새 탭 로고 |
| `branding.nsi`, `wiz*.bmp`, `stubinstaller/` | Windows 설치 프로그램 |

Firefox 이름과 로고는 Mozilla 상표이므로 배포 전에 모두 교체해야 합니다.

## 3. 웹 콘텐츠 테마

**결정: 웹 페이지는 OS 테마를 따르고, `sherry.theme`은 브라우저 UI에만 적용합니다.** Sherry는 아래 pref의 기본값을 바꾸지 않습니다.

| 방식 | 영향 범위 | 판단 |
| :--- | :--- | :--- |
| 기본값 유지 (`content-override = 2`) | 웹 페이지가 OS 테마를 따름 | **채택** |
| `layout.css.prefers-color-scheme.content-override` (`0` 다크, `1` 라이트, `2` 자동) | 웹 페이지만 | 연동이 필요해지면 사용 |
| `ui.systemUsesDarkTheme` (`0`, `1`) | OS 테마 값 자체를 덮어씀. UI와 웹 페이지 모두 | 사용 안 함 |

- `content-override`는 설정의 웹사이트 모양 항목이 저장하는 pref입니다. `sherry.theme`과 묶으면 사용자가 고른 값을 덮어쓰게 됩니다.
- `ui.systemUsesDarkTheme`을 고정하면 `sherry.theme = "system"`이 실제 OS 테마를 알 수 없습니다.
- 다크 UI와 라이트 OS를 함께 쓰면 웹 페이지는 밝게 보입니다. 이를 맞추려면 `sherry-bootstrap.mjs`에서 직접 동기화하지 말고, 설정 페이지에 "웹사이트도 같은 테마 사용" 옵션을 두어 그때만 `content-override`를 씁니다.
