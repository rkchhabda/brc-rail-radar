"""BRC Rail Radar desktop host: one Windows executable.

  BRCRailRadar.exe                      launcher menu
  BRCRailRadar.exe --open               application window
  BRCRailRadar.exe --boards             four-board supervisory display
  BRCRailRadar.exe --wall               full-screen wall display (Alt+F4 to close)
  BRCRailRadar.exe /s                   screen saver (any input closes it)
  BRCRailRadar.exe /p <hwnd> | /c       Windows screen-saver preview / settings
  BRCRailRadar.exe --install-screensaver [--minutes N]   per user, no admin rights
  BRCRailRadar.exe --remove-screensaver
  BRCRailRadar.exe --refresh-screensaver               after an update: refresh an installed screen saver
  BRCRailRadar.exe --load-data FILE.json [--replace]     add a data feed
  BRCRailRadar.exe --serve [--port N]   local server only (testing, kiosk setups)
  BRCRailRadar.exe --status             print data status

Standard library only. Serves on 127.0.0.1 only. The display uses Microsoft Edge in
app or kiosk mode with an isolated profile, falling back to the default browser.

The exe carries the public site (docs/, built into site/) and serves it on 127.0.0.1, so it shows the same
app as https://rkchhabda.github.io/brc-rail-radar/. Live data goes through this host: /api/... is passed
to the NTES backend (brc-rail-radar.duckdns.org) and /actuals/... (daily records) is read fresh from the
public site, with the built-in copy as fallback when the PC is offline.
"""
import argparse
import ctypes
import json
import os
import shutil
import subprocess
import sys
import threading
import time
import webbrowser
from ctypes import wintypes
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit
from urllib.request import Request, urlopen

APP = "BRC Rail Radar"
VERSION = "2.0.0"
BUNDLE = Path(getattr(sys, "_MEIPASS", Path(__file__).resolve().parent))
DATA = Path(os.environ.get("BRC_DATA_DIR", Path(os.environ.get("LOCALAPPDATA", Path.home())) / "BRC-Rail-Radar"))
FEEDS = DATA / "feeds"
SITE = BUNDLE / "site"            # the public site (docs/) built into the exe
LIVE_API = os.environ.get("BRC_LIVE_API", "https://brc-rail-radar.duckdns.org")
PAGES = os.environ.get("BRC_PAGES", "https://rkchhabda.github.io/brc-rail-radar")
MIME = {".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".mjs": "text/javascript",
        ".json": "application/json", ".txt": "text/plain", ".png": "image/png", ".svg": "image/svg+xml",
        ".ico": "image/x-icon", ".webmanifest": "application/manifest+json"}
MAX_REMOTE = 20 * 1024 * 1024
STATIC = {"/": ("app.html", "text/html"), "/app.css": ("app.css", "text/css"), "/app.js": ("app.js", "text/javascript"),
          "/sim.js": ("sim.js", "text/javascript"), "/live.js": ("live.js", "text/javascript"),
          "/live-manager.js": ("live-manager.js", "text/javascript"), "/network-config.js": ("network-config.js", "text/javascript"),
          "/yesterday.js": ("yesterday.js", "text/javascript"), "/board-loss.js": ("board-loss.js", "text/javascript"), "/daily-report.js": ("daily-report.js", "text/javascript"), "/trend.js": ("trend.js", "text/javascript"), "/pf-chart.js": ("pf-chart.js", "text/javascript"), "/station.js": ("station.js", "text/javascript"), "/live-monitor.js": ("live-monitor.js", "text/javascript"), "/ntes-live.js": ("ntes-live.js", "text/javascript"), "/delay-trail.js": ("delay-trail.js", "text/javascript"), "/live-day.js": ("live-day.js", "text/javascript"), "/allowances.js": ("allowances.js", "text/javascript"), "/nlt.js": ("nlt.js", "text/javascript"),
          "/exit-distances.json": ("exit-distances.json", "application/json"),
          "/allowances.json": ("allowances.json", "application/json"),
          "/board-distances.json": ("board-distances.json", "application/json")}
