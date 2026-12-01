import http.client
import json
import os
import threading
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest

import server


def serve(handler):
    srv = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=srv.serve_forever, kwargs={"poll_interval": 0.01}, daemon=True).start()
    return srv


@pytest.fixture
def app(monkeypatch):
    monkeypatch.setattr(server, "_cache", {})
    monkeypatch.setattr(server, "_ai_cache", {})
    srv = serve(server.Handler)

    def call(method, path, body=None, host=None, **headers):
        c = http.client.HTTPConnection("127.0.0.1", srv.server_port, timeout=5)
        c.request(method, path, json.dumps(body) if body is not None else None,
                  {"Host": host or f"localhost:{srv.server_port}", **{k.replace("_", "-"): v for k, v in headers.items()}})
        r = c.getresponse()
        return r.status, r.headers, r.read()

    call.server = srv
    yield call
    srv.shutdown()
    srv.server_close()


def test_static_files_stay_inside_www(app):
    assert app("GET", "/")[0] == 200
    for path in ("/../server.py", "/%2e%2e/server.py", "/vendor/../../server.py", "/nope"):
        assert app("GET", path)[0] == 404


@pytest.mark.parametrize("path", ["/ai/models", "/proxy?url=https://example.com/"])
def test_foreign_pages_are_refused(app, monkeypatch, path):
    monkeypatch.setattr(server, "proxy", lambda *_: pytest.fail("reached the network"))
    assert app("GET", path, Origin="https://evil.example")[0] == 403
    assert app("GET", path, host="evil.example")[0] == 403
    assert app("GET", path, Sec_Fetch_Site="cross-site")[0] == 403


def test_ai_post_from_foreign_page_is_refused(app, monkeypatch):
    monkeypatch.setattr(server, "ai", lambda *_: pytest.fail("ran the model"))
    status, headers, _ = app("POST", "/ai", {"mode": "context", "text": "x"}, Origin="https://evil.example",
                             Content_Type="text/plain")
    assert status == 403
    assert headers["Access-Control-Allow-Origin"] is None


def test_own_page_and_android_app_are_allowed(app):
    assert app("GET", "/ai/models", Origin=f"http://localhost:{app.server.server_port}")[0] == 200
    status, headers, _ = app("GET", "/ai/models", Origin="https://localhost")
    assert (status, headers["Access-Control-Allow-Origin"]) == (200, "https://localhost")


@pytest.mark.parametrize("token,given,without,expected", [
    ("t", "t", False, 200), ("t", "x", False, 403), ("t", "", False, 403), ("", "", False, 403), ("", "", True, 200),
])
def test_second_address_needs_a_token(app, monkeypatch, token, given, without, expected):
    monkeypatch.setattr(server, "TOKEN", token)
    monkeypatch.setattr(server, "AI_WITHOUT_TOKEN", without)
    port = app.server.server_port
    app.server.server_address = ("10.0.0.1", port)  # as if this listener were bound to the VPN address
    assert app("GET", "/ai/models", host=f"10.0.0.1:{port}", X_Drobne_Token=given)[0] == expected


@pytest.mark.parametrize("host", ["127.0.0.1", "10.0.0.1", "192.168.1.1", "169.254.169.254", "0.0.0.0", "::1",
                                  "::ffff:127.0.0.1", "fd00::1", "localhost"])
def test_private_addresses_are_never_contacted(monkeypatch, host):
    monkeypatch.setattr(server.socket, "create_connection", lambda *_: pytest.fail("connected"))
    with pytest.raises(OSError):
        server.public_connection((host, 80))


def test_public_address_is_resolved_once_and_used(monkeypatch):
    monkeypatch.setattr(server.socket, "getaddrinfo", lambda *_, **__: [
        (2, 1, 6, "", ("192.168.1.1", 80)), (2, 1, 6, "", ("93.184.215.14", 80))])
    monkeypatch.setattr(server.socket, "create_connection", lambda addr, *_: addr)
    assert server.public_connection(("example.com", 80)) == ("93.184.215.14", 80)


