"""Serves the scene renderer and saves what it posts to ./out. Local use only."""
import http.server, os, re
HERE = os.path.dirname(os.path.abspath(__file__))
class H(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **k): super().__init__(*a, directory=HERE, **k)
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store'); super().end_headers()
    def do_POST(self):
        name = os.path.basename(self.path)
        ok = re.fullmatch(r'[\w-]+\.(webp|jpg|png)', name)
        if ok:
            data = self.rfile.read(int(self.headers['Content-Length']))
            open(os.path.join(HERE, 'out', name), 'wb').write(data)
        self.send_response(200 if ok else 400); self.end_headers()
    def do_PUT(self):  # render finished: leave a note for render.py
        n = re.search(r's=(\d+)', self.path).group(1)
        open(os.path.join(HERE, 'out', f'done{n}.txt'), 'wb').write(self.rfile.read(int(self.headers['Content-Length'])))
        self.send_response(200); self.end_headers()
    def log_message(self, *a): pass
http.server.ThreadingHTTPServer(('127.0.0.1', 5174), H).serve_forever()
