# 광고 차단 번들 (uBlock Origin)

Sherry의 광고·추적 차단은 두 단계입니다.

1. **내장 ETP Strict** — 핑거프린팅 보호, 소셜 트래커 차단, URL 쿼리
   스트리핑. `patches/0003-default-etp-strict.patch`와 브랜딩 pref로
   새 프로필 기본값이 됩니다.
2. **uBlock Origin XPI 번들** — Mozilla가 서명한 XPI를 그대로 동봉해
   정책(`force_installed`)으로 강제 설치합니다.

## XPI를 내려받는 방법

XPI 바이너리는 Git에 커밋하지 않습니다(`third_party/extensions/*.xpi`는
`.gitignore` 대상). 빌드 전에 받아 두세요.

```bash
bash scripts/fetch-ublock.sh            # 고정된(pinned) 버전, SHA-256 검증
bash scripts/fetch-ublock.sh --latest   # AMO 최신 버전 (해시 고정 불가, 아래 참고)
bash scripts/fetch-ublock.sh --dry-run  # 다운로드 없이 대상만 표시
```

- 기본값은 스크립트에 고정된 버전·URL·SHA-256입니다. 해시가 다르면
  설치하지 않고 중단합니다.
- `--latest`는 addons.mozilla.org가 지금 제공하는 최신 XPI를 받습니다.
  미리 해시를 고정할 수 없으므로, 대신 확장 ID(`uBlock0@raymondhill.net`)
  일치, ZIP 무결성, 서명 매니페스트 다이제스트 체인
  (`mozilla.sf` → `manifest.mf` → 각 파일의 SHA-256)이 온전한지, 고정
  버전보다 오래된 버전으로 내려가지 않는지를 검사하고, 받은 파일의
  SHA-256을 출력합니다. 리다이렉트는 https를 유지하며
  `addons.mozilla.org`로 돌아와야 합니다. CI에서는
  `SHERRY_ALLOW_UNPINNED_UBLOCK=1`을 명시하지 않으면 실행을 거부합니다.
  Mozilla 인증서 체인 자체의 검증은 Gecko가 설치 시점에 수행합니다.
  다운로드에는 시간·크기 상한이 걸려 있습니다.
- `bash scripts/fetch-ublock.sh --verify-file PATH`는 다운로드 없이 이미
  받은 XPI에 위 구조 검사를 다시 실행합니다. `apply-overlay.sh`가
  번들 전에 이를 호출하므로, `third_party/`에서 손상·교체된 XPI는
  빌드에 들어가지 않습니다.
- XPI를 수정하면 서명이 깨집니다. 절대 고쳐서 다시 묶지 마세요.

## 빌드에 들어가는 경로

1. `scripts/fetch-ublock.sh`가 `third_party/extensions/uBlock0@raymondhill.net.xpi`에 저장합니다.
2. `scripts/apply-overlay.sh`가 이를 체크아웃의
   `browser/branding/sherry/distribution/extensions/`로 복사합니다.
   XPI가 없으면 경고를 내고, `policies.json`의 `install_url`로 첫 실행 때
   고정 버전을 내려받는 폴백이 동작합니다(네트워크 필요).
3. `branding/sherry/distribution/policies.json`의 `ExtensionSettings`가
   `force_installed`로 강제 설치를 지시합니다.
4. `patches/0010-package-distribution.patch`가 `mach package` 산출물에
   `distribution/`(정책 + XPI)이 포함되게 합니다. 업스트림은 Mozilla
   자체 빌드에서만 이를 패키징하기 때문입니다.

`force_installed` 정책 때문에 설정 화면에 "조직에서 관리하는 브라우저"
문구가 표시될 수 있습니다. 이를 없애려면 `policies.json` 파일을 손으로
지우지 마세요. `branding/sherry/moz.build`가 그 파일을 무조건 패키징
목록에 넣으므로 빌드가 실패합니다. 대신 오버레이를
`bash scripts/apply-overlay.sh --without-policies`로 적용하세요.
`policies.json`이 복사 대상에서 빠지고, 체크아웃의 `moz.build`에서 그
항목이 제거되며, 이전 실행이 복사해 둔 `policies.json`도 매니페스트
기준으로 정리됩니다. 편집됐거나 수동으로 둔 파일은 지우지 않고 경고를
내므로, 그때는 직접 제거해야 합니다.

주의: `--without-policies`에서는 uBlock Origin이 강제 설치되지 않고,
`distribution/extensions/`의 번들 XPI만으로는 자동 설치되지 않습니다.
첫 실행 때 고정 버전을 내려받는 폴백도 함께 사라지므로, 사용자는
addons.mozilla.org에서 uBlock Origin을 직접 설치해야 합니다. 광고
차단이 기본으로 동작해야 하는 배포에서는 기본값(정책 포함)을 쓰세요.

## 고정 버전 올리기

세 곳을 같은 버전으로 맞춰야 합니다.

1. `scripts/fetch-ublock.sh`의 `version`, `url`(AMO 파일 ID 포함), `sha256`
   — `--latest` 실행이 출력하는 버전과 SHA-256을 복사하고, URL은 AMO의
   해당 버전 다운로드 주소로 바꾸세요.
2. `branding/sherry/distribution/policies.json`의 `install_url`
   — 위와 같은 URL이어야 첫 실행 폴백이 같은 버전을 받습니다.
3. 이 문서와 README에 버전이 적혀 있으면 함께 갱신하세요.

## 라이선스

uBlock Origin은 **GPL-3.0**입니다. XPI를 동봉해 외부에 배포하면 해당
버전의 소스 제공과 라이선스 고지가 필요합니다. Sherry 저장소 자체의
MIT 라이선스와 별개입니다.
