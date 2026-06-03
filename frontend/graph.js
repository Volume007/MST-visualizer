/* ───────────────────────────────────────────────────────────
   graph.js — Canvas-based Interactive Graph Builder  (v2)
   
   Improvements over v1:
   • Right-click context menu for deleting nodes/edges
   • Edge hover detection & visual feedback
   • Click weight label to edit edge weight
   • Random graph generation
   • Rejected-edge flash (red) for Kruskal cycle detection
   • Smoother node dragging (distinct from edge creation)
   • Canvas auto-sizes to wrapper element
   ─────────────────────────────────────────────────────────── */

class Graph {
  /**
   * @param {HTMLCanvasElement} canvas
   */
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');

    // ── Data ──
    this.nodes = [];       // {id, x, y}
    this.edges = [];       // {from, to, weight}
    this.nextId = 0;

    // ── Interaction state ──
    this.dragNode = null;
    this.edgeSrcNode = null;
    this.tempEdgeEnd = null;
    this.hoveredNode = null;
    this.hoveredEdgeIdx = -1;
    this.dragStartPos = null;
    this.movedFar = false;

    // ── MST visualization ──
    this.mstEdges = new Set();
    this.activeEdgeIdx = -1;
    this.rejectedEdgeIdx = -1;     // NEW: briefly flashes red
    this.rejectedTimer = null;

    // ── Appearance ──
    this.nodeRadius = 20;
    this.dpr = window.devicePixelRatio || 1;

    // ── Callbacks ──
    this.onGraphChange = null;

