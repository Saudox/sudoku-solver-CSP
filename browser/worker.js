// Load the same pure Python modules used by the local server.
async function start() {
  importScripts("./pyodide.js");
  const py = await loadPyodide();
  await Promise.all(["csp.py", "ac3.py", "solver.py", "api.py"].map(async file => {
    const response = await fetch(file);
    if (!response.ok) throw new Error("Missing module: " + file);
    py.FS.writeFile(file, await response.text());
  }));
  return py.runPython(`
import json
from api import SAMPLE_BOARD, dispatch

def request(path, payload):
    try:
        result = SAMPLE_BOARD if path == "/api/sample" else dispatch(path, json.loads(payload))
        return json.dumps({"result": result})
    except ValueError as error:
        return json.dumps({"error": str(error)})

request
`);
}

let ready;
self.onmessage = async ({data: {id, path, body}}) => {
  try {
    ready ??= start();
    const request = await ready;
    self.postMessage({id, ...JSON.parse(request(path, JSON.stringify(body)))});
  } catch (error) {
    console.error(error);
    self.postMessage({id, error: "Python couldn't run. Check your connection and reload."});
  }
};
