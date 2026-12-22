# 빌드 가이드 (macOS · Windows · Linux)

Sherry Browser는 Firefox Release 소스를 저장소에 직접 커밋하지 않습니다. `.engine/firefox`(Git 무시)에 업스트림 태그를 체크아웃한 뒤 오버레이와 패치를 적용해 빌드합니다.

## 1. 빌드 모드 선택

| 모드 | 소요 시간 | 디스크 | 용도 |
| :--- | :--- | :--- | :--- |
| **Artifact Build** | 첫 빌드 수분, 재빌드 10~25초 | 약 8GB | CSS · JS · 시작 페이지 · 패치 빠른 개발 |
| **Full Compile Build** | 첫 빌드 30~60분+, 재빌드 수분 | 약 25~40GB | 배포판 제작, 실행 파일명(`sherry`)·벤더(`Sherry`)·프로필 폴더 분리 |

> Artifact Build에서는 실행 파일 이름이 `firefox`이고 내부 앱 이름이 `Firefox`로 컴파일되어 있어, 생성된 `.app`을 직접 열면 설치된 Firefox와 프로필 폴더를 공유할 수 있습니다. 반드시 **`./mach run` 또는 `--no-remote --profile <경로>`**로 실행하세요.

## 2. 공통 준비 (소스 · uBlock · 시작 페이지)

```bash
# 1) Firefox 162.0.2 Release 체크아웃
git clone --depth 1 --branch FIREFOX_162_0_2_RELEASE \
  https://github.com/mozilla-firefox/firefox.git .engine/firefox

# 2) 서명된 uBlock Origin XPI 다운로드 (선택, 바이너리는 Git 제외)
./scripts/fetch-ublock.sh

# 3) React 시작 페이지 빌드
(cd pages && bun install && bun run build)

# 4) 오버레이 미리 확인 후 적용 (현재 OS에 맞는 mozconfig 자동 선택)
./scripts/apply-overlay.sh --dry-run
./scripts/apply-overlay.sh

# 5) 패치 적용
git -C .engine/firefox apply --3way "$PWD"/patches/*.patch
```

---

## 3. macOS

### 사전 준비
- Apple Silicon(arm64) 권장, RAM 16GB+, 디스크 여유 60GB+
- Xcode 또는 Command Line Tools (`xcode-select --install`)
- Homebrew, Python 3.10+, Bun

### Artifact Build
```bash
cd .engine/firefox
./mach --no-interactive bootstrap --application-choice="Firefox for Desktop Artifact Mode"
./mach build
./mach run
```

### Full Compile Build (배포용)
```bash
cp build/mozconfig.full.macos .engine/firefox/mozconfig
cd .engine/firefox
./mach --no-interactive bootstrap --application-choice="Firefox for Desktop"
./mach build
./mach package   # obj-sherry-macos/dist/sherry-*.mac.dmg 생성
```

- **Intel Mac**: `mozconfig.macos` / `mozconfig.full.macos`의 `--target`을 `x86_64-apple-darwin`으로 변경합니다.
- **코드 서명 / 공증**: 외부 배포 시 Apple Developer ID로 `.app` 서명 및 `notarytool` 공증이 필요합니다.

---

## 4. Windows (x64)

### 사전 준비
- RAM 16GB+, 디스크 여유 80GB+
- [MozillaBuild](https://wiki.mozilla.org/MozillaBuild)
- Visual Studio Build Tools (Desktop development with C++, Windows SDK)
- Bun

### 빌드 (MozillaBuild 셸 기준)
```bash
# 오버레이 적용 시 Windows Git Bash / MozillaBuild에서 mozconfig.windows가 선택됩니다.
./scripts/fetch-ublock.sh
(cd pages && bun install && bun run build)
./scripts/apply-overlay.sh
git -C .engine/firefox apply --3way "$PWD"/patches/*.patch

cd .engine/firefox
# Artifact Build
./mach --no-interactive bootstrap --application-choice="Firefox for Desktop Artifact Mode"
./mach build
./mach run
```

- Full Compile Build로 전환할 때는 `mozconfig.base`에서 `--enable-artifact-builds`를 제거하고 `--with-app-name=sherry`, `--with-distribution-id=app.sherry.browser`를 지정합니다.
- 패키징: `./mach package` (ZIP 아카이브 / 설치 프로그램 생성). Windows용 `.ico`와 `branding.nsi` 문구는 배포 전 추가 교체가 필요합니다.

---

## 5. Linux (x86_64)

### 사전 준비
- RAM 16GB+, 디스크 여유 60GB+
- Git, Python 3.10+, Bun
- GTK3 / Wayland / DBus / Audio 개발 헤더 (아래 `mach bootstrap`이 배포판별로 설치)

### 빌드
```bash
./scripts/fetch-ublock.sh
(cd pages && bun install && bun run build)
./scripts/apply-overlay.sh
git -C .engine/firefox apply --3way "$PWD"/patches/*.patch

cd .engine/firefox
# Artifact Build
./mach --no-interactive bootstrap --application-choice="Firefox for Desktop Artifact Mode"
./mach build
./mach run
```

- Full Compile Build로 전환할 때는 `mozconfig.base`의 `--enable-artifact-builds`를 끄고 `--with-app-name=sherry`로 빌드한 뒤 `./mach package`로 `tar.xz`를 생성합니다.
- Wayland 환경에서는 `build/mozconfig.linux`의 `--enable-default-toolkit=cairo-gtk3-wayland`가 적용됩니다.

---

## 6. 자주 겪는 문제

- **시작 페이지가 검게/빈 화면으로 나옴**: 이전 빌드 캐시가 남은 경우입니다. 프로필의 `startupCache`를 지우거나 `--purgecaches` 옵션으로 실행하세요.
- **Profile Missing 대화상자**: `/tmp` 임시 프로필을 재사용하면 발생합니다. 개발용 고정 격리 프로필(`~/.sherry-dev-profile`)을 사용하세요.
- **아이콘을 바꾼 뒤에도 Dock에 옛 아이콘 표시**: `killall Dock`으로 macOS 아이콘 캐시를 새로고침하세요.
- **패치 재적용 충돌**: `.engine/firefox`에서 변경을 되돌린 뒤(`git checkout -- .`) `apply-overlay.sh`와 `git apply --3way`를 다시 실행하세요.
- **로컬 Tor 모드 연결 실패**: `brew services start tor`(macOS) 또는 시스템 `tor` 데몬이 `127.0.0.1:9050`에서 실행 중인지 확인하세요.
