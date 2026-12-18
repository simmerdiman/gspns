"""GSP Novi Sad trip planner - local copy of the web app (the public copy runs on GitHub Pages).
Run:  py -3 server.py   (or start.cmd)   ->  http://127.0.0.1:8766

Timetable and stops are re-read from the official site www.gspns.co.rs every morning at
REFRESH_AT (and at start if the data is older than this morning's refresh time).
Addresses are looked up by the page itself (OpenStreetMap Nominatim)."""
import datetime as dt
import http.server
import json
import pathlib
import threading
import time
import urllib.parse

import build_data

HERE = pathlib.Path(__file__).parent
WEB = HERE / "web"
PORT = 8766
REFRESH_AT = dt.time(5, 0)

_build_lock = threading.Lock()
_status = {"error": None}


def last_refresh_point(now=None):
    now = now or dt.datetime.now()
    today = dt.datetime.combine(now.date(), REFRESH_AT)
    return today if now >= today else today - dt.timedelta(days=1)


def data_time():
    f = WEB / "network.json"
    return dt.datetime.fromtimestamp(f.stat().st_mtime) if f.exists() else None


def refresh(force=False):
    with _build_lock:
        t = data_time()
        if not force and t and t >= last_refresh_point():
            return
        try:
            build_data.build()
            _status["error"] = None
        except Exception as e:                 # keep the old file, show the error in the app
            _status["error"] = f"{time.strftime('%H:%M')} {e}"
            print("refresh failed:", e)


def morning_loop():
    while True:
        refresh()
        time.sleep(60)


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=str(WEB), **kw)

    def send_json(self, obj):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        u = urllib.parse.urlparse(self.path)
        if u.path == "/api/status":
            t = data_time()
            return self.send_json({"data_time": t.isoformat(timespec="minutes") if t else None,
                                   "error": _status["error"]})
        if u.path == "/api/refresh":
            refresh(force=True)
            return self.send_json({"ok": _status["error"] is None, "error": _status["error"]})
        return super().do_GET()

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def log_message(self, fmt, *args):
        pass


if __name__ == "__main__":
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    print(f"http://127.0.0.1:{PORT}  (timetable refresh daily at {REFRESH_AT:%H:%M})")
    threading.Thread(target=morning_loop, daemon=True).start()
    srv.serve_forever()