CSP = ("default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self' https://lokox.devh.in; "
       "img-src data:; frame-ancestors 'none'; base-uri 'none'")
SCR_KEY = os.environ.get("BRC_SCR_REGKEY", r"Control Panel\Desktop")  # override only for tests
MAX_FEED = 300 * 1024 * 1024


# ------------------------------------------------------------------ data
def validate(snap, name="snapshot"):
    if not isinstance(snap, dict):
        raise ValueError(f"{name}: not a JSON object")
    for key, kind in (("stations", dict), ("paths", dict), ("legs", list)):
        if not isinstance(snap.get(key), kind):
            raise ValueError(f"{name}: missing '{key}'")
    for c, s in list(snap["stations"].items())[:50]:
        if not (isinstance(s, list) and len(s) >= 3 and all(isinstance(v, (int, float)) for v in s[:2])):
            raise ValueError(f"{name}: station {c} must be [lon, lat, name, ...]")
    bad = [l for l in snap["legs"][:2000] if not (isinstance(l, list) and len(l) >= 13)]
    if bad:
        raise ValueError(f"{name}: legs must have at least 13 fields (see README, data format)")
    return snap


def read_json(path):
    if path.stat().st_size > MAX_FEED:
        raise ValueError(f"{path.name}: larger than 300 MB")
    return json.loads(path.read_text(encoding="utf-8"))


def base_snapshot():
    """The published timetable built into the exe; a development database on this PC only when the exe
    has none (a -NoData build)."""
    path = SITE / "snapshot.json"
    if path.is_file():
        return json.loads(path.read_text(encoding="utf-8")), "built-in public timetable"
    db = DATA / "brc.sqlite"
    if db.is_file():
        try:
            import sqlite3
            from contextlib import closing
            with closing(sqlite3.connect(db.as_uri() + "?mode=ro", uri=True, timeout=5)) as con:
                row = con.execute("select payload from snapshot where id=1").fetchone()
            if row:
                return json.loads(row[0]), f"local database ({db.name})"
        except Exception:
            pass
    path = BUNDLE / "snapshot.json"
    if path.is_file():
        return json.loads(path.read_text(encoding="utf-8")), "built-in snapshot"
    return {"meta": {}, "stations": {}, "paths": {}, "legs": [], "trains": {}, "facilities": {}, "basemap": {"rails": [], "land": []}}, "no data"


def merge(base, feed):
    for key in ("stations", "paths", "trains", "facilities"):
        base.setdefault(key, {}).update(feed.get(key) or {})
    base["legs"] = base.get("legs", []) + list(feed.get("legs") or [])
    bm, fb = base.setdefault("basemap", {"rails": [], "land": []}), feed.get("basemap") or {}
    bm["rails"] = bm.get("rails", []) + list(fb.get("rails") or [])
    bm["land"] = bm.get("land", []) + list(fb.get("land") or [])


class Store:
    def __init__(self):
        self.lock = threading.Lock()
        self.key = None
        self.body = b"{}"
        self.info = {}

    def signature(self):
        files = sorted(FEEDS.glob("*.json")) if FEEDS.is_dir() else []
        db = DATA / "brc.sqlite"
        return tuple((str(p), p.stat().st_mtime, p.stat().st_size) for p in files + ([db] if db.is_file() else []))

    def load(self):
        sig = self.signature()
        with self.lock:
            if sig == self.key:
                return
            snap, source = base_snapshot()
            sources, problems = [source], []
            for p in sorted(FEEDS.glob("*.json")) if FEEDS.is_dir() else []:
                try:
                    merge(snap, validate(read_json(p), p.name))
                    sources.append("feed " + p.name)
                except Exception as e:
                    problems.append(f"{p.name}: {e}")
            seen, legs = set(), []
            for l in snap.get("legs", []):
                k = json.dumps(l[:7])
                if k not in seen:
                    seen.add(k)
                    legs.append(l)
            snap["legs"] = legs
            meta = snap.setdefault("meta", {})
            meta["sources"] = sources
            meta["feed_problems"] = problems
            self.body = json.dumps(snap, separators=(",", ":"), ensure_ascii=False).encode()
            self.info = {"source": " + ".join(sources), "snapshot_built": meta.get("built_at"), "problems": problems,
                         "stations": len(snap.get("stations", {})), "legs": len(legs),
                         "trains": len({l[0] for l in legs}), "edition": meta.get("edition")}
            self.key = sig


