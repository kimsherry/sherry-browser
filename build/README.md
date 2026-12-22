# Build Guide (Cross-Platform)

Sherry Browser는 Firefox **Release** 소스를 저장소 내부에 직접 커밋하지 않고, `.engine/` 디렉터리(Git 무시)에 체크아웃한 뒤 `mozconfig`와 패치·오버레이를 적용해 빌드합니다.

## 1. 사전 준비

- **공통**: Git, Python 3.10+, Bun, 디스크 여유 공간 60~100GB
- **macOS**: Xcode Command Line Tools (`xcode-select --install`), Homebrew
- **Windows**: MozillaBuild, Visual Studio Build Tools (C++ workload)
- **Linux**: `python3`, `git`, GTK3/Wayland 개발 라이브러리

> UI/CSS/JS 작업이 중심인 동안에는 `mozconfig.base`의 `--enable-artifact-builds` 옵션을 유지하세요. Rust/C++ 전체 컴파일 없이 수십 초~1분 내에 빌드됩니다.

## 2. 체크아웃 및 Artifact Build (예시)

```bash
# 1) Firefox Release 소스 체크아웃 (별도 위치 또는 .engine/)
git clone --depth 1 --branch FIREFOX_162_0_2_RELEASE https://github.com/mozilla-firefox/firefox.git .engine/firefox

# 2) uBlock Origin 다운로드(선택, docs/ADBLOCK-BUNDLE.md), 시작 페이지를 빌드하고 브랜딩·크롬·페이지·현재 OS의 mozconfig 복사 (--dry-run으로 미리 확인)
scripts/fetch-ublock.sh
(cd pages && bun install && bun run build)
scripts/apply-overlay.sh --dry-run
scripts/apply-overlay.sh

# 3) 패치 적용 (patches/README.md 참고)
git -C .engine/firefox apply --3way "$PWD"/patches/*.patch

# 4) 부트스트랩 및 빌드
cd .engine/firefox
./mach --no-interactive bootstrap --application-choice="Firefox for Desktop Artifact Mode"
./mach build
./mach run
```

### Artifact Build의 제약

- 실행 파일은 Mozilla가 미리 컴파일한 것이라 이름이 `firefox`로 고정됩니다. 그래서 `mozconfig.base`에서 `--with-app-name=firefox`를 씁니다.
- 실행 파일에 컴파일된 앱 이름도 `Firefox`입니다. `--with-app-basename`은 전체 컴파일 빌드에서만 반영됩니다.
- 따라서 `.app`을 직접 열면 설치된 Firefox와 같은 프로필 폴더를 씁니다. **`./mach run`(objdir 안의 전용 프로필)이나 `--profile <경로>`로만 실행하세요.**
- 전체 컴파일 빌드로 바꿀 때는 `--enable-artifact-builds`를 끄고 `--with-app-name=sherry-browser`로 바꾼 뒤, `mozconfig.macos`의 `--enable-macos-target` 주석을 해제합니다.

## 3. 빠른 CSS 프리뷰 (전체 빌드 전)

빌드 환경이 준비되기 전에도 Firefox 프로필의 `chrome/userChrome.css`에 `@import`로 `chrome/sherry-chrome.css`를 연결해 UIKit 스타일과 상단/수직 탭 전환을 바로 검증할 수 있습니다.
