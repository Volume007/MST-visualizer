/* ─────────────────────────────────────────────────────────
   app.js — UI Controller, Backend Calls & Animation  (v2)

   Improvements over v1:
   • Play / Pause / Next / Previous step controls
   • Speed slider (100ms – 2000ms)
   • Random graph generation
   • Clear MST (keep graph, remove highlights)
   • Step-by-step navigation (manual stepping)
   • Shows rejected edges in Kruskal's step log
   ───────────────────────────────────────────────────────── */

(() => {
    'use strict';

    const BACKEND = 'http://localhost:8080';

    /* ══════════ DOM refs ══════════ */
    const canvas = document.getElementById('graph-canvas');
    const btnPrim = document.getElementById('btn-prim');
    const btnKruskal = document.getElementById('btn-kruskal');
    const btnReset = document.getElementById('btn-reset');
    const btnRandom = document.getElementById('btn-random');
    const btnClearMST = document.getElementById('btn-clear-mst');
    const hintText = document.getElementById('hint-text');

    // Side panel
    const elAlgoName = document.getElementById('algo-name');
    const elAlgoStatus = document.getElementById('algo-status');
    const elStepNum = document.getElementById('step-num');
    const elSelEdge = document.getElementById('sel-edge');
    const elSelWeight = document.getElementById('sel-weight');
    const elTotalCost = document.getElementById('total-cost');
    const elNodeCount = document.getElementById('node-count');
    const elEdgeCount = document.getElementById('edge-count');
    const elStepsList = document.getElementById('steps-list');

    // Playback controls
    const btnPrev = document.getElementById('btn-prev');
    const btnPlayPause = document.getElementById('btn-play-pause');
    const btnNext = document.getElementById('btn-next');
    const speedSlider = document.getElementById('speed-slider');
    const speedValue = document.getElementById('speed-value');

    /* ══════════ Graph ══════════ */
    const graph = new Graph(canvas);

    graph.onGraphChange = () => {
        elNodeCount.textContent = graph.nodes.length;
        elEdgeCount.textContent = graph.edges.length;
    };

    /* ══════════ State ══════════ */
    let animating = false;
    let paused = false;
    let currentSteps = [];         // all steps from backend
    let currentStepIdx = -1;       // which step we're on
    let animTimer = null;
    let speed = 800;               // ms between steps

    /* ══════════ Helpers ══════════ */
    function setAlgoButtons(enabled) {
        btnPrim.disabled = !enabled;
        btnKruskal.disabled = !enabled;
        btnReset.disabled = !enabled;
        btnRandom.disabled = !enabled;
        btnClearMST.disabled = !enabled;
    }

    function setPlaybackEnabled(en) {
        btnPrev.disabled = !en;
        btnPlayPause.disabled = !en;
        btnNext.disabled = !en;
    }

    function resetPanel() {
        elAlgoName.textContent = '—';
        elAlgoStatus.textContent = 'Idle';
        elStepNum.textContent = '—';
        elSelEdge.textContent = '—';
        elSelWeight.textContent = '—';
        elTotalCost.textContent = '0';
        elStepsList.innerHTML = '';
    }

    function updateSpeedLabel() {
        speed = parseInt(speedSlider.value, 10);
        speedValue.textContent = (speed / 1000).toFixed(1) + 's';
    }

    speedSlider.addEventListener('input', updateSpeedLabel);
    updateSpeedLabel();

    /* ══════════ Show a step ══════════ */
    function showStep(idx) {
        if (idx < 0 || idx >= currentSteps.length) return;
        currentStepIdx = idx;

        // Reset highlights up to this step
        graph.clearMST();
        for (let j = 0; j <= idx; j++) {
            const s = currentSteps[j];
            graph.highlightEdge(s.from, s.to);
        }
        // Mark the current one as active
        const step = currentSteps[idx];
        graph.activeEdgeIdx = graph.edges.findIndex(e =>
            (e.from === step.from && e.to === step.to) || (e.from === step.to && e.to === step.from)
        );

        // Update panel
        elStepNum.textContent = `${idx + 1} / ${currentSteps.length}`;
        elSelEdge.textContent = `${step.from} — ${step.to}`;
        elSelWeight.textContent = step.weight;
        elTotalCost.textContent = step.totalCost;

        // Highlight the active step in log
        const items = elStepsList.querySelectorAll('li');
        items.forEach(li => li.classList.remove('active-step'));
        // Steps are prepended, so index 0 in log = latest step = (steps.length - 1 - idx)
        const logIdx = currentSteps.length - 1 - idx;
        if (items[logIdx]) items[logIdx].classList.add('active-step');
    }

    /* ══════════ Build step log ══════════ */
    function buildStepLog(steps) {
        elStepsList.innerHTML = '';
        steps.forEach((step, i) => {
            const li = document.createElement('li');
            li.innerHTML = `<span class="step-label">Step ${i + 1}</span>` +
                `<span class="step-info">${step.from}–${step.to} (w=${step.weight})</span>` +
                `<span class="step-cost">Σ ${step.totalCost}</span>`;
            elStepsList.prepend(li);
        });
    }

    /* ══════════ Auto-play engine ══════════ */
    function startAutoPlay() {
        paused = false;
        btnPlayPause.textContent = '⏸';
        elAlgoStatus.textContent = 'Playing';
        scheduleNext();
    }

    function pauseAutoPlay() {
        paused = true;
        btnPlayPause.textContent = '▶';
        elAlgoStatus.textContent = 'Paused';
        if (animTimer) { clearTimeout(animTimer); animTimer = null; }
    }

    function scheduleNext() {
        if (paused || !animating) return;
        animTimer = setTimeout(() => {
            if (currentStepIdx + 1 >= currentSteps.length) {
                // Done
                finishAlgorithm();
                return;
            }
            currentStepIdx++;
            showStep(currentStepIdx);
            scheduleNext();
        }, speed);
    }

    function finishAlgorithm() {
        animating = false;
        paused = false;
        graph.finishAnimation();
        setAlgoButtons(true);
        btnPlayPause.textContent = '▶';
        elAlgoStatus.textContent = 'Complete';

        const total = currentSteps.length > 0 ? currentSteps[currentSteps.length - 1].totalCost : 0;
        elTotalCost.textContent = total;
        hintText.textContent = `✓ Complete — MST cost: ${total}`;

        // Keep playback enabled for navigation
        setPlaybackEnabled(true);
        btnPlayPause.disabled = true; // no more auto-play
    }

    /* ══════════ Run Algorithm ══════════ */
    async function runAlgorithm(algo) {
        if (animating) return;
        if (graph.nodes.length < 2 || graph.edges.length < 1) {
            hintText.textContent = '⚠ Add at least 2 nodes and 1 edge first.';
            return;
        }

        // Reset state
        animating = true;
        paused = false;
        currentSteps = [];
        currentStepIdx = -1;
        graph.clearMST();
        resetPanel();
        setAlgoButtons(false);

        const label = algo === 'prim' ? "Prim's" : "Kruskal's";
        elAlgoName.textContent = label;
        elAlgoStatus.textContent = 'Computing…';
        hintText.textContent = `Running ${label} Algorithm…`;

        const payload = { algorithm: algo, ...graph.toJSON() };

        try {
            const res = await fetch(`${BACKEND}/mst`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });

            if (!res.ok) throw new Error(`Server ${res.status}`);
            const data = await res.json();

            if (!data.steps || data.steps.length === 0) {
                hintText.textContent = '⚠ No MST found. Ensure the graph is connected.';
                elAlgoStatus.textContent = 'No MST';
                animating = false;
                setAlgoButtons(true);
                return;
            }

            currentSteps = data.steps;
            buildStepLog(currentSteps);

            // Enable playback controls
            setPlaybackEnabled(true);

            // Start auto-playing
            startAutoPlay();
        } catch (err) {
            console.error(err);
            hintText.textContent = '✗ Backend unreachable — is server.exe running on port 8080?';
            elAlgoStatus.textContent = 'Error';
            animating = false;
            setAlgoButtons(true);
        }
    }

    /* ══════════ Button Handlers ══════════ */
    btnPrim.addEventListener('click', () => runAlgorithm('prim'));
    btnKruskal.addEventListener('click', () => runAlgorithm('kruskal'));

    btnReset.addEventListener('click', () => {
        if (animTimer) clearTimeout(animTimer);
        animating = false;
        paused = false;
        currentSteps = [];
        currentStepIdx = -1;
        graph.reset();
        resetPanel();
        setPlaybackEnabled(false);
        hintText.textContent = 'Click canvas to add nodes · Drag between nodes to create edges · Right-click to delete';
    });

    btnRandom.addEventListener('click', () => {
        if (animTimer) clearTimeout(animTimer);
        animating = false;
        currentSteps = [];
        currentStepIdx = -1;
        resetPanel();
        setPlaybackEnabled(false);
        graph.generateRandom(6);
        hintText.textContent = 'Random graph generated! Run an algorithm to visualize.';
    });

    btnClearMST.addEventListener('click', () => {
        if (animTimer) clearTimeout(animTimer);
        animating = false;
        currentSteps = [];
        currentStepIdx = -1;
        graph.clearMST();
        resetPanel();
        setPlaybackEnabled(false);
        hintText.textContent = 'MST cleared. Graph preserved.';
    });

    /* ── Playback ── */
    btnPlayPause.addEventListener('click', () => {
        if (!animating) return;
        if (paused) {
            startAutoPlay();
        } else {
            pauseAutoPlay();
        }
    });

    btnNext.addEventListener('click', () => {
        if (currentSteps.length === 0) return;
        if (animating && !paused) pauseAutoPlay();
        if (currentStepIdx + 1 < currentSteps.length) {
            showStep(currentStepIdx + 1);
        }
    });

    btnPrev.addEventListener('click', () => {
        if (currentSteps.length === 0) return;
        if (animating && !paused) pauseAutoPlay();
        if (currentStepIdx > 0) {
            showStep(currentStepIdx - 1);
        }
    });
})();
