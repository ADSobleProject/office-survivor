# v8 「열린 하루」 설계 — 시간이 자원인 팀장의 하루

> 이 문서는 엔진(game.js)·콘텐츠(content-open.js)·아트(art-extra.js)가 함께 지키는 **계약서**다.
> v7까지: 6구역을 왼→오 순서대로만 진행(`state.step` 잠금). v8: **잠금 없음, 시계가 자원**.

## 1. 핵심 루프

- 하루 = **09:00 ~ 18:00 근무** (+ 선택 야근 ~21:00). 시간 단위는 **자정부터의 분**(정수). 09:00 = 540, 18:00 = 1080, 21:00 = 1260.
- 시간이 흐르는 경우는 두 가지뿐:
  1. **걷기**: 60px 걸을 때마다 1분 (월드 3,000px 끝→끝 ≈ 50분). 되돌아가는 것도 가능하지만 공짜는 아니다.
  2. **행동**: 구역에서 행동을 고르면 그 행동의 `cost`(분)만큼 흐른다.
- 어느 구역이든 언제든 들어갈 수 있다. 구역에서 Space/행동 → **행동 메뉴**가 뜬다:
  - ❗ **스토리 사건**(그 구역의 오늘 사건, 시간 창 안일 때) — 기존 content.js의 3지선다 사건 그대로
  - **구역 행동** 여러 개 (직접 일하기, 맡기기, 커피, 회의 연장, 외근 출발 …)
  - 그냥 지나가기
- 화면 상단에 **업무 보드**(오늘의 업무 2~4개, 진척도 바·마감 시각)가 있다. 업무를 **내가 직접** 하거나 **팀원에게 맡기거나**(시간이 흐르면 팀원이 진척, 팀원 컨디션이 속도를 좌우) **외근**으로 처리한다.
- 마감 시각이 지나면 업무는 **완료 또는 실패**로 확정되고 효과가 적용된다.
- 18:00이 되면(또는 엘리베이터에서 17:30 이후) **퇴근 / 야근** 선택. 야근은 1시간 단위, 멘탈을 깎고 업무를 더 할 수 있다(21:00 강제 종료).

## 2. 스토리 사건(beat) — 기존 콘텐츠 재사용

- 각 일차의 기존 사건 5개(`DAYS[i].zones.myDesk/teamA/pantry/meeting/teamB`)는 그대로 쓰되 **순서 강제 없음**, 대신 **시간 창**이 있다.
  - `{ from, until }`: 이 시간 사이에 그 구역에 가면 ❗ 사건이 열린다.
  - `{ at, grace }`: 정해진 시각 사건(예: 14:00 부대표 회의). `at`이 되면 알림, `at+grace`까지 못 가면 **놓침**.
- 시간 창이 지나도록 안 가면 **놓친 사건**: `missed` 효과(스탯·팀원 컨디션·플래그) 적용 + 알림. 사건 선택지는 그날 영영 못 고른다.
- 미니액션(`0:teamA` 오탈자, `1:meeting` 타이밍)은 그 사건을 끝냈을 때 그대로 뜬다.
- 엘리베이터 사건(`elevator.lines`)은 퇴근할 때 결산 직전에 보여준다.

## 3. 데이터 계약 — `public/content-open.js`

`window.OFFICE_OPEN` 하나를 정의한다. content.js 다음, game.js 전에 로드된다. **없어도 게임은 동작**해야 한다(엔진 기본값).

```js
window.OFFICE_OPEN = {
  // 매일 공통으로 쓰는 구역 행동
  ZONE_ACTIONS: {
    myDesk:  [Action, ...],
    teamA:   [Action, ...],   // 이 주임(lee) 자리
    pantry:  [Action, ...],   // 김 주임(kim)이 자주 있는 탕비실
    meeting: [Action, ...],
    teamB:   [Action, ...],   // 박 대리(park) · 복도
    elevator:[Action, ...]    // 외근 출발은 엔진이 자동 추가(아래 OUTSIDE)
  },
  DAYS: [OpenDay, OpenDay, OpenDay],   // 1·2·3일차 (content.js DAYS와 같은 순서)
  OUTSIDE: { [destId]: Destination },  // 외근 목적지
  ENDINGS_EXTRA: [Ending, ...],        // 행동 기반 엔딩 (엔진이 우선순위에 끼워 넣음)
  CUSTOM_DAY: OpenDay                  // 「내 썰로 하루」용 기본 업무·시간 창 (선택)
};
```

