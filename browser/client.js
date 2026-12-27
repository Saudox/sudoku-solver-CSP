(() => {
  const worker = new Worker("worker.js");
  const pending = new Map();
  let nextId = 0;
  let failed = false;

  worker.onmessage = ({data: {id, result, error}}) => {
    const {resolve, reject} = pending.get(id);
    pending.delete(id);
    if (error) reject(new Error(error));
    else resolve(result);
  };

  worker.onerror = () => {
    failed = true;
    for (const {reject} of pending.values()) reject(new Error("Couldn't load the solver. Reload to retry."));
    pending.clear();
  };

  window.sudokuRequest = (path, body) => new Promise((resolve, reject) => {
    if (failed) throw new Error("Reload to retry.");
    const id = nextId++;
    pending.set(id, {resolve, reject});
    worker.postMessage({id, path, body});
  });

  const shell = document.querySelector(".app-shell");
  shell.inert = true;
  window.sudokuRequest("/api/sample", {}).then(() => {
    shell.inert = false;
    const app = document.createElement("script");
    app.src = "app.js";
    document.body.append(app);
  }).catch(error => {
    document.getElementById("status-text").textContent = error.message;
    shell.inert = false;
  });
})();
