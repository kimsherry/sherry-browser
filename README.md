# Sherry Browser

Firefox Release(`FIREFOX_162_0_2_RELEASE`, Gecko 162) 기반의 보안·리소스 중심 크로스 플랫폼 웹 브라우저입니다.
모노크롬 다크/화이트 UI 토큰은 [`TheTechclip/UIKit`](https://github.com/TheTechclip/UIKit)(MIT)에서 추출해 독립 관리합니다.

- **앱 이름**: `Sherry` (`Vendor=Sherry`). 실행 파일 `sherry`와 번들 ID `app.sherry.browser`는 **macOS Full 빌드에서만** 성립합니다. Artifact 빌드는 Mozilla 사전 빌드 바이너리를 그대로 쓰므로 실행 파일이 `firefox`이고 Sherry 전용 번들 ID도 아닙니다. 자세한 차이는 [`build/README.md`](./build/README.md) 참고
- **타깃 OS**: macOS (`13.0+`, 기본 타깃 Apple Silicon — Intel은 mozconfig 타깃 변경 필요, CI는 arm64만 빌드) · Windows (x64) · Linux (x86_64)
- **프로필 경로 (macOS Full Build)**: `~/Library/Application Support/Sherry`
- **디자인 스펙**: [`DESIGN.md`](./DESIGN.md)

---

## 주요 기능

| 영역 | 내용 |
| :--- | :--- |
| **보안 · 프라이버시** | ETP Strict(FPP 안티 핑거프린팅, 소셜 트래커 차단, URL 쿼리 스트리핑 — `0003`), HTTPS 전용 모드, 교차 출처 리퍼러 경로 절단(`XOriginTrimmingPolicy=2`), WebRTC 로컬 IP 유출 방지, Cloudflare DoH(`mode=2`), GPC 헤더 |
| **휴리스틱 추적기 차단** | Privacy Badger 유사. 제3자 도메인을 등록 가능 도메인(eTLD+1) 단위로 학습해 서로 다른 사이트 3곳에서 관찰되거나 2곳+쿠키처럼 점수 3 이상(사이트 수 최대 3점+쿠키 1점)이면 차단하고, 알려진 CDN은 쿠키만 차단(`chrome/scripts/sherry-trackers.mjs`, `sherry-privacy.mjs`, `0015`) |
| **로컬 CDN** | Decentraleyes 유사. jQuery·Lodash·Moment.js·React CDN 요청을 네트워크로 보내지 않고 `chrome/cdn/`의 로컬 사본으로 응답(`chrome/scripts/sherry-cdn.mjs`, `0015`) |
| **멀티 컨테이너** | Multi-Account Containers 유사. 네이티브 컨테이너·사이트별 컨테이너 자동 전환을 기본 활성화하고, 시작 페이지에서 컨테이너별 새 탭 열기(`0015`) |
| **광고 차단** | 1단계 내장 ETP Strict + 2단계 서명된 **uBlock Origin XPI** 번들(`scripts/fetch-ublock.sh`, `distribution/policies.json`, `0010`) |
| **로컬 Tor 모드** | `Sherry 꾸미기`에서 1클릭 전환 (`127.0.0.1:9050` SOCKS5, 원격 DNS `socks_remote_dns`/`socks5_remote_dns`, `.onion` 허용, `failover_direct=false`, `allow_bypass=false`, WebRTC 차단). Tor 데몬 중단 시 직접 연결로 우회하지 않습니다. |
| **리소스 절약** | 저메모리 탭 자동 언로드(`unloadOnLowMemory=true` + macOS `lowMemoryResponseMask=3`), bfcache 상한(`max_total_viewers=4`), 유휴/미리 연결 차단, Activity Stream·MARS 광고 서버·CFR 추천·Mozilla AI 챗봇 기본 OFF |
| **UI / UX** | 상단 탭·수직 사이드바 탭 즉시 전환, 홈 버튼 기본 배치(`0004`), React 19 시작 페이지(`about:newtab`/`about:home`, `0002`), 즐겨찾기 추가·편집·삭제(`sherry.favorites`), 블러 강도(`0–48px`)·유리 불투명도(`10–100%`) 실시간 조절, 모노크롬 설정/부가기능/사이드바/보호 대시보드/사생활 창, 한/영 자동 전환 |

### Tor 모드 주의사항
자세한 동작과 한계는 [`docs/TOR-MODE.md`](./docs/TOR-MODE.md)를 참고하세요.
- 로컬에 `tor` 데몬(`brew install tor && brew services start tor`)이 실행 중이어야 합니다.
- Tor 모드에서는 WebRTC가 비활성화됩니다(`RTCPeerConnection === undefined`). 켜기 전 이미 열려 있던 페이지는 새로고침해야 적용되며, 끄면 켜기 전의 수동 프록시·WebRTC 설정이 복원됩니다. Tor를 켠 적이 없으면 기존 설정은 건드리지 않습니다.
- 단순 SOCKS5 경유는 Tor Browser와 동일한 수준의 익명성을 보장하지 않습니다.

### uBlock Origin 번들 주의사항
다운로드·검증·버전 고정 절차는 [`docs/ADBLOCK-BUNDLE.md`](./docs/ADBLOCK-BUNDLE.md)를 참고하세요.
- XPI 바이너리는 Git에 커밋하지 않고 `scripts/fetch-ublock.sh`로 내려받습니다 (`third_party/extensions/*.xpi`는 `.gitignore`).
- `branding/sherry/distribution/policies.json`의 `force_installed` 때문에 설정 화면에 "조직에서 관리하는 브라우저" 문구가 표시될 수 있습니다. 이를 없애려면 파일을 손으로 지우지 말고(빌드가 `moz.build`의 `policies.json` 참조 때문에 실패합니다) 오버레이를 `bash scripts/apply-overlay.sh --without-policies`로 적용하세요. `policies.json`과 그 `moz.build` 항목이 함께 빠지고, 이전에 복사된 파일도 정리됩니다. 단, 그 경우 uBlock Origin이 강제 설치되지 않고 번들 XPI만으로는 자동 설치되지 않으므로, 사용자는 [addons.mozilla.org](https://addons.mozilla.org/firefox/addon/ublock-origin/)에서 직접 설치해야 합니다.
- uBlock Origin은 **GPL-3.0**이므로 외부 배포 시 해당 버전의 소스 제공과 라이선스 고지가 필요합니다.

### Sherry 프라이버시 기능
- **휴리스틱 추적기 차단** (`sherry.trackers.heuristic.enabled`): 부모 프로세스가 `http-on-modify-request`를 관찰해 제3자 도메인을 등록 가능 도메인(eTLD+1) 단위로 학습합니다(서브도메인을 바꿔도 점수가 쪼개지지 않습니다). 점수는 서로 다른 사이트 수(최대 3점)+쿠키 사용(1점)이며, 3점 이상이면 차단합니다. 즉 사이트 3곳에서 보이거나, 2곳에서 보이며 쿠키를 쓰면 차단되고, 한 사이트에서 쿠키만 쓰는 도메인은 아직 차단되지 않습니다. 알려진 CDN 호스트와 그 서브도메인은 차단 대신 쿠키만 지웁니다. 학습 상태는 프로필의 `sherry-trackers.json`에 저장됩니다. 시작 페이지의 추적 도메인 목록에서 도메인별로 허용으로 바꿔 차단을 멈출 수 있습니다.
- **로컬 CDN** (`sherry.cdn.local.enabled`): `chrome/scripts/sherry-cdn.mjs`의 매니페스트에 있는 CDN 스크립트 요청은 네트워크로 나가지 않고, SRI 해시를 검증한 `chrome/cdn/`의 로컬 사본이 CDN URL인 것처럼 전달됩니다. 검증에 실패한 사본은 서빙하지 않고 일반 제3자 요청으로 처리합니다. 네트워크로 나간 요청의 응답을 교체하는 폴백은 2xx 응답에만 적용되며, 리다이렉트와 4xx/5xx 오류는 그대로 전달됩니다. 라이브러리를 추가하려면 파일을 `chrome/cdn/`에 넣고 매니페스트에 URL·SRI 해시를 등록하세요.
- **멀티 컨테이너**: `privacy.userContext.enabled`, `privacy.userContext.newTabContainerOnLeftClick.enabled`, `privacy.containers.switchDuringNavigation.enabled`를 기본으로 켭니다. 시작 페이지의 컨테이너 칩으로 컨테이너별 새 탭을 열고, `about:preferences#containers`에서 사이트별 컨테이너 연결을 관리합니다.
- 두 기능 모두 `Sherry 꾸미기` 팝오버에서 끄고 켤 수 있습니다.

---

## 저장소 구조

```text
sherry-browser/
├── .github/workflows/build.yml  # macOS(.dmg) · Windows(.zip) · Linux(.tar.xz) 빌드 워크플로
├── branding/sherry/             # 아이콘(.icns/.ico/.png/Assets.car), brand.ftl, 기본 pref, distribution
├── build/                       # OS별 mozconfig (Artifact & Full Compile Build), README.md
├── chrome/                      # 브라우저 크롬 CSS/JS, 디자인 토큰, 한국어 l10n, 로컬 CDN 사본(cdn/)
├── docs/                        # ADBLOCK-BUNDLE.md, TOR-MODE.md
├── pages/                       # React 19 + Vite 시작 페이지 & 단독 프리뷰
├── patches/                     # FIREFOX_162_0_2_RELEASE 패치 시리즈 (0001~0015), README.md
├── scripts/
│   ├── apply-overlay.sh         # 브랜딩·크롬·페이지·uBlock·mozconfig 적용 (--dry-run 지원)
│   ├── check-patches.sh         # 패치 시리즈 순차 적용 검사 (대상 트리 무변경)
│   ├── build-icons.sh           # SVG -> .icns / .ico / Assets.car / PNG 재생성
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
적용·검사 절차와 `--3way` 주의사항은 [`patches/README.md`](./patches/README.md)를 참고하세요.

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
| `0015` | 휴리스틱 추적기·로컬 CDN 스크립트/에셋 패키징, 시작 페이지 프라이버시 통계·추적 도메인 허용·컨테이너 메시지 연결 |

---

## 빌드 가이드 (macOS · Windows · Linux)

mozconfig 구성과 Artifact/Full 빌드의 차이는 [`build/README.md`](./build/README.md)를 참고하세요.

### 공통 준비
```bash
# 1) Firefox 162.0.2 Release 체크아웃
git clone --depth 1 --branch FIREFOX_162_0_2_RELEASE \
  https://github.com/mozilla-firefox/firefox.git .engine/firefox

# 2) uBlock Origin 다운로드 (선택) 및 시작 페이지 빌드
bash scripts/fetch-ublock.sh
(cd pages && bun install && bun run build)

# 3) 오버레이 적용 (현재 OS용 mozconfig 자동 복사)
bash scripts/apply-overlay.sh --dry-run
bash scripts/apply-overlay.sh

# 4) 패치 적용
git -C .engine/firefox apply --3way "$PWD"/patches/*.patch
```

### macOS
- **사전 준비**: Apple Silicon(arm64) 권장, RAM 16GB+, 여유 디스크 60GB+, Xcode/CLT, Homebrew, Python 3.10+, Bun. Intel Mac은 기본 타깃(arm64)이 맞지 않으므로 `build/mozconfig.macos`의 주석대로 `--target=x86_64-apple-darwin`로 바꿔야 하고, Full 빌드(`mozconfig.full.macos`)는 arm64 고정이라 직접 수정이 필요합니다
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
- **빌드**: MozillaBuild 셸에서 위 공통 준비 후 `cd .engine/firefox` → `./mach bootstrap` → `./mach build` → `./mach package` (`.exe` / ZIP). Full Build 시에는 `build/mozconfig.full.windows`를 `.engine/firefox/mozconfig`로 복사하세요.

### Linux (x86_64)
- **사전 준비**: RAM 16GB+, 여유 디스크 60GB+, Git, Python 3.10+, Bun, GTK3/Wayland 개발 헤더
- **빌드**: 공통 준비 후 `cd .engine/firefox` → `./mach bootstrap` → `./mach build` → `./mach package` (`.tar.xz`). Full Build 시에는 `build/mozconfig.full.linux`를 `.engine/firefox/mozconfig`로 복사하세요.

### GitHub Actions 자동 빌드 (3개 OS)
[`.github/workflows/build.yml`](./.github/workflows/build.yml)에 `macos-15`(`.dmg`, arm64), `windows-2022`(`.zip`), `ubuntu-24.04`(`.tar.xz`) 매트릭스가 구성되어 있습니다. 브랜치 push와 pull request에서는 가벼운 테스트 잡(`pages` 테스트, 스크립트 문법 검사, 버전 일치 검사)만 돌고, 3개 OS 빌드는 GitHub **Actions → Run workflow**의 `artifact`/`full` 모드 선택이나 `v*` 태그 push에서만 실행됩니다. Bun 버전은 워크플로에 고정돼 있고, 산출물 아티팩트에는 패키지와 같은 폴더에 두어 `sha256sum -c SHA256SUMS.txt`(macOS는 `shasum -a 256 -c`)로 검증할 수 있는 체크섬 파일이 함께 들어갑니다.

### 릴리스 발행 절차
브라우저 안의 업데이트 확인(`chrome/scripts/sherry-update.mjs`)은 GitHub의 `releases/latest`를 조회하므로, 릴리스는 **발행(published)된 정식 릴리스**여야 하고 태그가 shipped 버전과 같아야 합니다.

1. `branding/sherry/branding.json`의 `version`과 `chrome/scripts/sherry-update.mjs`의 `SHERRY_VERSION`을 같은 값으로 올리고 커밋합니다. (둘이 다르면 CI 테스트 잡이 실패합니다.)
2. 그 커밋에 `v<version>` 태그를 달아 push합니다. 예: `git tag v0.2.0 && git push origin v0.2.0`. 태그와 버전이 다르면 워크플로가 빌드 전에 중단됩니다.
3. 워크플로가 3개 OS full 빌드를 마친 뒤, 각 패키지를 `SHA256SUMS.txt`로 검증하고 합친 체크섬 파일과 함께 GitHub Release를 draft로 만들어 자산을 올린 다음 발행합니다. `v0.2.0-beta.1`처럼 pre-release 접미사가 붙은 태그는 GitHub pre-release로 발행되어 업데이트 확인에 잡히지 않습니다.
4. 발행이 중간에 실패하면 같은 워크플로 실행을 재실행하세요. 이미 있는 릴리스는 자산만 교체(`--clobber`)하고 draft/pre-release/latest 플래그를 태그에 맞게 맞춥니다. 릴리스 노트는 건드리지 않습니다.
5. 수동으로 발행해야 할 때는 워크플로 아티팩트(`sherry-<os>-full`)의 패키지와 합친 `SHA256SUMS.txt`를 첨부해, 태그 이름 그대로 **draft가 아닌 정식 릴리스**로 발행하세요. draft나 pre-release로 두면 업데이트 확인이 새 버전을 보지 못합니다.

### 서명·공증 안내
CI 산출물과 릴리스 패키지는 **코드 서명·공증(notarization)이 되어 있지 않습니다.** macOS Gatekeeper와 Windows SmartScreen이 경고를 표시할 수 있으며, 이는 서명이 없다는 뜻이지 파일이 변조됐다는 뜻은 아닙니다. 다운로드 파일이 릴리스 산출물과 같은지는 `SHA256SUMS.txt` 체크섬으로 확인하세요. 자동 업데이트도 없어서, 새 버전 알림을 받으면 릴리스 페이지에서 새 패키지를 내려받아 교체해야 합니다.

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
