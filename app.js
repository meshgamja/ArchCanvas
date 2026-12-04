(function () {
  "use strict";

  const ArchFormat = window.ArchFormat;
  const STORAGE_KEY = "archboard_autosave_v1";
  const LONG_PRESS_MS = 600;
  const DEFAULT_STATUS = "배경 드래그: 이동 · 휠/두 손가락: 확대축소 · 노드/구역 더블클릭(길게 누르기): 열기";

  const state = {
    nodes: [],
    edges: [],
    groups: [],
    nextId: 1,
    nextGroupId: 1,
    nextUid: 1,
    history: [],
    hidx: -1,
    scroll: { x: 0, y: 0 },
    zoom: 1.0,
    selectedNodeKey: null, // "n1"
    selectedZoneId: -1,
    selectedEdgeIdx: -1,
    editingId: -1,
    editingZoneId: -1,
    editingChainId: -1,
  };

  // DOM 요소
  const viewport = document.getElementById("graph-viewport");
  const worldEl = document.getElementById("graph-world");
  const zoneLayer = document.getElementById("zone-layer");
  const edgesGroup = document.getElementById("edges-group");
  const wirePreview = document.getElementById("wire-preview");
  const nodeLayer = document.getElementById("node-layer");
  const boardStats = document.getElementById("board-stats");
  const statusEl = document.getElementById("status-bar");
  const zoomBadge = document.getElementById("zoom-badge");
  const btnDeleteEdge = document.getElementById("btn-delete-edge");

  const btnMore = document.getElementById("btn-more");
  const moreMenu = document.getElementById("more-menu");
  const fileInput = document.getElementById("file-input");

  const editModal = document.getElementById("edit-modal");
  const fName = document.getElementById("f-name");
  const fDesc = document.getElementById("f-desc");
  const inBox = document.getElementById("in-box");
  const outBox = document.getElementById("out-box");

  const zoneModal = document.getElementById("zone-modal");
  const zName = document.getElementById("z-name");
  const zDesc = document.getElementById("z-desc");
  const zColorPicker = document.getElementById("z-color-picker");

  const chainModal = document.getElementById("chain-modal");
  const chainModalTitle = document.getElementById("chain-modal-title");
  const btnChainModeView = document.getElementById("btn-chain-mode-view");
  const btnChainModeEdit = document.getElementById("btn-chain-mode-edit");
  const chainViewPane = document.getElementById("chain-view-pane");
  const chainEditPane = document.getElementById("chain-edit-pane");
  const cName = document.getElementById("c-name");
  const cDesc = document.getElementById("c-desc");
  const cEditCounter = document.getElementById("c-edit-counter");
  const cEditMinimap = document.getElementById("c-edit-minimap");
  const cStageDeck = document.getElementById("c-stage-deck");
  const cPortsDetails = document.getElementById("c-ports-details");
  const cPortsSummary = document.getElementById("c-ports-summary");
  const cInBox = document.getElementById("c-in-box");
  const cOutBox = document.getElementById("c-out-box");
  const btnChainInsertAfter = document.getElementById("btn-chain-insert-after");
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
  let chainStageIdx = 0;
  let chainSlideDir = "";
  let editingZoneColor = ArchFormat.GROUP_COLORS[0];

  // ---------- 모델 헬퍼 ----------

  function findNode(id) {
    for (const n of state.nodes) {
      if (n.id === id) {
        return n;
      }
    }
    return null;
  }

  function findGroup(id) {
    for (const g of state.groups) {
      if (g.id === id) {
        return g;
      }
    }
    return null;
  }

  function uniqueName(base, exceptId) {
    let b = ArchFormat.clean(base);
    if (b === "") {
      b = "Node";
    }
    let cand = b;
    let i = 2;
    while (true) {
      const taken = state.nodes.some(
        (n) => n.name === cand && n.id !== exceptId
      );
      if (!taken) {
        return cand;
      }
      cand = `${b}_${i}`;
      i += 1;
    }
  }

  function uniqueGroupName(base, exceptId) {
    let b = ArchFormat.clean(base);
    if (b === "") {
      b = "Group";
    }
    let cand = b;
    let i = 2;
    while (true) {
      const taken = state.groups.some(
        (g) => g.name === cand && g.id !== exceptId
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
        x.a === e.a &&
        x.ap === e.ap &&
        x.b === e.b &&
        x.bp === e.bp
    );
  }

  function measureNodeSizes() {
    const sizes = {};
    for (const el of nodeLayer.querySelectorAll(".graph-node")) {
      const id = Number(el.dataset.id);
      if (id > 0 && el.offsetWidth > 0 && el.offsetHeight > 0) {
        sizes[id] = { w: el.offsetWidth, h: el.offsetHeight };
      }
    }
    return sizes;
  }

  function updateZoneCounts() {
    const sizes = measureNodeSizes();
    for (const el of zoneLayer.querySelectorAll(".graph-zone")) {
      const gid = Number(el.dataset.id);
      const g = findGroup(gid);
      const cntEl = el.querySelector(".zone-count");
      if (g && cntEl) {
        const cnt = ArchFormat.getGroupMembers(g, state.nodes, sizes).length;
        cntEl.textContent = `${cnt}개`;
      }
    }
    if (boardStats) {
      boardStats.textContent = `노드 ${state.nodes.length} · 구역 ${state.groups.length}`;
    }
  }

  function currentView() {
    return {
      scroll: { x: state.scroll.x, y: state.scroll.y },
      zoom: state.zoom,
    };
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

  function restoreView(view) {
    if (view && view.scroll) {
      state.zoom = clampZoom(view.zoom);
      state.scroll = { x: view.scroll.x, y: view.scroll.y };
    } else {
      state.zoom = 1.0;
      state.scroll = { x: 0, y: 0 };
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
    const els = [
      ...zoneLayer.querySelectorAll(".graph-zone"),
      ...nodeLayer.querySelectorAll(".graph-node"),
    ];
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
      const w = parseFloat(el.style.width) || el.offsetWidth || 260;
      const h = parseFloat(el.style.height) || el.offsetHeight || 120;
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

  function startLongPress(kind, id, clientX, clientY) {
    cancelLongPress();
    longTarget = { kind, id, x: clientX, y: clientY };
    longTimer = setTimeout(() => {
      const target = longTarget;
      longTimer = null;
      longTarget = null;
      dragNodeState = null;
      if (!target) {
        return;
      }
      if (target.kind === "zone") {
        openZoneModal(target.id);
      } else {
        openEdit(target.id);
      }
    }, LONG_PRESS_MS);
  }

  function setSelectedNode(nodeKey) {
    state.selectedNodeKey = nodeKey;
    if (nodeKey !== null) {
      state.selectedZoneId = -1;
      state.selectedEdgeIdx = -1;
      btnDeleteEdge.classList.add("hidden");
      for (const z of zoneLayer.children) {
        z.classList.remove("selected");
      }
    }
    for (const el of nodeLayer.children) {
      el.classList.toggle("selected", el.dataset.key === nodeKey);
    }
    renderEdges();
  }

  function setSelectedZone(zoneId) {
    state.selectedZoneId = zoneId;
    if (zoneId > 0) {
      state.selectedNodeKey = null;
      state.selectedEdgeIdx = -1;
      btnDeleteEdge.classList.add("hidden");
      for (const el of nodeLayer.children) {
        el.classList.remove("selected");
      }
      renderEdges();
    }
    for (const z of zoneLayer.children) {
      z.classList.toggle("selected", Number(z.dataset.id) === zoneId);
    }
  }

  function setSelectedEdge(idx) {
    state.selectedEdgeIdx = idx;
    if (idx >= 0) {
      state.selectedNodeKey = null;
      state.selectedZoneId = -1;
      for (const el of nodeLayer.children) {
        el.classList.remove("selected");
      }
      for (const z of zoneLayer.children) {
        z.classList.remove("selected");
      }
      btnDeleteEdge.classList.remove("hidden");
    } else {
      btnDeleteEdge.classList.add("hidden");
    }
    renderEdges();
  }

  function makePortDot(nodeKey, dir, slotIdx) {
    const dot = document.createElement("div");
    dot.className = `port-dot ${dir === "in" ? "in-dot" : "out-dot"}`;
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

  function makeZoneEl(g) {
    const el = document.createElement("div");
    el.className = `graph-zone${state.selectedZoneId === g.id ? " selected" : ""}`;
    el.dataset.id = String(g.id);
    el.dataset.color = ArchFormat.normalizeGroupColor(g.color);
    el.style.left = `${g.pos.x}px`;
    el.style.top = `${g.pos.y}px`;
    el.style.width = `${g.size.w}px`;
    el.style.height = `${g.size.h}px`;

    const header = document.createElement("div");
    header.className = "zone-header";

    const titleWrap = document.createElement("div");
    titleWrap.className = "zone-title-wrap";

    const titleRow = document.createElement("div");
    titleRow.className = "zone-title-row";
    const dot = document.createElement("span");
    dot.className = "zone-dot";
    const title = document.createElement("span");
    title.className = "zone-title";
    title.textContent = g.name;
    titleRow.appendChild(dot);
    titleRow.appendChild(title);
    titleWrap.appendChild(titleRow);

    if (g.desc) {
      const desc = document.createElement("div");
      desc.className = "zone-desc";
      desc.textContent = g.desc;
      titleWrap.appendChild(desc);
    }
    header.appendChild(titleWrap);

    const hr = document.createElement("div");
    hr.className = "zone-header-right";
    const cnt = document.createElement("span");
    cnt.className = "zone-count";
    cnt.textContent = "0개";
    const eb = document.createElement("button");
    eb.type = "button";
    eb.className = "zone-edit-btn";
    eb.textContent = "✎";
    eb.title = "구역 편집";
    eb.addEventListener("pointerdown", (ev) => ev.stopPropagation());
    eb.addEventListener("click", (ev) => {
      ev.stopPropagation();
      openZoneModal(g.id);
    });
    hr.appendChild(cnt);
    hr.appendChild(eb);
    header.appendChild(hr);
    el.appendChild(header);

    const resizeHandle = document.createElement("div");
    resizeHandle.className = "zone-resize";
    resizeHandle.title = "드래그하여 구역 크기 조절";
    el.appendChild(resizeHandle);

    header.addEventListener("contextmenu", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      cancelLongPress();
      openZoneModal(g.id);
    });

    header.addEventListener("dblclick", (ev) => {
      if (ev.target.closest(".zone-edit-btn")) {
        return;
      }
      ev.stopPropagation();
      cancelLongPress();
      openZoneModal(g.id);
    });

    header.addEventListener("pointerdown", (ev) => {
      if (ev.button !== 0 && ev.pointerType === "mouse") {
        return;
      }
      if (ev.target.closest(".zone-edit-btn")) {
        return;
      }
      ev.stopPropagation();
      setSelectedZone(g.id);
      const sizes = measureNodeSizes();
      const members = ArchFormat.getGroupMembers(g, state.nodes, sizes);
      const memberEntries = [];
      for (const m of members) {
        const mEl = nodeLayer.querySelector(`.graph-node[data-id="${m.id}"]`);
        memberEntries.push({
          node: m,
          el: mEl,
          origX: m.pos.x,
          origY: m.pos.y,
        });
      }
      dragNodeState = {
        type: "zone-move",
        zone: g,
        el: el,
        pointerId: ev.pointerId,
        startClientX: ev.clientX,
        startClientY: ev.clientY,
        origX: g.pos.x,
        origY: g.pos.y,
        members: memberEntries,
        moved: false,
      };
      startLongPress("zone", g.id, ev.clientX, ev.clientY);
    });

    resizeHandle.addEventListener("pointerdown", (ev) => {
      if (ev.button !== 0 && ev.pointerType === "mouse") {
        return;
      }
      ev.stopPropagation();
      cancelLongPress();
      setSelectedZone(g.id);
      dragNodeState = {
        type: "zone-resize",
        zone: g,
        el: el,
        pointerId: ev.pointerId,
        startClientX: ev.clientX,
        startClientY: ev.clientY,
        origW: g.size.w,
        origH: g.size.h,
        moved: false,
      };
    });

    return el;
  }

  function makeNodeEl(n) {
    const el = document.createElement("div");
    const key = `n${n.id}`;
    const isChain = Boolean(n.is_chain);
    const isUi = Boolean(n.is_ui);
    el.className = `graph-node${isChain ? " is-chain" : ""}${isUi ? " is-ui" : ""}${state.selectedNodeKey === key ? " selected" : ""}`;
    el.dataset.key = key;
    el.dataset.id = String(n.id);
    el.style.left = `${n.pos.x}px`;
    el.style.top = `${n.pos.y}px`;

    const header = document.createElement("div");
    header.className = "node-header";
    const title = document.createElement("div");
    title.className = "node-title";
    title.textContent = (isChain ? "⟫ " : isUi ? "▣ " : "") + n.name;
    header.appendChild(title);

    if (isChain) {
      const hr = document.createElement("div");
      hr.className = "node-header-right";

      const stages = Array.isArray(n.stages) ? n.stages : [];
      const stBadge = document.createElement("span");
      stBadge.className = "chain-meta-badge";
      stBadge.textContent = `${stages.length}단계`;
      hr.appendChild(stBadge);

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
    } else if (isUi) {
      ArchFormat.normalizeUiScreen(n);
      const hr = document.createElement("div");
      hr.className = "node-header-right";

      const sc = n.ui_screen || { base_res: { w: 1280, h: 720 }, elements: [] };
      const uiBadge = document.createElement("span");
      uiBadge.className = "ui-meta-badge";
      uiBadge.textContent = `${sc.base_res.w}×${sc.base_res.h} · ${sc.elements.length}요소`;
      hr.appendChild(uiBadge);

      const eb = document.createElement("button");
      eb.className = "node-edit-btn";
      eb.type = "button";
      eb.textContent = "✎";
      eb.title = "UI 화면 에디터 열기";
      eb.addEventListener("pointerdown", (ev) => ev.stopPropagation());
      eb.addEventListener("click", (ev) => {
        ev.stopPropagation();
        openUiModal(n.id);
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
        emptyMsg.textContent = "더블클릭하거나 ✎를 눌러 단계를 추가하세요";
        el.appendChild(emptyMsg);
      }
    } else if (isUi && window.UIEditor && typeof window.UIEditor.renderMiniPreview === "function") {
      el.appendChild(window.UIEditor.renderMiniPreview(n));
    }

    const body = document.createElement("div");
    body.className = "node-body";
    const rows = Math.max(n.ins.length, n.outs.length);
    if (rows === 0) {
      if (isChain || isUi) {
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
        row.appendChild(makePortDot(key, "in", i));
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
        row.appendChild(makePortDot(key, "out", i));
      }

      body.appendChild(row);
    }
    el.appendChild(body);

    // 우클릭 / 더블클릭 / 길게 누르기 / 드래그 이동
    el.addEventListener("contextmenu", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      cancelLongPress();
      if (isChain) {
        openChainModal(n.id, "view", -1);
      } else if (isUi) {
        openUiModal(n.id);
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
      if (isChain) {
        const chev = ev.target.closest(".chain-chevron");
        const stIdx = chev ? Number(chev.dataset.stageIdx) : -1;
        openChainModal(n.id, "view", Number.isFinite(stIdx) ? stIdx : -1);
      } else if (isUi) {
        openUiModal(n.id);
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
      startLongPress("node", n.id, ev.clientX, ev.clientY);
    });

    return el;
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
    for (let idx = 0; idx < state.edges.length; idx++) {
      const e = state.edges[idx];
      const a = findNode(e.a);
      const b = findNode(e.b);
      if (!a || !b) {
        continue;
      }
      const fp = ArchFormat.findPort(a.outs, e.ap);
      const tp = ArchFormat.findPort(b.ins, e.bp);
      if (fp < 0 || tp < 0) {
        continue;
      }
      const p1 = getPortWorldPos(`n${a.id}`, "out", fp);
      const p2 = getPortWorldPos(`n${b.id}`, "in", tp);
      if (!p1 || !p2) {
        continue;
      }

      const d = bezierPath(p1.x, p1.y, p2.x, p2.y);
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
        `edge-line${isSelected ? " selected" : ""}`
      );

      edgesGroup.appendChild(hit);
      edgesGroup.appendChild(line);
    }
  }

  function rebuild() {
    state.selectedEdgeIdx = -1;
    btnDeleteEdge.classList.add("hidden");
    zoneLayer.innerHTML = "";
    nodeLayer.innerHTML = "";
    edgesGroup.innerHTML = "";

    for (const g of state.groups) {
      zoneLayer.appendChild(makeZoneEl(g));
    }
    for (const n of state.nodes) {
      nodeLayer.appendChild(makeNodeEl(n));
    }
    updateZoneCounts();
    requestAnimationFrame(() => {
      renderEdges();
      updateZoneCounts();
    });
  }

  // ---------- 연결 (드래그 & 탭 지원) ----------

  function resolveEdge(fKey, fp, tKey, tp) {
    const a = findNode(Number(fKey.slice(1)));
    const b = findNode(Number(tKey.slice(1)));
    if (!a || !b || fp >= a.outs.length || tp >= b.ins.length || a.id === b.id) {
      return null;
    }
    return {
      s: 0,
      a: a.id,
      ap: a.outs[fp].uid,
      b: b.id,
      bp: b.ins[tp].uid,
    };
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
    const b = findNode(Number(nodeKey.slice(1)));
    if (!b || slotIdx >= b.ins.length) {
      return -1;
    }
    const targetB = b.id;
    const targetBp = b.ins[slotIdx].uid;
    for (let i = state.edges.length - 1; i >= 0; i--) {
      const e = state.edges[i];
      if (e.b === targetB && e.bp === targetBp) {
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
        const fKey = `n${detachedEdge.a}`;
        const fSlot = ArchFormat.findPort(
          (findNode(detachedEdge.a) || { outs: [] }).outs,
          detachedEdge.ap
        );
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
      setSelectedZone(-1);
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
        const wdx = dx / state.zoom;
        const wdy = dy / state.zoom;
        if (dragNodeState.type === "zone-move") {
          const nx = dragNodeState.origX + wdx;
          const ny = dragNodeState.origY + wdy;
          dragNodeState.zone.pos.x = nx;
          dragNodeState.zone.pos.y = ny;
          dragNodeState.el.style.left = `${nx}px`;
          dragNodeState.el.style.top = `${ny}px`;
          for (const m of dragNodeState.members) {
            m.node.pos.x = m.origX + wdx;
            m.node.pos.y = m.origY + wdy;
            if (m.el) {
              m.el.style.left = `${m.node.pos.x}px`;
              m.el.style.top = `${m.node.pos.y}px`;
            }
          }
          renderEdges();
        } else if (dragNodeState.type === "zone-resize") {
          const nw = Math.max(220, dragNodeState.origW + wdx);
          const nh = Math.max(140, dragNodeState.origH + wdy);
          dragNodeState.zone.size.w = nw;
          dragNodeState.zone.size.h = nh;
          dragNodeState.el.style.width = `${nw}px`;
          dragNodeState.el.style.height = `${nh}px`;
          updateZoneCounts();
        } else {
          const nx = dragNodeState.origX + wdx;
          const ny = dragNodeState.origY + wdy;
          dragNodeState.node.pos.x = nx;
          dragNodeState.node.pos.y = ny;
          dragNodeState.el.style.left = `${nx}px`;
          dragNodeState.el.style.top = `${ny}px`;
          renderEdges();
        }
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
        updateZoneCounts();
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

  // ---------- 노드 / 그룹 구역 추가·삭제·편집 ----------

  function removeNode(id) {
    state.nodes = state.nodes.filter((x) => x.id !== id);
    state.edges = state.edges.filter((e) => e.a !== id && e.b !== id);
  }

  function removeGroup(id) {
    state.groups = state.groups.filter((g) => g.id !== id);
  }

  function addNode() {
    const vw = viewport.clientWidth || 800;
    const vh = viewport.clientHeight || 500;
    const pos = {
      x: (state.scroll.x + vw * 0.5) / state.zoom - 120,
      y: (state.scroll.y + vh * 0.5) / state.zoom - 40,
    };
    const n = ArchFormat.makeNode(
      state.nextId,
      uniqueName("Node", -1)
    );
    n.pos = pos;
    state.nextId += 1;
    state.nodes.push(n);
    rebuild();
    commit();
    openEdit(n.id);
  }

  function addGroup() {
    const vw = viewport.clientWidth || 800;
    const vh = viewport.clientHeight || 500;
    const pos = {
      x: (state.scroll.x + vw * 0.5) / state.zoom - 230,
      y: (state.scroll.y + vh * 0.5) / state.zoom - 150,
    };
    const color = ArchFormat.GROUP_COLORS[state.groups.length % ArchFormat.GROUP_COLORS.length];
    const g = ArchFormat.makeGroup(
      state.nextGroupId,
      uniqueGroupName("Group", -1),
      color
    );
    g.pos = pos;
    state.nextGroupId += 1;
    state.groups.push(g);
    rebuild();
    commit();
    openZoneModal(g.id);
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
      uniqueName("Chain", -1)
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

  function addUiScreen() {
    const vw = viewport.clientWidth || 800;
    const vh = viewport.clientHeight || 500;
    const pos = {
      x: (state.scroll.x + vw * 0.5) / state.zoom - 150,
      y: (state.scroll.y + vh * 0.5) / state.zoom - 125,
    };
    const n = ArchFormat.makeNode(
      state.nextId,
      uniqueName("UIScreen", -1)
    );
    n.pos = pos;
    n.is_ui = true;
    n.ui_screen = ArchFormat.makeDefaultUiScreen();
    state.nextId += 1;
    state.nodes.push(n);
    rebuild();
    commit();
    openUiModal(n.id);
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

  function pruneNodePortEdges(nid, newIns, newOuts) {
    state.edges = state.edges.filter((e) => {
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
    if (n.is_chain) {
      openChainModal(id, "view", -1);
      return;
    }
    if (n.is_ui) {
      openUiModal(id);
      return;
    }
    state.editingId = id;
    fName.value = n.name;
    fDesc.value = n.desc;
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

    pruneNodePortEdges(nid, newIns, newOuts);

    n.name = uniqueName(fName.value, nid);
    n.desc = ArchFormat.cleanDesc(fDesc.value);
    n.ins = newIns;
    n.outs = newOuts;

    closeEdit();
    rebuild();
    commit();
  }

  // ---------- 그룹 구역 편집 모달 ----------

  function buildZoneColorPicker() {
    zColorPicker.innerHTML = "";
    const labels = {
      blue: "파랑",
      teal: "청록",
      emerald: "초록",
      purple: "보라",
      amber: "노랑",
      rose: "분홍",
      slate: "회색",
    };
    for (const c of ArchFormat.GROUP_COLORS) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "color-swatch";
      btn.dataset.color = c;
      btn.title = labels[c] || c;
      btn.setAttribute("role", "radio");
      btn.setAttribute("aria-label", labels[c] || c);
      btn.setAttribute("aria-checked", "false");
      btn.addEventListener("click", () => selectZoneColor(c));
      zColorPicker.appendChild(btn);
    }
  }

  function selectZoneColor(color) {
    editingZoneColor = ArchFormat.normalizeGroupColor(color);
    for (const btn of zColorPicker.children) {
      const act = btn.dataset.color === editingZoneColor;
      btn.classList.toggle("active", act);
      btn.setAttribute("aria-checked", act ? "true" : "false");
    }
  }

  function openZoneModal(id) {
    const g = findGroup(id);
    if (!g) {
      return;
    }
    if (zColorPicker.children.length === 0) {
      buildZoneColorPicker();
    }
    state.editingZoneId = id;
    zName.value = g.name;
    zDesc.value = g.desc;
    selectZoneColor(g.color);
    zoneModal.classList.remove("hidden");
    setTimeout(() => zName.focus(), 20);
  }

  function closeZoneModal() {
    blurInside(zoneModal);
    zoneModal.classList.add("hidden");
    state.editingZoneId = -1;
  }

  function applyZoneEdit() {
    const g = findGroup(state.editingZoneId);
    if (!g) {
      closeZoneModal();
      return;
    }
    g.name = uniqueGroupName(zName.value, g.id);
    g.desc = ArchFormat.cleanDesc(zDesc.value);
    g.color = ArchFormat.normalizeGroupColor(editingZoneColor);

    closeZoneModal();
    rebuild();
    commit();
  }

  // ---------- 연쇄노드 열람/편집 모달 ----------

  function isAnyModalOpen() {
    return (
      !editModal.classList.contains("hidden") ||
      !zoneModal.classList.contains("hidden") ||
      !chainModal.classList.contains("hidden") ||
      !pasteModal.classList.contains("hidden") ||
      Boolean(window.UIEditor && window.UIEditor.isOpen())
    );
  }

  function openUiModal(id) {
    const n = findNode(id);
    if (!n || !window.UIEditor) {
      return;
    }
    window.UIEditor.open(n, {
      addPortRow: addPortRow,
      readPortRows: readPortRows,
      onApply: (payload) => {
        const target = findNode(payload.nodeId);
        if (!target) {
          return;
        }
        pruneNodePortEdges(target.id, payload.ins, payload.outs);
        target.name = uniqueName(payload.name, target.id);
        target.desc = ArchFormat.cleanDesc(payload.desc);
        target.is_ui = true;
        target.ins = payload.ins;
        target.outs = payload.outs;
        target.ui_screen = payload.ui_screen;
        ArchFormat.normalizeUiScreen(target);
        rebuild();
        commit();
        setStatus("UI 화면 노드가 저장되었습니다.");
      },
      onDelete: (nid) => {
        removeNode(nid);
        rebuild();
        commit();
        setStatus("UI 화면 노드가 삭제되었습니다.");
      },
    });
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
    chainDraft.ins = previewPortRows(cInBox);
    chainDraft.outs = previewPortRows(cOutBox);
  }

  function updatePortsSummary() {
    if (!cPortsSummary) {
      return;
    }
    cPortsSummary.textContent = `외부 입출력 포트 설정 (입력 ${cInBox.children.length} · 출력 ${cOutBox.children.length})`;
  }

  function onChainPortsChanged() {
    updatePortsSummary();
    markChainDirty();
  }

  function updateChainFooter() {
    const showEditControls = chainMode === "edit" || chainDirty;
    btnChainSwitchEdit.classList.toggle("hidden", showEditControls);
    btnChainApply.classList.toggle("hidden", !showEditControls);
    btnChainCancel.textContent = showEditControls ? "취소" : "닫기";
  }

  function ensureDraftTransitions() {
    if (!chainDraft) {
      return;
    }
    const need = Math.max(0, chainDraft.stages.length - 1);
    while (chainDraft.transitions.length < need) {
      chainDraft.transitions.push({ up: "", down: "" });
    }
    chainDraft.transitions.length = need;
  }

  function clampChainStageIdx() {
    const len = chainDraft && Array.isArray(chainDraft.stages) ? chainDraft.stages.length : 0;
    chainStageIdx = len === 0 ? 0 : Math.min(len - 1, Math.max(0, chainStageIdx));
  }

  function scrollActiveMinimapChevron() {
    requestAnimationFrame(() => {
      const container = chainMode === "view" ? chainViewPane : cEditMinimap;
      const activeChev = container ? container.querySelector(".chain-chevron.is-active") : null;
      if (activeChev && typeof activeChev.scrollIntoView === "function") {
        activeChev.scrollIntoView({ inline: "nearest", block: "nearest" });
      }
    });
  }

  function goToChainStage(nextIdx, animate) {
    if (!chainDraft || !Array.isArray(chainDraft.stages)) {
      return;
    }
    const len = chainDraft.stages.length;
    if (nextIdx < 0 || nextIdx >= len || nextIdx === chainStageIdx) {
      return;
    }
    chainSlideDir = animate ? (nextIdx > chainStageIdx ? "next" : "prev") : "";
    chainStageIdx = nextIdx;
    if (chainMode === "view") {
      renderChainView();
    } else {
      renderChainStageEditor();
    }
    scrollActiveMinimapChevron();
  }

  function attachSwipeHandlers(cardEl) {
    let sx = 0;
    let sy = 0;
    let tracking = false;
    cardEl.addEventListener("pointerdown", (ev) => {
      if (ev.button !== 0 && ev.pointerType === "mouse") {
        return;
      }
      if (ev.target.closest("input, textarea, button, summary, a")) {
        tracking = false;
        return;
      }
      sx = ev.clientX;
      sy = ev.clientY;
      tracking = true;
    });
    cardEl.addEventListener("pointerup", (ev) => {
      if (!tracking) {
        return;
      }
      tracking = false;
      const sel = window.getSelection ? String(window.getSelection()) : "";
      if (sel) {
        return;
      }
      const dx = ev.clientX - sx;
      const dy = ev.clientY - sy;
      if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.4) {
        if (dx < 0) {
          goToChainStage(chainStageIdx + 1, true);
        } else {
          goToChainStage(chainStageIdx - 1, true);
        }
      }
    });
    cardEl.addEventListener("pointercancel", () => {
      tracking = false;
    });
  }

  function makeMinimapEl(stages, activeIdx, onSelect) {
    const minimap = document.createElement("div");
    minimap.className = "chain-minimap";
    for (let i = 0; i < stages.length; i++) {
      const chev = makeChevronEl(stages[i], i, i === 0, false);
      if (i === activeIdx) {
        chev.classList.add("is-active");
      }
      chev.title = `${i}단계로 이동`;
      chev.addEventListener("click", () => onSelect(i));
      minimap.appendChild(chev);
    }
    return minimap;
  }

  function syncActiveMinimapChevron(st) {
    const inner = cEditMinimap.querySelector(".chain-chevron.is-active .chain-chevron-inner");
    if (!inner) {
      return;
    }
    const nmEl = inner.querySelector(".chain-step-name");
    if (nmEl) {
      nmEl.textContent = st.name || `${chainStageIdx}단계`;
    }
    let uiEl = inner.querySelector(".chain-step-ui");
    const cleanUi = ArchFormat.cleanDesc(st.ui);
    if (cleanUi) {
      if (!uiEl) {
        uiEl = document.createElement("div");
        uiEl.className = "chain-step-ui";
        inner.appendChild(uiEl);
      }
      uiEl.textContent = `UI: ${cleanUi}`;
    } else if (uiEl) {
      uiEl.remove();
    }
  }

  function makeNavBtn(dir, symbol, title, disabled, targetIdx) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `chain-nav-btn ${dir}`;
    btn.textContent = symbol;
    btn.title = title;
    btn.disabled = disabled;
    btn.addEventListener("click", () => goToChainStage(targetIdx, true));
    return btn;
  }

  function populateDeck(deckEl, cardEl, totalStages) {
    deckEl.innerHTML = "";
    const prevBtn = makeNavBtn("prev", "◀", "이전 단계 (←)", chainStageIdx <= 0, chainStageIdx - 1);
    const nextBtn = makeNavBtn("next", "▶", "다음 단계 (→)", chainStageIdx >= totalStages - 1, chainStageIdx + 1);
    if (chainSlideDir === "next") {
      cardEl.classList.add("slide-next");
    } else if (chainSlideDir === "prev") {
      cardEl.classList.add("slide-prev");
    }
    chainSlideDir = "";
    attachSwipeHandlers(cardEl);
    deckEl.appendChild(prevBtn);
    deckEl.appendChild(cardEl);
    deckEl.appendChild(nextBtn);
  }

  function makeDisabledTransBox(dirCls, labelText, msg) {
    const b = document.createElement("div");
    b.className = `chain-trans-box ${dirCls} is-disabled`;
    const l = document.createElement("div");
    l.className = "chain-trans-label";
    l.textContent = labelText;
    const txt = document.createElement("div");
    txt.className = "chain-trans-text muted";
    txt.textContent = msg;
    b.appendChild(l);
    b.appendChild(txt);
    return b;
  }

  function renderChainView() {
    chainViewPane.innerHTML = "";
    if (!chainDraft) {
      return;
    }
    ensureDraftTransitions();
    clampChainStageIdx();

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

    // 2. 단계 헤더 + 카운터
    const stages = chainDraft.stages;
    const flowHeader = document.createElement("div");
    flowHeader.className = "chain-section-title";
    const flowLbl = document.createElement("span");
    flowLbl.textContent = `단계 (${stages.length}단계)`;
    const flowRight = document.createElement("div");
    flowRight.className = "chain-section-right";
    const counterBadge = document.createElement("span");
    counterBadge.className = "chain-counter-badge";
    counterBadge.textContent = stages.length > 0 ? `${chainStageIdx + 1} / ${stages.length}` : "0 / 0";
    const keyHint = document.createElement("span");
    keyHint.className = "chain-key-hint";
    keyHint.textContent = "← / → 키로 넘기기";
    flowRight.appendChild(keyHint);
    flowRight.appendChild(counterBadge);
    flowHeader.appendChild(flowLbl);
    flowHeader.appendChild(flowRight);
    chainViewPane.appendChild(flowHeader);

    // 3. 가로 쉐브론 스텝 바 + 1장씩 카드 덱
    if (stages.length === 0) {
      const emptyCard = document.createElement("div");
      emptyCard.className = "chain-overview-card";
      const p = document.createElement("p");
      p.className = "chain-overview-desc muted";
      p.textContent = "등록된 단계가 없습니다. '편집' 탭에서 단계를 추가하세요.";
      emptyCard.appendChild(p);
      chainViewPane.appendChild(emptyCard);
      return;
    }

    chainViewPane.appendChild(
      makeMinimapEl(stages, chainStageIdx, (idx) => goToChainStage(idx, true))
    );

    const deck = document.createElement("div");
    deck.className = "chain-deck";

    const i = chainStageIdx;
    const st = stages[i];
    const card = document.createElement("div");
    card.className = "chain-card-stage chain-stage-view-card";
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
    const uiBadge = document.createElement("span");
    uiBadge.className = `chain-ui-badge${cleanUi ? "" : " is-empty"}`;
    uiBadge.textContent = cleanUi ? `사용 UI: ${cleanUi}` : "사용 UI 미지정";
    head.appendChild(uiBadge);
    card.appendChild(head);

    const addDetailBox = (cls, label, text) => {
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
      card.appendChild(box);
    };

    const cleanOps = ArchFormat.cleanMultiline(st.ops);
    const cleanStDesc = ArchFormat.cleanMultiline(st.desc);
    if (cleanOps) {
      addDetailBox("ops", "달라지는 조작 / 동작", cleanOps);
    }
    if (cleanStDesc) {
      addDetailBox("desc", "단계 설명", cleanStDesc);
    }
    if (!cleanOps && !cleanStDesc) {
      const hint = document.createElement("p");
      hint.className = "chain-overview-desc muted";
      hint.textContent = "단계 설명이 아직 작성되지 않았습니다.";
      card.appendChild(hint);
    }

    if (stages.length > 1) {
      const transGrid = document.createElement("div");
      transGrid.className = "chain-trans-grid";

      const makeClickableTrans = (dirCls, title, text, targetIdx) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = `chain-trans-box ${dirCls} is-clickable`;
        btn.title = `${targetIdx}단계로 이동`;
        const l = document.createElement("div");
        l.className = "chain-trans-label";
        l.textContent = title;
        const txt = document.createElement("div");
        txt.className = `chain-trans-text${text ? "" : " muted"}`;
        txt.textContent = text || "(미작성 · 클릭해 이동)";
        btn.appendChild(l);
        btn.appendChild(txt);
        btn.addEventListener("click", () => goToChainStage(targetIdx, true));
        return btn;
      };

      if (i > 0) {
        const downText = ArchFormat.cleanMultiline((chainDraft.transitions[i - 1] || {}).down);
        transGrid.appendChild(
          makeClickableTrans("down", `← 내린다 (${i} → ${i - 1})`, downText, i - 1)
        );
      } else {
        transGrid.appendChild(makeDisabledTransBox("down", "첫 단계", "이전 단계 없음"));
      }

      if (i < stages.length - 1) {
        const upText = ArchFormat.cleanMultiline((chainDraft.transitions[i] || {}).up);
        transGrid.appendChild(
          makeClickableTrans("up", `→ 올린다 (${i} → ${i + 1})`, upText, i + 1)
        );
      } else {
        transGrid.appendChild(makeDisabledTransBox("up", "마지막 단계", "다음 단계 없음"));
      }

      card.appendChild(transGrid);
    }

    populateDeck(deck, card, stages.length);
    chainViewPane.appendChild(deck);
  }

  function focusStageNameInput() {
    requestAnimationFrame(() => {
      const inp = cStageDeck.querySelector(".c-stage-name");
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
    ensureDraftTransitions();
    chainSlideDir = idx > 0 ? "next" : "";
    chainStageIdx = idx;
    markChainDirty();
    renderChainStageEditor();
    focusStageNameInput();
  }

  function insertChainStageAfterCurrent() {
    if (!chainDraft) {
      return;
    }
    if (chainDraft.stages.length === 0) {
      appendChainStage();
      return;
    }
    const insertIdx = chainStageIdx + 1;
    chainDraft.stages.splice(insertIdx, 0, {
      name: `${insertIdx}단계`,
      ui: "",
      ops: "",
      desc: "",
    });
    chainDraft.transitions.splice(insertIdx, 0, { up: "", down: "" });
    ensureDraftTransitions();
    chainSlideDir = "next";
    chainStageIdx = insertIdx;
    markChainDirty();
    renderChainStageEditor();
    focusStageNameInput();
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
    chainStageIdx = target;
    chainSlideDir = "";
    markChainDirty();
    renderChainStageEditor();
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
    clampChainStageIdx();
    chainSlideDir = "";
    markChainDirty();
    renderChainStageEditor();
  }

  function renderChainStageEditor() {
    cEditMinimap.innerHTML = "";
    cStageDeck.innerHTML = "";
    if (!chainDraft) {
      return;
    }
    ensureDraftTransitions();
    clampChainStageIdx();

    const stages = chainDraft.stages;
    cEditCounter.textContent = stages.length > 0 ? `단계 편집 · ${chainStageIdx + 1} / ${stages.length}` : "단계 편집 · 0 / 0";

    if (stages.length === 0) {
      const emptyCard = document.createElement("div");
      emptyCard.className = "chain-overview-card chain-deck-empty";
      const p = document.createElement("p");
      p.className = "chain-overview-desc muted";
      p.textContent = "아직 단계가 없습니다. 상단의 '＋ 단계 추가' 버튼을 눌러 시작하세요.";
      emptyCard.appendChild(p);
      cStageDeck.appendChild(emptyCard);
      return;
    }

    const mm = makeMinimapEl(stages, chainStageIdx, (idx) => goToChainStage(idx, false));
    cEditMinimap.appendChild(mm);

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

    const i = chainStageIdx;
    const st = stages[i];
    const card = document.createElement("div");
    card.className = "chain-card-stage chain-stage-edit-card";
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
      syncActiveMinimapChevron(st);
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

    actions.appendChild(makeActionBtn("◀", "앞 단계와 순서 바꾸기", "", i === 0, () => moveChainStage(i, -1)));
    actions.appendChild(makeActionBtn("▶", "뒤 단계와 순서 바꾸기", "", i === stages.length - 1, () => moveChainStage(i, 1)));
    actions.appendChild(makeActionBtn("✕", "현재 단계 삭제", "del", false, () => removeChainStage(i)));

    head.appendChild(badge);
    head.appendChild(nameInp);
    head.appendChild(actions);
    card.appendChild(head);

    const grid = document.createElement("div");
    grid.className = "chain-stage-edit-grid";

    const uiInp = document.createElement("input");
    uiInp.type = "text";
    uiInp.className = "text-input c-stage-ui";
    uiInp.value = st.ui;
    uiInp.placeholder = "예: 2D 뷰포트 UI (레이어 팔레트)";
    uiInp.autocomplete = "off";
    uiInp.addEventListener("input", () => {
      st.ui = uiInp.value;
      syncActiveMinimapChevron(st);
      markChainDirty();
    });
    grid.appendChild(makeFieldGroup("사용 UI (이 단계에서 사용하는 화면/모드)", uiInp));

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

    if (stages.length > 1) {
      const tGrid = document.createElement("div");
      tGrid.className = "chain-trans-grid";

      if (i > 0) {
        const downBox = document.createElement("div");
        downBox.className = "chain-trans-box down";
        downBox.appendChild(
          makeFieldGroup(
            `← 내린다 (${i} → ${i - 1})`,
            makeTextArea(
              chainDraft.transitions[i - 1].down,
              "이전 단계로 내릴 때 경고/보존/파괴 처리",
              2,
              (v) => {
                chainDraft.transitions[i - 1].down = v;
              }
            )
          )
        );
        tGrid.appendChild(downBox);
      } else {
        tGrid.appendChild(makeDisabledTransBox("down", "첫 단계", "이전 단계 없음"));
      }

      if (i < stages.length - 1) {
        const upBox = document.createElement("div");
        upBox.className = "chain-trans-box up";
        upBox.appendChild(
          makeFieldGroup(
            `→ 올린다 (${i} → ${i + 1})`,
            makeTextArea(
              chainDraft.transitions[i].up,
              "다음 단계로 올릴 때 데이터 변환/잠금 처리",
              2,
              (v) => {
                chainDraft.transitions[i].up = v;
              }
            )
          )
        );
        tGrid.appendChild(upBox);
      } else {
        tGrid.appendChild(makeDisabledTransBox("up", "마지막 단계", "다음 단계 없음"));
      }

      card.appendChild(tGrid);
    }

    populateDeck(cStageDeck, card, stages.length);
  }

  function setChainMode(mode) {
    chainMode = mode === "edit" ? "edit" : "view";
    const isView = chainMode === "view";
    chainSlideDir = "";
    clampChainStageIdx();

    btnChainModeView.classList.toggle("active", isView);
    btnChainModeView.setAttribute("aria-selected", isView ? "true" : "false");
    btnChainModeEdit.classList.toggle("active", !isView);
    btnChainModeEdit.setAttribute("aria-selected", isView ? "false" : "true");

    if (isView) {
      syncDraftFromInputs();
      chainModalTitle.textContent = ArchFormat.clean(chainDraft ? chainDraft.name : "") || "연쇄노드";
      renderChainView();
      chainEditPane.classList.add("hidden");
      chainViewPane.classList.remove("hidden");
    } else {
      renderChainStageEditor();
      chainViewPane.classList.add("hidden");
      chainEditPane.classList.remove("hidden");
    }
    updateChainFooter();
    scrollActiveMinimapChevron();
  }

  function openChainModal(id, initialMode, focusStageIdx) {
    const n = findNode(id);
    if (!n) {
      return;
    }
    state.editingChainId = id;
    chainDraft = cloneChainDraft(n);
    chainDirty = false;
    chainSlideDir = "";
    chainStageIdx = focusStageIdx != null && focusStageIdx >= 0 ? focusStageIdx : 0;
    clampChainStageIdx();
    chainModalTitle.textContent = chainDraft.name || "연쇄노드";

    cName.value = chainDraft.name;
    cDesc.value = chainDraft.desc;
    cInBox.innerHTML = "";
    cOutBox.innerHTML = "";
    for (const p of chainDraft.ins) {
      addPortRow(cInBox, p.uid, p.name, p.desc, false, onChainPortsChanged);
    }
    for (const p of chainDraft.outs) {
      addPortRow(cOutBox, p.uid, p.name, p.desc, false, onChainPortsChanged);
    }
    cPortsDetails.open = false;
    updatePortsSummary();

    chainModal.classList.remove("hidden");
    setChainMode(initialMode || "view");
    if (initialMode === "edit") {
      setTimeout(() => cName.focus(), 20);
    }
  }

  function closeChainModal() {
    blurInside(chainModal);
    chainModal.classList.add("hidden");
    state.editingChainId = -1;
    chainDraft = null;
    chainDirty = false;
    chainStageIdx = 0;
    chainSlideDir = "";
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

    pruneNodePortEdges(nid, newIns, newOuts);

    n.name = uniqueName(cName.value, nid);
    n.desc = ArchFormat.cleanDesc(cDesc.value);
    n.is_chain = true;
    n.ins = newIns;
    n.outs = newOuts;
    n.stages = chainDraft.stages;
    n.transitions = chainDraft.transitions;
    n.ascii_format = chainDraft.ascii_format;
    ArchFormat.normalizeChain(n);

    closeChainModal();
    rebuild();
    commit();
    setStatus("연쇄노드가 저장되었습니다.");
  }

  // ---------- 히스토리 / 저장 / 불러오기 ----------

  function serializeText(full) {
    const sizes = measureNodeSizes();
    if (!full) {
      return ArchFormat.serializeTop(state.nodes, state.edges, state.groups, sizes);
    }
    return ArchFormat.serializeFull(state.nodes, state.edges, state.groups, currentView(), sizes);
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
    if (r.nodes.length === 0 && r.groups.length === 0 && !allowEmpty) {
      setStatus("읽을 노드가 없습니다.");
      return false;
    }
    state.nodes = r.nodes;
    state.edges = r.edges;
    state.groups = r.groups;
    state.nextId = r.next_id;
    state.nextGroupId = r.next_group_id;
    state.nextUid = r.next_uid;
    state.selectedNodeKey = null;
    state.selectedZoneId = -1;
    state.selectedEdgeIdx = -1;
    rebuild();
    if (r.view) {
      restoreView(r.view);
    } else {
      applyTransform();
    }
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
    if ((state.nodes.length > 0 || state.groups.length > 0) && !window.confirm("현재 보드를 모두 지우고 새로 시작할까요?")) {
      return;
    }
    state.nodes = [];
    state.edges = [];
    state.groups = [];
    state.nextId = 1;
    state.nextGroupId = 1;
    state.nextUid = 1;
    state.selectedNodeKey = null;
    state.selectedZoneId = -1;
    state.selectedEdgeIdx = -1;
    rebuild();
    restoreView(null);
    commit();
    setStatus("새 보드가 생성되었습니다.");
  }

  // ---------- 버튼 및 단축키 바인딩 ----------

  document.getElementById("btn-add-node").addEventListener("click", addNode);
  document.getElementById("btn-add-group").addEventListener("click", addGroup);
  document.getElementById("btn-add-chain").addEventListener("click", addChain);
  document.getElementById("btn-add-ui").addEventListener("click", addUiScreen);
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

  // 그룹 구역 모달 이벤트
  document.getElementById("btn-zone-apply").addEventListener("click", applyZoneEdit);
  document.getElementById("btn-zone-cancel").addEventListener("click", closeZoneModal);
  document.getElementById("btn-zone-close").addEventListener("click", closeZoneModal);
  document.getElementById("btn-zone-delete").addEventListener("click", () => {
    const id = state.editingZoneId;
    closeZoneModal();
    removeGroup(id);
    rebuild();
    commit();
    setStatus("그룹 구역이 삭제되었습니다 (안의 노드는 유지됨).");
  });

  zoneModal.addEventListener("click", (ev) => {
    if (ev.target === zoneModal) {
      closeZoneModal();
    }
  });

  // 연쇄노드 모달 이벤트
  btnChainModeView.addEventListener("click", () => setChainMode("view"));
  btnChainModeEdit.addEventListener("click", () => setChainMode("edit"));
  btnChainSwitchEdit.addEventListener("click", () => setChainMode("edit"));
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
  btnChainInsertAfter.addEventListener("click", insertChainStageAfterCurrent);
  document.getElementById("btn-chain-add-stage").addEventListener("click", appendChainStage);
  document.getElementById("btn-chain-add-in").addEventListener("click", () => {
    addPortRow(cInBox, -1, "", "", true, onChainPortsChanged);
    onChainPortsChanged();
  });
  document.getElementById("btn-chain-add-out").addEventListener("click", () => {
    addPortRow(cOutBox, -1, "", "", true, onChainPortsChanged);
    onChainPortsChanged();
  });

  cName.addEventListener("input", () => {
    chainModalTitle.textContent = cName.value.trim() || "연쇄노드";
    markChainDirty();
  });
  cDesc.addEventListener("input", markChainDirty);
  cInBox.addEventListener("input", onChainPortsChanged);
  cOutBox.addEventListener("input", onChainPortsChanged);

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
    if (window.UIEditor && window.UIEditor.isOpen()) {
      if (window.UIEditor.handleKeyDown(ev)) {
        return;
      }
    }
    const activeTag = document.activeElement ? document.activeElement.tagName : "";
    const inField = activeTag === "INPUT" || activeTag === "TEXTAREA";

    if (ev.key === "Escape") {
      if (!editModal.classList.contains("hidden")) {
        closeEdit();
        return;
      }
      if (!zoneModal.classList.contains("hidden")) {
        closeZoneModal();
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
      setSelectedZone(-1);
      setSelectedEdge(-1);
      return;
    }

    if (ev.key === "Enter" && !editModal.classList.contains("hidden") && activeTag === "INPUT") {
      ev.preventDefault();
      applyEdit();
      return;
    }

    if (ev.key === "Enter" && !zoneModal.classList.contains("hidden") && activeTag === "INPUT") {
      ev.preventDefault();
      applyZoneEdit();
      return;
    }

    const mod = ev.ctrlKey || ev.metaKey;
    if (mod && ev.key === "Enter" && !chainModal.classList.contains("hidden") && (chainMode === "edit" || chainDirty)) {
      ev.preventDefault();
      applyChainEdit();
      return;
    }

    if (!chainModal.classList.contains("hidden") && !inField) {
      if (ev.key === "ArrowLeft") {
        ev.preventDefault();
        goToChainStage(chainStageIdx - 1, true);
        return;
      }
      if (ev.key === "ArrowRight") {
        ev.preventDefault();
        goToChainStage(chainStageIdx + 1, true);
        return;
      }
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
      } else if (state.selectedZoneId > 0) {
        ev.preventDefault();
        removeGroup(state.selectedZoneId);
        state.selectedZoneId = -1;
        rebuild();
        commit();
        setStatus("그룹 구역이 삭제되었습니다 (안의 노드는 유지됨).");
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
      restoreView(null);
    }
    commit();
  })();
})();
