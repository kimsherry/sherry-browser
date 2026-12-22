# Sherry Browser

Firefox Release(Gecko 162) 기반의 보안·리소스 중심 크로스 플랫폼 웹 브라우저입니다.
모노크롬 다크/화이트 UI 토큰은 [`TheTechclip/UIKit`](https://github.com/TheTechclip/UIKit)(MIT)에서 추출해 독립 관리합니다.

- **타깃 OS**: macOS (Apple Silicon / Intel) · Windows (x64) · Linux (x86_64)
- **업스트림**: `FIREFOX_162_0_2_RELEASE` (패치 + 오버레이 방식, 소스는 저장소에 포함하지 않음)
- **기본 디자인**: 다크(`#0b0b0c` / `#0f0f11`) · 화이트(`#f4f4f6` / `#ffffff`) 모노크롬, 플로팅 알약 툴바, 수직/상단 듀얼 탭

## 주요 기능

| 영역 | 내용 |
| :--- | :--- |
| **보안·프라이버시** | ETP Strict(FPP 안티 핑거프린팅, 소셜 트래커 차단, URL 쿼리 스트리핑), HTTPS 전용 모드, 리퍼러 교차 출처 경로 잘라내기, WebRTC 로컬 IP 유출 방지, Cloudflare DoH(`mode=2`), GPC 헤더 |
| **광고 차단** | 1단계 내장 ETP Strict + 2단계 서명된 **uBlock Origin XPI** 번들(`scripts/fetch-ublock.sh`, [`docs/ADBLOCK-BUNDLE.md`](./docs/ADBLOCK-BUNDLE.md)) |
| **로컬 Tor 모드** | `Sherry 꾸미기`에서 1클릭 전환 (`127.0.0.1:9050` SOCKS5, 원격 DNS, `.onion` 허용, WebRTC 차단, 실패 시 직접 연결 우회 금지). [`docs/TOR-MODE.md`](./docs/TOR-MODE.md) 참고 |
| **리소스 절약** | 저메모리 탭 자동 언로드(`unloadOnLowMemory` + macOS `lowMemoryResponseMask=3`), bfcache 상한(`max_total_viewers=4`), 예측/미리 연결 차단, Activity Stream·MARS 광고 서버·CFR 추천·Mozilla AI 챗봇 기본 OFF |
| **UI / UX** | 상단 탭·수직 사이드바 탭 즉시 전환, 홈 버튼 기본 배치, React 19 시작 페이지(`about:newtab`/`about:home`), 즐겨찾기 추가·편집·삭제(`sherry.favorites`), 블러 강도(`0–48px`)·유리 불투명도(`10–100%`) 실시간 조절, 한국어·영어 자동 전환 |

## 저장소 구조

```text
sherry-browser/
├── branding/sherry/          # 앱 아이콘(.icns/.png/Assets.car), brand.ftl, 기본 pref, distribution 정책
├── build/                    # macOS · Windows · Linux mozconfig 및 빌드 가이드
│   ├── mozconfig.base        # Artifact Build 공통 설정
│   ├── mozconfig.full.macos  # Full Compile Build 설정 (macOS)
│   ├── mozconfig.macos
│   ├── mozconfig.windows
│   └── mozconfig.linux
├── chrome/                   # 브라우저 크롬 CSS/JS, 디자인 토큰, 한국어 l10n 오버라이드
├── pages/                    # React 19 + Vite 시작 페이지 & 단독 UI 미리보기
├── patches/                  # FIREFOX_162_0_2_RELEASE 대상 패치 시리즈 (0001~0010+)
├── scripts/
│   ├── apply-overlay.sh      # 브랜딩·크롬·페이지·uBlock·mozconfig 적용 (--dry-run 지원)
│   ├── build-icons.sh        # SVG -> .icns / Assets.car / PNG 재생성
│   └── fetch-ublock.sh       # 서명된 uBlock Origin XPI 다운로드 및 검증
└── docs/                     # 아키텍처, 보안/성능, 광고 차단, Tor 모드 문서
```

## 빠른 시작

자세한 OS별 빌드 절차(macOS · Windows · Linux, Artifact / Full Build, 패키징)는 [`build/README.md`](./build/README.md)에 정리되어 있습니다.

시작 페이지 UI만 빠르게 미리 보려면:

```bash
cd pages && bun install && bun run dev
```

## 문서

- [`DESIGN.md`](./DESIGN.md) — 모노크롬 다크/화이트 디자인 토큰, 타이포그래피, 모션 규칙
- [`build/README.md`](./build/README.md) — macOS · Windows · Linux 빌드 및 패키징 가이드
- [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md) — 이중 계층 UI 구조
- [`docs/PRIVACY-AND-PERFORMANCE.md`](./docs/PRIVACY-AND-PERFORMANCE.md) — 보안·리소스 기본값 및 실측
- [`docs/ADBLOCK-BUNDLE.md`](./docs/ADBLOCK-BUNDLE.md) — uBlock Origin 번들링과 라이선스
- [`docs/TOR-MODE.md`](./docs/TOR-MODE.md) — 로컬 Tor 프록시 모드 구조와 한계
- [`patches/README.md`](./patches/README.md) — 패치 목록 및 업스트림 반영 방법

## 라이선스 및 상표

- Sherry Browser 저장소 코드: **MIT** ([`LICENSE`](./LICENSE))
- Gecko / Firefox 업스트림: **MPL-2.0**
- 디자인 토큰 원본 (`TheTechclip/UIKit`): **MIT**
- 번들 대상 uBlock Origin XPI (저장소 미포함, 스크립트로 다운로드): **GPL-3.0** — 배포 시 해당 버전의 소스 제공과 라이선스 고지가 필요합니다.
