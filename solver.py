"""
solver.py
Combines AC-3 constraint propagation with Backtracking Search (using MRV)
to solve, validate, and randomly generate 9x9 Sudoku puzzles.
"""

import random
import time
from csp import SudokuCSP
from ac3 import ac3


# ---------------------------------------------------------------------------
# 1. Core CSP Solver: AC-3 Preprocessing + Backtracking with MRV & AC-3 (MAC)
# ---------------------------------------------------------------------------

def select_unassigned_variable_mrv(csp, domains):
    """
    Minimum Remaining Values (MRV) heuristic:
    Pick the unassigned variable (domain size > 1) with the fewest legal values.
    """
    unassigned = [var for var in csp.variables if len(domains[var]) > 1]
    if not unassigned:
        return None
    return min(unassigned, key=lambda var: len(domains[var]))


def _backtrack(csp, domains, stats, steps, record_trace):
    """
    Recursive Backtracking Search with AC-3 inference (Maintaining Arc Consistency).
    Follows Lecture 7 (Slide 34): assign a value, propagate via AC-3, backtrack on failure.
    """
    var = select_unassigned_variable_mrv(csp, domains)
    if var is None:
        return domains if csp.is_solved(domains) else None

    for value in sorted(domains[var]):
        # Branch on a clean copy so unwinding a dead end never corrupts the parent state
        next_domains = csp.copy_domains(domains)
        next_domains[var] = {value}

        if record_trace:
            steps.append({
                "type": "guess",
                "cell": var,
                "value": value,
                "domain_before": sorted(domains[var]),
            })

        # Inference: only enqueue arcs pointing into the newly assigned variable
        neighbor_arcs = [(neighbor, var) for neighbor in csp.neighbors[var]]
        consistent, ac3_trace = ac3(
            csp,
            domains=next_domains,
            initial_arcs=neighbor_arcs,
            record_trace=record_trace,
        )

        if record_trace:
            for entry in ac3_trace:
                steps.append({"type": "ac3", **entry})
            stats["ac3_revisions"] += len(ac3_trace)

        if consistent:
            result = _backtrack(csp, next_domains, stats, steps, record_trace)
            if result is not None:
                return result

        # Dead end: record backtrack and try the next candidate value
        stats["backtracks"] += 1
        if record_trace:
            steps.append({
                "type": "backtrack",
                "cell": var,
                "value": value,
            })

    return None


def solve_sudoku(board, record_trace=False):
    """
    Solve a 9x9 Sudoku board using AC-3 followed by Backtracking + MRV + AC-3.

    Returns a dictionary containing:
        - solved (bool)
        - solution (9x9 list[list[int]] or None)
        - solved_by_ac3_only (bool)
        - elapsed_ms (float)
        - backtracks (int)
        - ac3_revisions (int)
        - steps (list[dict]): chronological AC-3 / guess / backtrack events
    """
    start_time = time.perf_counter()
    steps = []
    stats = {"backtracks": 0, "ac3_revisions": 0}

    csp = SudokuCSP(board)

    # Fast check for obvious contradictions in the initial board (e.g., duplicate clues)
    if not csp.is_valid_state():
        return {
            "solved": False,
            "solution": None,
            "solved_by_ac3_only": False,
            "elapsed_ms": (time.perf_counter() - start_time) * 1000,
            "backtracks": 0,
            "ac3_revisions": 0,
            "steps": steps,
        }

    # Step 1: Initial full AC-3 preprocessing across all 1,620 arcs
    consistent, initial_trace = ac3(csp, record_trace=record_trace)
    if record_trace:
        for entry in initial_trace:
            steps.append({"type": "ac3", **entry})
        stats["ac3_revisions"] += len(initial_trace)

    if not consistent:
        return {
            "solved": False,
            "solution": None,
            "solved_by_ac3_only": False,
            "elapsed_ms": (time.perf_counter() - start_time) * 1000,
            "backtracks": 0,
            "ac3_revisions": stats["ac3_revisions"],
            "steps": steps,
        }

    # Check if AC-3 alone completely solved the grid
    if csp.is_solved():
        return {
            "solved": True,
            "solution": csp.to_board(),
            "solved_by_ac3_only": True,
            "elapsed_ms": (time.perf_counter() - start_time) * 1000,
            "backtracks": 0,
            "ac3_revisions": stats["ac3_revisions"],
            "steps": steps,
        }

    # Step 2: Backtracking with MRV + AC-3 inference for remaining undecided cells
    solution_domains = _backtrack(csp, csp.domains, stats, steps, record_trace)
    elapsed_ms = (time.perf_counter() - start_time) * 1000

    if solution_domains is None:
        return {
            "solved": False,
            "solution": None,
            "solved_by_ac3_only": False,
            "elapsed_ms": elapsed_ms,
            "backtracks": stats["backtracks"],
            "ac3_revisions": stats["ac3_revisions"],
            "steps": steps,
        }

    return {
        "solved": True,
        "solution": csp.to_board(solution_domains),
        "solved_by_ac3_only": False,
        "elapsed_ms": elapsed_ms,
        "backtracks": stats["backtracks"],
        "ac3_revisions": stats["ac3_revisions"],
        "steps": steps,
    }


