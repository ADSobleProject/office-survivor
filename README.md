# 오피스 서바이버 (Office Survivor) MVP

회사 생활 하소연을 AI가 2D 픽셀 보스전 스테이지로 바꿔 주는 PWA 게임입니다.
「오피스 서바이버 AI 인수인계 문서」 섹션 2·4의 구조와 소스를 그대로 만들고, 검증 과정에서 발견한 게임 진행 불가 버그 2건만 최소 수정했습니다(아래 '수정 사항').

## 바로 플레이 (백엔드 없이)

- GitHub Pages: <https://adsobleproject.github.io/office-survivor/> (`main` 브랜치 `/docs` 폴더 배포)
- 폴더를 아무 정적 서버로 열어도 됩니다: `python3 -m http.server 8000 --directory docs` → <http://localhost:8000>
- AI 서버가 없으면 `game.js`가 브라우저 내장 **Mock 응답**으로 동작합니다(썰 입력 → 스테이지 생성, 사진 인증 → 즉시 클리어, 다음 스테이지 자동 생성). 이때 화면 왼쪽 아래에 `⚡ 오프라인 데모 (Mock)` 표시가 뜹니다.
- 실제 Gemini 판정을 쓰려면 아래처럼 서버 모드로 실행하세요. 서버가 돌려준 400/500 JSON 에러는 Mock으로 숨기지 않고 화면에 그대로 표시됩니다.

## 요구 사항

- Node.js 18 이상 (서버가 내장 `fetch`로 Gemini REST API를 호출합니다)
- 인터넷 연결 (Phaser 3를 jsDelivr CDN에서 불러옵니다)

## 실행 방법 (로컬 PC)

```bash
cd office-survivor
npm install
npm start
```

브라우저에서 <http://localhost:3000> 접속.

- `.env`가 없으면 자동으로 **Mock 모드**로 동작합니다. 키 없이도 스테이지 생성·현실 인증·다음 스테이지 루프를 전부 테스트할 수 있습니다.
- 실제 AI 모드를 쓰려면 `.env` 파일(PORT, GEMINI_API_KEY)에 발급받은 키를 넣으세요. 모델은 `gemini-2.5-flash`입니다.

## 조작

| 동작 | 키보드 | 모바일 |
| --- | --- | --- |
| 이동 | ← → | ◀ ▶ |
| 점프(2단) | Space / ↑ | 점프 |
| 반박(공격) | Z | 반박 |
| 대시(무적 회피) | X | 대시 |

상단 `📝 내 썰로 스테이지 생성` → 하소연 텍스트로 새 보스전, `📷 현실 인증 (즉시 클리어)` → 미션 사물 사진 인증으로 즉시 클리어, 클리어 후 `▶ STAGE n 자동 생성 및 도전` → 예측된 다음 스테이지.

## 폴더 구조

| 경로 | 설명 |
| --- | --- |
| `server.js` | Express 서버 + Gemini API 2개 엔드포인트(선택). `public/`을 정적 서빙 |
| `public/` | 게임 원본 (`index.html`, `game.js`, `sw.js`, `manifest.json`, `data/stage1.json`, `icons/`) |
| `docs/` | GitHub Pages 배포용 사본 — `public/`과 동일한 내용(상대 경로 `./`만 사용) |

## GitHub Pages 배포

1. 이 폴더를 `main` 브랜치로 푸시합니다.
2. 저장소 **Settings → Pages → Build and deployment**에서 Source `Deploy from a branch`, Branch `main`, Folder `/docs` 선택.
3. 1~2분 뒤 <https://adsobleproject.github.io/office-survivor/> 에서 플레이. HTTPS라서 모바일 카메라 촬영과 홈 화면 설치(PWA)가 동작합니다.

`public/`을 수정한 뒤에는 `cp -a public/. docs/`로 `docs/`를 다시 동기화하세요.

## 수정 사항 (인수인계 문서 원본 대비)

검증 중 원본 코드로는 보스전이 성립하지 않는 문제 2건을 찾아 최소 수정했습니다.

1. `public/game.js` — 보스가 바닥을 통과해 화면 아래로 가라앉아 플레이어 탄이 보스를 맞히지 못했습니다.
   `this.boss.body.setImmovable(true);` 한 줄 제거 (정지한 바닥과 immovable 충돌체는 서로 밀어내지 않아 분리가 일어나지 않음).
2. `public/game.js` — 보스 탄막 텍스트가 중력에 끌려 아래로 떨어져 플레이어에게 닿지 않았습니다.
   `this.bossProjectiles.add(textObj)` 뒤에 `textObj.body.setAllowGravity(false);`가 오도록 순서를 바꿈 (그룹 `add()`가 중력 설정을 덮어씀).

그리고 정적 호스팅(GitHub Pages) 대비로 다음을 추가했습니다.

3. `public/game.js` — `postApi()` 추가: `/api/generate-stage`, `/api/verify-photo` 응답이 HTML 404/405/501이거나 네트워크 예외면 브라우저 Mock(`buildMockStage`, `buildMockPhotoResult`)으로 처리. 실제 서버의 400/500 JSON 에러는 그대로 표시.
4. `public/index.html` — `#offline-badge`(Mock 동작 표시) 추가, 좁은 가로 화면에서 상단 버튼 축소.
5. `public/manifest.json` — 외부 placeholder 아이콘 대신 `icons/icon-192.png`, `icons/icon-512.png` 사용, `scope` 추가.
6. `public/sw.js` — 캐시 버전 `v2`, 새 버전 활성화 시 옛 캐시 삭제, GET만 캐시.
7. `docs/` — 위 내용을 포함한 `public/` 사본.

## 배포 메모

- Render / Railway / Fly.io 등 Node 웹 서비스로 배포: Build `npm install`, Start `npm start`, 환경 변수 `GEMINI_API_KEY`. `PORT`는 플랫폼이 주는 값을 그대로 사용합니다.
- GitHub Pages는 정적 호스팅이라 AI 판정 없이 Mock으로 동작합니다. 실제 AI를 쓰려면 Node 서버를 따로 띄우고 `game.js`의 API 경로를 그 주소로 바꿔야 합니다.
- 모바일 카메라 촬영과 PWA 홈 화면 설치는 HTTPS에서만 동작합니다.
- `.env`는 절대 커밋하지 마세요(`.gitignore`에 포함되어 있습니다).
