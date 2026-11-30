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

from csp import SudokuCSP
from solver import (
    generate_puzzle,
    get_move_conflicts,
    solve_sudoku,
    validate_board,
)

HOST = "127.0.0.1"
PORT = int(os.environ.get("PORT", "8000"))
STATIC_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "static")

# Default sample board from Assignment 2 - Part B (Page 1)
SAMPLE_BOARD = [
    [7, 9, 0, 0, 1, 3, 6, 0, 0],
    [4, 0, 0, 0, 7, 0, 3, 0, 0],
    [1, 0, 0, 2, 4, 0, 9, 7, 5],
    [5, 0, 0, 6, 0, 0, 2, 0, 7],
    [0, 7, 0, 0, 0, 1, 8, 0, 0],
    [8, 0, 6, 9, 2, 0, 5, 0, 0],
    [6, 0, 1, 0, 0, 2, 0, 5, 3],
    [3, 0, 0, 0, 0, 0, 4, 0, 9],
    [0, 2, 4, 0, 3, 5, 0, 0, 0],
]


def _validate_board_payload(board):
    """Ensure board is a 9x9 matrix of integers in 0..9."""
    if not isinstance(board, list) or len(board) != 9:
        raise ValueError("Board must be a 9x9 array.")
    normalized = []
    for row in board:
        if not isinstance(row, list) or len(row) != 9:
            raise ValueError("Each row in board must have 9 entries.")
        norm_row = []
        for val in row:
            if isinstance(val, bool) or not isinstance(val, int) or not (0 <= val <= 9):
                raise ValueError("Board cells must be integers between 0 and 9.")
            norm_row.append(val)
        normalized.append(norm_row)
    return normalized


def _serialize_domains(domains):
    """Convert {(r, c): set[int]} to JSON-safe {'r,c': [int, ...]}."""
    return {
        f"{r},{c}": sorted(vals)
        for (r, c), vals in domains.items()
    }


def _count_clues(board):
    return sum(1 for r in range(9) for c in range(9) if board[r][c] != 0)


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

            if path == "/api/generate":
                difficulty = str(data.get("difficulty", "easy")).lower()
                if difficulty not in {"easy", "intermediate", "hard"}:
                    raise ValueError("difficulty must be 'easy', 'intermediate', or 'hard'.")
                puzzle, solution = generate_puzzle(difficulty, ensure_unique=True)
                self._send_json({
                    "difficulty": difficulty,
                    "puzzle": puzzle,
                    "solution": solution,
                    "clues": _count_clues(puzzle),
                })
                return

            if path == "/api/validate":
                board = _validate_board_payload(data.get("board"))
                is_valid, message, solution = validate_board(board)
                self._send_json({
                    "valid": is_valid,
                    "message": message,
                    "solution": solution,
                })
                return

            if path == "/api/solve":
                board = _validate_board_payload(data.get("board"))
                record_trace = bool(data.get("record_trace", True))
                csp = SudokuCSP(board)
                initial_domains = _serialize_domains(csp.domains)
                result = solve_sudoku(board, record_trace=record_trace)
                result["domains"] = initial_domains
                self._send_json(result)
                return

            if path == "/api/conflicts":
                board = _validate_board_payload(data.get("board"))
                row = data.get("row")
                col = data.get("col")
                value = data.get("value")
                for name, num, lo, hi in (
                    ("row", row, 0, 8),
                    ("col", col, 0, 8),
                    ("value", value, 0, 9),
                ):
                    if isinstance(num, bool) or not isinstance(num, int) or not (lo <= num <= hi):
                        raise ValueError(f"'{name}' must be an integer between {lo} and {hi}.")
                conflicts = get_move_conflicts(board, row, col, value)
                self._send_json({
                    "conflicts": [[r, c] for r, c in conflicts],
                })
                return

            if path == "/api/benchmark":
                raw_runs = data.get("runs_per_level", 3)
                if isinstance(raw_runs, bool) or not isinstance(raw_runs, int) or not (1 <= raw_runs <= 10):
                    raise ValueError("'runs_per_level' must be an integer between 1 and 10.")

                levels_summary = []
                for level in ("easy", "intermediate", "hard"):
                    runs = []
                    for run_idx in range(1, raw_runs + 1):
                        puzzle, _ = generate_puzzle(level, ensure_unique=True)
                        res = solve_sudoku(puzzle, record_trace=True)
                        runs.append({
                            "run": run_idx,
                            "clues": _count_clues(puzzle),
                            "solved": res["solved"],
                            "solved_by_ac3_only": res["solved_by_ac3_only"],
                            "elapsed_ms": round(res["elapsed_ms"], 3),
                            "ac3_revisions": res["ac3_revisions"],
                            "backtracks": res["backtracks"],
                        })

                    n = len(runs)
                    levels_summary.append({
                        "difficulty": level,
                        "avg_clues": round(sum(r["clues"] for r in runs) / n, 1),
                        "avg_elapsed_ms": round(sum(r["elapsed_ms"] for r in runs) / n, 3),
                        "avg_ac3_revisions": round(sum(r["ac3_revisions"] for r in runs) / n, 1),
                        "avg_backtracks": round(sum(r["backtracks"] for r in runs) / n, 2),
                        "ac3_only_count": sum(1 for r in runs if r["solved_by_ac3_only"]),
                        "runs": runs,
                    })

                self._send_json({
                    "runs_per_level": raw_runs,
                    "levels": levels_summary,
                })
                return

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