STORE = Store()
STARTED = time.time()
LAST_HIT = [time.time()]          # the open page asks for live data every 30 s: proof a window still uses us
# A fixed address per display, so that a window Edge reopens from an earlier session still finds the app.
PORTS = {"open": 47811, "boards": 47812, "wall": 47813, "saver": 47814}
IDLE_S = 150                      # stop serving this long after the last request once our window is gone


def site_file(path):
    """A file of the built-in site for a URL path, or None (never outside the site folder)."""
    if not SITE.is_dir():
        return None
    rel = path.lstrip("/")
    if rel == "" or rel.endswith("/"):
        rel += "index.html"
    root = SITE.resolve()
    p = (root / rel).resolve()
    return p if p.is_file() and root in p.parents else None


def fetch_remote(url, timeout):
    req = Request(url, headers={"User-Agent": f"BRCRailRadar/{VERSION}", "Accept": "application/json"})
    with urlopen(req, timeout=timeout) as r:
        body = r.read(MAX_REMOTE + 1)
        if len(body) > MAX_REMOTE:
            raise ValueError("response too large")
        return r.status, body, (r.headers.get("Content-Type") or "application/json").split(";")[0]


def make_handler(port):
    hosts = {f"127.0.0.1:{port}", f"localhost:{port}"}

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            LAST_HIT[0] = time.time()
            if self.headers.get("Host") not in hosts:
                return self.send_error(403)
            path = urlsplit(self.path).path
            try:
                if path.startswith("/api/") and path not in ("/api/snapshot", "/api/health"):
                    # NTES live data: passed to the backend (it allows only the public site in a browser).
                    try:
                        status, body, mime = fetch_remote(LIVE_API + self.path, 25)
                    except Exception:
                        return self.send_error(502, "Live data unavailable")
                    return self.reply(status, body, mime)
                if path.startswith("/actuals/"):
                    try:
                        _, body, mime = fetch_remote(PAGES + path, 10)
                        return self.reply(200, body, mime)
                    except Exception:
                        pass   # offline: the copy built into the exe
                if path in ("/api/snapshot", "/snapshot", "/snapshot.json"):
                    STORE.load()
                    body, mime = STORE.body, "application/json"
                elif path == "/api/health":
                    STORE.load()
                    body = json.dumps({"status": "ok", "app": "brc-rail-radar", "version": VERSION,
                                       "uptime_s": round(time.time() - STARTED), **STORE.info}).encode()
                    mime = "application/json"
                elif site_file(path):
                    f = site_file(path)
                    body, mime = f.read_bytes(), MIME.get(f.suffix.lower(), "application/octet-stream")
                elif path in STATIC:
                    name, mime = STATIC[path]
                    body = (BUNDLE / name).read_bytes()
                else:
                    return self.send_error(404)
            except Exception:
                return self.send_error(503, "Data unavailable")
            self.reply(200, body, mime)

        def reply(self, status, body, mime):
            self.send_response(status)
            self.send_header("Content-Type", mime + "; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Content-Security-Policy", CSP)
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *a):
            pass
    return Handler


def start_server(port=0):
    """Bind 127.0.0.1 (port 0 = any free port). Returns (server, port)."""
    server = ThreadingHTTPServer(("127.0.0.1", port), BaseHTTPRequestHandler)
    real = server.server_address[1]
    server.RequestHandlerClass = make_handler(real)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    STORE.load()
    return server, real


# ------------------------------------------------------------------ display
def find_browser():
    candidates = [Path(os.environ.get(v, "")) / r"Microsoft\Edge\Application\msedge.exe" for v in ("ProgramFiles(x86)", "ProgramFiles", "LOCALAPPDATA")]
    candidates += [Path(os.environ.get(v, "")) / r"Google\Chrome\Application\chrome.exe" for v in ("ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA")]
    for c in candidates:
        if c.is_file():
            return c
    try:
        import winreg
        with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\msedge.exe") as k:
            p = Path(winreg.QueryValue(k, None))
            if p.is_file():
                return p
    except OSError:
        pass
    return None


