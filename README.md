# PWA 공통 템플릿 (`pwa-template`)

여러 PWA를 만들 때 **이 폴더를 복사**해서 시작하세요. 포켓노트(`se`)와 같은 구조입니다.

- 매니페스트 + 서비스 워커 + 오프라인 페이지
- `serve.cmd` 로컬 서버 (빌드 번호 자동 증가)
- GitHub Pages 워크플로 포함

## 새 앱 만들기 (가장 쉬운 방법)

`uxpwa` 폴더에서 **`scaffold-new-pwa.cmd`** 를 실행하고, 폴더 이름과 앱 이름을 입력하세요.

또는 수동 복사:

1. **`pwa-template`만** 복사 (`se`/`first` 복사 금지 — 예전 설정·git 섞임)
2. 복사본에 **`.git` 폴더가 있으면 통째로 삭제** (안 지우면 `git push`가 남의 GitHub로 갈 수 있음)
3. `pwa.config.json` 수정 (이름, 설명, `cachePrefix` 등)
3. **`apply-config.cmd`** 실행 → manifest / sw.config / HTML 메타 동기화
4. `serve.cmd` → 포트는 `uxpwa/dev-ports.json` 참고 (템플릿 기본 `5173`)

## `pwa.config.json` (한곳에서 설정)

| 필드 | 설명 |
|------|------|
| `name` / `shortName` | 앱 표시 이름 |
| `description` | 설명 (manifest + meta) |
| `cachePrefix` | 서비스 워커 캐시 이름 접두사 (앱마다 **다르게**) |
| `themeColor` / `backgroundColor` | 테마 색 (기본 `#E9EDF0`, 야외 가독성용 밝은 테마) |
| `slug` | 참고용 식별자 (폴더·GitHub 이름과 맞추면 편함) |

`cachePrefix`를 바꾼 뒤에는 반드시 **`apply-config.cmd`** 를 다시 실행하세요.

## 코드를 넣는 위치

- **UI**: `index.html` 의 `<main id="app">` … 또는 새 HTML/CSS
- **로직**: `js/app.js` 의 `initApp()`
- **캐시에 넣을 정적 파일**: `sw.js` 의 `APP_SHELL` 배열에 경로 추가
- **아이콘**: `icons/` (192, 512, maskable 512)

## GitHub

앱 **폴더마다 저장소 1개** (템플릿·`uxpwa` 루트와 git을 섞지 않음).

1. `gh-login.cmd` (최초 1회)
2. 새 프로젝트 폴더: `git init` → 첫 커밋 (또는 `scaffold-new-pwa.cmd`가 자동 처리)
3. `create-github-repo.cmd` → **새** 저장소 이름 입력 (기존 `se`/`pwa1` repo 와 별개)
4. 이후 `deploy-github.cmd`

**충돌 줄이기:** `cachePrefix`는 앱마다 다르게 · GitHub repo 이름 = 폴더 이름에 맞추기 · `git remote -v` 로 push 대상 확인 후 `create-github-repo.cmd`.

Pages는 저장소 **Settings → Pages → Source: GitHub Actions** 입니다.

## 기본 화면 스타일

- 바깥 배경 `#E9EDF0`, 카드/패널 흰색, 글자 `#000` (포켓노트 `se`와 동일)
- **이 폴더는 GitHub에 올리지 않습니다.** 복사본만 각자 `git init` 후 배포하세요.

## 이 템플릿 폴더는

**그대로 복사용 원본**입니다. 여기서 직접 앱을 개발하지 말고, 복사본에서 작업하는 것을 권장합니다.