"""Synthetic desktop checks on a local server. No actual provider requests."""
import datetime,os,sys
from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(__file__).parent
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv('ACCEPT_BROWSER'))
    p=browser.new_page(viewport={'width':1366,'height':768})
    errors=[]
    p.on('pageerror',lambda e:errors.append(str(e)))
    calls=[]
    def mock(route):
        calls.append(route.request.post_data_json)
        route.abort()
    p.route('**/api/v1/**',mock)
    p.route('**/api/snapshot',lambda r:r.fulfill(path=root/'docs/snapshot.json'))
    p.route('**/?view=boards',lambda r:r.fulfill(path=root/'app.html'))
    p.add_init_script("""window.showOpenFilePicker=async()=>[{getFile:async()=>{
       if(!window.record) throw Error('Missing file')
       return new File([JSON.stringify(window.record)],'reports.json')
    }}]
    """)
    at=lambda hhmm: int(datetime.datetime.fromisoformat('2026-12-18T'+hhmm+':00+05:30').timestamp()*1000)
    p.clock.set_fixed_time(datetime.datetime.fromisoformat('2026-12-18T17:12:00+05:30'))
    p.set_default_timeout(6000)
    p.goto(sys.argv[1]+'/?view=boards')
    p.wait_for_selector('.board-run')
    p.context.set_offline(True)
    p.wait_for_function("()=>document.getElementById('su-next').disabled")
    p.context.set_offline(False)
    p.wait_for_function("()=>!document.getElementById('su-next').disabled")
    assert not calls
    p.click('#su-next')
    p.wait_for_timeout(300)
    assert len(calls)==1
    t={'train_number':'79439','start_date':'2026-12-18','lastUpdateIsoDate':'2026-12-18T17:12:00+05:30','days_schedule':[
       {'station_code':'BRC','sch_departure_tm':at('16:55'),'actual_departure_tm':at('16:58')},
       {'station_code':'BJW','sch_arrival_tm':at('17:09'),'actual_arrival_tm':at('17:10')}]}
    p.evaluate('r=>window.record=r',{'trains':[t]})
    p.click('#su-feed')
    row=p.locator('.board-run').filter(has_text='79439').first
    p.wait_for_function("()=>document.body.innerText.includes('Regained 2')")
    print(row.inner_text())
    assert 'RT 0% (0/1)' in p.inner_text('#su-body')
    p.evaluate("window.record=null")
    p.wait_for_function("()=>document.getElementById('su-state').innerText.includes('invalid')",timeout=36000)
    assert 'invalid' in p.inner_text('#su-state') and 'Regained' not in row.inner_text()
    t['days_schedule'][1]['actual_arrival_tm']=at('17:09')
    p.evaluate("r=>window.record=r",{"trains":[t]})
    p.wait_for_function("()=>document.body.innerText.includes('RT 100% (1/1)')",timeout=36000)
    assert 'RT 100% (1/1)' in p.inner_text('#su-body')
    p.click('#su-feed')
    assert len(calls)==1 and not errors,(calls,errors)
    print('Offline/online, priority click, local report recovery and RT passed')
    browser.close()