### Action (구역 행동)

```js
{
  id: 'deskFocus',            // 고유 id (영문)
  label: '집중해서 직접 처리',  // 메뉴 라벨 18자 이내
  desc: '한 줄 설명',          // 30자 이내 (메뉴 회색 글씨)
  cost: 45,                   // 걸리는 분 (15~120)
  effects: [m, t, r],         // ★ 최종값(스케일 없음) — 보통 −6 ~ +6
  crew: { lee: +6 },          // 팀원 컨디션 변화 (선택)
  work: 'pick' | taskId,      // 업무 진척 대상: 'pick'이면 미완료 업무 중 고르게 함
  progress: 35,               // 진척 % (work가 있을 때)
  delegate: 'lee',            // 이 팀원에게 업무를 맡김(업무 고르기 → owner 변경)
  coach: 'lee',               // 맡긴 업무 속도 +50% (그날 그 팀원에게)
  buff: 'caffeine', photo: true, // 사진 인증 행동 (기존 카페인 방어막과 동일)
  once: true,                 // 하루 한 번
  when: s => boolean,         // 노출 조건 (s = 아래 Snapshot)
  flag: 'x',                  // 행동 후 세울 플래그
  result: '결과 한두 줄'        // 행동 후 토스트/결과 문구
}
```

### OpenDay

```js
{
  tasks: [{
    id: 'banner',
    title: '현수막 시안 확정',      // 16자 이내
    deadline: 1020,                // 분 (17:00)
    work: 100,                     // 필요 진척 (보통 100)
    owner: 'me',                   // 시작 담당: 'me' | 'lee' | 'kim' | 'park'
    rate: 0.6,                     // 팀원이 맡았을 때 분당 기본 진척(컨디션 70 기준). me는 자동 진척 없음
    outside: 'printer',            // (선택) 외근으로만/외근으로 크게 진척되는 업무면 목적지 id
    onDone: [m, t, r],             // 마감 전 완료 효과 (최종값)
    onMiss: [m, t, r],             // 마감 실패 효과
    crewDone: { lee: +5 }, crewMiss: { lee: -6 },
    doneFlag: 'bannerDone', missFlag: 'bannerMissed',
    note: '보드에 보일 한 줄 힌트',
    when: s => boolean             // (선택) 이 업무가 이날 생기는 조건 — 전날 선택 반영용
  }],
  beats: {                          // 스토리 사건 시간 창 (content.js DAYS[i].zones의 키)
    myDesk:  { from: 540, until: 600 },
    teamA:   { from: 570, until: 900 },
    pantry:  { from: 690, until: 840 },
    meeting: { at: 840, grace: 30 },
    teamB:   { from: 900, until: 1050 }
  },
  missed: {                         // 사건을 놓쳤을 때
    teamA: { effects: [0, -4, 0], crew: { lee: -8 }, flag: 'missedLeeD1', text: '이 주임은 결국 혼자 판단했다.' }
  },
  pings: [{ at: 660, icon: '💬', from: '박 대리', text: '...' }],  // 시각 알림 (돌발 카톡)
  outside: ['store', 'printer'],    // 그날 갈 수 있는 외근 목적지
  intro: '아침 첫 토스트 한 줄'
}
```

### Destination (외근)

```js
{
  name: '가맹점 매장',
  travel: 40,                       // 편도 이동 분 (왕복은 엔진이 2배)
  scene: 'store' | 'printer' | 'venue',   // art-extra.js가 그릴 배경
  byDay: [Event, Event, Event]      // 일차별 사건 (null이면 그날 그 목적지 없음)
}
```

Event는 **기존 content.js 사건과 같은 모양**: `{ npc, speaker, lines, choices, variants }`. 외근 사건 선택지는 `mk(label, [m,t,r], opt)`(content.js와 같은 0.7 스케일 헬퍼를 content-open.js 안에 같이 정의)로 만들고, 선택지 opt에 `cost`(현장에서 더 쓰는 분, 기본 60), `work: taskId`, `progress`, `crew`를 쓸 수 있다.