    this._resize();
    this._bindEvents();
    this._loop();
  }

  /* ═══════════════ Sizing ═══════════════ */
  _resize() {
    // Size to the wrapper element, not the parent
    const wrapper = this.canvas.parentElement;
    const w = wrapper.clientWidth;
    const h = wrapper.clientHeight;

    this.canvas.width = w * this.dpr;
    this.canvas.height = h * this.dpr;
    this.canvas.style.width = w + 'px';
    this.canvas.style.height = h + 'px';
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.W = w;
    this.H = h;
  }

  /* ═══════════════ Events ═══════════════ */
  _bindEvents() {
    window.addEventListener('resize', () => this._resize());

    this.canvas.addEventListener('mousedown', (e) => this._onDown(e));
    this.canvas.addEventListener('mousemove', (e) => this._onMove(e));
    this.canvas.addEventListener('mouseup', (e) => this._onUp(e));
    this.canvas.addEventListener('mouseleave', () => this._onLeave());
    this.canvas.addEventListener('dblclick', (e) => this._onDblClick(e));

    // Right-click → context menu
    this.canvas.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      this._onContextMenu(e);
    });

    // Touch support
    this.canvas.addEventListener('touchstart', (e) => { e.preventDefault(); this._onDown(this._touch(e)); }, { passive: false });
    this.canvas.addEventListener('touchmove', (e) => { e.preventDefault(); this._onMove(this._touch(e)); }, { passive: false });
    this.canvas.addEventListener('touchend', (e) => { this._onUp(this._touch(e)); }, { passive: false });

    // Close context menu on any click
    document.addEventListener('mousedown', (e) => {
      const menu = document.getElementById('ctx-menu');
      if (menu && !menu.contains(e.target)) this._hideContextMenu();
    });
  }

  _touch(e) {
    const t = e.touches[0] || e.changedTouches[0];
    const r = this.canvas.getBoundingClientRect();
    return { offsetX: t.clientX - r.left, offsetY: t.clientY - r.top };
  }

  _pos(e) {
    return { x: e.offsetX, y: e.offsetY };
  }

  /* ── Hit testing ── */
  _nodeAt(x, y) {
    for (let i = this.nodes.length - 1; i >= 0; i--) {
      const n = this.nodes[i];
      if (Math.hypot(n.x - x, n.y - y) <= this.nodeRadius + 5) return n;
    }
    return null;
  }

  _edgeAt(x, y) {
    // Returns edge index if mouse is within ~8px of the edge line
    for (let i = this.edges.length - 1; i >= 0; i--) {
      const e = this.edges[i];
      const a = this.nodes.find(n => n.id === e.from);
      const b = this.nodes.find(n => n.id === e.to);
      if (!a || !b) continue;
      const dist = this._pointToSegDist(x, y, a.x, a.y, b.x, b.y);
      if (dist <= 8) return i;
    }
    return -1;
  }

  _pointToSegDist(px, py, x1, y1, x2, y2) {
    const dx = x2 - x1, dy = y2 - y1;
    const lenSq = dx * dx + dy * dy;
    if (lenSq === 0) return Math.hypot(px - x1, py - y1);
    let t = ((px - x1) * dx + (py - y1) * dy) / lenSq;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
  }

  /* ── Mouse / Touch Handlers ──
     Simple drag model (v1 style):
       • Drag a node → it moves with the cursor (reposition)
       • If you release on another node → create an edge, snap source back
       • If you release on empty space → node stays at new position
       • Click empty canvas → add a new node
  */
  _onDown(e) {
    this._hideContextMenu();
    const { x, y } = this._pos(e);
    const n = this._nodeAt(x, y);

    if (n) {
      this.dragNode = n;
      this.edgeSrcNode = n;
      this.dragStartPos = { x: n.x, y: n.y };
      this.movedFar = false;
    }
  }

  _onMove(e) {
    const { x, y } = this._pos(e);

    // Hover feedback
    this.hoveredNode = this._nodeAt(x, y);
    if (!this.dragNode) {
      this.hoveredEdgeIdx = this.hoveredNode ? -1 : this._edgeAt(x, y);
    }

    // Cursor
    if (this.dragNode) {
      this.canvas.style.cursor = 'grabbing';
    } else if (this.hoveredNode) {
      this.canvas.style.cursor = 'grab';
    } else if (this.hoveredEdgeIdx >= 0) {
      this.canvas.style.cursor = 'pointer';
    } else {
      this.canvas.style.cursor = 'crosshair';
    }

    if (this.dragNode) {
      const dx = x - this.dragStartPos.x;
      const dy = y - this.dragStartPos.y;
      if (Math.hypot(dx, dy) > 6) this.movedFar = true;

      if (this.movedFar) {
        // Always move the node with the cursor
        this.dragNode.x = x;
        this.dragNode.y = y;

        // Also show a dashed edge preview back to origin
        // so the user knows an edge will be created if they drop on a node
        const hoverTarget = this._nodeAt(x, y);
        if (hoverTarget && hoverTarget !== this.dragNode) {
          this.tempEdgeEnd = { x: hoverTarget.x, y: hoverTarget.y };
        } else {
          this.tempEdgeEnd = null;
        }
      }
    }
  }

  _onUp(e) {
    const { x, y } = this._pos(e);

    if (this.edgeSrcNode && this.movedFar) {
      const target = this._nodeAt(x, y);
      if (target && target !== this.edgeSrcNode) {
        // Released on another node → create edge, snap source back
        const dup = this.edges.find(e =>
          (e.from === this.edgeSrcNode.id && e.to === target.id) ||
          (e.from === target.id && e.to === this.edgeSrcNode.id)
        );
        if (!dup) {
          // Snap source node back to its original position
          this.edgeSrcNode.x = this.dragStartPos.x;
          this.edgeSrcNode.y = this.dragStartPos.y;
          this._promptWeight(this.edgeSrcNode, target);
        }
      }
      // Released on empty space → node stays at new position (already moved in onMove)
    }

    // Click (no drag) on empty space → add node
    if (!this.movedFar && !this.dragNode) {
      if (!this._nodeAt(x, y)) {
        this._addNode(x, y);
      }
    }

    this.dragNode = null;
    this.edgeSrcNode = null;
    this.tempEdgeEnd = null;
    this.movedFar = false;
  }

  _onLeave() {
    this.hoveredNode = null;
    this.hoveredEdgeIdx = -1;
    // Node stays wherever it currently is
    this.dragNode = null;
    this.edgeSrcNode = null;
    this.tempEdgeEnd = null;
    this.canvas.style.cursor = 'crosshair';
  }

  /* ── Double-click to edit edge weight ── */
  _onDblClick(e) {
    const { x, y } = this._pos(e);
    if (this._nodeAt(x, y)) return;
    const idx = this._edgeAt(x, y);
    if (idx >= 0) {
      this._promptEditWeight(idx);
    }
  }

  /* ── Context Menu ── */
  _onContextMenu(e) {
    const { x, y } = this._pos(e);
    const node = this._nodeAt(x, y);
    const edgeIdx = node ? -1 : this._edgeAt(x, y);

    if (!node && edgeIdx < 0) return;

    // Build context menu
    this._hideContextMenu();
    const menu = document.createElement('div');
    menu.id = 'ctx-menu';
    menu.className = 'context-menu';
    menu.style.left = e.clientX + 'px';
    menu.style.top = e.clientY + 'px';

    if (node) {
      const delBtn = document.createElement('button');
      delBtn.className = 'context-menu-item danger';
      delBtn.textContent = `Delete Node ${node.id}`;
      delBtn.onclick = () => { this._deleteNode(node.id); this._hideContextMenu(); };
      menu.appendChild(delBtn);
    }

    if (edgeIdx >= 0) {
      const edge = this.edges[edgeIdx];
      const editBtn = document.createElement('button');
      editBtn.className = 'context-menu-item';
      editBtn.textContent = `Edit Weight (${edge.weight})`;
      editBtn.onclick = () => { this._promptEditWeight(edgeIdx); this._hideContextMenu(); };
      menu.appendChild(editBtn);

      const delBtn = document.createElement('button');
      delBtn.className = 'context-menu-item danger';
      delBtn.textContent = `Delete Edge ${edge.from}–${edge.to}`;
      delBtn.onclick = () => { this._deleteEdge(edgeIdx); this._hideContextMenu(); };
      menu.appendChild(delBtn);
    }

    document.body.appendChild(menu);

    // Keep in viewport
    requestAnimationFrame(() => {
      const br = menu.getBoundingClientRect();
      if (br.right > window.innerWidth) menu.style.left = (window.innerWidth - br.width - 8) + 'px';
      if (br.bottom > window.innerHeight) menu.style.top = (window.innerHeight - br.height - 8) + 'px';
    });
  }

  _hideContextMenu() {
    const old = document.getElementById('ctx-menu');
    if (old) old.remove();
  }

  /* ═══════════════ Graph Mutations ═══════════════ */
  _addNode(x, y) {
    this.nodes.push({ id: this.nextId++, x, y });
    this._changed();
  }

  _deleteNode(id) {
    this.nodes = this.nodes.filter(n => n.id !== id);
    this.edges = this.edges.filter(e => e.from !== id && e.to !== id);
    this.clearMST();
    this._changed();
  }

  _deleteEdge(idx) {
    this.edges.splice(idx, 1);
    this.clearMST();
    this._changed();
  }

  _promptWeight(src, dst) {
    const overlay = document.getElementById('weight-overlay');
    const input = document.getElementById('weight-input');
    const okBtn = document.getElementById('weight-ok');
    const cancelBtn = document.getElementById('weight-cancel');

    overlay.classList.remove('hidden');
    input.value = '';
    setTimeout(() => input.focus(), 50);

    const cleanup = () => {
      overlay.classList.add('hidden');
      okBtn.removeEventListener('click', onOk);
      cancelBtn.removeEventListener('click', onCancel);
      input.removeEventListener('keydown', onKey);
    };

    const onOk = () => {
      const w = parseInt(input.value, 10);
      if (!w || w <= 0) { input.focus(); return; }
      this.edges.push({ from: src.id, to: dst.id, weight: w });
      cleanup();
      this._changed();
    };
    const onCancel = () => cleanup();
    const onKey = (e) => { if (e.key === 'Enter') onOk(); if (e.key === 'Escape') onCancel(); };

    okBtn.addEventListener('click', onOk);
    cancelBtn.addEventListener('click', onCancel);
    input.addEventListener('keydown', onKey);
  }

  _promptEditWeight(edgeIdx) {
    const edge = this.edges[edgeIdx];
    if (!edge) return;

    const overlay = document.getElementById('edit-weight-overlay');
    const input = document.getElementById('edit-weight-input');
    const okBtn = document.getElementById('edit-weight-ok');
    const cancelBtn = document.getElementById('edit-weight-cancel');

    overlay.classList.remove('hidden');
    input.value = edge.weight;
    setTimeout(() => { input.focus(); input.select(); }, 50);

    const cleanup = () => {
      overlay.classList.add('hidden');
      okBtn.removeEventListener('click', onOk);
      cancelBtn.removeEventListener('click', onCancel);
      input.removeEventListener('keydown', onKey);
    };

    const onOk = () => {
      const w = parseInt(input.value, 10);
      if (!w || w <= 0) { input.focus(); return; }
      edge.weight = w;
      cleanup();
      this.clearMST();
      this._changed();
    };
    const onCancel = () => cleanup();
    const onKey = (e) => { if (e.key === 'Enter') onOk(); if (e.key === 'Escape') onCancel(); };

    okBtn.addEventListener('click', onOk);
    cancelBtn.addEventListener('click', onCancel);
    input.addEventListener('keydown', onKey);
  }

  _changed() {
    if (this.onGraphChange) this.onGraphChange();
  }

  /* ═══════════════ Graph Operations ═══════════════ */
  reset() {
    this.nodes = [];
    this.edges = [];
    this.nextId = 0;
    this.clearMST();
    this._changed();
  }

  clearMST() {
    this.mstEdges.clear();
    this.activeEdgeIdx = -1;
    this.rejectedEdgeIdx = -1;
    if (this.rejectedTimer) clearTimeout(this.rejectedTimer);
  }

  /* ── Generate random graph ── */
  generateRandom(nodeCount = 6) {
    this.reset();
    const pad = 60;
    const w = this.W - pad * 2;
    const h = this.H - pad * 2;

    // Place nodes with some spacing
    const minDist = 80;
    for (let i = 0; i < nodeCount; i++) {
      let x, y, ok;
      let attempts = 0;
      do {
        x = pad + Math.random() * w;
        y = pad + Math.random() * h;
        ok = this.nodes.every(n => Math.hypot(n.x - x, n.y - y) > minDist);
        attempts++;
      } while (!ok && attempts < 100);
      this.nodes.push({ id: this.nextId++, x, y });
    }

    // Create a spanning tree first (ensures connectivity)
    const shuffled = [...this.nodes].sort(() => Math.random() - .5);
    for (let i = 1; i < shuffled.length; i++) {
      const j = Math.floor(Math.random() * i);
      this.edges.push({
        from: shuffled[j].id,
        to: shuffled[i].id,
        weight: Math.floor(Math.random() * 19) + 1
      });
    }

    // Add some extra edges
    const extraCount = Math.floor(nodeCount * 0.6);
    for (let k = 0; k < extraCount; k++) {
      const a = this.nodes[Math.floor(Math.random() * nodeCount)];
      const b = this.nodes[Math.floor(Math.random() * nodeCount)];
      if (a.id === b.id) continue;
      const dup = this.edges.find(e =>
        (e.from === a.id && e.to === b.id) || (e.from === b.id && e.to === a.id)
      );
      if (!dup) {
        this.edges.push({ from: a.id, to: b.id, weight: Math.floor(Math.random() * 19) + 1 });
      }
    }

    this._changed();
  }

  /* ═══════════════ MST Highlight ═══════════════ */
  highlightEdge(from, to) {
    const idx = this.edges.findIndex(e =>
      (e.from === from && e.to === to) || (e.from === to && e.to === from)
    );
    if (idx >= 0) {
      this.activeEdgeIdx = idx;
      this.mstEdges.add(idx);
    }
  }

  /* NEW: Flash red for rejected edge (Kruskal cycle) */
  flashRejected(from, to) {
    const idx = this.edges.findIndex(e =>
      (e.from === from && e.to === to) || (e.from === to && e.to === from)
    );
    if (idx >= 0) {
      this.rejectedEdgeIdx = idx;
      if (this.rejectedTimer) clearTimeout(this.rejectedTimer);
      this.rejectedTimer = setTimeout(() => {
        this.rejectedEdgeIdx = -1;
      }, 600);
    }
  }

  finishAnimation() {
    this.activeEdgeIdx = -1;
  }

  /* ═══════════════ Export ═══════════════ */
  toJSON() {
    return {
      nodes: this.nodes.map(n => n.id),
      edges: this.edges.map(e => ({ from: e.from, to: e.to, weight: e.weight }))
    };
  }

  /* ═══════════════ Rendering ═══════════════ */
  _loop() {
    this._draw();
    requestAnimationFrame(() => this._loop());
  }

  _draw() {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.W, this.H);

    // Subtle grid dots
    ctx.fillStyle = 'rgba(255,255,255,.012)';
    for (let x = 0; x < this.W; x += 32) {
      for (let y = 0; y < this.H; y += 32) {
        ctx.beginPath();
        ctx.arc(x, y, .8, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // ── Draw Edges ──
    this.edges.forEach((e, i) => {
      const a = this.nodes.find(n => n.id === e.from);
      const b = this.nodes.find(n => n.id === e.to);
      if (!a || !b) return;

      const isActive = (i === this.activeEdgeIdx);
      const isMST = this.mstEdges.has(i);
      const isRejected = (i === this.rejectedEdgeIdx);
      const isHovered = (i === this.hoveredEdgeIdx);

      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);

      if (isRejected) {
        ctx.strokeStyle = '#f43f5e';
        ctx.lineWidth = 3.5;
        ctx.shadowColor = '#f43f5e';
        ctx.shadowBlur = 18;
      } else if (isActive) {
        ctx.strokeStyle = '#f59e0b';
        ctx.lineWidth = 4;
        ctx.shadowColor = '#f59e0b';
        ctx.shadowBlur = 20;
      } else if (isMST) {
        ctx.strokeStyle = '#22c55e';
        ctx.lineWidth = 3;
        ctx.shadowColor = '#22c55e';
        ctx.shadowBlur = 12;
      } else if (isHovered) {
        ctx.strokeStyle = 'rgba(108,99,255,.5)';
        ctx.lineWidth = 2.5;
        ctx.shadowColor = '#6c63ff';
        ctx.shadowBlur = 8;
      } else {
        ctx.strokeStyle = 'rgba(255,255,255,.15)';
        ctx.lineWidth = 1.5;
        ctx.shadowBlur = 0;
      }
      ctx.stroke();
      ctx.shadowBlur = 0;

      // Weight label
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;

      ctx.save();
      ctx.font = '600 12px Inter, sans-serif';
      const tw = ctx.measureText(e.weight).width;
      const pad = 5;

      // Background pill
      let bgColor, fgColor;
      if (isRejected) { bgColor = 'rgba(244,63,94,.2)'; fgColor = '#fb7185'; }
      else if (isActive) { bgColor = 'rgba(245,158,11,.18)'; fgColor = '#fbbf24'; }
      else if (isMST) { bgColor = 'rgba(34,197,94,.14)'; fgColor = '#4ade80'; }
      else if (isHovered) { bgColor = 'rgba(108,99,255,.15)'; fgColor = '#a5b4fc'; }
      else { bgColor = 'rgba(0,0,0,.5)'; fgColor = '#94a3b8'; }

      ctx.fillStyle = bgColor;
      ctx.beginPath();
      ctx.roundRect(mx - tw / 2 - pad, my - 8 - pad / 2, tw + pad * 2, 16 + pad, 5);
      ctx.fill();

      ctx.fillStyle = fgColor;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(e.weight, mx, my);
      ctx.restore();
    });

    // ── Temp edge while dragging ──
    if (this.edgeSrcNode && this.tempEdgeEnd && !this.isDraggingNode) {
      ctx.beginPath();
      ctx.moveTo(this.edgeSrcNode.x, this.edgeSrcNode.y);
      ctx.lineTo(this.tempEdgeEnd.x, this.tempEdgeEnd.y);
      ctx.strokeStyle = 'rgba(108,99,255,.4)';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.stroke();
      ctx.setLineDash([]);

      // Target node glow
      const snap = this._nodeAt(this.tempEdgeEnd.x, this.tempEdgeEnd.y);
      if (snap && snap !== this.edgeSrcNode) {
        ctx.beginPath();
        ctx.arc(snap.x, snap.y, this.nodeRadius + 8, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(108,99,255,.3)';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    }

    // ── Draw Nodes ──
    this.nodes.forEach(n => {
      const hovered = (this.hoveredNode === n);
      const isDragging = (this.dragNode === n && this.isDraggingNode);
      const r = this.nodeRadius;

      // Outer glow
      if (hovered || isDragging) {
        ctx.beginPath();
        ctx.arc(n.x, n.y, r + 8, 0, Math.PI * 2);
        ctx.fillStyle = isDragging ? 'rgba(108,99,255,.18)' : 'rgba(108,99,255,.1)';
        ctx.fill();
      }

      // Shadow
      ctx.shadowColor = 'rgba(108,99,255,.25)';
      ctx.shadowBlur = hovered ? 16 : 6;

      // Circle gradient
      const grad = ctx.createRadialGradient(n.x - 3, n.y - 3, 0, n.x, n.y, r);
      grad.addColorStop(0, '#7c74ff');
      grad.addColorStop(1, '#4338ca');
      ctx.beginPath();
      ctx.arc(n.x, n.y, r, 0, Math.PI * 2);
      ctx.fillStyle = grad;
      ctx.fill();

      ctx.shadowBlur = 0;

      // Border
      ctx.strokeStyle = hovered ? 'rgba(255,255,255,.25)' : 'rgba(255,255,255,.1)';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Label
      ctx.font = '700 12px Inter, sans-serif';
      ctx.fillStyle = '#fff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(n.id, n.x, n.y);
    });
  }
}
