/* ============================================================================
 * 오피스 서바이버 v7 — 팀장 시점 · 3일 연속 스토리 + 연출/미니액션/도감
 *   (v5 BYOK Gemini · v6 모델 자동 폴백 · v7 정리 릴리스: 버전 표기·사진 보상 문구·캐시 꼬임 방지)
 *
 *   전투 없음. 넓은 사무실을 좌우로 걸어 다니며 6개 구역(내 자리 → 팀원 자리 A →
 *   탕비실 → 회의실 → 복도·자판기 → 엘리베이터)의 사건을 만난다. 주인공은
 *   외식 프랜차이즈 본사 마케팅 팀장. 위(부대표)와 아래(팀원), 외부(매장·인플루언서)
 *   사이에서 선택으로 '내 멘탈 · 팀워크 · 임원 신뢰'를 움직이고 1일차 → 2일차 →
 *   3일차가 이어진다. 2·3일차 사건은 1일차 선택의 결과로 달라진다.
 *
 *   v4 추가: Web Audio 신디사이저 효과음(외부 파일 0) / 팀원 3인 실시간 컨디션 /
 *   10초 미니액션 2종(오탈자 검수 · 보고 타이밍) / 플로팅 스탯·화면 흔들림·
 *   콘페티 / 돌발 카톡·메일 카드 / 엔딩 도감(localStorage) / 팀워크 상한 밸런싱.
 *
 *   현실 인증(컵 사진)은 스킵 치트가 아니라 회의실 히든 선택지를 여는
 *   '카페인 방어막' 버프이며, 진행 상태는 localStorage에 저장된다.
 *
 *   렌더링: Canvas 2D (외부 라이브러리 없음 → 오프라인/PWA에서도 그대로 동작)
 *   UI    : HUD·대화·선택지·모달은 HTML/CSS (모바일 844×390에서 겹침 없음)
 * ==========================================================================*/
