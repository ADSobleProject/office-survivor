#!/usr/bin/env python3
"""오피스 서바이버 v6 — Gemini 모델 자동 탐색·폴백 헤드리스(Chromium) 검증.

실행:
  # 로컬(docs/) 미리보기 서버
  python3 -m http.server 8811 --directory docs &
  python3 tests/gemini-fallback-test.py

  # 라이브(GitHub Pages) 검증
  python3 tests/gemini-fallback-test.py 'https://adsobleproject.github.io/office-survivor/?v=6'

Gemini 호출은 page.route로 가로채 실제 키 없이 다음을 재현한다.
  - gemini-2.5-flash:generateContent → 404 (사용자가 겪은 오류)
  - GET /v1beta/models → 그 키에서 쓸 수 있는 모델 목록
  - gemini-2.0-flash:generateContent → 200 (하루 JSON / 사진 판정 / ping)
"""
import json
import sys
import urllib.parse

from playwright.sync_api import sync_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8811/index.html?v=6'
KEY1 = 'AIzaSyTESTKEY_one_1234567890abcdefgh'
KEY2 = 'AIzaSyTESTKEY_two_zyxwvu9876543210hgf'
KEY_STORE = 'office-survivor.geminiKey'
MODEL_STORE = 'office-survivor.geminiModel'

RESULTS = []


def check(name, cond, detail=''):
    RESULTS.append((name, bool(cond), detail))
    print(('  PASS  ' if cond else '  FAIL  ') + name + ('' if cond else '  → ' + str(detail)))


def choice(label, m, t, r, **extra):
    d = {'label': label, 'effects': {'mental': m, 'team': t, 'trust': r},
         'resultTitle': '결과', 'result': '한 줄\n두 줄'}
    d.update(extra)
    return d


def make_day():
    zones = {
        'myDesk': {'speaker': '09:02 · 내 자리', 'lines': ['메신저 42개가 쌓여 있다.', '우선순위부터 정하자.'],
                   'choices': [choice('정리부터 한다', -3, 2, 1), choice('팀에 나눈다', 0, 6, -2),
                               choice('혼자 다 떠안는다', -8, 0, 2)]},
        'teamA': {'speaker': '10:31 · 팀원 자리 A', 'lines': ['기준을 주고 맡길까.'],
                  'choices': [choice('기준을 준다', -2, 7, 1), choice('내가 고친다', -6, -2, 2),
                              choice('같이 한다', 2, 4, 0)]},
        'pantry': {'speaker': '12:10 · 탕비실', 'lines': ['5분의 여유.'],
                   'choices': [choice('물만 마신다', 2, 0, 0),
                               choice('컵 사진 인증', 20, 2, 0, photo=True, buff='caffeine'),
                               choice('팀원 커피를 챙긴다', 4, 5, 0)]},
        'meeting': {'speaker': '14:03 · 회의실', 'lines': ['수치 압박이 들어온다.'],
                    'choices': [choice('1장으로 보고', -4, 1, 6), choice('숫자를 다시 깐다', -2, 0, 7),
                                choice('카페인 방어막', 6, 2, 3, req='caffeine')]},
        'teamB': {'speaker': '16:42 · 복도', 'lines': ['현장 변수가 터졌다.'],
                  'choices': [choice('일정을 다시 짠다', -5, 3, 2), choice('내가 밤을 샌다', -9, 1, 1),
                              choice('팀원과 나눈다', 1, 6, -1)]},
    }
    return {'title': '폴백 검증의 하루', 'subtitle': '모델 자동 선택', 'keywords': ['폴백', '404'],
            'zones': zones, 'elevator': {'speaker': '18:30 · 엘리베이터 앞', 'lines': ['오늘도 살아남았다.']}}


def model_list(good=True):
    models = [
        {'name': 'models/text-embedding-004', 'supportedGenerationMethods': ['embedContent']},
        {'name': 'models/gemini-1.5-flash', 'supportedGenerationMethods': ['generateContent', 'countTokens']},
        {'name': 'models/gemini-2.0-flash-lite', 'supportedGenerationMethods': ['generateContent', 'countTokens']},
        {'name': 'models/gemini-2.5-pro-preview-06-05', 'supportedGenerationMethods': ['generateContent', 'countTokens']},
    ]
    if good:
        models.append({'name': 'models/gemini-2.0-flash',
                       'supportedGenerationMethods': ['generateContent', 'countTokens', 'batchGenerateContent']})
    return {'models': models}


