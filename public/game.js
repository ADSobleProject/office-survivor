/* ============================================================================
 * 오피스 서바이버 v3 — 팀장 시점 · 3일 연속 스토리
 *
 *   전투 없음. 넓은 사무실을 좌우로 걸어 다니며 6개 구역(내 자리 → 팀원 자리 A →
 *   탕비실 → 회의실 → 복도·자판기 → 엘리베이터)의 사건을 만난다. 주인공은
 *   외식 프랜차이즈 본사 마케팅 팀장. 위(부대표)와 아래(팀원), 외부(매장·인플루언서)
 *   사이에서 선택으로 '내 멘탈 · 팀워크 · 임원 신뢰'를 움직이고 1일차 → 2일차 →
 *   3일차가 이어진다. 2·3일차 사건은 1일차 선택의 결과로 달라진다.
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
  const SAVE_KEY = 'office-survivor.v3.save';
  const STAT_KEYS = ['mental', 'team', 'trust'];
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
    pendingSave: null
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
    view.w = w / view.scale;            // 화면 비율에 따라 보이는 가로 폭이 달라진다
    view.h = DESIGN_H;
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
    dsNext: $('btn-nextday')
  };

  function setPadsVisible(v) {
    ui.pads.classList.toggle('off', !v);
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
  }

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
      const d = Number(effects && effects[k]) || 0;
      if (!d) continue;
      const before = state.stats[k];
      state.stats[k] = clamp(before + d, 0, 100);
      diffs[k] = Math.round(state.stats[k] - before);
    }
    refreshHud();
    if (!silent) for (const k in diffs) pulseStat(k, diffs[k]);
    return diffs;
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

  $('btn-action').addEventListener('click', () => interact());

  window.addEventListener('keydown', (e) => {
    const k = e.key;
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', ' ', 'Spacebar'].includes(k)) e.preventDefault();

    // 모달이 떠 있으면 게임 입력을 막는다 (사진 인증 중 Space로 대화가 넘어가는 사고 방지)
    const modalOpen = !ui.photoModal.classList.contains('hidden') ||
      !ui.storyModal.classList.contains('hidden') ||
      !ui.ending.classList.contains('hidden') ||
      !ui.intro.classList.contains('hidden');
    if (modalOpen) {
      if (k === 'Escape') {
        if (!ui.storyModal.classList.contains('hidden')) closeStory();
        if (!ui.photoModal.classList.contains('hidden')) closePhoto(true);
      }
      return;
    }

    if (ui.dialogue.classList.contains('hidden') === false) {
      if (k === ' ' || k === 'Enter') { e.preventDefault(); advanceDialogue(); return; }
      if (/^[1-4]$/.test(k)) {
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
  let lastHint = '';

  function updateProximity() {
    const n = state.phase === 'explore' ? nearZone() : null;
    const cur = n ? n.index : -1;
    const ready = cur === state.step;
    ui.action.classList.toggle('ready', ready);

    let hint;
    if (state.phase === 'explore') {
      if (ready) hint = '';                        // 말풍선이 이미 안내하므로 상단 문구는 감춘다
      else if (n) hint = n.index > state.step ? '🔒 ' + ZONES[n.index].timeLabel + '에 열립니다' : ZONES[n.index].name + ' · 이미 지나온 시간';
      else {
        const t = ZONES[state.step];
        hint = '▶ ' + t.name + ' · ' + t.timeLabel + ' — 걸어가서 행동';
      }
    } else {
      hint = '';
    }
    if (hint !== lastHint) {
      lastHint = hint;
      ui.hint.textContent = hint;
      ui.hint.classList.toggle('hidden', !hint);
    }
    lastNear = n;
  }

  function interact() {
    if (state.phase !== 'explore') return;
    const n = nearZone();
    if (!n) {
      toast('가까이 가서 행동해야 해요. ▶ ' + ZONES[state.step].name);
      return;
    }
    if (n.index > state.step) {
      toast('🔒 아직 ' + n.zone.timeLabel + '. 지금은 ' + ZONES[state.step].name + ' 차례');
      return;
    }
    if (n.index < state.step) {
      toast(n.zone.name + ' — 이미 지나온 시간이에요');
      return;
    }
    openDialogue(n.zone.id);
  }

  /* ==========================================================================
   * 6. 대화 / 선택지
   * ========================================================================*/
  const dlg = {
    zoneId: null,
    lines: [],
    idx: 0,
    stage: 'lines',      // lines | choices | result | final
    choice: null,
    photoChoice: null
  };

  function snapshot() {
    return {
      flags: state.flags,
      mental: state.stats.mental,
      team: state.stats.team,
      trust: state.stats.trust,
      caffeine: state.caffeine,
      day: state.day.id
    };
  }

  function eventOf(zoneId) {
    if (zoneId === 'elevator') {
      const e = state.day.elevator;
      return { speaker: e.speaker, lines: e.lines, choices: null, npc: null };
    }
    const ev = state.day.zones[zoneId];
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
    ui.dlgSpeaker.textContent = ev.speaker;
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
      } else {
        dlg.stage = 'choices';
        renderChoices();
      }
    } else if (dlg.stage === 'result') {
      if (state.early) { showEnding(true); return; }
      const zoneId = dlg.zoneId;
      closeDialogue();
      advanceStep(zoneId);
    }
  }

  function closeDialogue() {
    ui.dialogue.classList.add('hidden');
    ui.dlgChoices.innerHTML = '';
    ui.dlgActions.innerHTML = '';
    state.phase = 'explore';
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
        '<span class="hint">' + (locked ? '🔒 카페인 방어막 필요' : ch.hint) + '</span>';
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
    }
    if (ch.flag) state.flags[ch.flag] = true;
    const entry = {
      day: state.dayIndex + 1,
      dayBadge: state.day.badge,
      zone: ZONES[zoneIndex(dlg.zoneId)].name,
      label: ch.label.replace(/^📷\s*/, '')
    };
    state.log.push(entry);
    state.dayLog.push(entry);
    dlg.stage = 'result';
    dlg.choice = ch;

    ui.dlgText.innerHTML = '<span class="em">' + (ch.resultTitle || '선택 완료') + '</span>\n' + (ch.result || '');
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

  function advanceStep(fromZoneId) {
    state.step = Math.min(ELEVATOR_INDEX, state.step + 1);
    const z = ZONES[state.step];
    state.hourTarget = z.hour;
    if (state.step === ELEVATOR_INDEX) {
      toast('🌇 18:30 — 엘리베이터 앞에서 하루를 정리하자', 2600);
    } else {
      toast('🕘 ' + z.timeLabel + ' — ' + (OPEN_MSG[z.id] || z.name + '이 열렸다'), 2400);
    }
    updateProximity();
  }

  /* ==========================================================================
   * 7. 현실 인증 (카페인 방어막)
   * ========================================================================*/
  async function postApi(url, payload) {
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

  function openPhoto(ch) {
    dlg.photoChoice = ch;
    state.phase = 'photo';
    ui.photoStatus.textContent = '';
    ui.photoPreview.innerHTML = '☕';
    $('photo-desc').innerHTML = '지금 손에 든 컵이나 음료를 찍어 올리면 <b>카페인 방어막</b>이 전개됩니다.\n' +
      '멘탈 +25, 그리고 오후 회의실에서 히든 선택지가 열립니다.';
    ui.photoModal.classList.remove('hidden');
    ui.cameraInput.value = '';
  }

  function closePhoto(cancelled) {
    ui.photoModal.classList.add('hidden');
    if (state.phase === 'photo') {
      state.phase = 'dialogue';
      if (cancelled || !dlg.choice) {
        dlg.stage = 'choices';
        renderChoices();
      }
    }
  }

  $('btn-photo-close').addEventListener('click', () => closePhoto(true));
  $('btn-photo-shot').addEventListener('click', () => ui.cameraInput.click());

  ui.cameraInput.addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    ui.photoStatus.textContent = 'AI가 현실 인증 사진을 판독하는 중...';
    try {
      const { base64, mimeType } = await fileToBase64(file);
      const res = await postApi('/api/verify-photo', {
        imageBase64: base64,
        mimeType,
        criteria: 'A photo of a coffee cup, beverage can, tumbler or bottle held in hand or on a desk. Not a screen, ID card or document.'
      });
      if (res.error) throw new Error(res.error);
      const result = res.offline ? { pass: true, comment: '[Mock] 브라우저 데모 인증 완료!' } : res.data;

      if (result && result.pass) {
        ui.photoPreview.innerHTML = '<img alt="인증 사진" src="' + URL.createObjectURL(file) + '">';
        ui.photoStatus.textContent = '✅ 인증 성공! ' + (result.comment || '');
        setTimeout(() => {
          ui.photoModal.classList.add('hidden');
          state.phase = 'dialogue';
          resetStepForPhoto();
          applyChoice(dlg.photoChoice);
          toast('☕ 카페인 방어막 전개 — 회의실 히든 선택지 해금', 2600);
        }, 700);
      } else {
        ui.photoStatus.textContent = '❌ 인증 실패: ' + ((result && result.comment) || '컵이나 음료가 보이지 않아요.');
      }
    } catch (err) {
      ui.photoStatus.textContent = '❌ 처리 중 오류: ' + err.message;
    }
    ui.cameraInput.value = '';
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
        v: 3,
        dayIndex: state.dayIndex,
        stats: state.stats,
        flags: state.flags,
        caffeine: state.caffeine,
        log: state.log,
        step: state.step
      }));
    } catch (e) { /* 저장이 막힌 브라우저는 그냥 진행 */ }
  }

  function readSave() {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return null;
      const s = JSON.parse(raw);
      if (!s || s.v !== 3 || typeof s.dayIndex !== 'number' || s.dayIndex < 0 || s.dayIndex > 2) return null;
      if (!s.stats || typeof s.stats.mental !== 'number') return null;
      return s;
    } catch (e) { return null; }
  }

  function clearSave() {
    try { localStorage.removeItem(SAVE_KEY); } catch (e) {}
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
    placePlayerAt(0);
    closeAllModals();
    refreshHud();
    updateProximity();
    toast('📖 ' + state.day.badge + ' · ' + state.day.weekday + '요일 — ' + state.day.title, 3200);
  }

  function startNewGame(customDay) {
    state.stats = { mental: START.mental, team: START.team, trust: START.trust };
    state.flags = {};
    state.log = [];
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
    state.step = clamp(s.step | 0, 0, ELEVATOR_INDEX);
    state.dayLog = state.log.filter((e) => e.day === s.dayIndex + 1);
    state.dayStart = { mental: state.stats.mental, team: state.stats.team, trust: state.stats.trust };
    placePlayerAt(state.step);
    state.hourTarget = ZONES[state.step].hour;
    state.displayHour = state.hourTarget;
    refreshHud();
    updateProximity();
    toast('💾 이어서 — ' + state.day.badge + ' ' + ZONES[state.step].timeLabel, 2800);
  }

  function refreshIntro() {
    state.pendingSave = readSave();
    const s = state.pendingSave;
    const startBtn = $('btn-start');
    const newBtn = $('btn-newgame');
    const hint = $('intro-hint');
    if (s) {
      startBtn.textContent = '이어서 하기 · ' + (s.dayIndex + 1) + '일차';
      if (hint) hint.textContent = '저장된 진행이 있습니다 — ' + (s.dayIndex + 1) + '일차 ' + ZONES[clamp(s.step | 0, 0, ELEVATOR_INDEX)].timeLabel;
      if (newBtn) newBtn.classList.remove('hidden');
    } else {
      startBtn.textContent = '출근하기 · 1일차 09:00';
      if (hint) hint.textContent = '사흘 연속 스토리 — 진행은 자동으로 저장됩니다';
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
    ui.storyStatus.textContent = 'AI가 당신의 썰로 하루 4개 이벤트를 구성하는 중...';
    let day = null;
    try {
      const res = await postApi('/api/generate-day', { storyText: text });
      if (res.error) throw new Error(res.error);
      if (!res.offline && res.data) {
        if (window.OFFICE_VALIDATE_DAY && window.OFFICE_VALIDATE_DAY(res.data)) {
          day = normalizeDay(res.data);
        } else if (res.data.events) {
          day = normalizeDay(res.data);
        }
      }
    } catch (err) {
      ui.storyStatus.textContent = '⚠️ AI 생성 실패(' + err.message + ') — 브라우저 썰 엔진으로 대체합니다.';
    }
    if (!day) day = C.buildMockDay(text);
    if (!day.events) day = C.buildMockDay(text);

    ui.storyModal.classList.add('hidden');
    const custom = day.isCustom ? day : normalizeDay(day);
    startNewGame(custom);
    const kw = (day.keywords && day.keywords.length) ? ' · 키워드: ' + day.keywords.join(', ') : '';
    toast('📝 ' + day.title + kw, 3200);
  });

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
    const d = { mental: 6, team: 0, trust: 0 };
    if (s.team >= 65) d.team = 2;
    else if (s.team <= 35) d.team = -2;
    if (s.trust >= 70) d.trust = 2;
    if (s.mental <= 25) d.mental = 2;   // 밤을 새운 몸은 덜 회복된다
    return d;
  }

  function overnightNote() {
    const d = overnightPreview();
    const parts = [];
    if (d.mental) parts.push('멘탈 ' + (d.mental > 0 ? '+' : '') + d.mental);
    if (d.team) parts.push('팀워크 ' + (d.team > 0 ? '+' : '') + d.team);
    if (d.trust) parts.push('신뢰 ' + (d.trust > 0 ? '+' : '') + d.trust);
    return parts.length
      ? '🌙 밤사이 — ' + parts.join(' · ') + '  (잠은 회복, 팀이 굴러가면 마음도 편해진다)'
      : '🌙 밤사이 — 변동 없음';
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

    ui.dsNight.textContent = overnightNote();
    ui.dsComment.textContent = '🧭 ' + dayComment();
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
      e = ENDINGS.find((x) => x.condition(snapshot())) || ENDINGS[ENDINGS.length - 1];
    }
    state.endingId = e.id;
    clearSave();
    setPadsVisible(false);
    ui.dialogue.classList.add('hidden');
    ui.ending.classList.remove('hidden');
    ui.ending.querySelector('.card').style.borderColor = e.color;
    ui.endEmoji.textContent = e.emoji;
    ui.endTitle.textContent = e.title;
    ui.endTitle.style.color = e.color;
    const where = isEarly
      ? (state.day.badge + ' ' + ZONES[clamp(state.step, 0, ELEVATOR_INDEX)].timeLabel + ' · 하루가 여기서 끊겼다')
      : (state.isCustom ? '썰 하루의 끝 · 18:30' : '3일차 · 18:40' + (state.caffeine ? ' · ☕ 카페인 방어막 보유' : ''));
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
      ui.endTeam.innerHTML = '<div class="et-head">👥 팀 결산</div>' +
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
        player.x = clamp(player.x + vx * dt, 70, WORLD_WIDTH - 70);
        player.walk += dt * (speed > 260 ? 12.5 : 8.6);
      } else {
        player.walk += dt * 2.2;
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
    c.fillStyle = state.step >= ELEVATOR_INDEX ? '#ffd166' : '#7ce0a0';
    c.font = '800 14px "Courier New", monospace';
    c.textAlign = 'center';
    c.fillText(state.step >= ELEVATOR_INDEX ? '18 ▼' : '12 ▲', X(2511), 122);
    c.textAlign = 'left';

    // 버튼 패널
    fillRR(c, X(2378), 288, 28, 58, 3, '#b9c3ce');
    c.fillStyle = '#8e9baa';
    c.beginPath(); c.arc(X(2392), 302, 4, 0, Math.PI * 2); c.fill();
    c.fillStyle = 'rgba(255, 209, 102, ' + (state.step >= ELEVATOR_INDEX ? 0.95 : 0.4) + ')';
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
    const swing = walking ? Math.sin(o.walk) * 8 : Math.sin(o.walk * 0.7) * 1.2;
    const bob = walking ? Math.abs(Math.sin(o.walk)) * 2 : Math.sin(o.walk * 0.9) * 1.2;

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
    drawPerson(c, sx, GROUND_Y, Object.assign({ dir: -1, walk: tNow * 0.7, scale: 1 }, st));
  }

  /* ---- 구역 표지 / 말풍선 ---- */
  function drawZonePlate(c, z, camX, index) {
    const cx = zoneCenter(z) - camX;
    const done = index < state.step;
    const current = index === state.step;
    const locked = index > state.step;
    const label = (locked ? '🔒 ' : done ? '✓ ' : '') + z.timeLabel + '  ' + z.name;
    c.font = '800 11px "Noto Sans KR", "Malgun Gothic", sans-serif';
    const tw = c.measureText(label).width;
    const w = tw + 22, h = 20;
    const x = cx - w / 2, y = 498;

    c.globalAlpha = locked ? 0.55 : 1;
    fillRR(c, x, y, w, h, 10, current ? 'rgba(24, 58, 46, 0.92)' : 'rgba(16, 22, 32, 0.72)');
    strokeRR(c, x, y, w, h, 10, current ? 'rgba(108, 243, 164, 0.9)' : done ? 'rgba(120, 200, 255, 0.5)' : 'rgba(255,255,255,0.25)', 1.5);
    c.fillStyle = current ? '#b7ffd2' : done ? '#bcd9f5' : '#d5dde8';
    c.textAlign = 'center';
    c.fillText(label, cx, y + 14);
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
    c.font = '800 12px "Noto Sans KR", "Malgun Gothic", sans-serif';
    const tw = c.measureText(text).width;
    const w = tw + 24, h = 28;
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
    c.fillText(text, x + w / 2, y + 18);
    c.textAlign = 'left';
    c.globalAlpha = 1;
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
    ctx.setTransform(k, 0, 0, k, 0, 0);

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

    // 팀원 NPC (구역별로 한 명)
    ZONES.forEach((z) => {
      if (!visible(z) || NPC_AT[z.id] === undefined) return;
      const ev = eventOf(z.id);
      if (ev && ev.npc) drawNpc(ctx, NPC_AT[z.id] - camX, ev.npc);
    });

    // 구역 표지
    ZONES.forEach((z, i) => { if (visible(z)) drawZonePlate(ctx, z, camX, i); });

    // 플레이어
    drawPerson(ctx, player.x - camX, GROUND_Y, {
      dir: player.dir, walk: player.walk, moving: player.moving,
      suit: '#3b6ef0', suitDark: '#2c57c4', pants: '#2c3a5c',
      skin: '#f2c9a0', hair: '#232833', hairStyle: 'short', scale: 1, tie: '#e8b04b', bag: true
    });

    // 말풍선 / 안내
    if (state.phase === 'explore') {
      const n = lastNear;
      if (n) {
        const idx = nearZone() ? nearZone().index : -1;
        if (idx === state.step) {
          drawBubble(ctx, camX, n.zone, '␣ 행동 · ' + n.zone.name, true);
        } else if (idx > state.step) {
          drawBubble(ctx, camX, n.zone, '🔒 ' + n.zone.timeLabel + '에 열림', false);
        }
      }
    }

    drawAmbient(ctx);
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
    requestAnimationFrame(frame);
  }

  refreshIntro();
  refreshHud();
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
    snapshot() {
      const n = nearZone();
      return {
        phase: state.phase,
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
        title: state.day.title
      };
    }
  };
})();
