"""Check both synthetic screens and retain a local request inventory."""
from pathlib import Path
from datetime import datetime, timezone
import json, os
from playwright.sync_api import sync_playwright
from paths import DATA

DATA.mkdir(parents=True,exist_ok=True)
url="http://127.0.0.1:8765/"
requests,errors=[],[]
with sync_playwright() as pw:
    paths=list((Path(os.environ["LOCALAPPDATA"])/"ms-playwright").glob("chromium-*/chrome-win64/chrome.exe"))
    browser=pw.chromium.launch(executable_path=str(sorted(paths)[-1]) if paths else None)
    ctx=browser.new_context(viewport={"width":1920,"height":1080})
    ctx.on("request",lambda request:requests.append(request.url))
    ctx.on("page",lambda page:page.on("pageerror",lambda e:errors.append(type(e).__name__)))
    wall=ctx.new_page()
    wall.clock.install(time=datetime(2026,1,1,18,29,29,tzinfo=timezone.utc))
    wall.clock.pause_at(datetime(2026,1,1,18,29,30,tzinfo=timezone.utc))
    wall.goto(url+"demo")
    wall.wait_for_selector("article")
    assert "Halted at Bharuch" in wall.locator("#details").inner_text()
    wall.clock.run_for(30500)
    assert "2 Jan 2026" in wall.locator("time").inner_text()
    assert "Passing at Bharuch" in wall.locator("#details").inner_text()
    assert wall.locator("footer").bounding_box()["y"]+wall.locator("footer").bounding_box()["height"] < 1080
    wall.screenshot(path=DATA/"wall.png")
    with ctx.expect_page() as opened:
        wall.get_by_text("Open operator screen").click()
    op=opened.value
    op.locator("#replay").fill("23:59:30")
    op.locator("#query").fill("09002")
    assert "23:59:30" in op.locator(".board").inner_text()
    assert "09001" not in op.locator(".board").inner_text()
    op.locator("#station").select_option("0")
    assert "00:30:00" in op.locator(".board").inner_text()
    assert wall.locator("article").count()==2
    op.screenshot(path=DATA/"operator.png")
    if (DATA/"review.html").exists():
        op.get_by_text("Private PDF sample review").click()
        op.wait_for_url("**/review")
        op.locator("h3").first.wait_for()
        assert op.get_by_text("Sample cells and original crops").count()==2
        assert op.locator("img").count()>2
    assert not errors and all(x.startswith(url) for x in requests)
    (DATA/"browser-requests.json").write_text(json.dumps(requests,indent=2))
    browser.close()
print("PASS browser: halt, pass, IST rollover, operator search/replay/board, wall isolation, screenshots, loopback requests",len(requests))





