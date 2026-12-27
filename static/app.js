/**
 * app.js
 * Frontend state management, Python REST API client, SVG arc overlay,
 * checkpointed AC-3 / backtracking timeline scrubber, dependency tree, and benchmark UI.
 */

(() => {
  "use strict";

  const CHECKPOINT_INTERVAL = 25;

  const state = {
    mode: "solver", // "solver" | "custom" | "play"
    initialBoard: createEmptyBoard(),
    currentBoard: createEmptyBoard(),
    solutionBoard: null,
    initialDomains: null,
    selectedCell: null, // [r, c]
    conflictCells: new Set(),
    showDomains: true,
    checkAgainstSolution: true,

    // Solver trace & playback
    trace: null,
    checkpoints: [],
    stepIndex: 0,
    isPlaying: false,
    playTimerId: null,
    speedMs: 80,
    logFilter: "all",

    // Tree & benchmark
    treeRootCell: "0,2",
    followStepInTree: true,
    lastTreeSvgMarkup: "",
    benchmarkData: null,
  };

  // DOM references
  const dom = {
    html: document.documentElement,
    modeBtns: document.querySelectorAll(".mode-btn"),

    toolbarSolver: document.getElementById("toolbar-solver"),
    toolbarCustom: document.getElementById("toolbar-custom"),
    toolbarPlay: document.getElementById("toolbar-play"),
    pasteDrawer: document.getElementById("paste-drawer"),
    pasteInput: document.getElementById("paste-input"),

    solverDifficulty: document.getElementById("solver-difficulty"),
    btnNewPuzzle: document.getElementById("btn-new-puzzle"),
    btnAnimateSolve: document.getElementById("btn-animate-solve"),
    btnInstantSolve: document.getElementById("btn-instant-solve"),
    btnResetBoard: document.getElementById("btn-reset-board"),
    toggleDomainsSolver: document.getElementById("toggle-domains-solver"),

    btnClearCustom: document.getElementById("btn-clear-custom"),
    btnTogglePaste: document.getElementById("btn-toggle-paste"),
    btnApplyPaste: document.getElementById("btn-apply-paste"),
    btnClosePaste: document.getElementById("btn-close-paste"),
    btnValidateCustom: document.getElementById("btn-validate-custom"),
    btnCustomAnimate: document.getElementById("btn-custom-animate"),
    btnCustomInstant: document.getElementById("btn-custom-instant"),
    toggleDomainsCustom: document.getElementById("toggle-domains-custom"),

    playDifficulty: document.getElementById("play-difficulty"),
    btnPlayNew: document.getElementById("btn-play-new"),
    btnPlayHint: document.getElementById("btn-play-hint"),
    btnPlayClear: document.getElementById("btn-play-clear"),
    toggleCheckSolution: document.getElementById("toggle-check-solution"),
    playNumpad: document.getElementById("play-numpad"),

    statusBanner: document.getElementById("status-banner"),
    statusText: document.getElementById("status-text"),

    sudokuGrid: document.getElementById("sudoku-grid"),
    arcLayer: document.getElementById("arc-layer"),

    playbackBar: document.getElementById("playback-bar"),
    btnPlayPause: document.getElementById("btn-play-pause"),
    btnStepBack: document.getElementById("btn-step-back"),
    btnStepForward: document.getElementById("btn-step-forward"),
    btnSkipEnd: document.getElementById("btn-skip-end"),
    timelineSlider: document.getElementById("timeline-slider"),
    stepCounter: document.getElementById("step-counter"),
    speedSlider: document.getElementById("speed-slider"),
    speedReadout: document.getElementById("speed-readout"),

    statTime: document.getElementById("stat-time"),
    statRevisions: document.getElementById("stat-revisions"),
    statBacktracks: document.getElementById("stat-backtracks"),
    statMethod: document.getElementById("stat-method"),

    tabBtns: document.querySelectorAll(".tab-btn"),
    tabPanes: document.querySelectorAll(".tab-pane"),
    logCountBadge: document.getElementById("log-count-badge"),
    filterBtns: document.querySelectorAll(".filter-btn"),
    logList: document.getElementById("log-list"),
    btnExportTraceQuick: document.getElementById("btn-export-trace-quick"),

    treeCellSelect: document.getElementById("tree-cell-select"),
    treeFollowStep: document.getElementById("tree-follow-step"),
    treeMeta: document.getElementById("tree-meta"),
    treeCanvasWrap: document.getElementById("tree-canvas-wrap"),
    btnExportTxt: document.getElementById("btn-export-txt"),
    btnExportSvg: document.getElementById("btn-export-svg"),
    btnExportPng: document.getElementById("btn-export-png"),

    benchRuns: document.getElementById("bench-runs"),
    btnRunBenchmark: document.getElementById("btn-run-benchmark"),
    btnCopyMarkdown: document.getElementById("btn-copy-markdown"),
    benchmarkBody: document.getElementById("benchmark-body"),
  };

  const cellEls = [];

  // ---------------------------------------------------------------------------
  // Utilities
  // ---------------------------------------------------------------------------

  function createEmptyBoard() {
    return Array.from({ length: 9 }, () => Array(9).fill(0));
  }

  function cloneBoard(board) {
    return board.map((row) => row.slice());
  }

  function cloneDomains(domains) {
    const out = {};
    for (const key in domains) {
      out[key] = domains[key].slice();
    }
    return out;
  }

  function cellKey(r, c) {
    return `${r},${c}`;
  }

  function fmtCoord(cell) {
    return `(${cell[0]},${cell[1]})`;
  }

  function computeLocalDomains(board) {
    // Only used as a clean fallback before /api/solve runs; never solves or propagates.
    const domains = {};
    for (let r = 0; r < 9; r++) {
      for (let c = 0; c < 9; c++) {
        domains[cellKey(r, c)] = board[r][c] !== 0 ? [board[r][c]] : [1, 2, 3, 4, 5, 6, 7, 8, 9];
      }
    }
    return domains;
  }

  function setStatus(message, tone = "neutral") {
    dom.statusText.textContent = message;
    dom.statusBanner.setAttribute("data-tone", tone);
  }

  async function apiGet(url) {
    if (window.sudokuRequest) return window.sudokuRequest(url, {});
    const res = await fetch(url);
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || `HTTP ${res.status}`);
    }
    return data;
  }

  async function apiPost(url, body) {
    if (window.sudokuRequest) return window.sudokuRequest(url, body);
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || `HTTP ${res.status}`);
    }
    return data;
  }

  // ---------------------------------------------------------------------------
  // Initialization
  // ---------------------------------------------------------------------------

  function buildGridDOM() {
    const frag = document.createDocumentFragment();
    for (let r = 0; r < 9; r++) {
      const rowEls = [];
      for (let c = 0; c < 9; c++) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "cell";
        btn.dataset.row = String(r);
        btn.dataset.col = String(c);
        btn.setAttribute("role", "gridcell");
        btn.setAttribute("aria-label", `Row ${r + 1} Column ${c + 1}`);
        btn.addEventListener("click", () => handleCellClick(r, c));
        frag.appendChild(btn);
        rowEls.push(btn);
      }
      cellEls.push(rowEls);
    }
    dom.sudokuGrid.appendChild(frag);
  }

  function populateTreeCellSelect() {
    const frag = document.createDocumentFragment();
    for (let r = 0; r < 9; r++) {
      for (let c = 0; c < 9; c++) {
        const opt = document.createElement("option");
        opt.value = cellKey(r, c);
        opt.textContent = `(${r}, ${c})`;
        frag.appendChild(opt);
      }
    }
    dom.treeCellSelect.appendChild(frag);
    dom.treeCellSelect.value = state.treeRootCell;
  }

  // ---------------------------------------------------------------------------
  // Checkpointed Trace Reconstruction (Exact Forward & Backward Scrubbing)
  // ---------------------------------------------------------------------------

  function applyTraceStep(snapshot, step) {
    if (step.type === "ac3") {
      const [xi] = step.arc;
      const key = cellKey(xi[0], xi[1]);
      snapshot.domains[key] = step.remaining.slice();
      if (step.assigned !== null && step.assigned !== undefined) {
        snapshot.board[xi[0]][xi[1]] = step.assigned;
      } else if (step.remaining.length !== 1) {
        snapshot.board[xi[0]][xi[1]] = 0;
      }
      return;
    }

    if (step.type === "guess") {
      snapshot.branchStack.push({
        board: cloneBoard(snapshot.board),
        domains: cloneDomains(snapshot.domains),
      });
      const [r, c] = step.cell;
      const key = cellKey(r, c);
      snapshot.domains[key] = [step.value];
      snapshot.board[r][c] = step.value;
      return;
    }

    if (step.type === "backtrack") {
      const prev = snapshot.branchStack.pop();
      if (prev) {
        snapshot.board = prev.board;
        snapshot.domains = prev.domains;
      }
    }
  }

  function buildCheckpoints(initialBoard, initialDomains, steps) {
    const checkpoints = [];
    const sim = {
      board: cloneBoard(initialBoard),
      domains: cloneDomains(initialDomains),
      branchStack: [],
    };

    for (let i = 0; i <= steps.length; i++) {
      if (i % CHECKPOINT_INTERVAL === 0) {
        checkpoints.push({
          stepIndex: i,
          board: cloneBoard(sim.board),
          domains: cloneDomains(sim.domains),
          branchStack: sim.branchStack.map((frame) => ({
            board: cloneBoard(frame.board),
            domains: cloneDomains(frame.domains),
          })),
        });
      }
      if (i < steps.length) {
        applyTraceStep(sim, steps[i]);
      }
    }
    return checkpoints;
  }

  function getStateAtStep(targetIdx) {
    if (!state.trace) {
      return {
        board: cloneBoard(state.currentBoard),
        domains: state.initialDomains ? cloneDomains(state.initialDomains) : computeLocalDomains(state.currentBoard),
        activeStep: null,
      };
    }

    const steps = state.trace.steps;
    const clamped = Math.max(0, Math.min(targetIdx, steps.length));
    const cpIdx = Math.floor(clamped / CHECKPOINT_INTERVAL);
    const cp = state.checkpoints[cpIdx];

    const sim = {
      board: cloneBoard(cp.board),
      domains: cloneDomains(cp.domains),
      branchStack: cp.branchStack.map((frame) => ({
        board: cloneBoard(frame.board),
        domains: cloneDomains(frame.domains),
      })),
    };

    for (let i = cp.stepIndex; i < clamped; i++) {
      applyTraceStep(sim, steps[i]);
    }

    return {
      board: sim.board,
      domains: sim.domains,
      activeStep: clamped > 0 ? steps[clamped - 1] : null,
    };
  }

  // ---------------------------------------------------------------------------
  // Rendering: Board, Candidate Domains, SVG Arc Overlay
  // ---------------------------------------------------------------------------

  function renderBoard() {
    const isTraceView = (state.mode === "solver" || state.mode === "custom") && state.trace !== null;
    const frame = isTraceView
      ? getStateAtStep(state.stepIndex)
      : {
          board: state.currentBoard,
          domains: state.initialDomains || computeLocalDomains(state.currentBoard),
          activeStep: null,
        };

    const board = frame.board;
    const domains = frame.domains;
    const activeStep = frame.activeStep;

    let arcSourceKey = null;
    let arcTargetKey = null;
    let assignedKey = null;
    let guessKey = null;
    let backtrackKey = null;
    let prunedMap = null;

    if (activeStep) {
      if (activeStep.type === "ac3") {
        const [xi, xj] = activeStep.arc;
        arcTargetKey = cellKey(xi[0], xi[1]);
        arcSourceKey = cellKey(xj[0], xj[1]);
        if (activeStep.conflict) {
          backtrackKey = arcTargetKey;
        } else if (activeStep.assigned !== null && activeStep.assigned !== undefined) {
          assignedKey = arcTargetKey;
        }
        if (activeStep.removed && activeStep.removed.length > 0) {
          prunedMap = { key: arcTargetKey, values: new Set(activeStep.removed) };
        }
      } else if (activeStep.type === "guess") {
        guessKey = cellKey(activeStep.cell[0], activeStep.cell[1]);
      } else if (activeStep.type === "backtrack") {
        backtrackKey = cellKey(activeStep.cell[0], activeStep.cell[1]);
      }
    }

    const sel = state.selectedCell;
    const selBoxR = sel ? Math.floor(sel[0] / 3) : -1;
    const selBoxC = sel ? Math.floor(sel[1] / 3) : -1;

    for (let r = 0; r < 9; r++) {
      for (let c = 0; c < 9; c++) {
        const el = cellEls[r][c];
        const key = cellKey(r, c);
        const val = board[r][c];
        const isClue = state.mode !== "custom" && state.initialBoard[r][c] !== 0;

        // Build clean class list
        const classes = ["cell"];
        if (isClue) classes.push("is-clue");
        else if (val !== 0 && (state.mode === "custom" || state.mode === "play")) classes.push("is-user");

        if (sel && sel[0] === r && sel[1] === c) {
          classes.push("is-selected");
        } else if (
          sel &&
          (state.mode === "custom" || state.mode === "play") &&
          (sel[0] === r || sel[1] === c || (Math.floor(r / 3) === selBoxR && Math.floor(c / 3) === selBoxC))
        ) {
          classes.push("is-peer");
        }

        if (state.conflictCells.has(key)) classes.push("is-conflict");
        if (key === arcSourceKey) classes.push("is-arc-source");
        if (key === arcTargetKey && key !== assignedKey && key !== backtrackKey) classes.push("is-arc-target");
        if (key === assignedKey) classes.push("is-assigned");
        if (key === guessKey) classes.push("is-guess");
        if (key === backtrackKey) classes.push("is-backtrack");

        if (
          state.mode === "play" &&
          state.checkAgainstSolution &&
          state.solutionBoard &&
          !isClue &&
          val !== 0 &&
          !state.conflictCells.has(key)
        ) {
          if (state.solutionBoard[r][c] === val) {
            classes.push("is-check-correct");
          } else {
            classes.push("is-check-wrong");
          }
        }

        el.className = classes.join(" ");

        // Cell inner content
        if (val !== 0) {
          el.innerHTML = `<span class="cell-digit">${val}</span>`;
        } else if (state.showDomains && state.mode !== "play" && domains[key]) {
          const remainingSet = new Set(domains[key]);
          const prunedSet = prunedMap && prunedMap.key === key ? prunedMap.values : null;
          let html = '<div class="domain-grid">';
          for (let d = 1; d <= 9; d++) {
            if (prunedSet && prunedSet.has(d)) {
              html += `<span class="cand is-pruned">${d}</span>`;
            } else if (remainingSet.has(d)) {
              html += `<span class="cand">${d}</span>`;
            } else {
              html += `<span class="cand"></span>`;
            }
          }
          html += "</div>";
          el.innerHTML = html;
        } else {
          el.innerHTML = "";
        }
      }
    }

    renderArcOverlay(activeStep);
    updateStepBanner(activeStep);
  }

  function renderArcOverlay(activeStep) {
    const svg = dom.arcLayer;
    svg.innerHTML = "";
    if (!activeStep || activeStep.type !== "ac3") return;

    const [xi, xj] = activeStep.arc;
    const x1 = xi[1] * 100 + 50;
    const y1 = xi[0] * 100 + 50;
    const x2 = xj[1] * 100 + 50;
    const y2 = xj[0] * 100 + 50;

    const dx = x1 - x2;
    const dy = y1 - y2;
    const dist = Math.hypot(dx, dy);
    if (dist < 1) return;

    const trimStart = Math.min(26, dist * 0.25);
    const trimEnd = Math.min(28, dist * 0.25);
    const ux = dx / dist;
    const uy = dy / dist;

    const sx = x2 + ux * trimStart;
    const sy = y2 + uy * trimStart;
    const ex = x1 - ux * trimEnd;
    const ey = y1 - uy * trimEnd;

    let stroke = "var(--arc-normal)";
    let markerId = "url(#arrow-ac3)";
    if (activeStep.conflict) {
      stroke = "var(--rose)";
      markerId = "url(#arrow-conflict)";
    } else if (activeStep.assigned !== null && activeStep.assigned !== undefined) {
      stroke = "var(--emerald)";
      markerId = "url(#arrow-assigned)";
    }

    const ns = "http://www.w3.org/2000/svg";

    const srcRing = document.createElementNS(ns, "circle");
    srcRing.setAttribute("cx", String(x2));
    srcRing.setAttribute("cy", String(y2));
    srcRing.setAttribute("r", "34");
    srcRing.setAttribute("fill", "none");
    srcRing.setAttribute("stroke", "var(--cyan)");
    srcRing.setAttribute("stroke-width", "3");
    srcRing.setAttribute("stroke-opacity", "0.55");
    svg.appendChild(srcRing);

    const line = document.createElementNS(ns, "line");
    line.setAttribute("x1", sx.toFixed(1));
    line.setAttribute("y1", sy.toFixed(1));
    line.setAttribute("x2", ex.toFixed(1));
    line.setAttribute("y2", ey.toFixed(1));
    line.setAttribute("stroke", stroke);
    line.setAttribute("class", "arc-line");
    line.setAttribute("marker-end", markerId);
    svg.appendChild(line);
  }

  function updateStepBanner(activeStep) {
    if (!state.trace || state.mode === "play") return;

    if (!activeStep) {
      if (state.stepIndex === 0 && state.trace.steps.length > 0) {
        setStatus(
          `Trace ready (${state.trace.steps.length} steps). Press Play or scrub the timeline.`,
          "info"
        );
      }
      return;
    }

    if (activeStep.type === "ac3") {
      const [xi, xj] = activeStep.arc;
      const removed = activeStep.removed.join(", ");
      if (activeStep.conflict) {
        setStatus(
          `Conflict at ${fmtCoord(xi)} from ${fmtCoord(xj)}: removed {${removed}}, domain is empty.`,
          "error"
        );
      } else if (activeStep.assigned !== null && activeStep.assigned !== undefined) {
        setStatus(
          `Arc ${fmtCoord(xi)} <- ${fmtCoord(xj)}: removed {${removed}}, assigned ${activeStep.assigned}.`,
          "success"
        );
      } else {
        setStatus(
          `Arc ${fmtCoord(xi)} <- ${fmtCoord(xj)}: pruned {${removed}}, remaining {${activeStep.remaining.join(", ")}}.`,
          "info"
        );
      }
      return;
    }

    if (activeStep.type === "guess") {
      setStatus(
        `MRV guess at ${fmtCoord(activeStep.cell)} = ${activeStep.value} (from {${activeStep.domain_before.join(", ")}}).`,
        "info"
      );
      return;
    }

    if (activeStep.type === "backtrack") {
      setStatus(
        `Backtrack: ${fmtCoord(activeStep.cell)} != ${activeStep.value}, restoring previous state.`,
        "warn"
      );
    }
  }

  // ---------------------------------------------------------------------------
  // Playback Controls & Live AC-3 Log
  // ---------------------------------------------------------------------------

  function stopPlayback() {
    state.isPlaying = false;
    if (state.playTimerId !== null) {
      clearTimeout(state.playTimerId);
      state.playTimerId = null;
    }
    dom.btnPlayPause.textContent = "Play";
  }

  function startPlayback() {
    if (!state.trace || state.trace.steps.length === 0) return;
    if (state.stepIndex >= state.trace.steps.length) {
      state.stepIndex = 0;
    }
    state.isPlaying = true;
    dom.btnPlayPause.textContent = "Pause";
    scheduleNextStep();
  }

  function scheduleNextStep() {
    if (!state.isPlaying || !state.trace) return;
    state.playTimerId = setTimeout(() => {
      if (!state.isPlaying || !state.trace) return;
      if (state.stepIndex < state.trace.steps.length) {
        jumpToStep(state.stepIndex + 1, { fromPlayback: true });
        if (state.stepIndex < state.trace.steps.length) {
          scheduleNextStep();
        } else {
          finishPlaybackBanner();
          stopPlayback();
        }
      } else {
        stopPlayback();
      }
    }, state.speedMs);
  }

  function finishPlaybackBanner() {
    if (!state.trace) return;
    if (state.trace.solved) {
      const method = state.trace.solved_by_ac3_only
        ? "AC-3 propagation alone"
        : `AC-3 + Backtracking (${state.trace.backtracks} backtracks)`;
      setStatus(
        `Solved via ${method} in ${state.trace.elapsed_ms.toFixed(2)} ms (${state.trace.ac3_revisions} revisions).`,
        "success"
      );
    } else {
      setStatus("No solution exists for this board.", "error");
    }
  }

  function jumpToStep(index, opts = {}) {
    if (!state.trace) return;
    if (!opts.fromPlayback) {
      stopPlayback();
    }
    const maxStep = state.trace.steps.length;
    state.stepIndex = Math.max(0, Math.min(index, maxStep));

    dom.timelineSlider.value = String(state.stepIndex);
    dom.stepCounter.textContent = `${state.stepIndex} / ${maxStep}`;

    // Update tree root cell if Follow active step is enabled
    if (state.stepIndex > 0 && state.followStepInTree) {
      const s = state.trace.steps[state.stepIndex - 1];
      const cell = s.type === "ac3" ? s.arc[0] : s.cell;
      state.treeRootCell = cellKey(cell[0], cell[1]);
      dom.treeCellSelect.value = state.treeRootCell;
    }

    renderBoard();
    highlightCurrentLogItem();

    if (!opts.fromPlayback && state.stepIndex === maxStep && maxStep > 0) {
      finishPlaybackBanner();
    }
    if (document.getElementById("tab-tree").classList.contains("is-active")) {
      renderDependencyTree();
    }
  }

  function updatePlaybackChrome() {
    const hasSteps = Boolean(state.trace && state.trace.steps.length > 0);
    const total = hasSteps ? state.trace.steps.length : 0;

    dom.btnPlayPause.disabled = !hasSteps;
    dom.btnStepBack.disabled = !hasSteps;
    dom.btnStepForward.disabled = !hasSteps;
    dom.btnSkipEnd.disabled = !hasSteps;
    dom.timelineSlider.disabled = !hasSteps;
    dom.timelineSlider.max = String(total);
    dom.timelineSlider.value = String(state.stepIndex);
    dom.stepCounter.textContent = `${state.stepIndex} / ${total}`;

    if (state.trace) {
      dom.statTime.textContent = `${state.trace.elapsed_ms.toFixed(2)} ms`;
      dom.statRevisions.textContent = String(state.trace.ac3_revisions);
      dom.statBacktracks.textContent = String(state.trace.backtracks);
      dom.statMethod.textContent = !state.trace.solved
        ? "Unsolvable"
        : state.trace.solved_by_ac3_only
          ? "AC-3 only"
          : "AC-3 + MRV";
    } else {
      dom.statTime.textContent = "0.00 ms";
      dom.statRevisions.textContent = "0";
      dom.statBacktracks.textContent = "0";
      dom.statMethod.textContent = "Pending";
    }
  }

  function renderLogList() {
    const container = dom.logList;
    if (!state.trace || state.trace.steps.length === 0) {
      dom.logCountBadge.textContent = "0";
      container.innerHTML =
        '<div class="empty-state">Run <strong>Animate solve</strong> or <strong>Instant solve</strong> to inspect every AC-3 arc revision, MRV guess, and backtrack in chronological order.</div>';
      return;
    }

    const steps = state.trace.steps;
    dom.logCountBadge.textContent = String(steps.length);
    const frag = document.createDocumentFragment();
    let visibleCount = 0;

    for (let i = 0; i < steps.length; i++) {
      const s = steps[i];
      if (state.logFilter === "assigned") {
        if (s.type !== "ac3" || (s.assigned === null && !s.conflict)) continue;
      } else if (state.logFilter === "search") {
        if (s.type !== "guess" && s.type !== "backtrack") continue;
      }

      visibleCount++;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "log-item";
      btn.dataset.step = String(i + 1);

      let badgeClass = "badge-ac3";
      let badgeText = "AC-3";
      let detailHtml = "";

      if (s.type === "ac3") {
        const [xi, xj] = s.arc;
        if (s.conflict) {
          badgeClass = "badge-conflict";
          badgeText = "CONFLICT";
          detailHtml = `<strong>${fmtCoord(xi)} &lt;- ${fmtCoord(xj)}</strong> removed {${s.removed.join(",")}} (empty)`;
        } else if (s.assigned !== null && s.assigned !== undefined) {
          badgeClass = "badge-assigned";
          badgeText = "ASSIGNED";
          detailHtml = `<strong>${fmtCoord(xi)} = ${s.assigned}</strong> via ${fmtCoord(xj)} (-{${s.removed.join(",")}})`;
        } else {
          detailHtml = `<strong>${fmtCoord(xi)} &lt;- ${fmtCoord(xj)}</strong> -{${s.removed.join(",")}} &rarr; {${s.remaining.join(",")}}`;
        }
      } else if (s.type === "guess") {
        badgeClass = "badge-guess";
        badgeText = "GUESS";
        detailHtml = `<strong>MRV ${fmtCoord(s.cell)} = ${s.value}</strong> from {${s.domain_before.join(",")}}`;
      } else if (s.type === "backtrack") {
        badgeClass = "badge-backtrack";
        badgeText = "BACKTRACK";
        detailHtml = `<strong>${fmtCoord(s.cell)} != ${s.value}</strong> dead end, unwind branch`;
      }

      btn.innerHTML = `
        <span class="log-step mono tabular-nums">#${i + 1}</span>
        <span class="badge ${badgeClass}">${badgeText}</span>
        <span class="log-detail mono">${detailHtml}</span>
      `;
      btn.addEventListener("click", () => jumpToStep(i + 1));
      frag.appendChild(btn);
    }

    container.innerHTML = "";
    if (visibleCount === 0) {
      container.innerHTML = '<div class="empty-state">No steps match this filter for the current puzzle.</div>';
    } else {
      container.appendChild(frag);
      highlightCurrentLogItem();
    }
  }

  function highlightCurrentLogItem() {
    const items = dom.logList.querySelectorAll(".log-item");
    let currentEl = null;
    for (const el of items) {
      const stepNum = Number(el.dataset.step);
      const isCurrent = stepNum === state.stepIndex;
      el.classList.toggle("is-current", isCurrent);
      if (isCurrent) currentEl = el;
    }

    if (currentEl) {
      // Keep scroll strictly inside the log container
      const top = currentEl.offsetTop;
      const bottom = top + currentEl.offsetHeight;
      const viewTop = dom.logList.scrollTop;
      const viewBottom = viewTop + dom.logList.clientHeight;
      if (top < viewTop) {
        dom.logList.scrollTop = top - 6;
      } else if (bottom > viewBottom) {
        dom.logList.scrollTop = bottom - dom.logList.clientHeight + 6;
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Tab 2: AC-3 Dependency Tree (SVG + Trace/SVG/PNG Exports)
  // ---------------------------------------------------------------------------

  function buildCascadeTree(rootCellKey, anchorStepIdx) {
    if (!state.trace || !state.trace.steps.length) return null;
    const steps = state.trace.steps;

    // Locate starting AC-3 step for rootCellKey
    let rootIdx = -1;
    if (anchorStepIdx > 0 && anchorStepIdx <= steps.length) {
      const active = steps[anchorStepIdx - 1];
      if (active.type === "ac3" && cellKey(active.arc[0][0], active.arc[0][1]) === rootCellKey) {
        rootIdx = anchorStepIdx - 1;
      }
    }
    if (rootIdx === -1) {
      rootIdx = steps.findIndex(
        (s) => s.type === "ac3" && cellKey(s.arc[0][0], s.arc[0][1]) === rootCellKey
      );
    }
    if (rootIdx === -1) return null;

    const MAX_DEPTH = 3;
    const MAX_NODES = 16;
    let nodeCount = 0;

    function makeNode(stepIdx, depth, edgeLabel) {
      const s = steps[stepIdx];
      nodeCount++;
      const xi = s.arc[0];
      const node = {
        stepIdx,
        cellKey: cellKey(xi[0], xi[1]),
        coord: fmtCoord(xi),
        via: fmtCoord(s.arc[1]),
        removed: s.removed,
        remaining: s.remaining,
        assigned: s.assigned,
        conflict: s.conflict,
        edgeLabel: edgeLabel || "",
        children: [],
      };

      if (depth >= MAX_DEPTH || nodeCount >= MAX_NODES || !s.requeued || s.requeued.length === 0) {
        return node;
      }

      const seenChildCells = new Set();
      for (const reqArc of s.requeued) {
        if (nodeCount >= MAX_NODES) break;
        const [xk, parentXi] = reqArc;
        const xkKey = cellKey(xk[0], xk[1]);
        if (seenChildCells.has(xkKey)) continue;

        // Find the next AC-3 step caused by this requeued arc (xk <- parentXi)
        for (let j = stepIdx + 1; j < steps.length; j++) {
          const cand = steps[j];
          if (cand.type === "backtrack") break;
          if (
            cand.type === "ac3" &&
            cand.arc[0][0] === xk[0] &&
            cand.arc[0][1] === xk[1] &&
            cand.arc[1][0] === parentXi[0] &&
            cand.arc[1][1] === parentXi[1]
          ) {
            seenChildCells.add(xkKey);
            const label = `-${cand.removed.join(",")}`;
            node.children.push(makeNode(j, depth + 1, label));
            break;
          }
        }
      }
      return node;
    }

    return makeNode(rootIdx, 0, "");
  }

  function layoutTreeNodes(root) {
    // Simple tidy leaf-spacing layout
    const NODE_W = 148;
    const NODE_H = 54;
    const H_GAP = 18;
    const V_GAP = 54;

    let leafCounter = 0;
    const allNodes = [];
    const edges = [];
    let maxDepth = 0;

    function walk(node, depth) {
      maxDepth = Math.max(maxDepth, depth);
      node.depth = depth;
      if (node.children.length === 0) {
        node.x = leafCounter * (NODE_W + H_GAP);
        leafCounter++;
      } else {
        for (const ch of node.children) {
          walk(ch, depth + 1);
          edges.push({ from: node, to: ch, label: ch.edgeLabel });
        }
        const first = node.children[0];
        const last = node.children[node.children.length - 1];
        node.x = (first.x + last.x) / 2;
      }
      node.y = depth * (NODE_H + V_GAP);
      allNodes.push(node);
    }

    walk(root, 0);
    const width = Math.max(360, leafCounter * (NODE_W + H_GAP) + 24);
    const height = (maxDepth + 1) * (NODE_H + V_GAP) + 12;
    return { allNodes, edges, width, height, NODE_W, NODE_H };
  }

  function renderDependencyTree() {
    if (!state.trace || state.trace.steps.length === 0) {
      state.lastTreeSvgMarkup = "";
      dom.treeMeta.textContent =
        "Select a cell or run a solve trace to view downstream AC-3 propagation via requeued arcs.";
      dom.treeCanvasWrap.innerHTML =
        '<div class="empty-state">No trace loaded yet. Solve a board to visualize how domain reductions cascade across neighboring cells.</div>';
      return;
    }

    const root = buildCascadeTree(state.treeRootCell, state.stepIndex);
    if (!root) {
      state.lastTreeSvgMarkup = "";
      dom.treeMeta.textContent = `Cell (${state.treeRootCell.replace(",", ", ")}) had no AC-3 domain reductions in this trace.`;
      dom.treeCanvasWrap.innerHTML =
        '<div class="empty-state">This cell was either a pre-filled clue or its domain was never pruned by AC-3. Choose another cell or step through the trace.</div>';
      return;
    }

    const { allNodes, edges, width, height, NODE_W, NODE_H } = layoutTreeNodes(root);
    dom.treeMeta.textContent = `Showing cascade from Step #${root.stepIdx + 1} at ${root.coord} (${allNodes.length} nodes across requeued neighbor arcs). Click any node to jump.`;

    // Resolve concrete colors from current theme so SVG export is self-contained
    const cs = getComputedStyle(dom.html);
    const bgSurface = cs.getPropertyValue("--bg-elevated").trim();
    const borderCol = cs.getPropertyValue("--border-strong").trim();
    const textMain = cs.getPropertyValue("--text-primary").trim();
    const textSub = cs.getPropertyValue("--text-secondary").trim();
    const cyan = cs.getPropertyValue("--cyan").trim();
    const emerald = cs.getPropertyValue("--emerald").trim();
    const rose = cs.getPropertyValue("--rose").trim();
    const indigo = cs.getPropertyValue("--indigo").trim();

    const padX = 12;
    const padY = 12;
    const svgW = width + padX * 2;
    const svgH = height + padY * 2;

    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("xmlns", ns);
    svg.setAttribute("class", "tree-svg");
    svg.setAttribute("width", String(svgW));
    svg.setAttribute("height", String(svgH));
    svg.setAttribute("viewBox", `0 0 ${svgW} ${svgH}`);

    // Edges
    for (const edge of edges) {
      const x1 = padX + edge.from.x + NODE_W / 2;
      const y1 = padY + edge.from.y + NODE_H;
      const x2 = padX + edge.to.x + NODE_W / 2;
      const y2 = padY + edge.to.y;
      const midY = (y1 + y2) / 2;

      const path = document.createElementNS(ns, "path");
      path.setAttribute("d", `M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}`);
      path.setAttribute("fill", "none");
      path.setAttribute("stroke", borderCol);
      path.setAttribute("stroke-width", "1.6");
      svg.appendChild(path);

      if (edge.label) {
        const lbl = document.createElementNS(ns, "text");
        lbl.setAttribute("x", String((x1 + x2) / 2));
        lbl.setAttribute("y", String(midY - 4));
        lbl.setAttribute("text-anchor", "middle");
        lbl.setAttribute("font-family", "ui-monospace, Menlo, monospace");
        lbl.setAttribute("font-size", "10");
        lbl.setAttribute("fill", rose);
        lbl.textContent = edge.label;
        svg.appendChild(lbl);
      }
    }

    // Nodes
    for (const node of allNodes) {
      const g = document.createElementNS(ns, "g");
      g.setAttribute("class", "tree-node-group");
      g.setAttribute("transform", `translate(${padX + node.x}, ${padY + node.y})`);

      const isActive = node.stepIdx + 1 === state.stepIndex;
      let strokeCol = cyan;
      let statusLabel = `-${node.removed.join(",")}`;
      if (node.conflict) {
        strokeCol = rose;
        statusLabel = "CONFLICT";
      } else if (node.assigned !== null && node.assigned !== undefined) {
        strokeCol = emerald;
        statusLabel = `= ${node.assigned}`;
      }
      if (isActive) strokeCol = indigo;

      const rect = document.createElementNS(ns, "rect");
      rect.setAttribute("width", String(NODE_W));
      rect.setAttribute("height", String(NODE_H));
      rect.setAttribute("rx", "8");
      rect.setAttribute("fill", bgSurface);
      rect.setAttribute("stroke", strokeCol);
      rect.setAttribute("stroke-width", isActive ? "2.4" : "1.3");
      g.appendChild(rect);

      const title = document.createElementNS(ns, "text");
      title.setAttribute("x", "10");
      title.setAttribute("y", "20");
      title.setAttribute("font-family", "ui-monospace, Menlo, monospace");
      title.setAttribute("font-size", "11.5");
      title.setAttribute("font-weight", "700");
      title.setAttribute("fill", textMain);
      title.textContent = `#${node.stepIdx + 1} ${node.coord}`;
      g.appendChild(title);

      const badge = document.createElementNS(ns, "text");
      badge.setAttribute("x", String(NODE_W - 10));
      badge.setAttribute("y", "20");
      badge.setAttribute("text-anchor", "end");
      badge.setAttribute("font-family", "ui-monospace, Menlo, monospace");
      badge.setAttribute("font-size", "10.5");
      badge.setAttribute("font-weight", "600");
      badge.setAttribute("fill", strokeCol);
      badge.textContent = statusLabel;
      g.appendChild(badge);

      const sub = document.createElementNS(ns, "text");
      sub.setAttribute("x", "10");
      sub.setAttribute("y", "39");
      sub.setAttribute("font-family", "ui-monospace, Menlo, monospace");
      sub.setAttribute("font-size", "10.5");
      sub.setAttribute("fill", textSub);
      const remTxt = node.remaining.length ? `{${node.remaining.join(",")}}` : "{}";
      sub.textContent = `D = ${remTxt}`;
      g.appendChild(sub);

      g.addEventListener("click", () => {
        state.selectedCell = [Number(node.cellKey.split(",")[0]), Number(node.cellKey.split(",")[1])];
        jumpToStep(node.stepIdx + 1);
      });
      svg.appendChild(g);
    }

    dom.treeCanvasWrap.innerHTML = "";
    dom.treeCanvasWrap.appendChild(svg);
    state.lastTreeSvgMarkup = new XMLSerializer().serializeToString(svg);
  }

  function exportTraceTxt() {
    if (!state.trace || !state.trace.steps.length) {
      setStatus("Solve a board first to export the AC-3 trace.", "warn");
      return;
    }
    const lines = [
      `Sudoku CSP Trace (${state.trace.steps.length} steps)`,
      `Solved: ${state.trace.solved} | Method: ${state.trace.solved_by_ac3_only ? "AC-3 only" : "AC-3 + MRV Backtracking"}`,
      `Time: ${state.trace.elapsed_ms.toFixed(2)} ms | AC-3 revisions: ${state.trace.ac3_revisions} | Backtracks: ${state.trace.backtracks}`,
      "------------------------------------------------------------------------",
    ];
    state.trace.steps.forEach((s, idx) => {
      const n = idx + 1;
      if (s.type === "ac3") {
        const [xi, xj] = s.arc;
        let line = `Step ${n}: Arc ${fmtCoord(xi)} <- ${fmtCoord(xj)} | removed [${s.removed.join(", ")}] | D[${fmtCoord(xi)}] = [${s.remaining.join(", ")}]`;
        if (s.conflict) line += " [CONFLICT: domain empty]";
        else if (s.assigned !== null && s.assigned !== undefined) line += ` [ASSIGNED ${fmtCoord(xi)} = ${s.assigned}]`;
        lines.push(line);
      } else if (s.type === "guess") {
        lines.push(`Step ${n}: MRV GUESS ${fmtCoord(s.cell)} = ${s.value} from [${s.domain_before.join(", ")}]`);
      } else if (s.type === "backtrack") {
        lines.push(`Step ${n}: BACKTRACK ${fmtCoord(s.cell)} != ${s.value}`);
      }
    });

    downloadBlob(new Blob([lines.join("\n")], { type: "text/plain;charset=utf-8" }), "ac3_trace.txt");
    setStatus("Downloaded ac3_trace.txt.", "success");
  }

  function exportTreeSvg() {
    if (!state.lastTreeSvgMarkup) {
      setStatus("Render a dependency tree first before exporting.", "warn");
      return;
    }
    downloadBlob(new Blob([state.lastTreeSvgMarkup], { type: "image/svg+xml;charset=utf-8" }), "ac3_dependency_tree.svg");
    setStatus("Downloaded ac3_dependency_tree.svg.", "success");
  }

  function exportTreePng() {
    const svgEl = dom.treeCanvasWrap.querySelector("svg");
    if (!svgEl || !state.lastTreeSvgMarkup) {
      setStatus("Render a dependency tree first before exporting.", "warn");
      return;
    }
    const w = Number(svgEl.getAttribute("width")) || 600;
    const h = Number(svgEl.getAttribute("height")) || 320;
    const scale = 2;
    const canvas = document.createElement("canvas");
    canvas.width = w * scale;
    canvas.height = h * scale;
    const ctx = canvas.getContext("2d");
    const bgCanvas = getComputedStyle(dom.html).getPropertyValue("--bg-canvas").trim();

    const img = new Image();
    const svgBlob = new Blob([state.lastTreeSvgMarkup], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(svgBlob);
    img.onload = () => {
      ctx.fillStyle = bgCanvas;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.scale(scale, scale);
      ctx.drawImage(img, 0, 0);
      URL.revokeObjectURL(url);
      canvas.toBlob((pngBlob) => {
        if (pngBlob) {
          downloadBlob(pngBlob, "ac3_dependency_tree.png");
          setStatus("Downloaded ac3_dependency_tree.png.", "success");
        }
      }, "image/png");
    };
    img.src = url;
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  // ---------------------------------------------------------------------------
  // Mode 1: AI Solver Actions
  // ---------------------------------------------------------------------------

  async function loadSolverPuzzle() {
    stopPlayback();
    const source = dom.solverDifficulty.value;
    setStatus(`Loading ${source} puzzle...`, "info");

    try {
      if (source === "sample") {
        const board = await apiGet("/api/sample");
        state.initialBoard = cloneBoard(board);
        state.solutionBoard = null;
        setStatus("Sample puzzle loaded. Click Animate solve to watch AC-3 propagation.", "neutral");
      } else {
        const data = await apiPost("/api/generate", { difficulty: source });
        state.initialBoard = cloneBoard(data.puzzle);
        state.solutionBoard = data.solution;
        setStatus(`Generated ${source} puzzle (${data.clues} clues). Ready to solve.`, "neutral");
      }
      resetBoardToInitial();
    } catch (err) {
      setStatus(`Failed to load puzzle: ${err.message}`, "error");
    }
  }

  function resetBoardToInitial() {
    stopPlayback();
    state.currentBoard = cloneBoard(state.initialBoard);
    state.initialDomains = computeLocalDomains(state.initialBoard);
    state.trace = null;
    state.checkpoints = [];
    state.stepIndex = 0;
    state.conflictCells.clear();
    updatePlaybackChrome();
    renderBoard();
    renderLogList();
    renderDependencyTree();
  }

  async function runSolve({ animate }) {
    stopPlayback();
    const boardToSolve = state.mode === "custom" ? state.currentBoard : state.initialBoard;
    setStatus("Running AC-3 & Backtracking (MRV) on Python backend...", "info");

    try {
      if (state.mode === "custom") {
        const valRes = await apiPost("/api/validate", { board: boardToSolve });
        if (!valRes.valid) {
          await highlightAllBoardConflicts(boardToSolve);
          setStatus(valRes.message, "error");
          return;
        }
        state.initialBoard = cloneBoard(boardToSolve);
      }

      const data = await apiPost("/api/solve", {
        board: boardToSolve,
        record_trace: true,
      });

      state.trace = data;
      state.initialDomains = data.domains;
      state.checkpoints = buildCheckpoints(boardToSolve, data.domains, data.steps);
      state.conflictCells.clear();
      state.stepIndex = 0;

      updatePlaybackChrome();
      renderLogList();

      if (!data.solved) {
        setStatus("Board has no valid Sudoku solution.", "error");
        renderBoard();
        return;
      }

      if (animate && data.steps.length > 0) {
        renderBoard();
        renderDependencyTree();
        startPlayback();
      } else {
        jumpToStep(data.steps.length);
        finishPlaybackBanner();
        renderDependencyTree();
      }
    } catch (err) {
      setStatus(`Solve failed: ${err.message}`, "error");
    }
  }

  // ---------------------------------------------------------------------------
  // Mode 2: Custom Input & Validation
  // ---------------------------------------------------------------------------

  function clearCustomBoard() {
    stopPlayback();
    state.initialBoard = createEmptyBoard();
    state.currentBoard = createEmptyBoard();
    state.initialDomains = computeLocalDomains(state.currentBoard);
    state.trace = null;
    state.checkpoints = [];
    state.stepIndex = 0;
    state.conflictCells.clear();
    updatePlaybackChrome();
    renderBoard();
    renderLogList();
    renderDependencyTree();
    setStatus("Board cleared. Click any cell and type 1 to 9, or paste an 81-character string.", "neutral");
  }

  function applyPastedBoard() {
    const cleaned = dom.pasteInput.value.trim().replace(/\s+/g, "");
    if (cleaned.length !== 81 || !/^[0-9.]{81}$/.test(cleaned)) {
      setStatus("Please enter exactly 81 characters using digits 1-9 and 0 or . for empty cells.", "error");
      return;
    }

    const board = createEmptyBoard();
    for (let i = 0; i < 81; i++) {
      const ch = cleaned[i];
      board[Math.floor(i / 9)][i % 9] = ch === "." ? 0 : Number(ch);
    }

    stopPlayback();
    state.initialBoard = cloneBoard(board);
    state.currentBoard = cloneBoard(board);
    state.initialDomains = computeLocalDomains(board);
    state.trace = null;
    state.checkpoints = [];
    state.stepIndex = 0;
    state.conflictCells.clear();
    dom.pasteDrawer.hidden = true;
    dom.btnTogglePaste.setAttribute("aria-expanded", "false");
    updatePlaybackChrome();
    renderBoard();
    renderLogList();
    setStatus("Loaded 81-character board. Click Validate board to verify solvability.", "info");
  }

  async function highlightAllBoardConflicts(board) {
    state.conflictCells.clear();
    for (let r = 0; r < 9; r++) {
      for (let c = 0; c < 9; c++) {
        const val = board[r][c];
        if (val === 0) continue;
        const res = await apiPost("/api/conflicts", { board, row: r, col: c, value: val });
        if (res.conflicts.length > 0) {
          state.conflictCells.add(cellKey(r, c));
          for (const [cr, cc] of res.conflicts) {
            state.conflictCells.add(cellKey(cr, cc));
          }
        }
      }
    }
    renderBoard();
  }

  async function validateCustomBoard() {
    stopPlayback();
    setStatus("Validating constraints and solvability...", "info");
    try {
      const res = await apiPost("/api/validate", { board: state.currentBoard });
      if (res.valid) {
        state.conflictCells.clear();
        state.solutionBoard = res.solution;
        renderBoard();
        setStatus(res.message, "success");
      } else {
        await highlightAllBoardConflicts(state.currentBoard);
        setStatus(res.message, "error");
      }
    } catch (err) {
      setStatus(`Validation error: ${err.message}`, "error");
    }
  }

  // ---------------------------------------------------------------------------
  // Mode 3: Interactive Play (Bonus)
  // ---------------------------------------------------------------------------

  async function loadPlayPuzzle() {
    stopPlayback();
    const diff = dom.playDifficulty.value;
    setStatus(`Generating ${diff} puzzle...`, "info");
    try {
      const data = await apiPost("/api/generate", { difficulty: diff });
      state.initialBoard = cloneBoard(data.puzzle);
      state.currentBoard = cloneBoard(data.puzzle);
      state.solutionBoard = data.solution;
      state.trace = null;
      state.conflictCells.clear();
      state.selectedCell = null;
      renderBoard();
      setStatus(`New ${diff} puzzle (${data.clues} clues). Select a cell and enter 1 to 9.`, "neutral");
    } catch (err) {
      setStatus(`Failed to generate puzzle: ${err.message}`, "error");
    }
  }

  function clearPlayEntries() {
    state.currentBoard = cloneBoard(state.initialBoard);
    state.conflictCells.clear();
    renderBoard();
    setStatus("Cleared your entries. Clues remain locked.", "neutral");
  }

  function formatConflictReason(r, c, conflicts) {
    const reasons = new Set();
    for (const [cr, cc] of conflicts) {
      if (cr === r) reasons.add(`Row ${r + 1}`);
      if (cc === c) reasons.add(`Column ${c + 1}`);
      if (Math.floor(cr / 3) === Math.floor(r / 3) && Math.floor(cc / 3) === Math.floor(c / 3)) {
        reasons.add(`Box ${Math.floor(r / 3) * 3 + Math.floor(c / 3) + 1}`);
      }
    }
    return Array.from(reasons).join(", ");
  }

  async function enterCellDigit(r, c, digit) {
    if (state.mode === "custom") {
      // Allow editing any cell in Custom Input mode; if a previous trace was active, clear trace
      if (state.trace) {
        state.trace = null;
        state.checkpoints = [];
        state.stepIndex = 0;
        updatePlaybackChrome();
        renderLogList();
      }
      state.currentBoard[r][c] = digit;
      if (digit === 0) {
        state.conflictCells.clear();
        renderBoard();
        return;
      }
      const res = await apiPost("/api/conflicts", { board: state.currentBoard, row: r, col: c, value: digit });
      state.conflictCells.clear();
      if (res.conflicts.length > 0) {
        state.conflictCells.add(cellKey(r, c));
        for (const [cr, cc] of res.conflicts) state.conflictCells.add(cellKey(cr, cc));
        setStatus(`Duplicate ${digit} in ${formatConflictReason(r, c, res.conflicts)}.`, "error");
      } else {
        setStatus(`Placed ${digit} at (${r}, ${c}).`, "neutral");
      }
      renderBoard();
      return;
    }

    if (state.mode === "play") {
      if (state.initialBoard[r][c] !== 0) {
        setStatus("Clue cells are locked in Interactive Play mode.", "warn");
        return;
      }
      state.currentBoard[r][c] = digit;

      if (digit === 0) {
        await refreshPlayConflicts();
        renderBoard();
        setStatus(`Cleared cell (${r}, ${c}).`, "neutral");
        return;
      }

      try {
        const res = await apiPost("/api/conflicts", { board: state.currentBoard, row: r, col: c, value: digit });
        await refreshPlayConflicts();
        renderBoard();

        if (res.conflicts.length > 0) {
          setStatus(
            `Conflict at (${r}, ${c}) with ${digit}: violates ${formatConflictReason(r, c, res.conflicts)}.`,
            "error"
          );
          return;
        }

        if (state.checkAgainstSolution && state.solutionBoard && state.solutionBoard[r][c] !== digit) {
          setStatus(
            `No immediate neighbor conflict, but ${digit} at (${r}, ${c}) does not match the unique solution.`,
            "warn"
          );
          return;
        }

        // Check win condition via Python /api/validate when all 81 cells are filled
        const allFilled = state.currentBoard.every((row) => row.every((v) => v !== 0));
        if (allFilled && state.conflictCells.size === 0) {
          const valRes = await apiPost("/api/validate", { board: state.currentBoard });
          if (valRes.valid) {
            setStatus("Puzzle solved cleanly. Every row, column, and 3x3 box is valid.", "success");
            return;
          }
        }
        setStatus(`Placed ${digit} at (${r}, ${c}).`, "neutral");
      } catch (err) {
        setStatus(`Conflict check failed: ${err.message}`, "error");
      }
    }
  }

  async function refreshPlayConflicts() {
    state.conflictCells.clear();
    for (let r = 0; r < 9; r++) {
      for (let c = 0; c < 9; c++) {
        const v = state.currentBoard[r][c];
        if (v === 0) continue;
        const res = await apiPost("/api/conflicts", { board: state.currentBoard, row: r, col: c, value: v });
        if (res.conflicts.length > 0) {
          state.conflictCells.add(cellKey(r, c));
          for (const [cr, cc] of res.conflicts) state.conflictCells.add(cellKey(cr, cc));
        }
      }
    }
  }

  async function requestPlayHint() {
    if (state.mode !== "play") return;
    setStatus("Computing next AC-3 deduction on backend...", "info");
    try {
      const res = await apiPost("/api/solve", { board: state.currentBoard, record_trace: true });
      if (!res.solved) {
        setStatus("Current entries lead to a contradiction. Clear or fix conflicting cells first.", "error");
        return;
      }

      // Prefer the first AC-3 singleton assignment on an empty cell
      let targetCell = null;
      let targetVal = null;
      let explanation = "";

      for (const step of res.steps) {
        if (step.type === "ac3" && step.assigned !== null && step.assigned !== undefined) {
          const [r, c] = step.arc[0];
          if (state.currentBoard[r][c] === 0) {
            targetCell = [r, c];
            targetVal = step.assigned;
            explanation = `AC-3 deduction via ${fmtCoord(step.arc[1])}: (${r}, ${c}) = ${targetVal}.`;
            break;
          }
        } else if (step.type === "guess" && targetCell === null) {
          const [r, c] = step.cell;
          if (state.currentBoard[r][c] === 0) {
            targetCell = [r, c];
            targetVal = res.solution[r][c];
            explanation = `MRV deduction: (${r}, ${c}) = ${targetVal} (from {${step.domain_before.join(", ")}}).`;
            break;
          }
        }
      }

      if (!targetCell) {
        for (let r = 0; r < 9 && !targetCell; r++) {
          for (let c = 0; c < 9; c++) {
            if (state.currentBoard[r][c] === 0) {
              targetCell = [r, c];
              targetVal = res.solution[r][c];
              explanation = `Hint: (${r}, ${c}) = ${targetVal}.`;
              break;
            }
          }
        }
      }

      if (!targetCell) {
        setStatus("Board is already completely filled.", "success");
        return;
      }

      state.selectedCell = targetCell;
      state.currentBoard[targetCell[0]][targetCell[1]] = targetVal;
      await refreshPlayConflicts();
      renderBoard();
      setStatus(explanation, "success");
    } catch (err) {
      setStatus(`Hint failed: ${err.message}`, "error");
    }
  }

  // ---------------------------------------------------------------------------
  // Tab 3: Benchmark
  // ---------------------------------------------------------------------------

  async function runBenchmark() {
    const runs = Number(dom.benchRuns.value);
    dom.btnRunBenchmark.disabled = true;
    dom.btnCopyMarkdown.disabled = true;
    dom.benchmarkBody.innerHTML =
      '<div class="empty-state">Generating unique puzzles and running AC-3 + MRV benchmarks on Python backend...</div>';

    try {
      const data = await apiPost("/api/benchmark", { runs_per_level: runs });
      state.benchmarkData = data;
      renderBenchmarkResults(data);
      dom.btnCopyMarkdown.disabled = false;
    } catch (err) {
      dom.benchmarkBody.innerHTML = `<div class="empty-state">Benchmark failed: ${err.message}</div>`;
    } finally {
      dom.btnRunBenchmark.disabled = false;
    }
  }

  function renderBenchmarkResults(data) {
    const levels = data.levels;
    const maxTime = Math.max(0.01, ...levels.map((l) => l.avg_elapsed_ms));
    const maxRev = Math.max(1, ...levels.map((l) => l.avg_ac3_revisions));
    const maxBt = Math.max(1, ...levels.map((l) => l.avg_backtracks));

    const tableRows = levels
      .map(
        (l) => `
      <tr>
        <td><strong>${capitalize(l.difficulty)}</strong></td>
        <td class="num mono tabular-nums">${l.avg_clues.toFixed(1)}</td>
        <td class="num mono tabular-nums">${l.avg_elapsed_ms.toFixed(2)}</td>
        <td class="num mono tabular-nums">${l.avg_ac3_revisions.toFixed(1)}</td>
        <td class="num mono tabular-nums">${l.avg_backtracks.toFixed(2)}</td>
        <td class="num mono tabular-nums">${l.ac3_only_count} / ${data.runs_per_level}</td>
      </tr>`
      )
      .join("");

    function chartCard(title, getter, maxVal, unit, decimals) {
      const rows = levels
        .map((l) => {
          const val = getter(l);
          const pct = Math.max(2, (val / maxVal) * 100);
          return `
          <div class="bar-row">
            <span>${capitalize(l.difficulty)}</span>
            <div class="bar-track"><div class="bar-fill bar-fill-${l.difficulty}" style="width: ${pct.toFixed(1)}%"></div></div>
            <span class="mono tabular-nums" style="text-align:right">${val.toFixed(decimals)}${unit}</span>
          </div>`;
        })
        .join("");
      return `<div class="chart-card"><h3 class="chart-title">${title}</h3>${rows}</div>`;
    }

    dom.benchmarkBody.innerHTML = `
      <table class="bench-table">
        <thead>
          <tr>
            <th>Difficulty</th>
            <th class="num">Clues</th>
            <th class="num">Avg time (ms)</th>
            <th class="num">Revisions</th>
            <th class="num">Backtracks</th>
            <th class="num">AC-3 only</th>
          </tr>
        </thead>
        <tbody>${tableRows}</tbody>
      </table>
      <div class="chart-section">
        ${chartCard("Average solve time (ms)", (l) => l.avg_elapsed_ms, maxTime, " ms", 2)}
        ${chartCard("Average AC-3 domain revisions", (l) => l.avg_ac3_revisions, maxRev, "", 1)}
        ${chartCard("Average backtracks", (l) => l.avg_backtracks, maxBt, "", 2)}
      </div>
    `;
  }

  function capitalize(str) {
    return str.charAt(0).toUpperCase() + str.slice(1);
  }

  async function copyBenchmarkMarkdown() {
    if (!state.benchmarkData) return;
    const { runs_per_level, levels } = state.benchmarkData;
    const header = [
      `### Sudoku CSP Benchmark (${runs_per_level} runs per level)`,
      "",
      "| Difficulty | Avg Clues | Avg Time (ms) | Avg AC-3 Revisions | Avg Backtracks | AC-3 Only |",
      "|---|---:|---:|---:|---:|---:|",
    ];
    for (const l of levels) {
      header.push(
        `| ${capitalize(l.difficulty)} | ${l.avg_clues.toFixed(1)} | ${l.avg_elapsed_ms.toFixed(2)} | ${l.avg_ac3_revisions.toFixed(1)} | ${l.avg_backtracks.toFixed(2)} | ${l.ac3_only_count}/${runs_per_level} |`
      );
    }
    try {
      await navigator.clipboard.writeText(header.join("\n"));
      setStatus("Copied Markdown benchmark table to clipboard.", "success");
    } catch {
      setStatus("Clipboard permission denied. Select and copy from the table directly.", "warn");
    }
  }

  // ---------------------------------------------------------------------------
  // Mode Switching, Cell Selection & Keyboard Navigation
  // ---------------------------------------------------------------------------

  function switchMode(newMode) {
    if (state.mode === newMode) return;
    stopPlayback();
    state.mode = newMode;
    state.selectedCell = null;
    state.conflictCells.clear();
    state.trace = null;
    state.checkpoints = [];
    state.stepIndex = 0;

    for (const btn of dom.modeBtns) {
      const active = btn.dataset.mode === newMode;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-selected", String(active));
    }

    dom.toolbarSolver.hidden = newMode !== "solver";
    dom.toolbarCustom.hidden = newMode !== "custom";
    dom.toolbarPlay.hidden = newMode !== "play";
    dom.pasteDrawer.hidden = true;
    dom.playNumpad.hidden = newMode !== "play";
    dom.playbackBar.hidden = newMode === "play";

    updatePlaybackChrome();
    renderLogList();
    renderDependencyTree();

    if (newMode === "solver") {
      loadSolverPuzzle();
    } else if (newMode === "custom") {
      clearCustomBoard();
    } else if (newMode === "play") {
      loadPlayPuzzle();
    }
  }

  function handleCellClick(r, c) {
    state.selectedCell = [r, c];
    state.treeRootCell = cellKey(r, c);
    dom.treeCellSelect.value = state.treeRootCell;
    renderBoard();
    if (document.getElementById("tab-tree").classList.contains("is-active")) {
      renderDependencyTree();
    }
  }

  function handleKeyDown(e) {
    const tag = document.activeElement ? document.activeElement.tagName : "";
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
      return;
    }

    if (state.mode === "solver" && state.trace && state.trace.steps.length > 0) {
      if (e.key === "ArrowRight") {
        e.preventDefault();
        jumpToStep(state.stepIndex + 1);
        return;
      }
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        jumpToStep(state.stepIndex - 1);
        return;
      }
      if (e.key === " ") {
        e.preventDefault();
        if (state.isPlaying) stopPlayback();
        else startPlayback();
        return;
      }
    }

    if (state.mode !== "custom" && state.mode !== "play") return;

    if (!state.selectedCell) {
      if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.key)) {
        state.selectedCell = [0, 0];
        renderBoard();
      }
      return;
    }

    let [r, c] = state.selectedCell;
    if (e.key === "ArrowUp") {
      e.preventDefault();
      state.selectedCell = [(r + 8) % 9, c];
      renderBoard();
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      state.selectedCell = [(r + 1) % 9, c];
      renderBoard();
      return;
    }
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      state.selectedCell = [r, (c + 8) % 9];
      renderBoard();
      return;
    }
    if (e.key === "ArrowRight") {
      e.preventDefault();
      state.selectedCell = [r, (c + 1) % 9];
      renderBoard();
      return;
    }

    if (/^[1-9]$/.test(e.key)) {
      e.preventDefault();
      enterCellDigit(r, c, Number(e.key));
    } else if (e.key === "Backspace" || e.key === "Delete" || e.key === "0") {
      e.preventDefault();
      enterCellDigit(r, c, 0);
    }
  }

  // ---------------------------------------------------------------------------
  // Wire Event Listeners & Boot
  // ---------------------------------------------------------------------------

  function bindEvents() {
    for (const btn of dom.modeBtns) {
      btn.addEventListener("click", () => switchMode(btn.dataset.mode));
    }

    // Mode 1
    dom.btnNewPuzzle.addEventListener("click", loadSolverPuzzle);
    dom.solverDifficulty.addEventListener("change", loadSolverPuzzle);
    dom.btnAnimateSolve.addEventListener("click", () => runSolve({ animate: true }));
    dom.btnInstantSolve.addEventListener("click", () => runSolve({ animate: false }));
    dom.btnResetBoard.addEventListener("click", resetBoardToInitial);

    const syncDomainsToggle = (checked) => {
      state.showDomains = checked;
      dom.toggleDomainsSolver.checked = checked;
      dom.toggleDomainsCustom.checked = checked;
      renderBoard();
    };
    dom.toggleDomainsSolver.addEventListener("change", (e) => syncDomainsToggle(e.target.checked));
    dom.toggleDomainsCustom.addEventListener("change", (e) => syncDomainsToggle(e.target.checked));

    // Mode 2
    dom.btnClearCustom.addEventListener("click", clearCustomBoard);
    dom.btnTogglePaste.addEventListener("click", () => {
      const opening = dom.pasteDrawer.hidden;
      dom.pasteDrawer.hidden = !opening;
      dom.btnTogglePaste.setAttribute("aria-expanded", String(opening));
      if (opening) dom.pasteInput.focus();
    });
    dom.btnClosePaste.addEventListener("click", () => {
      dom.pasteDrawer.hidden = true;
      dom.btnTogglePaste.setAttribute("aria-expanded", "false");
    });
    dom.btnApplyPaste.addEventListener("click", applyPastedBoard);
    dom.btnValidateCustom.addEventListener("click", validateCustomBoard);
    dom.btnCustomAnimate.addEventListener("click", () => runSolve({ animate: true }));
    dom.btnCustomInstant.addEventListener("click", () => runSolve({ animate: false }));

    // Mode 3
    dom.btnPlayNew.addEventListener("click", loadPlayPuzzle);
    dom.playDifficulty.addEventListener("change", loadPlayPuzzle);
    dom.btnPlayHint.addEventListener("click", requestPlayHint);
    dom.btnPlayClear.addEventListener("click", clearPlayEntries);
    dom.toggleCheckSolution.addEventListener("change", (e) => {
      state.checkAgainstSolution = e.target.checked;
      renderBoard();
    });

    dom.playNumpad.addEventListener("click", (e) => {
      const btn = e.target.closest(".numpad-btn");
      if (!btn) return;
      if (!state.selectedCell) {
        setStatus("Select an empty cell first.", "warn");
        return;
      }
      const [r, c] = state.selectedCell;
      enterCellDigit(r, c, Number(btn.dataset.digit));
    });

    // Playback
    dom.btnPlayPause.addEventListener("click", () => {
      if (state.isPlaying) stopPlayback();
      else startPlayback();
    });
    dom.btnStepBack.addEventListener("click", () => jumpToStep(state.stepIndex - 1));
    dom.btnStepForward.addEventListener("click", () => jumpToStep(state.stepIndex + 1));
    dom.btnSkipEnd.addEventListener("click", () => {
      if (state.trace) jumpToStep(state.trace.steps.length);
    });
    dom.timelineSlider.addEventListener("input", (e) => jumpToStep(Number(e.target.value)));
    dom.speedSlider.addEventListener("input", (e) => {
      state.speedMs = Number(e.target.value);
      dom.speedReadout.textContent = `${state.speedMs} ms`;
    });

    // Right inspector tabs
    for (const btn of dom.tabBtns) {
      btn.addEventListener("click", () => {
        const target = btn.dataset.tab;
        for (const b of dom.tabBtns) {
          const active = b === btn;
          b.classList.toggle("is-active", active);
          b.setAttribute("aria-selected", String(active));
        }
        for (const pane of dom.tabPanes) {
          const active = pane.id === `tab-${target}`;
          pane.classList.toggle("is-active", active);
          pane.hidden = !active;
        }
        if (target === "tree") {
          renderDependencyTree();
        }
      });
    }

    // Log filters & exports
    for (const btn of dom.filterBtns) {
      btn.addEventListener("click", () => {
        state.logFilter = btn.dataset.filter;
        for (const b of dom.filterBtns) b.classList.toggle("is-active", b === btn);
        renderLogList();
      });
    }

    dom.btnExportTraceQuick.addEventListener("click", exportTraceTxt);
    dom.btnExportTxt.addEventListener("click", exportTraceTxt);
    dom.btnExportSvg.addEventListener("click", exportTreeSvg);
    dom.btnExportPng.addEventListener("click", exportTreePng);

    dom.treeCellSelect.addEventListener("change", (e) => {
      state.treeRootCell = e.target.value;
      renderDependencyTree();
    });
    dom.treeFollowStep.addEventListener("change", (e) => {
      state.followStepInTree = e.target.checked;
      renderDependencyTree();
    });

    // Benchmark
    dom.btnRunBenchmark.addEventListener("click", runBenchmark);
    dom.btnCopyMarkdown.addEventListener("click", copyBenchmarkMarkdown);

    document.addEventListener("keydown", handleKeyDown);
  }

  function init() {
    buildGridDOM();
    populateTreeCellSelect();
    bindEvents();
    loadSolverPuzzle();
  }

  init();
})();
