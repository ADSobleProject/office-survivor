/* ==========================================================================
 * 오피스 서바이버 — 추가 아트 모듈 (art-extra.js)
 * window.OFFICE_ART = { drawPerson, drawStreet, drawClockBadge }
 * 이미지 파일·라이브러리 없이 Canvas 2D 기본 도형만 사용한다.
 * 좌표계: 논리 세로 540, 바닥 y=470. c 는 이미 dpr·scale 변환된 컨텍스트.
 * 이 파일이 없어도 게임은 엔진 기본 그림으로 동작한다.
 * ========================================================================*/
(function () {
  'use strict';

  var GROUND = 470;
  var H = 540;
  var FONT = '"Noto Sans KR", "Malgun Gothic", sans-serif';
  var INK = '#2a2431';           // 외곽선 공통 색
  var TAU = Math.PI * 2;

  /* ---------------- 공통 헬퍼 ---------------- */
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function smooth(t) { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); }
  function hash(n) { var x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }
  function mix(a, b, t) { return [Math.round(lerp(a[0], b[0], t)), Math.round(lerp(a[1], b[1], t)), Math.round(lerp(a[2], b[2], t))]; }
  function rgb(c, a) { return a === undefined ? 'rgb(' + c[0] + ',' + c[1] + ',' + c[2] + ')' : 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + a + ')'; }
  function hex2rgb(h) {
    if (!h || h[0] !== '#') return [128, 128, 128];
    if (h.length === 4) h = '#' + h[1] + h[1] + h[2] + h[2] + h[3] + h[3];
    var n = parseInt(h.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  // 색을 어둡게(k<0) / 밝게(k>0)
  function shade(h, k) {
    var c = hex2rgb(h);
    return rgb(k < 0 ? mix(c, [20, 16, 30], -k) : mix(c, [255, 255, 255], k));
  }
  function rr(c, x, y, w, h, r) {
    var rad = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
    c.beginPath();
    c.moveTo(x + rad, y);
    c.arcTo(x + w, y, x + w, y + h, rad);
    c.arcTo(x + w, y + h, x, y + h, rad);
    c.arcTo(x, y + h, x, y, rad);
    c.arcTo(x, y, x + w, y, rad);
    c.closePath();
  }
  function fillRR(c, x, y, w, h, r, color) { rr(c, x, y, w, h, r); c.fillStyle = color; c.fill(); }
  // 채우고 진한 외곽선 (픽셀 느낌)
  function inked(c, color, lw) {
    c.fillStyle = color; c.fill();
    c.strokeStyle = INK; c.lineWidth = lw || 1.5; c.lineJoin = 'round'; c.stroke();
  }
  function inkRR(c, x, y, w, h, r, color, lw) { rr(c, x, y, w, h, r); inked(c, color, lw); }
  function circle(c, x, y, r) { c.beginPath(); c.arc(x, y, r, 0, TAU); }
  function text(c, s, x, y, size, color, weight, align) {
    c.font = (weight || 800) + ' ' + size + 'px ' + FONT;
    c.textAlign = align || 'center';
    c.textBaseline = 'middle';
    c.fillStyle = color;
    c.fillText(s, x, y);
  }

  /* ======================================================================
   * 1. 사람
   * ====================================================================*/
  var ROLE_FROM_BAG = 'lead';
  // 도트 스프라이트: 20×23 격자(실루엣 약 16×20), 픽셀 1개 = 논리 5px → 키 약 100px.
  // 외형+mood+걷기 프레임별로 오프스크린 캔버스에 한 번 그려 캐시하고 drawImage 로 찍는다.
  var PX = 5, SW = 20, SH = 23, HT = 4;
  var OUTLINE = '#13202b';
  var SPRITES = {}, SPRITE_N = 0;
  // 머리 윤곽 (행별 시작·끝 열): 위아래 모서리를 깎은 둥근 머리
  var HEAD_ROWS = [[6, 13], [5, 14], [4, 15], [4, 15], [4, 15], [4, 15], [4, 15], [4, 15], [4, 15], [5, 14], [6, 13]];

  function hairStyleOf(o) {
    var hs = o.hairStyle || 'short', r = o.role;
    if (hs === 'long') return r === 'designer' ? 'bun' : r === 'field' ? 'pony' : 'long';
    if (hs === 'short') return (r === 'planner' || r === 'vp') ? 'part' : 'short';
    return hs;   // 'part' | 'bun' | 'pony' 직접 지정도 허용
  }

  function buildGrid(o, mood, f) {
    var g = [], i;
    for (i = 0; i < SW * SH; i++) g.push(null);
    function p(x, y, col) { if (x >= 0 && x < SW && y >= 0 && y < SH) g[y * SW + x] = col; }
    function row(y, x0, x1, col) { for (var x = x0; x <= x1; x++) p(x, y, col); }
    function rect(x0, y0, x1, y1, col) { for (var y = y0; y <= y1; y++) row(y, x0, x1, col); }

    var role = o.role, hs = hairStyleOf(o);
    var skin = o.skin, hair = o.hair, suit = o.suit, suitDark = o.suitDark, pants = o.pants;
    var shoe = '#2a2d36', white = '#f4f6fb';
    var hairDk = shade(hair, -0.25), hairLt = shade(hair, 0.3);
    var ear = rgb(mix(hex2rgb(skin), [226, 120, 72], 0.35));
    var dy = f ? -1 : 0;                 // 걷기 프레임에서 몸이 1픽셀 뜬다
    var H0 = HT + dy, T0 = H0 + 11, hip = T0 + 4, shoeRow = SH - 2;

    // 1) 머리 뒤로 늘어지는 부분
    if (hs === 'long') { rect(3, H0 + 3, 4, T0 + 2, hairDk); rect(15, H0 + 3, 16, T0 + 2, hairDk); }
    if (hs === 'pony') { rect(16, H0 + 3, 17, H0 + 7, hair); p(17, H0 + 8, hair); p(16, H0 + 2, '#e04f5f'); }

    // 2) 다리 (2프레임 교대: 한쪽 발이 1픽셀 들림)
    function leg(x0, lifted) {
      var sr = lifted ? shoeRow - 1 : shoeRow;
      if (sr - 1 >= hip + 1) rect(x0, hip + 1, x0 + 2, sr - 1, pants);
      row(sr, x0, x0 + 2, shoe);
    }
    leg(6, f === 1); leg(11, f === 2);

    // 3) 몸통·골반
    rect(6, T0, 13, T0 + 3, role === 'designer' ? suit : suit);
    row(hip, 6, 13, pants);
    if (role === 'designer') rect(9, T0, 10, T0 + 3, '#f3ede2');   // 열린 가디건 안 셔츠

    // 4) 칼라·넥타이
    if (role !== 'designer') {
      row(T0, 8, 11, white);
      if (o.tie) { p(9, T0, o.tie); p(9, T0 + 1, o.tie); p(9, T0 + 2, o.tie); }
      else { p(9, T0 + 1, white); p(10, T0 + 1, white); }
    }
    if (role === 'vp') { p(8, T0 + 1, suitDark); p(11, T0 + 1, suitDark); p(12, T0 + 3, '#e9c46a'); }
    if (role === 'planner') p(12, T0 + 1, '#e04f5f');                       // 가슴 주머니 펜
    if (role === 'lead') { p(8, T0 + 1, '#3b6ef0'); p(11, T0 + 1, '#3b6ef0'); p(9, T0 + 2, white); p(10, T0 + 2, '#3b6ef0'); }  // 사원증

    // 5) 가방 (옆구리)
    if (o.bag) { row(T0 + 1, 3, 4, '#8e5c36'); rect(3, T0 + 2, 4, T0 + 3, '#c08a5a'); }

    // 6) 팔 (뭉툭한 소매 + 손)
    function arm(x, out, swing) {
      if (role === 'field') { rect(x, T0, x, T0 + 1, suitDark); p(x, T0 + 2, skin); }
      else rect(x, T0, x, T0 + 2, suitDark);
      if (swing) p(x + out, T0 + 2, skin); else p(x, T0 + 3, skin);
    }
    arm(5, -1, f === 1); arm(14, 1, f === 2);

    // 7) 손에 든 소품 (오른쪽)
    if (role === 'field') { rect(15, T0 + 1, 17, T0 + 3, '#c99a63'); row(T0 + 2, 15, 16, '#fffaf0'); p(16, T0, '#9aa3b2'); }
    if (role === 'designer') { rect(15, T0 + 1, 17, T0 + 3, '#3a3f4c'); row(T0 + 2, 15, 16, '#9fdcf0'); }

    // 8) 머리 (얼굴 + 귀)
    for (i = 0; i < HEAD_ROWS.length; i++) row(H0 + i, HEAD_ROWS[i][0], HEAD_ROWS[i][1], skin);
    if (hs !== 'long') { p(3, H0 + 6, ear); p(3, H0 + 7, ear); if (hs !== 'pony') { p(16, H0 + 6, ear); p(16, H0 + 7, ear); } }

    // 9) 머리카락
    for (i = 0; i < 4; i++) row(H0 + i, HEAD_ROWS[i][0], HEAD_ROWS[i][1], hair);
    var b = H0 + 4;
    if (hs === 'part') {          // 옆가르마
      row(b, 4, 11, hair); row(b + 1, 4, 6, hair); p(15, b, hair); p(15, b + 1, hair); p(11, H0 + 1, hairDk);
    } else if (hs === 'long') {   // 긴 생머리
      row(b, 4, 6, hair); row(b, 9, 15, hair); rect(4, b + 1, 4, b + 4, hair); rect(15, b + 1, 15, b + 4, hair);
    } else if (hs === 'bun') {    // 똥머리 + 일자 앞머리
      row(b, 4, 5, hair); row(b, 7, 12, hair); row(b, 14, 15, hair); p(4, b + 1, hair); p(15, b + 1, hair);
      row(H0 - 2, 8, 11, hair); row(H0 - 1, 8, 11, hairDk); p(9, H0 - 2, hairLt);
    } else {                      // short / pony: 삐죽 앞머리
      row(b, 4, 6, hair); row(b, 8, 11, hair); row(b, 13, 15, hair); p(4, b + 1, hair); p(15, b + 1, hair);
    }
    p(7, H0 + 1, hairLt); p(8, H0 + 1, hairLt); p(6, H0 + 2, hairLt);   // 머릿결 하이라이트
    if (role === 'vp') { p(4, b + 1, '#c9ccd4'); p(4, b + 2, '#c9ccd4'); p(15, b + 1, '#c9ccd4'); p(15, b + 2, '#c9ccd4'); }

    // 10) 얼굴
    var E0 = H0 + 6, EL = 7, ER = 12, eyes = OUTLINE;
    if (mood === 'crisis') {      // 이마 파란 그늘
      for (var yy = H0 + 4; yy <= H0 + 5; yy++) for (var xx = 4; xx <= 15; xx++) if (g[yy * SW + xx] === skin) p(xx, yy, '#9fb4ee');
    }
    if (role === 'planner') {     // 안경
      [EL, ER].forEach(function (e) { row(E0 - 1, e - 1, e + 1, '#3b3346'); p(e - 1, E0, '#d6e8f7'); p(e + 1, E0, '#d6e8f7'); });
      p(9, E0, '#3b3346'); p(10, E0, '#3b3346');
    }
    if (mood === 'happy') {
      [EL, ER].forEach(function (e) { p(e - 1, E0 + 1, eyes); p(e, E0, eyes); p(e + 1, E0 + 1, eyes); });
      row(E0 + 2, 5, 6, '#ff6f8e'); row(E0 + 2, 13, 14, '#ff6f8e');
      p(9, E0 + 3, '#b44a5a'); p(10, E0 + 3, '#b44a5a');
    } else if (mood === 'tired') {
      p(EL - 1, E0 + 1, eyes); p(EL, E0 + 1, eyes); p(ER, E0 + 1, eyes); p(ER + 1, E0 + 1, eyes);
      p(6, E0 + 2, '#f3b7b7'); p(13, E0 + 2, '#f3b7b7');
      p(9, E0 + 3, '#b07060'); p(10, E0 + 3, '#b07060');
      p(1, H0 + 3, '#8fd3f7'); p(1, H0 + 4, '#8fd3f7');                    // 땀방울
    } else if (mood === 'crisis') {
      [EL, ER].forEach(function (e) {
        p(e - 1, E0 - 1, eyes); p(e + 1, E0 - 1, eyes); p(e, E0, eyes); p(e - 1, E0 + 1, eyes); p(e + 1, E0 + 1, eyes);
      });
      p(9, E0 + 3, '#5a2a33'); p(10, E0 + 3, '#5a2a33');
      p(1, H0 + 3, '#8fd3f7'); p(1, H0 + 4, '#8fd3f7');
    } else {   // ok
      p(EL, E0, eyes); p(EL, E0 + 1, eyes); p(ER, E0, eyes); p(ER, E0 + 1, eyes);
      p(6, E0 + 2, '#f59aa6'); p(13, E0 + 2, '#f59aa6');
    }

    // 11) 실루엣 전체에 1픽셀 외곽선
    var out = g.slice();
    for (var y = 0; y < SH; y++) for (var x = 0; x < SW; x++) {
      if (g[y * SW + x]) continue;
      if ((x > 0 && g[y * SW + x - 1]) || (x < SW - 1 && g[y * SW + x + 1]) ||
          (y > 0 && g[(y - 1) * SW + x]) || (y < SH - 1 && g[(y + 1) * SW + x])) out[y * SW + x] = OUTLINE;
    }
    return out;
  }

  function paintGrid(c, g, ox, oy, k) {
    for (var y = 0; y < SH; y++) for (var x = 0; x < SW; x++) {
      var col = g[y * SW + x];
      if (col) { c.fillStyle = col; c.fillRect(ox + x * k, oy + y * k, k, k); }
    }
  }

  function spriteFor(o, mood, f) {
    var key = [o.suit, o.suitDark, o.pants, o.skin, o.hair, o.hairStyle, o.tie, o.bag ? 1 : 0, o.role, mood, f].join('|');
    var sp = SPRITES[key];
    if (sp) return sp;
    if (SPRITE_N > 400) { SPRITES = {}; SPRITE_N = 0; }
    sp = { grid: buildGrid(o, mood, f), canvas: null };
    if (typeof document !== 'undefined' && document.createElement) {
      var cv = document.createElement('canvas');
      cv.width = SW; cv.height = SH;
      var x = cv.getContext && cv.getContext('2d');
      if (x) { paintGrid(x, sp.grid, 0, 0, 1); sp.canvas = cv; }
    }
    SPRITES[key] = sp; SPRITE_N++;
    return sp;
  }

  function drawPerson(c, sx, groundY, o) {
    o = o || {};
    var s = o.scale || 1;
    var dir = o.dir || 1;
    var mood = o.mood || 'ok';
    var role = o.role || (o.bag ? ROLE_FROM_BAG : '');
    var walk = o.walk || 0;
    var ph = o.phase || 0;
    var suit = o.suit || '#5f7fb8';
    var oo = {
      suit: suit, suitDark: o.suitDark || shade(suit, -0.2), pants: o.pants || '#33405a',
      skin: o.skin || '#f3c99d', hair: o.hair || '#2b2f3a', hairStyle: o.hairStyle || 'short',
      tie: o.tie || (role === 'vp' ? '#8a2f3f' : ''), bag: !!(o.bag || role === 'lead'), role: role
    };
    // 걷기: [발A 들림, 서기, 발B 들림, 서기] 4박자. 들린 프레임에서 몸이 1픽셀 뜬다.
    var f = 0;
    if (o.moving) {
      var q = Math.floor(walk / (Math.PI / 2)) % 4;
      if (q < 0) q += 4;
      f = q === 0 ? 1 : q === 2 ? 2 : 0;
    }
    var shake = mood === 'crisis' ? Math.round(Math.sin(walk * 9 + ph * 5)) * 0.8 : 0;
    var sp = spriteFor(oo, mood, f);

    c.save();
    c.translate(sx, groundY);
    c.scale(s, s);
    // 도트 그림자
    c.fillStyle = 'rgba(24,32,46,0.2)';
    c.fillRect(-5 * PX, -PX * 0.4, 10 * PX, PX * 0.9);
    c.fillRect(-4 * PX, -PX * 0.7, 8 * PX, PX * 1.4);
    c.scale(dir, 1);
    var w = SW * PX, h = SH * PX, x0 = -w / 2 + shake, y0 = -h;
    if (sp.canvas) {
      var sm = c.imageSmoothingEnabled;
      c.imageSmoothingEnabled = false;
      c.drawImage(sp.canvas, x0, y0, w, h);
      c.imageSmoothingEnabled = sm;
    } else {
      paintGrid(c, sp.grid, x0, y0, PX);
    }
    c.restore();
  }

  /* ======================================================================
   * 2. 거리 배경
   * ====================================================================*/
  var SKY_KEYS = [
    { h: 6.5, top: [122, 150, 188], bot: [230, 220, 216], sun: [255, 216, 176] },
    { h: 9.0, top: [150, 194, 231], bot: [238, 243, 248], sun: [255, 238, 194] },
    { h: 12.0, top: [116, 178, 229], bot: [223, 239, 250], sun: [255, 250, 222] },
    { h: 15.5, top: [126, 180, 226], bot: [238, 241, 240], sun: [255, 238, 200] },
    { h: 17.2, top: [234, 148, 96], bot: [255, 213, 162], sun: [255, 172, 112] },
    { h: 18.2, top: [96, 78, 140], bot: [240, 152, 122], sun: [255, 142, 112] },
    { h: 20.0, top: [36, 44, 84], bot: [82, 72, 112], sun: [186, 196, 232] }
  ];
  function skyAt(hour) {
    var i = 0;
    while (i < SKY_KEYS.length - 2 && hour > SKY_KEYS[i + 1].h) i++;
    var a = SKY_KEYS[i], b = SKY_KEYS[i + 1];
    var e = smooth((hour - a.h) / (b.h - a.h));
    return { top: mix(a.top, b.top, e), bot: mix(a.bot, b.bot, e), sun: mix(a.sun, b.sun, e) };
  }
  // 0(낮) → 1(밤)
  function nightOf(hour) { return smooth((hour - 17) / 2.6); }
  function lightsOn(hour) { return hour >= 17.6; }

  function drawSky(c, w, top, bottom, hour, t) {
    var sky = skyAt(hour);
    var g = c.createLinearGradient(0, top, 0, bottom);
    g.addColorStop(0, rgb(sky.top)); g.addColorStop(1, rgb(sky.bot));
    c.fillStyle = g; c.fillRect(0, top, w, bottom - top);
    var n = nightOf(hour);
    // 별
    if (n > 0.3) {
      c.fillStyle = 'rgba(255,255,240,' + (0.7 * (n - 0.3)) + ')';
      for (var i = 0; i < 40; i++) {
        var tw = 0.6 + 0.4 * Math.sin(t * 2 + i);
        var sz = hash(i + 3) > 0.85 ? 2 : 1.2;
        c.globalAlpha = tw; c.fillRect(hash(i) * w, top + hash(i + 9) * (bottom - top) * 0.6, sz, sz);
      }
      c.globalAlpha = 1;
    }
    // 해 / 달 (시간에 따라 가로지른다)
    var p = clamp((hour - 7) / 13, 0, 1);
    var sx = w * (0.1 + p * 0.8), sy = bottom - 40 - Math.sin(p * Math.PI) * (bottom - top - 80);
    var isMoon = hour >= 19.2;
    var glow = c.createRadialGradient(sx, sy, 4, sx, sy, isMoon ? 40 : 70);
    glow.addColorStop(0, rgb(sky.sun, 0.8)); glow.addColorStop(1, rgb(sky.sun, 0));
    c.fillStyle = glow; circle(c, sx, sy, isMoon ? 40 : 70); c.fill();
    c.fillStyle = rgb(sky.sun); circle(c, sx, sy, isMoon ? 11 : 16); c.fill();
    if (isMoon) { c.fillStyle = rgb(sky.top); circle(c, sx + 6, sy - 3, 10); c.fill(); }
    // 구름
    var ca = 0.75 - n * 0.45;
    var cc = mix([255, 255, 255], [250, 190, 170], smooth((hour - 16) / 2) * (1 - n * 0.6));
    for (var k = 0; k < 5; k++) {
      var span = w + 260;
      var cx = ((hash(k + 20) * span + t * (6 + k * 2.5)) % span) - 130;
      var cy = top + 40 + hash(k + 40) * (bottom - top) * 0.35;
      var sc = 0.7 + hash(k + 60) * 0.7;
      c.fillStyle = rgb(cc, ca);
      c.beginPath();
      c.ellipse(cx, cy, 44 * sc, 12 * sc, 0, 0, TAU);
      c.ellipse(cx + 22 * sc, cy - 9 * sc, 24 * sc, 14 * sc, 0, 0, TAU);
      c.ellipse(cx - 18 * sc, cy - 5 * sc, 18 * sc, 10 * sc, 0, 0, TAU);
      c.fill();
    }
  }

  // 원경 건물 실루엣
  function drawSkyline(c, w, baseY, hour, seed) {
    var n = nightOf(hour);
    var col = mix([178, 192, 214], [60, 64, 100], n);
    var x = -20, i = 0;
    while (x < w + 20) {
      var bw = 50 + hash(seed + i) * 70, bh = 60 + hash(seed + i + 50) * 120;
      c.fillStyle = rgb(col);
      c.fillRect(x, baseY - bh, bw, bh);
      c.fillStyle = rgb(mix(col, [255, 255, 255], 0.12));
      c.fillRect(x, baseY - bh, bw, 4);
      if (n > 0.2) {
        for (var yy = baseY - bh + 12; yy < baseY - 8; yy += 14) {
          for (var xx = x + 8; xx < x + bw - 8; xx += 12) {
            if (hash(xx * 0.37 + yy * 1.7 + seed) > 0.62) {
              c.fillStyle = 'rgba(255,214,140,' + (0.65 * n) + ')';
              c.fillRect(xx, yy, 5, 6);
            }
          }
        }
      }
      x += bw + 4; i++;
    }
  }

  // 보도블록 + 연석 + 차도
  function drawSidewalk(c, w, t, hour, seed) {
    var n = nightOf(hour);
    var pv = mix([232, 220, 206], [124, 120, 140], n * 0.7);
    c.fillStyle = rgb(pv); c.fillRect(0, GROUND, w, 40);
    c.fillStyle = rgb(mix(pv, [255, 255, 255], 0.25)); c.fillRect(0, GROUND, w, 3);
    c.strokeStyle = rgb(mix(pv, [60, 50, 50], 0.18)); c.lineWidth = 1;
    c.beginPath();
    for (var r = 0; r < 3; r++) {
      var yy = GROUND + 4 + r * 12;
      c.moveTo(0, yy); c.lineTo(w, yy);
      for (var x = (r % 2) * 16; x < w; x += 32) { c.moveTo(x, yy); c.lineTo(x - 3, yy + 12); }
    }
    c.stroke();
    // 점자블록 라인
    c.fillStyle = rgb(mix([246, 218, 130], [124, 114, 96], n * 0.6));
    c.fillRect(0, GROUND + 28, w, 7);
    // 연석
    c.fillStyle = rgb(mix([190, 190, 196], [96, 98, 116], n)); c.fillRect(0, GROUND + 40, w, 8);
    c.fillStyle = 'rgba(0,0,0,0.18)'; c.fillRect(0, GROUND + 47, w, 2);
    // 차도
    c.fillStyle = rgb(mix([118, 124, 142], [44, 46, 64], n)); c.fillRect(0, GROUND + 48, w, H - GROUND - 48);
    c.fillStyle = 'rgba(255,255,255,0.55)';
    var off = 0;
    for (var lx = -off; lx < w; lx += 90) c.fillRect(lx, H - 10, 46, 3);
    // 지나가는 차 (주기적으로)
    var period = 14, cyc = (t + seed * 3) % period;
    if (cyc < 5) {
      var dirR = Math.floor((t + seed * 3) / period) % 2 === 0;
      var p = cyc / 5;
      var cx = dirR ? lerp(-140, w + 140, p) : lerp(w + 140, -140, p);
      drawCar(c, cx, H - 6, dirR ? 1 : -1, hash(Math.floor(t / period) + seed), n);
    }
  }

  function drawCar(c, x, y, dir, hv, n) {
    var cols = ['#e5554f', '#3d7fd9', '#f2c14e', '#6fbf8e', '#eeeeee'];
    var body = cols[Math.floor(hv * cols.length)];
    c.save(); c.translate(x, y); c.scale(dir, 1);
    inkRR(c, -55, -30, 110, 22, 8, body, 2);
    c.beginPath(); c.moveTo(-34, -30); c.lineTo(-22, -46); c.lineTo(22, -46); c.lineTo(36, -30); c.closePath();
    inked(c, body, 2);
    c.fillStyle = n > 0.4 ? '#2f3a58' : '#a8d4ef';
    c.beginPath(); c.moveTo(-29, -31); c.lineTo(-20, -43); c.lineTo(-2, -43); c.lineTo(-2, -31); c.closePath(); c.fill();
    c.beginPath(); c.moveTo(2, -31); c.lineTo(2, -43); c.lineTo(20, -43); c.lineTo(30, -31); c.closePath(); c.fill();
    c.fillStyle = 'rgba(0,0,0,0.2)'; c.fillRect(-55, -14, 110, 3);
    [-32, 32].forEach(function (wx) { circle(c, wx, -8, 9); inked(c, '#2a2d36', 2); c.fillStyle = '#b8bec8'; circle(c, wx, -8, 3.5); c.fill(); });
    c.fillStyle = n > 0.3 ? '#fff6c8' : '#f4f0d8'; fillRR(c, 48, -26, 7, 5, 2, c.fillStyle);
    if (n > 0.3) {
      var g = c.createLinearGradient(55, 0, 160, 0);
      g.addColorStop(0, 'rgba(255,240,180,0.45)'); g.addColorStop(1, 'rgba(255,240,180,0)');
      c.fillStyle = g; c.beginPath(); c.moveTo(55, -26); c.lineTo(160, -40); c.lineTo(160, 0); c.lineTo(55, -20); c.closePath(); c.fill();
    }
    c.fillStyle = '#d84040'; c.fillRect(-55, -26, 4, 5);
    c.restore();
  }

  // 배경 행인 (뒤쪽, 작게)
  var WALKER_STYLES = [
    { suit: '#7aa37a', pants: '#3b3f4a', skin: '#f0c8a0', hair: '#3a2a22', hairStyle: 'long' },
    { suit: '#d9935a', pants: '#2f3644', skin: '#e8bf98', hair: '#202530', hairStyle: 'short' },
    { suit: '#8c7bc4', pants: '#444', skin: '#f6d2b0', hair: '#5a3a2a', hairStyle: 'long' }
  ];
  function drawWalker(c, w, t, seed, gy) {
    var period = 22, cyc = (t + seed * 7) % period;
    if (cyc > 12) return;
    var k = Math.floor((t + seed * 7) / period);
    var dirR = k % 2 === 0, p = cyc / 12;
    var x = dirR ? lerp(-40, w + 40, p) : lerp(w + 40, -40, p);
    var st = WALKER_STYLES[k % WALKER_STYLES.length];
    drawPerson(c, x, gy, { dir: dirR ? 1 : -1, walk: t * 7, moving: true, scale: 0.78, suit: st.suit, pants: st.pants,
      skin: st.skin, hair: st.hair, hairStyle: st.hairStyle, mood: k % 3 === 0 ? 'happy' : 'ok', bag: k % 2 === 1 });
  }

  function drawPlant(c, x, y, s, n) {
    c.save(); c.translate(x, y); c.scale(s, s);
    var leaf = rgb(mix([96, 168, 96], [50, 80, 70], n));
    for (var i = 0; i < 7; i++) {
      var a = -Math.PI / 2 + (i - 3) * 0.32;
      c.save(); c.translate(0, -30); c.rotate(a + Math.PI / 2);
      c.beginPath(); c.ellipse(0, -16, 6, 16, 0, 0, TAU); inked(c, leaf, 1.4);
      c.restore();
    }
    c.beginPath(); c.moveTo(-14, -32); c.lineTo(14, -32); c.lineTo(10, 0); c.lineTo(-10, 0); c.closePath();
    inked(c, '#c9774a', 1.6);
    c.fillStyle = 'rgba(0,0,0,0.15)'; c.fillRect(-13, -32, 26, 4);
    c.restore();
  }

  function drawLamp(c, x, hour, t) {
    var on = lightsOn(hour);
    c.fillStyle = '#4a5160'; c.fillRect(x - 3, GROUND - 190, 6, 190);
    fillRR(c, x - 6, GROUND - 8, 12, 8, 2, '#3a404c');
    c.fillRect(x - 3, GROUND - 190, 26, 4);
    inkRR(c, x + 12, GROUND - 190, 22, 10, 4, '#5b6372', 1.4);
    c.fillStyle = on ? '#fff2b8' : '#d8dde4'; c.fillRect(x + 15, GROUND - 181, 16, 3);
    if (on) {
      var g = c.createRadialGradient(x + 23, GROUND - 178, 2, x + 23, GROUND - 120, 120);
      g.addColorStop(0, 'rgba(255,230,150,0.35)'); g.addColorStop(1, 'rgba(255,230,150,0)');
      c.fillStyle = g; c.beginPath(); c.moveTo(x + 14, GROUND - 180); c.lineTo(x + 32, GROUND - 180);
      c.lineTo(x + 90, GROUND); c.lineTo(x - 44, GROUND); c.closePath(); c.fill();
    }
  }

  // 간판 (저녁엔 깜빡이는 조명)
  function drawSign(c, x, y, w, h, label, bg, fg, hour, t, flick) {
    var on = lightsOn(hour);
    var lit = on && !(flick && Math.sin(t * 13) > 0.94 && Math.sin(t * 2.3) > 0.2);
    if (lit) {
      c.fillStyle = 'rgba(255,220,150,0.25)';
      fillRR(c, x - 10, y - 10, w + 20, h + 20, 14, c.fillStyle);
    }
    inkRR(c, x, y, w, h, 6, bg, 2);
    fillRR(c, x + 4, y + 4, w - 8, h - 8, 4, lit ? shade(bg, 0.12) : bg);
    text(c, label, x + w / 2, y + h / 2 + 1, Math.min(h * 0.55, 30), lit ? '#fffbe8' : fg);
  }

  function tint(c, w, hour, top, bottom) {
    var n = nightOf(hour);
    if (n > 0.01) {
      c.fillStyle = 'rgba(28,30,72,' + (0.38 * n) + ')';
      c.fillRect(0, top, w, bottom - top);
    }
    // 켜진 창은 어둠 위에 다시 밝힌다
    c.fillStyle = 'rgba(255,206,130,' + (0.32 * n) + ')';
    for (var i = 0; i < LIT.length; i += 4) c.fillRect(LIT[i], LIT[i + 1], LIT[i + 2], LIT[i + 3]);
    LIT.length = 0;
  }

  var LIT = [];
  function warmWindow(c, x, y, w, h, hour, inner) {
    var n = nightOf(hour);
    if (lightsOn(hour)) LIT.push(x, y, w, h);
    var g = c.createLinearGradient(0, y, 0, y + h);
    if (lightsOn(hour)) { g.addColorStop(0, '#ffe7a8'); g.addColorStop(1, '#f6b867'); }
    else { g.addColorStop(0, rgb(mix([196, 222, 238], [90, 100, 140], n))); g.addColorStop(1, rgb(mix([232, 240, 244], [120, 120, 150], n))); }
    c.fillStyle = g; c.fillRect(x, y, w, h);
    if (inner) inner(x, y, w, h);
    c.fillStyle = 'rgba(255,255,255,0.22)';
    c.beginPath(); c.moveTo(x + w * 0.15, y + h); c.lineTo(x + w * 0.45, y); c.lineTo(x + w * 0.6, y); c.lineTo(x + w * 0.3, y + h); c.closePath(); c.fill();
    c.strokeStyle = INK; c.lineWidth = 2; c.strokeRect(x, y, w, h);
  }

  /* ---------------- 장면: 식당 매장 앞 ---------------- */
  function sceneStore(c, w, t, hour) {
    var cx = w / 2;
    var n = nightOf(hour);
    drawSky(c, w, 0, GROUND, hour, t);
    drawSkyline(c, w, GROUND - 60, hour, 3);

    // 이웃 건물 (화면 폭만큼 반복)
    var neigh = [['#c8b6a0', '카페'], ['#a9b9c9', '편의점'], ['#d4c09a', '부동산'], ['#b7c4b0', '꽃집']];
    for (var i = 0, x = cx - 290 - 220; x > -240; x -= 230, i++) neighbor(c, x, 210, neigh[i % 4], hour, t, i);
    for (var j = 0, x2 = cx + 290 + 10; x2 < w + 20; x2 += 230, j++) neighbor(c, x2, 210, neigh[(j + 2) % 4], hour, t, j + 5);

    // 본 건물
    var bx = cx - 290, bw = 580, top = GROUND - 340;
    inkRR(c, bx, top, bw, 345, 4, rgb(mix([238, 226, 206], [150, 140, 150], n * 0.5)), 2.4);
    c.fillStyle = 'rgba(0,0,0,0.06)';
    for (var yy = top + 14; yy < GROUND - 160; yy += 14) c.fillRect(bx + 2, yy, bw - 4, 1.5);
    // 2층 창문
    for (var k = 0; k < 4; k++) warmWindow(c, bx + 40 + k * 132, top + 30, 100, 80, hour + (k === 2 ? -1 : 0));
    // 간판
    drawSign(c, bx + 60, GROUND - 210, bw - 120, 52, '모락모락 국밥 · 따끈한 한 그릇', '#9e2f2a', '#fff3d6', hour, t, true);
    // 어닝
    var aw = bw - 40, ax = bx + 20, ay = GROUND - 150;
    for (var s = 0; s < 12; s++) {
      c.fillStyle = s % 2 ? '#f6ead2' : '#d6453b';
      c.fillRect(ax + s * aw / 12, ay, aw / 12 + 0.5, 26);
    }
    for (var s2 = 0; s2 < 12; s2++) {
      c.fillStyle = s2 % 2 ? '#f6ead2' : '#d6453b';
      c.beginPath(); c.arc(ax + (s2 + 0.5) * aw / 12, ay + 26, aw / 24, 0, Math.PI); c.fill();
    }
    c.strokeStyle = INK; c.lineWidth = 2; c.strokeRect(ax, ay, aw, 26);
    // 유리 전면 + 매장 안
    warmWindow(c, bx + 30, GROUND - 112, 220, 112, hour, function (x, y) {
      c.fillStyle = 'rgba(150,100,60,0.55)';
      for (var q = 0; q < 3; q++) { c.fillRect(x + 20 + q * 66, y + 70, 44, 6); c.fillRect(x + 38 + q * 66, y + 76, 6, 36); }
      c.fillStyle = 'rgba(120,80,50,0.35)'; c.fillRect(x, y + 6, 220, 14);
      text(c, '메뉴', x + 30, y + 13, 10, '#fff8e0');
    });
    // 문
    inkRR(c, bx + 270, GROUND - 120, 76, 120, 3, '#8a5a3a', 2);
    warmWindow(c, bx + 280, GROUND - 110, 56, 70, hour);
    fillRR(c, bx + 328, GROUND - 60, 4, 16, 2, '#e8c070');
    inkRR(c, bx + 282, GROUND - 34, 52, 14, 3, '#fff', 1.2);
    text(c, lightsOn(hour) ? 'OPEN' : '준비중', bx + 308, GROUND - 27, 9, '#c0392b');
    warmWindow(c, bx + 366, GROUND - 112, 184, 112, hour, function (x, y) {
      c.fillStyle = 'rgba(80,50,30,0.35)'; c.fillRect(x + 10, y + 64, 164, 48);
      for (var q = 0; q < 4; q++) { c.fillStyle = 'rgba(255,255,255,0.7)'; circle(c, x + 30 + q * 40, y + 60, 8); c.fill(); }
    });
    // 오픈 준비 배너 (X배너)
    xBanner(c, bx - 40, '오픈 준비중', '신메뉴 출시', '#d6453b', t);
    // 화분
    drawPlant(c, bx + 262, GROUND, 0.9, n);
    drawPlant(c, bx + 356, GROUND, 0.9, n);
    // 메뉴 입간판
    aBoard(c, bx + bw + 20, t);

    tint(c, w, hour, 0, GROUND);
    if (lightsOn(hour)) drawSign(c, bx + 60, GROUND - 210, bw - 120, 52, '모락모락 국밥 · 따끈한 한 그릇', '#9e2f2a', '#fff3d6', hour, t, true);
    drawLamp(c, cx - 380, hour, t); drawLamp(c, cx + 400, hour, t);
    drawWalker(c, w, t, 1, GROUND - 2);
    drawSidewalk(c, w, t, hour, 1);
  }

  function neighbor(c, x, wd, spec, hour, t, i) {
    var n = nightOf(hour), h = 250 + hash(i + 7) * 60;
    inkRR(c, x, GROUND - h, wd, h + 4, 3, rgb(mix(hex2rgb(spec[0]), [90, 90, 120], n * 0.4)), 2);
    for (var r = 0; r < 2; r++) for (var q = 0; q < 3; q++)
      warmWindow(c, x + 18 + q * 64, GROUND - h + 22 + r * 62, 44, 42, hour + (hash(i * 3 + q + r) > 0.5 ? 0 : -2));
    drawSign(c, x + 20, GROUND - 128, wd - 40, 30, spec[1], '#4f5d73', '#fff', hour, t, false);
    warmWindow(c, x + 20, GROUND - 86, wd - 40, 86, hour);
  }

  function xBanner(c, x, l1, l2, col, t) {
    var sway = Math.sin(t * 1.3) * 0.8;
    c.strokeStyle = '#5b6372'; c.lineWidth = 2;
    c.beginPath(); c.moveTo(x, GROUND); c.lineTo(x + 50, GROUND - 170); c.moveTo(x + 50, GROUND); c.lineTo(x, GROUND - 170); c.stroke();
    inkRR(c, x + 1 + sway, GROUND - 176, 48, 150, 3, '#fffaf0', 2);
    c.fillStyle = col; c.fillRect(x + 3 + sway, GROUND - 174, 44, 34);
    text(c, 'NEW', x + 25 + sway, GROUND - 157, 14, '#fff');
    c.save(); c.translate(x + 25 + sway, GROUND - 96);
    text(c, l1.slice(0, 2), 0, -24, 14, '#2a2431');
    text(c, l1.slice(2), 0, -6, 14, '#2a2431');
    text(c, l2, 0, 22, 9, col);
    c.restore();
    c.fillStyle = col; c.fillRect(x + 3 + sway, GROUND - 44, 44, 14);
  }

  function aBoard(c, x, t) {
    c.beginPath(); c.moveTo(x, GROUND); c.lineTo(x + 12, GROUND - 74); c.lineTo(x + 52, GROUND - 74); c.lineTo(x + 64, GROUND); c.closePath();
    inked(c, '#8a5a3a', 2);
    fillRR(c, x + 14, GROUND - 68, 36, 52, 2, '#2f4a3a');
    text(c, '오늘의', x + 32, GROUND - 58, 8, '#fff');
    text(c, '메뉴', x + 32, GROUND - 47, 10, '#f6d365');
    c.fillStyle = 'rgba(255,255,255,0.6)';
    c.fillRect(x + 20, GROUND - 36, 24, 1.5); c.fillRect(x + 20, GROUND - 30, 18, 1.5); c.fillRect(x + 20, GROUND - 24, 22, 1.5);
  }

  /* ---------------- 장면: 인쇄소 골목 ---------------- */
  function scenePrinter(c, w, t, hour) {
    var cx = w / 2, n = nightOf(hour);
    drawSky(c, w, 0, GROUND, hour, t);
    drawSkyline(c, w, GROUND - 120, hour, 11);
    // 붉은 벽돌 골목 벽 (전체)
    var brick = mix([196, 126, 98], [96, 70, 80], n * 0.6);
    c.fillStyle = rgb(brick); c.fillRect(0, GROUND - 300, w, 300);
    c.fillStyle = rgb(mix(brick, [60, 30, 30], 0.25));
    for (var r = 0; r < 25; r++) {
      var y = GROUND - 300 + r * 12;
      c.fillRect(0, y, w, 2);
      for (var x = (r % 2) * 14; x < w; x += 28) c.fillRect(x, y, 2, 12);
    }
    c.fillStyle = 'rgba(0,0,0,0.25)'; c.fillRect(0, GROUND - 304, w, 6);
    // 전선
    c.strokeStyle = '#2f2a33'; c.lineWidth = 1.6;
    for (var l = 0; l < 3; l++) {
      c.beginPath(); c.moveTo(0, 60 + l * 16); c.quadraticCurveTo(w / 2, 110 + l * 22 + Math.sin(t * 0.8 + l) * 2, w, 50 + l * 18); c.stroke();
    }
    // 인쇄소 본체
    var bx = cx - 270, bw = 540;
    inkRR(c, bx, GROUND - 280, bw, 284, 3, rgb(mix([232, 228, 218], [140, 140, 160], n * 0.5)), 2.4);
    drawSign(c, bx + 40, GROUND - 262, bw - 80, 50, '새빛인쇄 · 현수막 · 실사출력', '#2f5d9e', '#fff', hour, t, true);
    // 기계가 보이는 창
    warmWindow(c, bx + 30, GROUND - 196, 250, 150, hour, function (x, y) {
      // 대형 프린터
      inkRR(c, x + 24, y + 54, 200, 70, 6, '#d5d9e0', 1.6);
      fillRR(c, x + 36, y + 64, 60, 10, 2, '#3a3f4c');
      fillRR(c, x + 180, y + 64, 30, 12, 2, '#6fbf8e');
      var blink = Math.sin(t * 6) > 0 ? '#7cf2a0' : '#2f8a50'; fillRR(c, x + 186, y + 84, 6, 6, 3, blink);
      // 나오는 출력물 (천천히 내려온다)
      var roll = (t * 10) % 40;
      c.fillStyle = '#fff'; c.fillRect(x + 60, y + 104, 110, 8 + roll);
      c.fillStyle = '#d6453b'; c.fillRect(x + 70, y + 108, 30, Math.min(roll, 30));
      c.fillStyle = '#2f5d9e'; c.fillRect(x + 108, y + 108, 50, Math.min(roll, 20));
      c.fillStyle = 'rgba(0,0,0,0.15)'; c.fillRect(x + 24, y + 116, 200, 4);
    });
    // 셔터 반쯤 열린 입구
    inkRR(c, bx + 300, GROUND - 196, 210, 196, 2, '#5b6372', 2);
    var shutterH = 70 + Math.sin(t * 0.3) * 2;
    c.fillStyle = '#b9c0ca'; c.fillRect(bx + 304, GROUND - 192, 202, shutterH);
    c.fillStyle = 'rgba(0,0,0,0.12)';
    for (var sy = GROUND - 192; sy < GROUND - 192 + shutterH; sy += 6) c.fillRect(bx + 304, sy, 202, 1.5);
    warmWindow(c, bx + 304, GROUND - 192 + shutterH, 202, 192 - shutterH, hour, function (x, y, ww, hh) {
      c.fillStyle = 'rgba(90,70,50,0.35)'; c.fillRect(x + 10, y + hh - 40, 80, 40);
      c.fillStyle = 'rgba(120,120,130,0.4)'; c.fillRect(x + 110, y + hh - 70, 70, 70);
    });
    // 걸어둔 시안 현수막
    var sw = Math.sin(t * 1.6) * 2;
    c.strokeStyle = '#2f2a33'; c.lineWidth = 1.2;
    c.beginPath(); c.moveTo(bx + 20, GROUND - 206); c.lineTo(bx + 520, GROUND - 206); c.stroke();
    c.beginPath();
    c.moveTo(bx + 60, GROUND - 206); c.lineTo(bx + 480, GROUND - 206);
    c.lineTo(bx + 480 + sw, GROUND - 198); c.quadraticCurveTo(bx + 270, GROUND - 194 + sw, bx + 60 + sw, GROUND - 198); c.closePath();
    inked(c, '#f6d365', 1.4);
    // 현수막 롤
    for (var q = 0; q < 4; q++) bannerRoll(c, bx - 130 + q * 22, GROUND, 120 + (q % 2) * 18, ['#f6ead2', '#d6453b', '#7fb3e0', '#fff'][q], -0.12 + q * 0.05);
    // 박스 더미
    box(c, bx + bw + 20, GROUND, 70, 50, '#c9955e'); box(c, bx + bw + 96, GROUND, 56, 44, '#b98550');
    box(c, bx + bw + 34, GROUND - 50, 50, 38, '#d4a36c');
    box(c, bx + 330, GROUND, 60, 40, '#c9955e');
    // 왼쪽 오른쪽 이웃 벽 간판
    for (var lx = bx - 300; lx > -200; lx -= 300) sideShop(c, lx, hour, t, lx);
    for (var rx = bx + bw + 180; rx < w + 40; rx += 300) sideShop(c, rx, hour, t, rx);
    // 에어컨 실외기
    inkRR(c, bx + bw - 70, GROUND - 330 + 40, 56, 40, 3, '#e4e6ea', 1.6);
    c.strokeStyle = '#8f9bab'; circle(c, bx + bw - 50, GROUND - 270, 12); c.stroke();
    c.save(); c.translate(bx + bw - 50, GROUND - 270); c.rotate(t * 8);
    c.fillStyle = '#8f9bab'; c.fillRect(-10, -1.5, 20, 3); c.fillRect(-1.5, -10, 3, 20); c.restore();

    tint(c, w, hour, 0, GROUND);
    if (lightsOn(hour)) drawSign(c, bx + 40, GROUND - 262, bw - 80, 50, '새빛인쇄 · 현수막 · 실사출력', '#2f5d9e', '#fff', hour, t, true);
    drawLamp(c, bx - 175, hour, t);
    drawWalker(c, w, t, 4, GROUND - 2);
    drawSidewalk(c, w, t, hour, 2);
  }

  function sideShop(c, x, hour, t, seed) {
    inkRR(c, x, GROUND - 160, 150, 164, 2, '#6b7484', 2);
    warmWindow(c, x + 14, GROUND - 120, 122, 120, hour + (hash(seed) > 0.5 ? 0 : -1.5));
    drawSign(c, x + 10, GROUND - 152, 130, 26, hash(seed) > 0.5 ? '철물' : '공방', '#3f4b5e', '#f6ead2', hour, t, false);
  }

  function bannerRoll(c, x, y, h, col, ang) {
    c.save(); c.translate(x, y); c.rotate(ang);
    inkRR(c, -8, -h, 16, h, 7, col, 1.6);
    c.fillStyle = 'rgba(0,0,0,0.12)'; c.fillRect(-8, -h + 8, 5, h - 16);
    c.fillStyle = 'rgba(255,255,255,0.45)'; c.fillRect(3, -h + 10, 2, h - 20);
    circle(c, 0, -h + 4, 4); inked(c, '#cfd5de', 1);
    c.restore();
  }

  function box(c, x, y, w, h, col) {
    inkRR(c, x, y - h, w, h, 2, col, 1.8);
    c.fillStyle = 'rgba(0,0,0,0.12)'; c.fillRect(x + 1, y - h + 1, w - 2, 6);
    c.fillStyle = '#e8d3a8'; c.fillRect(x + w / 2 - 4, y - h, 8, h);
    c.fillStyle = 'rgba(60,40,20,0.4)'; c.fillRect(x + 8, y - h / 2, 14, 2); c.fillRect(x + 8, y - h / 2 + 5, 10, 2);
  }

  /* ---------------- 장면: 행사장 시식회 ---------------- */
  function sceneVenue(c, w, t, hour) {
    var cx = w / 2, n = nightOf(hour);
    // 벽
    var g = c.createLinearGradient(0, 0, 0, GROUND);
    g.addColorStop(0, '#f6efe2'); g.addColorStop(1, '#e6d9c3');
    c.fillStyle = g; c.fillRect(0, 0, w, GROUND);
    // 천장 몰딩
    c.fillStyle = '#fbf7ee'; c.fillRect(0, 0, w, 34);
    c.fillStyle = '#d8c9ad'; c.fillRect(0, 34, w, 5);
    // 큰 창 (시간대 하늘)
    var winW = 170;
    for (var wx = cx - 520; wx < w + winW; wx += 260) {
      if (Math.abs(wx + winW / 2 - cx) < 150) continue;
      c.save();
      fillRR(c, wx - 8, 82, winW + 16, 236, 5, '#c9b99c');
      rr(c, wx, 90, winW, 220, 2); c.clip();
      drawSky(c, w, 90, 310, hour, t);
      drawSkyline(c, w, 310, hour, 21);
      c.restore();
      c.strokeStyle = 'rgba(190,175,148,0.95)'; c.lineWidth = 4;
      c.beginPath(); c.moveTo(wx + winW / 2, 90); c.lineTo(wx + winW / 2, 310); c.moveTo(wx, 200); c.lineTo(wx + winW, 200); c.stroke();
      c.strokeStyle = INK; c.lineWidth = 2; c.strokeRect(wx, 90, winW, 220);
      c.fillStyle = 'rgba(255,255,255,0.14)';
      c.beginPath(); c.moveTo(wx + 20, 310); c.lineTo(wx + 70, 90); c.lineTo(wx + 100, 90); c.lineTo(wx + 50, 310); c.closePath(); c.fill();
    }
    // 징두리 판벽
    c.fillStyle = '#d6c9b3'; c.fillRect(0, GROUND - 120, w, 120);
    c.fillStyle = '#c2b197';
    for (var px = 0; px < w; px += 60) c.fillRect(px, GROUND - 120, 2, 120);
    c.fillRect(0, GROUND - 122, w, 4);
    // 가운데 현수막
    var sway = Math.sin(t * 0.9) * 1.2;
    c.strokeStyle = '#8f9bab'; c.lineWidth = 1.5;
    c.beginPath(); c.moveTo(cx - 140, 34); c.lineTo(cx - 130, 96); c.moveTo(cx + 140, 34); c.lineTo(cx + 130, 96); c.stroke();
    inkRR(c, cx - 150, 96 + sway, 300, 92, 6, '#9e2f2a', 2.4);
    fillRR(c, cx - 142, 104 + sway, 284, 76, 4, '#b8402f');
    text(c, '신메뉴 시식회', cx, 132 + sway, 30, '#fff3d6');
    text(c, '한 숟갈 드셔보고 의견 남겨주세요', cx, 164 + sway, 12, '#ffd9a8', 700);
    // 가랜드
    for (var gi = 0; gi < 2; gi++) {
      var gx0 = gi === 0 ? 0 : cx + 160, gx1 = gi === 0 ? cx - 160 : w;
      c.strokeStyle = '#8a7d6a'; c.lineWidth = 1;
      c.beginPath(); c.moveTo(gx0, 52); c.quadraticCurveTo((gx0 + gx1) / 2, 80, gx1, 52); c.stroke();
      for (var f = 0; f < 10; f++) {
        var fp = (f + 0.5) / 10, fx = lerp(gx0, gx1, fp), fy = 52 + Math.sin(fp * Math.PI) * 14;
        c.fillStyle = ['#e5554f', '#f2c14e', '#6fbf8e', '#3d7fd9'][f % 4];
        c.beginPath(); c.moveTo(fx - 7, fy); c.lineTo(fx + 7, fy); c.lineTo(fx, fy + 14 + Math.sin(t * 2 + f) * 1.5); c.closePath(); c.fill();
      }
    }
    // 펜던트 조명
    for (var li = -2; li <= 2; li++) {
      if (li === 0) continue;
      var lx = cx + li * 300 - (li > 0 ? 20 : -20);
      if (lx < -60 || lx > w + 60) continue;
      c.strokeStyle = '#5b6372'; c.lineWidth = 1.5;
      c.beginPath(); c.moveTo(lx, 34); c.lineTo(lx, 220 - 20); c.stroke();
      c.beginPath(); c.moveTo(lx - 22, 222); c.quadraticCurveTo(lx, 194, lx + 22, 222); c.closePath(); inked(c, '#2f4a3a', 1.6);
      c.fillStyle = '#fff2b8'; c.beginPath(); c.ellipse(lx, 222, 12, 3, 0, 0, TAU); c.fill();
      var gl = c.createRadialGradient(lx, 230, 2, lx, 300, 150);
      gl.addColorStop(0, 'rgba(255,230,160,' + (0.22 + n * 0.2) + ')'); gl.addColorStop(1, 'rgba(255,230,160,0)');
      c.fillStyle = gl; c.beginPath(); c.moveTo(lx - 14, 224); c.lineTo(lx + 14, 224); c.lineTo(lx + 110, GROUND); c.lineTo(lx - 110, GROUND); c.closePath(); c.fill();
    }
    // 바닥 (원목)
    var fg = c.createLinearGradient(0, GROUND, 0, H);
    fg.addColorStop(0, '#d9a96f'); fg.addColorStop(1, '#b9844e');
    c.fillStyle = fg; c.fillRect(0, GROUND, w, H - GROUND);
    c.fillStyle = 'rgba(90,50,20,0.18)';
    for (var fy2 = GROUND + 14; fy2 < H; fy2 += 16) c.fillRect(0, fy2, w, 1.5);
    for (var fr = 0; fr < 5; fr++) for (var fx2 = (fr * 37) % 120; fx2 < w; fx2 += 120) c.fillRect(fx2, GROUND + fr * 16, 1.5, 16);
    c.fillStyle = '#8a5a3a'; c.fillRect(0, GROUND - 4, w, 6);

    // 시식 테이블 (뒤쪽 — 캐릭터 뒤에 놓인다)
    var tw = Math.min(260, (w - 160) / 3.4);
    tastingTable(c, cx - tw * 1.25, tw, t, 0);
    tastingTable(c, cx + tw * 0.25, tw, t, 1);
    if (w > 1100) { chair(c, cx - tw * 1.25 - 70); chair(c, cx + tw * 1.25 + 50); }
    // 안내 배너
    xBanner(c, 40, '시식회장', '이쪽으로 →', '#2f5d9e', t);
    xBanner(c, w - 100, '설문참여', '선물 증정', '#d6453b', t + 1);
    drawPlant(c, 160, GROUND, 1, 0); drawPlant(c, w - 160, GROUND, 1, 0);

    if (n > 0.01) { c.fillStyle = 'rgba(40,30,70,' + (0.12 * n) + ')'; c.fillRect(0, 0, w, H); }
  }

  function tastingTable(c, x, tw, t, idx) {
    var ty = GROUND - 64;
    // 테이블보
    inkRR(c, x, ty, tw, 10, 3, '#fffdf7', 2);
    c.beginPath(); c.moveTo(x + 2, ty + 9); c.lineTo(x + tw - 2, ty + 9); c.lineTo(x + tw + 4, ty + 60); c.lineTo(x - 4, ty + 60); c.closePath();
    inked(c, '#fffaf0', 2);
    c.fillStyle = idx ? '#2f5d9e' : '#b8402f'; c.fillRect(x - 2, ty + 18, tw + 4, 10);
    c.fillStyle = 'rgba(0,0,0,0.06)';
    for (var f = x + 14; f < x + tw; f += 24) c.fillRect(f, ty + 30, 3, 30);
    // 시식 트레이 + 컵
    var trays = Math.max(2, Math.floor(tw / 90));
    for (var i = 0; i < trays; i++) {
      var tx = x + 16 + i * (tw - 32) / trays;
      var trw = (tw - 32) / trays - 10;
      inkRR(c, tx, ty - 6, trw, 7, 2, '#c3ccd6', 1.4);
      for (var k = 0; k < 4; k++) {
        var cx = tx + 8 + k * (trw - 16) / 3;
        c.beginPath(); c.moveTo(cx - 5, ty - 15); c.lineTo(cx + 5, ty - 15); c.lineTo(cx + 4, ty - 6); c.lineTo(cx - 4, ty - 6); c.closePath();
        inked(c, '#ffffff', 1.1);
        c.fillStyle = idx ? '#c98a4a' : '#b8402f'; c.fillRect(cx - 4, ty - 14, 8, 3);
      }
      // 김 (모락모락)
      c.strokeStyle = 'rgba(255,255,255,0.75)'; c.lineWidth = 1.6; c.lineCap = 'round';
      for (var s = 0; s < 2; s++) {
        var ph = (t * 0.6 + i * 0.3 + s * 0.5) % 1;
        var sx = tx + trw * (0.35 + s * 0.3), sy = ty - 18 - ph * 22;
        c.globalAlpha = 1 - ph;
        c.beginPath(); c.moveTo(sx, sy + 8); c.quadraticCurveTo(sx + 4, sy + 4, sx, sy); c.quadraticCurveTo(sx - 4, sy - 4, sx, sy - 8); c.stroke();
      }
      c.globalAlpha = 1; c.lineCap = 'butt';
    }
    // 큰 냄비 하나
    var px = x + tw - 40;
    inkRR(c, px - 2, ty - 30, 34, 24, 5, '#9aa4b2', 1.6);
    fillRR(c, px - 6, ty - 34, 42, 6, 3, '#7d8795');
    // 설문 카드 꽂이
    inkRR(c, x + 6, ty - 22, 18, 16, 2, '#f6d365', 1.2);
    c.fillStyle = '#5b6372'; c.fillRect(x + 9, ty - 17, 12, 1.4); c.fillRect(x + 9, ty - 13, 9, 1.4);
  }

  function chair(c, x) {
    c.fillStyle = '#8a5a3a';
    inkRR(c, x, GROUND - 90, 8, 90, 2, '#8a5a3a', 1.4);
    inkRR(c, x, GROUND - 46, 44, 7, 2, '#a9723f', 1.4);
    inkRR(c, x + 36, GROUND - 40, 6, 40, 2, '#8a5a3a', 1.2);
    inkRR(c, x + 4, GROUND - 40, 6, 40, 2, '#8a5a3a', 1.2);
  }

  function drawStreet(c, view, scene, t, hour) {
    var w = (view && view.w) || 960;
    t = t || 0;
    hour = hour === undefined ? 12 : clamp(hour, 6, 23);
    c.save();
    c.lineCap = 'butt'; c.lineJoin = 'miter';
    LIT.length = 0;
    if (scene === 'printer') scenePrinter(c, w, t, hour);
    else if (scene === 'venue') sceneVenue(c, w, t, hour);
    else sceneStore(c, w, t, hour);
    c.restore();
  }

  /* ======================================================================
   * 3. 작은 시계 배지
   * ====================================================================*/
  function drawClockBadge(c, x, y, minute) {
    var m = minute || 0;
    var hr = (m / 60) % 12, mn = m % 60;
    c.save(); c.translate(x, y);
    circle(c, 0, 0, 13); inked(c, '#fffaf0', 2);
    c.fillStyle = '#e5554f'; fillRR(c, -10, -17, 7, 5, 2, '#e5554f'); fillRR(c, 3, -17, 7, 5, 2, '#e5554f');
    c.fillStyle = INK;
    for (var i = 0; i < 12; i += 3) { var a = i / 12 * TAU; c.fillRect(Math.sin(a) * 10 - 1, -Math.cos(a) * 10 - 1, 2, 2); }
    c.strokeStyle = INK; c.lineCap = 'round';
    c.lineWidth = 2.2; c.beginPath(); c.moveTo(0, 0); c.lineTo(Math.sin(hr / 12 * TAU) * 6, -Math.cos(hr / 12 * TAU) * 6); c.stroke();
    c.lineWidth = 1.5; c.beginPath(); c.moveTo(0, 0); c.lineTo(Math.sin(mn / 60 * TAU) * 9, -Math.cos(mn / 60 * TAU) * 9); c.stroke();
    c.lineCap = 'butt';
    c.restore();
  }

  window.OFFICE_ART = {
    drawPerson: drawPerson,
    drawStreet: drawStreet,
    drawClockBadge: drawClockBadge,
    skyAt: skyAt
  };
})();
