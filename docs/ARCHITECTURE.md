# Sherry Browser Architecture

## 이중 계층 UI 전략

1. **계층 1 — 브라우저 크롬 (`chrome/`)**
   - Firefox XUL/XHTML 크롬에 `chrome/tokens/uikit-tokens.css` 및 `chrome/styles/*.css`를 적용합니다.
   - `data-sherry-theme`(`dark` / `light` / `system`, 기본값 `dark`), `data-sherry-tab-layout`(`vertical` / `horizontal`), `data-sherry-blur`(`true` / `false`) 속성으로 실시간 전환합니다.
   - `[data-focus-modality="pointer"]` 추적으로 마우스 클릭 시 불필요한 포커스 아웃라인을 억제하고, 키보드 탐색 시에만 고대비 모노크롬 포커스 링을 표시합니다.
   - `patches/0001-load-sherry-chrome.patch`가 `browser.xhtml`에 `sherry-chrome.css`를 연결하고 `browser-main.js`에서 `sherry-bootstrap.mjs`를 동기 로드해, 첫 레이아웃 전에 Firefox pref와 위 속성을 동기화합니다.
   - 기본값은 `branding/sherry/pref/firefox-branding.js`로 배포됩니다. `branding/sherry/prefs.js`는 그중 Sherry가 바꾼 값만 모은 목록입니다.

2. **계층 2 — 내부 웹 페이지 (`pages/`)**
   - 표준 HTML/JS/CSS 환경에서 React 19 + Vite로 번들링해 탑재합니다. `about:sherry-settings`는 예정입니다.
   - `patches/0002-sherry-newtab.patch`가 `about:newtab`과 `about:home`을 시작 페이지로 연결합니다. 동작 방식은 `patches/README.md`에 있습니다.
   - 동일한 `uikit-tokens.css`를 공유해 크롬과 내부 페이지의 톤을 일치시킵니다.

## 디자인 출처 및 라이선스

- Gecko / Firefox: **MPL-2.0**
- 디자인 토큰 원본(`TheTechclip/UIKit`): **MIT**
- Sherry Browser 저장소 코드: **MIT** (`LICENSE` 참고)
