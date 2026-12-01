#!/usr/bin/env python3
# 生图平台回调接收器：任何 POST/GET 都回 200，body 追加到 /home/admin/img-hook.log（图片任务结果靠无鉴权任务查询收割，这里只做送达确认）
import http.server, socketserver, time
LOG = "/home/admin/img-hook.log"
class H(http.server.BaseHTTPRequestHandler):
    def _ack(self):
        body = b"{\"ok\":true}"
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)
    def do_POST(self):
        n = int(self.headers.get("Content-Length") or 0)
        raw = self.rfile.read(n) if n else b""
        with open(LOG, "a") as f:
            f.write(time.strftime("%FT%T") + " " + self.path + " " + raw.decode("utf-8", "replace")[:1500] + "\n")
        self._ack()
    def do_GET(self):
        self._ack()
    def log_message(self, *a): pass
class Srv(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    allow_reuse_address = True
Srv(("0.0.0.0", 8899), H).serve_forever()