class Recorder:
    def __init__(self):
        self.items = []

    def add(self, kind, model=None, status=None):
        self.items.append({'kind': kind, 'model': model, 'status': status})

    def clear(self):
        self.items.clear()

    def view(self):
        return [(i['kind'], i['model'], i['status']) for i in self.items]


def route_handler(cfg, rec):
    def handle(route, request):
        url = request.url
        path = urllib.parse.urlparse(url).path
        method = request.method
        if method == 'GET' and path.endswith('/models'):
            rec.add('list', None, 200)
            route.fulfill(status=200, content_type='application/json',
                          body=json.dumps(model_list(cfg['mode'] != 'all404')))
            return
        if ':generateContent' in path:
            model = path.split('/models/')[1].split(':')[0]
            ok = cfg['mode'] == 'ok' or (cfg['mode'] != 'all404' and model == 'gemini-2.0-flash')
            rec.add('gen', model, 200 if ok else 404)
            if not ok:
                route.fulfill(status=404, content_type='application/json', body=json.dumps({
                    'error': {'code': 404, 'status': 'NOT_FOUND',
                              'message': 'models/%s is not found for API version v1beta, '
                                         'or is not supported for generateContent.' % model}}))
                return
            body = request.post_data or ''
            if '"inlineData"' in body:
                payload = {'candidates': [{'content': {'parts': [{'text': json.dumps(
                    {'pass': True, 'comment': '컵 인증 확인! 카페인 방어막 전개'}, ensure_ascii=False)}]},
                    'finishReason': 'STOP'}]}
            elif 'ping' in body:
                payload = {'candidates': [{'content': {'parts': [{'text': 'OK'}]}, 'finishReason': 'STOP'}]}
            else:
                payload = {'candidates': [{'content': {'parts': [{'text': json.dumps(make_day(), ensure_ascii=False)}]},
                                           'finishReason': 'STOP'}]}
            route.fulfill(status=200, content_type='application/json', body=json.dumps(payload,
                                                                                      ensure_ascii=False))
            return
        route.continue_()

    return handle


def new_page(browser, mode='fallback'):
    ctx = browser.new_context(service_workers='block', viewport={'width': 900, 'height': 900})
    rec = Recorder()
    cfg = {'mode': mode}
    errors = {'pageerror': [], 'console': []}
    ctx.route('**://generativelanguage.googleapis.com/**', route_handler(cfg, rec))
    page = ctx.new_page()
    page.on('pageerror', lambda e: errors['pageerror'].append(str(e)))
    page.on('console', lambda m: errors['console'].append(m.text) if m.type == 'error' else None)
    page.goto(URL, wait_until='load')
    page.wait_for_function('window.__officeGame && window.__officeGame.gemini')
    return ctx, page, rec, errors


def set_key(page, key):
    page.evaluate("k => localStorage.setItem(%s, k)" % json.dumps(KEY_STORE), key)


