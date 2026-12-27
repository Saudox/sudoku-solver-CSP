"""Sudoku operations shared by the local HTTP server and the browser worker."""

from csp import SudokuCSP
from solver import (
    generate_puzzle,
    get_move_conflicts,
    solve_sudoku,
    validate_board,
)

# Starting puzzle for the web interface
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


def dispatch(path, data):
    if path == "/api/generate":
        difficulty = str(data.get("difficulty", "easy")).lower()
        if difficulty not in {"easy", "intermediate", "hard"}:
            raise ValueError("difficulty must be 'easy', 'intermediate', or 'hard'.")
        puzzle, solution = generate_puzzle(difficulty, ensure_unique=True)
        return {
            "difficulty": difficulty,
            "puzzle": puzzle,
            "solution": solution,
            "clues": _count_clues(puzzle),
        }

    if path == "/api/validate":
        board = _validate_board_payload(data.get("board"))
        is_valid, message, solution = validate_board(board)
        return {
            "valid": is_valid,
            "message": message,
            "solution": solution,
        }

    if path == "/api/solve":
        board = _validate_board_payload(data.get("board"))
        record_trace = bool(data.get("record_trace", True))
        csp = SudokuCSP(board)
        initial_domains = _serialize_domains(csp.domains)
        result = solve_sudoku(board, record_trace=record_trace)
        result["domains"] = initial_domains
        return result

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
        return {
            "conflicts": [[r, c] for r, c in conflicts],
        }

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

        return {
            "runs_per_level": raw_runs,
            "levels": levels_summary,
        }

    raise KeyError(path)