def launch(url, mode):
    browser = find_browser()
    if not browser:
        webbrowser.open(url)
        return None
    profile = DATA / "browser-profile" / mode
    profile.mkdir(parents=True, exist_ok=True)
    args = [str(browser), f"--user-data-dir={profile}", "--no-first-run", "--no-default-browser-check", "--disable-sync",
            "--disable-extensions", "--disable-features=Translate,msEdgeSidebarV2,EdgeCollections", "--disable-session-crashed-bubble"]
    if mode in ("wall", "boards", "saver"):
        args += ["--kiosk", url, "--edge-kiosk-type=fullscreen", "--no-default-browser-check"]
    else:
        args += [f"--app={url}", "--start-maximized", "--window-size=1600,900"]
    return subprocess.Popen(args, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))


def kill_tree(proc):
    if proc and proc.poll() is None:
        subprocess.run(["taskkill", "/PID", str(proc.pid), "/T", "/F"], capture_output=True,
                       creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))


class LASTINPUTINFO(ctypes.Structure):
    _fields_ = [("cbSize", wintypes.UINT), ("dwTime", wintypes.DWORD)]


def last_input():
    info = LASTINPUTINFO(ctypes.sizeof(LASTINPUTINFO), 0)
    ctypes.windll.user32.GetLastInputInfo(ctypes.byref(info))
    return info.dwTime


def keep_display_on(on):
    ES_CONTINUOUS, ES_DISPLAY_REQUIRED, ES_SYSTEM_REQUIRED = 0x80000000, 0x2, 0x1
    flags = ES_CONTINUOUS | (ES_DISPLAY_REQUIRED | ES_SYSTEM_REQUIRED if on else 0)
    ctypes.windll.kernel32.SetThreadExecutionState(flags)


def serving(port):
    """True if a BRC Rail Radar is already serving on this port (another instance)."""
    try:
        with urlopen(f"http://127.0.0.1:{port}/api/health", timeout=2) as r:
            return json.loads(r.read()).get("app") == "brc-rail-radar"
    except Exception:
        return False


def run_display(mode):
    port, server = PORTS[mode], None
    if serving(port):                       # already running: just open another window on it
        launch(f"http://127.0.0.1:{port}/" + ("?view=boards" if mode == "boards" else "?view=wall" if mode == "wall" else "")
               + ("&" if mode in ("boards", "wall") else "?") + f"api=http://127.0.0.1:{port}", mode)
        return 0
    try:
        server, port = start_server(port)
    except OSError:                         # the port is taken by something else
        server, port = start_server(0)
    query = {"open": "", "boards": "view=boards", "wall": "view=wall", "saver": "view=wall&saver=1"}[mode]
    # api=: the public site's live data through this host (see the module notes).
    api = f"api=http://127.0.0.1:{port}" if SITE.is_dir() else ""
    query = "&".join(q for q in (query, api) if q)
    proc = launch(f"http://127.0.0.1:{port}/" + (f"?{query}" if query else ""), mode)
    if mode in ("wall", "boards"):
        keep_display_on(True)
    if proc is None:  # default browser: keep serving until the user closes the console/process
        while True:
            time.sleep(3600)
    try:
        if mode == "saver":
            time.sleep(2.0)  # ignore input that started the saver and the window appearing
            ref = last_input()
            while proc.poll() is None:
                if last_input() != ref:
                    break
                time.sleep(0.2)
        else:
            proc.wait()
            # Edge may hand the window to an Edge already running and exit at once: keep serving while
            # any window still uses this app (it asks for live data every 30 s).
            LAST_HIT[0] = max(LAST_HIT[0], time.time())
            while time.time() - LAST_HIT[0] < IDLE_S:
                time.sleep(5)
    finally:
        kill_tree(proc)
        keep_display_on(False)
        server.shutdown()


