# 빌드 설정 (`build/`)

OS별 mozconfig 모음입니다. `scripts/apply-overlay.sh`가 현재 OS용
Artifact mozconfig를 체크아웃의 `mozconfig`로 복사하고, Full 빌드에서는
`mozconfig.full.<os>`를 직접 복사해 덮어씁니다. 전체 빌드 절차는
[루트 README](../README.md#빌드-가이드-macos--windows--linux)를 참고하세요.

## 파일 구성

| 파일 | 용도 |
| :--- | :--- |
| `mozconfig.base` | Artifact 빌드 공통 설정. 실행 파일 이름을 `firefox`로 고정하고 `--enable-artifact-builds`를 켭니다 |
| `mozconfig.macos` / `.linux` / `.windows` | Artifact 빌드 OS별 타깃. `mozconfig.base`를 포함합니다 |
| `mozconfig.full.macos` / `.full.linux` / `.full.windows` | Full 컴파일(배포용) 빌드. 독립 파일이라 공통 옵션을 각자 들고 있습니다 |

Full mozconfig가 `mozconfig.base`를 포함하지 않는 이유는 Artifact 전용
옵션(실행 파일 이름 고정, `--enable-artifact-builds`)과 충돌하기
때문입니다. 공통 옵션을 바꿀 때는 `mozconfig.base`와 세 개의
`mozconfig.full.*`를 함께 고쳐 동기화를 유지하세요.

## Artifact 빌드와 Full 빌드의 차이

| 항목 | Artifact 빌드 | Full 빌드 |
| :--- | :--- | :--- |
| 실행 파일 이름 | `firefox` (Mozilla 사전 빌드 바이너리를 그대로 씀) | `sherry` |
| 번들 ID (macOS) | Sherry 전용 ID가 아님 | `app.sherry.browser` |
| 프로필 폴더 (macOS) | 개발용 프로필 지정 필요 | `~/Library/Application Support/Sherry` |
| 용도 | UI/크롬 빠른 개발 (`./mach run`) | 배포 패키지(`.dmg`/`.zip`/`.tar.xz`) |

즉 README에 적힌 실행 파일 `sherry`와 번들 ID `app.sherry.browser`는
**macOS Full 빌드에서만** 성립합니다. 번들 ID는 Full mozconfig의
`--with-distribution-id=app.sherry`(접두사)에
`branding/sherry/configure.sh`의 `MOZ_MACBUNDLE_ID=browser`가 붙어
완성됩니다. Artifact 빌드는 사전 빌드된 `dist/bin/firefox`를 쓰므로
이름을 바꿀 수 없습니다.

## macOS 아키텍처 (Intel 주의)

- 기본 타깃은 Apple Silicon(`aarch64-apple-darwin`)입니다. CI의
  `macos-15` 러너도 arm64만 빌드합니다.
- Intel Mac용 Artifact 빌드는 `mozconfig.macos`의 주석대로
  `--target=x86_64-apple-darwin`로 바꿔야 합니다.
- `mozconfig.full.macos`는 aarch64로 고정돼 있습니다. Intel용 Full
  빌드는 타깃을 직접 수정해야 하며, 검증된 경로는 아닙니다.
- 최소 macOS 버전은 Full 빌드에서 `13.0`(`--enable-macos-target=13.0`)입니다.

## 주의

- `apply-overlay.sh`를 다시 실행하면 `mozconfig`가 Artifact용으로
  덮어써집니다. Full 빌드 전에는 `mozconfig.full.<os>`를 다시 복사하세요.
- 업데이터와 크래시 리포터는 모든 구성에서 꺼져 있습니다
  (`--disable-updater`, `--disable-crashreporter`).
