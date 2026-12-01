"""Serve the checkout app on the shop computer using Python 3."""
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import os

os.chdir(Path(__file__).resolve().parent)


class AppHandler(SimpleHTTPRequestHandler):
    assets = {
        "/", "/index.html", "/app.js", "/pos.js", "/coop-auth.js", "/coop-config.js",
        "/style.css", "/icon.svg", "/manifest.webmanifest", "/sw.js",
    }

    def send_head(self):
        if self.path.partition("?")[0] not in self.assets:
            self.send_error(404)
            return None
        return super().send_head()


if __name__ == "__main__":
    with ThreadingHTTPServer(("127.0.0.1", 8080), AppHandler) as server:
        print("Coop Stock is available at http://localhost:8080/?workspace=1", flush=True)
        server.serve_forever()
