# Sudoku solver

How far can you get without guessing? The solver first uses AC-3 to rule out values that conflict with a cell's neighbors. If that leaves a choice, it tries the cell with the fewest candidates and runs AC-3 again after each guess.

![Solved grid and the last few deductions in the AC-3 log](docs/inspector.png)

[Solve a puzzle in your browser](https://saudox.github.io/sudoku-solver-CSP/). The first load downloads Python via [Pyodide](https://github.com/pyodide/pyodide/tree/0.27.7). A web worker runs the same solver as the local server.

## Run locally

```sh
python server.py
```

The server opens [localhost:8000](http://localhost:8000) in your browser. Everything runs locally with the Python standard library. Set `PORT` to use another port.

The sample puzzle takes two guesses and zero backtracks. Both first choices work. Switch the log to **Guesses / Backtracks** to find those two steps, then try a harder puzzle. The benchmark runs fresh puzzles at three difficulty levels.

## Use the solver on its own

Pass a 9×9 list of integers with zeroes for empty cells.

```python
from server import SAMPLE_BOARD
from solver import solve_sudoku

result = solve_sudoku(SAMPLE_BOARD, record_trace=True)
print(result["solution"])
print(result["solved_by_ac3_only"], result["backtracks"])
```

[The constraint model](csp.py) gives each cell 20 neighbors. [AC-3](ac3.py) handles the 1,620 directed arcs, and [the solver](solver.py) handles search and puzzle generation.
