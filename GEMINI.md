# 받아첩(STT) 프로젝트 개발 규칙

이 파일은 Antigravity 에이전트가 이 프로젝트에서 작업할 때 항상 자동으로 읽고 따르는 규칙입니다.

## 1. HTML · JS 동시 수정 및 PWA 캐시 방어
- HTML(`index.html`)에서 요소 ID를 추가·삭제·변경할 때는 캐시된 이전 JS와 엇갈려도 런타임 오류가 나지 않도록 DOM 요소(`el.*`) 접근 전 null 체크를 확인한다.
- 정적 파일(`index.html`, `js/`, `css/`) 수정 시 `sw.js` 캐시 정책과 `version.json` 빌드 번호(`Sync-ShellVersion`)가 함께 갱신되는지 확인한다.
- `fetchBuildVersion()` 실패 시 이전 빌드로 되돌아가 업데이트 배너가 반복 표시되지 않도록 방어한다.
- `checkForUpdates()` 에서 `buildIncreased` 가 참일 때는 `isLocalDev` 여부와 무관하게 프로덕션에서도 업데이트 배너를 띄운다.

## 2. OS · 브라우저별 분기 검증
- `beforeinstallprompt` 등 브라우저 이벤트는 삼성 인터넷(`SamsungBrowser`)·인앱 브라우저 등에서도 발생할 수 있으므로, Chrome 전용 안내/배너는 반드시 User-Agent 분기로 검증한다.
- iOS Safari(가상 키보드 `visualViewport`, `onend` 재시작 금지 등)와 안드로이드 Chrome(음성 명령 중간 치환 등)의 차이를 확인하고 수정한다.

## 3. 데이터 보존 · 클라우드 동기화 원칙
- 사용자가 직접 삭제 버튼을 눌러 삭제한 항목(`deletedNoteIds`) 외에는, 로그인/동기화/올리기/내려받기 과정에서 기존 로컬 또는 서버 데이터를 덮어써서 유실시키지 않는다(비파괴 추가·병합 원칙).
- 최초 접속자에게는 샘플/더미 데이터를 자동으로 넣지 않는다.

## 4. 수정 후 필수 검증
- JS 파일 수정 후 `node --check` 로 문법 오류 여부를 확인하고, 변경 파일과 영향 범위를 명확히 보고한다.
