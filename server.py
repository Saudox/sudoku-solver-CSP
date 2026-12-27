"""
server.py
Zero-dependency Python HTTP server (ThreadingHTTPServer) serving the Sudoku CSP
Web UI from ./static and exposing JSON REST endpoints backed by solver.py.

Run with:
    python server.py
"""

from functools import partial
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
import sys
import threading
import webbrowser

from api import SAMPLE_BOARD, dispatch

HOST = "127.0.0.1"
PORT = int(os.environ.get("PORT", "8000"))
STATIC_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "static")

class SudokuRequestHandler(SimpleHTTPRequestHandler):
    """Serve static assets and JSON REST API routes."""

    def log_message(self, format, *args):
        # Keep terminal logs concise and readable
        sys.stderr.write(f"[http] {self.address_string()} - {format % args}\n")

    def _send_json(self, payload, status=HTTPStatus.OK):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _read_json_body(self):
        length = int(self.headers.get("Content-Length", "0"))
        if length <= 0:
            return {}
        if length > 2_000_000:
            raise ValueError("Request payload too large.")
        raw = self.rfile.read(length)
        try:
            data = json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            raise ValueError(f"Invalid JSON body: {exc}") from exc
        if not isinstance(data, dict):
            raise ValueError("JSON body must be an object.")
        return data

    def do_GET(self):
        path = self.path.split("?", 1)[0]
        if path == "/api/sample":
            self._send_json(SAMPLE_BOARD)
            return

        if path == "/":
            self.path = "/index.html"
        elif path.startswith("/static/"):
            self.path = path[len("/static"):]
        else:
            self.path = path

        super().do_GET()

    def do_POST(self):
        path = self.path.split("?", 1)[0]
        try:
            data = self._read_json_body()
            self._send_json(dispatch(path, data))
        except KeyError:
            self._send_json({"error": f"Unknown endpoint: {path}"}, status=HTTPStatus.NOT_FOUND)

        except ValueError as err:
            self._send_json({"error": str(err)}, status=HTTPStatus.BAD_REQUEST)
        except Exception as err:
            self._send_json({"error": f"Internal server error: {err}"}, status=HTTPStatus.INTERNAL_SERVER_ERROR)


def run_server(host=HOST, port=PORT, open_browser=True):
    handler = partial(SudokuRequestHandler, directory=STATIC_DIR)
    ThreadingHTTPServer.allow_reuse_address = True
    server = ThreadingHTTPServer((host, port), handler)
    url = f"http://localhost:{port}"
    print(f"Sudoku CSP Studio running at {url}")
    print("Press Ctrl+C to stop.")

    if open_browser and not os.environ.get("NO_BROWSER"):
        threading.Timer(0.6, lambda: webbrowser.open(url)).start()

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down server...")
    finally:
        server.server_close()


if __name__ == "__main__":
    run_server()
