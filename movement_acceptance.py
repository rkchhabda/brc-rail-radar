"""Exercise the template and the local CSV import with synthetic observations."""
from playwright.sync_api import sync_playwright
import sys,os,datetime
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv('ACCEPT_BROWSER'))
    p=browser.new_page(viewport={'width':1366,'height':768})
    errors=[]
    p.on('pageerror',lambda e:errors.append(str(e)))
    p.on('request',lambda r:errors.append(r.url) if not r.url.startswith(sys.argv[1]) else None)
    p.set_default_timeout(7000)
    p.clock.set_fixed_time(datetime.datetime.fromisoformat('2026-12-18T17:12:00+05:30'))
    p.add_init_script("""window.showOpenFilePicker=async()=>[{getFile:async()=>new File([window.csv],'movement.csv')}]""")
    p.goto(sys.argv[1]+'/?view=boards')
    with p.expect_download() as download:
        p.get_by_text('CSV template',exact=True).click()
    t=download.value.path().read_text()
    assert '79439,2026-12-18,BRC,DEP,2026-12-18 16:55:00,' in t
    t=t.replace('79439,2026-12-18,BRC,DEP,2026-12-18 16:55:00,','79439,2026-12-18,BRC,DEP,2026-12-18 16:55:00,2026-12-18 16:58')
    t=t.replace('79439,2026-12-18,BJW,ARR,2026-12-18 17:09:00,','79439,2026-12-18,BJW,ARR,2026-12-18 17:09:00,2026-12-18 17:10')
    p.evaluate('text=>window.csv=text',t+'unknown,row\n')
    p.click('#su-feed')
    p.wait_for_function("()=>document.body.innerText.includes('Regained 2')")
    print(p.inner_text('#su-state'))
    assert '2 events' in p.inner_text('#su-state')
    p.locator('summary').first.click()
    assert 'Expected six columns' in p.inner_text('#supervisor')
    assert not p.locator('[data-query]').count()
    p.click('#su-feed')
    assert not errors,errors
    assert 'Regained 2' not in p.inner_text('#su-body')
    print('Template, synthetic CSV, rejection and disconnect passed')
    browser.close()
