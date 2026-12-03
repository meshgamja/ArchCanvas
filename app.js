(function () {
  "use strict";

  const ArchFormat = window.ArchFormat;
  const STORAGE_KEY = "archboard_autosave_v1";
  const LONG_PRESS_MS = 600;
  const DEFAULT_STATUS = "배경 드래그: 이동 · 휠/두 손가락: 확대축소 · 노드 길게 누르기(우클릭): 열기";

  const state = {
    nodes: [],
    edges: [],
    nextId: 1,
    nextUid: 1,
    cur: 0,
    shownScope: 0,
    views: {}, // scopeId -> { scroll: {x, y}, zoom }
    history: [],
    hidx: -1,
    scroll: { x: 0, y: 0 },
    zoom: 1.0,
    selectedNodeKey: null, // "n1", "pin_in", "pin_out"
    selectedEdgeIdx: -1,
    editingId: -1,
    editingChainId: -1,
  };

  // DOM 요소
  const viewport = document.getElementById("graph-viewport");
  const worldEl = document.getElementById("graph-world");
  const edgesGroup = document.getElementById("edges-group");
  const wirePreview = document.getElementById("wire-preview");
  const nodeLayer = document.getElementById("node-layer");
  const crumbBar = document.getElementById("crumb-bar");
  const statusEl = document.getElementById("status-bar");
  const zoomBadge = document.getElementById("zoom-badge");
  const btnDeleteEdge = document.getElementById("btn-delete-edge");

  const btnMore = document.getElementById("btn-more");
  const moreMenu = document.getElementById("more-menu");
  const fileInput = document.getElementById("file-input");

  const editModal = document.getElementById("edit-modal");
  const fName = document.getElementById("f-name");
  const fDesc = document.getElementById("f-desc");
  const fGroup = document.getElementById("f-group");
  const inBox = document.getElementById("in-box");
  const outBox = document.getElementById("out-box");

  const chainModal = document.getElementById("chain-modal");
  const chainModalTitle = document.getElementById("chain-modal-title");
  const btnChainModeView = document.getElementById("btn-chain-mode-view");
  const btnChainModeEdit = document.getElementById("btn-chain-mode-edit");
  const chainViewPane = document.getElementById("chain-view-pane");
  const chainEditPane = document.getElementById("chain-edit-pane");
  const cName = document.getElementById("c-name");
  const cDesc = document.getElementById("c-desc");
  const cStagesBox = document.getElementById("c-stages-box");
  const cAscii = document.getElementById("c-ascii");
  const cInBox = document.getElementById("c-in-box");
  const cOutBox = document.getElementById("c-out-box");
  const btnChainSwitchEdit = document.getElementById("btn-chain-switch-edit");
  const btnChainCancel = document.getElementById("btn-chain-cancel");
  const btnChainApply = document.getElementById("btn-chain-apply");

  const pasteModal = document.getElementById("paste-modal");
  const pasteTextarea = document.getElementById("paste-textarea");

  // 인터랙션 상태
  const activePointers = new Map();
  let panState = null;
  let pinchState = null;
  let dragNodeState = null;
  let wireState = null;
  let tapPortSource = null;
  let longTimer = null;
  let longTarget = null;
  let chainMode = "view";
  let chainDraft = null;
  let chainDirty = false;
  let chainFocusTimer = null;

  // ---------- 모델 헬퍼 ----------

  function findNode(id) {
    for (const n of state.nodes) {
      if (n.id === id) {
        return n;
      }
    }
    return null;
  }

  function byIdMap() {
    const m = {};
    for (const n of state.nodes) {
      m[n.id] = n;
    }
    return m;
  }

  function idByPath(path) {
    if (!path) {
      return 0;
    }
    const m = byIdMap();
    for (const n of state.nodes) {
      if (ArchFormat.nodePath(m, n.id) === path) {
        return n.id;
      }
    }
    return 0;
  }

  function hasChildren(id) {
    return state.nodes.some((n) => n.parent === id);
  }

  function descendants(id) {
    const res = [id];
    let i = 0;
    while (i < res.length) {
      for (const n of state.nodes) {
        if (n.parent === res[i]) {
          res.push(n.id);
        }
      }
      i += 1;
    }
    return res;
  }

  function uniqueName(base, exceptId, parent) {
    let b = ArchFormat.clean(base);
    if (b === "") {
      b = "Node";
    }
    let cand = b;
    let i = 2;
    while (true) {
      const taken = state.nodes.some(
        (n) => n.parent === parent && n.name === cand && n.id !== exceptId
      );
      if (!taken) {
        return cand;
      }
      cand = `${b}_${i}`;
      i += 1;
    }
  }

  function hasEdge(e) {
    return state.edges.some(
      (x) =>
        x.s === e.s &&
        x.a === e.a &&
        x.ap === e.ap &&
        x.b === e.b &&
        x.bp === e.bp
    );
  }

  function viewsById() {
    state.views[state.shownScope] = {
      scroll: { x: state.scroll.x, y: state.scroll.y },
      zoom: state.zoom,
    };
    return state.views;
  }

  function setStatus(msg) {
    statusEl.textContent = msg;
  }

  function clampZoom(z) {
    return Math.min(2.0, Math.max(0.2, z));
  }

  // ---------- 좌표 및 뷰 변환 ----------

  function applyTransform() {
    worldEl.style.transform = `translate(${-state.scroll.x}px, ${-state.scroll.y}px) scale(${state.zoom})`;
    const gridSize = 28 * state.zoom;
    viewport.style.backgroundSize = `${gridSize}px ${gridSize}px`;
    viewport.style.backgroundPosition = `${-state.scroll.x}px ${-state.scroll.y}px`;
    zoomBadge.textContent = `${Math.round(state.zoom * 100)}%`;
  }

  function clientToWorld(clientX, clientY) {
    const rect = viewport.getBoundingClientRect();
    return {
      x: (clientX - rect.left + state.scroll.x) / state.zoom,
      y: (clientY - rect.top + state.scroll.y) / state.zoom,
    };
  }

  function restoreView() {
    const v = state.views[state.cur];
    if (v) {
      state.zoom = clampZoom(v.zoom);
      state.scroll = { x: v.scroll.x, y: v.scroll.y };
    } else if (state.cur === 0) {
      state.zoom = 1.0;
      state.scroll = { x: 0, y: 0 };
    } else {
      state.zoom = 0.7;
      state.scroll = { x: -420, y: -40 };
    }
    applyTransform();
  }

  function zoomAtClient(newZoom, clientX, clientY) {
    const clamped = clampZoom(newZoom);
    if (Math.abs(clamped - state.zoom) < 0.0001) {
      return;
    }
    const rect = viewport.getBoundingClientRect();
    const vx = clientX - rect.left;
    const vy = clientY - rect.top;
    const wx = (vx + state.scroll.x) / state.zoom;
    const wy = (vy + state.scroll.y) / state.zoom;
    state.zoom = clamped;
    state.scroll.x = wx * state.zoom - vx;
    state.scroll.y = wy * state.zoom - vy;
    applyTransform();
  }

  function fitView() {
    const els = nodeLayer.querySelectorAll(".graph-node");
    if (els.length === 0) {
      state.zoom = 1.0;
      state.scroll = { x: 0, y: 0 };
      applyTransform();
      return;
    }
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const el of els) {
      const x = parseFloat(el.style.left) || 0;
      const y = parseFloat(el.style.top) || 0;
      const w = el.offsetWidth || 260;
      const h = el.offsetHeight || 120;
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x + w);
      maxY = Math.max(maxY, y + h);
    }
    const vw = viewport.clientWidth || 800;
    const vh = viewport.clientHeight || 500;
    const pad = 64;
    const bw = Math.max(1, maxX - minX);
    const bh = Math.max(1, maxY - minY);
    const z = clampZoom(Math.min((vw - pad * 2) / bw, (vh - pad * 2) / bh, 1.2));
    state.zoom = z;
    const cx = (minX + maxX) * 0.5;
    const cy = (minY + maxY) * 0.5;
    state.scroll.x = cx * z - vw * 0.5;
    state.scroll.y = cy * z - vh * 0.5;
    applyTransform();
  }

  // ---------- 그래프 렌더링 ----------

  function cancelLongPress() {
    if (longTimer !== null) {
      clearTimeout(longTimer);
      longTimer = null;
    }
    longTarget = null;
  }

  function startLongPress(id, isGroup, clientX, clientY) {
    cancelLongPress();
    longTarget = { id, isGroup, x: clientX, y: clientY };
    longTimer = setTimeout(() => {
      const target = longTarget;
      longTimer = null;
      longTarget = null;
      dragNodeState = null;
      if (!target) {
        return;
      }
      if (target.isGroup) {
        enterScope(target.id);
      } else {
        openEdit(target.id);
      }
    }, LONG_PRESS_MS);
  }

  function setSelectedNode(nodeKey) {
    state.selectedNodeKey = nodeKey;
    if (nodeKey !== null) {
      state.selectedEdgeIdx = -1;
      btnDeleteEdge.classList.add("hidden");
    }
    for (const el of nodeLayer.children) {
      el.classList.toggle("selected", el.dataset.key === nodeKey);
    }
    renderEdges();
  }

  function setSelectedEdge(idx) {
    state.selectedEdgeIdx = idx;
    if (idx >= 0) {
      state.selectedNodeKey = null;
      for (const el of nodeLayer.children) {
        el.classList.remove("selected");
      }
      btnDeleteEdge.classList.remove("hidden");
    } else {
      btnDeleteEdge.classList.add("hidden");
    }
    renderEdges();
  }

  function makePortDot(nodeKey, dir, slotIdx, isPin) {
    const dot = document.createElement("div");
    dot.className = `port-dot ${dir === "in" ? "in-dot" : "out-dot"}${isPin ? " is-pin" : ""}`;
    dot.dataset.nodeKey = nodeKey;
    dot.dataset.dir = dir;
    dot.dataset.slot = String(slotIdx);
    dot.title = dir === "in" ? "입력 포트" : "출력 포트";

    dot.addEventListener("pointerdown", (ev) => {
      if (ev.button !== 0 && ev.pointerType === "mouse") {
        return;
      }
      ev.stopPropagation();
      cancelLongPress();
      onPortPointerDown(dot, ev);
    });

    return dot;
  }

  function makeChevronEl(st, idx, isFirst, showTooltip) {
    const chev = document.createElement("div");
    chev.className = `chain-chevron${isFirst ? " is-first" : ""}`;
    chev.dataset.stageIdx = String(idx);

    const inner = document.createElement("div");
    inner.className = "chain-chevron-inner";

    const top = document.createElement("div");
    top.className = "chain-step-top";

    const badge = document.createElement("span");
    badge.className = "chain-step-idx";
    badge.textContent = String(idx);

    const nm = document.createElement("span");
    nm.className = "chain-step-name";
    nm.textContent = st.name || `${idx}단계`;

    top.appendChild(badge);
    top.appendChild(nm);
    inner.appendChild(top);

    if (st.ui) {
      const uiEl = document.createElement("div");
      uiEl.className = "chain-step-ui";
      uiEl.textContent = `UI: ${st.ui}`;
      inner.appendChild(uiEl);
    }

    if (showTooltip) {
      const tip = [`[${idx}] ${st.name}`];
      if (st.ui) {
        tip.push(`UI: ${st.ui}`);
      }
      if (st.ops) {
        tip.push(`조작: ${st.ops}`);
      }
      if (st.desc) {
        tip.push(st.desc);
      }
      chev.title = tip.join("\n");
    }

    chev.appendChild(inner);
    return chev;
  }

  function makeNodeEl(n) {
    const el = document.createElement("div");
    const key = `n${n.id}`;
    const isChain = !n.is_group && Boolean(n.is_chain);
    el.className = `graph-node${n.is_group ? " is-group" : ""}${isChain ? " is-chain" : ""}${state.selectedNodeKey === key ? " selected" : ""}`;
    el.dataset.key = key;
    el.dataset.id = String(n.id);
    el.style.left = `${n.pos.x}px`;
    el.style.top = `${n.pos.y}px`;

    const header = document.createElement("div");
    header.className = "node-header";
    const title = document.createElement("div");
    title.className = "node-title";
    title.textContent = (n.is_group ? "▣ " : isChain ? "⟫ " : "") + n.name;
    header.appendChild(title);

    if (n.is_group) {
      const eb = document.createElement("button");
      eb.className = "node-edit-btn";
      eb.type = "button";
      eb.textContent = "✎";
      eb.title = "그룹 편집";
      eb.addEventListener("pointerdown", (ev) => ev.stopPropagation());
      eb.addEventListener("click", (ev) => {
        ev.stopPropagation();
        openEdit(n.id);
      });
      header.appendChild(eb);
    } else if (isChain) {
      const hr = document.createElement("div");
      hr.className = "node-header-right";

      const stages = Array.isArray(n.stages) ? n.stages : [];
      const stBadge = document.createElement("span");
      stBadge.className = "chain-meta-badge";
      stBadge.textContent = `${stages.length}단계`;
      hr.appendChild(stBadge);

      if (n.ascii_format) {
        const ascBadge = document.createElement("span");
        ascBadge.className = "chain-meta-badge ascii";
        ascBadge.textContent = "ASCII";
        hr.appendChild(ascBadge);
      }

      const eb = document.createElement("button");
      eb.className = "node-edit-btn";
      eb.type = "button";
      eb.textContent = "✎";
      eb.title = "연쇄노드 편집";
      eb.addEventListener("pointerdown", (ev) => ev.stopPropagation());
      eb.addEventListener("click", (ev) => {
        ev.stopPropagation();
        openChainModal(n.id, "edit", -1);
      });
      hr.appendChild(eb);
      header.appendChild(hr);
    }
    el.appendChild(header);

    if (n.desc) {
      const desc = document.createElement("div");
      desc.className = "node-desc";
      desc.textContent = n.desc;
      el.appendChild(desc);
    }

    if (isChain) {
      const stages = Array.isArray(n.stages) ? n.stages : [];
      if (stages.length > 0) {
        const strip = document.createElement("div");
        strip.className = "chain-strip";
        for (let i = 0; i < stages.length; i++) {
          strip.appendChild(makeChevronEl(stages[i], i, i === 0, true));
        }
        el.appendChild(strip);
      } else {
        const emptyMsg = document.createElement("div");
        emptyMsg.className = "chain-strip-empty";
        emptyMsg.textContent = "더블클릭하거나 ✎를 눌러 단계와 ASCII 구조를 추가하세요";
        el.appendChild(emptyMsg);
      }
    }

    const body = document.createElement("div");
    body.className = "node-body";
    const rows = Math.max(n.ins.length, n.outs.length);
    if (rows === 0) {
      if (isChain) {
        body.classList.add("is-empty");
      } else {
        const sp = document.createElement("div");
        sp.className = "node-spacer";
        body.appendChild(sp);
      }
    }
    for (let i = 0; i < rows; i++) {
      const row = document.createElement("div");
      row.className = "port-row";

      if (i < n.ins.length) {
        row.appendChild(makePortDot(key, "in", i, false));
        const l = document.createElement("span");
        l.className = "port-label port-label-in";
        l.textContent = n.ins[i].name;
        if (n.ins[i].desc) {
          l.title = n.ins[i].desc;
        }
        row.appendChild(l);
      }

      if (i < n.outs.length) {
        const r = document.createElement("span");
        r.className = "port-label port-label-out";
        r.textContent = n.outs[i].name;
        if (n.outs[i].desc) {
          r.title = n.outs[i].desc;
        }
        row.appendChild(r);
        row.appendChild(makePortDot(key, "out", i, false));
      }

      body.appendChild(row);
    }
    el.appendChild(body);

    // 우클릭 / 더블클릭 / 길게 누르기 / 드래그 이동
    el.addEventListener("contextmenu", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      cancelLongPress();
      if (n.is_group) {
        enterScope(n.id);
      } else if (isChain) {
        openChainModal(n.id, "view", -1);
      } else {
        openEdit(n.id);
      }
    });

    el.addEventListener("dblclick", (ev) => {
      if (ev.target.closest(".node-edit-btn") || ev.target.closest(".port-dot")) {
        return;
      }
      ev.stopPropagation();
      cancelLongPress();
      if (n.is_group) {
        enterScope(n.id);
      } else if (isChain) {
        const chev = ev.target.closest(".chain-chevron");
        const stIdx = chev ? Number(chev.dataset.stageIdx) : -1;
        openChainModal(n.id, "view", Number.isFinite(stIdx) ? stIdx : -1);
      } else {
        openEdit(n.id);
      }
    });

    el.addEventListener("pointerdown", (ev) => {
      if (ev.button !== 0 && ev.pointerType === "mouse") {
        return;
      }
      if (ev.target.closest(".node-edit-btn") || ev.target.closest(".port-dot")) {
        return;
      }
      ev.stopPropagation();
      setSelectedNode(key);
      dragNodeState = {
        type: "node",
        node: n,
        el: el,
        pointerId: ev.pointerId,
        startClientX: ev.clientX,
        startClientY: ev.clientY,
        origX: n.pos.x,
        origY: n.pos.y,
        moved: false,
      };
      startLongPress(n.id, n.is_group, ev.clientX, ev.clientY);
    });

    return el;
  }

  function makePinEl(grp, isIn) {
    const el = document.createElement("div");
    const key = isIn ? "pin_in" : "pin_out";
    const pos = isIn ? grp.pin_in : grp.pin_out;
    el.className = `graph-node is-pin${state.selectedNodeKey === key ? " selected" : ""}`;
    el.dataset.key = key;
    el.style.left = `${pos.x}px`;
    el.style.top = `${pos.y}px`;

    const header = document.createElement("div");
    header.className = "node-header";
    const title = document.createElement("div");
    title.className = "node-title";
    title.textContent = (isIn ? "입력 ▸ " : "▸ 출력 ") + grp.name;
    header.appendChild(title);

    const eb = document.createElement("button");
    eb.className = "node-edit-btn";
    eb.type = "button";
    eb.textContent = "✎";
    eb.title = "그룹 포트 편집";
    eb.addEventListener("pointerdown", (ev) => ev.stopPropagation());
    eb.addEventListener("click", (ev) => {
      ev.stopPropagation();
      openEdit(grp.id);
    });
    header.appendChild(eb);
    el.appendChild(header);

    const body = document.createElement("div");
    body.className = "node-body";
    const ports = isIn ? grp.ins : grp.outs;
    if (ports.length === 0) {
      const hint = document.createElement("div");
      hint.className = "node-hint";
      hint.textContent = "✎로 포트 추가";
      body.appendChild(hint);
    } else {
      for (let i = 0; i < ports.length; i++) {
        const row = document.createElement("div");
        row.className = "port-row";
        const lbl = document.createElement("span");
        lbl.className = `port-label ${isIn ? "port-label-out" : "port-label-in"}`;
        lbl.textContent = ports[i].name;
        if (ports[i].desc) {
          lbl.title = ports[i].desc;
        }
        if (isIn) {
          row.appendChild(lbl);
          row.appendChild(makePortDot("pin_in", "out", i, true));
        } else {
          row.appendChild(makePortDot("pin_out", "in", i, true));
          row.appendChild(lbl);
        }
        body.appendChild(row);
      }
    }
    el.appendChild(body);

    el.addEventListener("pointerdown", (ev) => {
      if (ev.button !== 0 && ev.pointerType === "mouse") {
        return;
      }
      if (ev.target.closest(".node-edit-btn") || ev.target.closest(".port-dot")) {
        return;
      }
      ev.stopPropagation();
      setSelectedNode(key);
      dragNodeState = {
        type: key,
        node: grp,
        el: el,
        pointerId: ev.pointerId,
        startClientX: ev.clientX,
        startClientY: ev.clientY,
        origX: pos.x,
        origY: pos.y,
        moved: false,
      };
    });

    return el;
  }

  function updateCrumbs() {
    crumbBar.innerHTML = "";
    const chain = [];
    let id = state.cur;
    let guard = 0;
    while (id !== 0 && guard < 64) {
      const n = findNode(id);
      if (!n) {
        break;
      }
      chain.unshift(n);
      id = n.parent;
      guard += 1;
    }

    const addCrumb = (text, targetId) => {
      const b = document.createElement("button");
      b.className = "crumb-btn";
      b.type = "button";
      b.textContent = text;
      b.disabled = targetId === state.cur;
      b.addEventListener("click", () => enterScope(targetId));
      crumbBar.appendChild(b);
    };

    addCrumb("루트", 0);
    for (const n of chain) {
      const sep = document.createElement("span");
      sep.className = "crumb-sep";
      sep.textContent = "›";
      crumbBar.appendChild(sep);
      addCrumb(n.name, n.id);
    }
  }

  function bezierPath(x1, y1, x2, y2) {
    const dx = Math.max(48, Math.abs(x2 - x1) * 0.55);
    return `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
  }

  function getPortWorldPos(nodeKey, dir, slotIdx) {
    const dot = nodeLayer.querySelector(
      `.port-dot[data-node-key="${nodeKey}"][data-dir="${dir}"][data-slot="${slotIdx}"]`
    );
    if (!dot) {
      return null;
    }
    const worldRect = worldEl.getBoundingClientRect();
    const dotRect = dot.getBoundingClientRect();
    return {
      x: (dotRect.left + dotRect.width * 0.5 - worldRect.left) / state.zoom,
      y: (dotRect.top + dotRect.height * 0.5 - worldRect.top) / state.zoom,
    };
  }

  function renderEdges() {
    edgesGroup.innerHTML = "";
    const grp = findNode(state.cur);
    for (let idx = 0; idx < state.edges.length; idx++) {
      const e = state.edges[idx];
      if (e.s !== state.cur) {
        continue;
      }
      let fn = "";
      let fp = -1;
      let tn = "";
      let tp = -1;

      if (e.a === -1) {
        if (!grp) {
          continue;
        }
        fn = "pin_in";
        fp = ArchFormat.findPort(grp.ins, e.ap);
      } else {
        const a = findNode(e.a);
        if (!a || a.parent !== state.cur) {
          continue;
        }
        fn = `n${a.id}`;
        fp = ArchFormat.findPort(a.outs, e.ap);
      }

      if (e.b === -1) {
        if (!grp) {
          continue;
        }
        tn = "pin_out";
        tp = ArchFormat.findPort(grp.outs, e.bp);
      } else {
        const b = findNode(e.b);
        if (!b || b.parent !== state.cur) {
          continue;
        }
        tn = `n${b.id}`;
        tp = ArchFormat.findPort(b.ins, e.bp);
      }

      if (fp < 0 || tp < 0) {
        continue;
      }
      const p1 = getPortWorldPos(fn, "out", fp);
      const p2 = getPortWorldPos(tn, "in", tp);
      if (!p1 || !p2) {
        continue;
      }

      const d = bezierPath(p1.x, p1.y, p2.x, p2.y);
      const isPinEdge = e.a === -1 || e.b === -1;
      const isSelected = idx === state.selectedEdgeIdx;

      const hit = document.createElementNS("http://www.w3.org/2000/svg", "path");
      hit.setAttribute("d", d);
      hit.setAttribute("class", "edge-hit");
      hit.addEventListener("pointerdown", (ev) => {
        ev.stopPropagation();
        setSelectedEdge(idx);
        setStatus("연결 선택됨 · Delete 키 또는 상/하단 버튼으로 끊기");
      });

      const line = document.createElementNS("http://www.w3.org/2000/svg", "path");
      line.setAttribute("d", d);
      line.setAttribute(
        "class",
        `edge-line${isPinEdge ? " pin-edge" : ""}${isSelected ? " selected" : ""}`
      );

      edgesGroup.appendChild(hit);
      edgesGroup.appendChild(line);
    }
  }

  function rebuild() {
    if (state.cur !== 0 && !findNode(state.cur)) {
      state.cur = 0;
    }
    state.selectedEdgeIdx = -1;
    btnDeleteEdge.classList.add("hidden");
    nodeLayer.innerHTML = "";
    edgesGroup.innerHTML = "";

    const grp = findNode(state.cur);
    if (grp) {
      nodeLayer.appendChild(makePinEl(grp, true));
      nodeLayer.appendChild(makePinEl(grp, false));
    }
    for (const n of state.nodes) {
      if (n.parent === state.cur) {
        nodeLayer.appendChild(makeNodeEl(n));
      }
    }
    state.shownScope = state.cur;
    updateCrumbs();
    requestAnimationFrame(renderEdges);
  }

  function enterScope(id) {
    cancelLongPress();
    state.views[state.shownScope] = {
      scroll: { x: state.scroll.x, y: state.scroll.y },
      zoom: state.zoom,
    };
    state.cur = id;
    state.selectedNodeKey = null;
    rebuild();
    restoreView();
  }

  // ---------- 연결 (드래그 & 탭 지원) ----------

  function resolveEdge(fKey, fp, tKey, tp) {
    const grp = findNode(state.cur);
    const e = { s: state.cur, a: 0, ap: 0, b: 0, bp: 0 };

    if (fKey === "pin_in") {
      if (!grp || fp >= grp.ins.length) {
        return null;
      }
      e.a = -1;
      e.ap = grp.ins[fp].uid;
    } else {
      const a = findNode(Number(fKey.slice(1)));
      if (!a || fp >= a.outs.length) {
        return null;
      }
      e.a = a.id;
      e.ap = a.outs[fp].uid;
    }

    if (tKey === "pin_out") {
      if (!grp || tp >= grp.outs.length) {
        return null;
      }
      e.b = -1;
      e.bp = grp.outs[tp].uid;
    } else {
      const b = findNode(Number(tKey.slice(1)));
      if (!b || tp >= b.ins.length) {
        return null;
      }
      e.b = b.id;
      e.bp = b.ins[tp].uid;
    }

    if (e.a === e.b && e.a !== -1) {
      return null;
    }
    return e;
  }

  function connectPorts(outPort, inPort) {
    const e = resolveEdge(outPort.nodeKey, outPort.slot, inPort.nodeKey, inPort.slot);
    if (!e || hasEdge(e)) {
      return false;
    }
    state.edges.push(e);
    rebuild();
    commit();
    return true;
  }

  function findConnectedEdgeToInput(nodeKey, slotIdx) {
    const grp = findNode(state.cur);
    let targetB = 0;
    let targetBp = 0;
    if (nodeKey === "pin_out") {
      if (!grp || slotIdx >= grp.outs.length) {
        return -1;
      }
      targetB = -1;
      targetBp = grp.outs[slotIdx].uid;
    } else {
      const b = findNode(Number(nodeKey.slice(1)));
      if (!b || slotIdx >= b.ins.length) {
        return -1;
      }
      targetB = b.id;
      targetBp = b.ins[slotIdx].uid;
    }
    for (let i = state.edges.length - 1; i >= 0; i--) {
      const e = state.edges[i];
      if (e.s === state.cur && e.b === targetB && e.bp === targetBp) {
        return i;
      }
    }
    return -1;
  }

  function clearTapPort() {
    if (tapPortSource) {
      const prev = nodeLayer.querySelector(
        `.port-dot[data-node-key="${tapPortSource.nodeKey}"][data-dir="${tapPortSource.dir}"][data-slot="${tapPortSource.slot}"]`
      );
      if (prev) {
        prev.classList.remove("active");
      }
      tapPortSource = null;
    }
  }

  function onPortPointerDown(dot, ev) {
    const info = {
      nodeKey: dot.dataset.nodeKey,
      dir: dot.dataset.dir,
      slot: Number(dot.dataset.slot),
    };
    const startWorld = getPortWorldPos(info.nodeKey, info.dir, info.slot) || clientToWorld(ev.clientX, ev.clientY);

    // 이미 연결된 입력 포트에서 드래그하면 기존 선을 떼어서 재연결/해제할 수 있다 (GraphEdit right_disconnects와 동일).
    let detachedEdge = null;
    let anchor = startWorld;
    let effectiveDir = info.dir;
    let effectiveSource = info;

    if (info.dir === "in") {
      const existingIdx = findConnectedEdgeToInput(info.nodeKey, info.slot);
      if (existingIdx >= 0 && (!tapPortSource || tapPortSource.dir !== "out")) {
        detachedEdge = state.edges[existingIdx];
        const grp = findNode(state.cur);
        const fKey = detachedEdge.a === -1 ? "pin_in" : `n${detachedEdge.a}`;
        const fSlot =
          detachedEdge.a === -1
            ? (grp ? ArchFormat.findPort(grp.ins, detachedEdge.ap) : -1)
            : ArchFormat.findPort((findNode(detachedEdge.a) || { outs: [] }).outs, detachedEdge.ap);
        const p = fSlot >= 0 ? getPortWorldPos(fKey, "out", fSlot) : null;
        if (p) {
          anchor = p;
          effectiveDir = "out";
          effectiveSource = { nodeKey: fKey, dir: "out", slot: fSlot };
        }
      }
    }

    wireState = {
      pointerId: ev.pointerId,
      originInfo: info,
      source: effectiveSource,
      dir: effectiveDir,
      anchor: anchor,
      startClientX: ev.clientX,
      startClientY: ev.clientY,
      moved: false,
      detachedIdx: detachedEdge ? state.edges.indexOf(detachedEdge) : -1,
    };

    wirePreview.classList.remove("hidden");
    const curW = clientToWorld(ev.clientX, ev.clientY);
    wirePreview.setAttribute(
      "d",
      effectiveDir === "out"
        ? bezierPath(anchor.x, anchor.y, curW.x, curW.y)
        : bezierPath(curW.x, curW.y, anchor.x, anchor.y)
    );
  }

  function finishWire(ev) {
    const ws = wireState;
    wireState = null;
    wirePreview.classList.add("hidden");
    wirePreview.setAttribute("d", "");

    const elUnder = document.elementFromPoint(ev.clientX, ev.clientY);
    const targetDot = elUnder ? elUnder.closest(".port-dot") : null;

    if (!ws.moved) {
      // 탭으로 연결하기 (모바일 편의)
      const clicked = ws.originInfo;
      if (!tapPortSource) {
        tapPortSource = clicked;
        const dotEl = nodeLayer.querySelector(
          `.port-dot[data-node-key="${clicked.nodeKey}"][data-dir="${clicked.dir}"][data-slot="${clicked.slot}"]`
        );
        if (dotEl) {
          dotEl.classList.add("active");
        }
        setStatus("연결할 반대쪽 포트를 탭하세요 (빈 곳 탭으로 취소)");
        return;
      }
      if (
        tapPortSource.nodeKey === clicked.nodeKey &&
        tapPortSource.dir === clicked.dir &&
        tapPortSource.slot === clicked.slot
      ) {
        clearTapPort();
        setStatus(DEFAULT_STATUS);
        return;
      }
      if (tapPortSource.dir !== clicked.dir) {
        const outP = tapPortSource.dir === "out" ? tapPortSource : clicked;
        const inP = tapPortSource.dir === "in" ? tapPortSource : clicked;
        clearTapPort();
        if (connectPorts(outP, inP)) {
          setStatus("연결됨");
        }
        return;
      }
      clearTapPort();
      tapPortSource = clicked;
      const dotEl = nodeLayer.querySelector(
        `.port-dot[data-node-key="${clicked.nodeKey}"][data-dir="${clicked.dir}"][data-slot="${clicked.slot}"]`
      );
      if (dotEl) {
        dotEl.classList.add("active");
      }
      return;
    }

    clearTapPort();

    if (ws.detachedIdx >= 0) {
      // 기존 연결 해제 후 새 대상에 연결 시도
      state.edges.splice(ws.detachedIdx, 1);
      if (targetDot && targetDot.dataset.dir === "in") {
        const inP = {
          nodeKey: targetDot.dataset.nodeKey,
          dir: "in",
          slot: Number(targetDot.dataset.slot),
        };
        const e = resolveEdge(ws.source.nodeKey, ws.source.slot, inP.nodeKey, inP.slot);
        if (e && !hasEdge(e)) {
          state.edges.push(e);
        }
      }
      rebuild();
      commit();
      return;
    }

    if (targetDot && targetDot.dataset.dir !== ws.dir) {
      const targetInfo = {
        nodeKey: targetDot.dataset.nodeKey,
        dir: targetDot.dataset.dir,
        slot: Number(targetDot.dataset.slot),
      };
      const outP = ws.dir === "out" ? ws.source : targetInfo;
      const inP = ws.dir === "in" ? ws.source : targetInfo;
      connectPorts(outP, inP);
    }
  }

  // ---------- 캔버스 포인터 / 휠 / 터치 이벤트 ----------

  viewport.addEventListener("pointerdown", (ev) => {
    if (ev.target.closest("#zoom-badge") || ev.target.closest("#btn-delete-edge")) {
      return;
    }
    moreMenu.classList.add("hidden");
    btnMore.setAttribute("aria-expanded", "false");

    activePointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });

    if (activePointers.size === 2) {
      // 핀치 줌 시작
      cancelLongPress();
      dragNodeState = null;
      panState = null;
      const pts = Array.from(activePointers.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1;
      const midX = (pts[0].x + pts[1].x) * 0.5;
      const midY = (pts[0].y + pts[1].y) * 0.5;
      const rect = viewport.getBoundingClientRect();
      pinchState = {
        startDist: dist,
        startZoom: state.zoom,
        worldMidX: (midX - rect.left + state.scroll.x) / state.zoom,
        worldMidY: (midY - rect.top + state.scroll.y) / state.zoom,
      };
      return;
    }

    if (ev.button === 0 || ev.pointerType !== "mouse") {
      clearTapPort();
      setSelectedNode(null);
      setSelectedEdge(-1);
      panState = {
        pointerId: ev.pointerId,
        startClientX: ev.clientX,
        startClientY: ev.clientY,
        origScrollX: state.scroll.x,
        origScrollY: state.scroll.y,
      };
      viewport.classList.add("panning");
    }
  });

  window.addEventListener("pointermove", (ev) => {
    if (activePointers.has(ev.pointerId)) {
      activePointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    }

    if (pinchState && activePointers.size >= 2) {
      const pts = Array.from(activePointers.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1;
      const midX = (pts[0].x + pts[1].x) * 0.5;
      const midY = (pts[0].y + pts[1].y) * 0.5;
      const rect = viewport.getBoundingClientRect();
      const newZoom = clampZoom(pinchState.startZoom * (dist / pinchState.startDist));
      state.zoom = newZoom;
      state.scroll.x = pinchState.worldMidX * newZoom - (midX - rect.left);
      state.scroll.y = pinchState.worldMidY * newZoom - (midY - rect.top);
      applyTransform();
      return;
    }

    if (wireState && wireState.pointerId === ev.pointerId) {
      if (
        !wireState.moved &&
        Math.hypot(ev.clientX - wireState.startClientX, ev.clientY - wireState.startClientY) > 6
      ) {
        wireState.moved = true;
      }
      const curW = clientToWorld(ev.clientX, ev.clientY);
      wirePreview.setAttribute(
        "d",
        wireState.dir === "out"
          ? bezierPath(wireState.anchor.x, wireState.anchor.y, curW.x, curW.y)
          : bezierPath(curW.x, curW.y, wireState.anchor.x, wireState.anchor.y)
      );
      return;
    }

    if (dragNodeState && dragNodeState.pointerId === ev.pointerId) {
      const dx = ev.clientX - dragNodeState.startClientX;
      const dy = ev.clientY - dragNodeState.startClientY;
      if (!dragNodeState.moved && Math.hypot(dx, dy) > 8) {
        dragNodeState.moved = true;
        cancelLongPress();
      }
      if (dragNodeState.moved) {
        const nx = dragNodeState.origX + dx / state.zoom;
        const ny = dragNodeState.origY + dy / state.zoom;
        if (dragNodeState.type === "pin_in") {
          dragNodeState.node.pin_in.x = nx;
          dragNodeState.node.pin_in.y = ny;
        } else if (dragNodeState.type === "pin_out") {
          dragNodeState.node.pin_out.x = nx;
          dragNodeState.node.pin_out.y = ny;
        } else {
          dragNodeState.node.pos.x = nx;
          dragNodeState.node.pos.y = ny;
        }
        dragNodeState.el.style.left = `${nx}px`;
        dragNodeState.el.style.top = `${ny}px`;
        renderEdges();
      }
      return;
    }

    if (panState && panState.pointerId === ev.pointerId) {
      const dx = ev.clientX - panState.startClientX;
      const dy = ev.clientY - panState.startClientY;
      state.scroll.x = panState.origScrollX - dx;
      state.scroll.y = panState.origScrollY - dy;
      applyTransform();
    }
  });

  function onPointerEnd(ev) {
    activePointers.delete(ev.pointerId);
    cancelLongPress();

    if (pinchState && activePointers.size < 2) {
      pinchState = null;
    }

    if (wireState && wireState.pointerId === ev.pointerId) {
      finishWire(ev);
    }

    if (dragNodeState && dragNodeState.pointerId === ev.pointerId) {
      const moved = dragNodeState.moved;
      dragNodeState = null;
      if (moved) {
        commit();
      }
    }

    if (panState && panState.pointerId === ev.pointerId) {
      panState = null;
      viewport.classList.remove("panning");
    }
  }

  window.addEventListener("pointerup", onPointerEnd);
  window.addEventListener("pointercancel", onPointerEnd);

  viewport.addEventListener(
    "wheel",
    (ev) => {
      ev.preventDefault();
      const factor = ev.deltaY < 0 ? 1.1 : 1 / 1.1;
      zoomAtClient(state.zoom * factor, ev.clientX, ev.clientY);
    },
    { passive: false }
  );

  // ---------- 노드 / 그룹 추가·삭제·편집 ----------

  function removeNode(id) {
    const n = findNode(id);
    if (!n) {
      return;
    }
    const ids = new Set(descendants(id));
    if (ids.has(state.cur)) {
      state.cur = n.parent;
    }
    state.nodes = state.nodes.filter((x) => !ids.has(x.id));
    state.edges = state.edges.filter(
      (e) => !ids.has(e.s) && !ids.has(e.a) && !ids.has(e.b)
    );
  }

  function addNode(isGroup) {
    const vw = viewport.clientWidth || 800;
    const vh = viewport.clientHeight || 500;
    const pos = {
      x: (state.scroll.x + vw * 0.5) / state.zoom - 120,
      y: (state.scroll.y + vh * 0.5) / state.zoom - 40,
    };
    const n = ArchFormat.makeNode(
      state.nextId,
      uniqueName(isGroup ? "Group" : "Node", -1, state.cur),
      state.cur
    );
    n.pos = pos;
    n.is_group = isGroup;
    state.nextId += 1;
    state.nodes.push(n);
    rebuild();
    commit();
    openEdit(n.id);
  }

  function addChain() {
    const vw = viewport.clientWidth || 800;
    const vh = viewport.clientHeight || 500;
    const pos = {
      x: (state.scroll.x + vw * 0.5) / state.zoom - 220,
      y: (state.scroll.y + vh * 0.5) / state.zoom - 70,
    };
    const n = ArchFormat.makeNode(
      state.nextId,
      uniqueName("Chain", -1, state.cur),
      state.cur
    );
    n.pos = pos;
    n.is_chain = true;
    n.stages = [
      { name: "0단계", ui: "", ops: "", desc: "" },
      { name: "1단계", ui: "", ops: "", desc: "" },
    ];
    n.transitions = [{ up: "", down: "" }];
    state.nextId += 1;
    state.nodes.push(n);
    rebuild();
    commit();
    openChainModal(n.id, "edit", -1);
  }

  function addPortRow(box, uid, pname, pdesc, focus, onRemove) {
    const row = document.createElement("div");
    row.className = "edit-port-row";
    row.dataset.uid = String(uid);

    const ne = document.createElement("input");
    ne.type = "text";
    ne.className = "text-input p-name";
    ne.value = pname;
    ne.placeholder = "이름";
    ne.autocomplete = "off";

    const de = document.createElement("input");
    de.type = "text";
    de.className = "text-input p-desc";
    de.value = pdesc;
    de.placeholder = "설명";
    de.autocomplete = "off";

    const rm = document.createElement("button");
    rm.type = "button";
    rm.className = "p-del";
    rm.textContent = "−";
    rm.title = "포트 삭제";
    rm.addEventListener("click", () => {
      row.remove();
      if (onRemove) {
        onRemove();
      }
    });

    row.appendChild(ne);
    row.appendChild(de);
    row.appendChild(rm);
    box.appendChild(row);
    if (focus) {
      ne.focus();
    }
  }

  function previewPortRows(box) {
    const res = [];
    const used = new Set();
    for (const row of box.children) {
      const rawName = row.querySelector(".p-name").value;
      let nm = ArchFormat.cleanPort(rawName);
      if (nm === "") {
        continue;
      }
      const base = nm;
      let k = 2;
      while (used.has(nm)) {
        nm = `${base}_${k}`;
        k += 1;
      }
      used.add(nm);
      const uid = Number(row.dataset.uid);
      const desc = ArchFormat.cleanDesc(row.querySelector(".p-desc").value);
      res.push({ uid: Number.isNaN(uid) ? -1 : uid, name: nm, desc: desc });
    }
    return res;
  }

  function readPortRows(box) {
    const res = [];
    const used = new Set();
    for (const row of box.children) {
      const rawName = row.querySelector(".p-name").value;
      let nm = ArchFormat.cleanPort(rawName);
      if (nm === "") {
        continue;
      }
      const base = nm;
      let k = 2;
      while (used.has(nm)) {
        nm = `${base}_${k}`;
        k += 1;
      }
      used.add(nm);
      let uid = Number(row.dataset.uid);
      if (uid < 0 || Number.isNaN(uid)) {
        uid = state.nextUid;
        state.nextUid += 1;
      }
      const desc = ArchFormat.cleanDesc(row.querySelector(".p-desc").value);
      res.push({ uid: uid, name: nm, desc: desc });
    }
    return res;
  }

  function pruneNodePortEdges(nid, newIns, newOuts, stillGroup) {
    state.edges = state.edges.filter((e) => {
      if (e.s === nid) {
        if (!stillGroup) {
          return false;
        }
        if (e.a === -1 && ArchFormat.findPort(newIns, e.ap) < 0) {
          return false;
        }
        if (e.b === -1 && ArchFormat.findPort(newOuts, e.bp) < 0) {
          return false;
        }
      }
      if (e.a === nid && ArchFormat.findPort(newOuts, e.ap) < 0) {
        return false;
      }
      if (e.b === nid && ArchFormat.findPort(newIns, e.bp) < 0) {
        return false;
      }
      return true;
    });
  }

  function openEdit(id) {
    const n = findNode(id);
    if (!n) {
      return;
    }
    if (n.is_chain && !n.is_group) {
      openChainModal(id, "view", -1);
      return;
    }
    state.editingId = id;
    fName.value = n.name;
    fDesc.value = n.desc;
    fGroup.checked = n.is_group;
    fGroup.disabled = hasChildren(id);
    inBox.innerHTML = "";
    outBox.innerHTML = "";
    for (const p of n.ins) {
      addPortRow(inBox, p.uid, p.name, p.desc, false);
    }
    for (const p of n.outs) {
      addPortRow(outBox, p.uid, p.name, p.desc, false);
    }
    editModal.classList.remove("hidden");
    setTimeout(() => fName.focus(), 20);
  }

  function blurInside(modalEl) {
    const ae = document.activeElement;
    if (ae && modalEl.contains(ae) && typeof ae.blur === "function") {
      ae.blur();
    }
  }

  function closeEdit() {
    blurInside(editModal);
    editModal.classList.add("hidden");
    state.editingId = -1;
  }

  function applyEdit() {
    const n = findNode(state.editingId);
    if (!n) {
      closeEdit();
      return;
    }
    const newIns = readPortRows(inBox);
    const newOuts = readPortRows(outBox);
    const nid = n.id;
    const stillGroup = fGroup.checked || hasChildren(nid);

    pruneNodePortEdges(nid, newIns, newOuts, stillGroup);

    n.name = uniqueName(fName.value, nid, n.parent);
    n.desc = ArchFormat.cleanDesc(fDesc.value);
    n.is_group = stillGroup;
    if (stillGroup) {
      n.is_chain = false;
    }
    n.ins = newIns;
    n.outs = newOuts;

    closeEdit();
    rebuild();
    commit();
  }

  // ---------- 연쇄노드 열람/편집 모달 ----------

  function isAnyModalOpen() {
    return (
      !editModal.classList.contains("hidden") ||
      !chainModal.classList.contains("hidden") ||
      !pasteModal.classList.contains("hidden")
    );
  }

  function cloneChainDraft(n) {
    ArchFormat.normalizeChain(n);
    return {
      name: n.name,
      desc: n.desc,
      ascii_format: n.ascii_format,
      stages: n.stages.map((s) => ({
        name: s.name,
        ui: s.ui,
        ops: s.ops,
        desc: s.desc,
      })),
      transitions: n.transitions.map((t) => ({
        up: t.up,
        down: t.down,
      })),
      ins: n.ins.map((p) => ({ uid: p.uid, name: p.name, desc: p.desc })),
      outs: n.outs.map((p) => ({ uid: p.uid, name: p.name, desc: p.desc })),
    };
  }

  function markChainDirty() {
    chainDirty = true;
    updateChainFooter();
  }

  function syncDraftFromInputs() {
    if (!chainDraft) {
      return;
    }
    chainDraft.name = cName.value;
    chainDraft.desc = cDesc.value;
    chainDraft.ascii_format = cAscii.value;
    chainDraft.ins = previewPortRows(cInBox);
    chainDraft.outs = previewPortRows(cOutBox);
  }

  function updateChainFooter() {
    const showEditControls = chainMode === "edit" || chainDirty;
    btnChainSwitchEdit.classList.toggle("hidden", showEditControls);
    btnChainApply.classList.toggle("hidden", !showEditControls);
    btnChainCancel.textContent = showEditControls ? "취소" : "닫기";
  }

  function focusChainStageInView(idx) {
    if (idx < 0) {
      return;
    }
    const target = chainViewPane.querySelector(`#chain-view-stage-${idx}`);
    if (!target) {
      return;
    }
    if (chainFocusTimer !== null) {
      clearTimeout(chainFocusTimer);
      chainFocusTimer = null;
    }
    for (const card of chainViewPane.querySelectorAll(".chain-stage-view-card.is-focused")) {
      card.classList.remove("is-focused");
    }
    target.scrollIntoView({ behavior: "smooth", block: "center" });
    target.classList.add("is-focused");
    chainFocusTimer = setTimeout(() => {
      target.classList.remove("is-focused");
      chainFocusTimer = null;
    }, 1600);
  }

  function renderChainView(focusStageIdx) {
    chainViewPane.innerHTML = "";
    if (!chainDraft) {
      return;
    }

    // 1. 개요 + 외부 입출력 포트
    const overview = document.createElement("div");
    overview.className = "chain-overview-card";
    const descP = document.createElement("p");
    const cleanD = ArchFormat.cleanDesc(chainDraft.desc);
    descP.className = `chain-overview-desc${cleanD ? "" : " muted"}`;
    descP.textContent = cleanD || "설명이 없습니다.";
    overview.appendChild(descP);

    if (chainDraft.ins.length > 0 || chainDraft.outs.length > 0) {
      const portsWrap = document.createElement("div");
      portsWrap.className = "chain-ports-summary";
      const addChips = (list, cls, dirLabel) => {
        for (const p of list) {
          const chip = document.createElement("span");
          chip.className = `chain-port-chip ${cls}`;
          if (p.desc) {
            chip.title = p.desc;
          }
          const dir = document.createElement("span");
          dir.className = "chain-port-chip-dir";
          dir.textContent = dirLabel;
          chip.appendChild(dir);
          chip.appendChild(document.createTextNode(p.name));
          portsWrap.appendChild(chip);
        }
      };
      addChips(chainDraft.ins, "in", "IN");
      addChips(chainDraft.outs, "out", "OUT");
      overview.appendChild(portsWrap);
    }
    chainViewPane.appendChild(overview);

    // 2. 가로 쉐브론 미니맵 (클릭 이동)
    const stages = chainDraft.stages;
    const flowHeader = document.createElement("div");
    flowHeader.className = "chain-section-title";
    const flowLbl = document.createElement("span");
    flowLbl.textContent = `공정 흐름 (${stages.length}단계)`;
    flowHeader.appendChild(flowLbl);
    chainViewPane.appendChild(flowHeader);

    if (stages.length > 0) {
      const minimap = document.createElement("div");
      minimap.className = "chain-view-minimap";
      for (let i = 0; i < stages.length; i++) {
        const chev = makeChevronEl(stages[i], i, i === 0, false);
        chev.title = `${i}단계로 이동`;
        chev.addEventListener("click", () => focusChainStageInView(i));
        minimap.appendChild(chev);
      }
      chainViewPane.appendChild(minimap);
    }

    // 3. 세로 공정 및 단계 간 전환 흐름
    const flowWrap = document.createElement("div");
    flowWrap.className = "chain-view-flow";

    if (stages.length === 0) {
      const emptyCard = document.createElement("div");
      emptyCard.className = "chain-overview-card";
      const p = document.createElement("p");
      p.className = "chain-overview-desc muted";
      p.textContent = "등록된 단계가 없습니다. '편집' 탭에서 단계를 추가하세요.";
      emptyCard.appendChild(p);
      flowWrap.appendChild(emptyCard);
    } else {
      const addDetailBox = (parentEl, cls, label, text) => {
        const box = document.createElement("div");
        box.className = `chain-detail-box ${cls}`;
        const lbl = document.createElement("div");
        lbl.className = "chain-detail-label";
        lbl.textContent = label;
        const body = document.createElement("div");
        body.className = "chain-detail-text";
        body.textContent = text;
        box.appendChild(lbl);
        box.appendChild(body);
        parentEl.appendChild(box);
      };

      for (let i = 0; i < stages.length; i++) {
        const st = stages[i];
        const card = document.createElement("div");
        card.className = "chain-stage-view-card";
        card.id = `chain-view-stage-${i}`;

        const head = document.createElement("div");
        head.className = "chain-stage-view-head";

        const titleWrap = document.createElement("div");
        titleWrap.className = "chain-stage-view-title";
        const idxBadge = document.createElement("span");
        idxBadge.className = "chain-step-idx";
        idxBadge.textContent = String(i);
        const stTitle = document.createElement("span");
        stTitle.textContent = st.name || `${i}단계`;
        titleWrap.appendChild(idxBadge);
        titleWrap.appendChild(stTitle);
        head.appendChild(titleWrap);

        const cleanUi = ArchFormat.cleanDesc(st.ui);
        if (cleanUi) {
          const uiBadge = document.createElement("span");
          uiBadge.className = "chain-ui-badge";
          uiBadge.textContent = `UI: ${cleanUi}`;
          head.appendChild(uiBadge);
        }
        card.appendChild(head);

        const cleanOps = ArchFormat.cleanMultiline(st.ops);
        const cleanStDesc = ArchFormat.cleanMultiline(st.desc);
        if (cleanOps) {
          addDetailBox(card, "ops", "달라지는 조작 / 동작", cleanOps);
        }
        if (cleanStDesc) {
          addDetailBox(card, "desc", "단계 설명", cleanStDesc);
        }
        if (!cleanUi && !cleanOps && !cleanStDesc) {
          const hint = document.createElement("p");
          hint.className = "chain-overview-desc muted";
          hint.textContent = "세부 설명이 아직 작성되지 않았습니다.";
          card.appendChild(hint);
        }
        flowWrap.appendChild(card);

        if (i < stages.length - 1) {
          const tr = chainDraft.transitions[i] || { up: "", down: "" };
          const cleanUp = ArchFormat.cleanMultiline(tr.up);
          const cleanDown = ArchFormat.cleanMultiline(tr.down);
          const tRow = document.createElement("div");
          tRow.className = "chain-trans-view-row";

          if (!cleanUp && !cleanDown) {
            const emptyTrans = document.createElement("div");
            emptyTrans.className = "chain-trans-view-empty";
            emptyTrans.textContent = `⇅ ${i}단계 ↔ ${i + 1}단계 전환 (미작성)`;
            tRow.appendChild(emptyTrans);
          } else {
            const grid = document.createElement("div");
            grid.className = "chain-trans-grid";

            const makeTransBox = (dirCls, dirTitle, text) => {
              const b = document.createElement("div");
              b.className = `chain-trans-box ${dirCls}`;
              const l = document.createElement("div");
              l.className = "chain-trans-label";
              l.textContent = dirTitle;
              const txt = document.createElement("div");
              txt.className = `chain-trans-text${text ? "" : " muted"}`;
              txt.textContent = text || "(미작성)";
              b.appendChild(l);
              b.appendChild(txt);
              return b;
            };

            grid.appendChild(makeTransBox("up", `→ 올린다 (${i} → ${i + 1})`, cleanUp));
            grid.appendChild(makeTransBox("down", `← 내린다 (${i + 1} → ${i})`, cleanDown));
            tRow.appendChild(grid);
          }
          flowWrap.appendChild(tRow);
        }
      }
    }
    chainViewPane.appendChild(flowWrap);

    // 4. ASCII 파일 내부 구조
    const asciiTitle = document.createElement("div");
    asciiTitle.className = "chain-section-title";
    const asciiLbl = document.createElement("span");
    asciiLbl.textContent = "파일 내부 구조 (ASCII)";
    asciiTitle.appendChild(asciiLbl);
    chainViewPane.appendChild(asciiTitle);

    const asciiClean = ArchFormat.cleanAscii(chainDraft.ascii_format);
    if (asciiClean !== "") {
      const asciiBox = document.createElement("div");
      asciiBox.className = "chain-ascii-view";

      const aHead = document.createElement("div");
      aHead.className = "chain-ascii-head";
      const aHint = document.createElement("span");
      aHint.className = "field-label";
      aHint.textContent = "ASCII 레이아웃";
      const copyBtn = document.createElement("button");
      copyBtn.type = "button";
      copyBtn.className = "mini-btn";
      copyBtn.textContent = "ASCII 복사";
      copyBtn.addEventListener("click", () => {
        copyToClipboard(asciiClean, "ASCII 파일 구조가 복사되었습니다.");
      });
      aHead.appendChild(aHint);
      aHead.appendChild(copyBtn);

      const pre = document.createElement("pre");
      pre.className = "chain-ascii-pre";
      pre.textContent = asciiClean;

      asciiBox.appendChild(aHead);
      asciiBox.appendChild(pre);
      chainViewPane.appendChild(asciiBox);
    } else {
      const emptyAscii = document.createElement("div");
      emptyAscii.className = "chain-overview-card";
      const p = document.createElement("p");
      p.className = "chain-overview-desc muted";
      p.textContent = "등록된 ASCII 내부 구조가 없습니다.";
      emptyAscii.appendChild(p);
      chainViewPane.appendChild(emptyAscii);
    }

    if (focusStageIdx >= 0) {
      requestAnimationFrame(() => focusChainStageInView(focusStageIdx));
    }
  }

  function focusStageNameInput(idx) {
    requestAnimationFrame(() => {
      const inp = cStagesBox.querySelector(`.chain-stage-edit-card[data-idx="${idx}"] .c-stage-name`);
      if (inp) {
        inp.focus();
        inp.select();
      }
    });
  }

  function appendChainStage() {
    if (!chainDraft) {
      return;
    }
    const idx = chainDraft.stages.length;
    chainDraft.stages.push({ name: `${idx}단계`, ui: "", ops: "", desc: "" });
    while (chainDraft.transitions.length < Math.max(0, chainDraft.stages.length - 1)) {
      chainDraft.transitions.push({ up: "", down: "" });
    }
    markChainDirty();
    renderChainStagesEditor();
    focusStageNameInput(idx);
  }

  function insertChainStageAt(insertIdx) {
    if (!chainDraft) {
      return;
    }
    chainDraft.stages.splice(insertIdx, 0, {
      name: `${insertIdx}단계`,
      ui: "",
      ops: "",
      desc: "",
    });
    chainDraft.transitions.splice(insertIdx, 0, { up: "", down: "" });
    markChainDirty();
    renderChainStagesEditor();
    focusStageNameInput(insertIdx);
  }

  function moveChainStage(idx, delta) {
    if (!chainDraft) {
      return;
    }
    const target = idx + delta;
    if (target < 0 || target >= chainDraft.stages.length) {
      return;
    }
    const tmp = chainDraft.stages[idx];
    chainDraft.stages[idx] = chainDraft.stages[target];
    chainDraft.stages[target] = tmp;
    markChainDirty();
    renderChainStagesEditor();
  }

  function removeChainStage(idx) {
    if (!chainDraft || idx < 0 || idx >= chainDraft.stages.length) {
      return;
    }
    const total = chainDraft.stages.length;
    chainDraft.stages.splice(idx, 1);
    if (total <= 1) {
      chainDraft.transitions = [];
    } else if (idx === 0) {
      chainDraft.transitions.splice(0, 1);
    } else if (idx === total - 1) {
      chainDraft.transitions.splice(idx - 1, 1);
    } else {
      const prevT = chainDraft.transitions[idx - 1] || { up: "", down: "" };
      const nextT = chainDraft.transitions[idx] || { up: "", down: "" };
      chainDraft.transitions.splice(idx - 1, 2, {
        up: prevT.up || nextT.up,
        down: nextT.down || prevT.down,
      });
    }
    markChainDirty();
    renderChainStagesEditor();
  }

  function renderChainStagesEditor() {
    cStagesBox.innerHTML = "";
    if (!chainDraft) {
      return;
    }
    const stages = chainDraft.stages;
    while (chainDraft.transitions.length < Math.max(0, stages.length - 1)) {
      chainDraft.transitions.push({ up: "", down: "" });
    }
    chainDraft.transitions.length = Math.max(0, stages.length - 1);

    if (stages.length === 0) {
      const emptyHint = document.createElement("p");
      emptyHint.className = "modal-hint";
      emptyHint.textContent = "아직 단계가 없습니다. 아래 '+ 다음 단계 추가' 버튼을 눌러 시작하세요.";
      cStagesBox.appendChild(emptyHint);
      return;
    }

    const makeFieldGroup = (labelText, control) => {
      const wrap = document.createElement("div");
      wrap.className = "chain-field-group";
      const lbl = document.createElement("label");
      lbl.textContent = labelText;
      wrap.appendChild(lbl);
      wrap.appendChild(control);
      return wrap;
    };

    const makeTextArea = (value, placeholder, rows, onInput) => {
      const ta = document.createElement("textarea");
      ta.className = "text-input";
      ta.rows = rows;
      ta.value = value;
      ta.placeholder = placeholder;
      ta.addEventListener("input", () => {
        onInput(ta.value);
        markChainDirty();
      });
      return ta;
    };

    for (let i = 0; i < stages.length; i++) {
      const st = stages[i];
      const card = document.createElement("div");
      card.className = "chain-stage-edit-card";
      card.dataset.idx = String(i);

      const head = document.createElement("div");
      head.className = "chain-stage-edit-head";

      const badge = document.createElement("span");
      badge.className = "chain-step-idx";
      badge.textContent = String(i);

      const nameInp = document.createElement("input");
      nameInp.type = "text";
      nameInp.className = "text-input c-stage-name";
      nameInp.value = st.name;
      nameInp.placeholder = `${i}단계 이름`;
      nameInp.autocomplete = "off";
      nameInp.addEventListener("input", () => {
        st.name = nameInp.value;
        markChainDirty();
      });

      const actions = document.createElement("div");
      actions.className = "chain-stage-actions";

      const makeActionBtn = (txt, title, cls, disabled, onClick) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = `chain-icon-btn${cls ? " " + cls : ""}`;
        b.textContent = txt;
        b.title = title;
        b.disabled = disabled;
        b.addEventListener("click", onClick);
        return b;
      };

      actions.appendChild(makeActionBtn("↑", "위로 이동", "", i === 0, () => moveChainStage(i, -1)));
      actions.appendChild(makeActionBtn("↓", "아래로 이동", "", i === stages.length - 1, () => moveChainStage(i, 1)));
      actions.appendChild(makeActionBtn("✕", "단계 삭제", "del", false, () => removeChainStage(i)));

      head.appendChild(badge);
      head.appendChild(nameInp);
      head.appendChild(actions);
      card.appendChild(head);

      const grid = document.createElement("div");
      grid.className = "chain-stage-edit-grid";

      const uiInp = document.createElement("input");
      uiInp.type = "text";
      uiInp.className = "text-input";
      uiInp.value = st.ui;
      uiInp.placeholder = "예: 2D 뷰포트 UI (레이어 팔레트)";
      uiInp.autocomplete = "off";
      uiInp.addEventListener("input", () => {
        st.ui = uiInp.value;
        markChainDirty();
      });
      grid.appendChild(makeFieldGroup("연결 UI (이 단계에서 사용하는 화면/모드)", uiInp));

      grid.appendChild(
        makeFieldGroup(
          "달라지는 조작 / 동작",
          makeTextArea(
            st.ops,
            "예: 벡터 곡선 편집 잠금 해제, Ctrl+클릭으로 점 추가",
            2,
            (v) => {
              st.ops = v;
            }
          )
        )
      );

      grid.appendChild(
        makeFieldGroup(
          "단계 설명",
          makeTextArea(
            st.desc,
            "이 단계에서 무엇을 완성하고 어떤 규칙이 적용되는지 적어주세요",
            3,
            (v) => {
              st.desc = v;
            }
          )
        )
      );

      card.appendChild(grid);
      cStagesBox.appendChild(card);

      if (i < stages.length - 1) {
        const tr = chainDraft.transitions[i];
        const tBox = document.createElement("div");
        tBox.className = "chain-trans-edit-box";

        const tHead = document.createElement("div");
        tHead.className = "chain-trans-edit-head";
        const tLbl = document.createElement("span");
        tLbl.textContent = `${i}단계 ↔ ${i + 1}단계 전환`;
        const insBtn = document.createElement("button");
        insBtn.type = "button";
        insBtn.className = "mini-btn";
        insBtn.textContent = "＋ 사이에 단계 삽입";
        insBtn.addEventListener("click", () => insertChainStageAt(i + 1));
        tHead.appendChild(tLbl);
        tHead.appendChild(insBtn);
        tBox.appendChild(tHead);

        const tGrid = document.createElement("div");
        tGrid.className = "chain-trans-grid";
        tGrid.appendChild(
          makeFieldGroup(
            `→ 올린다 (${i} → ${i + 1})`,
            makeTextArea(
              tr.up,
              "다음 단계로 올릴 때 데이터 변환/잠금 처리",
              2,
              (v) => {
                tr.up = v;
              }
            )
          )
        );
        tGrid.appendChild(
          makeFieldGroup(
            `← 내린다 (${i + 1} → ${i})`,
            makeTextArea(
              tr.down,
              "이전 단계로 내릴 때 경고/보존/파괴 처리",
              2,
              (v) => {
                tr.down = v;
              }
            )
          )
        );
        tBox.appendChild(tGrid);
        cStagesBox.appendChild(tBox);
      }
    }
  }

  function setChainMode(mode, focusStageIdx) {
    chainMode = mode === "edit" ? "edit" : "view";
    const isView = chainMode === "view";

    btnChainModeView.classList.toggle("active", isView);
    btnChainModeView.setAttribute("aria-selected", isView ? "true" : "false");
    btnChainModeEdit.classList.toggle("active", !isView);
    btnChainModeEdit.setAttribute("aria-selected", isView ? "false" : "true");

    if (isView) {
      syncDraftFromInputs();
      chainModalTitle.textContent = ArchFormat.clean(chainDraft ? chainDraft.name : "") || "연쇄노드";
      renderChainView(focusStageIdx != null ? focusStageIdx : -1);
      chainEditPane.classList.add("hidden");
      chainViewPane.classList.remove("hidden");
    } else {
      chainViewPane.classList.add("hidden");
      chainEditPane.classList.remove("hidden");
    }
    updateChainFooter();
  }

  function openChainModal(id, initialMode, focusStageIdx) {
    const n = findNode(id);
    if (!n) {
      return;
    }
    state.editingChainId = id;
    chainDraft = cloneChainDraft(n);
    chainDirty = false;
    chainModalTitle.textContent = chainDraft.name || "연쇄노드";

    cName.value = chainDraft.name;
    cDesc.value = chainDraft.desc;
    cAscii.value = chainDraft.ascii_format;
    cInBox.innerHTML = "";
    cOutBox.innerHTML = "";
    for (const p of chainDraft.ins) {
      addPortRow(cInBox, p.uid, p.name, p.desc, false, markChainDirty);
    }
    for (const p of chainDraft.outs) {
      addPortRow(cOutBox, p.uid, p.name, p.desc, false, markChainDirty);
    }
    renderChainStagesEditor();

    chainModal.classList.remove("hidden");
    setChainMode(initialMode || "view", focusStageIdx != null ? focusStageIdx : -1);
    if (initialMode === "edit") {
      setTimeout(() => cName.focus(), 20);
    }
  }

  function closeChainModal() {
    if (chainFocusTimer !== null) {
      clearTimeout(chainFocusTimer);
      chainFocusTimer = null;
    }
    blurInside(chainModal);
    chainModal.classList.add("hidden");
    state.editingChainId = -1;
    chainDraft = null;
    chainDirty = false;
  }

  function applyChainEdit() {
    const n = findNode(state.editingChainId);
    if (!n || !chainDraft) {
      closeChainModal();
      return;
    }
    syncDraftFromInputs();
    const newIns = readPortRows(cInBox);
    const newOuts = readPortRows(cOutBox);
    const nid = n.id;

    pruneNodePortEdges(nid, newIns, newOuts, false);

    n.name = uniqueName(cName.value, nid, n.parent);
    n.desc = ArchFormat.cleanDesc(cDesc.value);
    n.is_group = false;
    n.is_chain = true;
    n.ins = newIns;
    n.outs = newOuts;
    n.stages = chainDraft.stages;
    n.transitions = chainDraft.transitions;
    n.ascii_format = cAscii.value;
    ArchFormat.normalizeChain(n);

    closeChainModal();
    rebuild();
    commit();
    setStatus("연쇄노드가 저장되었습니다.");
  }

  // ---------- 히스토리 / 저장 / 불러오기 ----------

  function serializeText(full) {
    if (!full) {
      return ArchFormat.serializeTop(state.nodes, state.edges);
    }
    return ArchFormat.serializeFull(state.nodes, state.edges, viewsById());
  }

  function saveLocal(text) {
    try {
      localStorage.setItem(STORAGE_KEY, text);
    } catch (_err) {
      setStatus("브라우저 저장 공간(localStorage) 기록 실패");
    }
  }

  function commit() {
    const t = serializeText(true);
    if (state.hidx >= 0 && state.history[state.hidx] === t) {
      return;
    }
    state.history.length = state.hidx + 1;
    state.history.push(t);
    state.hidx += 1;
    if (state.history.length > 100) {
      state.history.shift();
      state.hidx -= 1;
    }
    saveLocal(t);
  }

  function applyText(text, allowEmpty) {
    const r = ArchFormat.parse(text);
    if (r.nodes.length === 0 && !allowEmpty) {
      setStatus("읽을 노드가 없습니다.");
      return false;
    }
    const curPath = ArchFormat.nodePath(byIdMap(), state.cur);
    state.nodes = r.nodes;
    state.edges = r.edges;
    state.nextId = r.next_id;
    state.nextUid = r.next_uid;
    state.cur = idByPath(curPath);
    state.views = {};
    for (const path of Object.keys(r.views)) {
      state.views[idByPath(path)] = r.views[path];
    }
    state.shownScope = state.cur;
    rebuild();
    restoreView();
    if (r.warnings.length > 0) {
      setStatus("경고: " + r.warnings.slice(0, 3).join(" / "));
    }
    return true;
  }

  function undo() {
    if (state.hidx > 0) {
      state.hidx -= 1;
      applyText(state.history[state.hidx], true);
      saveLocal(state.history[state.hidx]);
      setStatus("실행 취소됨");
    }
  }

  function redo() {
    if (state.hidx < state.history.length - 1) {
      state.hidx += 1;
      applyText(state.history[state.hidx], true);
      saveLocal(state.history[state.hidx]);
      setStatus("다시 실행됨");
    }
  }

  async function copyToClipboard(text, okMsg) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        setStatus(okMsg);
        return;
      }
    } catch (_err) {
      // Fallback below
    }
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand("copy");
      setStatus(okMsg);
    } catch (_err) {
      setStatus("클립보드 복사 실패 (브라우저 권한 확인)");
    }
    ta.remove();
  }

  async function handlePasteClick() {
    try {
      if (navigator.clipboard && navigator.clipboard.readText) {
        const text = await navigator.clipboard.readText();
        if (text && text.trim() !== "") {
          if (applyText(text, false)) {
            commit();
            setStatus("클립보드에서 불러왔습니다.");
          }
          return;
        }
      }
    } catch (_err) {
      // 권한 거부 또는 file:// 환경에서는 모달 표시
    }
    pasteTextarea.value = "";
    pasteModal.classList.remove("hidden");
    setTimeout(() => pasteTextarea.focus(), 20);
  }

  function downloadTxt() {
    const text = serializeText(true);
    const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "architecture.txt";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    setStatus("저장됨: architecture.txt");
  }

  function resetNew() {
    if (state.nodes.length > 0 && !window.confirm("현재 보드를 모두 지우고 새로 시작할까요?")) {
      return;
    }
    state.nodes = [];
    state.edges = [];
    state.nextId = 1;
    state.nextUid = 1;
    state.cur = 0;
    state.views = {};
    state.selectedNodeKey = null;
    state.selectedEdgeIdx = -1;
    rebuild();
    restoreView();
    commit();
    setStatus("새 보드가 생성되었습니다.");
  }

  // ---------- 버튼 및 단축키 바인딩 ----------

  document.getElementById("btn-add-node").addEventListener("click", () => addNode(false));
  document.getElementById("btn-add-group").addEventListener("click", () => addNode(true));
  document.getElementById("btn-add-chain").addEventListener("click", addChain);
  document.getElementById("btn-copy-top").addEventListener("click", () => {
    copyToClipboard(serializeText(false), "구조만 복사됨 (AI용, 절취선 위쪽).");
  });
  document.getElementById("btn-paste").addEventListener("click", handlePasteClick);

  btnMore.addEventListener("click", (ev) => {
    ev.stopPropagation();
    const open = moreMenu.classList.toggle("hidden") === false;
    btnMore.setAttribute("aria-expanded", open ? "true" : "false");
  });

  document.addEventListener("click", (ev) => {
    if (!ev.target.closest(".menu-wrap")) {
      moreMenu.classList.add("hidden");
      btnMore.setAttribute("aria-expanded", "false");
    }
  });

  function closeMore() {
    moreMenu.classList.add("hidden");
    btnMore.setAttribute("aria-expanded", "false");
  }

  document.getElementById("btn-copy-full").addEventListener("click", () => {
    closeMore();
    copyToClipboard(serializeText(true), "전체 복사됨 (레이아웃 포함, 백업/공유용).");
  });
  document.getElementById("btn-undo").addEventListener("click", () => {
    closeMore();
    undo();
  });
  document.getElementById("btn-redo").addEventListener("click", () => {
    closeMore();
    redo();
  });
  document.getElementById("btn-save").addEventListener("click", () => {
    closeMore();
    downloadTxt();
  });
  document.getElementById("btn-load").addEventListener("click", () => {
    closeMore();
    fileInput.value = "";
    fileInput.click();
  });
  document.getElementById("btn-fit").addEventListener("click", () => {
    closeMore();
    fitView();
  });
  document.getElementById("btn-new").addEventListener("click", () => {
    closeMore();
    resetNew();
  });

  fileInput.addEventListener("change", () => {
    const file = fileInput.files && fileInput.files[0];
    if (!file) {
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (applyText(String(reader.result || ""), false)) {
        commit();
        setStatus("불러옴: " + file.name);
      }
    };
    reader.readAsText(file, "utf-8");
  });

  zoomBadge.addEventListener("click", () => {
    const vw = viewport.clientWidth || 800;
    const vh = viewport.clientHeight || 500;
    const rect = viewport.getBoundingClientRect();
    zoomAtClient(1.0, rect.left + vw * 0.5, rect.top + vh * 0.5);
  });

  btnDeleteEdge.addEventListener("click", () => {
    if (state.selectedEdgeIdx >= 0 && state.selectedEdgeIdx < state.edges.length) {
      state.edges.splice(state.selectedEdgeIdx, 1);
      setSelectedEdge(-1);
      rebuild();
      commit();
      setStatus("연결이 삭제되었습니다.");
    }
  });

  // 편집 모달 이벤트
  document.getElementById("btn-add-in").addEventListener("click", () => addPortRow(inBox, -1, "", "", true));
  document.getElementById("btn-add-out").addEventListener("click", () => addPortRow(outBox, -1, "", "", true));
  document.getElementById("btn-edit-apply").addEventListener("click", applyEdit);
  document.getElementById("btn-edit-cancel").addEventListener("click", closeEdit);
  document.getElementById("btn-edit-close").addEventListener("click", closeEdit);
  document.getElementById("btn-edit-delete").addEventListener("click", () => {
    const id = state.editingId;
    closeEdit();
    removeNode(id);
    rebuild();
    commit();
  });

  editModal.addEventListener("click", (ev) => {
    if (ev.target === editModal) {
      closeEdit();
    }
  });

  // 연쇄노드 모달 이벤트
  btnChainModeView.addEventListener("click", () => setChainMode("view", -1));
  btnChainModeEdit.addEventListener("click", () => setChainMode("edit", -1));
  btnChainSwitchEdit.addEventListener("click", () => setChainMode("edit", -1));
  document.getElementById("btn-chain-close").addEventListener("click", closeChainModal);
  btnChainCancel.addEventListener("click", closeChainModal);
  btnChainApply.addEventListener("click", applyChainEdit);
  document.getElementById("btn-chain-delete").addEventListener("click", () => {
    const id = state.editingChainId;
    closeChainModal();
    removeNode(id);
    rebuild();
    commit();
  });
  document.getElementById("btn-chain-add-stage-top").addEventListener("click", appendChainStage);
  document.getElementById("btn-chain-add-stage").addEventListener("click", appendChainStage);
  document.getElementById("btn-chain-add-in").addEventListener("click", () => {
    addPortRow(cInBox, -1, "", "", true, markChainDirty);
    markChainDirty();
  });
  document.getElementById("btn-chain-add-out").addEventListener("click", () => {
    addPortRow(cOutBox, -1, "", "", true, markChainDirty);
    markChainDirty();
  });

  cName.addEventListener("input", () => {
    chainModalTitle.textContent = cName.value.trim() || "연쇄노드";
    markChainDirty();
  });
  cDesc.addEventListener("input", markChainDirty);
  cAscii.addEventListener("input", markChainDirty);
  cInBox.addEventListener("input", markChainDirty);
  cOutBox.addEventListener("input", markChainDirty);

  cAscii.addEventListener("keydown", (ev) => {
    if (ev.key === "Tab") {
      ev.preventDefault();
      const start = cAscii.selectionStart;
      const end = cAscii.selectionEnd;
      const val = cAscii.value;
      cAscii.value = val.slice(0, start) + "  " + val.slice(end);
      cAscii.selectionStart = start + 2;
      cAscii.selectionEnd = start + 2;
      markChainDirty();
    }
  });

  chainModal.addEventListener("click", (ev) => {
    if (ev.target === chainModal) {
      if (chainDirty && !window.confirm("수정 중인 내용을 저장하지 않고 닫을까요?")) {
        return;
      }
      closeChainModal();
    }
  });

  // 붙여넣기 모달 이벤트
  function closePasteModal() {
    blurInside(pasteModal);
    pasteModal.classList.add("hidden");
  }
  document.getElementById("btn-paste-close").addEventListener("click", closePasteModal);
  document.getElementById("btn-paste-cancel").addEventListener("click", closePasteModal);
  document.getElementById("btn-paste-apply").addEventListener("click", () => {
    const txt = pasteTextarea.value;
    closePasteModal();
    if (applyText(txt, false)) {
      commit();
      setStatus("텍스트에서 불러왔습니다.");
    }
  });
  pasteModal.addEventListener("click", (ev) => {
    if (ev.target === pasteModal) {
      closePasteModal();
    }
  });

  // 키보드 단축키
  window.addEventListener("keydown", (ev) => {
    const activeTag = document.activeElement ? document.activeElement.tagName : "";
    const inField = activeTag === "INPUT" || activeTag === "TEXTAREA";

    if (ev.key === "Escape") {
      if (!editModal.classList.contains("hidden")) {
        closeEdit();
        return;
      }
      if (!chainModal.classList.contains("hidden")) {
        closeChainModal();
        return;
      }
      if (!pasteModal.classList.contains("hidden")) {
        closePasteModal();
        return;
      }
      clearTapPort();
      closeMore();
      setSelectedNode(null);
      setSelectedEdge(-1);
      return;
    }

    if (ev.key === "Enter" && !editModal.classList.contains("hidden") && activeTag === "INPUT") {
      ev.preventDefault();
      applyEdit();
      return;
    }

    const mod = ev.ctrlKey || ev.metaKey;
    if (mod && ev.key === "Enter" && !chainModal.classList.contains("hidden") && (chainMode === "edit" || chainDirty)) {
      ev.preventDefault();
      applyChainEdit();
      return;
    }

    if (inField || isAnyModalOpen()) {
      return;
    }

    if (mod && ev.key.toLowerCase() === "z" && !ev.shiftKey) {
      ev.preventDefault();
      undo();
    } else if ((mod && ev.key.toLowerCase() === "y") || (mod && ev.shiftKey && ev.key.toLowerCase() === "z")) {
      ev.preventDefault();
      redo();
    } else if (ev.key === "Delete" || ev.key === "Backspace") {
      if (state.selectedEdgeIdx >= 0 && state.selectedEdgeIdx < state.edges.length) {
        ev.preventDefault();
        state.edges.splice(state.selectedEdgeIdx, 1);
        setSelectedEdge(-1);
        rebuild();
        commit();
      } else if (state.selectedNodeKey && state.selectedNodeKey.startsWith("n")) {
        ev.preventDefault();
        removeNode(Number(state.selectedNodeKey.slice(1)));
        state.selectedNodeKey = null;
        rebuild();
        commit();
      }
    }
  });

  // ---------- 초기화 ----------

  (function init() {
    let saved = null;
    try {
      saved = localStorage.getItem(STORAGE_KEY);
    } catch (_err) {
      saved = null;
    }
    if (saved) {
      applyText(saved, true);
    } else {
      rebuild();
      restoreView();
    }
    commit();
  })();
})();