# ------------------------------------------------------------------ screen saver install (per user)
def _short(path):
    buf = ctypes.create_unicode_buffer(1024)
    n = ctypes.windll.kernel32.GetShortPathNameW(str(path), buf, 1024)
    return buf.value if n else str(path)


def install_screensaver(minutes=5):
    import winreg
    exe = Path(sys.executable)
    if exe.suffix.lower() not in (".exe", ".scr") or exe.name.lower().startswith("python"):
        raise SystemExit("Install the screen saver from the packaged BRCRailRadar.exe")
    DATA.mkdir(parents=True, exist_ok=True)
    scr = DATA / "BRCRailRadar.scr"
    if exe.resolve() != scr.resolve():
        shutil.copy2(exe, scr)
    with winreg.CreateKey(winreg.HKEY_CURRENT_USER, SCR_KEY) as k:
        backup = DATA / "screensaver-previous.json"
        if not backup.exists():
            prev = {}
            for name in ("SCRNSAVE.EXE", "ScreenSaveActive", "ScreenSaveTimeOut"):
                try:
                    prev[name] = winreg.QueryValueEx(k, name)[0]
                except OSError:
                    prev[name] = None
            backup.write_text(json.dumps(prev))
        winreg.SetValueEx(k, "SCRNSAVE.EXE", 0, winreg.REG_SZ, _short(scr))
        winreg.SetValueEx(k, "ScreenSaveActive", 0, winreg.REG_SZ, "1")
        winreg.SetValueEx(k, "ScreenSaveTimeOut", 0, winreg.REG_SZ, str(max(1, int(minutes)) * 60))
    if "BRC_SCR_REGKEY" not in os.environ:
        SPIF = 0x01 | 0x02
        ctypes.windll.user32.SystemParametersInfoW(0x0011, 1, None, SPIF)                      # SPI_SETSCREENSAVEACTIVE
        ctypes.windll.user32.SystemParametersInfoW(0x000F, max(1, int(minutes)) * 60, None, SPIF)  # SPI_SETSCREENSAVETIMEOUT
    return scr


def remove_screensaver():
    import winreg
    backup = DATA / "screensaver-previous.json"
    prev = json.loads(backup.read_text()) if backup.exists() else {}
    with winreg.CreateKey(winreg.HKEY_CURRENT_USER, SCR_KEY) as k:
        try:
            current = winreg.QueryValueEx(k, "SCRNSAVE.EXE")[0]
        except OSError:
            current = ""
        if "BRCRAI" in current.upper() or "BRCRailRadar" in current:
            for name in ("SCRNSAVE.EXE", "ScreenSaveActive", "ScreenSaveTimeOut"):
                value = prev.get(name)
                if value is None:
                    try:
                        winreg.DeleteValue(k, name)
                    except OSError:
                        pass
                else:
                    winreg.SetValueEx(k, name, 0, winreg.REG_SZ, str(value))
    backup.unlink(missing_ok=True)
    if "BRC_SCR_REGKEY" not in os.environ:
        active = 1 if prev.get("SCRNSAVE.EXE") else 0
        ctypes.windll.user32.SystemParametersInfoW(0x0011, active, None, 0x03)
    (DATA / "BRCRailRadar.scr").unlink(missing_ok=True)


def refresh_screensaver():
    """After an update, put the new exe in place of an installed screen saver (settings unchanged)."""
    if not screensaver_installed():
        return None
    exe, scr = Path(sys.executable), DATA / "BRCRailRadar.scr"
    if exe.suffix.lower() == ".exe" and exe.resolve() != scr.resolve():
        shutil.copy2(exe, scr)
    return scr


def screensaver_installed():
    import winreg
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, SCR_KEY) as k:
            return "BRCRAI" in winreg.QueryValueEx(k, "SCRNSAVE.EXE")[0].upper()
    except OSError:
        return False


def load_feed(path, replace=False):
    src = Path(path)
    validate(read_json(src), src.name)
    FEEDS.mkdir(parents=True, exist_ok=True)
    if replace:
        for p in FEEDS.glob("*.json"):
            p.unlink()
    dest = FEEDS / src.name
    shutil.copy2(src, dest)
    return dest


