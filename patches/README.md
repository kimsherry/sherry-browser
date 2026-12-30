# 패치 시리즈 (`patches/`)

모든 패치는 Firefox Release `FIREFOX_162_0_2_RELEASE` 기준으로 작성됐으며,
파일 이름의 번호 순서(`0001` → `0015`)대로 적용해야 합니다. 일부 파일
(예: `browser/base/jar.mn`)은 여러 패치가 차례로 수정하므로 순서를 바꾸거나
일부만 적용하면 이후 패치가 적용되지 않을 수 있습니다. 각 패치의 설명은
[루트 README의 패치 시리즈 표](../README.md#패치-시리즈-patches)를 참고하세요.

## 적용 순서

패치는 오버레이(`branding/`, `chrome/`, `pages/dist/`, uBlock XPI, mozconfig)를
먼저 복사한 체크아웃에 적용합니다. `0015`처럼 오버레이가 넣은 파일을
패키징 목록에 등록하는 패치가 있기 때문입니다.

```bash
# 1) Firefox 162.0.2 Release 체크아웃
git clone --depth 1 --branch FIREFOX_162_0_2_RELEASE \
  https://github.com/mozilla-firefox/firefox.git .engine/firefox

# 2) 시작 페이지 빌드 후 오버레이 적용
(cd pages && bun install && bun run build)
bash scripts/apply-overlay.sh .engine/firefox

# 3) 패치 적용 (번호 순서)
git -C .engine/firefox apply --3way "$PWD"/patches/*.patch
```

## 적용 전 검사

```bash
bash scripts/check-patches.sh .engine/firefox
```

`check-patches.sh`는 대상 트리를 변경하지 않습니다. 임시 git 인덱스에
시리즈 전체를 순서대로 `git apply --cached`로 적용해 보고, 이미 전부
적용된 트리인지도 역순으로 확인합니다. 일반 `git apply`(plain)는 빌드 때
쓰는 `--3way`보다 엄격하므로, 여기서 실패하면 체크아웃이 패치 기준에서
벗어났다는 신호로 보고 패치를 새로고침해야 합니다.

## `--3way`와 얕은 클론 주의

`--3way`는 패치가 깨끗이 적용되지 않을 때만 `index` 줄이 가리키는
pre-image blob으로 3-way 병합을 시도합니다. 그런데 시리즈 중간 상태의
blob(예: `0001` 적용 후, `0010` 적용 전의 `jar.mn`)은 업스트림 저장소에
없으므로, `--depth 1` 클론은 물론 전체 클론에도 그 blob이 없습니다.
즉 `--3way`는 이 시리즈에서는 사실상 폴백이 되지 못하며, 패치가 깨끗이
적용되는지가 기준입니다. CI(`.github/workflows/build.yml`)는 패치마다
`--3way`를 먼저 시도하고, 실패하면 plain `git apply`로 다시 시도해
"blob 없음" 오류로 빌드 전체가 죽지 않게 합니다. plain 적용마저 실패하면
그 패치에서 빌드가 중단됩니다.

## 패치 형식과 새로고침

- `0001`~`0014`는 `diff --git` 헤더와 `index <pre>..<post> 100644` 줄을
  포함한 `git diff` 형식입니다.
- `0015`는 `diff --git` 헤더만 있고 `index` 줄이 없는 plain diff 형식입니다.
  `index` 줄의 blob 해시는 시리즈를 순서대로 적용한 중간 트리에서만
  계산할 수 있어, 업스트림 체크아웃 없이는 정확히 재생성할 수 없습니다.
  해시를 지어 넣으면 `--3way`가 잘못된 blob을 찾게 되므로 넣지 않습니다.
  plain diff도 `git apply`와 `check-patches.sh`에서는 동일하게 동작합니다.
- 패치를 새로고침할 때는 기준 태그 체크아웃에 이전 패치까지 적용한
  상태에서 변경을 만들고 `git diff`로 뽑아, 헤더 형식을 유지하세요.
  새로고침 후에는 반드시 `scripts/check-patches.sh`로 전체 시리즈가
  순서대로 적용되는지 확인하세요.

## `jar.mn` 패치의 index 줄

`browser/base/jar.mn`을 수정하는 패치들(0001·0002·0005·0007·0008·0009·0010·0014)은
`index` 줄을 의도적으로 생략했습니다. 일부 패치(0005·0014)의 pre-image 해시가
앞 패치의 post-image와 이어지지 않아 해시 체인이 끊겨 있었고, 업스트림 전체
파일 없이 올바른 해시를 다시 계산할 수 없기 때문입니다. 이 파일은 plain
`git apply`의 문맥 매칭이 기준이며, `--3way` 폴백은 이 파일에 한해 동작하지
않을 수 있습니다. 패치를 새로고침할 때는 실제 체크아웃에서 시리즈를 순서대로
적용하며 `index` 줄을 다시 생성하세요.
