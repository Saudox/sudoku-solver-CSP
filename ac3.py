from collections import deque
from csp import SudokuCSP


def revise(csp, xi, xj, domains=None):
    # the directed arc (xi, xj) arc-consistent by removing any value x
    # from D[Xi] that has no consistent y in D[Xj]
    # returns: (revised: bool, removed: list[int])
    dom = csp.domains if domains is None else domains
    revised = False
    removed = []
    # Iterate over a snapshot (list) because we cannot mutate a set while looping over it
    for x in list(dom[xi]):
        if not any(csp.is_consistent(x, y) for y in dom[xj]):
            dom[xi].remove(x)
            removed.append(x)
            revised = True

    return revised, removed


def ac3(csp, domains=None, initial_arcs=None, record_trace=False):
    """
    Enforce arc consistency across the CSP.

    Args:
        csp: SudokuCSP instance.
        domains: Optional domains dict to modify in place (defaults to csp.domains).
        initial_arcs: Optional iterable of starting arcs (defaults to all 1,620 arcs).
                      During backtracking, pass only [(neighbor, var) ...] for speed.
        record_trace: If True, record every domain revision step for GUI/report output.

    Returns:
        (consistent: bool, trace: list[dict])
            - consistent is False if any variable's domain becomes empty.
            - trace holds step-by-step revision records when record_trace=True.
    """
    dom = csp.domains if domains is None else domains
    arcs = csp.arcs if initial_arcs is None else list(initial_arcs)

    queue = deque(arcs)
    in_queue = set(arcs)  # Prevents adding duplicate arcs that are already queued
    trace = []

    while queue:
        xi, xj = queue.popleft()
        in_queue.discard((xi, xj))

        revised, removed = revise(csp, xi, xj, dom)

        if revised:
            # Empty domain means the current board/branch has no solution
            if len(dom[xi]) == 0:
                if record_trace:
                    trace.append({
                        "arc": (xi, xj),
                        "removed": removed,
                        "remaining": [],
                        "assigned": None,
                        "conflict": True,
                        "requeued": [],
                    })
                return False, trace

            # Re-check all other neighbors Xk of Xi whose domains may now be affected
            requeued = []
            for xk in csp.neighbors[xi]:
                if xk != xj:
                    arc = (xk, xi)
                    if arc not in in_queue:
                        queue.append(arc)
                        in_queue.add(arc)
                        requeued.append(arc)

            if record_trace:
                assigned_val = next(iter(dom[xi])) if len(dom[xi]) == 1 else None
                trace.append({
                    "arc": (xi, xj),
                    "removed": removed,
                    "remaining": sorted(dom[xi]),
                    "assigned": assigned_val,
                    "conflict": False,
                    "requeued": requeued,
                })

    return True, trace


def format_trace(trace, max_steps=25):
    """
    Format AC-3 revision steps into readable text lines for debugging or
    building the Arc Consistency trees in your report.
    """
    lines = []
    for step_num, entry in enumerate(trace[:max_steps], start=1):
        xi, xj = entry["arc"]
        line = (
            f"Step {step_num}: Arc {xi} -> {xj} | "
            f"removed {entry['removed']} | "
            f"D[{xi}] = {entry['remaining']}"
        )
        if entry["conflict"]:
            line += " [CONFLICT: domain empty]"
        elif entry["assigned"] is not None:
            line += f" [ASSIGNED {xi} = {entry['assigned']}]"
        lines.append(line)

    if len(trace) > max_steps:
        lines.append(f"... ({len(trace) - max_steps} more revision steps)")

    return "\n".join(lines)


if __name__ == "__main__":
    # Sample board from Assignment 2 - Part B (Page 1)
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

    csp = SudokuCSP(sample_board)
    consistent, trace = ac3(csp, record_trace=True)

    print(f"Arc-consistent: {consistent}")
    print(f"Total domain revisions: {len(trace)}")
    print(f"Solved by AC-3 alone: {csp.is_solved()}\n")
    print("First 15 AC-3 steps:")
    print(format_trace(trace, max_steps=15))
    print("\nBoard after AC-3:")
    print(csp.format_board())