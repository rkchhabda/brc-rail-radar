"""Exercise all 1,441 minute boundaries in one simulated IST day, not a real-time soak."""
import os, sys
from playwright.sync_api import sync_playwright
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv('ACCEPT_BROWSER'))
    page=browser.new_page(viewport={'width':1366,'height':768})
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    def block(route):
        errors.append('unexpected provider request')
        route.abort()
    page.route('**/api/v1/**',block)
    page.add_init_script("window.start=Date.parse('2026-12-18T12:00:00+05:30');window.minute=0;Date.now=()=>window.start+window.minute*60000")
    page.goto(sys.argv[1].rstrip('/')+'/?view=boards')
    page.wait_for_selector('.board-run')
    print(page.evaluate("""() => {
      let peak=0, changes=0
      const dir=document.getElementById('su-dir')
      for(window.minute=0;window.minute<=1440;window.minute++){
        dir.dispatchEvent(new Event('change'))
        const keys=[...document.querySelectorAll('.board-run [data-sel]')].map(x=>x.dataset.sel)
        if(document.querySelectorAll('.board-panel').length!==4 ||
           new Set(keys).size!==parseInt(document.getElementById('su-coverage').textContent))
          throw Error('Totals at minute '+window.minute)
        if(document.getElementById('su-log').textContent.includes(' Board · ')) changes++
        peak=Math.max(peak,keys.length)
      }
      if(!changes) throw Error('No change log')
      return {minutes:window.minute,peakRows:peak,minutesWithLog:changes}
    }"""))
    assert not errors,errors[:2]
    browser.close()
