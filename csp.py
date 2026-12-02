class SudokuCSP:
    def __init__(self, board):
        # 9x9 grid of integers
        # 0 represents an empty cell
        if len(board) != 9 or any(len(row) != 9 for row in board):
            raise ValueError("Board must be a 9x9 grid.")

        # X: All 81 cells represented as (row, col) tuples
        self.variables = [(r, c) for r in range(9) for c in range(9)]

        # D: Domain of possible values for each variable
        self.domains = {}
        for r, c in self.variables:
            val = board[r][c]
            if val == 0:
                self.domains[(r, c)] = set(range(1, 10))
            elif 1 <= val <= 9:
                self.domains[(r, c)] = {val}
        
        # C: Binary constraint graph (20 neighbors per cell, 1,620 directed arcs)
        self.neighbors = self._build_neighbors()
        self.arcs = self._build_arcs()

    def _build_neighbors(self):
        # map each cell to its 20 neighbours in (row, col, subgrid)
        neighbors = {}
        for r, c in self.variables:
            peers = set()

            # same row , same column
            for i in range(9):
                peers.add((r, i))
                peers.add((i, c))

            # same 3x3 subgrid
            box_r = (r // 3) * 3
            box_c = (c // 3) * 3
            for br in range(box_r, box_r + 3):
                for bc in range(box_c, box_c + 3):
                    peers.add((br, bc))

            # exclude the cell itself
            peers.discard((r, c))
            neighbors[(r, c)] = peers

        return neighbors

    def _build_arcs(self):
        
        # create all directed binary constraint arcs (Xi, Xj) between neighboring cells.        
        return [
            (xi, xj)
            for xi in self.variables
            for xj in self.neighbors[xi]
        ]

    @staticmethod
    def is_consistent(val_i, val_j):
        return val_i != val_j

    def is_valid_state(self, domains=None):
        # Verify that no domain is empty and no two assigned neighbors
        # hold the same value. used to validate user input in Mode 2.
        
        dom = self.domains if domains is None else domains

        for var in self.variables:
            if not dom[var]:
                return False
            if len(dom[var]) == 1:
                val = next(iter(dom[var]))
                for neighbor in self.neighbors[var]:
                    if len(dom[neighbor]) == 1 and next(iter(dom[neighbor])) == val:
                        return False
        return True

    def is_solved(self, domains=None):
        # return True if every variable has a single value and all constraints hold
        dom = self.domains if domains is None else domains
        return (
            all(len(dom[var]) == 1 for var in self.variables)
            and self.is_valid_state(dom)
        )

    def copy_domains(self, domains=None):
        dom = self.domains if domains is None else domains
        return {var: set(vals) for var, vals in dom.items()}

    def to_board(self, domains=None):

        # Convert domains back to a 9x9 list of lists (singleton -> value, else -> 0).
        dom = self.domains if domains is None else domains
        board = [[0] * 9 for _ in range(9)]
        for r, c in self.variables:
            if len(dom[(r, c)]) == 1:
                board[r][c] = next(iter(dom[(r, c)]))
        return board