def test_proxy_does_not_reach_a_local_service(monkeypatch):
    hits = []

    class Local(BaseHTTPRequestHandler):
        def do_GET(self):
            hits.append(self.path)

    srv = serve(Local)
    monkeypatch.setattr(server, "_cache", {})
    assert server.proxy(f"http://127.0.0.1:{srv.server_port}/secret", "")[0] == 502
    srv.shutdown()
    srv.server_close()
    assert hits == []


def test_redirect_to_a_private_address_is_blocked(monkeypatch):
    """A public page (here: a real local server reached through a substituted lookup) redirects to loopback."""
    class Redirect(BaseHTTPRequestHandler):
        def do_GET(self):
            hits.append(self.path)
            self.send_response(302)
            self.send_header("Location", f"http://127.0.0.1:{srv.server_port}/secret")
            self.end_headers()

        def log_message(self, *_):
            pass

    hits = []
    srv = serve(Redirect)
    real = server.socket.getaddrinfo
    connect = server.socket.create_connection
    monkeypatch.setattr(server.socket, "getaddrinfo", lambda host, *a, **k: (
        [(2, 1, 6, "", ("93.184.215.14", 80))] if host == "public.example" else real(host, *a, **k)))
    monkeypatch.setattr(server.socket, "create_connection", lambda addr, *a: connect(
        ("127.0.0.1", srv.server_port) if addr[0] == "93.184.215.14" else addr, *a))
    with pytest.raises(urllib.error.URLError):
        server._opener.open(urllib.request.Request("http://public.example/start"), timeout=5)
    srv.shutdown()
    srv.server_close()
    assert hits == ["/start"]


def test_proxy_accepts_only_http(app):
    assert app("GET", "/proxy?url=file:///etc/passwd")[0] == 400


def test_ai_falls_back_to_second_cli_and_remembers_the_answer(monkeypatch):
    calls = []

    def broken(*_a, **_k):
        calls.append("codex")
        raise RuntimeError("no codex")

    def works(prompt, *_a, **_k):
        calls.append("claude")
        assert "article text" in prompt
        return "answer"

    monkeypatch.setattr(server, "_ai_cache", {})
    monkeypatch.setattr(server, "_codex", broken)
    monkeypatch.setattr(server, "_claude", works)
    first = server.ai("context", "Title", "article text")
    assert first == {"text": "answer", "cut": False, "by": "claude"}
    assert server.ai("context", "Title", "article text") == first
    assert calls == ["codex", "claude"]


def test_chat_keeps_order_and_falls_back_to_the_default_model(monkeypatch):
    seen = {}

    def run(prompt, _cwd, model=None, web=False, timeout=0):
        seen.update(prompt=prompt, model=model, web=web)
        return "ok"

    monkeypatch.setattr(server, "_codex", run)
    res = server.chat("unknown", [{"role": "user", "content": "first"}, {"role": "assistant", "content": "second"},
                                  {"role": "user", "content": "third"}], web=False)
    assert res["model"] == server.CHAT_MODELS[0]["id"]
    assert seen["web"] is False
    assert seen["prompt"].index("first") < seen["prompt"].index("second") < seen["prompt"].index("third")
    with pytest.raises(ValueError):
        server.chat("", [])


def test_invalid_ai_request(app):
    assert app("POST", "/ai", {"mode": "unknown", "text": "x"})[0] == 400
    assert app("POST", "/ai/chat", {"messages": "x"})[0] == 400


def test_config_file_does_not_override_environment(tmp_path, monkeypatch):
    f = tmp_path / "env"
    f.write_text("# comment\nDROBNE_WG=10.0.0.1\nDROBNE_NEW=1\nPATH=/evil\n")
    monkeypatch.setenv("DROBNE_WG", "")
    monkeypatch.delenv("DROBNE_NEW", raising=False)
    path = os.environ["PATH"]
    server.load_env(f)
    server.load_env(tmp_path / "missing")
    assert (os.environ["DROBNE_WG"], os.environ["DROBNE_NEW"], os.environ["PATH"]) == ("", "1", path)
    monkeypatch.delenv("DROBNE_NEW")
