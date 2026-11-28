#!/usr/bin/env python3
"""Drobne — wersja desktopowa.

Cała logika (źródła, czytnik) siedzi w www/*.js i jest wspólna z aplikacją na Androida.
Ten serwer tylko serwuje www/ i robi proxy z cache, bo przeglądarka sama nie może
pobierać cudzych stron (CORS). W APK tę rolę pełni natywne CapacitorHttp.

    python3 server.py            # http://localhost:8787
"""
import gzip
import mimetypes
import os
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

PORT = int(os.environ.get("PORT", "8787"))
WWW = (Path(__file__).resolve().parent / "www").resolve()
UA = "drobne-feed/0.2 (local personal feed reader; python-urllib)"
TTL = 20 * 60
MAX_BODY = 8 * 1024 * 1024
MAX_CACHE = 400

_cache = {}  # (url, accept) -> (ts, status, ctype, body)
_lock = threading.Lock()


def proxy(url, accept):
    key = (url, accept)
    now = time.time()
    with _lock:
        hit = _cache.get(key)
        if hit and now - hit[0] < TTL:
            return hit[1:]
    headers = {"User-Agent": UA, "Accept-Encoding": "gzip"}
    if accept:
        headers["Accept"] = accept
    req = urllib.request.Request(url, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=15) as r:
            body = r.read(MAX_BODY)
            if r.headers.get("Content-Encoding") == "gzip" or body[:2] == b"\x1f\x8b":
                body = gzip.decompress(body)
            res = (r.status, r.headers.get("Content-Type", "application/octet-stream"), body)
    except urllib.error.HTTPError as e:
        print(f"[drobne] {e.code} {url}")
        return (e.code, "text/plain", str(e).encode())
    except Exception as e:  # noqa: BLE001
        print(f"[drobne] błąd {url}: {e}")
        return (502, "text/plain", str(e).encode())
    with _lock:
        if len(_cache) >= MAX_CACHE:
            for k, _ in sorted(_cache.items(), key=lambda kv: kv[1][0])[: MAX_CACHE // 4]:
                _cache.pop(k, None)
        _cache[key] = (now, *res)
    return res


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def _send(self, code, body, ctype):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        u = urllib.parse.urlparse(self.path)
        if u.path == "/proxy":
            target = urllib.parse.parse_qs(u.query).get("url", [""])[0]
            if urllib.parse.urlparse(target).scheme not in ("http", "https"):
                return self._send(400, b"bad url", "text/plain")
            status, ctype, body = proxy(target, self.headers.get("Accept", ""))
            return self._send(status, body, ctype)
        rel = urllib.parse.unquote(u.path).lstrip("/") or "index.html"
        f = (WWW / rel).resolve()
        if not f.is_relative_to(WWW) or not f.is_file():
            return self._send(404, b"404", "text/plain")
        ctype = mimetypes.guess_type(f.name)[0] or "application/octet-stream"
        if ctype.startswith("text/") or ctype.endswith("javascript"):
            ctype += "; charset=utf-8"
        self._send(200, f.read_bytes(), ctype)


def main():
    srv = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    print(f"Drobne działa: http://localhost:{PORT}")
    srv.serve_forever()


if __name__ == "__main__":
    main()
