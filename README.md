# Sherry Browser

> 앱에 표시되는 이름은 **Sherry**입니다. "Sherry Browser"는 프로젝트 이름으로만 씁니다.

**Gecko(Firefox Release) 엔진 기반 크로스 플랫폼 웹 브라우저**  
디자인 시스템: [`TheTechclip/UIKit`](https://github.com/TheTechclip/UIKit) (`@musecat/uikit` v0.3.3, MIT) 기반 토큰·스타일 독립 추출.

## 핵심 방향

- **타깃 OS**: macOS · Windows · Linux 크로스 플랫폼
- **업스트림 엔진**: Firefox **Release** 채널 (패치/오버레이 기반 포크)
- **탭 레이아웃**: **수직 사이드바 탭** + **상단 탭 바** 모두 지원 (`data-sherry-tab-layout` 전환)
- **UI 연동 전략**: UIKit SCSS 토큰을 CSS 변수로 추출해 독립 관리 (`chrome/tokens/uikit-tokens.css`)

## 저장소 구조

```text
sherry-browser/
├── branding/sherry/          # 앱 메타데이터 및 기본 설정
├── build/                    # 크로스 플랫폼 mozconfig 및 빌드 가이드
│   ├── mozconfig.base
│   ├── mozconfig.macos
│   ├── mozconfig.windows
│   └── mozconfig.linux
├── chrome/
│   ├── sherry-chrome.css     # 크롬 CSS 엔트리 포인트
│   ├── tokens/               # UIKit에서 추출한 디자인 토큰
│   ├── styles/               # 베이스, 듀얼 탭, URL 바, 패널 스타일
│   └── scripts/              # 테마/탭 레이아웃/포커스 모달리티 헬퍼, Firefox pref 부트스트랩
├── pages/                    # 시작 페이지(React 19 + Vite)와 브라우저 셸 미리보기
├── patches/                  # Firefox 소스에 적용하는 패치
├── scripts/
│   └── apply-overlay.sh      # 브랜딩·크롬·페이지·mozconfig를 체크아웃에 복사
├── docs/
│   ├── ARCHITECTURE.md       # 아키텍처 및 로드맵 요약
│   └── PRIVACY-AND-PERFORMANCE.md  # 기본 보호·절약 설정, 광고 차단 로드맵, 메모리 실측
└── LICENSE
```

## 다음 단계

1. [`build/README.md`](./build/README.md)에 따라 로컬 Firefox Release 체크아웃 및 Artifact Build 환경 구성
2. `chrome/sherry-chrome.css`를 Firefox 개발 프로필의 `userChrome.css` 또는 브랜딩 오버레이로 로드해 UI 튜닝
3. `pages/` 워크스페이스(React 19 + Vite)에 `about:sherry-settings` 구축 (`about:newtab`은 완료)