def status_text():
    STORE.load()
    i = STORE.info
    lines = [f"{APP} {VERSION}", f"Data: {i.get('source')}", f"Built: {i.get('snapshot_built') or 'unknown'}",
             f"{i.get('trains', 0)} trains · {i.get('stations', 0)} stations · {i.get('legs', 0)} movement legs",
             f"Data folder: {DATA}", f"Screen saver installed: {'yes' if screensaver_installed() else 'no'}"]
    if i.get("problems"):
        lines.append("Feed problems: " + "; ".join(i["problems"]))
    return "\n".join(lines)


# ------------------------------------------------------------------ launcher menu
def menu():
    import tkinter as tk
    from tkinter import filedialog, messagebox
    me = [sys.executable] if getattr(sys, "frozen", False) else [sys.executable, str(Path(__file__).resolve())]
    spawn = lambda *a: subprocess.Popen(me + list(a), creationflags=getattr(subprocess, "DETACHED_PROCESS", 0))
    root = tk.Tk()
    root.title(f"{APP} {VERSION}")
    root.configure(bg="#0f2130")
    root.resizable(False, False)
    ico = BUNDLE / "app.ico"
    if ico.is_file():
        try:
            root.iconbitmap(str(ico))
        except tk.TclError:
            pass
    fg, bg, btn = "#e6eef2", "#0f2130", "#1b3446"
    tk.Label(root, text="TIMETABLE SIMULATION — UNOFFICIAL REPORTS — NOT FOR TRAIN CONTROL", bg="#6b3f10", fg="#ffe2b0",
             font=("Segoe UI", 9, "bold"), padx=10, pady=4).pack(fill="x")
    tk.Label(root, text="BRC / Rail Radar", bg=bg, fg="#5fe0c8", font=("Segoe UI", 20, "bold")).pack(pady=(12, 0))
    tk.Label(root, text="Vadodara Division · scheduled train movements", bg=bg, fg="#93aebd", font=("Segoe UI", 10)).pack()
    status = tk.Label(root, text="", bg=bg, fg=fg, justify="left", font=("Segoe UI", 9), padx=16, pady=8, wraplength=460)
    status.pack(fill="x")

    def refresh():
        status.config(text=status_text())

    def b(text, cmd):
        tk.Button(root, text=text, command=cmd, bg=btn, fg="white", activebackground="#2c4f66", activeforeground="white",
                  relief="flat", font=("Segoe UI", 11), padx=10, pady=6, width=34).pack(pady=3, padx=24)
    b("Open Rail Radar (window)", lambda: spawn("--open"))
    b("Four control boards (full screen)", lambda: spawn("--boards"))
    b("Wall display (full screen, Alt+F4 to close)", lambda: spawn("--wall"))
    b("Preview screen saver", lambda: spawn("/s"))
    row = tk.Frame(root, bg=bg)
    row.pack(pady=(10, 2))
    tk.Label(row, text="Start screen saver after", bg=bg, fg=fg, font=("Segoe UI", 10)).pack(side="left")
    minutes = tk.Spinbox(row, from_=1, to=120, width=4, font=("Segoe UI", 10))
    minutes.delete(0, "end")
    minutes.insert(0, "5")
    minutes.pack(side="left", padx=4)
    tk.Label(row, text="min idle", bg=bg, fg=fg, font=("Segoe UI", 10)).pack(side="left")

    def do_install():
        try:
            scr = install_screensaver(int(minutes.get()))
            messagebox.showinfo(APP, f"Screen saver installed for this Windows user.\n\n{scr}\n\nIt starts after {int(minutes.get())} min of inactivity. "
                                     "If your organisation enforces a screen saver by policy, that policy wins.")
        except Exception as e:
            messagebox.showerror(APP, f"Could not install the screen saver:\n{e}")
        refresh()

    def do_remove():
        remove_screensaver()
        messagebox.showinfo(APP, "Screen saver removed; previous settings restored.")
        refresh()

    def do_load():
        f = filedialog.askopenfilename(title="Select a BRC Rail Radar data file", filetypes=[("Rail Radar data", "*.json")])
        if not f:
            return
        try:
            dest = load_feed(f)
            STORE.key = None
            messagebox.showinfo(APP, f"Data feed added:\n{dest}\n\nOpen windows pick it up on their next reload.")
        except Exception as e:
            messagebox.showerror(APP, f"Data file rejected:\n{e}")
        refresh()
    b("Install as Windows screen saver", do_install)
    b("Remove screen saver", do_remove)
    b("Load railway data file (.json)…", do_load)
    b("Open data folder", lambda: (FEEDS.mkdir(parents=True, exist_ok=True), os.startfile(DATA)))
    tk.Label(root, text="Local only · live reports on request are unofficial (Loko / Where Is My Train)", bg=bg, fg="#93aebd",
             font=("Segoe UI", 8)).pack(pady=(10, 10))
    refresh()
    root.mainloop()


