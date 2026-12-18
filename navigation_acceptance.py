"""Playwright navigation audit. No provider traffic is allowed through."""
import datetime, os, sys
from playwright.sync_api import sync_playwright

url=sys.argv[1].rstrip('/')+'/'
with sync_playwright() as pw:
    proxy=os.getenv('ACCEPT_PROXY')
    b=pw.chromium.launch(executable_path=os.getenv('ACCEPT_BROWSER'),proxy={'server':proxy} if proxy else None)
    p=b.new_page(viewport={'width':1366,'height':768},ignore_https_errors=bool(proxy))
    p.set_default_timeout(7000)
    errors=[]
    p.on('pageerror',lambda e:errors.append(str(e)))
    p.on('response',lambda r:errors.append(r.url) if r.status>=400 else None)
    def api(route):
        if '/delays?' not in route.request.url:
            errors.append(route.request.url)
            return route.abort()
        number=route.request.url.split('/')[-2]
        route.fulfill(json={'train_info':{'train_number':number},'history_by_station':{c:[{'date':'2026-12-17','delay_min':11}] for c in ['GDA','BRC']}},headers={'access-control-allow-origin':'*'})
    p.route('**/api/v1/**',api)
    p.clock.set_fixed_time(datetime.datetime.fromisoformat('2026-12-18T07:19:00+05:30'))
    p.goto(url,timeout=60000)
    p.wait_for_selector('#traffic .lab')
    assert p.locator('#open-four').evaluate('e=>{const r=e.getBoundingClientRect();return e.contains(document.elementFromPoint(r.right-12,r.top+10))}')
    p.select_option('#section','group-1')
    p.click('#open-four')
    p.locator('[data-panel="group-4"] [data-sel]').filter(has_text='12996').click()
    assert p.input_value('#trainq')=='12996' and p.input_value('#section')==''
    assert 'Running GDA' in p.inner_text('#info')
    for name in ['mode','movement-mode','section','direction','category','punctuality','colour-mode','label-mode','speed-label','speed']:
        initial=p.input_value('#'+name)
        for value in p.locator('#'+name+' option').evaluate_all('els=>els.map(e=>e.value)'):
            p.select_option('#'+name,value)
            assert p.input_value('#'+name)==value,name
        p.select_option('#'+name,initial)
        p.click('#live')
    for button in ['zin','zout','zfit','pause','pause','live','full','full','side-toggle','side-toggle','right-panel-toggle','right-panel-toggle']:
        p.click('#'+button)
    p.wait_for_timeout(400)
    for row in range(1,6):
        for cell in range(1,8):
            button=p.locator(f'#status-table tbody tr:nth-child({row}) td:nth-child({cell}) button')
            section=button.get_attribute('data-section')
            status=button.get_attribute('data-status') or ''
            button.click()
            assert p.input_value('#section')==section and p.input_value('#punctuality')==status
    p.click('#status-table .division-total button')
    p.click('#open-board')
    for hub in ['BRC','BH','ANND','GDA']:
        p.click('[data-hub='+hub+']')
        for hrs in ['1','3','6']:
            p.select_option('#hub-hours',hrs)
            for kind in ['arr','pass','dep','']:
                p.select_option('#hub-type',kind)
                assert p.locator('#hub-tabs [aria-pressed=true]').get_attribute('data-hub')==hub and p.locator('#hub-rows tr').count()
    p.click('#hub-close')
    p.click('#open-perf')
    for basis in ['observed','schedule']:
        p.select_option('#pbasis',basis)
        for key in ['group-1','group-2','group-3','group-4','other','']:
            p.click('[data-pgroup="'+key+'"]')
            assert p.input_value('#pgroup')==key
    p.locator('[data-htrain]').first.click()
    p.click('#phistory')
    p.wait_for_selector('#hstation')
    for code in ['GDA','BRC']:
        p.select_option('#hstation',code)
        assert code in p.inner_text('#history')
    p.locator('[data-openrun]').first.click()
    p.click('#open-supervisor')
    for tab in ['group-1','group-2','group-3','group-4','','four']:
        p.click('#su-tabs [data-board="'+tab+'"]')
        assert p.locator('#su-tabs [aria-pressed=true]').get_attribute('data-board')==tab
    for button in ['su-full','su-full','su-changes','su-changes','su-close']:
        p.click('#'+button)
    p.keyboard.press('Escape')
    for key in ['station=BRC','train=12996']:
        p.goto(url+'#'+key,timeout=60000)
        assert key.split('=')[1] in p.inner_text('#info')
    for value in ['-1','1']:
        p.click('[data-live-day="'+value+'"]')
    p.keyboard.press('Escape')
    p.click('#status-table .division-total button')
    result=p.evaluate("""()=>{
      let links=0,counts=[]
      for(const [list,input,type] of [['stationlist','stationq','train'],['trainlist','trainq','station']]){
        const values=[...document.getElementById(list).options].map(o=>o.value)
        const targets=new Set([...document.getElementById(type+'list').options].map(o=>o.value))
        const field=document.getElementById(input)
        for(const key of values){
          field.value=key;field.dispatchEvent(new Event('input'))
          if(!document.getElementById('info').textContent.includes(key)) throw Error(key)
          for(const a of document.querySelectorAll('#info a')){
            links++
            if(!targets.has(new URLSearchParams(a.hash.slice(1)).get(type))) throw Error(a.href)
          }
        }
        counts.push(values.length)
      }
      return {counts,links}
    }""")
    print(result)
    p.emulate_media(reduced_motion='reduce')
    p.click('#open-four')
    assert p.evaluate('document.getAnimations().length')==0
    p.click('#su-close')
    p.set_viewport_size({'width':390,'height':844})
    p.click('#open-four')
    assert p.evaluate("()=>[...document.querySelectorAll('.board-panel')].every(e=>e.scrollWidth<=e.clientWidth+1)")
    p.click('#su-close')
    assert not errors,errors[:5]
    print('Navigation, station tabs, history, supervisor, search targets and reduced motion passed')
    b.close()