def main():
    with sync_playwright() as p:
        browser = p.chromium.launch()
        print('\n== 검증 대상: %s ==' % URL)

        # ---------------------------------------------------------------- S0
        print('\n[S0] 정상(첫 모델 200) — 요청 1건, 콘솔 에러 0건')
        ctx0, page0, rec0, err0 = new_page(browser, 'ok')
        page0.evaluate('localStorage.clear()')
        set_key(page0, KEY1)
        r0 = page0.evaluate("async () => await window.__officeGame.gemini.generateDay('평범한 하루 썰')")
        check('정상 모델로 성공', r0.get('ok') is True and r0.get('model') == 'gemini-2.5-flash', r0)
        check('요청 1건 (ListModels 없음)', rec0.view() == [('gen', 'gemini-2.5-flash', 200)], rec0.view())
        check('JS pageerror 0건', len(err0['pageerror']) == 0, err0['pageerror'])
        check('콘솔 에러 0건', len(err0['console']) == 0, err0['console'])
        ctx0.close()

        # ---------------------------------------------------------------- S1
        print('\n[S1] 첫 모델 404 → ListModels → 사용 가능 모델로 자동 재시도 + 모델명 캐시')
        ctx, page, rec, errors = new_page(browser, 'fallback')
        page.evaluate('localStorage.clear()')
        set_key(page, KEY1)
        r = page.evaluate("async () => await window.__officeGame.gemini.generateDay('오늘도 무한 수정 지시가 쏟아졌다.')")
        check('generateDay 성공', r.get('ok') is True, r)
        check('성공 모델 = gemini-2.0-flash', r.get('model') == 'gemini-2.0-flash', r.get('model'))
        check('AI 하루 제목 반영', (r.get('data') or {}).get('title') == '폴백 검증의 하루', (r.get('data') or {}).get('title'))
        seq = rec.view()
        check('호출 순서 = 2.5-flash(404) → ListModels → 2.0-flash(200)', seq == [
            ('gen', 'gemini-2.5-flash', 404), ('list', None, 200), ('gen', 'gemini-2.0-flash', 200)], seq)
        cache_raw = page.evaluate("localStorage.getItem(%s)" % json.dumps(MODEL_STORE))
        cache = json.loads(cache_raw) if cache_raw else {}
        check('성공 모델 localStorage 캐시', cache.get('model') == 'gemini-2.0-flash' and bool(cache.get('stamp')), cache_raw)

        # ---------------------------------------------------------------- S2
        print('\n[S2] 두 번째 호출은 캐시된 모델로 한 번에 성공 (ListModels·404 시도 없음)')
        rec.clear()
        r2 = page.evaluate("async () => await window.__officeGame.gemini.generateDay('두 번째 썰')")
        check('두 번째 호출 성공', r2.get('ok') is True, r2)
        check('두 번째 호출 요청 1건', rec.view() == [('gen', 'gemini-2.0-flash', 200)], rec.view())

        # ---------------------------------------------------------------- S3
        print('\n[S3] 사진 인증도 같은 폴백 체인 사용')
        rec.clear()
        r3 = page.evaluate("async () => await window.__officeGame.gemini.verifyPhoto('AAAA', 'image/jpeg', '지금 손에 든 컵')")
        check('verifyPhoto 성공', r3.get('ok') is True, r3)
        check('사진 판정 pass=true', (r3.get('data') or {}).get('pass') is True, r3.get('data'))
        check('캐시 모델로 1건 호출', rec.view() == [('gen', 'gemini-2.0-flash', 200)], rec.view())
        ctx.close()

        # ---------------------------------------------------------------- S4
        print('\n[S4] 키 저장 UI → 연결 확인(probe) → 상태 표시에 실제 모델명')
        ctx, page, rec, errors = new_page(browser, 'fallback')
        page.evaluate('localStorage.clear()')
        page.click('#btn-intro-key')
        page.wait_for_selector('#key-modal:not(.hidden)')
        page.fill('#key-modal .key-input', KEY1)
        page.click('#key-modal [data-key-act="save"]')
        try:
            page.wait_for_function(
                "() => (document.querySelector('[data-key-status]')||{}).textContent"
                " && document.querySelector('[data-key-status]').textContent.includes('gemini-2.0-flash')",
                timeout=20000)
            ok_status = True
        except Exception as e:  # noqa: BLE001
            ok_status = False
            print('    wait 실패:', e)
        status_txt = page.eval_on_selector('#key-modal [data-key-status]', 'el => el.textContent')
        note_txt = page.eval_on_selector('#key-modal [data-key-note]', 'el => el.textContent')
        check('키 상태에 실제 연결 모델 표시', ok_status and 'gemini-2.0-flash' in status_txt, status_txt)
        check('키 노트에 연결됨 표시', '연결됨' in note_txt and 'gemini-2.0-flash' in note_txt, note_txt)
        check('probe 요청 순서 = 2.5-flash(404) → ListModels → 2.0-flash(200)', rec.view() == [
            ('gen', 'gemini-2.5-flash', 404), ('list', None, 200), ('gen', 'gemini-2.0-flash', 200)], rec.view())

        # ---------------------------------------------------------------- S5
        print('\n[S5] 키를 바꾸면 캐시된 모델명 초기화')
        page.evaluate("k => window.__officeGame.gemini.save(k)", KEY2)
        cache_raw = page.evaluate("localStorage.getItem(%s)" % json.dumps(MODEL_STORE))
        check('다른 키 저장 시 모델 캐시 삭제', cache_raw is None, cache_raw)
        page.evaluate("k => window.__officeGame.gemini.save(k)", KEY1)
        page.evaluate("() => window.__officeGame.gemini.probe()")
        cache_raw2 = page.evaluate("localStorage.getItem(%s)" % json.dumps(MODEL_STORE))
        check('같은 키로 다시 연결하면 재캐시', cache_raw2 is not None and json.loads(cache_raw2).get('model') == 'gemini-2.0-flash', cache_raw2)
        page.click('#key-modal #btn-key-close')
        page.wait_for_selector('#key-modal', state='hidden')

        # ---------------------------------------------------------------- S6
        print('\n[S6] 썰 모달에서 하루 만들기 — 캐시 모델로 1회 호출, 게임 시작')
        page.click('#btn-start')
        page.wait_for_function("() => window.__officeGame.snapshot().phase === 'explore'")
        rec.clear()
        page.click('#btn-story')
        page.fill('#story-text', '금요일 5시에 팀장님이 처음부터 다시 잡자고 했다. 메신저엔 42개가 쌓였다.')
        page.click('#btn-story-build')
        try:
            page.wait_for_function(
                "() => (document.getElementById('toast')||{}).textContent.includes('폴백 검증의 하루')", timeout=20000)
            ok_toast = True
        except Exception as e:  # noqa: BLE001
            ok_toast = False
            print('    wait 실패:', e)
        toast_txt = page.eval_on_selector('#toast', 'el => el.textContent')
        snap = page.evaluate('() => window.__officeGame.snapshot()')
        check('AI 하루 토스트 표시', ok_toast, toast_txt)
        check('토스트에 실제 모델명', '2.0-flash' in toast_txt and 'Gemini AI' in toast_txt, toast_txt)
        check('게임에 AI 하루 반영', snap.get('dayTitle') == '폴백 검증의 하루', snap.get('dayTitle'))
        check('캐시 덕분에 요청 1건', rec.view() == [('gen', 'gemini-2.0-flash', 200)], rec.view())
        page.screenshot(path='/tmp/office-v6-fallback.png')
        ctx.close()

        # ---------------------------------------------------------------- S7
        print('\n[S7] 모든 모델이 404면 조용한 오류 + 자체 썰 엔진으로 계속 플레이')
        ctx, page, rec, errors = new_page(browser, 'all404')
        page.evaluate('localStorage.clear()')
        set_key(page, KEY1)
        r7 = page.evaluate("async () => await window.__officeGame.gemini.generateDay('세 번째 썰')")
        check('generateDay 실패 보고', r7.get('ok') is False, r7)
        check('실패 메시지에 시도 모델 수', '시도한 모델' in str(r7.get('error')), r7.get('error'))
        candidates = {'gemini-2.5-flash', 'gemini-2.0-flash', 'gemini-2.5-flash-lite',
                      'gemini-2.0-flash-lite', 'gemini-1.5-flash'}
        check('기본 후보 5개 모두 시도', candidates.issubset(set(r7.get('tried') or [])), r7.get('tried'))
        rec.clear()
        page.click('#btn-start')
        page.wait_for_function("() => window.__officeGame.snapshot().phase === 'explore'")
        page.click('#btn-story')
        page.fill('#story-text', '행사 전날인데 시식회 반응이 안 좋다는 연락을 받았다.')
        page.click('#btn-story-build')
        try:
            page.wait_for_function(
                "() => (document.getElementById('toast')||{}).textContent.includes('자체 조립 모드')", timeout=25000)
            ok_mock = True
        except Exception as e:  # noqa: BLE001
            ok_mock = False
            print('    wait 실패:', e)
        toast_txt = page.eval_on_selector('#toast', 'el => el.textContent')
        snap = page.evaluate('() => window.__officeGame.snapshot()')
        check('Gemini 전면 실패에도 자체 모드로 플레이', ok_mock and snap.get('phase') == 'explore', toast_txt)

        # ---------------------------------------------------------------- S8
        print('\n[S8] 키가 없으면 no-key (Mock 경로 유지)')
        page.evaluate("() => localStorage.removeItem('office-survivor.geminiKey')")
        r8 = page.evaluate("async () => await window.__officeGame.gemini.generateDay('키 없는 썰')")
        check('no-key 반환', r8.get('code') == 'no-key', r8)

        print('\n콘솔 error (참고):', errors['console'])
        print('pageerror:', errors['pageerror'])
        check('JS pageerror 0건', len(errors['pageerror']) == 0, errors['pageerror'])
        js_console = [m for m in errors['console']
                      if not m.startswith('Failed to load resource')]
        check('JS 콘솔 에러 0건 (의도한 404·/api 리소스 메시지 제외)', len(js_console) == 0, js_console)
        ctx.close()
        browser.close()

    failed = [n for n, ok, _ in RESULTS if not ok]
    print('\n== 결과: %d/%d 통과 ==' % (len(RESULTS) - len(failed), len(RESULTS)))
    if failed:
        print('실패:', failed)
        sys.exit(1)


if __name__ == '__main__':
    main()