# ------------------------------------------------------------------ entry
def attach_console():
    """The exe is a windowed app; give command-line use a console to print to."""
    if sys.stdout is None:
        try:
            if ctypes.windll.kernel32.AttachConsole(-1):
                sys.stdout = open("CONOUT$", "w", encoding="utf-8", errors="replace")
                sys.stderr = sys.stdout
        except Exception:
            pass
    if sys.stdout is None:
        sys.stdout = sys.stderr = open(os.devnull, "w")


def main(argv=None):
    argv = list(sys.argv[1:] if argv is None else argv)
    if argv and argv[0].startswith("--") and argv[0] not in ("--open", "--boards", "--wall"):
        attach_console()
    # Windows screen-saver protocol: /s, /p <hwnd>, /c[:hwnd] (case-insensitive, sometimes '/c:1234')
    first = argv[0].lower() if argv else ""
    if first.startswith("/s") or first == "-s":
        return run_display("saver")
    if first.startswith("/p") or first == "-p":
        return 0  # no live preview in the small settings box
    if first.startswith("/c"):
        return menu()
    ap = argparse.ArgumentParser(prog="BRCRailRadar", description=APP)
    g = ap.add_mutually_exclusive_group()
    for flag in ("--open", "--boards", "--wall", "--serve", "--status", "--install-screensaver", "--remove-screensaver",
                 "--refresh-screensaver"):
        g.add_argument(flag, action="store_true")
    g.add_argument("--load-data", metavar="FILE")
    ap.add_argument("--replace", action="store_true", help="with --load-data: remove existing feeds first")
    ap.add_argument("--minutes", type=int, default=5)
    ap.add_argument("--port", type=int, default=8765)
    a = ap.parse_args(argv)
    if a.open:
        return run_display("open")
    if a.boards:
        return run_display("boards")
    if a.wall:
        return run_display("wall")
    if a.serve:
        server, port = start_server(a.port)
        print(f"{APP} serving http://127.0.0.1:{port}/", flush=True)
        try:
            while True:
                time.sleep(3600)
        except KeyboardInterrupt:
            server.shutdown()
        return 0
    if a.status:
        print(status_text())
        return 0
    if a.install_screensaver:
        print("Installed:", install_screensaver(a.minutes))
        return 0
    if a.refresh_screensaver:
        print("Refreshed:", refresh_screensaver())
        return 0
    if a.remove_screensaver:
        remove_screensaver()
        print("Removed")
        return 0
    if a.load_data:
        print("Loaded:", load_feed(a.load_data, a.replace))
        return 0
    return menu()


def safe_main():
    argv = sys.argv[1:]
    cli = bool(argv) and argv[0].startswith("--") and argv[0] not in ("--open", "--boards", "--wall")
    saver = bool(argv) and argv[0].lower().startswith(("/s", "/p", "-s", "-p"))
    try:
        return main() or 0
    except SystemExit as e:
        if cli or not e.code or isinstance(e.code, int):
            raise
        message = str(e.code)
    except Exception as e:
        message = f"{type(e).__name__}: {e}"
    if cli:
        print("Error:", message, file=sys.stderr or sys.stdout)
    elif not saver:  # never block an unattended screen saver with a dialog
        ctypes.windll.user32.MessageBoxW(None, message, APP, 0x10)
    return 1


if __name__ == "__main__":
    sys.exit(safe_main())
