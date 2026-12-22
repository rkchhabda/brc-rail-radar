"""Local read-only backend for BRC Rail Radar. Binds to IPv4 loopback only.

Routes
  /                 geographical / schematic application
  /demo             1A synthetic wall (kept for reference)
  /review           private 1A audit review (local data directory)
  /api/snapshot     curated movement snapshot (from brc.sqlite)
  /api/health       build time, counts, heartbeat
  /api/gaps         gap summary by kind
"""
import json
import sqlite3
import sys
import time
from contextlib import closing
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit

from paths import DATA, SOURCE

PORT = 8765
HOSTS = {f"127.0.0.1:{PORT}", f"localhost:{PORT}"}
DB = DATA / "brc.sqlite"
STARTED = time.time()
FILES = {"/": (SOURCE / "app.html", "text/html"), "/demo": (SOURCE / "index.html", "text/html"), "/review": (DATA / "review.html", "text/html")}
for name, mime in [("app.css", "text/css"), ("app.js", "text/javascript"), ("sim.js", "text/javascript"), ("live.js", "text/javascript"),
                   ("live-manager.js", "text/javascript"), ("network-config.js", "text/javascript"), ("yesterday.js", "text/javascript"), ("board-loss.js", "text/javascript"), ("daily-report.js", "text/javascript"), ("trend.js", "text/javascript"), ("pf-chart.js", "text/javascript"), ("station.js", "text/javascript"), ("live-monitor.js", "text/javascript"), ("ntes-live.js", "text/javascript"), ("live-day.js", "text/javascript"), ("delay-trail.js", "text/javascript"), ("allowances.js", "text/javascript"), ("nlt.js", "text/javascript"),
                   ("exit-distances.json", "application/json"), ("allowances.json", "application/json"), ("board-distances.json", "application/json"), ("style.css", "text/css"),
                   ("motion.mjs", "text/javascript"), ("app.mjs", "text/javascript")]:
    FILES["/" + name] = SOURCE / name, mime
_cache = {"mtime": None, "body": None}


def query(sql, args=()):
    with closing(sqlite3.connect(DB.as_uri() + "?mode=ro", uri=True, timeout=5)) as db:
        return db.execute(sql, args).fetchall()


def snapshot():
    mtime = DB.stat().st_mtime
    if _cache["mtime"] != mtime:
        _cache["body"] = query("select payload from snapshot where id=1")[0][0].encode()
        _cache["mtime"] = mtime
    return _cache["body"]


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.headers.get("Host") not in HOSTS:
            return self.send_error(403)
        path = urlsplit(self.path).path
        try:
            if path in ("/api/snapshot", "/snapshot"):
                body, mime = snapshot(), "application/json"
            elif path == "/api/health":
                built = query("select built_at from snapshot where id=1")
                run = query("select finished,mode,summary from import_run order by id desc limit 1")
                body = json.dumps({"status": "ok", "uptime_s": round(time.time() - STARTED), "snapshot_built": built[0][0] if built else None,
                                   "last_import": run[0][0] if run else None, "import_mode": run[0][1] if run else None,
                                   "counts": json.loads(run[0][2])["counts"] if run else None}).encode()
                mime = "application/json"
            elif path == "/api/gaps":
                body = json.dumps(dict(query("select kind,count(*) from gap group by kind"))).encode()
                mime = "application/json"
            else:
                target = FILES.get(path)
                if not target or not target[0].is_file():
                    return self.send_error(404)
                body, mime = target[0].read_bytes(), target[1]
        except (sqlite3.Error, OSError, IndexError, TypeError):
            return self.send_error(503, "Local database unavailable")
        self.send_response(200)
        self.send_header("Content-Type", mime + "; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Security-Policy", "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self' https://lokox.devh.in; img-src data:; frame-ancestors 'none'; base-uri 'none'")
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, fmt, *args):
        # Paths and status only; no query strings or client data.
        sys.stderr.write("%s %s\n" % (time.strftime("%H:%M:%S"), urlsplit(str(args[0]).split(" ")[1] if args and " " in str(args[0]) else "").path))


if __name__ == "__main__":
    with ThreadingHTTPServer(("127.0.0.1", PORT), Handler) as server:
        print(f"BRC Rail Radar at http://127.0.0.1:{PORT}/", flush=True)
        server.serve_forever()