### Snapshot (조건 함수 인자 `s`)

```js
{ flags, mental, team, trust, caffeine, day: 'd1'|'d2'|'d3', dayIndex: 0..2,
  clock, crew: {lee, kim, park},
  counters: { outside, delegated, overtimeMin, tasksDone, tasksMissed, beatsMissed, coffee },
  tasks: { [taskId]: { progress, owner, done, missed } } }
```

### Ending (ENDINGS_EXTRA)

기존 ENDINGS와 같은 모양(`id, emoji, title, color, lines[], tip, condition(s)`). 엔진은 `[oneTeam, teamLoss, soloHero, ...ENDINGS_EXTRA, execAce, realist, grower, survivor]` 순서로 판정한다. 도감 칸 수는 자동으로 늘어난다.

## 4. 엔진 규칙 (game.js)

- 팀원 진척: 맡긴 업무는 시간이 Δ분 흐를 때 `rate × Δ × (컨디션/70) × (코칭 ? 1.5 : 1)`만큼 오른다. 컨디션 40 미만이면 0.5배.
- 업무 마감 처리 시점: 시계가 마감을 넘는 순간. 진척 ≥ work면 완료(onDone), 아니면 실패(onMiss).
- 완료는 마감 전에도 즉시 확정(진척이 100%가 되는 순간 onDone).
- 스탯 효과는 기존 `applyStats`(상한 곡선 포함)를 쓴다. 조기 엔딩(스탯 0)은 그대로.
- 저장 키는 그대로 `office-survivor.v4.save`, `v:4` 유지. 새 필드(`clock, tasks, beats, counters, outsideAt`)는 없으면 기본값으로 채운다.
- `window.__officeGame` 유지 + `clock()`, `tasks()`, `doAction(zoneId, actionId, taskId)`, `skipTo(minute)` 추가(자동 테스트용).

## 5. 아트 계약 — `public/art-extra.js`

`window.OFFICE_ART` 하나를 정의한다. **없어도 게임은 동작**(엔진 기본 그림).

```js
window.OFFICE_ART = {
  drawPerson(c, sx, groundY, o),   // 기존 drawPerson과 같은 옵션 + o.mood('happy'|'ok'|'tired'|'crisis'), o.role
  drawStreet(c, view, scene, t, hour)  // 외근 배경 전체를 그린다 (scene: 'store'|'printer'|'venue')
};
```

기존 drawPerson 옵션: `{dir, walk, moving, scale, suit, suitDark, pants, skin, hair, hairStyle:'long'|'short', tie, bag, phase}`. 좌표계: 논리 세로 540, 바닥 y=470, `c`는 이미 dpr·scale 변환된 컨텍스트.

## 6. 공개 저장소 원칙 (변함 없음)

실제 회사명·브랜드명·동료 실명·실제 지점명 금지. 앱·제품은 일반명사로(예: "동네 커뮤니티 앱", "테이블오더", "지도 플레이스").

## 7. 리뷰 반영 규칙 (v8 확정)

- 팀원 진척 = rate × 컨디션 배수 × 코칭(1.5) × 적성(task.fit[팀원], 기본 1) ÷ (그 팀원의 미완료 업무 수)^0.7. 업무 2개 이상 맡은 팀원은 30분마다 컨디션 -1.
- 같은 행동은 하루 두 번째부터 효과 절반(once 행동 제외).
- Action에 assist: 'lee' 를 쓰면 그 팀원의 업무에 진척만 보탠다(담당은 그대로).
- 마감 시 90% 이상이면 마감 직전 완료로 친다. 18:00 이후 마감(오늘 중) 업무는 퇴근 때 판정하며, 일찍 퇴근해도 팀원 업무는 18:00까지 진척한 뒤 판정.
- 업무 결과의 crewDone/crewMiss는 그 업무를 실제로 맡은 팀원에게만 적용.
- 야근 1시간마다 밤사이 멘탈 회복 -3. 밤사이 기본 회복은 +9.
- 결산 화면에 시간 영수증(직접 처리·팀·사건·외근·보고·휴식·걷기) + 한 줄 회고.
