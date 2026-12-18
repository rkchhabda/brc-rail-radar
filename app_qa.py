"""Automated browser verification of the running application (Milestone 1C).

Requires the server on 127.0.0.1:8765. Screenshots and results go to BRC_DATA_DIR/qa
(private, outside Git). Prints check names and counts only.
"""
import json
import os
import re
import sys
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

from paths import DATA

ORIGIN = os.environ.get("BRC_URL", "http://127.0.0.1:8765/")
OUT = DATA / "qa"
OUT.mkdir(parents=True, exist_ok=True)
results, requests, errors = {}, [], []


def check(name, fn):
    try:
        ok, detail = fn()
    except Exception as e:  # a failed check must not stop the others
        ok, detail = False, f"{type(e).__name__}: {str(e)[:160]}"
    results[name] = {"pass": bool(ok), "detail": detail}
    print(("PASS " if ok else "FAIL ") + name, flush=True)


def transforms(page):
    return page.evaluate("Object.fromEntries([...document.querySelectorAll('#traffic > g')].map(g=>[g.dataset.number,g.getAttribute('transform')]))")


def shot(page, name):
    page.screenshot(path=str(OUT / f"{name}.png"))


with sync_playwright() as pw:
    exe = sorted((Path(os.environ["LOCALAPPDATA"]) / "ms-playwright").glob("chromium-*/chrome-win64/chrome.exe"))
    browser = pw.chromium.launch(executable_path=str(exe[-1]) if exe else None)
    page = browser.new_page(viewport={"width": 1920, "height": 1080})
    page.on("request", lambda r: requests.append(r.url))
    page.on("pageerror", lambda e: errors.append(type(e).__name__))

    t0 = time.time()
    page.goto(ORIGIN)
    page.wait_for_selector("#traffic > g", timeout=30000)
    check("application launches without script errors", lambda: (not errors and page.title().startswith("BRC Rail Radar"), f"{time.time() - t0:.1f}s to first train"))
    check("persistent provisional banner", lambda: ("WTT SCHEDULE SIMULATION" in page.locator("#banner").inner_text()
                                                    and "NOT FOR TRAIN CONTROL" in page.locator("#banner").inner_text(), None))
    check("railway map visible (land, network, mapped track)", lambda: (
        page.locator("#tracks path").count() > 50 and page.locator("#rails path").count() > 0 and page.locator("#land path").count() > 0,
        {"tracks": page.locator("#tracks path").count()}))
    check("stations displayed", lambda: (page.locator("#pins > g").count() > 20, page.locator("#pins > g").count()))
    check("train markers displayed", lambda: (page.locator("#traffic > g").count() > 0, page.locator("#traffic > g").count()))
    check("active scheduled count and IST clock shown", lambda: (
        bool(re.match(r"\d+ active scheduled trains", page.locator("#count").inner_text())) and bool(re.match(r"\d\d:\d\d:\d\d", page.locator("#clock").inner_text())),
        page.locator("#count").inner_text()))
    shot(page, "01-geographical-live")

    def moving_live():
        a = transforms(page)
        page.wait_for_timeout(6000)
        b = transforms(page)
        moved = [n for n in a if n in b and a[n] != b[n]]
        return len(moved) > 0, f"{len(moved)} of {len(a)} markers moved in 6 s at 1x (current IST)"
    check("train positions change with time (1x, current IST)", moving_live)

    def select_train():
        n = page.locator("#traffic > g").first.get_attribute("data-number")
        page.locator(f'#traffic > g[data-number="{n}"]').click(force=True)
        page.wait_for_timeout(400)
        return (page.locator("#info h2").inner_text() == n and page.locator("#highlight path").count() > 0
                and page.locator("#info table tr").count() > 1), n
    check("train selection shows panel, timeline and route highlight", select_train)
    shot(page, "02-train-selected")

    def search_station():
        page.locator("#stationq").fill("BRC")
        page.wait_for_timeout(400)
        txt = page.locator("#info").inner_text()
        return "Vadodara" in txt and "Next 2 hours" in txt, txt.splitlines()[0]
    check("station search and information panel", search_station)
    shot(page, "03-station-board")

    def click_station():
        page.locator('#pins > g[data-code="BH"]').click(force=True)
        page.wait_for_timeout(300)
        return "BH" in page.locator("#info").inner_text(), None
    check("station selection by map click", click_station)

    def search_train():
        n = page.evaluate("[...document.querySelectorAll('#trainlist option')][5].value")
        page.locator("#trainq").fill(n)
        page.wait_for_timeout(300)
        return page.locator("#info h2").inner_text() == n, n
    check("train search", search_train)

    def pause():
        page.locator("#pause").click()
        page.wait_for_timeout(300)
        paused_label = "Paused" in page.locator("#simtime").inner_text()
        a = transforms(page)
        page.wait_for_timeout(2500)
        b = transforms(page)
        frozen = all(a[n] == b.get(n) for n in a)
        page.locator("#pause").click()
        page.wait_for_timeout(300)
        return frozen and paused_label and "Paused" not in page.locator("#simtime").inner_text(), "markers frozen while paused, resumed after"
    check("pause and resume", pause)

    def replay_and_speed():
        page.locator("#replay").fill("2026-12-18T07:30:00")
        page.locator("#replay").dispatch_event("change")
        page.locator("#speed").select_option("30")
        page.wait_for_timeout(300)
        t1 = page.locator("#simtime").inner_text()
        a = transforms(page)
        page.wait_for_timeout(2000)
        b = transforms(page)
        t2 = page.locator("#simtime").inner_text()
        moved = sum(1 for n in a if n in b and a[n] != b[n])
        ok = "Replay 30" in t1 and "07:30" in t1 and t1 != t2 and moved > 0
        for v in ("5", "10", "1"):
            page.locator("#speed").select_option(v)
        return ok and page.locator("#speed option").count() == 4, {"from": t1[-25:], "to": t2[-25:], "moved": moved}
    check("replay with playback speeds 1x/5x/10x/30x", replay_and_speed)
    shot(page, "04-replay")

    def midnight():
        page.locator("#speed").select_option("30")
        page.locator("#replay").fill("2026-12-18T23:59:00")
        page.locator("#replay").dispatch_event("change")
        page.wait_for_timeout(400)
        before = page.locator("#traffic > g").count()
        page.wait_for_timeout(3500)
        txt = page.locator("#simtime").inner_text()
        after = page.locator("#traffic > g").count()
        return "19 Dec 2026" in txt and before > 0 and after > 0 and not errors, {"before": before, "after": after, "sim": txt[-30:]}
    check("midnight rollover keeps trains running", midnight)
    shot(page, "05-after-midnight")
    page.locator("#live").click()

    def sections():
        counts = {}
        for opt in page.evaluate("[...document.querySelectorAll('#section option')].map(o=>o.value)"):
            page.locator("#section").select_option(opt)
            page.wait_for_timeout(300)
            counts[opt or "All"] = page.locator("#tracks path").count()
        page.locator("#section").select_option("")
        return all(v > 0 for v in counts.values()) and len(counts) >= 4, counts
    check("section filters", sections)

    def fallback_toggle():
        page.locator("#fallback").uncheck()
        page.wait_for_timeout(400)
        txt = page.locator("#countsplit").inner_text()
        page.locator("#fallback").check()
        return txt.endswith("0 TrainRadar fallback"), txt
    check("fallback trains can be hidden (WTT only)", fallback_toggle)

    def schematic():
        page.locator("#mode").select_option("schematic")
        page.wait_for_timeout(800)
        ok = page.locator("#tracks path").count() > 0 and page.locator("#traffic > g").count() > 0
        shot(page, "06-schematic")
        page.locator("#mode").select_option("geo")
        return ok, page.locator("#count").inner_text()
    check("schematic control-office mode", schematic)

    def zoom():
        page.locator("#zin").click(); page.locator("#zin").click()
        page.wait_for_timeout(300)
        ok = "zoomed" in (page.locator("#map").get_attribute("class") or "")
        page.locator("#zfit").click()
        return ok, None
    check("map navigation (zoom and fit)", zoom)

    def fullscreen():
        page.locator("#full").click()
        page.wait_for_timeout(500)
        on = page.evaluate("!!document.fullscreenElement")
        shot(page, "07-fullscreen")
        page.evaluate("document.exitFullscreen()")
        return on, None
    check("full-screen mode", fullscreen)

    check("no external request before any live-report click", lambda: (all(u.startswith(ORIGIN) for u in requests),
                                                                    {"requests": len(requests), "external": [u for u in requests if not u.startswith(ORIGIN)][:3]}))

    # Live report: Loko is mocked here so automated tests never call the real service.
    LOKO = "https://lokox.devh.in/api/v1/train/live/status"
    live_calls = []

    def loko(route):
        body = json.loads(route.request.post_data or "{}")
        live_calls.append(body)
        if body.get("train_number") == "00000":
            return route.fulfill(status=503, body="")
        fx = page.evaluate("""([n, date]) => {
          const m = [...document.querySelectorAll('#info table tr td a[data-st]')].map(a => a.dataset.st)
          const now = Date.now(), iso = new Date(now - 5 * 60000 + 19800000).toISOString().slice(0, 19) + '+05:30'
          const t = k => Math.floor((now - k * 60000) / 1000)
          return { train_number: n, start_date: date.split('-').reverse().join('-'), curStn: m[1], lastUpdateIsoDate: iso,
                   source_station: 'XXX', destination_station: 'YYY', eta: false,
                   days_schedule: [{ station_code: m[0], sch_departure_tm: t(30), actual_departure_tm: t(22), delay_in_departure: 8, source: 'gps' },
                                   { station_code: m[1], sch_arrival_tm: t(15), actual_arrival_tm: t(7), delay_in_arrival: 8, source: 'gps', curStn: true }] }
        }""", [body.get("train_number"), body.get("date")])
        route.fulfill(status=200, content_type="application/json", headers={"Access-Control-Allow-Origin": "*"}, body=json.dumps(fx))
    page.route(LOKO, loko)

    def live_click():
        page.locator("#live").click()
        n = page.locator("#traffic > g").first.get_attribute("data-number")
        page.locator(f'#traffic > g[data-number="{n}"]').click(force=True)
        page.wait_for_timeout(1200)
        before = len(live_calls)
        page.locator('#info button[data-live="check"]').click()
        page.wait_for_selector("#info .live-box", timeout=8000)
        txt = page.locator("#info").inner_text()
        ok = (len(live_calls) == before + 1 and live_calls[-1]["train_number"] == n and live_calls[-1]["provider"] == "wimt"
              and "Last update" in txt and "8 min late" in txt and page.locator("#reported g").count() >= 1)
        shot(page, "08-live-report")
        return ok, {"train": n, "date": live_calls[-1].get("date") if live_calls else None, "markers": page.locator("#reported g").count()}
    check("live report fetched only on click and shown beside schedule", live_click)

    def live_cache():
        before = len(live_calls)
        page.locator('#info button[data-live="check"]').click()
        page.wait_for_timeout(800)
        return len(live_calls) == before and "cached" in page.locator("#info").inner_text(), "repeat click within 60 s served from cache"
    check("repeat live check is cached (no extra request)", live_cache)

    def live_error():
        errors.clear()
        page.evaluate("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))")
        page.wait_for_timeout(3200)  # respect 3 s spacing
        page.evaluate("""() => { const o=[...document.querySelectorAll('#trainlist option')]; return o.length }""")
        # A fictional number cannot be selected through search; exercise the error path through the module.
        msg = page.evaluate("""async () => { const m = await import('/live.js'); try { await m.requestLive('00000', 20000); return 'no error' } catch (e) { return e.message } }""")
        return "HTTP 503" in msg and not errors, msg
    check("live service error handled without crashing", live_error)

    def no_polling():
        before = len(live_calls)
        page.wait_for_timeout(6000)
        return len(live_calls) == before, "no live requests while idle"
    check("no live polling while idle", no_polling)
    check("only loopback and the live service ever contacted", lambda: (
        all(u.startswith(ORIGIN) or u == LOKO for u in requests) and sum(u == LOKO for u in requests) == len(live_calls),
        {"live_requests": len(live_calls)}))
    page.unroute(LOKO)

    def wall_view():
        page.goto(ORIGIN + "?view=wall&saver=1")
        page.wait_for_selector("#traffic > g", timeout=30000)
        page.wait_for_timeout(800)
        ok = (not page.locator("nav").is_visible() and not page.locator("#pause").is_visible()
              and page.locator("#traffic > g").count() > 0 and "screen saver" in page.locator("#wallhint").inner_text().lower())
        shot(page, "10-wall-screensaver-view")
        return ok, page.locator("#count").inner_text()
    check("wall / screen-saver view (no controls, trains running)", wall_view)

    # Missing and malformed data must not crash the application.
    snap = page.evaluate("fetch('/api/snapshot').then(r=>r.json())")
    keys = list(snap["paths"])
    for k in keys[::3]:
        del snap["paths"][k]
    snap["trains"] = {}
    snap.pop("facilities", None)
    snap["legs"].append(["99999", "NOPE", "BRC", 0, 86000, 0, 127, 0, "BRC-NOPE", "X", "x", "x", "halt", "v"])
    snap["legs"].append(["short"])
    errors.clear()
    page.route("**/api/snapshot", lambda r: r.fulfill(status=200, content_type="application/json", body=json.dumps(snap)))
    page.reload()
    page.wait_for_timeout(2500)
    check("incomplete snapshot (missing paths, metadata, stations) does not crash", lambda: (
        not errors and page.locator("#traffic > g").count() > 0, {"markers": page.locator("#traffic > g").count()}))
    page.unroute("**/api/snapshot")
    page.route("**/api/snapshot", lambda r: r.fulfill(status=503, body=""))
    page.reload()
    page.wait_for_timeout(1500)
    check("missing snapshot shows a clear message without crashing", lambda: (
        not errors and "unavailable" in page.locator("#count").inner_text().lower(), page.locator("#count").inner_text()))
    browser.close()

passed = sum(r["pass"] for r in results.values())
summary = {"passed": passed, "failed": len(results) - passed, "results": results, "screenshots": str(OUT)}
(OUT / "qa-app.json").write_text(json.dumps(summary, indent=1))
print(json.dumps({"passed": passed, "failed": len(results) - passed}))
sys.exit(0 if passed == len(results) else 1)
