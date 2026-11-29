/* ============================================================================
 * 오피스 서바이버 v8 — 「열린 하루」 콘텐츠 데이터
 *
 *   · ZONE_ACTIONS : 구역마다 매일 쓰는 행동 (시간을 쓰고 스탯·팀원·업무가 바뀐다)
 *   · DAYS         : 1~3일차 업무 보드 · 사건 시간 창 · 놓침 결과 · 알림 · 외근지
 *   · OUTSIDE      : 외근 목적지 3곳과 일차별 현장 사건
 *   · ENDINGS_EXTRA: 행동(카운터) 기반 엔딩
 *   · CUSTOM_DAY   : 「내 썰로 하루」 기본 하루
 *
 *   계약서: design/v8-open-day.md
 *   시간 = 자정부터의 분 (09:00 = 540, 18:00 = 1080)
 *   Action effects = 최종값(스케일 없음). 외근 선택지 = mk() 0.7 스케일 의도값.
 *   모든 인물·회사·매장은 가상이다.
 * ==========================================================================*/
window.OFFICE_OPEN = (function () {
  'use strict';

  /* content.js와 같은 0.7 스케일 선택지 헬퍼 */
  const SCALE = 0.7;
  const STAT_LABEL = { mental: '멘탈', team: '팀워크', trust: '신뢰' };
  function effHint(e) {
    return ['mental', 'team', 'trust']
      .filter(function (k) { return Number(e[k]); })
      .map(function (k) { return STAT_LABEL[k] + ' ' + (Number(e[k]) > 0 ? '+' : '') + Number(e[k]); })
      .join(' · ');
  }
  function mk(label, arr, opt) {
    const eff = function (v) { const n = Math.round((Number(v) || 0) * SCALE); return n === 0 ? 0 : n; };
    const effects = { mental: eff(arr[0]), team: eff(arr[1]), trust: eff(arr[2]) };
    const o = Object.assign({ label: label, effects: effects }, opt || {});
    o.hint = effHint(effects);
    return o;
  }

  /* 조건 함수 보조 — Snapshot 필드가 없어도 터지지 않게 */
  function F(s) { return (s && s.flags) || {}; }
  function C(s) { return (s && s.counters) || {}; }
  function ownsOpen(s, who) {
    const t = (s && s.tasks) || {};
    return Object.keys(t).some(function (k) { return t[k] && t[k].owner === who && !t[k].done && !t[k].missed; });
  }
  function hasOpen(s) {
    const t = (s && s.tasks) || {};
    return Object.keys(t).some(function (k) { return t[k] && !t[k].done && !t[k].missed; });
  }
  function bannerTrouble(s) { const f = F(s); return !!(f.vagueBanner || f.bannerMissedD1); }
  function hotpackTrouble(s) { const f = F(s); return !!(f.postpone || f.hotpackMissedD1); }
  function kimTrouble(s) { const f = F(s); return !!(f.pushKim || f.missedKimD2 || (f.skipKim && !f.careKim)); }

  /* ==========================================================================
   * 구역 행동 — 매일 공통
   * ========================================================================*/
  const ZONE_ACTIONS = {
    myDesk: [
      { id: 'deskFocus', label: '집중해서 직접 처리', desc: '빠르고 확실하다. 대신 내가 닳는다', cost: 45,
        effects: [-3, 0, 1], work: 'pick', progress: 35, when: hasOpen,
        result: '알림을 끄고 45분. 진척 바가 눈에 띄게 올라갔다.\n어깨가 조금 굳었다.' },
      { id: 'deskSprint', label: '헤드폰 끼고 몰아치기', desc: '90분 몰입. 팀 메시지는 쌓인다', cost: 90,
        effects: [-6, -2, 2], work: 'pick', progress: 75, when: hasOpen,
        result: '헤드폰을 벗으니 안 읽은 메시지가 14개.\n일은 크게 줄었고, 팀은 90분 동안 나를 못 찾았다.' },
      { id: 'deskInbox', label: '메일·카톡 정리', desc: '쌓인 답장을 털어낸다', cost: 20,
        effects: [2, 1, 2], once: true,
        result: '읽지 않은 메시지 0. 답장 여섯 개, 보류 두 개.\n머릿속 소음이 한 칸 줄었다.' },
      { id: 'deskShare', label: '팀 방에 진행 현황 공유', desc: '누가 뭘 하는지 한 장으로', cost: 15,
        effects: [-1, 4, 0], crew: { lee: 2, kim: 2, park: 2 }, once: true, flag: 'sharedBoard',
        result: '업무 보드를 캡처해 팀 방에 올렸다. "막히면 3분 안에 말하기."\n답장 세 개가 금방 왔다.' },
      { id: 'deskUpward', label: '부대표에게 중간보고', desc: '먼저 말하면 덜 맞는다', cost: 15,
        effects: [-2, -1, 5], once: true, flag: 'reportedUp',
        result: '"현재 진척 60%, 리스크 하나, 대응 중입니다." 세 줄을 보냈다.\n"OK" 두 글자가 왔다. 그 사이 팀 질문 하나를 놓쳤다.' }
    ],

    teamA: [
      { id: 'delegateLee', label: '이 주임에게 맡기기', desc: '기획·운영 일에 강하다. 검수는 필요', cost: 15,
        effects: [1, 2, -1], crew: { lee: 2 }, delegate: 'lee', work: 'pick', when: hasOpen,
        result: '"이거 이 주임이 맡아줘요. 마감은 보드에 있어요."\n이 주임이 메모장을 꺼냈다. 결과는 마감 때 알게 된다.' },
      { id: 'coachLee', label: '기준 3줄 주고 코칭', desc: '맡긴 일 속도 +50% (오늘)', cost: 30,
        effects: [-2, 3, 0], crew: { lee: 4 }, coach: 'lee', once: true, flag: 'coachedLee',
        when: function (s) { return ownsOpen(s, 'lee'); },
        result: '사이즈, 글자 크기, 여백. 기준 세 줄을 같이 적었다.\n이 주임 손이 멈추지 않는다. 내 30분은 사라졌다.' },
      { id: 'reviewLee', label: '이 주임 작업 같이 검수', desc: '내 손을 보태 진척을 당긴다', cost: 30,
        effects: [-3, 1, 2], crew: { lee: 1 }, assist: 'lee', progress: 20,
        when: function (s) { return ownsOpen(s, 'lee'); },
        result: '틀린 곳 두 개를 같이 찾았다. 진척이 올랐다.\n다만 이 주임은 "결국 팀장님이 보시는구나" 하는 얼굴이다.' },
      { id: 'careLee', label: '이 주임과 1:1 대화', desc: '요즘 어떤지 10분 듣는다', cost: 25,
        effects: [2, 4, -2], crew: { lee: 8 }, once: true, flag: 'caredLee',
        result: '"사실 저도 제 이름 걸린 일 하나 해보고 싶어요."\n처음 듣는 말이다. 그동안 시간이 25분 흘렀다.' }
    ],

    pantry: [
      { id: 'coffeeBreak', label: '커피 한 잔 내려 마시기', desc: '짧은 회복. 그 사이 일은 그대로', cost: 10,
        effects: [3, 0, 0],
        result: '머신이 웅웅거리는 10분. 뜨거운 첫 모금.\n책상 위 일은 하나도 줄지 않았다.' },
      { id: 'photoCoffee', label: '📷 컵 인증 — 카페인 방어막', desc: '사진 인증. 오늘 회의에서 쓸 수 있다', cost: 10,
        effects: [6, 1, 0], photo: true, buff: 'caffeine', once: true,
        result: '지금 손에 든 컵을 찍어 올렸다. [카페인 방어막] 전개.\n오늘 회의실에서 "느낌"을 숫자로 번역할 수 있다.' },
      { id: 'delegateKim', label: '김 주임에게 맡기기', desc: '디자인은 빠르다. 신입이라 흔들린다', cost: 15,
        effects: [1, 2, -2], crew: { kim: 1 }, delegate: 'kim', work: 'pick', when: hasOpen,
        result: '"이거 김 주임이 해볼래요?" 컵을 든 손에 힘이 들어간다.\n성장할 기회이고, 갈아엎을 위험이다.' },
      { id: 'coachKim', label: '김 주임 시안 피드백', desc: '맡긴 일 속도 +50% (오늘)', cost: 30,
        effects: [-2, 3, 0], crew: { kim: 5 }, coach: 'kim', once: true, flag: 'coachedKim',
        when: function (s) { return ownsOpen(s, 'kim'); },
        result: '"이 부분은 좋아요. 여기만 한 단계 크게." 두 줄로 말했다.\n김 주임이 세 번째 갈아엎기를 멈췄다.' },
      { id: 'chatKim', label: '김 주임과 5분 수다', desc: '일 얘기 금지. 사람부터', cost: 20,
        effects: [3, 3, -1], crew: { kim: 8 }, once: true, flag: 'chatKim',
        result: '주말에 간 시장, 좋아하는 폰트 이야기.\n김 주임이 처음으로 먼저 웃었다. 메일 두 통은 밀렸다.' }
    ],

    meeting: [
      { id: 'meetPrep', label: '회의 자료 미리 보고 가기', desc: '숫자 세 개를 외워 둔다', cost: 20,
        effects: [-1, 0, 3], once: true, flag: 'prepMeeting',
        result: '지난 회차 숫자 세 개를 포스트잇에 적었다.\n회의에서 말이 막히지 않을 것 같다.' },
      { id: 'meetExtend', label: '회의 더 끌어 답 받아내기', desc: '결정을 받아낸다. 팀은 기다린다', cost: 30,
        effects: [-3, -2, 4],
        result: '"그럼 예산은 이 선으로 확정할까요?" 30분을 더 붙잡았다.\n답은 받았다. 밖에서 팀원 둘이 질문을 들고 기다렸다.' },
      { id: 'meetFocus', label: '혼자 회의실 빌려 집중', desc: '자리보다 효율 좋다. 팀과 멀어진다', cost: 60,
        effects: [-3, -2, 1], work: 'pick', progress: 55, when: hasOpen,
        result: '문을 닫고 한 시간. 메신저 상태는 [회의 중].\n일은 많이 했다. 팀은 내가 어디 있는지 몰랐다.' },
      { id: 'meetHuddle', label: '10분 팀 스탠드업', desc: '서로 뭘 하는지 맞춘다', cost: 15,
        effects: [-1, 4, 0], crew: { lee: 2, kim: 2, park: 2 }, once: true, flag: 'huddle',
        result: '서서 10분. 각자 한 줄씩, 막힌 것 한 줄씩.\n박 대리 일과 김 주임 일이 겹친 걸 찾았다.' }
    ],

    teamB: [
      { id: 'delegatePark', label: '박 대리에게 맡기기', desc: '현장·발주에 강하다. 이미 바쁘다', cost: 15,
        effects: [1, 2, -1], crew: { park: -1 }, delegate: 'park', work: 'pick', when: hasOpen,
        result: '"이것도 부탁해요." 박 대리가 통화를 잠깐 막고 고개를 끄덕였다.\n박 대리 할 일 목록이 또 하나 늘었다.' },
      { id: 'coachPark', label: '박 대리와 체크리스트 정리', desc: '맡긴 일 속도 +50% (오늘)', cost: 25,
        effects: [-2, 3, 1], crew: { park: 4 }, coach: 'park', once: true, flag: 'coachedPark',
        when: function (s) { return ownsOpen(s, 'park'); },
        result: '수량, 납기, 도착지. 세 칸짜리 표를 같이 만들었다.\n"이거면 혼자 돌 수 있겠습니다."' },
      { id: 'canPark', label: '캔커피 건네며 안부 묻기', desc: '현장 얘기를 들어 준다', cost: 10,
        effects: [2, 2, 0], crew: { park: 8 }, once: true, flag: 'caredPark',
        result: '자판기 캔커피 하나. "요즘 현장 혼자 도는 거 알아요."\n박 대리가 캔을 받고 잠깐 말이 없었다.' },
      { id: 'callVendor', label: '거래처 전화 직접 돌리기', desc: '내가 하면 빠르다. 내 시간이 간다', cost: 30,
        effects: [-4, 0, 2], work: 'pick', progress: 30, when: hasOpen,
        result: '거래처 세 곳에 전화를 돌렸다. 일정 두 개가 확정됐다.\n목이 말랐다.' }
    ],

    elevator: [
      { id: 'rooftop', label: '옥상에서 바람 쐬기', desc: '멘탈 회복. 자리 비운 티가 난다', cost: 20,
        effects: [6, 0, -1], once: true,
        result: '옥상 바람이 차다. 20분 동안 아무 생각도 안 했다.\n돌아오니 부재중 전화 하나.' },
      { id: 'walkCall', label: '건물 한 바퀴 걸으며 통화', desc: '걸으면서 머리를 정리한다', cost: 30,
        effects: [4, 0, 1],
        result: '건물을 한 바퀴 돌며 거래처 통화 하나를 끝냈다.\n발걸음만큼 생각이 정리됐다.' },
      { id: 'lobbyOwner', label: '로비에서 점주 전화 받기', desc: '현장 민원을 먼저 듣는다', cost: 20,
        effects: [-2, 0, 3], once: true, flag: 'ownerCall',
        result: '"본사는 왜 늘 늦게 알려줘요?" 20분 동안 들었다.\n마지막엔 "그래도 직접 받아줘서 고맙네요."' }
    ]
  };

  /* ==========================================================================
   * 1일차 — 월: 마감 폭탄 & 업무 배분
   * ========================================================================*/
  const D1 = {
    intro: '월요일 09:00 — 업무 보드에 네 줄. 다 할 시간은 없다, 나눌 시간은 있다. (Space로 메뉴 · 메뉴 안에선 시간 정지 · 걷기 60px=1분)',
    tasks: [
      { id: 'adRecruit', title: '시식회 모집 광고 세팅', deadline: 780, work: 100, owner: 'me', rate: 0.45,
        onDone: [1, 0, 3], onMiss: [-2, 0, -5], doneFlag: 'adRecruitDone', missFlag: 'adMissedD1',
        note: '정오 전에 광고가 떠야 이번 주 신청이 붙는다' },
      { id: 'banner', title: '시식회 배너 3종 시안', deadline: 1020, work: 100, owner: 'lee', rate: 0.19,
        outside: 'printer',
        onDone: [2, 3, 2], onMiss: [-2, -2, -3], crewDone: { lee: 5 }, crewMiss: { lee: -6 },
        doneFlag: 'bannerDoneD1', missFlag: 'bannerMissedD1',
        note: '이 주임 담당. 그냥 두면 아슬아슬하다' },
      { id: 'tableAd', title: '테이블오더 광고 이미지', deadline: 960, work: 100, owner: 'me', rate: 0.26,
        onDone: [1, 2, 2], onMiss: [-1, -1, -3], crewDone: { kim: 6 }, crewMiss: { kim: -5 },
        doneFlag: 'tableAdDone', missFlag: 'tableAdMissedD1',
        note: '디자인 일. 김 주임에게 맡기면 크고, 흔들린다' },
      { id: 'hotpackOrder', title: '연말 핫팩 발주', deadline: 1080, work: 100, owner: 'park', rate: 0.17,
        onDone: [1, 2, 3], onMiss: [-3, -2, -4], crewDone: { park: 5 }, crewMiss: { park: -6 },
        doneFlag: 'hotpackDoneD1', missFlag: 'hotpackMissedD1',
        note: '18시 발주 마감. 박 대리는 현장 세 건 중' }
    ],
    beats: {
      myDesk:  { from: 540, until: 600 },
      teamA:   { from: 600, until: 780 },
      pantry:  { from: 690, until: 810 },
      meeting: { at: 840, grace: 30 },
      teamB:   { from: 960, until: 1065 }
    },
    missed: {
      myDesk:  { effects: [-2, -3, 0], crew: { lee: -2, kim: -2, park: -2 }, flag: 'missedDeskD1',
                 text: '아침 정리를 건너뛰었다. 팀 방엔 "오늘 뭐부터 할까요?"가 세 번 올라왔다.' },
      teamA:   { effects: [0, -4, -1], crew: { lee: -8 }, flag: 'missedLeeD1',
                 text: '이 주임은 결국 혼자 판단했다. 배너는 한 사이즈로만 나갔다.' },
      pantry:  { effects: [0, -3, 0], crew: { kim: -8 }, flag: 'missedKimD1',
                 text: '탕비실엔 식은 종이컵 하나. 김 주임은 아무 말 없이 자리로 돌아갔다.' },
      meeting: { effects: [-1, 0, -8], flag: 'missedMeetingD1',
                 text: '회의는 나 없이 끝났다. 화이트보드엔 150이 그대로 남았다.' },
      teamB:   { effects: [0, -3, -2], crew: { park: -8 }, flag: 'missedParkD1',
                 text: '박 대리는 통화를 끊고 혼자 발주 화면을 열었다. 아무도 묻지 않았다.' }
    },
    pings: [
      { at: 585, icon: '✉️', from: '광고 대행 담당', text: '모집 광고 소재 오늘 정오까지 주셔야 이번 주 집행돼요.' },
      { at: 680, icon: '💬', from: '이 주임', text: '배너 사이즈… 하나만 하면 되는 거죠?' },
      { at: 765, icon: '💬', from: '김 주임', text: '테이블오더 이미지, 레퍼런스 더 찾아볼까요? 세 번째예요.' },
      { at: 900, icon: '📞', from: '신규 가맹점 점주', text: '오픈이 다음 주인데 지도 플레이스엔 아직 아무것도 없네요?' },
      { at: 1010, icon: '💬', from: '박 대리', text: '핫팩 업체 단가 다시 받았습니다. 6시 마감이요.' }
    ],
    outside: ['store', 'printer']
  };

  /* ==========================================================================
   * 2일차 — 화: 1일차의 후폭풍
   * ========================================================================*/
  const D2 = {
    intro: '화요일 09:00 — 어제 고른 것이 오늘 보드에 줄이 되어 올라왔다.',
    tasks: [
      { id: 'smsConfirm', title: '신청자 확정 문자 발송', deadline: 720, work: 100, owner: 'me', rate: 0.45,
        onDone: [1, 0, 3], onMiss: [-2, -1, -5], doneFlag: 'smsDone', missFlag: 'smsMissedD2',
        note: '11시 전에 나가야 오늘 문의가 덜 온다' },
      { id: 'influencerPrep', title: '인플루언서 방문 준비', deadline: 1080, work: 100, owner: 'park', rate: 0.16,
        outside: 'store',
        onDone: [2, 3, 3], onMiss: [-3, -2, -4], crewDone: { park: 6 }, crewMiss: { park: -7 },
        doneFlag: 'influencerReady', missFlag: 'influencerMissedD2',
        note: '박 대리 혼자면 모자라다. 매장에 가면 크게 당겨진다' },
      { id: 'communityAd', title: '동네 앱 쿠폰 광고', deadline: 900, work: 100, owner: 'me', rate: 0.3,
        when: function (s) { return !(bannerTrouble(s) && hotpackTrouble(s)); },
        onDone: [1, 1, 3], onMiss: [-1, 0, -4], crewDone: { kim: 3 },
        doneFlag: 'couponDone', missFlag: 'couponMissedD2',
        note: '신청 회수용. 부대표가 오후 회의에서 물어볼 것' },
      { id: 'reprint', title: '배너 인쇄소 재발주', deadline: 780, work: 100, owner: 'me', rate: 0.3,
        outside: 'printer',
        when: bannerTrouble,
        onDone: [0, 2, 2], onMiss: [-3, -3, -4], crewDone: { lee: 4 }, crewMiss: { lee: -6 },
        doneFlag: 'reprintDone', missFlag: 'reprintMissedD2',
        note: '어제 배너 탓. 13시 전에 인쇄소에 넣어야 금요일 전 도착' },
      { id: 'hotpackChase', title: '핫팩 잔여분 재확인', deadline: 840, work: 100, owner: 'park', rate: 0.4,
        when: hotpackTrouble,
        onDone: [0, 2, 2], onMiss: [-2, -2, -4], crewDone: { park: 4 }, crewMiss: { park: -6 },
        doneFlag: 'hotpackChased', missFlag: 'hotpackChaseMissedD2',
        note: '어제 미룬 발주가 절반만 들어왔다' }
    ],
    beats: {
      myDesk:  { from: 540, until: 630 },
      teamA:   { from: 600, until: 780 },
      pantry:  { from: 690, until: 810 },
      meeting: { at: 840, grace: 30 },
      teamB:   { from: 960, until: 1065 }
    },
    missed: {
      myDesk:  { effects: [-2, -2, -2], flag: 'missedDeskD2',
                 text: '아침 결정을 미뤘다. 어제의 청구서는 오후까지 책상 위에 있었다.' },
      teamA:   { effects: [0, -4, 0], crew: { lee: -9 }, flag: 'missedLeeD2',
                 text: '이 주임은 "다음엔 팀장님이 하시는 게"라는 말을 끝내 다시 꺼내지 않았다.' },
      pantry:  { effects: [0, -4, 0], crew: { kim: -9 }, flag: 'missedKimD2',
                 text: '김 주임의 컵라면은 다 불었다. 오늘도 밤에 남을 것 같다.' },
      meeting: { effects: [-2, -1, -9], flag: 'missedMeetingD2',
                 text: '본사 회의에 빈자리 하나. 회수 계획은 부대표가 대신 말했다.' },
      teamB:   { effects: [-1, -3, -3], crew: { park: -8 }, flag: 'missedParkD2',
                 text: '방문 확정 소식은 박 대리 혼자 받았다. 매장엔 아직 안내물이 없다.' }
    },
    pings: [
      { at: 560, icon: '📞', from: '인쇄소', text: '어제 파일 사이즈 재확인 부탁드립니다.' },
      { at: 640, icon: '✉️', from: '예비창업자 신청자', text: '확정 문자 언제 오나요? 일정 잡아야 해서요.' },
      { at: 750, icon: '💬', from: '김 주임', text: '어제 밤에 다 했는데… 이게 맞는지 모르겠어요.' },
      { at: 870, icon: '✉️', from: '본사 지원팀', text: '42/150 — 오늘 중 회수 계획 부탁드립니다.' },
      { at: 1000, icon: '💬', from: '박 대리', text: '인플루언서 방문 시각 나왔습니다. 내일이에요.' }
    ],
    outside: ['store', 'printer', 'venue']
  };

  /* ==========================================================================
   * 3일차 — 수: 리허설 D-Day & 최종 보고
   * ========================================================================*/
  const D3 = {
    intro: '수요일 09:00 — 리허설 11시, 보고 16시. 오늘은 사흘의 합계가 나오는 날.',
    tasks: [
      { id: 'nameTags', title: '명찰·시식 인분 확정', deadline: 840, work: 100, owner: 'lee', rate: 0.3,
        outside: 'printer',
        onDone: [1, 3, 2], onMiss: [-2, -3, -3], crewDone: { lee: 6 }, crewMiss: { lee: -6 },
        doneFlag: 'nameTagsDone', missFlag: 'nameTagsMissedD3',
        note: '이 주임 담당. 신청 인원이 바뀌면 다시 센다' },
      { id: 'onePager', title: '부대표 1장 보고', deadline: 960, work: 100, owner: 'me', rate: 0.25,
        onDone: [1, 0, 5], onMiss: [-3, 0, -7], doneFlag: 'onePagerDone', missFlag: 'onePagerMissedD3',
        note: '16시. 맡기면 팀이 크고, 숫자가 틀릴 수 있다' },
      { id: 'venueCheck', title: '시식회장 동선 점검', deadline: 1080, work: 100, owner: 'park', rate: 0.18,
        outside: 'venue',
        onDone: [2, 3, 2], onMiss: [-2, -2, -4], crewDone: { park: 6 }, crewMiss: { park: -6 },
        doneFlag: 'venueReady', missFlag: 'venueMissedD3',
        note: '박 대리 담당. 현장에 한 번 가면 확실해진다' },
      { id: 'kimRedo', title: '안내물 최종본 마감', deadline: 900, work: 100, owner: 'kim', rate: 0.25,
        when: kimTrouble,
        onDone: [1, 4, 1], onMiss: [-2, -4, -3], crewDone: { kim: 8 }, crewMiss: { kim: -8 },
        doneFlag: 'kimRedoDone', missFlag: 'kimRedoMissedD3',
        note: '어제 밤샌 김 주임의 파일. 컨디션이 바닥이다' },
      { id: 'placeFix', title: '신규점 지도 플레이스 정리', deadline: 1050, work: 100, owner: 'me', rate: 0.3,
        outside: 'store',
        when: function (s) { return !!F(s).ownerPromiseD1 && !kimTrouble(s); },
        onDone: [0, 1, 4], onMiss: [-1, 0, -5], doneFlag: 'placeDone', missFlag: 'placeMissedD3',
        note: '월요일 점주에게 한 약속. 오픈이 다음 주다' }
    ],
    beats: {
      myDesk:  { from: 540, until: 630 },
      teamA:   { from: 600, until: 720 },
      pantry:  { from: 690, until: 800 },
      meeting: { at: 840, grace: 20 },
      teamB:   { from: 960, until: 1065 }
    },
    missed: {
      myDesk:  { effects: [-2, -3, -1], crew: { lee: -2, kim: -2, park: -2 }, flag: 'missedDeskD3',
                 text: '리허설 날 아침 브리핑이 없었다. 셋은 각자 다른 순서표를 들고 왔다.' },
      teamA:   { effects: [0, -4, 0], crew: { lee: -8 }, flag: 'missedLeeD3',
                 text: '명찰 24개는 봉투에 담긴 채였다. 아무도 4개 더 만든 걸 몰랐다.' },
      pantry:  { effects: [-2, -3, 0], crew: { kim: -7 }, flag: 'missedKimD3',
                 text: '김 주임이 내려 둔 컵 하나가 식어 있었다.' },
      meeting: { effects: [-2, -2, -10], flag: 'missedMeetingD3',
                 text: '최종 리허설 보고에 늦었다. 부대표가 "1장은 내가 다시 볼게"라고 했다.' },
      teamB:   { effects: [-1, -4, -2], crew: { park: -8 }, flag: 'missedParkD3',
                 text: '현장 사진은 단톡방에 올라왔고, 답장은 아무도 안 했다.' }
    },
    pings: [
      { at: 570, icon: '💬', from: '이 주임', text: '리허설 순서표 공유드렸어요. 확인 부탁드려요.' },
      { at: 700, icon: '✉️', from: '예비창업자 신청자', text: '시식회 당일 주차 되나요? 가족 한 명 더 가도 될까요?' },
      { at: 780, icon: '💬', from: '김 주임', text: '안내물 최종본 올렸습니다… 한 번만 봐주실 수 있을까요?' },
      { at: 900, icon: '✉️', from: '부대표 비서', text: '1장 보고, 오늘 4시까지 부탁드립니다.' },
      { at: 1000, icon: '💬', from: '박 대리', text: '행사장 사진 올립니다. 동선 한 군데가 좁아요.' },
      { at: 1050, icon: '📊', from: '본사 지원팀', text: '이번 달 매출 리포트 초안도 금요일까지 부탁드려요.' }
    ],
    outside: ['store', 'printer', 'venue']
  };

  /* ==========================================================================
   * 외근 목적지
   * ========================================================================*/
  const OUTSIDE = {
    store: {
      name: '가맹점 매장',
      travel: 40,
      scene: 'store',
      byDay: [
        /* 1일차 — 다음 주 오픈하는 신규 가맹점 */
        {
          npc: null,
          speaker: '외근 · 신규 가맹점',
          lines: [
            '다음 주 오픈하는 신규 가맹점. 인테리어 먼지가 아직 바닥에 남아 있다.',
            '점주: "본사에서 오픈 홍보 해준다더니, 지도 플레이스엔 사진 한 장 없어요."',
            '점주의 목소리엔 불안이 반, 기대가 반이다.'
          ],
          variants: [
            {
              when: function (s) { return !!F(s).soloStart; },
              lines: [
                '다음 주 오픈하는 신규 가맹점. 캘린더에 열일곱 줄을 넣은 날, 결국 여기까지 직접 왔다.',
                '점주: "팀장님이 직접 오셨네요? 그럼 홍보 얘기는 팀장님이랑 하면 되죠?"',
                '이 말은 앞으로 이 매장 일이 다 내 것이라는 뜻이다.'
              ]
            }
          ],
          choices: [
            mk('점주와 오픈 홍보 일정 짜기', [-6, 2, 12], {
              flag: 'ownerPromiseD1', cost: 60, work: 'tableAd', progress: 20,
              resultTitle: '약속은 일이 된다',
              result: '지도 플레이스 사진, 오픈 소식, 인플루언서 방문. 세 줄로 일정을 짰다.\n점주가 웃었다. 이 약속은 수요일 보드에 올라온다.'
            }),
            mk('현장 POP 직접 붙이기', [-10, 0, 8], {
              flag: 'popSelfD1', cost: 45,
              resultTitle: '손이 먼저 간다',
              result: '포스터 네 장, 테이블 POP 열두 개. 직접 붙이고 사진을 찍었다.\n깔끔하다. 손목이 시큰하다.'
            }),
            mk('박 대리에게 현장을 넘기고 복귀', [4, 4, -6], {
              flag: 'storeHandoffD1', cost: 20, crew: { park: 3 },
              resultTitle: '현장은 현장 사람에게',
              result: '"이 매장은 박 대리가 담당이에요. 제가 연결만 할게요."\n점주는 조금 서운해했다. 박 대리 목록엔 한 줄이 늘었다.'
            })
          ]
        },
        /* 2일차 — 인플루언서 방문 준비 */
        {
          npc: 'park',
          speaker: '외근 · 가맹점 매장',
          lines: [
            '매장 앞. 내일 인플루언서 방문을 앞두고 박 대리가 테이블을 닦고 있다.',
            '박 대리: "핫팩은 절반, 안내물은 없고, 조명이 어둡습니다. 어디부터 할까요?"'
          ],
          variants: [
            {
              when: function (s) { return !!F(s).ownerPromiseD1; },
              lines: [
                '매장 앞. 월요일에 일정을 같이 짠 점주가 먼저 문을 열어 준다.',
                '점주: "약속대로 와 주셨네요. 내일 대표 메뉴는 제가 직접 설명할게요."',
                '박 대리가 고개를 끄덕인다. 오늘은 셋이다.'
              ]
            },
            {
              when: function (s) { return !!F(s).storeHandoffD1; },
              lines: [
                '매장 앞. 어제 현장을 넘겨받은 박 대리가 점주와 이미 동선을 그리고 있다.',
                '박 대리: "점주님이랑 순서는 다 맞췄습니다. 조명만 봐 주시면 돼요."',
                '내가 할 일이 생각보다 적다. 그게 낯설다.'
              ]
            }
          ],
          choices: [
            mk('동선·조명을 직접 다 세팅한다', [-10, -2, 8], {
              flag: 'setupSelfD2', cost: 70, work: 'influencerPrep', progress: 60,
              resultTitle: '완벽한 세팅',
              result: '조명 각도, 메뉴 순서, 포토존까지 직접 잡았다.\n박 대리는 옆에서 지켜만 봤다.'
            }),
            mk('박 대리와 역할을 나눠 같이 한다', [-4, 8, 4], {
              flag: 'setupTogetherD2', cost: 50, work: 'influencerPrep', progress: 45, crew: { park: 6 },
              resultTitle: '둘이 하니 반',
              result: '조명은 내가, 동선은 박 대리가.\n"이렇게 같이 하니까 덜 막막합니다." 박 대리 목소리가 밝아졌다.'
            }),
            mk('쿠폰 QR POP만 세팅하고 복귀', [2, 0, 2], {
              flag: 'setupQuickD2', cost: 25, work: 'influencerPrep', progress: 20,
              resultTitle: '필요한 것만',
              result: '동네 앱 쿠폰 QR 하나만 계산대에 붙였다.\n나머지는 박 대리 몫이다. 내일 아침이 걱정된다.'
            })
          ]
        },
        /* 3일차 — 점주 후기 제안 */
        {
          npc: null,
          speaker: '외근 · 가맹점 매장',
          lines: [
            '점심 장사가 끝난 매장. 점주가 앞치마를 풀며 말한다.',
            '점주: "금요일 시식회에서 제가 창업 후기를 5분 해 드릴까요? 예비 점주들은 본사 말보다 점주 말을 믿거든요."',
            '좋은 제안이다. 다만 순서표는 이미 다 짜여 있다.'
          ],
          variants: [
            {
              when: function (s) { return !!F(s).ownerPromiseD1 || !!F(s).ownerCall; },
              lines: [
                '점심 장사가 끝난 매장. 지난번 약속 이후 점주가 먼저 커피를 내온다.',
                '점주: "본사가 약속 지키는 거 처음 봤어요. 금요일에 제가 후기 5분 할게요."',
                '신뢰는 이렇게 돌아온다. 순서표는 다시 짜야 한다.'
              ]
            }
          ],
          choices: [
            mk('후기 5분을 순서표에 넣는다', [-6, 2, 12], {
              flag: 'ownerSpeechD3', cost: 50, work: 'placeFix', progress: 40,
              resultTitle: '점주의 5분',
              result: '순서표를 다시 짰다. 이 주임에게 바뀐 순서를 보냈다.\n예비 점주들에게 가장 설득력 있는 5분이 될 것이다.'
            }),
            mk('정중히 사양하고 사진만 받는다', [2, 0, 2], {
              flag: 'ownerPhotoD3', cost: 30, work: 'placeFix', progress: 30,
              resultTitle: '순서는 지킨다',
              result: '"이번엔 순서가 꽉 차서요. 대신 매장 사진을 자료에 넣겠습니다."\n점주는 괜찮다고 했다. 정말 괜찮은지는 모르겠다.'
            }),
            mk('이 주임에게 판단을 넘긴다', [2, 6, -2], {
              flag: 'ownerToLeeD3', cost: 25, crew: { lee: 6 },
              resultTitle: '진행자가 정한다',
              result: '"리허설 진행은 이 주임이에요. 이 주임이 정하면 따를게요."\n전화 너머 이 주임이 3초 멈추더니 "넣어 보겠습니다"라고 했다.'
            })
          ]
        }
      ]
    },

    printer: {
      name: '인쇄소',
      travel: 25,
      scene: 'printer',
      byDay: [
        /* 1일차 — 배너 시안 확인 */
        {
          npc: null,
          speaker: '외근 · 인쇄소',
          lines: [
            '인쇄소. 기계 소리가 크다. 사장님이 시안 출력물을 펼쳐 놓는다.',
            '사장님: "이거 게시대가 세로 180이면 글자가 잘려요. 오늘 파일 주시면 목요일 나와요."'
          ],
          choices: [
            mk('그 자리에서 시안을 직접 고친다', [-10, -2, 8], {
              flag: 'printerFixSelfD1', cost: 60, work: 'banner', progress: 45,
              resultTitle: '현장 수정 완료',
              result: '인쇄소 PC를 빌려 직접 고쳤다. 사이즈 3종이 맞았다.\n이 주임의 파일은 이제 내 파일이 됐다.'
            }),
            mk('이 주임과 영상통화로 같이 고친다', [-4, 8, 2], {
              flag: 'printerCallLeeD1', cost: 45, work: 'banner', progress: 30, crew: { lee: 6 },
              resultTitle: '규격을 같이 봤다',
              result: '출력물을 화면에 비춰 주며 "여기 잘리죠?" 같이 봤다.\n이 주임이 "아, 이래서 세로 180이구나" 했다.'
            }),
            mk('규격표만 받아 이 주임에게 전달', [2, 2, 0], {
              flag: 'printerSpecD1', cost: 20, work: 'banner', progress: 10,
              resultTitle: '규격표 한 장',
              result: '게시대 규격표를 사진으로 찍어 보냈다.\n이 주임이 이걸 보고 알아챌지는 오후에 알게 된다.'
            })
          ]
        },
        /* 2일차 — 기본: 안내물 교정 / 변형: 배너 재발주 */
        {
          npc: null,
          speaker: '외근 · 인쇄소',
          lines: [
            '인쇄소. 시식회 안내물 교정지가 나와 있다.',
            '사장님: "오늘 교정 보시면 목요일 오전 납품 가능해요. 오탈자 하나만 보이네요."'
          ],
          variants: [
            {
              when: bannerTrouble,
              lines: [
                '인쇄소. 어제 들어간 배너가 게시대 규격이 아니었다.',
                '사장님: "이미 절반은 찍었어요. 지금 취소하면 반값, 다시 찍으면 금요일 아침 납품이요."',
                '금요일 아침이면 시식회 당일이다.'
              ],
              choices: [
                mk('비용 감수하고 바로 재발주', [-4, 0, 6], {
                  flag: 'reprintPaidD2', cost: 40, work: 'reprint', progress: 70,
                  resultTitle: '돈으로 산 시간',
                  result: '취소비를 내고 규격대로 다시 넣었다.\n부대표에게 보고할 숫자가 하나 늘었다.'
                }),
                mk('이 주임을 불러 같이 수습한다', [-6, 8, 2], {
                  flag: 'reprintWithLeeD2', cost: 60, work: 'reprint', progress: 55, crew: { lee: 8 },
                  resultTitle: '같이 수습했다',
                  result: '이 주임이 택시를 타고 왔다. 둘이 규격표를 붙들고 다시 맞췄다.\n"다음엔 제가 먼저 규격부터 볼게요."'
                }),
                mk('게시대를 배너에 맞춘다', [2, -2, -4], {
                  flag: 'reprintSkipD2', cost: 25, work: 'reprint', progress: 30,
                  resultTitle: '게시대를 바꿨다',
                  result: '배너 대신 게시대를 새로 주문했다. 싸게 먹혔다.\n다만 매장마다 게시대가 달라질 것이다.'
                })
              ]
            }
          ],
          choices: [
            mk('교정을 내가 끝까지 본다', [-6, 0, 6], {
              flag: 'proofSelfD2', cost: 45,
              resultTitle: '오탈자 셋 발견',
              result: '하나라던 오탈자가 셋이었다. 직접 본 보람이 있다.\n김 주임에겐 고친 파일만 보냈다.'
            }),
            mk('김 주임에게 교정 요령 전수', [-2, 6, 2], {
              flag: 'proofKimD2', cost: 35, crew: { kim: 6 },
              resultTitle: '교정은 가르칠 수 있다',
              result: '"숫자, 날짜, 전화번호. 이 셋은 꼭 두 번 봐요." 사진과 함께 보냈다.\n김 주임이 자기 체크리스트에 붙였다고 했다.'
            }),
            mk('사장님께 맡기고 바로 복귀', [3, 0, -3], {
              flag: 'proofSkipD2', cost: 15,
              resultTitle: '빨리 돌아왔다',
              result: '"보이는 거 하나만 고쳐 주세요." 15분 만에 나왔다.\n나머지 오탈자가 있다면, 금요일에 예비 점주들이 찾을 것이다.'
            })
          ]
        },
        /* 3일차 — 명찰 인쇄 */
        {
          npc: null,
          speaker: '외근 · 인쇄소',
          lines: [
            '인쇄소. 명찰 출력 직전이다. 신청 명단이 어젯밤 두 명 바뀌었다.',
            '사장님: "지금 바꾸면 2시 납품, 그대로면 지금 바로요."'
          ],
          choices: [
            mk('명단을 다시 맞추고 2시 납품', [-6, 2, 8], {
              flag: 'tagsFixD3', cost: 50, work: 'nameTags', progress: 50,
              resultTitle: '이름이 맞았다',
              result: '바뀐 두 명을 고쳐 넣었다. 2시 납품.\n예비 점주가 자기 이름을 보고 웃는 장면이 그려진다.'
            }),
            mk('이 주임이 만든 여분 4개로 대체', [2, 6, 2], {
              flag: 'tagsSpareD3', cost: 20, work: 'nameTags', progress: 35, crew: { lee: 6 },
              resultTitle: '여분이 일했다',
              result: '이 주임이 미리 만든 여분 4개에 손글씨로 이름을 적기로 했다.\n"그거 쓰려고 만든 거예요." 이 주임 메시지가 왔다.'
            }),
            mk('그대로 찍고 현장에서 수습', [4, -2, -6], {
              flag: 'tagsAsIsD3', cost: 15, work: 'nameTags', progress: 25,
              resultTitle: '현장에서 보자',
              result: '그대로 찍었다. 두 명은 당일에 매직으로 고치면 된다.\n이름이 틀린 명찰은 생각보다 오래 기억에 남는다.'
            })
          ]
        }
      ]
    },

    venue: {
      name: '시식회장 답사',
      travel: 35,
      scene: 'venue',
      byDay: [
        null,
        /* 2일차 — 시식 메뉴·인분 답사 */
        {
          npc: null,
          speaker: '외근 · 시식회장',
          lines: [
            '시식회장. 테이블 열두 개, 주방은 생각보다 좁다.',
            '현장 담당: "시식 메뉴 3종이면 한 번에 40인분이 한계예요. 신청이 늘면 회차를 나눠야 합니다."'
          ],
          choices: [
            mk('2회차로 나눠 동선 다시', [-8, 2, 10], {
              flag: 'venueTwoRoundsD2', cost: 60,
              resultTitle: '2회차 확정',
              result: '1회차 14시, 2회차 16시. 동선을 다시 그렸다.\n신청이 늘어도 버틸 수 있다. 오늘 할 일은 하나 늘었다.'
            }),
            mk('메뉴를 2종으로 줄여 한 번에', [2, 0, 2], {
              flag: 'venueTwoMenusD2', cost: 30,
              resultTitle: '메뉴를 줄였다',
              result: '대표 메뉴 2종만. 주방 부담이 확 줄었다.\n다만 세 번째 메뉴를 기대한 예비 점주는 아쉬울 것이다.'
            }),
            mk('박 대리에게 답사 결과를 넘긴다', [2, 6, -2], {
              flag: 'venueToParkD2', cost: 25, crew: { park: 5 },
              resultTitle: '현장은 박 대리',
              result: '사진과 도면을 박 대리에게 넘겼다. "결정은 박 대리가 해요."\n박 대리가 "내일 아침까지 정리해 두겠습니다"라고 답했다.'
            })
          ]
        },
        /* 3일차 — 리허설 동선 점검 */
        {
          npc: 'park',
          speaker: '외근 · 시식회장',
          lines: [
            '시식회장. 박 대리가 테이프로 바닥에 동선을 그리고 있다.',
            '박 대리: "상담 테이블 앞이 좁습니다. 대기 줄이 시식 줄이랑 겹쳐요."'
          ],
          variants: [
            {
              when: function (s) { return !!F(s).venueTwoRoundsD2 || !!F(s).venueToParkD2; },
              lines: [
                '시식회장. 어제 답사 덕분에 바닥 테이프가 이미 다 붙어 있다.',
                '박 대리: "어제 본 대로 그렸습니다. 상담 테이블만 한 칸 옮기면 됩니다."',
                '한 칸. 어제의 30분이 오늘 세 시간을 아꼈다.'
              ]
            }
          ],
          choices: [
            mk('직접 줄 서 보며 동선을 바꾼다', [-8, 0, 8], {
              flag: 'venueWalkD3', cost: 60, work: 'venueCheck', progress: 55,
              resultTitle: '예비 점주의 동선',
              result: '입구부터 상담 테이블까지 직접 걸었다. 겹치는 곳 두 군데를 바꿨다.\n발이 아프다. 동선은 확실해졌다.'
            }),
            mk('박 대리 안을 듣고 그대로 승인', [2, 8, 0], {
              flag: 'venueTrustParkD3', cost: 30, work: 'venueCheck', progress: 50, crew: { park: 8 },
              resultTitle: '현장 사람의 안',
              result: '"박 대리 안대로 가요. 문제 생기면 그때 같이 봐요."\n박 대리가 테이프를 다시 들었다. 손이 빨라졌다.'
            }),
            mk('사진만 찍어 보고서에 넣는다', [2, -2, 4], {
              flag: 'venuePhotoD3', cost: 20, work: 'venueCheck', progress: 15,
              resultTitle: '보고서용 사진',
              result: '1장 보고에 넣을 현장 사진 석 장을 건졌다.\n동선 문제는 그대로다. 박 대리가 조용히 테이프를 감았다.'
            })
          ]
        }
      ]
    }
  };

  /* ==========================================================================
   * 행동 기반 엔딩 — 엔진이 soloHero 뒤, execAce 앞에 끼워 넣는다
   * ========================================================================*/
  const ENDINGS_EXTRA = [
    {
      id: 'overtimeSwamp',
      emoji: '🌙',
      title: '야근의 늪에 빠진 팀장',
      color: '#6c7bd9',
      condition: function (s) { return (C(s).overtimeMin || 0) >= 120; },
      lines: [
        '밤 9시의 엘리베이터는 조용하다. 사흘 동안 이 시간대를 세 번 봤다.',
        '퇴근 후의 시간은 일을 끝내 주지 않았다. 내일의 나에게서 빌려 왔을 뿐이다.',
        '사무실 불을 끄는 사람이 매일 나라는 걸, 팀원들도 알고 있다.'
      ],
      tip: '야근은 업무 보드의 마감을 지켜 주지만, 다음 날의 멘탈을 먼저 쓴다. 오후 3시에 맡길 일을 고르는 게 밤 9시를 막는다.'
    },
    {
      id: 'perfectClose',
      emoji: '✅',
      title: '단 하나도 놓치지 않은 마감',
      color: '#2ec4b6',
      condition: function (s) {
        const c = C(s);
        return (c.tasksMissed || 0) === 0 && (c.tasksDone || 0) >= 7 && (c.overtimeMin || 0) < 120;
      },
      lines: [
        '사흘 동안 업무 보드의 줄이 하나도 빨갛게 변하지 않았다.',
        '모든 걸 내가 한 건 아니다. 누구에게 맡기고, 언제 직접 하고, 어디는 버릴지 매시간 골랐다.',
        '부대표가 보드를 보고 한 말은 하나였다. "다음 주도 이렇게."'
      ],
      tip: '완벽한 마감은 손이 빠른 게 아니라 순서를 아는 것이다. 다만 다음 주도 이렇게 하려면 사람이 버텨야 한다.'
    },
    {
      id: 'delegationMaster',
      emoji: '🧩',
      title: '위임의 달인',
      color: '#f4a261',
      condition: function (s) { return (C(s).delegated || 0) >= 5 && s.team >= 60; },
      lines: [
        '엘리베이터 안. 단톡방에 셋이 각자 끝낸 일을 한 줄씩 올린다.',
        '사흘 동안 다섯 번 넘게 일을 넘겼다. 처음엔 불안했고, 두 번은 틀렸고, 그 다음엔 내가 안 해도 됐다.',
        '맡긴다는 건 일을 버리는 게 아니라, 기준과 함께 사람에게 거는 일이었다.'
      ],
      tip: '위임은 첫날 가장 비싸고 사흘째 가장 싸다. 기준 세 줄과 코칭 30분이 그 차이를 만든다.'
    },
    {
      id: 'fieldLead',
      emoji: '🚶',
      title: '현장파 팀장',
      color: '#e76f51',
      condition: function (s) { return (C(s).outside || 0) >= 3; },
      lines: [
        '엘리베이터 버튼을 누르는 손에 인쇄소 잉크가 묻어 있다.',
        '사흘 동안 매장, 인쇄소, 행사장을 돌았다. 점주 얼굴도, 게시대 규격도, 주방 크기도 이제 안다.',
        '대신 사무실 자리엔 메모가 쌓였다. "팀장님 언제 들어오세요?"'
      ],
      tip: '현장을 아는 팀장은 틀린 숫자를 덜 믿는다. 다만 내가 밖에 있는 동안 팀이 기다리는 시간도 비용이다.'
    }
  ];

  /* ==========================================================================
   * 「내 썰로 하루」 기본 하루
   * ========================================================================*/
  const CUSTOM_DAY = {
    intro: '썰의 하루 09:00 — 보드엔 두 줄. 나머지는 그 일이 데려온다.',
    tasks: [
      { id: 'urgent', title: '오늘 급한 일', deadline: 720, work: 100, owner: 'me', rate: 0.4,
        onDone: [1, 0, 3], onMiss: [-2, 0, -4], doneFlag: 'urgentDone', missFlag: 'urgentMissed',
        note: '정오까지. 맡기면 빠르고 확인은 따로' },
      { id: 'report', title: '보고 자료', deadline: 1020, work: 100, owner: 'me', rate: 0.22,
        onDone: [1, 1, 4], onMiss: [-3, 0, -5], doneFlag: 'reportDone', missFlag: 'reportMissed',
        note: '17시. 숫자는 직접 보는 게 안전하다' }
    ],
    beats: {
      myDesk:  { from: 540, until: 630 },
      teamA:   { from: 600, until: 780 },
      pantry:  { from: 690, until: 810 },
      meeting: { at: 840, grace: 30 },
      teamB:   { from: 960, until: 1065 }
    },
    missed: {
      myDesk:  { effects: [-2, -2, 0], text: '아침 정리를 건너뛰었다. 하루가 남의 순서로 흘렀다.' },
      teamA:   { effects: [0, -3, 0], crew: { lee: -6 }, text: '이 주임은 혼자 판단했다.' },
      pantry:  { effects: [-1, -3, 0], crew: { kim: -6 }, text: '탕비실의 5분을 놓쳤다.' },
      meeting: { effects: [-1, 0, -7], text: '회의는 나 없이 결론이 났다.' },
      teamB:   { effects: [0, -3, -2], crew: { park: -6 }, text: '박 대리는 혼자 처리했다.' }
    },
    pings: [
      { at: 600, icon: '💬', from: '팀원', text: '팀장님, 그 건 오늘 중으로 보시나요?' },
      { at: 800, icon: '✉️', from: '윗선', text: '오후 회의 전에 한 줄 요약 부탁해요.' },
      { at: 990, icon: '💬', from: '거래처', text: '오늘 6시 전에 회신 주실 수 있을까요?' }
    ],
    outside: ['store', 'printer']
  };

  return {
    ZONE_ACTIONS: ZONE_ACTIONS,
    DAYS: [D1, D2, D3],
    OUTSIDE: OUTSIDE,
    ENDINGS_EXTRA: ENDINGS_EXTRA,
    CUSTOM_DAY: CUSTOM_DAY
  };
})();
