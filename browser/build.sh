#!/usr/bin/env bash
# Run from the repository root. Only static files and the solver go live.
set -euo pipefail
mkdir -p _site
archive=$(mktemp)
trap 'rm -f "$archive"' EXIT
curl -fsSL --retry 3 https://registry.npmjs.org/pyodide/-/pyodide-0.27.7.tgz -o "$archive"
echo "89d5d952675eb08e11286e52c7238f1248ce71726e896db9703e73bef23dc343  $archive" | sha256sum -c -
tar -xzf "$archive" --strip-components=1 -C _site package/{pyodide.js,pyodide.asm.js,pyodide.asm.wasm,python_stdlib.zip,pyodide-lock.json}
cp api.py solver.py ac3.py csp.py static/{app.js,styles.css} browser/{client,worker}.js _site/
sed -e 's|/static/styles.css|styles.css|' -e 's|/static/app.js|client.js|' -e '/status-text/s@>Sample puzzle.*</span>@>Loading Python and the Sudoku solver…</span>@' static/index.html > _site/index.html