(function () {
  'use strict';

  const C = window.OFFICE_CONTENT;
  const ZONES = C.ZONES;                 // 6개 구역 (앞 5개가 이벤트, 마지막이 결산)
  const DAYS = C.DAYS;                   // 1~3일차
  const ENDINGS = C.ENDINGS;             // 3일차 최종 멀티 엔딩
  const EARLY = C.EARLY;                 // 스탯 0 조기 엔딩
  const WORLD_WIDTH = C.WORLD_WIDTH;     // 3000px
  const GROUND_Y = 470;                  // 바닥(발) y
  const DESIGN_H = 540;                  // 논리 세로 기준
  const WALK_SPEED = 195;
  const RUN_SPEED = 340;
  const START = C.START;
  const ELEVATOR_INDEX = ZONES.length - 1;
  const EVENT_KEYS = ZONES.slice(0, ELEVATOR_INDEX).map((z) => z.id);
  const SAVE_KEY = 'office-survivor.v4.save';
  const SAVE_KEY_OLD = 'office-survivor.v3.save';
  const COL_KEY = 'office-survivor.v4.collection';
  const STAT_KEYS = ['mental', 'team', 'trust'];

  /* 팀워크가 2일차 중반에 100에 붙던 v3 문제를 잡는 상한 곡선.
     일정 수치를 넘으면 같은 선택의 이득이 깎인다 → 사흘 내내 오르내림. */
  const CAPS = {
    mental: [[72, 0.6]],
    team: [[62, 0.55], [76, 0.3]],
    trust: [[78, 0.6]]
  };

  /* 10초 미니액션이 삽입되는 지점 (일차:구역) */
  const MINI_AT = { '0:teamA': 'proof', '1:meeting': 'gauge' };
  const OPEN_MSG = {
    myDesk: '내 자리에서 하루를 연다',
    teamA: '팀원 자리, 오늘의 배분',
    pantry: '탕비실, 5분의 여유',
    meeting: '회의실, 윗선의 시간',
    teamB: '복도, 현장에서 온 소식',
    elevator: '엘리베이터 앞에서 하루를 정리하자'
  };

  // 기존 v2 구역 아트를 새 월드 좌표로 옮기는 오프셋
  const ART_DX = { myDesk: 0, teamA: 400, pantry: 460, meeting: 330, teamB: 250, elevator: 350 };

  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const $ = (id) => document.getElementById(id);

  /* ==========================================================================
   * 0-1. 사운드 — Web Audio 신디사이저 (오디오 파일 0개)
   *   첫 사용자 터치/키 입력에서 unlock + resume. 음소거는 localStorage에 저장.
   * ========================================================================*/
  const SND = (function () {
    const MUTE_KEY = 'office-survivor.v4.muted';
    let ctx = null, master = null, noiseBuf = null, unlocked = false;
    let muted = false;
    try { muted = localStorage.getItem(MUTE_KEY) === '1'; } catch (e) {}

    function ac() {
      if (ctx) return ctx;
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      try {
        ctx = new AC();
        master = ctx.createGain();
        master.gain.value = 0.2;
        master.connect(ctx.destination);
      } catch (e) { ctx = null; }
      return ctx;
    }
    function ok() { return unlocked && !muted && !!ac() && ctx.state !== 'closed'; }

    function tone(freq, dur, o) {
      if (!ok()) return;
      o = o || {};
      try {
        const c = ctx, t = c.currentTime + (o.delay || 0);
        const osc = c.createOscillator();
        const g = c.createGain();
        osc.type = o.type || 'sine';
        osc.frequency.setValueAtTime(freq, t);
        if (o.to) osc.frequency.exponentialRampToValueAtTime(Math.max(30, o.to), t + dur);
        const vol = o.vol == null ? 0.5 : o.vol;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(vol, t + Math.min(0.02, dur * 0.35));
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        osc.connect(g); g.connect(master);
        osc.start(t); osc.stop(t + dur + 0.03);
      } catch (e) {}
    }
    function noise(dur, o) {
      if (!ok()) return;
      o = o || {};
      try {
        const c = ctx;
        if (!noiseBuf) {
          const len = Math.floor(c.sampleRate * 0.4);
          noiseBuf = c.createBuffer(1, len, c.sampleRate);
          const d = noiseBuf.getChannelData(0);
          for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
        }
        const t = c.currentTime + (o.delay || 0);
        const src = c.createBufferSource();
        src.buffer = noiseBuf;
        const f = c.createBiquadFilter();
        f.type = o.type || 'bandpass';
        f.frequency.value = o.freq || 900;
        f.Q.value = o.q || 1;
        const g = c.createGain();
        g.gain.setValueAtTime(o.vol == null ? 0.12 : o.vol, t);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        src.connect(f); f.connect(g); g.connect(master);
        src.start(t); src.stop(t + dur + 0.02);
      } catch (e) {}
    }

    const api = {
      unlock() {
        unlocked = true;
        const c = ac();
        if (c && c.state === 'suspended') { try { c.resume(); } catch (e) {} }
      },
      isMuted: () => muted,
      setMuted(v) {
        muted = !!v;
        try { localStorage.setItem(MUTE_KEY, muted ? '1' : '0'); } catch (e) {}
        if (!muted) api.unlock();
      },
      click() { tone(680, 0.055, { type: 'square', vol: 0.13 }); },
      step(run) { noise(0.06, { vol: run ? 0.075 : 0.045, freq: run ? 760 : 560, q: 1.6 }); },
      ping() { tone(988, 0.1, { vol: 0.3 }); tone(1319, 0.17, { vol: 0.26, delay: 0.085 }); },
      mail() { tone(880, 0.09, { type: 'triangle', vol: 0.24 }); tone(660, 0.14, { type: 'triangle', vol: 0.2, delay: 0.1 }); },
      coffee() { noise(0.42, { vol: 0.1, freq: 1100, q: 2 }); tone(220, 0.5, { to: 560, vol: 0.22 }); },
      up() { [523, 659, 784].forEach((f, i) => tone(f, 0.11, { type: 'triangle', vol: 0.24, delay: i * 0.055 })); },
      down() { [392, 311, 247].forEach((f, i) => tone(f, 0.15, { type: 'triangle', vol: 0.22, delay: i * 0.07 })); },
      good() { tone(784, 0.09, { type: 'triangle', vol: 0.26 }); tone(1046, 0.15, { type: 'triangle', vol: 0.28, delay: 0.08 }); },
      bad() { tone(233, 0.16, { type: 'sawtooth', vol: 0.16 }); tone(155, 0.22, { type: 'sawtooth', vol: 0.14, delay: 0.11 }); },
      tick() { tone(1180, 0.03, { type: 'square', vol: 0.08 }); },
      crisis() { for (let i = 0; i < 3; i++) tone(178, 0.11, { type: 'square', vol: 0.15, delay: i * 0.17 }); },
      fanfare() {
        const seq = [[523, 0], [659, 0.12], [784, 0.24], [1046, 0.38]];
        seq.forEach((s) => tone(s[0], 0.4, { type: 'triangle', vol: 0.22, delay: s[1] }));
        tone(392, 0.85, { type: 'sine', vol: 0.16, delay: 0.38 });
      }
    };
    return api;
  })();

  /* ==========================================================================
   * 0-2. FX — 플로팅 스탯 · 화면 흔들림 · 엔딩 콘페티
   * ========================================================================*/
  const FX = {
    floaters: [],
    shakeT: 0, shakeDur: 0, shakeMag: 0,
    confetti: [], fxOn: false,
    addFloat(worldX, y, text, color, big) {
      FX.floaters.push({ x: worldX, y: y, text: text, color: color, life: 0, max: big ? 1.5 : 1.15, big: !!big });
      if (FX.floaters.length > 14) FX.floaters.shift();
    },
    shake(mag, dur) {
      FX.shakeMag = Math.max(FX.shakeMag, mag);
      FX.shakeDur = Math.max(FX.shakeT, dur);
      FX.shakeT = Math.max(FX.shakeT, dur);
    },
    update(dt) {
      for (let i = FX.floaters.length - 1; i >= 0; i--) {
        const f = FX.floaters[i];
        f.life += dt;
        if (f.life >= f.max) FX.floaters.splice(i, 1);
      }
      if (FX.shakeT > 0) {
        FX.shakeT = Math.max(0, FX.shakeT - dt);
        if (FX.shakeT === 0) FX.shakeMag = 0;
      }
      for (let i = FX.confetti.length - 1; i >= 0; i--) {
        const p = FX.confetti[i];
        p.vy += 520 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.rot += p.vr * dt;
        p.life += dt;
        if (p.y > view.h + 40 || p.life > 6) FX.confetti.splice(i, 1);
      }
    },
    offset() {
      if (FX.shakeT <= 0 || !FX.shakeMag) return { x: 0, y: 0 };
      const k = FX.shakeT / (FX.shakeDur || 1);
      const m = FX.shakeMag * k;
      return { x: Math.sin(tNow * 90) * m, y: Math.cos(tNow * 71) * m * 0.7 };
    }
  };

  const FX_COLORS = ['#ffd166', '#6cf3a4', '#7cc4ff', '#ff9db3', '#c9a0ff', '#fff3b0'];
  function confettiBurst(count) {
    const n = count || 110;
    for (let i = 0; i < n; i++) {
      FX.confetti.push({
        x: view.w * (0.1 + Math.random() * 0.8),
        y: -20 - Math.random() * view.h * 0.5,
        vx: (Math.random() - 0.5) * 150,
        vy: 40 + Math.random() * 130,
        w: 5 + Math.random() * 7,
        h: 3 + Math.random() * 5,
        rot: Math.random() * Math.PI,
        vr: (Math.random() - 0.5) * 11,
        color: FX_COLORS[i % FX_COLORS.length],
        life: Math.random() * 0.5
      });
    }
    const fx = $('fx');
    if (fx) { fx.classList.add('on'); FX.fxOn = true; }
  }

  /* ==========================================================================
   * 0. 상태
   * ========================================================================*/
  const state = {
    dayIndex: 0,
    day: DAYS[0],
    stats: { mental: START.mental, team: START.team, trust: START.trust },
    step: 0,               // 0..4 = 진행할 이벤트, 5 = 엘리베이터 결산
    caffeine: false,
    phase: 'intro',        // intro | explore | dialogue | photo | story | daysum | ending
    displayHour: 9,        // 화면에 보이는 시각(부드럽게 이동)
    hourTarget: 9,
    flags: {},
    log: [],               // { day, zone, label } — 3일 누적
    dayLog: [],            // 오늘 하루 선택 로그
    dayStart: { mental: START.mental, team: START.team, trust: START.trust },
    endingId: null,
    early: null,
    isCustom: false,
    pendingSave: null,
    crew: Object.assign({}, C.CREW_START),
    miniDone: {},
    lastMini: null,
    /* v8 열린 하루 */
    clock: 540,            // 자정부터의 분 (09:00 = 540)
    tasks: [],             // 오늘의 업무 { id, title, deadline, work, owner, rate, progress, done, missed, def }
    beats: {},             // 스토리 사건 상태 { zoneId: 'pending' | 'done' | 'missed' }
    used: {},              // 하루 한 번 행동 사용 기록
    coached: {},           // 오늘 코칭한 팀원
    fired: {},             // 오늘 이미 띄운 알림
    counters: { outside: 0, delegated: 0, overtimeMin: 0, tasksDone: 0, tasksMissed: 0, beatsMissed: 0, coffee: 0 },
    outside: null,         // 외근 중인 목적지 id
    leaving: false,        // 퇴근 처리 중
    leavePrompted: false,  // 18:00 퇴근/야근 안내를 띄웠는지
    walkAcc: 0,            // 걸은 거리(px) → 60px마다 1분
    usedCount: {},         // 오늘 행동별 사용 횟수 (두 번째부터 효과 절반)
    minLog: {},            // 오늘 시간 영수증 { walk, work, team, story, outside, rest, admin, idle }
    otToday: 0             // 오늘 야근 분
  };

  const player = { x: 300, dir: 1, walk: 0, moving: false, running: false, hold: 0 };
  const camera = { x: 0 };
  const view = { w: 960, h: DESIGN_H, scale: 1, dpr: 1 };
  const keys = { left: false, right: false, run: false };

  /* ==========================================================================
   * 1. 캔버스 / 화면 크기
   * ========================================================================*/
  const canvas = $('game');
  const ctx = canvas.getContext('2d');

  function resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = window.innerWidth;
    const h = window.innerHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';
    view.dpr = dpr;
    view.scale = h / DESIGN_H;          // 세로를 540 논리 단위로 고정
    view.oy = 0;
    /* v9: 세로 화면에서는 너무 확대되지 않게 가로 최소 폭을 지키고, 남는 위아래는 벽·바닥으로 채운다 */
    const MIN_VIEW_W = 620;
    if (w / view.scale < MIN_VIEW_W) {
      view.scale = Math.max(w / MIN_VIEW_W, 0.45);
      const hudH = ($('hud') && $('hud').getBoundingClientRect().height) || 90;
      const spare = h - DESIGN_H * view.scale;
      view.oy = Math.max(0, Math.min(spare, hudH + (spare - hudH) * 0.38)) / view.scale;   // 논리 단위
    }
    view.w = w / view.scale;            // 화면 비율에 따라 보이는 가로 폭이 달라진다
    view.h = DESIGN_H;
    syncHudHeight();
    const fx = $('fx');
    if (fx) {
      fx.width = Math.round(w * dpr);
      fx.height = Math.round(h * dpr);
      fx.style.width = w + 'px';
      fx.style.height = h + 'px';
    }
  }

  /* HUD 높이를 CSS 변수로 내려 힌트·토스트가 겹치지 않게 한다 */
  function syncHudHeight() {
    const hud = $('hud');
    if (!hud) return;
    const h = Math.round(hud.getBoundingClientRect().height) + 4;
    document.documentElement.style.setProperty('--hud-h', h + 'px');
  }
  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', () => setTimeout(resize, 120));
  resize();

  /* ==========================================================================
   * 2. DOM
   * ========================================================================*/
  const ui = {
    time: $('hud-time'),
    dayFull: $('hud-day-full'),
    dayShort: $('hud-day-short'),
    bars: { mental: $('bar-mental'), team: $('bar-team'), trust: $('bar-trust') },
    vals: { mental: $('val-mental'), team: $('val-team'), trust: $('val-trust') },
    buff: $('buff-chip'),
    toast: $('toast'),
    pads: $('pads'),
    action: $('btn-action'),
    hint: $('hint'),
    dialogue: $('dialogue'),
    dlgSpeaker: $('dlg-speaker'),
    dlgTag: $('dlg-tag'),
    dlgText: $('dlg-text'),
    dlgChoices: $('dlg-choices'),
    dlgActions: $('dlg-actions'),
    intro: $('intro'),
    storyModal: $('story-modal'),
    storyText: $('story-text'),
    storyStatus: $('story-status'),
    photoModal: $('photo-modal'),
    photoStatus: $('photo-status'),
    photoPreview: $('photo-preview'),
    cameraInput: $('camera-input'),
    ending: $('ending'),
    endEmoji: $('end-emoji'),
    endTitle: $('end-title'),
    endSub: $('end-sub'),
    endLines: $('end-lines'),
    endStats: $('end-stats'),
    endTeam: $('end-team'),
    endLog: $('end-log'),
    endTip: $('end-tip'),
    daysum: $('daysum'),
    dsBadge: $('ds-badge'),
    dsTitle: $('ds-title'),
    dsSub: $('ds-sub'),
    dsLog: $('ds-log'),
    dsStats: $('ds-stats'),
    dsNight: $('ds-night'),
    dsComment: $('ds-comment'),
    dsNext: $('btn-nextday'),
    dsCrew: $('ds-crew'),
    soundBtn: $('btn-sound'),
    introSound: $('btn-intro-sound'),
    colBtn: $('btn-col'),
    hudColCount: $('hud-col-count'),
    introCol: $('btn-intro-col'),
    introColCount: $('intro-col-count'),
    endCol: $('btn-end-col'),
    kToast: $('ktoast'),
    ktIcon: $('kt-icon'),
    ktFrom: $('kt-from'),
    ktText: $('kt-text'),
    mini: $('mini'),
    miniTitle: $('mini-title'),
    miniTimer: $('mini-timer'),
    miniFill: $('mini-fill'),
    miniDesc: $('mini-desc'),
    miniRounds: $('mini-rounds'),
    miniCards: $('mini-cards'),
    miniGauge: $('mini-gauge'),
    miniTap: $('mini-tap'),
    miniStatus: $('mini-status'),
    mgZone: $('mg-zone'),
    mgMarker: $('mg-marker'),
    collection: $('collection'),
    colCount: $('col-count'),
    colGrid: $('col-grid')
  };

  function setPadsVisible(v) {
    ui.pads.classList.toggle('off', !v);
    document.body.classList.toggle('dlg-open', !v);   // v9: 메뉴·대화 중엔 작은 화면에서 할 일 카드를 접는다
  }

  /* ==========================================================================
   * 3. HUD
   * ========================================================================*/
  function fmtHour(h) {
    const total = Math.round(h * 60);
    const hh = String(Math.floor(total / 60) % 24).padStart(2, '0');
    const mm = String(total % 60).padStart(2, '0');
    return hh + ':' + mm;
  }

  function refreshHud() {
    ui.time.textContent = fmtHour(state.displayHour);
    if (ui.dayFull) ui.dayFull.textContent = state.day.badge + (state.day.weekday && state.day.weekday !== state.day.badge ? ' · ' + state.day.weekday : '');
    if (ui.dayShort) ui.dayShort.textContent = state.isCustom ? '썰' : 'D' + (state.dayIndex + 1);
    for (const k of STAT_KEYS) {
      const v = Math.round(state.stats[k]);
      ui.bars[k].style.width = clamp(v, 0, 100) + '%';
      ui.vals[k].textContent = v;
    }
    ui.buff.classList.toggle('hidden', !state.caffeine);
    renderCrew(false);
  }

  /* ---------------- 팀원 3인 컨디션 ---------------- */
  const CREW = C.CREW_META;
  function crewLevel(v) { return v >= 70 ? 'ok' : v >= 40 ? 'mid' : 'bad'; }
  function crewWord(v) { return v >= 70 ? '양호' : v >= 40 ? '지침' : '위기'; }

  function renderCrew(bumpId) {
    for (const m of CREW) {
      const el = document.querySelector('.tm[data-who="' + m.id + '"]');
      if (!el) continue;
      const v = Math.round(state.crew[m.id]);
      const lv = crewLevel(v);
      el.dataset.lv = lv;
      const bar = el.querySelector('.tm-bar > i');
      bar.style.width = clamp(v, 0, 100) + '%';
      bar.style.background = lv === 'ok' ? '#46d67d' : lv === 'mid' ? '#ffb454' : '#ff6b8a';
      el.querySelector('.tm-state').textContent = crewWord(v);
      el.title = m.name + ' · ' + m.role + ' · 컨디션 ' + v;
      if (bumpId === m.id) {
        el.classList.remove('bump');
        void el.offsetWidth;
        el.classList.add('bump');
        setTimeout(() => el.classList.remove('bump'), 480);
      }
    }
  }

  /* 팀원 컨디션 가산은 상한과 가까울수록 더디게 (양호가 쉽게 포화되지 않도록) */
  function crewAdd(id, d) {
    if (!d) return;
    let v = d;
    if (d > 0) {
      const cur = state.crew[id];
      if (cur >= 94) v = d * 0.25;
      else if (cur >= 84) v = d * 0.5;
    }
    state.crew[id] = clamp(state.crew[id] + v, 0, 100);
  }

  /* 플래그 하나로 팀원 컨디션을 움직인다 */
  function applyMoodFlag(name) {
    const mood = C.MOOD_BY_FLAG[name];
    if (!mood) return;
    for (const id in mood) crewAdd(id, mood[id]);
  }

  /* 팀워크가 크게 움직인 선택은 세 사람 모두에게 스며든다 */
  function diffuseTeam(teamD) {
    if (!teamD || Math.abs(teamD) < 5) return;
    const bump = teamD > 0 ? 2 : -3;
    for (const m of CREW) crewAdd(m.id, bump);
  }

  function crewCrisisCheck() {
    for (const m of CREW) {
      const v = Math.round(state.crew[m.id]);
      if (v < 32 && !state.flags['crisis_' + m.id]) {
        state.flags['crisis_' + m.id] = true;
        SND.crisis();
        toast('💦 ' + m.name + ' 컨디션 위기 — ' + m.role + ' 쪽을 한 번 봐주자', 3000);
      }
    }
  }

  function setFlag(name, statDiff) {
    if (name) {
      state.flags[name] = true;
      applyMoodFlag(name);
    }
    diffuseTeam(statDiff && statDiff.team);
    crewCrisisCheck();
    renderCrew();
  }

  /* 선택지 힌트 — 상한 곡선을 반영한 실제 예상 증감을 보여준다 */
  function hintFor(ch) {
    const parts = [];
    for (const k of STAT_KEYS) {
      const raw = Number(ch.effects && ch.effects[k]) || 0;
      if (!raw) continue;
      let d = projectDelta(k, raw);
      const cur = Math.round(state.stats[k]);
      if (d > 0) d = Math.min(d, Math.max(0, 100 - cur));
      else if (d < 0) d = Math.max(d, -cur);
      if (!d) continue;
      parts.push(statLabel(k) + ' ' + (d > 0 ? '+' : '') + d);
    }
    return parts.join(' · ') || '변화 없음';
  }

  function crewRowsHtml() {
    return CREW.map((m) => {
      const v = Math.round(state.crew[m.id]);
      const lv = crewLevel(v);
      const color = lv === 'ok' ? '#46d67d' : lv === 'mid' ? '#ffb454' : '#ff6b8a';
      return '<div class="et-row crew-line"><b>' + m.name + '</b>' +
        '<span class="cb"><i style="width:' + clamp(v, 0, 100) + '%;background:' + color + '"></i></span>' +
        '<span class="cs" style="color:' + color + '">' + crewWord(v) + '</span></div>';
    }).join('');
  }

  /* ---------------- 사운드 토글 ---------------- */
  function syncSoundBtn() {
    const m = SND.isMuted();
    if (ui.soundBtn) {
      ui.soundBtn.textContent = m ? '🔇' : '🔊';
      ui.soundBtn.classList.toggle('off', m);
      ui.soundBtn.setAttribute('aria-pressed', m ? 'true' : 'false');
      ui.soundBtn.setAttribute('aria-label', m ? '소리 켜기' : '소리 끄기');
    }
    if (ui.introSound) {
      ui.introSound.textContent = m ? '🔇 효과음 꺼짐' : '🔊 효과음';
      ui.introSound.classList.toggle('off', m);
    }
  }
  function toggleSound() {
    SND.setMuted(!SND.isMuted());
    syncSoundBtn();
    if (!SND.isMuted()) SND.good();
    toast(SND.isMuted() ? '🔇 효과음 꺼짐 — 언제든 🔊로 다시 켜요' : '🔊 효과음 켜짐', 1600);
  }
  if (ui.soundBtn) {
    syncSoundBtn();
    ui.soundBtn.addEventListener('click', toggleSound);
  }
  if (ui.introSound) ui.introSound.addEventListener('click', toggleSound);

  let toastTimer = null;
  function toast(text, ms) {
    ui.toast.textContent = text;
    ui.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => ui.toast.classList.remove('show'), ms || 2200);
  }

  /* 스탯 변화 팝업 (HUD 위로 떠오르는 +14) */
  function pulseStat(key, diff) {
    if (!diff) return;
    const statEl = document.querySelector('.stat[data-stat="' + key + '"]');
    if (!statEl) return;
    const b = document.createElement('span');
    b.textContent = (diff > 0 ? '+' : '') + diff;
    b.style.cssText =
      'position:absolute;font-size:11px;font-weight:900;pointer-events:none;' +
      'color:' + (diff > 0 ? '#7df3ae' : '#ff9db3') + ';' +
      'left:50%;top:6px;transform:translateX(-50%);transition:all .9s ease;opacity:1;';
    statEl.style.position = 'relative';
    statEl.appendChild(b);
    requestAnimationFrame(() => {
      b.style.top = '-2px';
      b.style.opacity = '0';
    });
    setTimeout(() => b.remove(), 900);
  }

  function applyStats(effects, silent) {
    const diffs = {};
    for (const k of STAT_KEYS) {
      const raw = Number(effects && effects[k]) || 0;
      if (!raw) continue;
      const d = projectDelta(k, raw);
      if (!d) continue;
      const before = state.stats[k];
      state.stats[k] = clamp(before + d, 0, 100);
      diffs[k] = Math.round(state.stats[k] - before);
    }
    refreshHud();
    if (!silent) {
      let up = 0, down = 0;
      for (const k in diffs) {
        pulseStat(k, diffs[k]);
        if (diffs[k] > 0) up += diffs[k]; else down -= diffs[k];
        floatStat(k, diffs[k]);
      }
      if (down > 0 && up === 0) SND.down();
      else if (up > 0 && down === 0) SND.up();
      if (down >= 9 || up >= 12) FX.shake(7, 0.34);
      else if (down >= 5) FX.shake(3.5, 0.22);
    }
    return diffs;
  }

  /* 상한 곡선: 같은 선택도 팀워크가 높을수록 이득이 깎인다 */
  function projectDelta(key, raw) {
    if (!raw) return 0;
    if (raw <= 0) return raw;
    let f = 1;
    const caps = CAPS[key] || [];
    for (let i = 0; i < caps.length; i++) {
      if (state.stats[key] >= caps[i][0]) f = caps[i][1];
    }
    return Math.round(raw * f);
  }

  function statLabel(k) { return k === 'mental' ? '멘탈' : k === 'team' ? '팀워크' : '신뢰'; }

  /* 캐릭터 머리 위로 둥실 뜨는 스탯 팝업 */
  function floatStat(key, diff) {
    if (!diff) return;
    const big = Math.abs(diff) >= 8;
    FX.addFloat(player.x + (Math.random() * 26 - 13), GROUND_Y - 96, statLabel(key) + ' ' + (diff > 0 ? '+' : '') + diff,
      diff > 0 ? '#7df3ae' : '#ff9db3', big);
  }

  /* ==========================================================================
   * 4. 입력
   * ========================================================================*/
  const input = { left: false, right: false };

  function bindHold(id, on, off) {
    const elx = $(id);
    if (!elx) return;
    const down = (e) => { e.preventDefault(); elx.classList.add('active'); on(); };
    const up = (e) => { if (e) e.preventDefault(); elx.classList.remove('active'); off(); };
    elx.addEventListener('pointerdown', down);
    elx.addEventListener('pointerup', up);
    elx.addEventListener('pointerleave', up);
    elx.addEventListener('pointercancel', up);
  }

  bindHold('btn-left', () => { input.left = true; }, () => { input.left = false; });
  bindHold('btn-right', () => { input.right = true; }, () => { input.right = false; });

  /* 첫 제스처에서 오디오 잠금 해제 + 모든 버튼에 클릭음 */
  ['pointerdown', 'keydown', 'touchstart'].forEach((ev) => {
    window.addEventListener(ev, () => SND.unlock(), { passive: true });
  });
  document.addEventListener('click', (e) => {
    const t = e.target && e.target.closest ? e.target.closest('button, .choice, .mini-card-btn') : null;
    if (t) SND.click();
  }, true);

  $('btn-action').addEventListener('click', () => interact());

  window.addEventListener('keydown', (e) => {
    const k = e.key;
    const el = e.target;
    const typing = !!(el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable));
    /* 키 입력·썰 입력 중에는 게임 키를 가로채지 않는다 (스페이스·화살표 포함) */
    if (typing) {
      if (k === 'Escape') {
        if (!$('key-modal').classList.contains('hidden')) closeKeyModal();
        else if (!ui.storyModal.classList.contains('hidden')) closeStory();
      }
      return;
    }
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', ' ', 'Spacebar'].includes(k)) e.preventDefault();

    // 모달이 떠 있으면 게임 입력을 막는다 (사진 인증 중 Space로 대화가 넘어가는 사고 방지)
    const modalOpen = !ui.photoModal.classList.contains('hidden') ||
      !ui.storyModal.classList.contains('hidden') ||
      !$('key-modal').classList.contains('hidden') ||
      !ui.ending.classList.contains('hidden') ||
      !ui.intro.classList.contains('hidden') ||
      mini.open ||
      (ui.collection && !ui.collection.classList.contains('hidden'));
    if (modalOpen) {
      if (k === 'Escape') {
        /* 가장 위에 뜬 창 하나만 닫는다 (키 모달 → 썰 → 도감 → 사진) */
        if (!$('key-modal').classList.contains('hidden')) closeKeyModal();
        else if (!ui.storyModal.classList.contains('hidden')) closeStory();
        else if (ui.collection && !ui.collection.classList.contains('hidden')) closeCollection();
        else if (!ui.photoModal.classList.contains('hidden')) closePhoto(true);
      }
      return;
    }

    if (ui.dialogue.classList.contains('hidden') === false) {
      if (k === ' ' || k === 'Enter') { e.preventDefault(); advanceDialogue(); return; }
      if (k === 'Escape' && (dlg.stage === 'menu' || dlg.stage === 'pick')) {
        /* v8: 행동 메뉴는 ESC로 닫는다(선택 단계에서는 메뉴로 돌아감) */
        if (dlg.stage === 'pick') openZoneMenu(dlg.zoneId); else closeDialogue();
        return;
      }
      if (/^[1-9]$/.test(k)) {
        const btns = ui.dlgChoices.querySelectorAll('.choice');
        const b = btns[Number(k) - 1];
        if (b && !b.disabled) b.click();
        return;
      }
    }

    if (k === 'ArrowLeft' || k === 'a' || k === 'A') keys.left = true;
    if (k === 'ArrowRight' || k === 'd' || k === 'D') keys.right = true;
    if (k === 'Shift') keys.run = true;
    if ((k === ' ' || k === 'e' || k === 'E' || k === 'Enter') && state.phase === 'explore') {
      e.preventDefault();
      interact();
    }
  });

  window.addEventListener('keyup', (e) => {
    const k = e.key;
    if (k === 'ArrowLeft' || k === 'a' || k === 'A') keys.left = false;
    if (k === 'ArrowRight' || k === 'd' || k === 'D') keys.right = false;
    if (k === 'Shift') keys.run = false;
  });
  window.addEventListener('blur', () => { keys.left = keys.right = keys.run = false; input.left = input.right = false; });

  /* ==========================================================================
   * 5. 구역 / 진행 로직
   * ========================================================================*/
  const ZONE_ANCHOR = {
    myDesk: { x: 310, y: 296 },
    teamA: { x: 762, y: 296 },
    pantry: { x: 1210, y: 244 },
    meeting: { x: 1830, y: 176 },
    teamB: { x: 2350, y: 296 },
    elevator: { x: 2760, y: 168 }
  };

  // 팀원 NPC가 서 있는 월드 좌표 (발 기준)
  const NPC_AT = { teamA: 700, pantry: 1210, meeting: 1862, teamB: 2332 };

  function zoneCenter(z) { return z.x + z.w / 2; }
  function zoneIndex(id) { return ZONES.findIndex((z) => z.id === id); }

  function nearZone() {
    for (let i = 0; i < ZONES.length; i++) {
      const z = ZONES[i];
      if (player.x > z.x - 50 && player.x < z.x + z.w + 50) return { zone: z, index: i };
    }
    return null;
  }

  let lastNear = null;
  let lastHint = null;   // v8: 첫 프레임에 HTML 기본 문구를 반드시 덮어쓴다

  /* v8: 순서 잠금 없음 — 어느 구역이든 가서 행동한다. 상단 안내는 '지금 가장 급한 것' 하나 */
  function updateProximity() {
    const n = state.phase === 'explore' ? nearZone() : null;
    ui.action.classList.toggle('ready', !!n);
    const hint = '';   // v9: 떠 있는 힌트 칩 대신 할 일 카드의 '다음' 줄 하나로 안내
    if (hint !== lastHint) {
      lastHint = hint;
      ui.hint.textContent = hint;
      ui.hint.classList.add('hidden');
    }
    renderNext(n);
    lastNear = n;
  }

  function interact() {
    if (state.phase !== 'explore') return;
    const n = nearZone();
    if (!n) {
      toast('가까운 자리로 가서 행동해요 — ' + (urgentHint() || '어디든 좋아요'));
      return;
    }
    openZoneMenu(n.zone.id);
  }

  /* ==========================================================================
   * 5-1. v8 열린 하루 — 시계 · 업무 보드 · 사건 시간 창 · 외근 · 야근
   *   설계: design/v8-open-day.md   데이터: content-open.js (window.OFFICE_OPEN, 없어도 동작)
   * ========================================================================*/
  const OPEN = window.OFFICE_OPEN || {};
  const DAY_START = 540, LEAVE_OK = 1050, WORK_END = 1080, HARD_END = 1260;
  const PX_PER_MIN = 60;          // 60px 걸을 때마다 1분
  const BEAT_COST = 30;           // 스토리 사건 하나에 드는 시간
  const OVERTIME_PROGRESS = 40;   // 야근 1시간 = 업무 진척 +40%
  const DEFAULT_BEATS = {
    myDesk: { from: 540, until: 630 },
    teamA: { from: 570, until: 900 },
    pantry: { from: 660, until: 900 },
    meeting: { at: 840, grace: 30 },
    teamB: { from: 900, until: 1050 }
  };
  const DEFAULT_ACTIONS = {
    myDesk: [
      { id: 'deskWork', label: '직접 처리한다', desc: '업무 하나를 붙잡고 끝낸다', cost: 45, effects: [-3, 0, 1], work: 'pick', progress: 35 },
      { id: 'deskMail', label: '메일·메신저 정리', desc: '밀린 연락부터 처리한다', cost: 20, effects: [-1, 0, 2], once: true }
    ],
    teamA: [{ id: 'leeDelegate', label: '이 주임에게 맡긴다', desc: '기준을 주고 업무를 넘긴다', cost: 15, effects: [0, 2, 0], delegate: 'lee', work: 'pick' }],
    pantry: [{ id: 'coffee', label: '커피 한 잔', desc: '5분이라도 숨을 돌린다', cost: 15, effects: [4, 0, 0] }],
    meeting: [{ id: 'prebrief', label: '윗선에 미리 공유', desc: '진행 상황을 짧게 보고한다', cost: 25, effects: [-1, 0, 3], once: true }],
    teamB: [{ id: 'parkDelegate', label: '박 대리에게 맡긴다', desc: '현장 일을 넘긴다', cost: 15, effects: [0, 2, 0], delegate: 'park', work: 'pick' }],
    elevator: [{ id: 'breath', label: '옥상에서 바람 쐬기', desc: '잠깐 머리를 비운다', cost: 20, effects: [5, 0, -1], once: true }]
  };
  const DEFAULT_DAY = { tasks: [], beats: DEFAULT_BEATS, missed: {}, outside: [] };
  const CREW_NAME = {};
  CREW.forEach((m) => { CREW_NAME[m.id] = m.name; });

  const pad2 = (n) => (n < 10 ? '0' : '') + n;
  /* 받침에 따라 조사 고르기: josa('이 주임','와','과') → '이 주임과' */
  function josa(word, noBatchim, batchim) {
    const ch = String(word).trim().slice(-1).charCodeAt(0);
    if (ch < 0xac00 || ch > 0xd7a3) return word + noBatchim;
    return word + (((ch - 0xac00) % 28) ? batchim : noBatchim);
  }
  function fmtClock(min) { const m = Math.round(min); return pad2(Math.floor(m / 60)) + ':' + pad2(m % 60); }
  function effOf(arr) {
    if (!arr) return {};
    if (!Array.isArray(arr)) return arr;
    return { mental: arr[0] || 0, team: arr[1] || 0, trust: arr[2] || 0 };
  }
  function safeWhen(fn, s) { try { return !!fn(s); } catch (e) { return false; } }

  function openDef() {
    if (state.isCustom) return OPEN.CUSTOM_DAY || DEFAULT_DAY;
    return (OPEN.DAYS && OPEN.DAYS[state.dayIndex]) || DEFAULT_DAY;
  }
  function zoneActions(zoneId) {
    const base = (OPEN.ZONE_ACTIONS && OPEN.ZONE_ACTIONS[zoneId]) || DEFAULT_ACTIONS[zoneId] || [];
    const extra = (openDef().actions && openDef().actions[zoneId]) || [];
    return base.concat(extra);
  }
  function zoneName(zoneId) {
    if (zoneId && zoneId.indexOf('out:') === 0) {
      const d = OPEN.OUTSIDE && OPEN.OUTSIDE[zoneId.slice(4)];
      return d ? '외근 · ' + d.name : '외근';
    }
    const i = zoneIndex(zoneId);
    return i >= 0 ? ZONES[i].name : zoneId;
  }

  /* ---------- 하루 시작 ---------- */
  function initOpenDay() {
    const def = openDef();
    state.clock = DAY_START;
    state.displayHour = state.hourTarget = DAY_START / 60;
    state.used = {};
    state.coached = {};
    state.fired = {};
    state.outside = null;
    state.leaving = false;
    state.leavePrompted = false;
    state.walkAcc = 0;
    state.usedCount = {};
    state.minLog = {};
    state.otToday = 0;
    const s = snapshot();
    state.tasks = (def.tasks || []).filter((t) => !t.when || safeWhen(t.when, s)).map((t) => ({
      id: t.id, title: t.title, deadline: t.deadline || WORK_END, work: t.work || 100,
      owner: t.owner || 'me', rate: t.rate || 0.5, progress: 0, done: false, missed: false, def: t
    }));
    state.beats = {};
    const beats = def.beats || DEFAULT_BEATS;
    Object.keys(beats).forEach((z) => { if (state.day.zones && state.day.zones[z]) state.beats[z] = 'pending'; });
    renderBoard();
  }

  /* ---------- 스토리 사건 시간 창 ---------- */
  function beatWin(zoneId) {
    const b = (openDef().beats || DEFAULT_BEATS)[zoneId];
    if (!b) return null;
    if (b.at != null) return { from: b.at - 30, until: b.at + (b.grace == null ? 30 : b.grace), at: b.at };
    return { from: b.from == null ? DAY_START : b.from, until: b.until == null ? WORK_END : b.until };
  }
  function beatStatus(zoneId) {
    const st = state.beats[zoneId];
    if (!st) return 'none';
    if (st !== 'pending') return st;
    const w = beatWin(zoneId);
    if (!w) return 'none';
    if (state.clock < w.from) return 'upcoming';
    if (state.clock > w.until) return 'missed';
    return 'open';
  }

  /* ---------- 업무 ---------- */
  function crewSpeed(id) {
    const v = state.crew[id] || 0;
    return (v / 70) * (v < 40 ? 0.5 : 1) * (state.coached[id] ? 1.5 : 1);
  }
  /* 한 사람에게 몰아주면 느려진다: 맡은 미완료 업무 수^0.7 로 나눔 · 업무별 적성(def.fit) 배수 */
  function crewLoad(id) { return openTasks(id).length || 1; }
  function taskRate(t) {
    if (t.owner === 'me') return 0;
    const fit = (t.def.fit && t.def.fit[t.owner]) || 1;
    return t.rate * crewSpeed(t.owner) * fit / Math.pow(crewLoad(t.owner), 0.7);
  }
  /* 지금 속도로 마감 때 몇 %가 될지 (보드·선택 화면의 예상치) */
  function forecastPct(t) {
    const until = Math.max(0, Math.min(t.deadline, WORK_END) - state.clock);
    return Math.min(100, Math.round((t.progress + taskRate(t) * until) / t.work * 100));
  }
  function openTasks(filterOwner) {
    return state.tasks.filter((t) => !t.done && !t.missed && (!filterOwner || t.owner === filterOwner));
  }
  function addProgress(t, amount) {
    if (!t || t.done || t.missed) return;
    t.progress = Math.min(t.work, t.progress + amount);
    if (t.progress >= t.work) completeTask(t);
  }
  function crewApply(map) {
    if (!map) return;
    for (const id in map) crewAdd(id, map[id]);
    crewCrisisCheck();
    renderCrew();
  }
  /* 업무 결과의 팀원 컨디션 변화는 그 업무를 실제로 맡은 사람에게만 */
  function ownerOnly(map, owner) {
    if (!map || owner === 'me' || map[owner] == null) return null;
    const o = {};
    o[owner] = map[owner];
    return o;
  }
  function completeTask(t, close) {
    if (t.done || t.missed) return;
    t.done = true;
    t.progress = t.work;
    state.counters.tasksDone++;
    const diffs = applyStats(effOf(t.def.onDone));
    crewApply(ownerOnly(t.def.crewDone, t.owner));
    setFlag(t.def.doneFlag || null, diffs);
    state.dayLog.push({ day: state.dayIndex + 1, dayBadge: state.day.badge, zone: '업무', label: '✅ ' + t.title + ' 완료' });
    toast('✅ ' + t.title + (close ? ' — 마감 직전에 겨우 맞췄다' : ' — 완료') + ' (' + fmtClock(state.clock) + ')', 2400);
    SND.good();
    renderBoard();
  }
  function missTask(t, why) {
    if (t.done || t.missed) return;
    t.missed = true;
    state.counters.tasksMissed++;
    const diffs = applyStats(effOf(t.def.onMiss || [-3, -2, -4]));
    crewApply(ownerOnly(t.def.crewMiss, t.owner));
    setFlag(t.def.missFlag || null, diffs);
    state.dayLog.push({ day: state.dayIndex + 1, dayBadge: state.day.badge, zone: '업무', label: '❌ ' + t.title + ' — ' + (why || '마감을 놓쳤다') });
    toast('❌ ' + t.title + ' — ' + (why || '마감을 놓쳤다'), 2800);
    SND.bad();
    renderBoard();
  }

  /* ---------- 놓친 사건 ---------- */
  function missBeat(zoneId) {
    if (state.beats[zoneId] !== 'pending') return;
    state.beats[zoneId] = 'missed';
    state.counters.beatsMissed++;
    const m = (openDef().missed || {})[zoneId] || { effects: [0, -2, -2], text: '그 자리의 일은 결국 나 없이 흘러갔다.' };
    const diffs = applyStats(effOf(m.effects));
    crewApply(m.crew);
    setFlag(m.flag || null, diffs);
    state.dayLog.push({ day: state.dayIndex + 1, dayBadge: state.day.badge, zone: zoneName(zoneId), label: '⏳ 놓침 — ' + (m.text || '시간 안에 가지 못했다') });
    toast('⏳ ' + zoneName(zoneId) + ' — ' + (m.text || '놓쳤다'), 3000);
    state.early = state.early || earlyCheck();
  }

  /* ---------- 시계 ---------- */
  function tickMinute() {
    state.clock++;
    const now = state.clock;
    // 팀원에게 맡긴 업무가 시간과 함께 진척된다
    for (const t of state.tasks) {
      if (t.done || t.missed) continue;
      if (t.owner !== 'me') addProgress(t, taskRate(t));
      if (!t.done && t.deadline >= WORK_END && now === WORK_END - 30) toast('⏰ 30분 뒤 퇴근 시간 — ' + t.title + ' ' + Math.round(t.progress / t.work * 100) + '%', 2400);
      if (!t.done && t.deadline < WORK_END) {
        if (now === t.deadline - 30) toast('⏰ 30분 뒤 마감 — ' + t.title + ' (' + Math.round(t.progress / t.work * 100) + '%)', 2400);
        if (now >= t.deadline) {
          if (t.progress >= t.work * 0.9) { t.progress = t.work; completeTask(t, true); }   // 90%↑면 마감 직전에 겨우 맞춘다
          else missTask(t);
        }
      }
    }
    // 업무를 두 개 이상 떠안은 팀원은 30분마다 조금씩 지친다
    if (now % 30 === 0) {
      CREW.forEach((m) => { if (openTasks(m.id).length >= 2) crewAdd(m.id, -1); });
      renderCrew();
    }
    // 사건 시간 창
    for (const z in state.beats) {
      if (state.beats[z] !== 'pending') continue;
      const w = beatWin(z);
      if (!w) continue;
      if (w.at != null) {
        if (now === w.at - 10 && !state.fired['pre' + z]) { state.fired['pre' + z] = 1; toast('⏰ 10분 뒤 ' + zoneName(z) + ' — ' + fmtClock(w.at), 2600); }
        if (now === w.at && !state.fired['at' + z]) {
          state.fired['at' + z] = 1;
          showPing({ icon: '📅', from: zoneName(z), text: fmtClock(w.at) + ' 시작합니다. 지금 와 주세요.' });
        }
      } else if (now === w.from && w.from > DAY_START && !state.fired['open' + z]) {
        state.fired['open' + z] = 1;
        const legacy = !openDef().pings && (C.PING[state.dayIndex] || {})[z];
        if (legacy) showPing(legacy);
        else toast('❗ ' + zoneName(z) + '에 일이 생겼다', 2200);
      }
      if (now > w.until) missBeat(z);
    }
    // 시각 알림 (돌발 카톡·메일)
    (openDef().pings || []).forEach((p, i) => {
      if (p.at === now && !state.fired['p' + i]) { state.fired['p' + i] = 1; showPing(p); }
    });
  }

  function advanceClock(mins, cat) {
    const n = Math.max(0, Math.round(mins || 0));
    if (n) state.minLog[cat || 'idle'] = (state.minLog[cat || 'idle'] || 0) + Math.min(n, Math.max(0, HARD_END - state.clock));
    for (let i = 0; i < n; i++) {
      if (state.phase === 'ending' || state.clock >= HARD_END) break;
      tickMinute();
    }
    state.hourTarget = state.clock / 60;
    renderBoard();
    if (!state.early) state.early = earlyCheck();
  }

  /* 행동·이동이 끝난 뒤: 조기 엔딩 / 18:00 퇴근 안내 */
  function afterTick() {
    if (state.phase === 'ending') return;
    if (state.early) { showEnding(true); return; }
    if (state.phase === 'explore' && !state.leaving && state.clock >= WORK_END && !state.leavePrompted) {
      state.leavePrompted = true;
      openLeave(true);
    }
  }

  /* 지금 가장 급한 것 한 줄 */
  function urgentItem() {
    const items = [];
    for (const z in state.beats) {
      const st = beatStatus(z);
      const w = beatWin(z);
      if (st === 'open') items.push({ t: w.until, zone: z, text: '❗ ' + zoneName(z) + (w.at != null ? ' (' + fmtClock(w.at) + ')' : ' · ' + fmtClock(w.until) + '까지') });
      else if (st === 'upcoming' && w.at != null && w.at - state.clock <= 60) items.push({ t: w.at, zone: z, text: '⏰ ' + fmtClock(w.at) + ' ' + zoneName(z) });
    }
    openTasks().forEach((t) => {
      const mine = t.owner === 'me';
      items.push({ t: t.deadline + 5, zone: mine ? 'myDesk' : null, text: '📋 ' + t.title + ' ' + Math.round(t.progress / t.work * 100) + '% · ' + (t.deadline >= WORK_END ? '오늘 중' : fmtClock(t.deadline)) + (mine ? '' : ' (' + CREW_NAME[t.owner] + ')') });
    });
    if (state.clock >= LEAVE_OK) items.push({ t: WORK_END + 1, zone: 'elevator', text: '🛗 엘리베이터에서 퇴근할 수 있어요' });
    items.sort((a, b) => a.t - b.t);
    return items[0] || null;
  }
  function urgentHint() { const it = urgentItem(); return it ? it.text : ''; }

  /* v9: 그 구역이 어느 쪽에 있는지 (◀ 걸어서 3분 / 여기!) */
  function zoneDir(zoneId) {
    const z = ZONES.find((q) => q.id === zoneId);
    if (!z) return '';
    if (player.x > z.x - 50 && player.x < z.x + z.w + 50) return '여기!';
    const d = zoneCenter(z) - player.x;
    const mins = Math.max(1, Math.round(Math.abs(d) / PX_PER_MIN));
    return (d < 0 ? '◀ ' : '') + mins + '분' + (d > 0 ? ' ▶' : '');
  }

  /* v9: 할 일 카드 맨 위 '다음 할 일' 한 줄 */
  let lastNext = null;
  function renderNext(near) {
    const el = $('board-next');
    if (!el) return;
    let html;
    if (state.phase !== 'explore') html = lastNext || '';
    else if (near) {
      const open = beatStatus(near.zone.id) === 'open';
      html = '<span class="nx-tag' + (open ? ' hot' : '') + '">' + (open ? '❗ 지금' : '도착') + '</span><span class="nx-text">' + zoneName(near.zone.id) +
        (open ? ' — 이야기가 기다려요' : '') + '</span><span class="nx-dir">행동 버튼 👆</span>';
    } else {
      const it = urgentItem();
      html = it ? '<span class="nx-tag">다음</span><span class="nx-text">' + it.text + '</span>' + (it.zone ? '<span class="nx-dir">' + zoneDir(it.zone) + '</span>' : '')
        : '<span class="nx-text">오늘 할 일을 다 챙겼어요 🎉</span>';
    }
    if (html !== lastNext) { lastNext = html; el.innerHTML = html; }
  }

  /* ---------- 업무 보드 (HUD) ---------- */
  function renderBoard() {
    const el = $('board');
    if (!el) return;
    const list = $('board-list');
    const done = state.tasks.filter((t) => t.done).length;
    $('board-count').textContent = done + '/' + state.tasks.length;
    const warnN = state.tasks.filter((t) => !t.done && !t.missed && t.deadline < WORK_END && t.deadline - state.clock <= 60).length;
    el.classList.toggle('has-warn', warnN > 0);
    if (!state.tasks.length) { list.innerHTML = '<div class="bd-empty">오늘은 정해진 업무가 없다</div>'; return; }
    list.innerHTML = state.tasks.map((t) => {
      const pct = Math.round(t.progress / t.work * 100);
      const who = t.owner === 'me' ? '나' : (CREW_NAME[t.owner] || t.owner);
      const due = t.deadline >= WORK_END ? '오늘 중' : fmtClock(t.deadline);
      const cls = t.done ? 'done' : t.missed ? 'miss' : (t.deadline < WORK_END && t.deadline - state.clock <= 60 ? 'warn' : '');
      return '<div class="bd-row ' + cls + '" title="' + String(t.def.note || '').replace(/"/g, '&quot;') + '"><div class="bd-top"><span class="bd-title">' +
        (t.done ? '✅ ' : t.missed ? '❌ ' : '') + t.title + '</span><span class="bd-due">' + due + '</span></div>' +
        '<div class="bd-bar"><i style="width:' + pct + '%"></i></div>' +
        '<div class="bd-meta"><span class="bd-who ' + (t.owner === 'me' ? 'me' : 'crew') + '">' + (t.owner === 'me' ? '내 일' : who + ' 담당') + '</span><span>' + pct + '%' +
        (!t.done && !t.missed && t.owner !== 'me' ? ' → 예상 ' + forecastPct(t) + '%' + (forecastPct(t) < 90 ? ' ⚠' : '') : '') + '</span></div></div>';
    }).join('');
  }

  (function bindBoard() {
    const b = $('board');
    const h = $('board-head');
    if (!b || !h) return;
    if (window.innerHeight <= 470 || window.innerWidth <= 560) b.classList.add('folded');   // 작은 화면은 '다음 할 일'만 보이게 접어서 시작
    /* v9.2: '숨기기'를 누르면 작은 📋 딱지만 남는다. 딱지를 누르면 다시 펼친다. (화면 편의 설정만 기억) */
    const UI_KEY = 'office-survivor.ui.boardMini';
    try { if (localStorage.getItem(UI_KEY) === '1') b.classList.add('mini'); } catch (e) { /* 저장소 없음 */ }
    const saveMini = () => { try { localStorage.setItem(UI_KEY, b.classList.contains('mini') ? '1' : '0'); } catch (e) { /* 무시 */ } };
    const sync = () => {
      const open = !b.classList.contains('folded') && !b.classList.contains('mini');
      h.setAttribute('aria-expanded', String(open));
      const more = h.querySelector('.bd-more');
      if (more) more.textContent = open ? '접기 ▲' : '목록 ▼';
    };
    sync();
    h.addEventListener('click', () => {
      if (b.classList.contains('mini')) { b.classList.remove('mini'); saveMini(); }
      else b.classList.toggle('folded');
      sync();
    });
    const hide = $('board-hide');
    if (hide) hide.addEventListener('click', (e) => {
      e.stopPropagation();
      b.classList.add('mini', 'folded');
      saveMini();
      sync();
    });
  })();

  /* ---------- 구역 행동 메뉴 ---------- */
  function actionUsable(a) {
    if (a.once && state.used[a.id]) return '오늘은 이미 했다';
    if (a.when && !safeWhen(a.when, snapshot())) return null;   // 조건이 안 맞으면 숨김
    if ((a.work || a.delegate) && !openTasks().length) return '남은 업무가 없다';
    if (a.assist && !openTasks(a.assist).length) return CREW_NAME[a.assist] + '이 맡은 업무가 없다';
    if (a.delegate && state.crew[a.delegate] != null && state.crew[a.delegate] < 20) return josa(CREW_NAME[a.delegate], '는', '은') + ' 지금 맡을 여력이 없다';
    if (state.clock + (a.cost || 0) > HARD_END) return '시간이 없다';
    return '';
  }

  function actionHint(a) {
    const pill = (cls, t) => '<span class="pill ' + cls + '">' + t + '</span>';
    const parts = [pill('time', (a.cost || 0) + '분')];
    if (a.progress && !a.delegate) parts.push(pill('work', '진척+' + a.progress + '%'));
    if (a.delegate) parts.push(pill('work', '맡기기'));
    if (a.assist) parts.push(pill('work', CREW_NAME[a.assist] + ' 돕기'));
    if (a.coach) parts.push(pill('work', CREW_NAME[a.coach] + ' 속도↑'));
    const e = effOf(a.effects);
    const names = { mental: '멘탈', team: '팀', trust: '신뢰' };
    STAT_KEYS.forEach((k) => { if (e[k]) parts.push(pill(e[k] > 0 ? 'up' : 'down', names[k] + (e[k] > 0 ? '+' : '') + e[k])); });
    if (!a.once && state.usedCount[a.id]) parts.push(pill('half', '반복 ½'));
    return '<span class="pills">' + parts.join('') + '</span>';
  }

  function zoneBlurb(zoneId) {
    const st = beatStatus(zoneId);
    const crewHere = CREW.filter((m) => m.zone === zoneId);
    const bits = [];
    if (st === 'open') bits.push('❗ 지금 여기서 처리할 일이 있다.');
    if (st === 'upcoming') { const w = beatWin(zoneId); bits.push('⏰ ' + fmtClock(w.at != null ? w.at : w.from) + '부터 일정이 있다.'); }
    crewHere.forEach((m) => {
      const mine = openTasks(m.id).map((t) => t.title);
      bits.push(m.name + ' — 컨디션 ' + crewWord(state.crew[m.id]) + (mine.length ? ' · 맡은 일: ' + mine.join(', ') : ''));
    });
    if (zoneId === 'elevator') bits.push(state.clock >= LEAVE_OK ? '퇴근할 수 있는 시간이다.' : '외근을 나가거나, 잠깐 숨을 돌릴 수 있다.');
    if (!bits.length) bits.push('무엇을 할까?');
    return bits.join('\n');
  }

  function menuButton(label, hint, opts, onClick) {
    const btn = document.createElement('button');
    const disabled = !!(opts && opts.disabled);
    btn.className = 'choice' + (opts && opts.cls ? ' ' + opts.cls : '') + (disabled ? ' locked' : '');
    btn.disabled = disabled;
    const n = ui.dlgChoices.querySelectorAll('.choice').length + 1;
    btn.innerHTML = '<span class="label"><span class="key">' + n + '</span><span>' + label + '</span></span>' +
      '<span class="hint">' + hint + '</span>';
    btn.onclick = () => { if (!disabled) onClick(); };
    ui.dlgChoices.appendChild(btn);
    return btn;
  }

  function beatLabel(zoneId) {
    const ev = eventOf(zoneId);
    if (zoneId === 'meeting') return '❗ 부대표 보고 들어가기';
    if (ev && ev.npc && CREW_NAME[ev.npc]) return '❗ ' + josa(CREW_NAME[ev.npc], '와', '과') + ' 이야기';
    if (ev && ev.npc === 'vp') return '❗ 부대표와 이야기';
    return zoneId === 'myDesk' ? '❗ 아침 메시지 확인' : '❗ 오늘의 일 처리';
  }

  function openZoneMenu(zoneId) {
    state.phase = 'dialogue';
    dlg.zoneId = zoneId;
    dlg.stage = 'menu';
    dlg.mode = null;
    dlg.choice = null;
    dlg.pendingCost = 0;
    setPadsVisible(false);
    ui.hint.classList.add('hidden');
    ui.dialogue.classList.remove('hidden');
    ui.dlgSpeaker.textContent = fmtClock(state.clock) + ' · ' + zoneName(zoneId);
    updateDialogueTag();
    ui.dlgText.textContent = zoneBlurb(zoneId);
    ui.dlgChoices.innerHTML = '';
    ui.dlgChoices.classList.add('menu');
    ui.dlgActions.innerHTML = '';

    const st = beatStatus(zoneId);
    if (st === 'open') {
      menuButton(beatLabel(zoneId), '약 ' + BEAT_COST + '분 · 오늘의 이야기', { cls: 'beat' }, () => {
        dlg.mode = 'beat';
        ui.dlgChoices.classList.remove('menu');
        openDialogue(zoneId);
        dlg.mode = 'beat';
      });
    } else if (st === 'upcoming') {
      const w = beatWin(zoneId);
      menuButton('⏰ ' + fmtClock(w.at != null ? w.at : w.from) + '부터 — ' + beatLabel(zoneId).replace('❗ ', ''), '아직 시간이 안 됐다', { disabled: true }, () => {});
    }

    zoneActions(zoneId).forEach((a) => {
      const why = actionUsable(a);
      if (why === null) return;
      menuButton(a.label, why ? why : actionHint(a) + (a.desc ? '<span class="hdesc">' + a.desc + '</span>' : ''), { disabled: !!why, cls: a.photo ? 'photo' : '' }, () => runAction(zoneId, a));
    });

    if (zoneId === 'elevator') {
      const def = openDef();
      (def.outside || []).forEach((id) => {
        const d = OPEN.OUTSIDE && OPEN.OUTSIDE[id];
        const ev = d && d.byDay && d.byDay[state.dayIndex];
        if (!ev || state.isCustom) return;
        const done = state.used['out:' + id];
        const travel = d.travel || 40;
        const late = state.clock + travel * 2 + 60 > HARD_END;
        menuButton('🚶 외근 — ' + d.name, done ? '오늘은 이미 다녀왔다' : late ? '지금 나가면 너무 늦는다' : '이동 왕복 ' + (travel * 2) + '분 + 현장 일', { disabled: !!done || late }, () => startOutside(id));
      });
      menuButton('🏠 퇴근한다', state.clock >= LEAVE_OK ? '오늘을 마무리한다' : '퇴근은 ' + fmtClock(LEAVE_OK) + '부터', { disabled: state.clock < LEAVE_OK }, () => openLeave(false));
    }

    const back = document.createElement('button');
    back.className = 'btn ghost';
    back.textContent = '그냥 지나가기';
    back.onclick = () => { ui.dlgChoices.classList.remove('menu'); closeDialogue(); };
    ui.dlgActions.appendChild(back);
  }

  function pickTask(title, list, onPick, takeWarn) {
    dlg.stage = 'pick';
    ui.dlgText.textContent = title;
    ui.dlgChoices.innerHTML = '';
    list.forEach((t) => {
      const who = t.owner === 'me' ? '내가 하는 중' : josa(CREW_NAME[t.owner], '가', '이') + ' 하는 중 · 예상 ' + forecastPct(t) + '%';
      const warn = takeWarn && t.owner !== 'me' ? ' · ⚠ 내 일로 가져옴' : '';
      const note = t.def.note ? '<br>💬 ' + t.def.note : '';
      menuButton(t.title, who + ' · ' + Math.round(t.progress / t.work * 100) + '% · ' + (t.deadline >= WORK_END ? '오늘 중' : fmtClock(t.deadline) + ' 마감') + warn + note, {}, () => onPick(t));
    });
    ui.dlgActions.innerHTML = '';
    const back = document.createElement('button');
    back.className = 'btn ghost';
    back.textContent = '돌아가기';
    back.onclick = () => openZoneMenu(dlg.zoneId);
    ui.dlgActions.appendChild(back);
  }

  function runAction(zoneId, a, task) {
    const needsTask = (a.work === 'pick' || a.delegate || a.assist) && !task;
    if (needsTask) {
      const list = a.assist ? openTasks(a.assist) : a.delegate ? openTasks().filter((t) => t.owner !== a.delegate) : openTasks();
      if (!list.length) { toast(a.delegate ? CREW_NAME[a.delegate] + '에게 넘길 업무가 없다' : '남은 업무가 없다'); return; }
      const q = a.assist ? CREW_NAME[a.assist] + '의 어떤 업무를 거들까?' : a.delegate ? '어떤 업무를 ' + CREW_NAME[a.delegate] + '에게 맡길까?' : '어떤 업무를 할까?';
      pickTask(q, list, (t) => runAction(zoneId, a, t), !a.delegate && !a.assist);
      return;
    }
    dlg.cat = (a.delegate || a.coach || a.assist || a.crew) ? 'team' : a.progress ? 'work' : (effOf(a.effects).mental > 0 ? 'rest' : 'admin');
    if (a.photo) {
      ui.dlgChoices.classList.remove('menu');
      dlg.mode = 'action';
      dlg.pendingCost = a.cost || 15;
      dlg.cat = 'rest';
      state.used[a.id] = true;
      state.counters.coffee++;
      openPhoto({ label: a.label, effects: effOf(a.effects), buff: a.buff || 'caffeine', photo: true, flag: a.flag,
        resultTitle: '☕ 카페인 방어막 전개', result: a.result || '컵을 찍어 올렸다. 오후를 버틸 힘이 생겼다.' });
      return;
    }
    /* 같은 행동을 하루에 두 번째부터 하면 효과가 절반 (반복 정답 방지) */
    const repeat = state.usedCount[a.id] || 0;
    state.usedCount[a.id] = repeat + 1;
    const eff = Object.assign({}, effOf(a.effects));
    if (repeat > 0 && !a.once) STAT_KEYS.forEach((k) => { if (eff[k]) eff[k] = Math.trunc(eff[k] / 2); });
    const diffs = applyStats(eff);
    crewApply(a.crew);
    if (a.once) state.used[a.id] = true;
    if (/coffee|커피/i.test(a.id + a.label)) state.counters.coffee++;
    if (a.buff === 'caffeine') { state.caffeine = true; ui.buff.classList.remove('hidden'); updateDialogueTag(); SND.coffee(); }
    if (a.coach) state.coached[a.coach] = true;
    let extra = '';
    const t = task || (a.work && a.work !== 'pick' ? state.tasks.find((x) => x.id === a.work) : null);
    if (a.assist && t) {
      addProgress(t, a.progress || 15);   // 담당은 그대로 두고 진척만 보탠다
      extra = '🤝 ' + t.title + ' +' + (a.progress || 15) + '% (' + Math.round(t.progress / t.work * 100) + '%) · 담당 ' + CREW_NAME[t.owner];
    } else if (a.delegate && t) {
      t.owner = a.delegate;
      state.counters.delegated++;
      extra = '🤝 ' + t.title + ' → ' + CREW_NAME[a.delegate];
    } else if (t && a.progress) {
      if (t.owner !== 'me' && a.work === 'pick') t.owner = 'me';   // 내가 붙잡으면 내 일이 된다
      addProgress(t, a.progress);
      extra = '📋 ' + t.title + ' +' + a.progress + '% (' + Math.round(t.progress / t.work * 100) + '%)';
    }
    setFlag(a.flag || null, diffs);
    state.dayLog.push({ day: state.dayIndex + 1, dayBadge: state.day.badge, zone: zoneName(zoneId), label: a.label + (t ? ' · ' + t.title : '') });
    showActionResult(zoneId, a.label, a.result || a.desc || '', diffs, extra, a.cost || 0);
  }

  function showActionResult(zoneId, title, text, diffs, extra, cost) {
    dlg.mode = 'action';
    dlg.pendingCost = cost;
    dlg.stage = 'result';
    ui.dlgChoices.classList.remove('menu');
    ui.dlgSpeaker.textContent = fmtClock(state.clock) + ' → ' + fmtClock(Math.min(HARD_END, state.clock + cost)) + ' · ' + zoneName(zoneId);
    ui.dlgText.innerHTML = '<span class="em">' + title + '</span>\n' + (text || '') + (extra ? '\n' + extra : '');
    ui.dlgChoices.innerHTML = '';
    const chips = document.createElement('div');
    chips.className = 'deltas';
    const names = { mental: '멘탈', team: '팀워크', trust: '신뢰' };
    for (const k of STAT_KEYS) {
      const d = diffs && diffs[k];
      if (!d) continue;
      const s = document.createElement('span');
      s.className = 'delta ' + (d > 0 ? 'up' : 'down');
      s.textContent = names[k] + ' ' + (d > 0 ? '+' : '') + d;
      chips.appendChild(s);
    }
    if (chips.children.length) ui.dlgChoices.appendChild(chips);
    ui.dlgActions.innerHTML = '';
    const b = document.createElement('button');
    b.className = 'btn primary';
    b.textContent = '계속 ▸';
    b.onclick = advanceDialogue;
    ui.dlgActions.appendChild(b);
    refreshHud();
    saveGame();
  }

  /* ---------- 외근 ---------- */
  function startOutside(destId) {
    const d = OPEN.OUTSIDE && OPEN.OUTSIDE[destId];
    if (!d) return;
    ui.dlgChoices.classList.remove('menu');
    closeDialogue();
    state.used['out:' + destId] = true;
    state.outside = destId;
    state.phase = 'outside';
    setPadsVisible(false);
    toast('🚶 외근 — ' + d.name + ' (이동 ' + (d.travel || 40) + '분)', 2200);
    advanceClock(d.travel || 40, 'outside');
    if (state.early) { showEnding(true); return; }
    setTimeout(() => {
      if (state.phase !== 'outside') return;
      openDialogue('out:' + destId);
      dlg.mode = 'outside';
    }, 700);
  }

  function finishOutside(destId) {
    const d = (OPEN.OUTSIDE && OPEN.OUTSIDE[destId]) || {};
    const stay = dlg.pendingCost || 60;
    state.counters.outside++;
    setFlag('visited' + destId.charAt(0).toUpperCase() + destId.slice(1) + 'D' + (state.dayIndex + 1), null);
    advanceClock(stay + (d.travel || 40), 'outside');
    state.outside = null;
    placePlayerAt(ELEVATOR_INDEX);
    player.dir = -1;
    state.phase = 'explore';
    setPadsVisible(true);
    toast('🏢 복귀 — ' + fmtClock(state.clock), 2000);
  }

  /* ---------- 퇴근 / 야근 ---------- */
  function openLeave(auto) {
    state.phase = 'dialogue';
    dlg.zoneId = 'elevator';
    dlg.stage = 'leave';
    dlg.mode = 'leave';
    setPadsVisible(false);
    ui.hint.classList.add('hidden');
    ui.dialogue.classList.remove('hidden');
    ui.dlgChoices.classList.remove('menu');
    ui.dlgSpeaker.textContent = fmtClock(state.clock) + ' · ' + (state.clock >= WORK_END ? '퇴근 시간' : '퇴근 준비');
    const left = openTasks();
    const lines = [];
    if (auto) lines.push('18:00. 사무실 불이 하나둘 꺼진다.');
    lines.push(left.length ? '남은 업무: ' + left.map((t) => t.title + ' ' + Math.round(t.progress / t.work * 100) + '%').join(', ') + '\n퇴근하면 남은 업무는 실패로 처리된다.' : '오늘 업무는 모두 정리됐다.');
    if (state.counters.overtimeMin) lines.push('이번 주 야근 누적 ' + Math.round(state.counters.overtimeMin / 60) + '시간.');
    ui.dlgText.textContent = lines.join('\n');
    ui.dlgChoices.innerHTML = '';
    ui.dlgActions.innerHTML = '';
    menuButton('🏠 퇴근한다', '오늘을 마무리하고 결산으로', { cls: 'beat' }, leaveNow);
    const canOT = left.length && state.clock + 60 <= HARD_END && state.clock >= WORK_END - 30;
    if (left.length) {
      menuButton('🌙 1시간 야근', canOT ? '업무 하나 +' + OVERTIME_PROGRESS + '% · 멘탈 -5 · 밤사이 회복 -3' : '야근은 17:30부터, 21:00까지', { disabled: !canOT }, () => {
        pickTask('야근으로 무엇을 할까?', left, (t) => {
          if (t.owner !== 'me') t.owner = 'me';
          addProgress(t, OVERTIME_PROGRESS);
          state.counters.overtimeMin += 60;
          state.otToday += 60;
          setFlag('overtimeD' + (state.dayIndex + 1), null);
          const diffs = applyStats({ mental: -5 });
          advanceClock(60, 'work');
          if (state.early) { showEnding(true); return; }
          toast('🌙 ' + fmtClock(state.clock) + ' — ' + t.title + ' ' + Math.round(t.progress / t.work * 100) + '%', 2200);
          if (state.clock >= HARD_END) { leaveNow(); return; }
          openLeave(false);
          void diffs;
        });
      });
    }
    if (!auto && state.clock < WORK_END) {
      const back = document.createElement('button');
      back.className = 'btn ghost';
      back.textContent = '조금 더 있다 가기';
      back.onclick = () => { closeDialogue(); };
      ui.dlgActions.appendChild(back);
    }
    renderBoard();
  }

  function leaveNow() {
    state.leaving = true;
    /* 일찍 퇴근해도 팀원은 18:00까지 일한다 → 그 다음 90% 규칙 */
    if (state.clock < WORK_END) {
      const gap = WORK_END - state.clock;
      openTasks().forEach((t) => { if (t.owner !== 'me') addProgress(t, taskRate(t) * gap); });
    }
    openTasks().forEach((t) => {
      if (t.progress >= t.work * 0.9) { t.progress = t.work; completeTask(t, true); }
      else missTask(t, '퇴근 전까지 끝내지 못했다');
    });
    Object.keys(state.beats).forEach((z) => { if (state.beats[z] === 'pending') missBeat(z); });
    if (state.early) { showEnding(true); return; }
    placePlayerAt(ELEVATOR_INDEX);
    openDialogue('elevator');
    dlg.mode = 'leave';
  }

  /* ==========================================================================
   * 6. 대화 / 선택지
   * ========================================================================*/
  const dlg = {
    zoneId: null,
    lines: [],
    idx: 0,
    stage: 'lines',      // lines | choices | result | final | menu | pick | leave
    choice: null,
    photoChoice: null,
    mode: null,          // v8: beat(스토리 사건) | action(구역 행동) | outside(외근) | leave(퇴근)
    pendingCost: 0       // v8: 상호작용이 끝날 때 흐를 시간(분)
  };

  function snapshot() {
    const tasks = {};
    (state.tasks || []).forEach((t) => { tasks[t.id] = { progress: Math.round(t.progress / t.work * 100), owner: t.owner, done: t.done, missed: t.missed }; });
    return {
      flags: state.flags,
      mental: state.stats.mental,
      team: state.stats.team,
      trust: state.stats.trust,
      caffeine: state.caffeine,
      day: state.day.id,
      dayIndex: state.dayIndex,
      clock: state.clock,
      crew: Object.assign({}, state.crew),
      counters: Object.assign({}, state.counters),
      tasks: tasks
    };
  }

  function eventOf(zoneId) {
    if (zoneId === 'elevator') {
      const e = state.day.elevator;
      return { speaker: e.speaker, lines: e.lines, choices: null, npc: null };
    }
    let ev;
    if (zoneId && zoneId.indexOf('out:') === 0) {
      const d = window.OFFICE_OPEN && window.OFFICE_OPEN.OUTSIDE && window.OFFICE_OPEN.OUTSIDE[zoneId.slice(4)];
      ev = d && d.byDay ? d.byDay[state.dayIndex] : null;
      if (!ev) return { speaker: '외근', lines: ['현장은 조용했다.'], choices: [], npc: null };
    } else {
      ev = state.day.zones[zoneId];
    }
    if (ev && ev.variants) {
      for (let i = 0; i < ev.variants.length; i++) {
        const v = ev.variants[i];
        if (!v.when || v.when(snapshot())) {
          return Object.assign({}, ev, v, { lines: v.lines || ev.lines, choices: v.choices || ev.choices });
        }
      }
    }
    return ev;
  }

  function openDialogue(zoneId) {
    const ev = eventOf(zoneId);
    state.phase = 'dialogue';
    dlg.zoneId = zoneId;
    dlg.lines = (ev.lines || []).slice();
    if (!dlg.lines.length) dlg.lines = ['…'];
    dlg.idx = 0;
    dlg.stage = 'lines';
    dlg.choice = null;
    setPadsVisible(false);
    ui.hint.classList.add('hidden');
    ui.dialogue.classList.remove('hidden');
    ui.dlgChoices.classList.remove('menu');
    /* v8: 시각이 고정이 아니므로 대본의 시각 대신 지금 시계를 앞에 붙인다 */
    ui.dlgSpeaker.textContent = fmtClock(state.clock) + ' · ' + String(ev.speaker || zoneName(zoneId)).replace(/^\d{1,2}:\d{2}\s*·\s*/, '');
    updateDialogueTag();
    renderLine();
  }

  function updateDialogueTag() {
    ui.dlgTag.classList.toggle('hidden', !state.caffeine);
  }

  function renderLine() {
    const ev = eventOf(dlg.zoneId);
    ui.dlgText.textContent = dlg.lines[dlg.idx];
    ui.dlgChoices.innerHTML = '';
    ui.dlgActions.innerHTML = '';

    const isLast = dlg.idx >= dlg.lines.length - 1;
    const label = !isLast ? '계속 ▸' : (dlg.zoneId === 'elevator' ? '하루 결산 보기 ▸' : '선택하기 ▸');
    const b = document.createElement('button');
    b.className = 'btn primary';
    b.textContent = label;
    b.onclick = advanceDialogue;
    ui.dlgActions.appendChild(b);
  }

  function advanceDialogue() {
    if (dlg.stage === 'lines') {
      if (dlg.idx < dlg.lines.length - 1) {
        dlg.idx++;
        renderLine();
      } else if (dlg.zoneId === 'elevator') {
        finishDay();
      } else if (!eventOf(dlg.zoneId).choices || !eventOf(dlg.zoneId).choices.length) {
        dlg.stage = 'result';
        advanceDialogue();
      } else {
        dlg.stage = 'choices';
        renderChoices();
      }
    } else if (dlg.stage === 'result') {
      if (state.early) { showEnding(true); return; }
      const mk = dlg.mode === 'beat' ? pendingMini() : null;   // 미니액션은 스토리 사건 뒤에만
      if (mk) { openMini(mk); return; }
      const zoneId = dlg.zoneId;
      closeDialogue();
      advanceStep(zoneId);
    }
    /* menu · pick · leave 단계에서는 Space가 아무 것도 고르지 않는다 (숫자키·클릭으로 고른다) */
  }

  function closeDialogue() {
    ui.dialogue.classList.add('hidden');
    ui.dlgChoices.innerHTML = '';
    ui.dlgChoices.classList.remove('menu');
    ui.dlgActions.innerHTML = '';
    state.phase = state.outside ? 'outside' : 'explore';
    setPadsVisible(true);
    updateProximity();
  }

  function renderChoices() {
    const ev = eventOf(dlg.zoneId);
    ui.dlgText.textContent = '어떻게 할까?';
    ui.dlgChoices.innerHTML = '';
    ui.dlgActions.innerHTML = '';
    dlg.stage = 'choices';

    ev.choices.forEach((ch, i) => {
      const locked = ch.req === 'caffeine' && !state.caffeine;
      const btn = document.createElement('button');
      btn.className = 'choice' + (ch.photo ? ' photo' : '') + (locked ? ' locked' : '');
      btn.disabled = locked;
      btn.innerHTML =
        '<span class="label"><span class="key">' + (i + 1) + '</span><span>' + ch.label.replace(/^📷\s*/, '') + '</span></span>' +
        '<span class="hint">' + (locked ? '🔒 카페인 방어막 필요' : hintFor(ch)) + '</span>';
      btn.onclick = () => {
        if (locked) return;
        if (ch.photo) openPhoto(ch);
        else applyChoice(ch);
      };
      ui.dlgChoices.appendChild(btn);
    });

    const back = document.createElement('button');
    back.className = 'btn ghost';
    back.textContent = '이전 대사';
    back.onclick = () => {
      dlg.stage = 'lines';
      dlg.idx = Math.max(0, dlg.lines.length - 1);
      renderLine();
    };
    ui.dlgActions.appendChild(back);
  }

  function applyChoice(ch) {
    const diffs = applyStats(ch.effects);
    if (ch.buff === 'caffeine') {
      state.caffeine = true;
      ui.buff.classList.remove('hidden');
      updateDialogueTag();
      SND.coffee();
    }
    setFlag(ch.flag || null, diffs);
    /* v8: 선택지에 붙은 시간·업무·팀원 효과 */
    if (ch.cost) dlg.pendingCost = ch.cost;
    if (ch.crew) crewApply(ch.crew);
    let workNote = '';
    if (ch.work && ch.progress) {
      const t = state.tasks.find((x) => x.id === ch.work);
      if (t && !t.done && !t.missed) { addProgress(t, ch.progress); workNote = '📋 ' + t.title + ' +' + ch.progress + '%'; }
    }
    const entry = {
      day: state.dayIndex + 1,
      dayBadge: state.day.badge,
      zone: zoneName(dlg.zoneId),
      label: ch.label.replace(/^📷\s*/, '')
    };
    state.log.push(entry);
    state.dayLog.push(entry);
    dlg.stage = 'result';
    dlg.choice = ch;

    ui.dlgText.innerHTML = '<span class="em">' + (ch.resultTitle || '선택 완료') + '</span>\n' + (ch.result || '') + (workNote ? '\n' + workNote : '');
    ui.dlgChoices.innerHTML = '';

    const chips = document.createElement('div');
    chips.className = 'deltas';
    const names = { mental: '멘탈', team: '팀워크', trust: '신뢰' };
    for (const k of STAT_KEYS) {
      const d = diffs[k];
      if (!d) continue;
      const s = document.createElement('span');
      s.className = 'delta ' + (d > 0 ? 'up' : 'down');
      s.textContent = names[k] + ' ' + (d > 0 ? '+' : '') + d;
      chips.appendChild(s);
    }
    if (ch.buff === 'caffeine') {
      const s = document.createElement('span');
      s.className = 'delta up';
      s.textContent = '☕ 카페인 방어막';
      chips.appendChild(s);
    }
    if (chips.children.length) ui.dlgChoices.appendChild(chips);

    ui.dlgActions.innerHTML = '';
    const b = document.createElement('button');
    b.className = 'btn primary';
    b.textContent = '계속 ▸';
    b.onclick = advanceDialogue;
    ui.dlgActions.appendChild(b);
    refreshHud();
    state.early = earlyCheck();
    saveGame();
  }

  /* 스탯이 0이 되면 그 자리에서 하루가 끝난다 */
  function earlyCheck() {
    for (const k of STAT_KEYS) {
      if (state.stats[k] <= 0) return k;
    }
    return null;
  }

  /* v8: '다음 구역 열기' 대신 '상호작용 끝 → 그만큼 시간이 흐른다' */
  function advanceStep(fromZoneId) {
    const mode = dlg.mode;
    if (mode === 'outside' && fromZoneId && fromZoneId.indexOf('out:') === 0) {
      finishOutside(fromZoneId.slice(4));
    } else {
      let cost = dlg.pendingCost || 0;
      if (mode === 'beat' && state.beats[fromZoneId] === 'pending') {
        state.beats[fromZoneId] = 'done';
        cost = cost || BEAT_COST;
      }
      advanceClock(cost, mode === 'beat' ? 'story' : (dlg.cat || 'admin'));
      dlg.cat = null;
    }
    dlg.mode = null;
    dlg.pendingCost = 0;
    SND.tick();
    renderBoard();
    updateProximity();
    saveGame();
    afterTick();
  }
  void OPEN_MSG;

  /* ==========================================================================
   * 6-1. 돌발 카톡 / 메일 카드
   * ========================================================================*/
  let kToastTimer = null;
  function showPing(p) {
    if (!p || !ui.kToast) return;
    ui.ktIcon.textContent = p.icon || '💬';
    ui.ktFrom.textContent = p.from || '';
    ui.ktText.textContent = p.text || '';
    ui.kToast.classList.toggle('mail', p.icon === '✉️');
    ui.kToast.classList.add('show');
    clearTimeout(kToastTimer);
    kToastTimer = setTimeout(() => ui.kToast.classList.remove('show'), 3800);
    if (p.icon === '✉️') SND.mail(); else SND.ping();
  }

  /* ==========================================================================
   * 6-2. 10초 미니액션 (오탈자 검수 · 보고 타이밍)
   * ========================================================================*/
  const mini = {
    open: false, kind: null, key: null, cfg: null, deck: null,
    tLeft: 0, round: 0, hits: 0, marker: 0, dir: 1, locked: false, zoneId: null
  };

  function miniKey() { return state.dayIndex + ':' + dlg.zoneId; }

  function pendingMini() {
    if (state.isCustom) return null;
    const k = MINI_AT[miniKey()];
    if (!k) return null;
    if (state.miniDone[k]) return null;
    return k;
  }

  function openMini(kind) {
    const cfg = C.MINI[kind];
    if (!cfg || !ui.mini) return false;
    mini.open = true;
    mini.kind = kind;
    mini.key = miniKey();
    mini.cfg = cfg;
    mini.deck = null;
    mini.zoneId = dlg.zoneId;
    mini.locked = false;
    mini.round = 0;
    mini.hits = 0;
    mini.marker = 0.04;
    mini.dir = 1;
    mini.tLeft = cfg.seconds || (cfg.kind === 'gauge' ? 11 : 8);
    state.phase = 'mini';
    ui.miniStatus.textContent = '';
    ui.miniTitle.textContent = cfg.title;
    ui.miniDesc.textContent = cfg.desc;
    ui.miniTimer.textContent = mini.tLeft.toFixed(1) + 's';
    ui.miniTimer.classList.remove('low');
    ui.miniFill.style.width = '100%';
    ui.miniRounds.textContent = '';
    ui.miniCards.innerHTML = '';
    ui.miniGauge.classList.add('hidden');
    const old = $('mini-continue');
    if (old && old.parentNode) old.parentNode.remove();
    ui.mini.classList.remove('hidden');
    SND.tick();
    if (cfg.kind === 'pick') buildPickRound();
    else buildGaugeRound();
    return true;
  }

  function buildPickRound() {
    const decks = mini.cfg.decks;
    mini.deck = decks[Math.floor(Math.random() * decks.length)];
    const cards = mini.deck.cards.slice();
    for (let i = cards.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const t = cards[i]; cards[i] = cards[j]; cards[j] = t;
    }
    ui.miniCards.innerHTML = '';
    cards.forEach((card) => {
      const b = document.createElement('button');
      b.className = 'mini-card-btn';
      b.dataset.bad = card.bad ? '1' : '0';
      b.innerHTML = '<span class="mc-tag">' + card.tag + '</span>' + card.text;
      b.addEventListener('click', () => pickAnswer(card, b));
      ui.miniCards.appendChild(b);
    });
  }

  function pickAnswer(card, btn) {
    if (!mini.open || mini.locked) return;
    mini.locked = true;
    const ok = !!card.bad;
    if (!ok) btn.classList.add('bad');
    const right = ui.miniCards.querySelector('.mini-card-btn[data-bad="1"]');
    if (right) right.classList.add('good');
    SND[ok ? 'good' : 'bad']();
    ui.miniStatus.textContent = (ok ? '✅ 정확합니다. ' : '❌ 그 카드는 맞습니다. 정답은 “' +
      (mini.deck.cards.filter((c) => c.bad)[0] || {}).text + '” — ') + mini.deck.why;
    setMiniOutcome(ok);
    finishMiniUI();
  }

  function buildGaugeRound() {
    const cfg = mini.cfg;
    mini.marker = 0.04;
    mini.dir = 1;
    ui.mgZone.style.left = (cfg.zoneLeft * 100) + '%';
    ui.mgZone.style.width = (cfg.zoneWidth * 100) + '%';
    ui.mgMarker.style.left = '4%';
    ui.miniRounds.textContent = 'ROUND ' + Math.min(mini.round + 1, cfg.rounds) + ' / ' + cfg.rounds +
      ' · 핵심 숫자: ' + cfg.labels[Math.min(mini.round, cfg.labels.length - 1)] + ' · 성공 ' + mini.hits;
    ui.miniGauge.classList.remove('hidden');
  }

  function gaugeTap() {
    if (!mini.open || mini.kind !== 'gauge' || mini.locked) return;
    const cfg = mini.cfg;
    const inZone = mini.marker >= cfg.zoneLeft && mini.marker <= cfg.zoneLeft + cfg.zoneWidth;
    if (inZone) mini.hits++;
    mini.round++;
    SND[inZone ? 'good' : 'bad']();
    ui.miniStatus.textContent = inZone
      ? '✅ 정확한 타이밍 — ' + cfg.labels[Math.min(mini.round - 1, cfg.labels.length - 1)] + ' 숫자로 넘어갔습니다.'
      : '❌ 타이밍이 어긋났습니다 — 부대표가 “그래서 결론이?”라고 다시 물었습니다.';
    if (mini.round >= cfg.rounds) {
      mini.locked = true;
      const ok = mini.hits >= cfg.need;
      ui.miniStatus.textContent = (ok ? '✅ ' + mini.hits + '/' + cfg.rounds + ' 성공 — ' : '❌ ' + mini.hits + '/' + cfg.rounds + ' — ') +
        (ok ? '보고가 3분 만에 끝났습니다.' : '보고가 길어졌습니다. 숫자보다 타이밍이 문제였습니다.');
      setMiniOutcome(ok);
      finishMiniUI();
    } else {
      buildGaugeRound();
    }
  }

  if (ui.miniTap) ui.miniTap.addEventListener('click', gaugeTap);

  function miniTick(dt) {
    if (!mini.open) return;
    const cfg = mini.cfg;
    if (cfg.kind === 'gauge' && !mini.locked) {
      mini.marker += mini.dir * cfg.speed * dt;
      if (mini.marker > 1) { mini.marker = 1; mini.dir = -1; }
      if (mini.marker < 0) { mini.marker = 0; mini.dir = 1; }
      ui.mgMarker.style.left = (mini.marker * 100).toFixed(2) + '%';
    }
    if (mini.locked) return;
    mini.tLeft -= dt;
    const frac = clamp(mini.tLeft / (cfg.seconds || (cfg.kind === 'gauge' ? 11 : 8)), 0, 1);
    ui.miniFill.style.width = (frac * 100) + '%';
    const secs = Math.max(0, mini.tLeft);
    ui.miniTimer.textContent = secs.toFixed(1) + 's';
    ui.miniTimer.classList.toggle('low', secs <= 3);
    if (secs <= 0) {
      mini.locked = true;
      SND.bad();
      if (cfg.kind === 'pick') {
        const right = ui.miniCards.querySelector('.mini-card-btn[data-bad="1"]');
        if (right) right.classList.add('good');
        ui.miniStatus.textContent = '❌ 시간 초과 — 오탈자가 그대로 넘어갔습니다. ' + (mini.deck ? mini.deck.why : '');
      } else {
        ui.miniStatus.textContent = '❌ 시간 초과 — 보고 타이밍을 놓쳤습니다.';
      }
      setMiniOutcome(false);
      finishMiniUI();
    }
  }

  function setMiniOutcome(ok) {
    state.miniDone[mini.kind] = true;
    state.lastMini = { kind: mini.kind, ok: ok, round: mini.round, hits: mini.hits };
    const proof = mini.kind === 'proof';
    const effects = proof
      ? (ok ? { team: 5, trust: 4 } : { mental: -5, trust: -5 })
      : (ok ? { trust: 7, mental: 2 } : { trust: -7, mental: -4 });
    const diffs = applyStats(effects);
    setFlag(proof ? (ok ? 'miniProofPass' : 'miniProofFail') : (ok ? 'miniTimingPass' : 'miniTimingFail'), diffs);
    const entry = {
      day: state.dayIndex + 1,
      dayBadge: state.day.badge,
      zone: ZONES[zoneIndex(mini.zoneId)].name,
      label: (proof ? '🔍 10초 검수 ' : '⏱ 보고 타이밍 ') + (ok ? '성공' : '실패')
    };
    state.log.push(entry);
    state.dayLog.push(entry);
    refreshHud();
    state.early = earlyCheck();
    saveGame();
  }

  function finishMiniUI() {
    const old = $('mini-continue');
    if (old && old.parentNode) old.parentNode.remove();
    const row = document.createElement('div');
    row.className = 'modal-actions';
    row.style.marginTop = '9px';
    const b = document.createElement('button');
    b.className = 'btn primary';
    b.id = 'mini-continue';
    b.textContent = '계속 ▸';
    b.onclick = closeMini;
    row.appendChild(b);
    ui.mini.querySelector('.card').appendChild(row);
  }

  function closeMini() {
    if (!mini.open) return;
    mini.open = false;
    ui.mini.classList.add('hidden');
    const c = $('mini-continue');
    if (c && c.parentNode) c.parentNode.remove();
    state.phase = 'dialogue';
    if (state.early) { showEnding(true); return; }
    const zoneId = mini.zoneId;
    dlg.stage = 'result';
    closeDialogue();
    advanceStep(zoneId);
  }

  /* ==========================================================================
   * 6-3. 엔딩 도감 (localStorage 수집)
   * ========================================================================*/
  const COL_HINT = {
    oneTeam: '팀워크 74↑ · 멘탈 45↑',
    teamLoss: '팀워크 36↓',
    soloHero: '멘탈 40↓ · 팀워크 60↓',
    execAce: '신뢰 82↑',
    realist: '멘탈 68↑ · 팀워크 45↑',
    grower: '팀워크 64↑ · 멘탈 50↓',
    survivor: '어느 쪽도 극단이 아닌 사흘',
    'early-mental': '멘탈 0 — 번아웃 병가',
    'early-team': '팀워크 0 — 팀 해체',
    'early-trust': '신뢰 0 — 신뢰 실추',
    overtimeSwamp: '사흘 동안 야근 2시간 이상',
    perfectClose: '업무를 하나도 놓치지 않고 7개 이상 완료 (야근 2시간 미만)',
    delegationMaster: '위임 5회 이상 · 팀워크 60↑',
    fieldLead: '외근 3회 이상'
  };

  function readCollection() {
    try {
      const raw = localStorage.getItem(COL_KEY);
      const o = raw ? JSON.parse(raw) : null;
      if (!o || typeof o !== 'object') return { ids: [], seen: {} };
      return {
        ids: Array.isArray(o.ids) ? o.ids.filter((x) => typeof x === 'string') : [],
        seen: (o.seen && typeof o.seen === 'object') ? o.seen : {}
      };
    } catch (e) { return { ids: [], seen: {} }; }
  }

  function writeCollection(c) {
    try { localStorage.setItem(COL_KEY, JSON.stringify(c)); } catch (e) {}
  }

  function recordEnding(id) {
    if (!id) return false;
    const c = readCollection();
    const isNew = c.ids.indexOf(id) < 0;
    if (isNew) {
      c.ids.push(id);
      c.seen[id] = Date.now();
      writeCollection(c);
    }
    updateColBadges();
    return isNew;
  }

  /* v8: 행동 기반 엔딩을 우선순위 중간에 끼운다 — [원팀·팀상실·슈퍼팀장] → 추가 엔딩 → [에이스·현실주의·성장·생존] */
  function finalEndings(isCustom) {
    const extra = (!isCustom && window.OFFICE_OPEN && window.OFFICE_OPEN.ENDINGS_EXTRA) || [];
    if (!extra.length) return ENDINGS;
    const HEAD = ['oneTeam', 'teamLoss', 'soloHero'];
    return ENDINGS.filter((e) => HEAD.includes(e.id)).concat(extra, ENDINGS.filter((e) => !HEAD.includes(e.id)));
  }

  function allEndingEntries() {
    const out = finalEndings(false).map((e) => ({ id: e.id, emoji: e.emoji, title: e.title, color: e.color, kind: 'final' }));
    ['mental', 'team', 'trust'].forEach((k) => {
      const e = EARLY[k];
      if (e) out.push({ id: 'early-' + k, emoji: e.emoji, title: e.title, color: e.color, kind: 'early' });
    });
    return out;
  }

  function updateColBadges() {
    const n = readCollection().ids.length;
    const total = allEndingEntries().length;
    if (ui.hudColCount) ui.hudColCount.textContent = String(n);
    if (ui.introColCount) ui.introColCount.textContent = '(' + n + '/' + total + ')';
    if (ui.colCount) ui.colCount.textContent = n + '/' + total;
  }

  function openCollection(highlight) {
    const c = readCollection();
    ui.colGrid.innerHTML = allEndingEntries().map((e) => {
      const got = c.ids.indexOf(e.id) >= 0;
      let dateStr = '';
      if (got && c.seen[e.id]) {
        const d = new Date(c.seen[e.id]);
        dateStr = d.getFullYear() + '.' + String(d.getMonth() + 1).padStart(2, '0') + '.' + String(d.getDate()).padStart(2, '0');
      }
      return '<div class="col-item' + (got ? '' : ' locked') + (highlight === e.id ? ' new' : '') + '">' +
        '<span class="ci-emoji">' + (got ? e.emoji : '❔') + '</span>' +
        '<span class="ci-body"><span class="ci-title">' + (got ? e.title : '아직 못 본 결말') + '</span>' +
        '<span class="ci-sub">' + (got ? (e.kind === 'early' ? '조기 엔딩 · ' : '') + dateStr + ' 달성' : '힌트 · ' + (COL_HINT[e.id] || '?')) + '</span></span>' +
        (highlight === e.id ? '<span class="col-new-tag">NEW</span>' : '') +
        '</div>';
    }).join('');
    updateColBadges();
    ui.collection.classList.remove('hidden');
    SND.tick();
  }

  function closeCollection() { if (ui.collection) ui.collection.classList.add('hidden'); }

  if (ui.colBtn) ui.colBtn.addEventListener('click', () => openCollection(null));
  if (ui.introCol) ui.introCol.addEventListener('click', () => openCollection(null));
  if (ui.endCol) ui.endCol.addEventListener('click', () => openCollection(state.endingId));
  if ($('btn-col-close')) $('btn-col-close').addEventListener('click', closeCollection);

  /* ==========================================================================
   * 6-9. Gemini API 키 · 브라우저 직접 호출 (BYOK)
   *   - 사용자가 AI Studio에서 받은 키를 이 브라우저(localStorage)에만 둔다.
   *   - 코드·저장소·서버에는 키가 없다 (공개 GitHub Pages 배포 전제).
   *   - 키가 없거나 호출이 실패하면 기존 브라우저 썰 엔진(Mock)으로 그대로 플레이.
   *   - 프롬프트는 server.js의 /api/generate-day · /api/verify-photo와 같은 v4 스키마.
   *   - 모델명은 고정하지 않는다: 후보 목록을 차례로 시도하고, 404(모델 없음)면
   *     ListModels로 그 키에서 실제 쓸 수 있는 모델을 찾아 즉시 재시도한 뒤
   *     성공한 모델명을 localStorage['office-survivor.geminiModel']에 캐시한다.
   * ========================================================================*/
  const GEMINI = (function () {
    const KEY_STORE = 'office-survivor.geminiKey';
    const MODEL_STORE = 'office-survivor.geminiModel';
    const MODEL = 'gemini-2.5-flash'; /* 첫 시도 모델 (후보 1순위) */
    const MODEL_CANDIDATES = [
      'gemini-2.5-flash',
      'gemini-2.0-flash',
      'gemini-2.5-flash-lite',
      'gemini-2.0-flash-lite',
      'gemini-1.5-flash'
    ];
    const API_ROOT = 'https://generativelanguage.googleapis.com/v1beta';
    const BASE = API_ROOT + '/models/' + MODEL + ':generateContent'; /* 호환용(첫 후보 엔드포인트) */
    let activeModel = ''; /* 이번 세션에서 실제로 응답한 모델 */

    /* server.js /api/generate-day 프롬프트 (v4 5구역 + elevator 스키마) */
    const DAY_PROMPT = `
너는 직장인의 회사 하소연을 '팀장의 하루' 게임 데이터로 바꾸는 게임 디자이너다.
사용자는 외식 프랜차이즈 본사 마케팅 팀장이다. 위(부대표·본사)와 아래(팀원 셋), 외부(매장·인플루언서) 사이에서 선택한다.
전투는 없고, 선택으로 멘탈(내 컨디션)·팀워크(팀원 사기)·신뢰(윗선 신뢰)가 바뀐다.

[구역]
- myDesk (09:00 내 자리): 출근 직후 메시지·우선순위, 팀 일 배분
- teamA  (10:30 팀원 자리 A): 주니어 팀원에게 기준을 주고 맡길지, 내가 떠안을지
- pantry  (12:10 탕비실): 신입 팀원 케어와 5분의 여유 + 커피
- meeting (14:00 회의실): 부대표·본사의 수치 압박과 1장 보고
- teamB   (16:40 복도·자판기): 경력 팀원과 현장 변수(일정 변경·발주 마감) 수습

[규칙]
1. myDesk의 첫 대사에는 사용자 썰의 구체적인 상황을 넣어라.
2. 썰의 핵심 인물·사건(팀원·임원·마감·수정·행사·발주 등)이 5개 구역에 자연스럽게 이어져야 한다.
3. 각 구역 choices는 정확히 3개. 서로 트레이드오프가 있어야 한다(한 스탯만 오르지 않게).
4. meeting의 3번째 선택지는 req: "caffeine" 히든 선택지로 둔다(카페인 방어막 보유 시에만 열림).
5. pantry의 2번째 선택지는 photo: true, buff: "caffeine" 으로 둔다(effects는 게임이 고정값으로 덮어쓴다).
6. effects는 mental/team/trust 세 키, -20 ~ +20 정수. label은 20자 이내.
7. resultTitle은 14자 이내, result는 현실적이고 유쾌한 한국어 2줄(\\n) 이내.
8. 회사명·실명·실제 지점명은 쓰지 말고 완전히 일반화한다. 폭력·비하 없이.

[출력 JSON]
{
  "title": "하루 제목",
  "subtitle": "한 줄 요약",
  "keywords": ["반영한 키워드"],
  "zones": {
    "myDesk": { "speaker": "09:02 · 내 자리", "lines": ["...", "..."], "choices": [
      { "label": "...", "effects": { "mental": 2, "team": 7, "trust": 3 }, "resultTitle": "...", "result": "..." } ] },
    "teamA": { "speaker": "10:31 · 팀원 자리 A", "lines": ["..."], "choices": [ ... ] },
    "pantry": { "speaker": "12:10 · 탕비실", "lines": ["..."], "choices": [ ... ] },
    "meeting": { "speaker": "14:03 · 회의실", "lines": ["..."], "choices": [ ... ] },
    "teamB": { "speaker": "16:42 · 복도", "lines": ["..."], "choices": [ ... ] }
  },
  "elevator": { "speaker": "18:30 · 엘리베이터 앞", "lines": ["..."] }
}
`;

    /* server.js /api/verify-photo 프롬프트 ({{CRITERIA}} 자리에 미션 조건) */
    const PHOTO_PROMPT = `
너는 직장인 멘탈 케어 게임의 유쾌한 심판관이다.
사용자가 올린 사진이 아래 미션 조건에 부합하는지 판정하고, 반드시 JSON 형식으로만 답하라.
지나치게 까다롭게 굴지 말고, 직장인의 현실 인증 노력이 보이면 관대하게 통과(true)시켜라.

[미션 조건]
{{CRITERIA}}

출력 JSON 구조:
{
  "pass": true 또는 false,
  "comment": "한국어로 된 재치 있는 한 줄 판정 코멘트 (30자 이내)"
}
`;

    function readKey() {
      try { return String(localStorage.getItem(KEY_STORE) || '').trim(); } catch (e) { return ''; }
    }
    function saveKey(k) {
      const prev = readKey();
      try { localStorage.setItem(KEY_STORE, k); } catch (e) { return false; }
      if (prev !== k) clearModelCache(); /* 키가 바뀌면 캐시된 모델명도 초기화 */
      return true;
    }
    function clearKey() {
      try { localStorage.removeItem(KEY_STORE); } catch (e) { return false; }
      clearModelCache();
      return true;
    }
    function hasKey() { return !!readKey(); }
    function looksValid(k) { return /^AIza[0-9A-Za-z_\-]{20,}$/.test(String(k || '').trim()); }

    /* ---------------- 모델명 캐시 (키가 바뀌면 자동 무효화) ---------------- */
    function keyStamp(k) {
      const s = String(k || '');
      let h = 2166136261;
      for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 16777619) >>> 0;
      }
      return h.toString(36) + ':' + s.length;
    }
    function clearModelCache() {
      activeModel = '';
      try { localStorage.removeItem(MODEL_STORE); } catch (e) { /* 저장 막힘 */ }
    }
    function cacheModel(key, model) {
      if (!model) return;
      activeModel = String(model);
      try { localStorage.setItem(MODEL_STORE, JSON.stringify({ model: activeModel, stamp: keyStamp(key) })); } catch (e) { /* 무시 */ }
    }
    function cachedModel(key) {
      let o = null;
      try { o = JSON.parse(localStorage.getItem(MODEL_STORE) || 'null'); } catch (e) { o = null; }
      if (!o || !o.model) return '';
      if (o.stamp !== keyStamp(key)) { clearModelCache(); return ''; } /* 다른 키의 캐시는 버린다 */
      return String(o.model);
    }
    /* 지금 연결된(또는 연결될) 모델명 — UI 표시용 */
    function currentModel(key) {
      return activeModel || cachedModel(key || readKey()) || '';
    }
    function shortModel(m) { return String(m || '').replace(/^models\//, '').replace(/^gemini-/, ''); }

    /* ---------------- 실제 사용 가능한 모델 목록 (ListModels) ---------------- */
    const MODEL_NOISE = /(embedding|embed|aqa|tts|image|imagen|veo|live|native-audio|audio|robotics|computer-use|learnlm)/i;
    function scoreModel(name) {
      let s = 0;
      if (/flash/i.test(name)) s += 40;
      else if (/pro/i.test(name)) s += 5;
      if (/gemini-3/i.test(name)) s += 25;
      else if (/gemini-2\.5/i.test(name)) s += 20;
      else if (/gemini-2\.0/i.test(name)) s += 16;
      else if (/gemini-1\.5/i.test(name)) s += 10;
      if (/lite/i.test(name)) s -= 3;
      if (/thinking|exp|preview|latest/i.test(name)) s -= 6;
      return s;
    }
    async function listModels(key) {
      const names = [];
      let pageToken = '';
      for (let page = 0; page < 3; page++) {
        let url = API_ROOT + '/models?pageSize=100&key=' + encodeURIComponent(key);
        if (pageToken) url += '&pageToken=' + encodeURIComponent(pageToken);
        let res;
        try { res = await fetch(url, { method: 'GET' }); } catch (e) { return { ok: false, code: 'network', models: names }; }
        if (!res.ok) return { ok: false, code: 'http-' + res.status, status: res.status, models: names };
        let body = null;
        try { body = await res.json(); } catch (e) { body = null; }
        const arr = (body && body.models) || [];
        arr.forEach((m) => {
          const name = String((m && m.name) || '').replace(/^models\//, '');
          const methods = (m && m.supportedGenerationMethods) || [];
          if (!name || methods.indexOf('generateContent') < 0) return;
          if (MODEL_NOISE.test(name)) return;
          names.push(name);
        });
        pageToken = (body && body.nextPageToken) || '';
        if (!pageToken) break;
      }
      names.sort((a, b) => scoreModel(b) - scoreModel(a));
      return { ok: true, models: names };
    }
    function mask(k) {
      k = String(k || '');
      if (!k) return '';
      return k.length > 10 ? k.slice(0, 4) + '••••' + k.slice(-4) : '••••';
    }

    /* 사용자에게 보여줄 짧은 실패 이유 */
    function explain(status, body) {
      const msg = (body && body.error && body.error.message) || '';
      if (status === 400 && /api key not valid|api_key_invalid|invalid api key/i.test(msg)) return 'API 키가 유효하지 않아요';
      if (status === 400) return '요청이 거부됐어요(400)';
      if (status === 401 || status === 403) return '키 권한·제한을 확인해 주세요(' + status + ')';
      if (status === 404) return '모델을 찾지 못했어요(404)';
      if (status === 429) return '무료 할당량을 다 썼어요(429)';
      if (status >= 500) return 'Gemini 서버 일시 오류(' + status + ')';
      return 'Gemini 호출 실패(' + status + ')';
    }

    /* 응답이 ```json 울타리로 감싸여 와도 읽도록 */
    function parseJson(text) {
      let t = String(text || '').trim();
      t = t.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
      try { return JSON.parse(t); } catch (e) { /* 아래에서 한 번 더 */ }
      const a = t.indexOf('{'), b = t.lastIndexOf('}');
      if (a >= 0 && b > a) {
        try { return JSON.parse(t.slice(a, b + 1)); } catch (e) { /* 포기 */ }
      }
      return null;
    }

    /* 모델 1개 호출 — 키는 URL 쿼리로만 쓰고 어디에도 남기지 않는다 */
    async function requestModel(key, model, payload) {
      const url = API_ROOT + '/models/' + encodeURIComponent(model) + ':generateContent?key=' + encodeURIComponent(key);
      let res;
      try {
        res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
      } catch (e) {
        return { ok: false, code: 'network', error: '네트워크 연결에 실패했어요' };
      }
      let text = '';
      try { text = await res.text(); } catch (e) { /* 본문 없음 */ }
      let body = null;
      try { body = text ? JSON.parse(text) : null; } catch (e) { body = null; }
      if (!res.ok) {
        return { ok: false, code: 'http-' + res.status, status: res.status, error: explain(res.status, body), raw: text.slice(0, 200) };
      }
      const block = body && body.promptFeedback && body.promptFeedback.blockReason;
      if (block) return { ok: false, code: 'blocked', error: '요청이 안전 정책으로 차단됐어요(' + block + ')' };
      const cand = (body && body.candidates && body.candidates[0]) || null;
      const parts = (cand && cand.content && cand.content.parts) || [];
      const out = parts.map((p) => (p && p.text) || '').join('');
      if (!out) {
        const fr = cand && cand.finishReason;
        if (fr === 'MAX_TOKENS') return { ok: false, code: 'truncated', error: '응답이 길어 잘렸어요 — 썰을 조금 짧게' };
        if (fr === 'SAFETY') return { ok: false, code: 'safety', error: '안전 필터에 걸렸어요' };
        return { ok: false, code: 'empty', error: 'AI가 빈 응답을 보냈어요' };
      }
      return { ok: true, text: out, model: model };
    }

    /* 자동 모델 탐색 & 폴백
       1) 캐시된 모델(또는 첫 후보)로 호출
       2) 404면 ListModels로 이 키에서 실제 쓸 수 있는 모델을 조회해 즉시 재시도
       3) 그래도 안 되면 남은 기본 후보를 차례로 시도
       4) 성공한 모델명을 캐시 (다음 호출은 한 번에 성공)
       404 이외의 실패(권한·할당량·네트워크)는 모델 문제가 아니므로 그대로 돌려준다. */
    async function request(key, payload) {
      if (!key) return { ok: false, code: 'no-key', error: '키가 없어요' };
      if (activeModel) { /* 세션에서 이미 성공한 모델이 있으면 그것부터 */
        const hit = await requestModel(key, activeModel, payload);
        if (hit.ok || hit.status !== 404) return hit;
        clearModelCache();
      }
      const tried = Object.create(null);
      const order = [];
      let last = null;

      async function attempt(model) {
        if (!model || tried[model]) return null;
        tried[model] = true;
        order.push(model);
        const r = await requestModel(key, model, payload);
        if (r && r.ok) cacheModel(key, model);
        return r;
      }

      let first = cachedModel(key) || MODEL;
      {
        const r = await attempt(first);
        if (r && (r.ok || r.status !== 404)) return r;
        last = r;
        if (r && r.status === 404 && first !== MODEL) clearModelCache(); /* 낡은 모델명은 버린다 */
      }

      if (last && last.status === 404) {
        const listed = await listModels(key);
        if (listed.ok) {
          const picks = listed.models.slice(0, 8); /* 목록이 많아도 앞쪽 8개까지만 시도 */
          for (let i = 0; i < picks.length; i++) {
            const r = await attempt(picks[i]);
            if (!r) continue;
            if (r.ok || r.status !== 404) return r;
            last = r;
          }
        } else if (listed.status === 401 || listed.status === 403) {
          return { ok: false, code: listed.code, status: listed.status, error: explain(listed.status, null) };
        }
      }

      for (let i = 0; i < MODEL_CANDIDATES.length; i++) {
        const r = await attempt(MODEL_CANDIDATES[i]);
        if (!r) continue;
        if (r.ok || r.status !== 404) return r;
        last = r;
      }

      const out = Object.assign({}, last || { ok: false, code: 'unknown', error: 'Gemini 호출에 실패했어요' });
      if (order.length > 1) out.error = String(out.error || 'Gemini 호출 실패') + ' · 시도한 모델 ' + order.length + '개';
      out.tried = order;
      return out;
    }

    async function generateDay(storyText) {
      const key = readKey();
      if (!key) return { ok: false, code: 'no-key', error: '키가 없어요' };
      const r = await request(key, {
        contents: [{ role: 'user', parts: [{ text: DAY_PROMPT + '\n\n[사용자 회사 썰]\n' + String(storyText).slice(0, 2000) }] }],
        generationConfig: { responseMimeType: 'application/json', temperature: 0.85 }
      });
      if (!r.ok) return r;
      const data = parseJson(r.text);
      if (!data || typeof data !== 'object') return { ok: false, code: 'parse', error: 'AI 응답을 JSON으로 읽지 못했어요', model: r.model };
      return { ok: true, data: data, model: r.model };
    }

    async function verifyPhoto(base64, mimeType, criteria) {
      const key = readKey();
      if (!key) return { ok: false, code: 'no-key', error: '키가 없어요' };
      const r = await request(key, {
        contents: [{
          role: 'user',
          parts: [
            { text: PHOTO_PROMPT.replace('{{CRITERIA}}', criteria || '') },
            { inlineData: { mimeType: mimeType || 'image/jpeg', data: base64 } }
          ]
        }],
        generationConfig: { responseMimeType: 'application/json', temperature: 0.4 }
      });
      if (!r.ok) return r;
      const data = parseJson(r.text);
      if (!data || typeof data.pass !== 'boolean') return { ok: false, code: 'parse', error: 'AI 판정을 읽지 못했어요', model: r.model };
      return { ok: true, data: { pass: !!data.pass, comment: String(data.comment || '').slice(0, 60) }, model: r.model };
    }

    /* 키 저장 직후 연결 확인 — 가장 작은 호출로 실제 모델명까지 확인한다 */
    async function probe() {
      const key = readKey();
      if (!key) return { ok: false, code: 'no-key', error: '키가 없어요' };
      const r = await request(key, {
        contents: [{ role: 'user', parts: [{ text: 'ping — reply with OK only' }] }],
        generationConfig: { temperature: 0, maxOutputTokens: 32 }
      });
      if (!r.ok) return r;
      return { ok: true, model: r.model };
    }

    return {
      KEY_STORE: KEY_STORE,
      MODEL_STORE: MODEL_STORE,
      MODEL: MODEL,
      MODEL_CANDIDATES: MODEL_CANDIDATES,
      API_ROOT: API_ROOT,
      BASE: BASE,
      DAY_PROMPT: DAY_PROMPT,
      PHOTO_PROMPT: PHOTO_PROMPT,
      getKey: readKey,
      save: saveKey,
      clear: clearKey,
      hasKey: hasKey,
      looksValid: looksValid,
      mask: mask,
      currentModel: currentModel,
      shortModel: shortModel,
      clearModelCache: clearModelCache,
      listModels: listModels,
      probe: probe,
      generateDay: generateDay,
      verifyPhoto: verifyPhoto
    };
  })();

  /* ---------------- 키 UI (썰 모달 상단 · 인트로/사진 모달의 🔑 모달) ---------------- */
  let keyErrorMsg = '';

  function keyBoxHtml() {
    return '<div class="key-box">' +
      '<div class="key-head">' +
        '<span class="key-title">🔑 Gemini AI 키 <span class="key-mode" data-key-status>🎮 자체 조립 모드</span></span>' +
        '<a class="key-link" href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer">키 발급 ↗</a>' +
      '</div>' +
      '<div class="key-row">' +
        '<input class="key-input" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" ' +
          'placeholder="AIza... 키 붙여넣기" aria-label="Gemini API 키" />' +
        '<button type="button" class="btn tiny" data-key-act="save">저장</button>' +
        '<button type="button" class="btn tiny ghost" data-key-act="clear">삭제</button>' +
      '</div>' +
      '<div class="key-note" data-key-note>키 없이도 플레이됩니다 — 자체 썰 엔진이 하루를 만듭니다.</div>' +
    '</div>';
  }

  function initKeyUI() {
    document.querySelectorAll('[data-key-slot]').forEach((el) => { el.innerHTML = keyBoxHtml(); });

    document.addEventListener('click', (e) => {
      const open = e.target && e.target.closest ? e.target.closest('[data-open-key]') : null;
      if (open) { openKeyModal(); return; }
      const act = e.target && e.target.closest ? e.target.closest('[data-key-act]') : null;
      if (act) { handleKeyAction(act.getAttribute('data-key-act'), act.closest('.key-box')); }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      const t = e.target;
      if (t && t.classList && t.classList.contains('key-input')) {
        e.preventDefault();
        handleKeyAction('save', t.closest('.key-box'));
      }
    });

    $('btn-key-close').addEventListener('click', closeKeyModal);
    refreshKeyUI();
  }

  function openKeyModal() {
    const m = $('key-modal');
    if (m) m.classList.remove('hidden');
  }
  function closeKeyModal() {
    const m = $('key-modal');
    if (m) m.classList.add('hidden');
  }

  function setKeyNote(box, text, cls) {
    if (!box) return;
    const note = box.querySelector('[data-key-note]');
    if (!note) return;
    note.classList.remove('ok', 'warn');
    if (cls) note.classList.add(cls);
    note.textContent = text;
  }

  function handleKeyAction(act, box) {
    if (!box) return;
    if (act === 'save') {
      const input = box.querySelector('.key-input');
      const k = (input && input.value ? input.value : '').trim();
      if (!k) { setKeyNote(box, '키를 붙여넣어 주세요. (없으면 🎮 자체 조립 모드로 플레이)', 'warn'); return; }
      if (!GEMINI.looksValid(k)) { setKeyNote(box, 'Google AI Studio에서 복사한 키(AIza로 시작, 30자 이상)를 붙여넣어 주세요.', 'warn'); return; }
      if (!GEMINI.save(k)) { setKeyNote(box, '이 브라우저에서는 저장이 막혀 있어요(시크릿 모드 등).', 'warn'); return; }
      if (input) input.value = '';
      keyErrorMsg = '';
      refreshKeyUI('저장됨 · ' + GEMINI.mask(k) + ' · ⚡ Gemini 연결 확인 중...');
      toast('⚡ Gemini AI 연결 — 키는 이 브라우저에만 저장됩니다', 2600);
      GEMINI.probe().then((pr) => {
        if (!GEMINI.hasKey()) return; /* 그 사이 키를 지웠으면 무시 */
        if (pr && pr.ok) {
          keyErrorMsg = '';
          refreshKeyUI('⚡ Gemini AI 연결됨 (' + pr.model + ') — 하루·사진 판정 준비 완료');
        } else if (pr) {
          markKeyError(pr.error || 'AI 호출 실패');
        }
      });
      return;
    }
    if (act === 'clear') {
      GEMINI.clear();
      keyErrorMsg = '';
      const input = box.querySelector('.key-input');
      if (input) input.value = '';
      refreshKeyUI('키를 지웠습니다 — 🎮 자체 조립 모드로 플레이합니다');
      toast('🔑 키 삭제 — 자체 조립 모드', 2000);
    }
  }

  function markKeyError(text) {
    keyErrorMsg = text || 'AI 호출 실패';
    refreshKeyUI();
  }
  function clearKeyError() {
    if (!keyErrorMsg) return;
    keyErrorMsg = '';
    refreshKeyUI();
  }

  function refreshKeyUI(overrideNote) {
    const on = GEMINI.hasKey();
    const masked = GEMINI.mask(GEMINI.getKey());
    const err = on && !!keyErrorMsg;
    const model = on ? GEMINI.currentModel() : '';

    document.querySelectorAll('[data-key-status]').forEach((el) => {
      el.classList.toggle('on', on && !err);
      el.classList.toggle('err', err);
      el.textContent = !on ? '🎮 자체 조립 모드'
        : (err ? '⚠️ 키 확인 필요' : ('⚡ Gemini AI 활성' + (model ? ' (' + model + ')' : '')));
    });
    document.querySelectorAll('[data-key-note]').forEach((el) => {
      el.classList.remove('ok', 'warn');
      if (overrideNote) {
        el.textContent = overrideNote;
        el.classList.add(on ? 'ok' : 'warn');
      } else if (err) {
        el.textContent = '⚠️ ' + keyErrorMsg + ' · 키를 다시 저장하거나 자체 조립 모드로 플레이하세요';
        el.classList.add('warn');
      } else if (on) {
        el.textContent = '저장됨 · ' + masked + ' · ' + (model ? '연결 모델 ' + model + ' · ' : '') +
          '이 브라우저(localStorage)에만 보관 · 서버로 보내지 않습니다';
        el.classList.add('ok');
      } else {
        el.textContent = '키 없이도 플레이됩니다 — 자체 썰 엔진이 하루를 만듭니다.';
      }
    });

    const introBtn = $('btn-intro-key');
    if (introBtn) introBtn.textContent = on && !err ? '🔑 AI 키 ⚡' : '🔑 AI 키';

    const photoAi = $('photo-ai');
    if (photoAi) {
      photoAi.innerHTML = on
        ? '⚡ Gemini Vision 판정 켜짐' + (model ? ' (' + model + ')' : '') + ' · <button type="button" class="linkish" data-open-key="1">키 변경</button>'
        : '🎮 자체 판정(Mock) · 사진은 무조건 통과 · <button type="button" class="linkish" data-open-key="1">🔑 AI 키 넣기</button>';
    }
  }

  /* 사진을 최대 maxSide px JPEG로 줄여 Vision 전송량을 낮춘다 */
  function shrinkPhoto(file, maxSide) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        try {
          const sw = img.naturalWidth || img.width || 1;
          const sh = img.naturalHeight || img.height || 1;
          const r = Math.min(1, maxSide / Math.max(sw, sh));
          const w = Math.max(1, Math.round(sw * r));
          const h = Math.max(1, Math.round(sh * r));
          const cv = document.createElement('canvas');
          cv.width = w; cv.height = h;
          const cx = cv.getContext('2d');
          cx.fillStyle = '#ffffff';
          cx.fillRect(0, 0, w, h);
          cx.drawImage(img, 0, 0, w, h);
          const dataUrl = cv.toDataURL('image/jpeg', 0.85);
          const base64 = String(dataUrl).split(',')[1] || '';
          resolve({ base64: base64, mimeType: 'image/jpeg', width: w, height: h, bytes: Math.round(base64.length * 0.75) });
        } catch (err) {
          reject(err);
        } finally {
          URL.revokeObjectURL(url);
        }
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('사진을 읽지 못했어요. 다른 사진으로 시도해 주세요.'));
      };
      img.src = url;
    });
  }

  /* ==========================================================================
   * 7. 현실 인증 (카페인 방어막)
   * ========================================================================*/
  /* 정적 호스팅(GitHub Pages 등)에서는 /api 가 없으므로 POST를 시도하지 않는다
     → 콘솔 에러 없이 Mock 엔진으로 바로 폴백 */
  const API_ON = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname) ||
    document.documentElement.dataset.api === '1';

  async function postApi(url, payload) {
    if (!API_ON) return { offline: true, status: 0, data: null };
    let res;
    try {
      res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
    } catch (err) {
      return { offline: true, status: 0, data: null };
    }
    let body = null;
    try {
      const text = await res.text();
      body = text ? JSON.parse(text) : null;
    } catch (err) {
      body = null; // 정적 호스팅의 HTML 404/405
    }
    if (body && typeof body === 'object') {
      const errMsg = !res.ok && (body.error || body.detail);
      return { offline: false, status: res.status, data: body, error: errMsg || null };
    }
    return { offline: true, status: res.status, data: null };
  }

  function fileToBase64(file) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve({ base64: String(r.result).split(',')[1], mimeType: file.type || 'image/jpeg' });
      r.onerror = reject;
      r.readAsDataURL(file);
    });
  }

  const PHOTO_CRITERIA = 'A photo of a coffee cup, beverage can, tumbler or bottle held in hand or on a desk. Not a screen, ID card or document.';

  function openPhoto(ch) {
    dlg.photoChoice = ch;
    state.phase = 'photo';
    ui.photoStatus.textContent = '';
    ui.photoPreview.innerHTML = '☕';
    /* v7: 보상 문구를 실제 적용될 증감(상한 곡선 반영)에서 만든다 — 문구와 효과가 어긋나지 않게 */
    $('photo-desc').innerHTML = '지금 손에 든 컵이나 음료를 찍어 올리면 <b>카페인 방어막</b>이 전개됩니다.\n' +
      '<b>' + hintFor(ch) + '</b>, 그리고 오후 회의실에서 히든 선택지가 열립니다.';
    $('btn-photo-mock').classList.add('hidden');
    $('btn-photo-shot').disabled = false;
    refreshKeyUI();
    ui.photoModal.classList.remove('hidden');
    ui.cameraInput.value = '';
  }

  function closePhoto(cancelled) {
    ui.photoModal.classList.add('hidden');
    $('btn-photo-mock').classList.add('hidden');
    $('btn-photo-shot').disabled = false;
    if (state.phase === 'photo') {
      state.phase = 'dialogue';
      if (cancelled || !dlg.choice) {
        if (dlg.mode === 'action') {
          /* v8: 구역 행동(사진 인증)을 취소하면 구역 메뉴로 돌아간다 — 하루 한 번 기회는 돌려준다 */
          const a = zoneActions(dlg.zoneId).find((x) => x.photo);
          if (a) state.used[a.id] = false;
          state.counters.coffee = Math.max(0, state.counters.coffee - 1);
          openZoneMenu(dlg.zoneId);
          return;
        }
        dlg.stage = 'choices';
        renderChoices();
      }
    }
  }

  $('btn-photo-close').addEventListener('click', () => closePhoto(true));
  $('btn-photo-shot').addEventListener('click', () => ui.cameraInput.click());

  function applyPhotoPass(file, comment) {
    if (file) ui.photoPreview.innerHTML = '<img alt="인증 사진" src="' + URL.createObjectURL(file) + '">';
    ui.photoStatus.textContent = '✅ 인증 성공! ' + (comment || '');
    $('btn-photo-mock').classList.add('hidden');
    $('btn-photo-shot').disabled = false;
    setTimeout(() => {
      ui.photoModal.classList.add('hidden');
      state.phase = 'dialogue';
      resetStepForPhoto();
      applyChoice(dlg.photoChoice);
      toast('☕ 카페인 방어막 전개 — 회의실 히든 선택지 해금', 2600);
    }, 700);
  }

  /* AI 판정이 막혔을 때 사용자가 직접 고르는 자체 판정 통과 */
  $('btn-photo-mock').addEventListener('click', () => {
    applyPhotoPass(null, '[자체 판정] 컵 사진 확인 — 방어막 전개!');
  });

  ui.cameraInput.addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    $('btn-photo-shot').disabled = true;
    $('btn-photo-mock').classList.add('hidden');
    ui.photoStatus.textContent = 'AI가 현실 인증 사진을 판독하는 중...';
    let result = null;
    let failNote = '';

    /* 1) 이 브라우저에 Gemini 키가 있으면 → 압축한 사진을 Vision으로 직접 판정 */
    if (GEMINI.hasKey()) {
      try {
        const shot = await shrinkPhoto(file, 1024);
        const r = await GEMINI.verifyPhoto(shot.base64, shot.mimeType, PHOTO_CRITERIA);
        if (r.ok) { result = r.data; clearKeyError(); refreshKeyUI(); }
        else { failNote = r.error; markKeyError(r.error); }
      } catch (err) {
        failNote = (err && err.message) || '사진 처리 중 오류';
      }
    }

    /* 2) 로컬 Node 서버 모드(/api/verify-photo) — 기존과 동일하게 호환 */
    if (!result) {
      try {
        const { base64, mimeType } = await fileToBase64(file);
        const res = await postApi('/api/verify-photo', {
          imageBase64: base64,
          mimeType,
          criteria: PHOTO_CRITERIA
        });
        if (res.error) throw new Error(res.error);
        if (!res.offline && res.data) result = res.data;
      } catch (err) {
        failNote = failNote || (err && err.message) || '';
      }
    }

    /* 3) 키가 없으면 기존처럼 Mock 통과 (정적 호스팅 데모) */
    if (!result && !GEMINI.hasKey()) {
      result = { pass: true, comment: '[Mock] 브라우저 데모 인증 완료!' };
    }

    try {
      if (result && result.pass) {
        applyPhotoPass(file, result.comment || '');
      } else if (result) {
        ui.photoStatus.textContent = '❌ 인증 실패: ' + ((result && result.comment) || '컵이나 음료가 보이지 않아요.');
        $('btn-photo-shot').disabled = false;
        $('btn-photo-mock').classList.remove('hidden');
      } else {
        ui.photoStatus.textContent = '❌ AI 판정 실패 — ' + (failNote || '키를 확인하고 다시 찍어 주세요.') +
          ' · 위 「키 변경」에서 키를 고치거나, 아래 「자체 판정으로 통과」를 누를 수 있어요.';
        $('btn-photo-shot').disabled = false;
        $('btn-photo-mock').classList.remove('hidden');
      }
    } finally {
      ui.cameraInput.value = '';
    }
  });

  function resetStepForPhoto() {
    // 사진 인증은 탕비실 이벤트의 선택지이므로 결과 화면으로 이어간다
    dlg.stage = 'result';
  }

  /* ==========================================================================
   * 8. 타임라인 / 시간
   * ========================================================================*/
  function setHourTarget(h) { state.hourTarget = h; }

  /* ==========================================================================
   * 9. 하루 시작 / 썰로 만들기 / 엔딩
   * ========================================================================*/
  /* ---------------- 세이브 / 로드 (localStorage) ---------------- */
  function saveGame() {
    if (state.isCustom || state.phase === 'ending') return;
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify({
        v: 4,
        dayIndex: state.dayIndex,
        stats: state.stats,
        flags: state.flags,
        caffeine: state.caffeine,
        log: state.log,
        step: state.step,
        crew: state.crew,
        miniDone: state.miniDone,
        /* v8 열린 하루 — 키 이름·v:4는 그대로, 필드만 추가 (없으면 기본값) */
        clock: state.clock,
        px: Math.round(player.x),
        tasks: state.tasks.map((t) => ({ id: t.id, progress: t.progress, owner: t.owner, done: t.done, missed: t.missed })),
        beats: state.beats,
        used: state.used,
        coached: state.coached,
        fired: state.fired,
        counters: state.counters,
        leavePrompted: state.leavePrompted
      }));
    } catch (e) { /* 저장이 막힌 브라우저는 그냥 진행 */ }
  }

  function validSave(s, ver) {
    if (!s || s.v !== ver) return false;
    if (typeof s.dayIndex !== 'number' || s.dayIndex < 0 || s.dayIndex > 2) return false;
    if (!s.stats || typeof s.stats.mental !== 'number') return false;
    return true;
  }

  function readSave() {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (raw) {
        const s = JSON.parse(raw);
        if (validSave(s, 4)) {
          if (!s.crew || typeof s.crew.lee !== 'number') s.crew = Object.assign({}, C.CREW_START);
          if (!s.miniDone || typeof s.miniDone !== 'object') s.miniDone = {};
          return s;
        }
      }
      // v3 저장이 남아 있으면 이어받는다 (팀 컨디션은 기본값으로)
      const old = localStorage.getItem(SAVE_KEY_OLD);
      if (old) {
        const s = JSON.parse(old);
        if (validSave(s, 3)) {
          s.v = 4;
          s.crew = Object.assign({}, C.CREW_START);
          s.miniDone = {};
          return s;
        }
      }
      return null;
    } catch (e) { return null; }
  }

  function clearSave() {
    try { localStorage.removeItem(SAVE_KEY); localStorage.removeItem(SAVE_KEY_OLD); } catch (e) {}
    state.pendingSave = null;
  }

  function placePlayerAt(index) {
    const z = ZONES[clamp(index, 0, ELEVATOR_INDEX)];
    player.x = zoneCenter(z) - 30;
    player.dir = 1;
    player.walk = 0;
    player.hold = 0;
    const maxCam = Math.max(0, WORLD_WIDTH - view.w);
    camera.x = view.w >= WORLD_WIDTH ? (WORLD_WIDTH - view.w) / 2 : clamp(player.x - view.w / 2, 0, maxCam);
  }

  function closeAllModals() {
    ui.dialogue.classList.add('hidden');
    ui.dlgChoices.innerHTML = '';
    ui.dlgActions.innerHTML = '';
    ui.ending.classList.add('hidden');
    ui.daysum.classList.add('hidden');
    ui.photoModal.classList.add('hidden');
    ui.storyModal.classList.add('hidden');
    ui.intro.classList.add('hidden');
    setPadsVisible(true);
  }

  /* ---------------- 하루 흐름 ---------------- */
  function applyDay(index) {
    state.dayIndex = index;
    state.day = DAYS[index];
    state.isCustom = false;
    state.step = 0;
    state.caffeine = false;
    state.phase = 'explore';
    state.displayHour = 9;
    state.hourTarget = 9;
    state.dayLog = [];
    state.dayStart = { mental: state.stats.mental, team: state.stats.team, trust: state.stats.trust };
    state.endingId = null;
    state.early = null;
    dlg.zoneId = null;
    dlg.stage = 'lines';
    dlg.choice = null;
    dlg.photoChoice = null;
    if (index > 0) {
      // 밤 사이 팀원도 조금씩 회복한다
      for (const m of CREW) state.crew[m.id] = clamp(state.crew[m.id] + 4, 0, 100);
    }
    initOpenDay();
    placePlayerAt(0);
    closeAllModals();
    refreshHud();
    updateProximity();
    toast('📖 ' + state.day.badge + ' · ' + state.day.weekday + '요일 — ' + state.day.title, 3200);
    const intro = openDef().intro;
    if (intro) setTimeout(() => toast('🗓️ ' + intro, 3600), 3300);
    else setTimeout(() => toast('🗓️ 순서는 자유 — 시간이 자원이다. 업무 보드를 보고 움직이자', 3600), 3300);
  }

  function startNewGame(customDay) {
    state.stats = { mental: START.mental, team: START.team, trust: START.trust };
    state.flags = {};
    state.log = [];
    state.crew = Object.assign({}, C.CREW_START);
    state.miniDone = {};
    state.lastMini = null;
    state.counters = { outside: 0, delegated: 0, overtimeMin: 0, tasksDone: 0, tasksMissed: 0, beatsMissed: 0, coffee: 0 };
    clearSave();
    if (customDay) {
      state.day = customDay;
      state.isCustom = true;
      state.dayIndex = 0;
      state.step = 0;
      state.caffeine = false;
      state.phase = 'explore';
      state.displayHour = 9;
      state.hourTarget = 9;
      state.dayLog = [];
      state.dayStart = { mental: state.stats.mental, team: state.stats.team, trust: state.stats.trust };
      state.endingId = null;
      state.early = null;
      initOpenDay();
      placePlayerAt(0);
      closeAllModals();
      refreshHud();
      updateProximity();
      toast('📝 ' + customDay.title, 3200);
      return;
    }
    applyDay(0);
  }

  function continueGame() {
    const s = state.pendingSave || readSave();
    if (!s) { startNewGame(); return; }
    ui.intro.classList.add('hidden');
    state.stats = { mental: s.stats.mental, team: s.stats.team, trust: s.stats.trust };
    state.flags = s.flags || {};
    state.log = Array.isArray(s.log) ? s.log : [];
    state.caffeine = !!s.caffeine;
    applyDay(s.dayIndex);
    state.crew = Object.assign({}, C.CREW_START, s.crew || {});
    state.miniDone = s.miniDone || {};
    state.step = clamp(s.step | 0, 0, ELEVATOR_INDEX);
    state.dayLog = state.log.filter((e) => e.day === s.dayIndex + 1);
    state.dayStart = { mental: state.stats.mental, team: state.stats.team, trust: state.stats.trust };
    if (s.counters) state.counters = Object.assign(state.counters, s.counters);
    if (typeof s.clock === 'number') {
      /* v8 저장: 시계·업무·사건 상태 복원 */
      state.clock = clamp(s.clock, DAY_START, HARD_END);
      (s.tasks || []).forEach((st) => {
        const t = state.tasks.find((x) => x.id === st.id);
        if (t) Object.assign(t, { progress: st.progress || 0, owner: st.owner || t.owner, done: !!st.done, missed: !!st.missed });
      });
      if (s.beats) Object.keys(s.beats).forEach((z) => { if (state.beats[z]) state.beats[z] = s.beats[z]; });
      state.used = s.used || {};
      state.coached = s.coached || {};
      state.fired = s.fired || {};
      state.leavePrompted = !!s.leavePrompted;
      placePlayerAt(0);
      if (typeof s.px === 'number') player.x = clamp(s.px, 70, WORLD_WIDTH - 70);
    } else {
      /* v7 이전 저장(순서식): 지나온 구역의 사건은 끝난 것으로, 시계는 그 구역 시각으로 */
      ZONES.forEach((z, i) => { if (i < state.step && state.beats[z.id]) state.beats[z.id] = 'done'; });
      state.clock = Math.max(DAY_START, Math.round(ZONES[state.step].hour * 60));
      placePlayerAt(state.step);
    }
    state.hourTarget = state.displayHour = state.clock / 60;
    renderBoard();
    refreshHud();
    updateProximity();
    toast('💾 이어서 — ' + state.day.badge + ' ' + fmtClock(state.clock), 2800);
  }

  function refreshIntro() {
    state.pendingSave = readSave();
    const s = state.pendingSave;
    const startBtn = $('btn-start');
    const newBtn = $('btn-newgame');
    const hint = $('intro-hint');
    if (s) {
      startBtn.textContent = '이어서 하기 · ' + (s.dayIndex + 1) + '일차';
      if (hint) hint.textContent = '저장된 하루가 있어요 · ' + (s.dayIndex + 1) + '일차 ' +
        (typeof s.clock === 'number' ? fmtClock(s.clock) : ZONES[clamp(s.step | 0, 0, ELEVATOR_INDEX)].timeLabel);
      if (newBtn) newBtn.classList.remove('hidden');
    } else {
      startBtn.textContent = '출근하기 · 1일차 09:00';
      if (hint) hint.textContent = '진행은 자동으로 저장돼요';
      if (newBtn) newBtn.classList.add('hidden');
    }
  }

  $('btn-start').addEventListener('click', () => {
    if (state.pendingSave) continueGame();
    else startNewGame();
  });

  if ($('btn-newgame')) {
    $('btn-newgame').addEventListener('click', () => { clearSave(); startNewGame(); });
  }

  function openStory() {
    state.phase = 'story';
    ui.storyStatus.textContent = '';
    ui.storyModal.classList.remove('hidden');
    setTimeout(() => ui.storyText.focus(), 60);
  }
  function closeStory() {
    ui.storyModal.classList.add('hidden');
    if (state.phase === 'story') state.phase = 'explore';
  }

  $('btn-story').addEventListener('click', openStory);
  $('btn-story-close').addEventListener('click', closeStory);
  document.querySelectorAll('#story-chips .chip').forEach((c) => {
    c.addEventListener('click', () => { ui.storyText.value = c.dataset.sample || ''; ui.storyText.focus(); });
  });

  $('btn-story-build').addEventListener('click', async () => {
    const text = ui.storyText.value.trim();
    if (text.length < 4) {
      ui.storyStatus.textContent = '회사에서 있었던 일을 한 줄 이상 적어주세요.';
      return;
    }
    const buildBtn = $('btn-story-build');
    buildBtn.disabled = true;

    let day = null;
    let failNote = '';
    let fromAI = '';

    /* 1) 브라우저에 키가 있으면 → Gemini REST를 직접 호출 (BYOK) */
    if (GEMINI.hasKey()) {
      const m0 = GEMINI.currentModel();
      ui.storyStatus.textContent = '⚡ Gemini AI' + (m0 ? '(' + m0 + ')' : '') + '가 썰로 하루를 구성하는 중... (10~20초)';
      const r = await GEMINI.generateDay(text);
      if (r.ok) {
        day = ensureDayRules(normalizeDay(r.data));
        fromAI = '⚡ Gemini AI' + (r.model ? '(' + GEMINI.shortModel(r.model) + ')' : '') + '가 만든 하루';
        clearKeyError();
      } else {
        failNote = r.error;
        markKeyError(r.error);
      }
    } else {
      ui.storyStatus.textContent = 'AI가 당신의 썰로 하루 5개 구역을 구성하는 중...';
    }

    /* 2) 로컬 Node 서버 모드(/api/generate-day) — 기존과 동일하게 호환 */
    if (!day) {
      try {
        const res = await postApi('/api/generate-day', { storyText: text });
        if (res.error) throw new Error(res.error);
        if (!res.offline && res.data && !res.data.use_client_fallback && (res.data.zones || res.data.events)) {
          day = ensureDayRules(normalizeDay(res.data));
          fromAI = '🖥️ 서버 AI가 만든 하루';
        }
      } catch (err) {
        failNote = failNote || (err && err.message) || 'AI 생성 실패';
      }
    }

    /* 3) 둘 다 없으면 브라우저 썰 엔진 */
    if (!day) day = ensureDayRules(normalizeDay(C.buildMockDay(text)));
    const usedAI = !!fromAI;

    ui.storyModal.classList.add('hidden');
    const custom = day.isCustom ? day : normalizeDay(day);
    startNewGame(custom);
    const kw = (day.keywords && day.keywords.length) ? ' · 키워드: ' + day.keywords.join(', ') : '';
    if (usedAI) toast(fromAI + ' · ' + day.title + kw, 3200);
    else if (failNote) toast('⚠️ Gemini 실패 — ' + failNote + ' · 자체 조립 모드로 하루를 만듭니다', 3800);
    else toast('🎮 자체 조립 모드 · ' + day.title + kw, 3200);
    buildBtn.disabled = false;
  });

  /* AI 응답이 규칙(탕비실 사진 선택지·회의실 카페인 히든)을 빠뜨려도 게임이 멈추지 않게 보정 */
  function ensureDayRules(day) {
    if (!day || !day.zones) return day;
    const pantry = day.zones.pantry;
    if (pantry && pantry.choices) {
      let photo = pantry.choices.find((c) => c && c.photo);
      if (!photo) {
        photo = pantry.choices[1] || pantry.choices[0];
        if (photo) { photo.photo = true; photo.buff = 'caffeine'; }
      }
      if (photo) {
        photo.photo = true;
        photo.buff = 'caffeine';
        photo.effects = Object.assign({}, C.PHOTO_EFFECT); /* v7: 내장 1일차와 같은 보상(0.7배 적용값) */
        photo.hint = C.effHint(photo.effects);
        photo.resultTitle = photo.resultTitle && /사진|컵|카페인/.test(photo.resultTitle) ? photo.resultTitle : '☕ 카페인 방어막 전개';
        photo.result = '지금 손에 든 컵을 찍어 올렸다.\n화면에 [카페인 방어막]이 전개됐다.';
      }
    }
    const meeting = day.zones.meeting;
    if (meeting && meeting.choices && meeting.choices.length) {
      const hasHidden = meeting.choices.some((c) => c && c.req === 'caffeine');
      if (!hasHidden) {
        const target = meeting.choices[2] || meeting.choices[meeting.choices.length - 1];
        if (target) target.req = 'caffeine';
      }
    }
    return day;
  }

  function normalizeDay(raw) {
    const base = DAYS[0];
    const src = (raw && (raw.zones || raw.events)) || {};
    const day = {
      id: 'custom',
      isCustom: true,
      badge: '썰',
      weekday: '',
      title: String((raw && raw.title) || '내 썰로 만든 하루').slice(0, 40),
      subtitle: (raw && raw.subtitle) || '',
      keywords: [].concat((raw && raw.keywords) || []).map(String).filter(Boolean),
      story: (raw && raw.story) || '',
      intro: (raw && raw.intro) || '',
      zones: {},
      elevator: (raw && raw.elevator) || base.elevator
    };
    for (const key of EVENT_KEYS) {
      const s = src[key] || base.zones[key];
      const lines = [].concat(s.lines || []).filter((l) => typeof l === 'string' && l.trim()).slice(0, 4);
      const choices = [].concat(s.choices || [])
        .filter((c) => c && c.label && c.effects)
        .slice(0, 3)
        .map((c) => {
          const effects = {
            mental: clamp(Number(c.effects.mental) || 0, -30, 30),
            team: clamp(Number(c.effects.team) || 0, -30, 30),
            trust: clamp(Number(c.effects.trust) || 0, -30, 30)
          };
          return {
            label: String(c.label).slice(0, 60),
            effects: effects,
            hint: c.hint || C.effHint(effects),
            resultTitle: c.resultTitle || '',
            result: c.result || '',
            photo: !!c.photo,
            buff: c.buff === 'caffeine' ? 'caffeine' : undefined,
            req: (c.req === 'caffeine' || c.requires === 'caffeine') ? 'caffeine' : undefined
          };
        });
      const fallback = base.zones[key].choices;
      for (let i = 0; choices.length < 2 && i < fallback.length; i++) choices.push(fallback[i]);
      day.zones[key] = {
        npc: s.npc || base.zones[key].npc || null,
        speaker: s.speaker || base.zones[key].speaker,
        lines: lines.length ? lines : base.zones[key].lines,
        choices: choices
      };
    }
    return day;
  }

  /* ---------------- 하루 결산 (1·2일차 끝) ---------------- */
  function overnightPreview() {
    const s = state.stats;
    const d = { mental: 9, team: 0, trust: 0 };
    // v4: 팀이 뜨거울수록 밤 사이 열기가 식는다 → 사흘 내내 오르내림
    if (s.team > 70) d.team = -4;
    else if (s.team >= 58) d.team = -2;
    else if (s.team <= 40) d.team = 1;
    if (s.trust >= 70) d.trust = 2;
    if (s.mental <= 25) d.mental = 3;   // 밤을 새운 몸은 덜 회복된다
    if (state.otToday) d.mental -= Math.round(state.otToday / 60) * 3;   // v8: 야근한 만큼 덜 회복
    return d;
  }

  function overnightNote() {
    const d = overnightPreview();
    const parts = [];
    if (d.mental) parts.push('멘탈 ' + (d.mental > 0 ? '+' : '') + d.mental);
    if (d.team) parts.push('팀워크 ' + (d.team > 0 ? '+' : '') + d.team);
    if (d.trust) parts.push('신뢰 ' + (d.trust > 0 ? '+' : '') + d.trust);
    return parts.length
      ? '🌙 밤사이 — ' + parts.join(' · ') + '  (잠은 회복, 팀의 열기는 조금씩 식는다 — 아침에 다시 챙겨야 유지된다)'
      : '🌙 밤사이 — 변동 없음';
  }

  const RECEIPT_ROWS = [
    ['work', '직접 처리'], ['team', '팀에게 쓴 시간'], ['story', '사건·대화'], ['outside', '외근'],
    ['admin', '보고·연락'], ['rest', '휴식'], ['walk', '걷기'], ['idle', '그 밖에']
  ];
  function receiptHtml() {
    const L = state.minLog || {};
    const total = RECEIPT_ROWS.reduce((a, r) => a + (L[r[0]] || 0), 0) || 1;
    const rows = RECEIPT_ROWS.filter((r) => L[r[0]]).map((r) =>
      '<div class="rc-row"><span>' + r[1] + '</span><span class="rc-dots"></span><span>' + L[r[0]] + '분 · ' + Math.round(L[r[0]] / total * 100) + '%</span></div>'
    ).join('');
    const share = (k) => (L[k] || 0) / total;
    let note;
    if (share('team') < 0.12) note = '팀에게 쓴 시간이 12%도 안 된다. 내일은 한 명에게 한 번 더 가 보자.';
    else if (share('work') > 0.45) note = '하루의 절반 가까이를 직접 처리에 썼다. 그중 맡길 수 있던 일은 없었을까?';
    else if (share('rest') < 0.04 && state.stats.mental < 45) note = '쉰 시간이 거의 없다. 멘탈도 바닥이다. 5분은 일이 아니라 장비다.';
    else if (share('walk') > 0.2) note = '걷는 데 시간이 많이 샜다. 동선을 묶으면 한 시간이 생긴다.';
    else note = '시간을 고르게 나눠 썼다. 이 배분을 기억해 두자.';
    return '<div class="rc-head">🧾 오늘의 시간 영수증 · ' + fmtClock(DAY_START) + '–' + fmtClock(state.clock) + '</div>' + rows +
      '<div class="rc-note">' + note + '</div>';
  }

  function dayComment() {
    const s = state.stats;
    const f = state.flags;
    if (s.mental <= 30) return '몸이 먼저다. 내일 아침엔 커피 한 잔과 5분을 먼저 확보하자.';
    if (s.team >= 70) return '팀이 굴러가고 있다. 내일은 이 흐름을 유지하는 게 목표다.';
    if (s.trust >= 75) return '윗선은 만족한다. 다만 그 신뢰가 누구의 저녁을 먹고 쌓였는지 기억하자.';
    if (f.vagueBanner || f.redoSelf || f.takeOver) return '오늘 산 불을 내일 아침에 끄게 된다. 먼저 기준표부터.';
    return '나쁘지 않은 하루였다. 내일은 한 명에게 하나씩 더 맡겨보자.';
  }

  function showDaySummary() {
    state.phase = 'daysum';
    setPadsVisible(false);
    ui.dialogue.classList.add('hidden');
    const d = state.day;
    const nx = DAYS[Math.min(state.dayIndex + 1, DAYS.length - 1)];
    ui.dsBadge.textContent = d.badge + ' · ' + d.weekday + '요일 결산';
    ui.dsTitle.textContent = d.title;
    ui.dsSub.textContent = '다음 — ' + nx.badge + ' ' + nx.weekday + '요일 · ' + nx.title;
    ui.dsLog.innerHTML = state.dayLog.map((l) =>
      '<div><span class="z">' + l.zone + '</span><span>' + l.label + '</span></div>'
    ).join('') || '<div><span class="z">기록</span><span>선택 없이 지나온 하루</span></div>';

    const names = { mental: '멘탈', team: '팀워크', trust: '신뢰' };
    const colors = { mental: '#46d67d', team: '#ffb454', trust: '#5aa9ff' };
    ui.dsStats.innerHTML = STAT_KEYS.map((k) => {
      const now = Math.round(state.stats[k]);
      const diff = now - Math.round(state.dayStart[k]);
      return '<div class="end-stat"><div class="n">' + names[k] + '</div><div class="v" style="color:' + colors[k] + '">' + now +
        '<span class="d ' + (diff >= 0 ? 'up' : 'down') + '">' + (diff > 0 ? '+' : '') + diff + '</span></div></div>';
    }).join('');

    /* v8: 오늘의 시간 영수증 — 내 하루를 어디에 썼는지 돌아보는 장면 */
    let rc = $('ds-receipt');
    if (!rc) {
      rc = document.createElement('div');
      rc.id = 'ds-receipt';
      rc.className = 'ds-receipt';
      ui.dsNight.parentNode.insertBefore(rc, ui.dsNight);
    }
    rc.innerHTML = receiptHtml();
    ui.dsNight.textContent = overnightNote();
    ui.dsComment.textContent = '🧭 ' + dayComment();
    if (ui.dsCrew) ui.dsCrew.innerHTML = '<div class="et-head">👥 팀 컨디션</div>' + crewRowsHtml();
    ui.dsNext.textContent = nx.badge + ' 출근하기 ▶';
    ui.daysum.classList.remove('hidden');
    refreshHud();
  }

  function nextDay() {
    const d = overnightPreview();
    for (const k of STAT_KEYS) state.stats[k] = clamp(state.stats[k] + (d[k] || 0), 0, 100);
    const nextIndex = Math.min(state.dayIndex + 1, DAYS.length - 1);
    state.dayIndex = nextIndex;          // applyDay가 인덱스를 다시 세팅한다
    ui.daysum.classList.add('hidden');
    applyDay(nextIndex);
    saveGame();
  }

  if (ui.dsNext) ui.dsNext.addEventListener('click', nextDay);

  /* 엘리베이터에서 하루를 닫는다: 1·2일차는 결산 → 다음 날, 3일차는 엔딩 */
  function finishDay() {
    state.phase = 'daysum';
    ui.dialogue.classList.add('hidden');
    if (state.isCustom || state.dayIndex >= DAYS.length - 1) {
      showEnding(false);
      return;
    }
    saveGame();
    showDaySummary();
  }

  /* ---------------- 엔딩 ---------------- */
  function showEnding(isEarly) {
    state.phase = 'ending';
    let e;
    if (isEarly && state.early) {
      e = Object.assign({ id: 'early-' + state.early }, EARLY[state.early]);
    } else {
      const pool = finalEndings(state.isCustom);
      e = pool.find((x) => safeWhen(x.condition, snapshot())) || ENDINGS[ENDINGS.length - 1];
    }
    state.endingId = e.id;
    const isNewEnding = recordEnding(e.id);
    clearSave();
    SND.fanfare();
    confettiBurst(130);
    if (ui.endCol) ui.endCol.textContent = '🏆 엔딩 도감 (' + readCollection().ids.length + '/' + allEndingEntries().length + ')' + (isNewEnding ? ' · NEW' : '');
    setPadsVisible(false);
    ui.dialogue.classList.add('hidden');
    ui.ending.classList.remove('hidden');
    ui.ending.querySelector('.card').style.borderColor = e.color;
    ui.endEmoji.textContent = e.emoji;
    ui.endTitle.textContent = e.title;
    ui.endTitle.style.color = e.color;
    const where = isEarly
      ? (state.day.badge + ' ' + fmtClock(state.clock) + ' · 하루가 여기서 끊겼다')
      : (state.isCustom ? '썰 하루의 끝 · ' + fmtClock(state.clock) : '3일차 · ' + fmtClock(state.clock) + ' 퇴근' +
        (state.counters.overtimeMin ? ' · 야근 ' + Math.round(state.counters.overtimeMin / 60) + '시간' : '') +
        (state.counters.outside ? ' · 외근 ' + state.counters.outside + '회' : ''));
    ui.endSub.textContent = where;
    // 썰 모드는 하루짜리이므로 '사흘' 문구를 '하루'로 바꿔 보여준다
    const fit = (t) => state.isCustom ? String(t).replace(/사흘/g, '하루').replace(/3일차/g, '하루') : t;
    ui.endLines.innerHTML = e.lines.map((l) => '<p>' + fit(l) + '</p>').join('');

    const names = { mental: '멘탈', team: '팀워크', trust: '신뢰' };
    const colors = { mental: '#46d67d', team: '#ffb454', trust: '#5aa9ff' };
    ui.endStats.innerHTML = STAT_KEYS.map((k) =>
      '<div class="end-stat"><div class="n">' + names[k] + '</div><div class="v" style="color:' + colors[k] + '">' +
      Math.round(state.stats[k]) + '</div></div>'
    ).join('');

    const outcome = C.teamOutcome(state.stats);
    if (ui.endTeam) {
      ui.endTeam.innerHTML = '<div class="et-head">👥 팀 결산</div>' + crewRowsHtml() +
        outcome.map((o) => '<div class="et-row">' + o + '</div>').join('');
    }

    const byDay = {};
    state.log.forEach((l) => { (byDay[l.day] = byDay[l.day] || []).push(l); });
    const dayKeys = Object.keys(byDay).sort();
    ui.endLog.innerHTML = dayKeys.map((d) =>
      '<div class="log-day">' + d + '일차</div>' +
      byDay[d].map((l) => '<div><span class="z">' + l.zone + '</span><span>' + l.label + '</span></div>').join('')
    ).join('') || '<div><span class="z">기록</span><span>선택 없이 지나온 사흘</span></div>';

    const sum = $('log-summary');
    if (sum) sum.textContent = '📋 선택 기록 보기 (' + state.log.length + '건)';
    const wrap = $('log-wrap');
    if (wrap) wrap.open = false;

    ui.endTip.textContent = '💡 ' + (state.isCustom ? fit(e.tip) : e.tip);
    refreshHud();
  }

  $('btn-ending-retry').addEventListener('click', () => {
    ui.ending.classList.add('hidden');
    startNewGame();
  });
  $('btn-ending-story').addEventListener('click', () => {
    ui.ending.classList.add('hidden');
    openStory();
  });

  /* ==========================================================================
   * 10. 업데이트 루프
   * ========================================================================*/
  let tNow = 0;

  function update(dt) {
    tNow += dt;
    FX.update(dt);
    if (mini.open) miniTick(dt);

    // 이동
    if (state.phase === 'explore') {
      const left = keys.left || input.left;
      const right = keys.right || input.right;
      player.running = keys.run;
      // 계속 걸으면 속도가 붙는다 (모바일에서도 긴 복도를 답답하지 않게)
      if ((left || right) && !(left && right)) player.hold = Math.min(1.2, player.hold + dt);
      else player.hold = 0;
      const accel = clamp(player.hold - 0.35, 0, 1);
      const speed = keys.run ? RUN_SPEED : lerp(WALK_SPEED, RUN_SPEED * 0.88, accel);
      let vx = 0;
      if (left && !right) { vx = -speed; player.dir = -1; }
      else if (right && !left) { vx = speed; player.dir = 1; }
      player.moving = vx !== 0;
      if (vx) {
        const nx = clamp(player.x + vx * dt, 70, WORLD_WIDTH - 70);
        /* v8: 걷는 것도 시간이다 — 60px마다 1분 */
        state.walkAcc += Math.abs(nx - player.x);
        if (state.walkAcc >= PX_PER_MIN) {
          const mins = Math.floor(state.walkAcc / PX_PER_MIN);
          state.walkAcc -= mins * PX_PER_MIN;
          advanceClock(mins, 'walk');
          afterTick();
        }
        player.x = nx;
        player.walk += dt * (speed > 260 ? 12.5 : 8.6);
        player.stepAcc = (player.stepAcc || 0) + Math.abs(vx) * dt;
        if (player.stepAcc > (speed > 260 ? 54 : 66)) {
          player.stepAcc = 0;
          SND.step(speed > 260);
        }
      } else {
        player.walk += dt * 2.2;
        player.stepAcc = 0;
      }
    } else {
      player.moving = false;
      player.walk += dt * 1.6;
    }

    // 카메라
    const maxCam = Math.max(0, WORLD_WIDTH - view.w);
    const target = view.w >= WORLD_WIDTH
      ? (WORLD_WIDTH - view.w) / 2
      : clamp(player.x - view.w / 2, 0, maxCam);
    camera.x = lerp(camera.x, target, Math.min(1, dt * 7));

    // 시계
    if (Math.abs(state.displayHour - state.hourTarget) > 0.002) {
      state.displayHour = lerp(state.displayHour, state.hourTarget, Math.min(1, dt * 1.7));
      if (Math.abs(state.displayHour - state.hourTarget) < 0.004) state.displayHour = state.hourTarget;
      ui.time.textContent = fmtHour(state.displayHour);
    }

    updateProximity();
  }

  /* ==========================================================================
   * 11. 그리기 — 사무실 월드
   * ========================================================================*/
  const PAL = {
    wallTop: '#f4eee2',
    wallBot: '#e2d8c6',
    wainscot: '#d6c9b3',
    wainscotLine: '#c2b197',
    floorTop: '#bcc7d2',
    floorBot: '#97a4b2',
    ceil: '#fbf7ee',
    frame: '#c9b99c',
    frameDark: '#a8916f',
    wood: '#cf9557',
    woodTop: '#e0aa6d',
    woodDark: '#a9723f',
    metal: '#c3ccd6',
    metalDark: '#8f9bab',
    screen: '#182742'
  };

  const SKY_KEYS = [
    { h: 6.5, top: [122, 150, 188], bot: [230, 220, 216], sun: [255, 216, 176] },
    { h: 9.0, top: [150, 194, 231], bot: [238, 243, 248], sun: [255, 238, 194] },
    { h: 12.0, top: [116, 178, 229], bot: [223, 239, 250], sun: [255, 250, 222] },
    { h: 15.5, top: [126, 180, 226], bot: [238, 241, 240], sun: [255, 238, 200] },
    { h: 17.2, top: [234, 148, 96], bot: [255, 213, 162], sun: [255, 172, 112] },
    { h: 18.2, top: [96, 78, 140], bot: [240, 152, 122], sun: [255, 142, 112] },
    { h: 20.0, top: [36, 44, 84], bot: [82, 72, 112], sun: [186, 196, 232] }
  ];

  function mixColor(a, b, t) {
    return [Math.round(lerp(a[0], b[0], t)), Math.round(lerp(a[1], b[1], t)), Math.round(lerp(a[2], b[2], t))];
  }
  function rgb(c, alpha) {
    return alpha === undefined
      ? 'rgb(' + c[0] + ',' + c[1] + ',' + c[2] + ')'
      : 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + alpha + ')';
  }
  function skyAt(hour) {
    let i = 0;
    while (i < SKY_KEYS.length - 2 && hour > SKY_KEYS[i + 1].h) i++;
    const a = SKY_KEYS[i], b = SKY_KEYS[i + 1];
    const t = clamp((hour - a.h) / (b.h - a.h), 0, 1);
    const e = t * t * (3 - 2 * t);
    return { top: mixColor(a.top, b.top, e), bot: mixColor(a.bot, b.bot, e), sun: mixColor(a.sun, b.sun, e) };
  }

  function rr(c, x, y, w, h, r) {
    const rad = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
    c.beginPath();
    c.moveTo(x + rad, y);
    c.arcTo(x + w, y, x + w, y + h, rad);
    c.arcTo(x + w, y + h, x, y + h, rad);
    c.arcTo(x, y + h, x, y, rad);
    c.arcTo(x, y, x + w, y, rad);
    c.closePath();
  }
  function fillRR(c, x, y, w, h, r, color) {
    rr(c, x, y, w, h, r);
    c.fillStyle = color;
    c.fill();
  }
  function strokeRR(c, x, y, w, h, r, color, lw) {
    rr(c, x, y, w, h, r);
    c.strokeStyle = color;
    c.lineWidth = lw || 1;
    c.stroke();
  }

  /* ---- 창문 (시간대별 하늘) ---- */
  const WINDOWS = [40, 470, 780, 1050, 1450, 2030, 2480];

  function drawWindow(c, wx, camX, idx) {
    const x = wx - camX;
    const y = 86, w = 180, h = 170;
    if (x + w < -20 || x > view.w + 20) return;

    const sky = skyAt(state.displayHour);

    // 창틀
    fillRR(c, x - 6, y - 6, w + 12, h + 12, 5, PAL.frame);
    fillRR(c, x - 6, y - 6, w + 12, 6, 3, '#d9cbaf');
    // 하늘
    const g = c.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, rgb(sky.top));
    g.addColorStop(1, rgb(sky.bot));
    c.fillStyle = g;
    c.fillRect(x, y, w, h);

    // 해 (시간에 따라 창문 안을 가로지른다)
    const t = clamp((state.displayHour - 7) / 12, 0, 1);
    const tt = clamp(t + (idx - 2) * 0.045, 0, 1);
    if (state.displayHour > 6.4 && state.displayHour < 19.4) {
      const sunX = x + 16 + tt * (w - 32);
      const sunY = y + h - 14 - Math.sin(tt * Math.PI) * (h - 40);
      const glow = c.createRadialGradient(sunX, sunY, 2, sunX, sunY, 26);
      glow.addColorStop(0, rgb(sky.sun, 0.95));
      glow.addColorStop(1, rgb(sky.sun, 0));
      c.fillStyle = glow;
      c.beginPath(); c.arc(sunX, sunY, 26, 0, Math.PI * 2); c.fill();
      c.fillStyle = rgb(sky.sun, 0.98);
      c.beginPath(); c.arc(sunX, sunY, 7.5, 0, Math.PI * 2); c.fill();
    }

    // 구름
    c.fillStyle = 'rgba(255,255,255,' + (0.34 + 0.16 * Math.sin(state.displayHour)) + ')';
    for (let i = 0; i < 2; i++) {
      const cx = x + ((tNow * 5 + idx * 47 + i * 90) % (w + 60)) - 30;
      const cy = y + 24 + i * 26 + Math.sin(tNow * 0.4 + i) * 2;
      c.beginPath();
      c.ellipse(cx, cy, 20, 7, 0, 0, Math.PI * 2);
      c.ellipse(cx + 14, cy + 2, 13, 6, 0, 0, Math.PI * 2);
      c.fill();
    }

    // 도시 스카이라인
    const baseY = y + h - 8;
    c.fillStyle = 'rgba(72, 86, 108, ' + (0.42 + (state.displayHour > 17 ? 0.25 : 0)) + ')';
    const seed = idx * 37 + 11;
    for (let i = 0; i < 9; i++) {
      const bw = 12 + ((seed * (i + 3)) % 16);
      const bh = 14 + ((seed * (i + 7)) % 42);
      const bx = x + 4 + i * 20;
      c.fillRect(bx, baseY - bh, bw, bh);
      // 밤에는 창문 불빛
      if (state.displayHour > 17.2) {
        c.fillStyle = 'rgba(255, 214, 140, 0.55)';
        for (let k = 0; k < 3; k++) {
          if ((seed + i * 5 + k * 3) % 4 === 0) c.fillRect(bx + 3, baseY - bh + 5 + k * 8, 3, 3);
        }
        c.fillStyle = 'rgba(72, 86, 108, ' + (0.42 + 0.25) + ')';
      }
    }

    // 블라인드 (위쪽 살짝)
    c.fillStyle = 'rgba(240, 238, 230, 0.55)';
    c.fillRect(x, y, w, 26);
    c.strokeStyle = 'rgba(160, 160, 155, 0.35)';
    c.lineWidth = 1;
    for (let i = 0; i < 4; i++) {
      c.beginPath();
      c.moveTo(x, y + 6 + i * 6);
      c.lineTo(x + w, y + 6 + i * 6);
      c.stroke();
    }

    // 창살
    c.strokeStyle = 'rgba(190, 175, 148, 0.85)';
    c.lineWidth = 3;
    c.beginPath();
    c.moveTo(x + w / 2, y); c.lineTo(x + w / 2, y + h);
    c.moveTo(x, y + h * 0.55); c.lineTo(x + w, y + h * 0.55);
    c.stroke();
    // 유리 반사
    c.fillStyle = 'rgba(255,255,255,0.16)';
    c.beginPath();
    c.moveTo(x + 18, y + h); c.lineTo(x + 62, y); c.lineTo(x + 92, y); c.lineTo(x + 48, y + h);
    c.closePath(); c.fill();
    // 창틀 안쪽
    strokeRR(c, x, y, w, h, 2, 'rgba(120,105,80,0.35)', 2);
  }

  /* ---- 벽 / 바닥 / 천장 ---- */
  function drawRoom(c, camX) {
    const g = c.createLinearGradient(0, 0, 0, GROUND_Y);
    g.addColorStop(0, PAL.wallTop);
    g.addColorStop(1, PAL.wallBot);
    c.fillStyle = g;
    c.fillRect(0, 0, view.w, GROUND_Y);

    // 걸레받이
    c.fillStyle = PAL.wainscot;
    c.fillRect(0, 320, view.w, GROUND_Y - 320);
    c.fillStyle = PAL.wainscotLine;
    c.fillRect(0, 318, view.w, 4);
    c.fillStyle = 'rgba(255,255,255,0.16)';
    c.fillRect(0, 322, view.w, 2);

    // 바닥
    const fg = c.createLinearGradient(0, GROUND_Y, 0, view.h);
    fg.addColorStop(0, PAL.floorTop);
    fg.addColorStop(1, PAL.floorBot);
    c.fillStyle = fg;
    c.fillRect(0, GROUND_Y, view.w, view.h - GROUND_Y);
    c.fillStyle = 'rgba(255,255,255,0.25)';
    c.fillRect(0, GROUND_Y, view.w, 2);

    // 바닥 타일
    c.strokeStyle = 'rgba(255,255,255,0.13)';
    c.lineWidth = 1;
    for (let i = -1; i < 22; i++) {
      const x = i * 130 - (camX % 130);
      c.beginPath();
      c.moveTo(x, GROUND_Y);
      c.lineTo(x - 26, view.h);
      c.stroke();
    }
    c.beginPath();
    c.moveTo(0, GROUND_Y + 24); c.lineTo(view.w, GROUND_Y + 24);
    c.moveTo(0, GROUND_Y + 52); c.lineTo(view.w, GROUND_Y + 52);
    c.stroke();

    // 천장
    const cg = c.createLinearGradient(0, 0, 0, 72);
    cg.addColorStop(0, PAL.ceil);
    cg.addColorStop(1, '#e7dfcf');
    c.fillStyle = cg;
    c.fillRect(0, 0, view.w, 72);
    c.fillStyle = 'rgba(120, 108, 88, 0.16)';
    c.fillRect(0, 70, view.w, 3);

    // 조명 (저녁으로 갈수록 밝게)
    const lightOn = 0.35 + clamp((state.displayHour - 15) / 4, 0, 1) * 0.65;
    for (let i = 0; i < 10; i++) {
      const x = 120 + i * 300 - camX;
      if (x < -120 || x > view.w + 120) continue;
      const lg = c.createLinearGradient(0, 78, 0, 130);
      lg.addColorStop(0, 'rgba(255, 245, 214, ' + (0.55 * lightOn) + ')');
      lg.addColorStop(1, 'rgba(255, 245, 214, 0)');
      c.fillStyle = lg;
      c.beginPath();
      c.moveTo(x - 48, 80); c.lineTo(x + 48, 80); c.lineTo(x + 76, 132); c.lineTo(x - 76, 132);
      c.closePath(); c.fill();

      fillRR(c, x - 44, 76, 88, 8, 4, 'rgba(255, 250, 232, ' + (0.6 + 0.4 * lightOn) + ')');
      fillRR(c, x - 44, 82, 88, 3, 2, 'rgba(180, 172, 150, 0.5)');
    }
  }

  /* ---- 공통 소품 ---- */
  function drawPlant(c, x, groundY, scale) {
    const s = scale || 1;
    // 화분
    fillRR(c, x - 15 * s, groundY - 26 * s, 30 * s, 26 * s, 3, '#b96a4f');
    fillRR(c, x - 17 * s, groundY - 30 * s, 34 * s, 7 * s, 2, '#c97b5c');
    // 잎
    for (let i = 0; i < 7; i++) {
      const a = -Math.PI / 2 + (i - 3) * 0.36 + Math.sin(tNow * 0.7 + i) * 0.05;
      const len = (34 + (i % 3) * 10) * s;
      const ex = x + Math.cos(a) * len;
      const ey = groundY - 32 * s + Math.sin(a) * len;
      c.strokeStyle = i % 2 ? '#4d9c6a' : '#3f8459';
      c.lineWidth = 7 * s;
      c.lineCap = 'round';
      c.beginPath();
      c.moveTo(x, groundY - 32 * s);
      c.quadraticCurveTo(x + Math.cos(a) * len * 0.5, groundY - 32 * s + Math.sin(a) * len * 0.7, ex, ey);
      c.stroke();
    }
    c.lineCap = 'butt';
  }

  function drawChair(c, x, groundY, dir) {
    const d = dir || 1;
    fillRR(c, x - 3, groundY - 58, 7, 46, 3, '#586376');       // 등받이 기둥
    fillRR(c, x - 14 * d, groundY - 62, 20, 22, 5, '#6a7688'); // 등받이
    fillRR(c, x - 16, groundY - 26, 34, 8, 4, '#71808f');      // 좌판
    c.strokeStyle = '#5b6675'; c.lineWidth = 3;
    c.beginPath(); c.moveTo(x, groundY - 20); c.lineTo(x, groundY - 4); c.stroke();
    fillRR(c, x - 14, groundY - 5, 28, 5, 2, '#4a5462');
  }

  function drawMug(c, x, y, color) {
    fillRR(c, x, y, 13, 14, 2, color || '#f7f7f5');
    c.strokeStyle = color || '#f7f7f5';
    c.lineWidth = 2;
    c.beginPath(); c.arc(x + 14, y + 7, 4.5, -1.2, 1.2); c.stroke();
    // 김
    c.strokeStyle = 'rgba(255,255,255,0.35)';
    c.lineWidth = 1.6;
    for (let i = 0; i < 2; i++) {
      const ph = tNow * 1.6 + i * 1.7;
      c.beginPath();
      c.moveTo(x + 4 + i * 4, y - 2);
      c.quadraticCurveTo(x + 2 + i * 4 + Math.sin(ph) * 3, y - 8, x + 5 + i * 4, y - 14);
      c.stroke();
    }
  }

  function drawWhiteboard(c, x, y, w, h) {
    fillRR(c, x, y, w, h, 2, '#c3ccd6');
    fillRR(c, x + 3, y + 3, w - 6, h - 8, 1, '#f2f5f9');
    c.strokeStyle = 'rgba(120, 140, 160, 0.35)';
    c.lineWidth = 1;
    c.strokeRect(x + 3, y + 3, w - 6, h - 8);
    // 필기
    c.strokeStyle = 'rgba(70, 110, 180, 0.5)';
    c.lineWidth = 1.4;
    c.beginPath();
    c.moveTo(x + 12, y + 24); c.lineTo(x + w - 34, y + 24);
    c.moveTo(x + 12, y + 42); c.lineTo(x + w - 58, y + 42);
    c.moveTo(x + 12, y + 60); c.lineTo(x + w - 88, y + 60);
    c.stroke();
    // 빨간 X (팀장님 손길)
    c.strokeStyle = 'rgba(226, 74, 96, 0.75)';
    c.lineWidth = 2.6;
    c.beginPath();
    c.moveTo(x + w - 42, y + 14); c.lineTo(x + w - 20, y + 34);
    c.moveTo(x + w - 20, y + 14); c.lineTo(x + w - 42, y + 34);
    c.stroke();
    // 꺾은선 그래프
    c.strokeStyle = 'rgba(70, 170, 120, 0.8)';
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(x + 14, y + h - 20);
    c.lineTo(x + 38, y + h - 30);
    c.lineTo(x + 60, y + h - 24);
    c.lineTo(x + 88, y + h - 42);
    c.stroke();
    // 마커 받침
    fillRR(c, x + 6, y + h - 5, w - 12, 4, 2, '#9aa8b8');
    c.fillStyle = '#e05a72'; c.fillRect(x + 14, y + h - 8, 10, 3);
    c.fillStyle = '#3b6ef0'; c.fillRect(x + 28, y + h - 8, 10, 3);
  }

  /* ---- 구역별 소품 ---- */
  function drawDeskZone(c, camX, active) {
    const X = (v) => v - camX;

    // 책상
    fillRR(c, X(208), 392, 286, 13, 4, PAL.woodTop);
    fillRR(c, X(208), 405, 286, 26, 2, PAL.wood);
    c.fillStyle = PAL.woodDark;
    c.fillRect(X(216), 431, 10, 26);
    c.fillRect(X(474), 431, 10, 26);
    // 서랍 손잡이
    fillRR(c, X(300), 412, 46, 5, 2, 'rgba(120, 80, 45, 0.65)');
    fillRR(c, X(360), 412, 46, 5, 2, 'rgba(120, 80, 45, 0.65)');

    // 모니터
    fillRR(c, X(252), 300, 108, 68, 4, '#2a3244');
    fillRR(c, X(258), 306, 96, 54, 2, PAL.screen);
    // 화면 속 메신저 창
    c.fillStyle = 'rgba(120, 190, 255, 0.55)';
    c.fillRect(X(263), 311, 34, 6);
    c.fillStyle = 'rgba(255, 255, 255, 0.28)';
    for (let i = 0; i < 3; i++) c.fillRect(X(263), 323 + i * 10, 86 - i * 14, 4);
    const blink = 0.5 + 0.5 * Math.sin(tNow * 3);
    c.fillStyle = 'rgba(255, 120, 140, ' + (0.4 + blink * 0.6) + ')';
    c.beginPath(); c.arc(X(348), 314, 3.4, 0, Math.PI * 2); c.fill();
    // 모니터 빛이 천천히 떨어진다
    c.fillStyle = 'rgba(120, 180, 255, ' + (0.05 + 0.055 * Math.sin(tNow * 1.7)) + ')';
    c.fillRect(X(258), 306, 96, 54);
    // 모니터 받침
    fillRR(c, X(298), 368, 16, 16, 2, '#39424f');
    fillRR(c, X(286), 383, 40, 6, 3, '#2f3742');

    // 키보드 / 마우스
    fillRR(c, X(292), 396, 70, 8, 2, '#39414d');
    fillRR(c, X(372), 397, 11, 7, 3, '#39414d');

    // 머그컵
    drawMug(c, X(408), 380, '#f4f4f0');

    // 포스트잇
    c.fillStyle = '#ffe680';
    c.fillRect(X(270), 312, 12, 12);
    c.fillStyle = '#ffb3c1';
    c.fillRect(X(286), 316, 10, 10);

    // 서류 더미
    c.fillStyle = '#f2f4f7';
    c.fillRect(X(222), 384, 40, 7);
    c.fillStyle = '#dde3ea';
    c.fillRect(X(224), 378, 36, 6);

    // 의자
    drawChair(c, X(350), GROUND_Y, 1);

    // 화분
    drawPlant(c, X(492), GROUND_Y, 0.9);

    // 이름표
    fillRR(c, X(330), 386, 46, 6, 2, '#e8e2d3');
    c.fillStyle = 'rgba(90, 80, 60, 0.7)';
    c.fillRect(X(336), 388, 20, 2);
  }

  function drawPantryZone(c, camX) {
    const X = (v) => v - camX;

    // 카운터 (상판 · 앞면 · 손잡이)
    fillRR(c, X(700), 318, 320, 152, 3, '#c9d3de');
    const cg = c.createLinearGradient(0, 324, 0, 470);
    cg.addColorStop(0, '#dde4ec');
    cg.addColorStop(1, '#b9c5d2');
    c.fillStyle = cg;
    c.fillRect(X(704), 326, 312, 144);
    fillRR(c, X(696), 316, 328, 12, 4, '#eef3f8');
    c.fillStyle = 'rgba(120, 138, 158, 0.35)';
    c.fillRect(X(696), 327, 328, 3);
    // 수납문
    for (let i = 0; i < 4; i++) {
      const dx = X(712 + i * 76);
      fillRR(c, dx, 340, 68, 108, 3, 'rgba(255,255,255,0.45)');
      strokeRR(c, dx, 340, 68, 108, 3, 'rgba(140, 158, 178, 0.45)', 1.5);
      fillRR(c, dx + 25, 352, 18, 3, 2, '#9daaba');
    }

    // 커피머신 (은색 본체 + 추출구 + 컵)
    fillRR(c, X(726), 256, 74, 74, 6, '#7d8794');
    fillRR(c, X(730), 260, 66, 30, 4, '#39414e');
    c.fillStyle = 'rgba(130, 200, 255, 0.5)';
    c.fillRect(X(735), 268, 26, 4);
    c.fillStyle = 'rgba(255, 120, 140, ' + (0.55 + 0.45 * Math.sin(tNow * 4)) + ')';
    c.beginPath(); c.arc(X(786), 266, 3, 0, Math.PI * 2); c.fill();
    // 추출구
    fillRR(c, X(750), 296, 26, 10, 3, '#39414e');
    fillRR(c, X(759), 306, 8, 8, 2, '#4a5260');
    // 받침 + 컵
    fillRR(c, X(730), 322, 66, 8, 2, '#5b6672');
    fillRR(c, X(756), 308, 18, 14, 2, '#f8f6ef');
    // 김
    c.strokeStyle = 'rgba(255,255,255,0.34)';
    c.lineWidth = 2;
    for (let i = 0; i < 2; i++) {
      const ph = tNow * 1.3 + i * 1.4;
      c.beginPath();
      c.moveTo(X(762 + i * 6), 306);
      c.quadraticCurveTo(X(758 + i * 6 + Math.sin(ph) * 4), 294, X(764 + i * 6), 282);
      c.stroke();
    }

    // 종이컵 더미
    for (let i = 0; i < 3; i++) fillRR(c, X(812), 310 - i * 7, 22, 7, 2, '#f8f5ec');
    strokeRR(c, X(812), 296, 22, 21, 2, 'rgba(190, 186, 172, 0.7)', 1);

    // 메뉴 보드 (나무틀)
    fillRR(c, X(706), 186, 148, 56, 3, '#b98a5a');
    fillRR(c, X(711), 191, 138, 46, 2, '#fbf6ea');
    c.fillStyle = '#7a5a38';
    c.font = '800 11px "Noto Sans KR", "Malgun Gothic", sans-serif';
    c.fillText('☕ COFFEE', X(722), 210);
    c.fillStyle = 'rgba(122, 90, 56, 0.55)';
    c.fillRect(X(722), 218, 92, 2.5);
    c.fillRect(X(722), 226, 64, 2.5);

    // 간식 바구니
    fillRR(c, X(866), 304, 44, 20, 6, '#c9a06a');
    c.fillStyle = '#f0c987';
    c.beginPath(); c.arc(X(878), 304, 5, 0, Math.PI * 2); c.fill();
    c.beginPath(); c.arc(X(890), 302, 5, 0, Math.PI * 2); c.fill();
    c.beginPath(); c.arc(X(900), 304, 4, 0, Math.PI * 2); c.fill();

    // 정수기
    fillRR(c, X(962), 334, 56, 136, 5, '#eef3f8');
    strokeRR(c, X(962), 334, 56, 136, 5, 'rgba(150, 168, 188, 0.5)', 1.5);
    fillRR(c, X(970), 294, 40, 44, 8, '#8fd3f4');
    fillRR(c, X(984), 286, 12, 10, 3, '#a8dff8');
    c.fillStyle = 'rgba(255,255,255,0.5)';
    c.fillRect(X(975), 302, 7, 28);
    fillRR(c, X(982), 372, 18, 10, 2, '#93a4b5');
    c.fillStyle = '#7b8b9c';
    c.beginPath(); c.arc(X(991), 396, 3.2, 0, Math.PI * 2); c.fill();
    c.fillStyle = 'rgba(70, 90, 110, 0.25)';
    c.fillRect(X(970), 340, 40, 2);
  }

  function drawMeetingZone(c, camX) {
    const X = (v) => v - camX;
    const rx = 1240, rw = 430;

    // 회의실 내부 바닥
    c.fillStyle = 'rgba(246, 242, 232, 0.30)';
    c.fillRect(X(rx + 8), 130, rw - 16, GROUND_Y - 130);

    // 화이트보드
    drawWhiteboard(c, X(1352), 172, 190, 104);

    // 벽걸이 스크린 (발표 슬라이드)
    fillRR(c, X(1566), 164, 86, 58, 2, '#2b323d');
    fillRR(c, X(1570), 168, 78, 50, 1, '#e9eef6');
    c.fillStyle = '#5aa9ff';
    c.fillRect(X(1574), 172, 70, 14);
    c.fillStyle = 'rgba(90, 110, 140, 0.5)';
    c.fillRect(X(1574), 191, 54, 3);
    c.fillRect(X(1574), 199, 62, 3);
    c.fillStyle = '#ffb454';
    c.fillRect(X(1574), 206, 18, 8);

    // 회의 테이블
    fillRR(c, X(1352), 398, 288, 12, 5, '#cbb28d');
    fillRR(c, X(1362), 410, 268, 20, 3, '#b89a74');
    drawChair(c, X(1378), GROUND_Y, 1);
    drawChair(c, X(1480), GROUND_Y, 1);
    drawChair(c, X(1606), GROUND_Y, -1);

    // 회의실 화분
    drawPlant(c, X(1330), GROUND_Y, 0.8);

    // (회의실 인물은 동적 NPC로 그린다 — drawNpc)

    // 유리벽
    c.fillStyle = 'rgba(198, 226, 242, 0.20)';
    c.fillRect(X(rx + 8), 130, rw - 16, GROUND_Y - 130);
    c.strokeStyle = 'rgba(150, 178, 196, 0.75)';
    c.lineWidth = 3;
    c.strokeRect(X(rx + 8), 130, rw - 16, GROUND_Y - 130);
    c.lineWidth = 2;
    for (let i = 1; i < 4; i++) {
      c.beginPath();
      c.moveTo(X(rx + 8 + i * (rw - 16) / 4), 130);
      c.lineTo(X(rx + 8 + i * (rw - 16) / 4), GROUND_Y);
      c.stroke();
    }
    // 유리 반사
    c.fillStyle = 'rgba(255,255,255,0.14)';
    c.beginPath();
    c.moveTo(X(rx + 40), GROUND_Y); c.lineTo(X(rx + 120), 130);
    c.lineTo(X(rx + 160), 130); c.lineTo(X(rx + 80), GROUND_Y);
    c.closePath(); c.fill();

    // 문
    c.strokeStyle = 'rgba(120, 140, 160, 0.9)';
    c.lineWidth = 4;
    c.strokeRect(X(rx + 14), 150, 92, GROUND_Y - 150);
    fillRR(c, X(rx + 96), 320, 6, 26, 3, '#9aa8b8');

    // '회의 중' 표시
    fillRR(c, X(rx + 34), 96, 74, 22, 6, 'rgba(226, 74, 96, 0.92)');
    c.fillStyle = '#fff';
    c.font = '800 11px "Noto Sans KR", "Malgun Gothic", sans-serif';
    c.textAlign = 'center';
    c.fillText('회의 중', X(rx + 71), 111);
    c.textAlign = 'left';
  }

  function drawHallZone(c, camX) {
    const X = (v) => v - camX;

    // 게시판
    fillRR(c, X(1820), 146, 118, 108, 3, '#b98a5a');
    strokeRR(c, X(1820), 146, 118, 108, 3, '#9c6f43', 3);
    const notes = [[1832, 160, '#fff3b0'], [1860, 164, '#c8e6ff'], [1888, 158, '#ffd0d8'], [1838, 200, '#d9f7c8'], [1874, 206, '#fff3b0']];
    notes.forEach((n) => { c.fillStyle = n[2]; c.fillRect(X(n[0]), n[1], 22, 26); });

    // 복사기
    fillRR(c, X(1820), 356, 104, 114, 4, '#d5dbe2');
    fillRR(c, X(1820), 350, 104, 12, 3, '#eef1f5');
    fillRR(c, X(1834), 372, 68, 30, 3, '#b9c2cc');
    c.fillStyle = '#8e9bab'; c.fillRect(X(1834), 410, 68, 4);
    c.fillStyle = '#f7f9fb'; c.fillRect(X(1842), 428, 50, 20);
    c.fillStyle = 'rgba(90, 150, 210, 0.65)';
    c.beginPath(); c.arc(X(1904), 386, 4, 0, Math.PI * 2); c.fill();

    // 자판기
    fillRR(c, X(2148), 244, 96, 226, 5, '#c9414f');
    fillRR(c, X(2154), 252, 66, 150, 4, '#1e2734');
    for (let r = 0; r < 4; r++) {
      for (let i = 0; i < 3; i++) {
        c.fillStyle = ['#ffd166', '#6ad4a3', '#7cb8ff', '#ff9db3'][(r + i) % 4];
        c.fillRect(X(2160 + i * 20), 260 + r * 36, 14, 20);
      }
    }
    fillRR(c, X(2154), 418, 66, 26, 3, '#141b26');
    c.fillStyle = 'rgba(120, 200, 255, 0.5)';
    c.fillRect(X(2162), 426, 20, 4);

    // (복도 인물은 동적 NPC로 그린다 — drawNpc)
  }

  function drawElevatorZone(c, camX) {
    const X = (v) => v - 80 - camX;   // 구역 좌표(2330 기준)를 2600px 월드에 맞춰 왼쪽으로 80px 시프트

    // 엘리베이터 프레임
    fillRR(c, X(2410), 140, 202, 330, 4, PAL.metalDark);
    fillRR(c, X(2414), 144, 194, 322, 3, PAL.metal);

    // 문 두 짝
    const gd = c.createLinearGradient(X(2418), 0, X(2508), 0);
    gd.addColorStop(0, '#dbe3ec'); gd.addColorStop(0.5, '#aeb9c6'); gd.addColorStop(1, '#c8d2dd');
    c.fillStyle = gd;
    c.fillRect(X(2418), 158, 92, 304);
    const gd2 = c.createLinearGradient(X(2514), 0, X(2604), 0);
    gd2.addColorStop(0, '#c8d2dd'); gd2.addColorStop(0.5, '#aeb9c6'); gd2.addColorStop(1, '#dbe3ec');
    c.fillStyle = gd2;
    c.fillRect(X(2514), 158, 92, 304);
    c.fillStyle = 'rgba(60, 70, 85, 0.55)';
    c.fillRect(X(2508), 158, 5, 304);

    // 층 표시등
    fillRR(c, X(2480), 104, 62, 26, 3, '#1c2430');
    c.fillStyle = state.clock >= LEAVE_OK ? '#ffd166' : '#7ce0a0';
    c.font = '800 14px "Courier New", monospace';
    c.textAlign = 'center';
    c.fillText(state.clock >= LEAVE_OK ? '18 ▼' : '12 ▲', X(2511), 122);
    c.textAlign = 'left';

    // 버튼 패널
    fillRR(c, X(2378), 288, 28, 58, 3, '#b9c3ce');
    c.fillStyle = '#8e9baa';
    c.beginPath(); c.arc(X(2392), 302, 4, 0, Math.PI * 2); c.fill();
    c.fillStyle = 'rgba(255, 209, 102, ' + (state.clock >= LEAVE_OK ? 0.95 : 0.4) + ')';
    c.beginPath(); c.arc(X(2392), 328, 4, 0, Math.PI * 2); c.fill();

    // 안내 표지
    fillRR(c, X(2366), 150, 36, 20, 2, '#22507a');
    c.fillStyle = '#fff';
    c.font = '800 9px "Noto Sans KR", "Malgun Gothic", sans-serif';
    c.textAlign = 'center';
    c.fillText('EV', X(2384), 164);
    c.textAlign = 'left';

    // 화분 / 매트
    drawPlant(c, X(2334), GROUND_Y, 0.85);
    fillRR(c, X(2400), 502, 214, 16, 4, 'rgba(70, 86, 106, 0.45)');
    c.fillStyle = 'rgba(255,255,255,0.16)';
    c.font = '700 8px "Noto Sans KR", sans-serif';
    c.textAlign = 'center';
    c.fillText('WELCOME', X(2507), 513);
    c.textAlign = 'left';
  }

  /* ---- 벽시계 (현재 시각 반영) ---- */
  function drawWallClock(c, camX) {
    const x = 1130 - camX, y = 152, r = 30;
    if (x < -60 || x > view.w + 60) return;
    c.fillStyle = 'rgba(255,255,255,0.9)';
    c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill();
    c.strokeStyle = '#8d97a4'; c.lineWidth = 4; c.stroke();
    c.fillStyle = 'rgba(120, 130, 145, 0.6)';
    for (let i = 0; i < 12; i++) {
      const a = i / 12 * Math.PI * 2;
      c.fillRect(x + Math.cos(a) * (r - 6) - 1, y + Math.sin(a) * (r - 6) - 1, 2, 2);
    }
    const hourA = (state.displayHour % 12) / 12 * Math.PI * 2 - Math.PI / 2;
    const minA = (state.displayHour * 60 % 60) / 60 * Math.PI * 2 - Math.PI / 2;
    c.strokeStyle = '#39424f'; c.lineWidth = 4; c.lineCap = 'round';
    c.beginPath(); c.moveTo(x, y); c.lineTo(x + Math.cos(hourA) * 14, y + Math.sin(hourA) * 14); c.stroke();
    c.lineWidth = 2.4;
    c.beginPath(); c.moveTo(x, y); c.lineTo(x + Math.cos(minA) * 21, y + Math.sin(minA) * 21); c.stroke();
    c.lineCap = 'butt';
    c.fillStyle = '#e05a72';
    c.beginPath(); c.arc(x, y, 3, 0, Math.PI * 2); c.fill();
  }

  /* ---- 사람 그리기 ---- */
  function drawPerson(c, sx, groundY, o) {
    const s = o.scale || 1;
    const dir = o.dir || 1;
    const walking = o.moving;
    const swing = walking ? Math.sin(o.walk) * 8 : Math.sin(o.walk * 0.7 + (o.phase || 0)) * 1.3;
    const bob = walking ? Math.abs(Math.sin(o.walk)) * 2.2 : Math.sin(o.walk * 1.7 + (o.phase || 0)) * 1.7;

    c.save();
    c.translate(sx, groundY);
    c.scale(s, s);

    // 그림자
    c.fillStyle = 'rgba(24, 32, 46, 0.20)';
    c.beginPath();
    c.ellipse(0, 1, 20, 5.5, 0, 0, Math.PI * 2);
    c.fill();

    c.translate(0, -bob * 0.4);
    c.scale(dir, 1);

    // 가방 (뒤쪽)
    if (o.bag) {
      fillRR(c, -20, -72, 11, 26, 4, '#a9714a');
      c.strokeStyle = '#8a5a38'; c.lineWidth = 1.6;
      c.beginPath(); c.moveTo(-15, -72); c.lineTo(-8, -60); c.stroke();
    }

    // 다리
    c.fillStyle = o.pants || '#33405a';
    fillRR(c, -10 + swing * 0.45, -32, 8, 30, 3, o.pants || '#33405a');
    fillRR(c, 2 - swing * 0.45, -32, 8, 30, 3, o.pants || '#33405a');
    // 신발
    c.fillStyle = '#232a33';
    fillRR(c, -12 + swing * 0.45, -4, 12, 5, 2, '#232a33');
    fillRR(c, 1 - swing * 0.45, -4, 12, 5, 2, '#232a33');

    // 상의
    c.fillStyle = o.suit;
    rr(c, -13, -73, 26, 43, 7);
    c.fill();
    // 셔츠 브이
    c.fillStyle = '#f2f6fc';
    c.beginPath();
    c.moveTo(-6, -73); c.lineTo(0, -60); c.lineTo(6, -73);
    c.closePath(); c.fill();
    // 넥타이
    if (o.tie) {
      c.fillStyle = o.tie;
      c.beginPath();
      c.moveTo(0, -66); c.lineTo(3.2, -61); c.lineTo(0, -48); c.lineTo(-3.2, -61);
      c.closePath(); c.fill();
    }
    // 팔
    c.save();
    c.translate(-11, -68);
    c.rotate(walking ? swing * 0.05 : 0.03);
    fillRR(c, -4, 0, 7, 28, 3.5, o.suitDark || o.suit);
    c.fillStyle = o.skin;
    c.beginPath(); c.arc(-0.5, 29, 3.6, 0, Math.PI * 2); c.fill();
    c.restore();

    // 목
    c.fillStyle = o.skin;
    c.fillRect(-3.5, -78, 7, 7);
    // 머리
    c.fillStyle = o.skin;
    c.beginPath(); c.arc(0, -85, 10.5, 0, Math.PI * 2); c.fill();
    // 머리카락
    c.fillStyle = o.hair;
    c.beginPath();
    if (o.hairStyle === 'long') {
      c.arc(0, -86.5, 10.8, Math.PI * 1.02, Math.PI * 2.02);
      c.rect(-10.8, -87, 4, 16);
      c.rect(6.8, -87, 4, 16);
    } else {
      c.arc(0, -86.5, 10.8, Math.PI, Math.PI * 2);
      c.rect(-10.8, -87, 21.6, 3.4);
    }
    c.fill();
    // 눈
    c.fillStyle = '#2a2f38';
    c.beginPath(); c.arc(4.2, -85.4, 1.5, 0, Math.PI * 2); c.fill();
    c.beginPath(); c.arc(-1.2, -85.4, 1.5, 0, Math.PI * 2); c.fill();

    c.restore();
  }

  /* ---- 팀원 NPC ---- */
  const NPC_STYLE = {
    lee:  { suit: '#5f7fb8', suitDark: '#4a69a0', pants: '#33405a', skin: '#f2c9a0', hair: '#3a2f2f', hairStyle: 'long' },
    kim:  { suit: '#c98fa0', suitDark: '#b5798c', pants: '#4a4a58', skin: '#f6d2b0', hair: '#2b2b33', hairStyle: 'long' },
    vp:   { suit: '#3b4658', suitDark: '#2f3948', pants: '#2c3340', skin: '#e8c4a0', hair: '#4b4f57', hairStyle: 'short', tie: '#8a2f3f' },
    park: { suit: '#6d7a8a', suitDark: '#586475', pants: '#2f3644', skin: '#eec7a2', hair: '#232833', hairStyle: 'short', tie: '#3f6f9e' }
  };

  function drawNpc(c, sx, kind) {
    const st = NPC_STYLE[kind];
    if (!st) return;
    const mood = state.crew[kind] != null ? moodOf(state.crew[kind]) : 'ok';
    personFn()(c, sx, GROUND_Y, Object.assign({ dir: -1, walk: tNow * 0.7, scale: 1, mood: mood, role: ROLE_OF[kind] }, st));
  }

  /* ---- 구역 표지 / 말풍선 ---- */
  /* v9: 화면이 작아 캔버스가 축소되면 글씨는 그만큼 키운다 (최대 1.6배) */
  function textScale() { return clamp(0.9 / (view.scale || 1), 1, 1.6); }

  function drawZonePlate(c, z, camX, index) {
    const cx = zoneCenter(z) - camX;
    /* v8: 잠금 대신 '지금 상태' — ❗ 열린 사건 / ⏰ 예정 / ✓ 끝 / ✕ 놓침 */
    const st = beatStatus(z.id);
    const bw = beatWin(z.id);
    const current = st === 'open' || (z.id === 'elevator' && state.clock >= LEAVE_OK);
    const done = st === 'done';
    const locked = st === 'missed';
    const pre = st === 'open' ? '❗ ' : st === 'upcoming' && bw && bw.at != null ? '⏰' + fmtClock(bw.at) + ' ' : done ? '✓ ' : locked ? '✕ ' : '';
    const label = pre + z.name + (z.id === 'elevator' ? (state.clock >= LEAVE_OK ? ' · 퇴근 가능' : ' · 외근') : '');
    void index;
    const ts = textScale();
    c.font = '800 ' + Math.round(11 * ts) + 'px "Noto Sans KR", "Malgun Gothic", sans-serif';
    const tw = c.measureText(label).width;
    const w = tw + 22 * ts, h = 20 * ts;
    const x = cx - w / 2, y = 498;

    c.globalAlpha = locked ? 0.55 : 1;
    fillRR(c, x, y, w, h, 10, current ? 'rgba(24, 58, 46, 0.92)' : 'rgba(16, 22, 32, 0.72)');
    strokeRR(c, x, y, w, h, 10, current ? 'rgba(108, 243, 164, 0.9)' : done ? 'rgba(120, 200, 255, 0.5)' : 'rgba(255,255,255,0.25)', 1.5);
    c.fillStyle = current ? '#b7ffd2' : done ? '#bcd9f5' : '#d5dde8';
    c.textAlign = 'center';
    c.fillText(label, cx, y + h * 0.7);
    c.textAlign = 'left';
    c.globalAlpha = 1;

    if (current) {
      // 현재 구역 위로 통통 튀는 화살표
      const bob = Math.sin(tNow * 3.4) * 4;
      c.fillStyle = 'rgba(108, 243, 164, 0.9)';
      const ax = cx, ay = 486 + bob;
      c.beginPath();
      c.moveTo(ax - 6, ay - 9); c.lineTo(ax + 6, ay - 9); c.lineTo(ax, ay);
      c.closePath(); c.fill();
    }
  }

  function drawBubble(c, camX, target, text, good) {
    if (!target) return;
    const anchor = ZONE_ANCHOR[target.id];
    if (!anchor) return;
    const ts = textScale();
    c.font = '800 ' + Math.round(12 * ts) + 'px "Noto Sans KR", "Malgun Gothic", sans-serif';
    const tw = c.measureText(text).width;
    const w = tw + 24 * ts, h = 28 * ts;
    let x = anchor.x - camX - w / 2;
    x = clamp(x, 8, view.w - w - 8);
    const y = anchor.y - h - 6;

    c.globalAlpha = 0.98;
    fillRR(c, x, y, w, h, 9, 'rgba(255, 253, 246, 0.97)');
    strokeRR(c, x, y, w, h, 9, good ? 'rgba(70, 190, 120, 0.9)' : 'rgba(150, 160, 175, 0.85)', 1.6);
    // 꼬리
    c.fillStyle = 'rgba(255, 253, 246, 0.97)';
    c.beginPath();
    c.moveTo(anchor.x - camX - 6, y + h - 1);
    c.lineTo(anchor.x - camX + 6, y + h - 1);
    c.lineTo(anchor.x - camX, y + h + 8);
    c.closePath(); c.fill();
    c.fillStyle = good ? '#1d6b46' : '#5b6472';
    c.textAlign = 'center';
    c.fillText(text, x + w / 2, y + h * 0.65);
    c.textAlign = 'left';
    c.globalAlpha = 1;
  }

  /* ---- 머리 위 상태 아이콘 ---- */
  function crewIcon(id, zi) {
    if (zi >= 0 && beatStatus(ZONES[zi].id) === 'open') return '❗';
    const v = state.crew[id];
    if (v < 40) return '💦';
    if (openTasks(id).length) return '📝';
    if (v >= 72) return '☕';
    return '🔥';
  }
  function playerIcon() {
    if (state.stats.mental < 32) return '🔥';
    if (state.caffeine) return '☕';
    return nearZone() ? '💡' : '💼';
  }
  function moodOf(v) { return v >= 74 ? 'happy' : v >= 45 ? 'ok' : v >= 32 ? 'tired' : 'crisis'; }
  const ROLE_OF = { lee: 'planner', kim: 'designer', park: 'field', vp: 'vp' };
  function personFn() { return (window.OFFICE_ART && window.OFFICE_ART.drawPerson) || drawPerson; }

  /* 외근 배경 — art-extra.js가 있으면 그것을, 없으면 간단한 거리 */
  function drawOutside(c) {
    const dest = (window.OFFICE_OPEN && window.OFFICE_OPEN.OUTSIDE && window.OFFICE_OPEN.OUTSIDE[state.outside]) || {};
    const scene = dest.scene || 'store';
    if (window.OFFICE_ART && window.OFFICE_ART.drawStreet) {
      try { window.OFFICE_ART.drawStreet(c, view, scene, tNow, state.displayHour); } catch (e) { drawStreetFallback(c, scene); }
    } else drawStreetFallback(c, scene);
    const px = view.w * 0.36;
    personFn()(c, px, GROUND_Y, {
      dir: 1, walk: tNow * 0.7, moving: false, suit: '#3b6ef0', suitDark: '#2c57c4', pants: '#2c3a5c',
      skin: '#f2c9a0', hair: '#232833', hairStyle: 'short', scale: 1.05, tie: '#e8b04b', bag: true, phase: 0.7,
      mood: moodOf(state.stats.mental), role: 'lead'
    });
    const ev = eventOf('out:' + state.outside);
    const npc = ev && ev.npc && NPC_STYLE[ev.npc] ? ev.npc : null;
    const guest = npc ? NPC_STYLE[npc] : { suit: '#7a8f6a', suitDark: '#66795a', pants: '#3a3f48', skin: '#eec7a2', hair: '#3a332c', hairStyle: 'short' };
    personFn()(c, view.w * 0.6, GROUND_Y, Object.assign({ dir: -1, walk: tNow * 0.6, moving: false, scale: 1.05,
      mood: npc ? moodOf(state.crew[npc] || 60) : 'ok', role: npc ? ROLE_OF[npc] : 'field' }, guest));
    c.font = '800 13px "Noto Sans KR", "Malgun Gothic", sans-serif';
    const label = '🚶 외근 · ' + (dest.name || '현장') + ' · ' + fmtClock(state.clock);
    const tw = c.measureText(label).width + 26;
    fillRR(c, view.w / 2 - tw / 2, 498, tw, 22, 11, 'rgba(16, 22, 32, 0.78)');
    c.fillStyle = '#ffe3a3';
    c.textAlign = 'center';
    c.fillText(label, view.w / 2, 513);
    c.textAlign = 'left';
  }
  function drawStreetFallback(c, scene) {
    const sky = c.createLinearGradient(0, 0, 0, 470);
    sky.addColorStop(0, '#9ccfee'); sky.addColorStop(1, '#e8f3f7');
    c.fillStyle = sky; c.fillRect(0, 0, view.w, 470);
    c.fillStyle = scene === 'printer' ? '#9a8f84' : scene === 'venue' ? '#d9c7a8' : '#c9b49a';
    c.fillRect(view.w * 0.12, 150, view.w * 0.76, 320);
    c.fillStyle = '#6f7b89'; c.fillRect(0, 470, view.w, 70);
    c.fillStyle = '#8a96a4'; c.fillRect(0, 470, view.w, 6);
  }

  function drawStatusIcon(c, sx, y, emoji, isPlayer) {
    if (!emoji) return;
    const bob = Math.sin(tNow * 2.5 + sx * 0.02) * 2.4;
    const w = 26, h = 22;
    const x = sx - w / 2, yy = y + bob;
    c.globalAlpha = isPlayer ? 0.96 : 0.9;
    fillRR(c, x, yy, w, h, 8, 'rgba(16, 22, 34, 0.74)');
    strokeRR(c, x, yy, w, h, 8, isPlayer ? 'rgba(124, 196, 255, 0.8)' : 'rgba(255,255,255,0.32)', 1.2);
    c.beginPath();
    c.moveTo(sx - 4, yy + h); c.lineTo(sx + 4, yy + h); c.lineTo(sx, yy + h + 5);
    c.closePath();
    c.fillStyle = 'rgba(16, 22, 34, 0.74)';
    c.fill();
    c.font = '700 12px "Noto Color Emoji", "Segoe UI Emoji", "Noto Sans KR", sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillStyle = '#fff';
    c.fillText(emoji, sx, yy + h / 2 + 1);
    c.textBaseline = 'alphabetic';
    c.textAlign = 'left';
    c.globalAlpha = 1;
  }

  /* ---- 플로팅 스탯 팝업 ---- */
  function drawFloaters(c, camX) {
    if (!FX.floaters.length) return;
    c.textAlign = 'center';
    for (const f of FX.floaters) {
      const t = f.life / f.max;
      const a = t < 0.1 ? t / 0.1 : Math.max(0, 1 - (t - 0.1) / 0.9);
      const x = f.x - camX;
      const y = f.y - 48 * t;
      c.globalAlpha = a;
      c.font = '900 ' + (f.big ? 20 : 14) + 'px "Noto Sans KR", "Malgun Gothic", sans-serif';
      c.lineWidth = 3.4;
      c.strokeStyle = 'rgba(10, 14, 22, 0.82)';
      c.strokeText(f.text, x, y);
      c.fillStyle = f.color;
      c.fillText(f.text, x, y);
    }
    c.globalAlpha = 1;
    c.textAlign = 'left';
  }

  /* ---- 시간대 분위기 오버레이 ---- */
  function drawAmbient(c) {
    const h = state.displayHour;
    const dusk = clamp((h - 15.6) / 1.9, 0, 1) * (1 - clamp((h - 18.6) / 1.4, 0, 1));
    const night = clamp((h - 18.2) / 1.6, 0, 1);
    if (dusk > 0.01) {
      c.fillStyle = 'rgba(255, 146, 74, ' + (dusk * 0.16) + ')';
      c.fillRect(0, 0, view.w, view.h);
    }
    if (night > 0.01) {
      c.fillStyle = 'rgba(26, 32, 74, ' + (night * 0.22) + ')';
      c.fillRect(0, 0, view.w, view.h);
    }
    // 공기 중 먼지·빛입자 (사무실 생동감)
    for (let i = 0; i < 16; i++) {
      const dx = ((i * 197 + tNow * (6 + (i % 4) * 2)) % (view.w + 60)) - 30;
      const dy = 120 + ((i * 91 + Math.sin(tNow * 0.5 + i) * 26) % 320);
      c.fillStyle = 'rgba(255, 250, 232, ' + (0.05 + (i % 3) * 0.022) + ')';
      c.beginPath();
      c.arc(dx, dy, 1.3, 0, Math.PI * 2);
      c.fill();
    }
    // 비네트
    const vg = c.createRadialGradient(view.w / 2, view.h / 2, view.h * 0.35, view.w / 2, view.h / 2, view.h * 0.95);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(10, 16, 26, 0.28)');
    c.fillStyle = vg;
    c.fillRect(0, 0, view.w, view.h);
  }

  /* ---- 전체 렌더 ---- */
  function render() {
    const camX = camera.x;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = PAL.floorBot;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const k = view.dpr * view.scale;
    if (view.oy) {          // v9 세로 화면: 위는 천장·벽, 아래는 바닥 색으로 이어 붙인다
      const top = Math.round(view.oy * k);
      const g = ctx.createLinearGradient(0, 0, 0, top);
      g.addColorStop(0, '#fff6ea');
      g.addColorStop(1, PAL.ceil);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, canvas.width, top + 1);
    }
    const sh = FX.offset();
    ctx.setTransform(k, 0, 0, k, sh.x * k, (sh.y + (view.oy || 0)) * k);

    if (state.outside) {          // v8: 외근 중에는 사무실 대신 현장
      drawOutside(ctx);
      drawFloaters(ctx, 0);
      return;
    }

    drawRoom(ctx, camX);
    for (let i = 0; i < WINDOWS.length; i++) drawWindow(ctx, WINDOWS[i], camX, i);
    drawWallClock(ctx, camX);

    // 사이사이 화분
    [560, 950, 1520, 2030, 2530, 2940].forEach((px) => {
      if (px - camX > -80 && px - camX < view.w + 80) drawPlant(ctx, px - camX, GROUND_Y, 0.95);
    });

    // 구역 (기존 v2 아트를 새 좌표로 옮려 그린다)
    const visible = (z) => z.x + z.w + 320 > camX && z.x - 320 < camX + view.w;
    const ART = {
      myDesk: drawDeskZone, teamA: drawDeskZone, pantry: drawPantryZone,
      meeting: drawMeetingZone, teamB: drawHallZone, elevator: drawElevatorZone
    };
    ZONES.forEach((z) => {
      if (!visible(z) || !ART[z.id]) return;
      ctx.save();
      ctx.translate(ART_DX[z.id] || 0, 0);
      ART[z.id](ctx, camX);
      ctx.restore();
    });

    // 팀원 NPC — v8: 팀원은 늘 자기 자리에 있다. 부대표는 회의 전후로 회의실에
    ZONES.forEach((z) => {
      if (!visible(z) || NPC_AT[z.id] === undefined) return;
      const home = CREW.find((m) => m.zone === z.id);
      let who = home ? home.id : null;
      if (!who) {
        const ev = eventOf(z.id);
        const w = beatWin(z.id);
        if (ev && ev.npc && (!w || (state.clock >= w.from - 30 && state.clock <= w.until + 30))) who = ev.npc;
      }
      if (who) drawNpc(ctx, NPC_AT[z.id] - camX, who);
    });

    // 구역 표지
    ZONES.forEach((z, i) => { if (visible(z)) drawZonePlate(ctx, z, camX, i); });

    // 플레이어
    personFn()(ctx, player.x - camX, GROUND_Y, {
      dir: player.dir, walk: player.walk, moving: player.moving,
      suit: '#3b6ef0', suitDark: '#2c57c4', pants: '#2c3a5c',
      skin: '#f2c9a0', hair: '#232833', hairStyle: 'short', scale: 1, tie: '#e8b04b', bag: true,
      phase: 0.7, mood: moodOf(state.stats.mental), role: 'lead'
    });

    // 머리 위 상태 아이콘 (팀원·나)
    CREW.forEach((m) => {
      const zi = zoneIndex(m.zone);
      if (zi < 0 || NPC_AT[m.zone] === undefined) return;
      if (!visible(ZONES[zi])) return;
      drawStatusIcon(ctx, NPC_AT[m.zone] - camX, GROUND_Y - 120, crewIcon(m.id, zi));
    });
    {
      const mi = zoneIndex('meeting');
      if (mi >= 0 && visible(ZONES[mi])) {
        const ms = beatStatus('meeting');
        drawStatusIcon(ctx, 1862 - camX, GROUND_Y - 120, ms === 'open' ? '❗' : ms === 'upcoming' ? '📊' : ms === 'missed' ? '💢' : '✅');
      }
    }
    drawStatusIcon(ctx, player.x - camX, GROUND_Y - 118, playerIcon(), true);

    // 말풍선 / 안내
    if (state.phase === 'explore') {
      const n = lastNear;
      if (n) {
        const open = beatStatus(n.zone.id) === 'open';
        drawBubble(ctx, camX, n.zone, (open ? '❗ ' : '') + '행동 · ' + n.zone.name, open);
      }
    }

    drawFloaters(ctx, camX);
    drawAmbient(ctx);
  }

  /* ---- 엔딩 콘페티 (별도 캔버스, 오버레이 위) ---- */
  let fx2 = null;
  function drawFx() {
    const el = $('fx');
    if (!el) return;
    if (!fx2) fx2 = el.getContext('2d');
    const dpr = view.dpr;
    fx2.setTransform(dpr, 0, 0, dpr, 0, 0);
    fx2.clearRect(0, 0, el.width / dpr, el.height / dpr);
    for (const p of FX.confetti) {
      fx2.save();
      fx2.translate(p.x, p.y);
      fx2.rotate(p.rot);
      fx2.globalAlpha = p.life > 4.6 ? Math.max(0, 1 - (p.life - 4.6) / 1.4) : 1;
      fx2.fillStyle = p.color;
      fx2.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      fx2.restore();
    }
    if (!FX.confetti.length && FX.fxOn) {
      FX.fxOn = false;
      el.classList.remove('on');
      fx2.clearRect(0, 0, el.width / dpr, el.height / dpr);
    }
  }

  /* ==========================================================================
   * 12. 루프
   * ========================================================================*/
  let prev = 0;
  function frame(now) {
    const dt = Math.min(0.05, (now - prev) / 1000 || 0.016);
    prev = now;
    update(dt);
    render();
    drawFx();
    requestAnimationFrame(frame);
  }

  refreshIntro();
  refreshHud();
  updateColBadges();
  initKeyUI();
  updateProximity();
  requestAnimationFrame(frame);

  /* ==========================================================================
   * 13. 자동 검증용 핸들 (개발/테스트)
   * ========================================================================*/
  window.__officeGame = {
    state,
    player,
    zones: ZONES,
    days: DAYS,
    view,
    nearZone: () => nearZone(),
    interact,
    goto(zoneId, thenInteract) {
      const i = zoneIndex(zoneId);
      if (i < 0) return false;
      placePlayerAt(i);
      if (thenInteract) interact();
      return true;
    },
    eventOf: (id) => eventOf(id),
    crew: () => Object.assign({}, state.crew),
    crewLevels: () => {
      const o = {};
      CREW.forEach((m) => { o[m.id] = crewWord(state.crew[m.id]); });
      return o;
    },
    miniInfo: () => (mini.open ? {
      kind: mini.cfg.kind,
      id: mini.kind,
      marker: mini.marker,
      left: mini.tLeft,
      round: mini.round,
      hits: mini.hits,
      locked: mini.locked,
      zoneLeft: mini.cfg.zoneLeft,
      zoneWidth: mini.cfg.zoneWidth,
      need: mini.cfg.need || 1,
      rounds: mini.cfg.rounds || 1,
      badText: mini.deck ? ((mini.deck.cards.filter((c) => c.bad)[0] || {}).text || null) : null
    } : null),
    collection: () => readCollection(),
    openCollection, closeCollection,
    gemini: {
      storeKey: GEMINI.KEY_STORE,
      modelStore: GEMINI.MODEL_STORE,
      model: GEMINI.MODEL,
      candidates: GEMINI.MODEL_CANDIDATES,
      apiRoot: GEMINI.API_ROOT,
      endpoint: GEMINI.BASE,
      activeModel: () => GEMINI.currentModel(),
      shortModel: GEMINI.shortModel,
      listModels: (k) => GEMINI.listModels(k || GEMINI.getKey()),
      probe: () => GEMINI.probe(),
      clearModelCache: () => GEMINI.clearModelCache(),
      generateDay: (t) => GEMINI.generateDay(t),
      verifyPhoto: (b, m, c) => GEMINI.verifyPhoto(b, m, c),
      hasKey: () => GEMINI.hasKey(),
      key: () => GEMINI.getKey(),
      masked: () => GEMINI.mask(GEMINI.getKey()),
      save: (k) => GEMINI.save(k),
      clear: () => GEMINI.clear(),
      lastError: () => keyErrorMsg,
      openModal: openKeyModal,
      closeModal: closeKeyModal
    },
    sound: {
      muted: () => SND.isMuted(),
      set: (v) => { SND.setMuted(v); syncSoundBtn(); }
    },
    fx: () => ({ floaters: FX.floaters.length, confetti: FX.confetti.length, shake: FX.shakeT }),
    /* v8 열린 하루 — 자동 테스트용 */
    clock: () => state.clock,
    tasks: () => state.tasks.map((t) => ({ id: t.id, title: t.title, owner: t.owner, progress: Math.round(t.progress / t.work * 100), deadline: t.deadline, done: t.done, missed: t.missed })),
    beats: () => { const o = {}; Object.keys(state.beats).forEach((z) => { o[z] = beatStatus(z); }); return o; },
    counters: () => Object.assign({}, state.counters),
    openMenu: (zoneId) => { const i = zoneIndex(zoneId); if (i < 0) return false; placePlayerAt(i); state.phase = 'explore'; openZoneMenu(zoneId); return true; },
    doAction(zoneId, actionId, taskId) {
      const a = zoneActions(zoneId).find((x) => x.id === actionId);
      if (!a) return false;
      if (state.phase !== 'dialogue') openZoneMenu(zoneId);
      runAction(zoneId, a, taskId ? state.tasks.find((t) => t.id === taskId) : undefined);
      return true;
    },
    skipTo(minute) { advanceClock(minute - state.clock, 'idle'); afterTick(); return state.clock; },
    leave: () => { leaveNow(); },
    snapshot() {
      const n = nearZone();
      return {
        phase: state.phase,
        clock: fmtClock(state.clock),
        tasks: state.tasks.map((t) => t.id + ':' + Math.round(t.progress / t.work * 100) + (t.done ? '✓' : t.missed ? '✗' : '') + '@' + t.owner),
        dayIndex: state.dayIndex,
        dayBadge: state.day.badge,
        dayTitle: state.day.title,
        step: state.step,
        time: ui.time.textContent,
        stats: {
          mental: Math.round(state.stats.mental),
          team: Math.round(state.stats.team),
          trust: Math.round(state.stats.trust)
        },
        caffeine: state.caffeine,
        flags: Object.keys(state.flags).filter((k) => state.flags[k]),
        playerX: Math.round(player.x),
        near: n ? n.zone.id : null,
        dialogueOpen: !ui.dialogue.classList.contains('hidden'),
        speaker: ui.dlgSpeaker.textContent,
        text: ui.dlgText.textContent.slice(0, 60),
        choices: [...ui.dlgChoices.querySelectorAll('.choice')].map((b) => ({
          label: b.querySelector('.label').innerText.replace(/\s+/g, ' ').trim(),
          locked: b.disabled
        })),
        daySumOpen: !ui.daysum.classList.contains('hidden'),
        endingOpen: !ui.ending.classList.contains('hidden'),
        ending: state.endingId,
        early: state.early,
        log: state.log.slice(),
        title: state.day.title,
        miniDone: Object.keys(state.miniDone),
        miniOpen: mini.open,
        crew: Object.assign({}, state.crew),
        collection: readCollection().ids.slice(),
        muted: SND.isMuted()
      };
    }
  };
})();
