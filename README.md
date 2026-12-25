# Sherry Browser

Firefox Release(`FIREFOX_162_0_2_RELEASE`, Gecko 162) 기반의 보안·리소스 중심 크로스 플랫폼 웹 브라우저입니다.
모노크롬 다크/화이트 UI 토큰은 [`TheTechclip/UIKit`](https://github.com/TheTechclip/UIKit)(MIT)에서 추출해 독립 관리합니다.

- **앱 이름 / 번들 ID**: `Sherry` / `app.sherry.browser` (`Vendor=Sherry`, 실행 파일 `sherry`)
- **타깃 OS**: macOS (Apple Silicon / Intel, `13.0+`) · Windows (x64) · Linux (x86_64)
- **프로필 경로 (macOS Full Build)**: `~/Library/Application Support/Sherry`
- **디자인 스펙**: [`DESIGN.md`](./DESIGN.md)

---

## 주요 기능

| 영역 | 내용 |
| :--- | :--- |
| **보안 · 프라이버시** | ETP Strict(FPP 안티 핑거프린팅, 소셜 트래커 차단, URL 쿼리 스트리핑 — `0003`), HTTPS 전용 모드, 교차 출처 리퍼러 경로 절단(`XOriginTrimmingPolicy=2`), WebRTC 로컬 IP 유출 방지, Cloudflare DoH(`mode=2`), GPC 헤더 |
| **휴리스틱 추적기 차단** | Privacy Badger 유사. 제3자 도메인이 서로 다른 3개 사이트에서 관찰되거나 쿠키/스토리지를 사용하면 점수를 매겨 차단하고, CDN은 쿠키만 차단(`chrome/scripts/sherry-trackers.mjs`, `sherry-privacy.mjs`, `0015`) |
| **로컬 CDN** | Decentraleyes 유사. jQuery·Lodash·Moment.js·React CDN 요청을 `chrome/cdn/`의 로컬 사본으로 리다이렉트(`chrome/scripts/sherry-cdn.mjs`, `0015`) |
| **멀티 컨테이너** | Multi-Account Containers 유사. 네이티브 컨테이너·사이트별 컨테이너 자동 전환을 기본 활성화하고, 시작 페이지에서 컨테이너별 새 탭 열기(`0015`) |
| **광고 차단** | 1단계 내장 ETP Strict + 2단계 서명된 **uBlock Origin XPI** 번들(`scripts/fetch-ublock.sh`, `distribution/policies.json`, `0010`) |
| **로컬 Tor 모드** | `Sherry 꾸미기`에서 1클릭 전환 (`127.0.0.1:9050` SOCKS5, 원격 DNS `socks_remote_dns`/`socks5_remote_dns`, `.onion` 허용, `failover_direct=false`, `allow_bypass=false`, WebRTC 차단). Tor 데몬 중단 시 직접 연결로 우회하지 않습니다. |
| **리소스 절약** | 저메모리 탭 자동 언로드(`unloadOnLowMemory=true` + macOS `lowMemoryResponseMask=3`), bfcache 상한(`max_total_viewers=4`), 유휴/미리 연결 차단, Activity Stream·MARS 광고 서버·CFR 추천·Mozilla AI 챗봇 기본 OFF |
| **UI / UX** | 상단 탭·수직 사이드바 탭 즉시 전환, 홈 버튼 기본 배치(`0004`), React 19 시작 페이지(`about:newtab`/`about:home`, `0002`), 즐겨찾기 추가·편집·삭제(`sherry.favorites`), 블러 강도(`0–48px`)·유리 불투명도(`10–100%`) 실시간 조절, 모노크롬 설정/부가기능/사이드바/보호 대시보드/사생활 창, 한/영 자동 전환 |

### Tor 모드 주의사항
- 로컬에 `tor` 데몬(`brew install tor && brew services start tor`)이 실행 중이어야 합니다.
- Tor 모드에서는 WebRTC가 비활성화됩니다(`RTCPeerConnection === undefined`). 켜기 전 이미 열려 있던 페이지는 새로고침해야 적용되며, 끄면 기존 수동 HTTP/HTTPS 프록시 설정도 초기화됩니다.
- 단순 SOCKS5 경유는 Tor Browser와 동일한 수준의 익명성을 보장하지 않습니다.

### uBlock Origin 번들 주의사항
- XPI 바이너리는 Git에 커밋하지 않고 `scripts/fetch-ublock.sh`로 내려받습니다 (`third_party/extensions/*.xpi`는 `.gitignore`).
- `branding/sherry/distribution/policies.json`의 `force_installed`와 보안 정책 때문에 설정 화면에 "조직에서 관리하는 브라우저" 문구가 표시될 수 있습니다. 일반 배포에서 제거하려면 `policies.json`을 빼고 `distribution/extensions/` 방식만 유지하세요.
- uBlock Origin은 **GPL-3.0**이므로 외부 배포 시 해당 버전의 소스 제공과 라이선스 고지가 필요합니다.

### Sherry 프라이버시 기능
- **휴리스틱 추적기 차단** (`sherry.trackers.heuristic.enabled`): 부모 프로세스가 `http-on-modify-request`를 관찰해 제3자 도메인을 학습합니다. 서로 다른 3개 사이트에서 보이거나 쿠키/스토리지를 쓰면 차단하고, CDN은 쿠키만 지웁니다. 학습 상태는 프로필의 `sherry-trackers.json`에 저장됩니다.
- **로컬 CDN** (`sherry.cdn.local.enabled`): `chrome/scripts/sherry-cdn.mjs`의 매니페스트에 있는 CDN URL을 `chrome/cdn/`의 로컬 사본으로 리다이렉트합니다. 라이브러리를 추가하려면 파일을 `chrome/cdn/`에 넣고 매니페스트에 URL·SRI 해시를 등록하세요.
- **멀티 컨테이너**: `privacy.userContext.enabled`, `privacy.userContext.newTabContainerOnLeftClick.enabled`, `privacy.containers.switchDuringNavigation.enabled`를 기본으로 켭니다. 시작 페이지의 컨테이너 칩으로 컨테이너별 새 탭을 열고, `about:preferences#containers`에서 사이트별 컨테이너 연결을 관리합니다.
- 두 기능 모두 `Sherry 꾸미기` 팝오버에서 끄고 켤 수 있습니다.

---

## 저장소 구조

```text
sherry-browser/
├── .github/workflows/build.yml  # macOS(.dmg) · Windows(.exe) · Linux(.tar.xz) 빌드 워크플로
├── branding/sherry/             # 아이콘(.icns/.png/Assets.car), brand.ftl, 기본 pref, distribution
├── build/                       # OS별 mozconfig (Artifact & Full Compile Build)
├── chrome/                      # 브라우저 크롬 CSS/JS, 디자인 토큰, 한국어 l10n, 로컬 CDN 사본(cdn/)
├── pages/                       # React 19 + Vite 시작 페이지 & 단독 프리뷰
├── patches/                     # FIREFOX_162_0_2_RELEASE 패치 시리즈 (0001~0015)
├── scripts/
│   ├── apply-overlay.sh         # 브랜딩·크롬·페이지·uBlock·mozconfig 적용 (--dry-run 지원)
│   ├── build-icons.sh           # SVG -> .icns / Assets.car / PNG 재생성
│   └── fetch-ublock.sh          # 서명된 uBlock Origin XPI 다운로드 및 검증
├── DESIGN.md                    # 모노크롬 다크/화이트 디자인 토큰·타이포·모션 규칙
└── LICENSE                      # MIT
```

### 이중 계층 아키텍처
1. **브라우저 크롬 (`chrome/`)**: Firefox XUL/XHTML 위에 모노크롬 CSS 토큰과 `sherry-bootstrap.mjs`를 올립니다. GPU 블러는 테마 이미지가 있거나 필요한 곳에만 적용합니다.
2. **내부 페이지 (`pages/`)**: `about:newtab`/`about:home`은 React 19 + Vite 번들(`base` 태그 + `crossorigin` 제거로 CSP 통과)로 동작하며, 단독 실행(`bun run dev`) 시에는 전체 브라우저 셸 미리보기를 제공합니다.

---

## 패치 시리즈 (`patches/`)

모든 패치는 `FIREFOX_162_0_2_RELEASE` 기준으로 작성됐으며 순서대로 적용됩니다.

| 번호 | 설명 |
| :--- | :--- |
| `0001` | `browser.xhtml` / `browser-main.js` / `jar.mn`에서 Sherry 크롬 CSS와 부트스트랩 동기 로드 (FOUC 방지) |
| `0002` | `about:newtab` / `about:home`을 Sherry React 시작 페이지로 연결 + 허용 pref 목록 |
| `0003` | 새 프로필 기본 추적 방지를 `ETP Strict`로 초기화 (`sticky_pref` 포함) |
| `0004` | 새 프로필 기본 툴바에 홈 버튼(`home-button`) 추가 |
| `0005` | `about:preferences` · `about:addons` 모노크롬 스타일 연결 |
| `0006` | 언어팩 설치 시 `moz-select` 표시값이 어긋나는 Firefox 버그 수정 |
| `0007` | 모든 언어팩보다 Sherry `brand.ftl` 우선 적용 (`L10nRegistry`) |
| `0008` | 사이드바 패널·`about:protections`·사생활 보호 창 모노크롬 스타일 연결 |
| `0009` | 기능 이름(`Sherry 실험실`, `Sherry 제안`, `Sherry 홈`, `Sherry View`) 변경 |
| `0010` | `mach package`에 `distribution/` 포함 및 `en-US` 언어팩 `Unknown type browser` 오류 수정 |
| `0011` | `MOZ_APP_VENDOR`를 `Sherry`로 변경 |
| `0012` | macOS `Info.plist` `LSMinimumSystemVersion`을 `13.0`으로 상향 |
| `0013` | `about:support` 모노크롬 스타일 연결 |
| `0014` | 세션 복원·탭 충돌·네트워크 오류·`about:downloads`·탭/창 다이얼로그 모노크롬 스타일 연결 |
| `0015` | 휴리스틱 추적기·로컬 CDN 스크립트/에셋 패키징, 시작 페이지 프라이버시 통계·컨테이너 메시지 연결 |

---

## 빌드 가이드 (macOS · Windows · Linux)

### 공통 준비
```bash
# 1) Firefox 162.0.2 Release 체크아웃
git clone --depth 1 --branch FIREFOX_162_0_2_RELEASE \
  https://github.com/mozilla-firefox/firefox.git .engine/firefox

# 2) uBlock Origin 다운로드 (선택) 및 시작 페이지 빌드
./scripts/fetch-ublock.sh
(cd pages && bun install && bun run build)

# 3) 오버레이 적용 (현재 OS용 mozconfig 자동 복사)
./scripts/apply-overlay.sh --dry-run
./scripts/apply-overlay.sh

# 4) 패치 적용
git -C .engine/firefox apply --3way "$PWD"/patches/*.patch
```

### macOS
- **사전 준비**: Apple Silicon(arm64) 권장, RAM 16GB+, 여유 디스크 60GB+, Xcode/CLT, Homebrew, Python 3.10+, Bun
- **Artifact Build** (빠른 UI 개발용 — 반드시 `./mach run` 또는 `--no-remote --profile <경로>`로 실행):
  ```bash
  cd .engine/firefox
  ./mach --no-interactive bootstrap --application-choice="Firefox for Desktop Artifact Mode"
  ./mach build && ./mach run
  ```
- **Full Compile Build** (배포용 `sherry-162.0.2.en-US.mac.dmg` 생성):
  ```bash
  cp build/mozconfig.full.macos .engine/firefox/mozconfig
  cd .engine/firefox
  ./mach --no-interactive bootstrap --application-choice="Firefox for Desktop"
  ./mach build && ./mach package
  ```
  *(주의: `apply-overlay.sh`를 다시 실행하면 `mozconfig`가 Artifact용으로 덮어써지므로, Full Build 전에는 `build/mozconfig.full.macos`를 다시 복사하세요.)*

### Windows (x64)
- **사전 준비**: RAM 16GB+, 여유 디스크 80GB+, MozillaBuild, Visual Studio Build Tools(C++), Bun
- **빌드**: MozillaBuild 셸에서 위 공통 준비 후 `cd .engine/firefox` → `./mach bootstrap` → `./mach build` → `./mach package` (`.exe` / ZIP). Full Build 시 `mozconfig.base`에서 `--enable-artifact-builds`를 끄고 `--with-app-name=sherry`, `--with-distribution-id=app.sherry`를 지정합니다.

### Linux (x86_64)
- **사전 준비**: RAM 16GB+, 여유 디스크 60GB+, Git, Python 3.10+, Bun, GTK3/Wayland 개발 헤더
- **빌드**: 공통 준비 후 `cd .engine/firefox` → `./mach bootstrap` → `./mach build` → `./mach package` (`.tar.xz`).

### GitHub Actions 자동 빌드 (3개 OS)
[`.github/workflows/build.yml`](./.github/workflows/build.yml)에 `macos-15`(`.dmg`), `windows-2022`(`.exe`), `ubuntu-24.04`(`.tar.xz`) 매트릭스가 구성되어 있습니다. `v*` 태그를 push하거나 GitHub **Actions → Run workflow**에서 `artifact`/`full` 모드를 선택해 실행하세요.

### 시작 페이지 UI만 미리 보기
```bash
cd pages && bun install && bun run dev
```

### 자주 겪는 문제
- **시작 페이지가 검게/빈 화면으로 나옴**: 프로필의 `startupCache`를 지우거나 `--purgecaches`로 실행하세요.
- **Profile Missing**: `/tmp` 임시 프로필을 재사용하면 발생합니다. `~/.sherry-dev-profile` 같은 고정 경로를 쓰세요.
- **Dock에 옛 아이콘 표시**: `killall Dock`으로 아이콘 캐시를 새로고침하세요.
- **오프라인 컴파일**: `git clone`과 `mach bootstrap`이 끝난 뒤 Full Build의 `./mach build`는 네트워크 없이 동작합니다.

---

## 라이선스

- **Sherry Browser 저장소 코드**: MIT ([`LICENSE`](./LICENSE))
- **Gecko / Firefox 업스트림**: MPL-2.0
- **UIKit 디자인 토큰 원본 (`TheTechclip/UIKit`)**: MIT
- **uBlock Origin (번들 다운로드 시)**: GPL-3.0