# ---------------------------------------------------------------------------
# 2. Validation & Interactive Move Helpers (Mode 2 & Bonus Mode)
# ---------------------------------------------------------------------------

def validate_board(board):
    """
    Validate a user-entered board (Mode 2):
    1. Check for immediate rule violations (duplicates in row, col, or 3x3 box).
    2. Run Backtracking + AC-3 to confirm the board is actually solvable.

    Returns:
        (is_valid: bool, message: str, solution: 9x9 list or None)
    """
    try:
        csp = SudokuCSP(board)
    except ValueError as err:
        return False, str(err), None

    if not csp.is_valid_state():
        return False, "Invalid board: duplicate numbers found in a row, column, or 3x3 box.", None

    result = solve_sudoku(board, record_trace=False)
    if not result["solved"]:
        return False, "Unsolvable board: no valid Sudoku solution exists.", None

    return True, "Valid and solvable board.", result["solution"]


def get_move_conflicts(board, row, col, value):
    """
    Helper for Bonus Interactive Mode:
    Return a list of (r, c) coordinates that conflict with placing `value` at (row, col).
    Returns an empty list if the move obeys all Sudoku constraints.
    """
    if value == 0:
        return []

    conflicts = []

    # Check row and column
    for i in range(9):
        if i != col and board[row][i] == value:
            conflicts.append((row, i))
        if i != row and board[i][col] == value:
            conflicts.append((i, col))

    # Check 3x3 box
    box_r = (row // 3) * 3
    box_c = (col // 3) * 3
    for br in range(box_r, box_r + 3):
        for bc in range(box_c, box_c + 3):
            if (br, bc) != (row, col) and board[br][bc] == value:
                if (br, bc) not in conflicts:
                    conflicts.append((br, bc))

    return conflicts


# ---------------------------------------------------------------------------
# 3. Random Solvable Puzzle Generator (Easy / Intermediate / Hard)
# ---------------------------------------------------------------------------

def _forward_check_assign(csp, domains, var, val):
    """
    Lightweight Forward Checking helper used internally for fast puzzle generation
    and uniqueness verification. Returns updated domains or None on dead end.
    """
    next_domains = csp.copy_domains(domains)
    next_domains[var] = {val}
    for neighbor in csp.neighbors[var]:
        if val in next_domains[neighbor]:
            next_domains[neighbor].discard(val)
            if not next_domains[neighbor]:
                return None
    return next_domains


def _fill_random_board(csp, domains):
    """
    Generate a complete, valid 9x9 Sudoku solution via randomized backtracking + FC.
    """
    var = select_unassigned_variable_mrv(csp, domains)
    if var is None:
        return domains if csp.is_solved(domains) else None

    candidates = list(domains[var])
    random.shuffle(candidates)

    for val in candidates:
        next_domains = _forward_check_assign(csp, domains, var, val)
        if next_domains is not None:
            result = _fill_random_board(csp, next_domains)
            if result is not None:
                return result
    return None


def _count_solutions(csp, domains, limit=2):
    """
    Count solutions up to `limit` using Backtracking + MRV + Forward Checking.
    Used to guarantee that generated puzzles have a unique valid solution.
    """
    var = select_unassigned_variable_mrv(csp, domains)
    if var is None:
        return 1 if csp.is_solved(domains) else 0

    count = 0
    for val in domains[var]:
        next_domains = _forward_check_assign(csp, domains, var, val)
        if next_domains is not None:
            count += _count_solutions(csp, next_domains, limit - count)
            if count >= limit:
                return count
    return count


def generate_puzzle(difficulty="easy", ensure_unique=True):
    """
    Generate a random solvable Sudoku puzzle of the requested difficulty.

    Args:
        difficulty: "easy" (~42 clues), "intermediate" (~34 clues), or "hard" (~27 clues)
        ensure_unique: If True, guarantees the generated puzzle has exactly one solution.

    Returns:
        (puzzle_board: 9x9 list, solution_board: 9x9 list)
    """
    clue_targets = {
        "easy": 42,
        "intermediate": 34,
        "hard": 27,
    }
    target_clues = clue_targets.get(difficulty.lower(), 40)

    # Start by filling the 3 independent diagonal 3x3 boxes randomly (speeds up generation)
    empty = [[0] * 9 for _ in range(9)]
    for box_start in (0, 3, 6):
        nums = list(range(1, 10))
        random.shuffle(nums)
        idx = 0
        for r in range(box_start, box_start + 3):
            for c in range(box_start, box_start + 3):
                empty[r][c] = nums[idx]
                idx += 1

    # Complete the rest of the board with randomized backtracking
    csp = SudokuCSP(empty)
    ac3(csp)
    full_domains = _fill_random_board(csp, csp.domains)
    solution_board = csp.to_board(full_domains)

    # Copy solution and remove cells one by one while preserving solvability/uniqueness
    puzzle_board = [row[:] for row in solution_board]
    cells = [(r, c) for r in range(9) for c in range(9)]
    random.shuffle(cells)

    clues_remaining = 81
    for r, c in cells:
        if clues_remaining <= target_clues:
            break

        backup = puzzle_board[r][c]
        puzzle_board[r][c] = 0

        if ensure_unique:
            test_csp = SudokuCSP(puzzle_board)
            consistent, _ = ac3(test_csp)
            if consistent and _count_solutions(test_csp, test_csp.domains, limit=2) == 1:
                clues_remaining -= 1
            else:
                puzzle_board[r][c] = backup
        else:
            clues_remaining -= 1

    return puzzle_board, solution_board


# ---------------------------------------------------------------------------
# 4. Self-test & Quick Difficulty Benchmark (for your report)
# ---------------------------------------------------------------------------

if __name__ == "__main__":
    # Test 1: Sample board from Assignment 2 - Part B (Page 1)
    sample_board = [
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

    res = solve_sudoku(sample_board, record_trace=True)
    print(
        f"Sample board solved={res['solved']} | "
        f"AC-3 only={res['solved_by_ac3_only']} | "
        f"time={res['elapsed_ms']:.2f} ms | "
        f"revisions={res['ac3_revisions']} | "
        f"backtracks={res['backtracks']}"
    )
    print(SudokuCSP(res["solution"]).format_board())

    # Test 2: Generate & benchmark Easy, Intermediate, Hard puzzles
    print("\nRandom puzzle benchmark:")
    for level in ("easy", "intermediate", "hard"):
        puzzle, _ = generate_puzzle(level)
        bench = solve_sudoku(puzzle, record_trace=True)
        clues = sum(1 for r in range(9) for c in range(9) if puzzle[r][c] != 0)
        print(
            f"  {level.capitalize():12s} ({clues} clues) -> "
            f"solved={bench['solved']}, AC-3 only={bench['solved_by_ac3_only']}, "
            f"time={bench['elapsed_ms']:.2f} ms, "
            f"revisions={bench['ac3_revisions']}, backtracks={bench['backtracks']}"
        )