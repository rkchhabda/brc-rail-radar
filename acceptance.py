"""Run with python acceptance.py URL and Playwright Chromium installed."""
import datetime
import os
import sys
from playwright.sync_api import sync_playwright

measure = """() => {
  const rect = el => el.getBoundingClientRect()
  const labels = [...document.querySelectorAll('#traffic .lab rect')].map(rect)
  const map=rect(document.querySelector('#map')), panel=rect(document.querySelector('#right-panel'))
  const hits=(a,b)=>a.left<b.right && a.right>b.left && a.top<b.bottom && a.bottom>b.top
  const overlap=labels.filter((a,i)=>labels.slice(i+1).some(b=>hits(a,b))).length
  const clipped=labels.filter(a=>a.left<map.left||a.right>map.right||a.top<map.top||a.bottom>map.bottom||hits(a,panel)).length
  const totals=[...document.querySelectorAll('#status-table tbody tr')].map(tr=>[...tr.cells].slice(1).map(td=>Number(td.textContent)))
  return [labels.length,overlap,clipped,totals.length===5 && totals.every(t=>t[0]===t.slice(1).reduce((a,b)=>a+b,0)) && totals[4][0]===labels.length]
}"""

def check(url):
    with sync_playwright() as pw:
        proxy = os.getenv('ACCEPT_PROXY')
        browser = pw.chromium.launch(executable_path=os.getenv('ACCEPT_BROWSER'),
            proxy={'server':proxy} if proxy else None)
        p=browser.new_page(viewport={'width':1366,'height':768},ignore_https_errors=bool(proxy))
        p.set_default_timeout(9000)
        errors, requests, failures = [], [], []
        p.on('pageerror',lambda e:errors.append(str(e)))
        def offline(route):
            requests.append(route.request.url)
            route.abort()
        p.route('**/api/v1/**',offline)
        p.clock.set_fixed_time(datetime.datetime.fromisoformat('2026-12-18T07:19:00+05:30'))
        p.goto(url,timeout=60000)
        p.wait_for_selector('#traffic .lab')
        p.select_option('#speed-label','scheduled')
        count=0
        for width,height in [(1366,768),(1920,1080),(3840,2160)]:
            p.set_viewport_size(dict(width=width,height=height))
            for left,right in [(False,False),(True,False),(True,True),(False,True)]:
                for button,el,cls,desired in [('side-toggle','body','sidebar-collapsed',left),('right-panel-toggle','#right-panel','collapsed',right)]:
                    if p.locator(el).evaluate('(el,c)=>el.classList.contains(c)',cls)!=desired:
                        p.click('#'+button)
                p.wait_for_timeout(370)
                for mode in ['geo','schematic']:
                    p.select_option('#mode',mode,force=True)
                    for label in ['compact','delay','timing']:
                        p.select_option('#label-mode',label,force=True)
                        p.wait_for_timeout(150)
                        n,over,cut,ok=p.evaluate(measure)
                        count+=1
                        if not n or over or cut or not ok:
                            failures.append((width,left,right,mode,label,n,over,cut,ok))
        print('Layouts',count,'failures',len(failures),'examples',failures[:3],flush=True)
        assert not requests and not errors,(requests,errors)
        assert not failures
        p.click('#right-panel-toggle')
        p.wait_for_timeout(400)
        p.select_option('#speed-label','')
        for board in range(1,5):
            p.select_option('#section','group-'+str(board))
            p.wait_for_timeout(300)
            assert p.locator('#pins g').count()>0
            assert p.evaluate(measure)[3]
        p.select_option('#section','')
        p.fill('#stationq','BRC')
        p.locator('#info a[data-tr]').first.click()
        assert p.input_value('#trainq')
        p.locator('#info a[data-st="BRC"]').first.click()
        assert p.input_value('#stationq')=='BRC'
        p.locator('#info a[data-tr]').first.click()
        assert not requests
        p.click('[data-live=check]')
        p.wait_for_selector('#info .live-err')
        assert len(requests)==1 and p.locator('#traffic .lab').count()==29
        p.select_option('#movement-mode','historical')
        p.click('#open-supervisor')
        assert not p.locator('[data-query]').count()
        p.click('#su-close')
        p.goto(url+('&' if '?' in url else '?')+'view=wall',timeout=60000)
        p.wait_for_selector('#traffic .lab')
        p.wait_for_timeout(2500)
        assert len(requests)==1 and not errors,(requests,errors)
        print('Boards, navigation, network failure, replay and wall startup passed')
        browser.close()

if __name__=='__main__':
    check(sys.argv[1])
