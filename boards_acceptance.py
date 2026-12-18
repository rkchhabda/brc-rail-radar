"""Run python boards_acceptance.py URL against the public dashboard with Playwright."""
import datetime
import os
import sys
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    proxy=os.getenv('ACCEPT_PROXY')
    browser=pw.chromium.launch(executable_path=os.getenv('ACCEPT_BROWSER'),
        proxy={'server':proxy} if proxy else None)
    p=browser.new_page(ignore_https_errors=bool(proxy))
    errors=[]
    requests=[]
    p.on('pageerror',lambda e:errors.append(str(e)))
    def mock(route):
        d=route.request.post_data_json
        requests.append(d['train_number'])
        at=int(datetime.datetime.fromisoformat('2026-12-18T16:39:00+05:30').timestamp()*1000)
        route.fulfill(json={'lastUpdateIsoDate':'2026-12-18T16:39:45+05:30',
            'train_number':'79439','start_date':d['date'],'days_schedule':[
            {'station_code':'VS','sch_departure_tm':at-720000,'actual_departure_tm':at,'delay_in_departure':12}]},
            headers={'access-control-allow-origin':'*'})
    p.route('**/api/v1/**',mock)
    def freeze(time):
        p.clock.set_fixed_time(datetime.datetime.fromisoformat('2026-12-18T'+time+':00+05:30'))
    freeze('07:19')
    p.set_default_timeout(9000)
    p.goto(sys.argv[1].rstrip('/')+'/?view=boards',timeout=60000)
    p.wait_for_selector('.board-run')
    for width,height in [(1366,768),(1920,1080),(3840,2160),(1280,720)]:
        p.set_viewport_size(dict(width=width,height=height))
        p.wait_for_timeout(400)
        assert p.locator('.board-panel').count()==4
        for direction in ('UP','DOWN'):
            assert p.locator(f'.board-panel [data-dir={direction}]').count()==4
        assert p.evaluate("""()=>[...document.querySelectorAll('.board-panel')].every(x=>
            x.scrollWidth===x.clientWidth && x.scrollHeight===x.clientHeight &&
            x.getBoundingClientRect().bottom<=innerHeight)""")
        assert p.evaluate("()=>new Set([...document.querySelectorAll('[data-sel]')].map(e=>e.dataset.sel)).size")==int(p.inner_text('#su-coverage').split()[0])
        print(width,p.inner_text('#su-coverage'))
    p.wait_for_function("()=>[...document.querySelectorAll('.board-scroll')].some(e=>e.scrollTop>0)",timeout=15000)
    p.uncheck('#su-cycle')
    p.select_option('#su-dir','UP')
    assert not p.locator('[data-dir=DOWN]').count()
    p.select_option('#su-dir','')
    p.select_option('#su-class','local')
    assert p.locator('.board-run').count()>0
    p.select_option('#su-class','')
    p.click('[data-focus=group-3]')
    assert p.locator('[data-board=group-3]').get_attribute('aria-pressed')=='true'
    p.click('[data-board=four]')
    p.click('#su-close')
    freeze('16:40')
    p.click('#open-four')
    assert not requests
    p.locator('[data-dir=UNASSIGNED] .board-run').filter(has_text='79439').first.locator('[data-query]').click()
    rows=p.locator('[data-dir=DOWN] .board-run').filter(has_text='79439')
    rows.first.wait_for()
    assert rows.count()==2 and rows.locator('.late').all_inner_texts()==['+12','+12']
    assert all(t in rows.first.inner_text() for t in ['VS dep','16:27','16:39'])
    assert requests==['79439'] and not errors,(requests,errors)
    rows.first.locator('[data-sel]').click()
    assert not p.locator('#supervisor').is_visible()
    print('Four boards, list cycling, filters, shared VS report and navigation passed')
    browser.close()
