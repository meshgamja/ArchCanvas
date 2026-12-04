(function (globalScope) {
  "use strict";

  const ArchFormat =
    globalScope.ArchFormat ||
    (typeof require === "function" ? require("./arch-format.js") : null);

  const PREVIEW_PRESETS = {
    "720p": { id: "720p", w: 1280, h: 720, label: "720p (1280×720 · 16:9 기본)" },
    "1080p": { id: "1080p", w: 1920, h: 1080, label: "1080p (1920×1080 · 16:9 · 1.5x)" },
    "1440p": { id: "1440p", w: 2560, h: 1440, label: "1440p (2560×1440 · 16:9 · 2.0x)" },
    "540p": { id: "540p", w: 960, h: 540, label: "540p (960×540 · 16:9 · 0.75x)" },
    "21_9": { id: "21_9", w: 1720, h: 720, label: "21:9 (1720×720 · 울트라와이드)" },
    "4_3": { id: "4_3", w: 960, h: 720, label: "4:3 (960×720 · 구형 비율)" },
  };

  const ANCHOR_LABELS = {
    tl: "좌상단 (tl)",
    tc: "상단 중앙 (tc)",
    tr: "우상단 (tr)",
    ml: "좌측 중앙 (ml)",
    mc: "정중앙 (mc)",
    mr: "우측 중앙 (mr)",
    bl: "좌하단 (bl)",
    bc: "하단 중앙 (bc)",
    br: "우하단 (br)",
  };

  const TYPE_META = {
    panel: { label: "패널", short: "PNL", defW: 320, defH: 200 },
    button: { label: "버튼", short: "BTN", defW: 160, defH: 44 },
    toolbar: { label: "정사각 툴바", short: "TB", defW: 52, defH: 190 },
    text: { label: "텍스트", short: "TXT", defW: 220, defH: 36 },
    input: { label: "입력창", short: "INP", defW: 240, defH: 42 },
    image: { label: "이미지", short: "IMG", defW: 180, defH: 180 },
    list: { label: "목록", short: "LST", defW: 260, defH: 240 },
  };

  const AREA_ROLE_LABELS = {
    viewport: "뷰포트 (Viewport)",
    inspector: "인스펙터 (Inspector)",
    outliner: "아웃라이너 (Outliner)",
    toolbar: "툴바 (Toolbar)",
    timeline: "타임라인 (Timeline)",
    console: "콘솔/로그 (Console)",
    custom: "사용자 정의 (Custom)",
  };

  const SCALE_MODE_INFO = {
    scale: {
      label: "함께 축소/확대",
      short: "S",
      hint: "화면 해상도가 바뀌면 720p 기준 비율(min)에 맞춰 함께 커지거나 줄어듭니다.",
    },
    fixed: {
      label: "크기 고정",
      short: "F",
      hint: "해상도가 바뀌어도 px 크기·오프셋을 고정 유지하고 기준점(Anchor)만 따라갑니다.",
    },
    stretch: {
      label: "비율 신축",
      short: "X",
      hint: "가로·세로 해상도 비율에 맞춰 각각 독립적으로 늘어나거나 줄어듭니다.",
    },
  };

  const COLOR_LABELS = {
    slate: "회색",
    blue: "파랑",
    emerald: "초록",
    amber: "노랑",
    purple: "보라",
    rose: "분홍",
  };

  const SNAP_STEP = 8;

  function _snap2(v) {
    return Math.round(v * 100) / 100;
  }

  function _clamp(v, min, max) {
    return Math.min(max, Math.max(min, v));
  }

  function escapeHtml(s) {
    return String(s == null ? "" : s)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");
  }

  /**
   * Convert a 9-point anchor code (tl..br) to normalized [0..1] coordinates.
   */
  function anchorToNorm(code) {
    const c = String(code || "tl").toLowerCase();
    const row = c[0];
    const col = c[1];
    const x = col === "l" ? 0 : col === "r" ? 1 : 0.5;
    const y = row === "t" ? 0 : row === "b" ? 1 : 0.5;
    return { x: x, y: y };
  }

  // ---------- Area 트리 분할 레이아웃 계산 ----------

  /**
   * Compute Blender-style binary split area rectangles and dividers in viewRes.
   */
  function computeAreaLayout(rootArea, baseRes, viewRes) {
    const vw = Math.max(1, (viewRes && viewRes.w) || (baseRes && baseRes.w) || 1280);
    const vh = Math.max(1, (viewRes && viewRes.h) || (baseRes && baseRes.h) || 720);
    const leaves = [];
    const dividers = [];
    const rectByName = {};
    const rectById = {};

    if (!rootArea || typeof rootArea !== "object") {
      return { leaves: leaves, dividers: dividers, rectByName: rectByName, rectById: rectById };
    }

    function walk(node, rect) {
      if (!node) {
        return;
      }
      if (node.kind !== "split") {
        const item = { node: node, rect: rect };
        leaves.push(item);
        rectById[node.id] = rect;
        if (node.name) {
          rectByName[node.name] = rect;
        }
        return;
      }

      const isV = node.dir === "v";
      const span = isV ? rect.height : rect.width;
      const minChild = Math.min(40, span * 0.25);
      let firstSpan;

      if (node.size_mode === "fixed_a") {
        firstSpan = _clamp(Number(node.fixed_px) || span * 0.5, minChild, Math.max(minChild, span - minChild));
      } else if (node.size_mode === "fixed_b") {
        const secondSpan = _clamp(Number(node.fixed_px) || span * 0.5, minChild, Math.max(minChild, span - minChild));
        firstSpan = span - secondSpan;
      } else {
        const ratio = _clamp(Number(node.ratio) || 0.5, 0.05, 0.95);
        firstSpan = span * ratio;
      }

      const secondSpan = Math.max(1, span - firstSpan);
      let rectA;
      let rectB;
      if (isV) {
        rectA = { left: rect.left, top: rect.top, width: rect.width, height: firstSpan };
        rectB = { left: rect.left, top: rect.top + firstSpan, width: rect.width, height: secondSpan };
      } else {
        rectA = { left: rect.left, top: rect.top, width: firstSpan, height: rect.height };
        rectB = { left: rect.left + firstSpan, top: rect.top, width: secondSpan, height: rect.height };
      }

      dividers.push({
        splitNode: node,
        parentRect: rect,
        dir: isV ? "v" : "h",
        pos: isV ? rect.top + firstSpan : rect.left + firstSpan,
      });

      walk(node.a, rectA);
      walk(node.b, rectB);
    }

    walk(rootArea, { left: 0, top: 0, width: vw, height: vh });
    return { leaves: leaves, dividers: dividers, rectByName: rectByName, rectById: rectById };
  }

  function listAreaIds(root) {
    const ids = [];
    function walk(n) {
      if (!n) return;
      if (n.id) ids.push(n.id);
      if (n.kind === "split") {
        walk(n.a);
        walk(n.b);
      }
    }
    walk(root);
    return ids;
  }

  function nextAreaId(root) {
    const ids = listAreaIds(root);
    let maxN = 0;
    for (const id of ids) {
      const m = /^area_(\d+)$/.exec(String(id));
      if (m) maxN = Math.max(maxN, Number(m[1]));
    }
    return `area_${maxN + 1}`;
  }

  function listAreaLeaves(root) {
    const res = [];
    function walk(n) {
      if (!n) return;
      if (n.kind === "split") {
        walk(n.a);
        walk(n.b);
      } else {
        res.push(n);
      }
    }
    walk(root);
    return res;
  }

  function uniqueAreaName(root, base, exceptId) {
    const leaves = listAreaLeaves(root);
    const cleanBase = String(base || "Area").trim() || "Area";
    let cand = cleanBase;
    let k = 2;
    while (leaves.some((l) => l.name === cand && l.id !== exceptId)) {
      cand = `${cleanBase}_${k}`;
      k += 1;
    }
    return cand;
  }

  function findAreaNode(root, targetId) {
    if (!root || !targetId) return null;
    if (root.id === targetId) return root;
    if (root.kind === "split") {
      return findAreaNode(root.a, targetId) || findAreaNode(root.b, targetId);
    }
    return null;
  }

  function findParentSplit(root, childId, parent) {
    if (!root) return null;
    if (root.id === childId) return parent || null;
    if (root.kind === "split") {
      return (
        findParentSplit(root.a, childId, { split: root, branch: "a" }) ||
        findParentSplit(root.b, childId, { split: root, branch: "b" })
      );
    }
    return null;
  }

  /**
   * Compute rendered pixel rect and anchor/pivot positions for a UI element inside containerRect (or full viewRes).
   */
  function computeElementRect(el, baseRes, viewRes, containerRect) {
    const bw = Math.max(1, (baseRes && baseRes.w) || 1280);
    const bh = Math.max(1, (baseRes && baseRes.h) || 720);
    const vw = Math.max(1, (viewRes && viewRes.w) || bw);
    const vh = Math.max(1, (viewRes && viewRes.h) || bh);

    const cLeft = containerRect ? containerRect.left : 0;
    const cTop = containerRect ? containerRect.top : 0;
    const cw = containerRect ? Math.max(1, containerRect.width) : vw;
    const ch = containerRect ? Math.max(1, containerRect.height) : vh;

    const sx = vw / bw;
    const sy = vh / bh;
    const s = Math.min(sx, sy);
    const mode = el.scale_mode || "scale";

    const wUnit = el.w_unit || (el.size_unit === "%" ? "%" : "px");
    const hUnit = el.h_unit || (el.size_unit === "%" ? "%" : "px");
    const xUnit = el.x_unit || (el.pos_unit === "%" ? "%" : "px");
    const yUnit = el.y_unit || (el.pos_unit === "%" ? "%" : "px");

    let rw;
    if (wUnit === "%") {
      rw = (el.w / 100) * cw;
    } else if (mode === "fixed") {
      rw = el.w;
    } else if (mode === "stretch") {
      rw = el.w * sx;
    } else {
      rw = el.w * s;
    }

    let rh;
    if (hUnit === "%") {
      rh = (el.h / 100) * ch;
    } else if (mode === "fixed") {
      rh = el.h;
    } else if (mode === "stretch") {
      rh = el.h * sy;
    } else {
      rh = el.h * s;
    }

    let ox;
    if (xUnit === "%") {
      ox = (el.x / 100) * cw;
    } else if (mode === "fixed") {
      ox = el.x;
    } else if (mode === "stretch") {
      ox = el.x * sx;
    } else {
      ox = el.x * s;
    }

    let oy;
    if (yUnit === "%") {
      oy = (el.y / 100) * ch;
    } else if (mode === "fixed") {
      oy = el.y;
    } else if (mode === "stretch") {
      oy = el.y * sy;
    } else {
      oy = el.y * s;
    }

    rw = Math.max(1, rw);
    rh = Math.max(1, rh);

    const a = anchorToNorm(el.anchor);
    const p = anchorToNorm(el.pivot || el.anchor);
    const anchorX = cLeft + a.x * cw;
    const anchorY = cTop + a.y * ch;
    const pivotX = anchorX + ox;
    const pivotY = anchorY + oy;
    const left = pivotX - p.x * rw;
    const top = pivotY - p.y * rh;

    return {
      left: left,
      top: top,
      width: rw,
      height: rh,
      anchorX: anchorX,
      anchorY: anchorY,
      pivotX: pivotX,
      pivotY: pivotY,
    };
  }

  /**
   * Convert a pixel rect back into element coordinates (x, y, w, h) relative to containerRect (or full viewRes).
   */
  function rectToElementCoords(rect, el, baseRes, viewRes, containerRect) {
    const bw = Math.max(1, (baseRes && baseRes.w) || 1280);
    const bh = Math.max(1, (baseRes && baseRes.h) || 720);
    const vw = Math.max(1, (viewRes && viewRes.w) || bw);
    const vh = Math.max(1, (viewRes && viewRes.h) || bh);

    const cLeft = containerRect ? containerRect.left : 0;
    const cTop = containerRect ? containerRect.top : 0;
    const cw = containerRect ? Math.max(1, containerRect.width) : vw;
    const ch = containerRect ? Math.max(1, containerRect.height) : vh;

    const sx = vw / bw;
    const sy = vh / bh;
    const s = Math.min(sx, sy);
    const mode = el.scale_mode || "scale";

    const a = anchorToNorm(el.anchor);
    const p = anchorToNorm(el.pivot || el.anchor);
    const anchorX = cLeft + a.x * cw;
    const anchorY = cTop + a.y * ch;
    const pivotX = rect.left + p.x * rect.width;
    const pivotY = rect.top + p.y * rect.height;
    const ox = pivotX - anchorX;
    const oy = pivotY - anchorY;

    const wUnit = el.w_unit || "px";
    const hUnit = el.h_unit || "px";
    const xUnit = el.x_unit || "px";
    const yUnit = el.y_unit || "px";

    let x;
    if (xUnit === "%") {
      x = (ox / cw) * 100;
    } else if (mode === "fixed") {
      x = ox;
    } else if (mode === "stretch") {
      x = ox / sx;
    } else {
      x = ox / s;
    }

    let y;
    if (yUnit === "%") {
      y = (oy / ch) * 100;
    } else if (mode === "fixed") {
      y = oy;
    } else if (mode === "stretch") {
      y = oy / sy;
    } else {
      y = oy / s;
    }

    let w;
    if (wUnit === "%") {
      w = (rect.width / cw) * 100;
    } else if (mode === "fixed") {
      w = rect.width;
    } else if (mode === "stretch") {
      w = rect.width / sx;
    } else {
      w = rect.width / s;
    }

    let h;
    if (hUnit === "%") {
      h = (rect.height / ch) * 100;
    } else if (mode === "fixed") {
      h = rect.height;
    } else if (mode === "stretch") {
      h = rect.height / sy;
    } else {
      h = rect.height / s;
    }

    return {
      x: _snap2(x),
      y: _snap2(y),
      w: _snap2(Math.max(1, w)),
      h: _snap2(Math.max(1, h)),
    };
  }

  function computeToolbarMetrics(el, baseRes, viewRes) {
    const bw = Math.max(1, (baseRes && baseRes.w) || 1280);
    const bh = Math.max(1, (baseRes && baseRes.h) || 720);
    const vw = Math.max(1, (viewRes && viewRes.w) || bw);
    const vh = Math.max(1, (viewRes && viewRes.h) || bh);
    const s = el.scale_mode === "fixed" ? 1 : Math.min(vw / bw, vh / bh);
    return {
      btnSize: Math.max(8, (Number(el.btn_size) || 40) * s),
      gap: Math.max(0, (Number(el.btn_gap) || 6) * s),
      pad: Math.max(2, 6 * s),
    };
  }

  /**
   * Build the 16:9 canvas card mini-preview for a [ui] node.
   */
  function renderMiniPreview(node) {
    if (ArchFormat && typeof ArchFormat.normalizeUiScreen === "function") {
      ArchFormat.normalizeUiScreen(node);
    }
    const sc = (node && node.ui_screen) || { base_res: { w: 1280, h: 720 }, areas: null, elements: [] };
    const br = sc.base_res || { w: 1280, h: 720 };
    const bw = Math.max(1, br.w);
    const bh = Math.max(1, br.h);

    const wrap = document.createElement("div");
    wrap.className = "ui-mini-preview";

    const screen = document.createElement("div");
    screen.className = "ui-mini-screen";

    const areaLayout = computeAreaLayout(sc.areas, br, br);
    for (const leaf of areaLayout.leaves) {
      const box = document.createElement("div");
      box.className = "ui-mini-area";
      box.dataset.color = leaf.node.color || "slate";
      box.style.left = `${(leaf.rect.left / bw) * 100}%`;
      box.style.top = `${(leaf.rect.top / bh) * 100}%`;
      box.style.width = `${(leaf.rect.width / bw) * 100}%`;
      box.style.height = `${(leaf.rect.height / bh) * 100}%`;
      const lbl = document.createElement("span");
      lbl.className = "ui-mini-area-label";
      lbl.textContent = leaf.node.name;
      box.appendChild(lbl);
      screen.appendChild(box);
    }

    const els = Array.isArray(sc.elements) ? sc.elements : [];
    if (els.length === 0 && areaLayout.leaves.length === 0) {
      const empty = document.createElement("div");
      empty.className = "ui-mini-empty";
      empty.textContent = "16:9 모의 화면 · 더블클릭하여 편집";
      screen.appendChild(empty);
    } else {
      for (const el of els) {
        const cRect = el.area && areaLayout.rectByName[el.area] ? areaLayout.rectByName[el.area] : null;
        const rect = computeElementRect(el, br, br, cRect);
        const box = document.createElement("div");
        box.className = `ui-mini-el type-${el.type || "panel"}`;
        box.dataset.color = el.color || "blue";
        box.style.left = `${(rect.left / bw) * 100}%`;
        box.style.top = `${(rect.top / bh) * 100}%`;
        box.style.width = `${(rect.width / bw) * 100}%`;
        box.style.height = `${(rect.height / bh) * 100}%`;

        if (el.type === "toolbar") {
          box.classList.add(`dir-${el.btn_dir === "h" ? "h" : "v"}`);
          const items = Array.isArray(el.items) && el.items.length > 0 ? el.items : ["1", "2", "3"];
          const showCnt = Math.min(items.length, 6);
          for (let k = 0; k < showCnt; k++) {
            const sq = document.createElement("span");
            sq.className = `ui-mini-sq${k === 0 ? " is-first" : ""}`;
            box.appendChild(sq);
          }
        } else {
          const lbl = document.createElement("span");
          lbl.className = "ui-mini-el-label";
          lbl.textContent = el.name || "";
          box.appendChild(lbl);
        }
        screen.appendChild(box);
      }
    }

    const resTag = document.createElement("div");
    resTag.className = "ui-mini-res-tag";
    resTag.textContent = `${bw}×${bh}`;
    screen.appendChild(resTag);

    wrap.appendChild(screen);
    return wrap;
  }

  // ---------- 전체화면 에디터 상태 및 DOM ----------

  const editor = {
    bound: false,
    isOpen: false,
    nodeId: -1,
    draft: null,
    dirty: false,
    selectedElId: null,
    selectedAreaId: null,
    previewPresetId: "720p",
    snapEnabled: true,
    showGuides: true,
    stageZoom: 0.65,
    stagePan: { x: 40, y: 40 },
    spaceHeld: false,
    callbacks: null,
    dragState: null,
    panState: null,
    dom: {},
  };

  function getPreviewRes() {
    return PREVIEW_PRESETS[editor.previewPresetId] || PREVIEW_PRESETS["720p"];
  }

  function cloneDraft(node) {
    if (ArchFormat && typeof ArchFormat.normalizeUiScreen === "function") {
      ArchFormat.normalizeUiScreen(node);
    }
    const sc = node.ui_screen || { base_res: { w: 1280, h: 720 }, areas: null, elements: [] };
    return {
      name: node.name || "UIScreen",
      desc: node.desc || "",
      ins: (node.ins || []).map((p) => ({ uid: p.uid, name: p.name, desc: p.desc })),
      outs: (node.outs || []).map((p) => ({ uid: p.uid, name: p.name, desc: p.desc })),
      ui_screen: {
        base_res: { w: sc.base_res.w, h: sc.base_res.h },
        areas: sc.areas ? JSON.parse(JSON.stringify(sc.areas)) : null,
        elements: sc.elements.map((el) => ({ ...el, items: Array.isArray(el.items) ? [...el.items] : [] })),
      },
    };
  }

  function getSelectedElement() {
    if (!editor.draft || !editor.selectedElId) {
      return null;
    }
    return editor.draft.ui_screen.elements.find((e) => e.id === editor.selectedElId) || null;
  }

  function getSelectedArea() {
    if (!editor.draft || !editor.selectedAreaId || !editor.draft.ui_screen.areas) {
      return null;
    }
    return findAreaNode(editor.draft.ui_screen.areas, editor.selectedAreaId);
  }

  function markDirty() {
    editor.dirty = true;
  }

  function ensureDom() {
    if (editor.bound || typeof document === "undefined") {
      return editor.bound;
    }
    const view = document.getElementById("ui-editor-view");
    if (!view) {
      return false;
    }

    const dom = {
      appRoot: document.getElementById("app"),
      view: view,
      title: document.getElementById("ui-modal-title"),
      baseBadge: document.getElementById("ui-base-res-badge"),
      palette: document.getElementById("ui-palette"),
      btnSplitScreen: document.getElementById("btn-ui-split-screen"),
      previewSelect: document.getElementById("ui-preview-select"),
      btnZoomOut: document.getElementById("btn-ui-zoom-out"),
      zoomBadge: document.getElementById("ui-zoom-badge"),
      btnZoomIn: document.getElementById("btn-ui-zoom-in"),
      btnZoomFit: document.getElementById("btn-ui-zoom-fit"),
      btnSnap: document.getElementById("btn-ui-snap"),
      btnGuides: document.getElementById("btn-ui-guides"),
      btnBack: document.getElementById("btn-ui-back"),
      nodeName: document.getElementById("ui-node-name"),
      nodeDesc: document.getElementById("ui-node-desc"),
      areaCount: document.getElementById("ui-area-count"),
      areaList: document.getElementById("ui-area-list"),
      layerCount: document.getElementById("ui-layer-count"),
      layerList: document.getElementById("ui-layer-list"),
      portsDetails: document.getElementById("ui-ports-details"),
      portsSummary: document.getElementById("ui-ports-summary"),
      inBox: document.getElementById("ui-in-box"),
      outBox: document.getElementById("ui-out-box"),
      btnAddIn: document.getElementById("btn-ui-add-in"),
      btnAddOut: document.getElementById("btn-ui-add-out"),
      stageViewport: document.getElementById("ui-stage-viewport"),
      stageWorld: document.getElementById("ui-stage-world"),
      stageScreen: document.getElementById("ui-stage-screen"),
      stageHud: document.getElementById("ui-stage-hud"),
      inspector: document.getElementById("ui-inspector"),
      btnDeleteNode: document.getElementById("btn-ui-delete"),
      btnCancel: document.getElementById("btn-ui-cancel"),
      btnApply: document.getElementById("btn-ui-apply"),
    };
    editor.dom = dom;

    dom.previewSelect.innerHTML = "";
    for (const key of Object.keys(PREVIEW_PRESETS)) {
      const p = PREVIEW_PRESETS[key];
      const opt = document.createElement("option");
      opt.value = p.id;
      opt.textContent = p.label;
      dom.previewSelect.appendChild(opt);
    }

    dom.palette.addEventListener("click", (ev) => {
      const btn = ev.target.closest("[data-add-type]");
      if (btn) {
        addElement(btn.dataset.addType);
      }
    });

    dom.btnSplitScreen.addEventListener("click", () => {
      if (!editor.draft) return;
      if (!editor.draft.ui_screen.areas) {
        initDefaultAreaSplit();
      } else if (editor.selectedAreaId) {
        splitArea(editor.selectedAreaId, "h");
      } else {
        const leaves = listAreaLeaves(editor.draft.ui_screen.areas);
        if (leaves.length > 0) {
          splitArea(leaves[0].id, "h");
        }
      }
    });

    dom.previewSelect.addEventListener("change", () => {
      editor.previewPresetId = dom.previewSelect.value;
      fitStage();
      renderStage();
    });

    dom.btnZoomOut.addEventListener("click", () => zoomStageCenter(editor.stageZoom / 1.2));
    dom.btnZoomIn.addEventListener("click", () => zoomStageCenter(editor.stageZoom * 1.2));
    dom.zoomBadge.addEventListener("click", () => zoomStageCenter(1.0));
    dom.btnZoomFit.addEventListener("click", () => fitStage());

    dom.btnSnap.addEventListener("click", () => {
      editor.snapEnabled = !editor.snapEnabled;
      dom.btnSnap.classList.toggle("active", editor.snapEnabled);
      dom.btnSnap.setAttribute("aria-pressed", editor.snapEnabled ? "true" : "false");
    });

    dom.btnGuides.addEventListener("click", () => {
      editor.showGuides = !editor.showGuides;
      dom.btnGuides.classList.toggle("active", editor.showGuides);
      dom.btnGuides.setAttribute("aria-pressed", editor.showGuides ? "true" : "false");
      renderStage();
    });

    dom.nodeName.addEventListener("input", () => {
      if (!editor.draft) return;
      editor.draft.name = dom.nodeName.value;
      dom.title.textContent = dom.nodeName.value.trim() || "UI 화면";
      markDirty();
    });

    dom.nodeDesc.addEventListener("input", () => {
      if (!editor.draft) return;
      editor.draft.desc = dom.nodeDesc.value;
      markDirty();
    });

    dom.btnAddIn.addEventListener("click", () => {
      if (editor.callbacks && editor.callbacks.addPortRow) {
        editor.callbacks.addPortRow(dom.inBox, -1, "", "", true, onPortsChanged);
        onPortsChanged();
      }
    });

    dom.btnAddOut.addEventListener("click", () => {
      if (editor.callbacks && editor.callbacks.addPortRow) {
        editor.callbacks.addPortRow(dom.outBox, -1, "", "", true, onPortsChanged);
        onPortsChanged();
      }
    });

    dom.inBox.addEventListener("input", onPortsChanged);
    dom.outBox.addEventListener("input", onPortsChanged);

    // 스테이지 팬 & 휠 줌
    dom.stageViewport.addEventListener("pointerdown", (ev) => {
      const isMiddle = ev.button === 1;
      const isBg =
        ev.target === dom.stageViewport ||
        ev.target === dom.stageWorld ||
        ev.target === dom.stageScreen;

      if (isMiddle || editor.spaceHeld || (ev.button === 0 && isBg)) {
        ev.preventDefault();
        editor.panState = {
          pointerId: ev.pointerId,
          startClientX: ev.clientX,
          startClientY: ev.clientY,
          origPanX: editor.stagePan.x,
          origPanY: editor.stagePan.y,
          moved: false,
          clearSelectionOnClick: ev.button === 0 && isBg && !editor.spaceHeld,
        };
        dom.stageViewport.classList.add("panning");
      }
    });

    dom.stageViewport.addEventListener(
      "wheel",
      (ev) => {
        ev.preventDefault();
        const factor = ev.deltaY < 0 ? 1.12 : 1 / 1.12;
        zoomStageAt(editor.stageZoom * factor, ev.clientX, ev.clientY);
      },
      { passive: false }
    );

    dom.btnBack.addEventListener("click", requestClose);
    dom.btnCancel.addEventListener("click", requestClose);
    dom.btnApply.addEventListener("click", applyAndClose);
    dom.btnDeleteNode.addEventListener("click", () => {
      const id = editor.nodeId;
      const cb = editor.callbacks && editor.callbacks.onDelete;
      closeInternal();
      if (cb) {
        cb(id);
      }
    });

    window.addEventListener("pointermove", onWindowPointerMove);
    window.addEventListener("pointerup", onWindowPointerUp);
    window.addEventListener("pointercancel", onWindowPointerUp);
    window.addEventListener("keyup", (ev) => {
      if (ev.code === "Space") {
        editor.spaceHeld = false;
        if (dom.stageViewport) {
          dom.stageViewport.classList.remove("space-pan");
        }
      }
    });

    editor.bound = true;
    return true;
  }

  function onPortsChanged() {
    updatePortsSummary();
    markDirty();
  }

  function updatePortsSummary() {
    if (!editor.dom.portsSummary) return;
    const inCnt = editor.dom.inBox.children.length;
    const outCnt = editor.dom.outBox.children.length;
    editor.dom.portsSummary.textContent = `외부 입출력 포트 (입력 ${inCnt} · 출력 ${outCnt})`;
  }

  // ---------- 줌 / 팬 ----------

  function applyStageTransform() {
    const world = editor.dom.stageWorld;
    const screen = editor.dom.stageScreen;
    const badge = editor.dom.zoomBadge;
    if (!world || !screen) return;

    const res = getPreviewRes();
    screen.style.width = `${res.w}px`;
    screen.style.height = `${res.h}px`;
    screen.style.setProperty("--ui-display-scale", String(editor.stageZoom));
    world.style.transform = `translate(${editor.stagePan.x}px, ${editor.stagePan.y}px) scale(${editor.stageZoom})`;
    if (badge) {
      badge.textContent = `${Math.round(editor.stageZoom * 100)}%`;
    }
    renderHud();
  }

  function zoomStageAt(nextZoom, clientX, clientY) {
    const vp = editor.dom.stageViewport;
    if (!vp) return;
    const z = _clamp(nextZoom, 0.2, 3.0);
    if (Math.abs(z - editor.stageZoom) < 0.0005) return;
    const rect = vp.getBoundingClientRect();
    const vx = clientX - rect.left;
    const vy = clientY - rect.top;
    const wx = (vx - editor.stagePan.x) / editor.stageZoom;
    const wy = (vy - editor.stagePan.y) / editor.stageZoom;
    editor.stageZoom = z;
    editor.stagePan.x = vx - wx * z;
    editor.stagePan.y = vy - wy * z;
    applyStageTransform();
  }

  function zoomStageCenter(nextZoom) {
    const vp = editor.dom.stageViewport;
    if (!vp) return;
    const rect = vp.getBoundingClientRect();
    zoomStageAt(nextZoom, rect.left + rect.width * 0.5, rect.top + rect.height * 0.5);
  }

  function fitStage() {
    const vp = editor.dom.stageViewport;
    if (!vp) return;
    const res = getPreviewRes();
    const vw = vp.clientWidth || 800;
    const vh = vp.clientHeight || 500;
    const pad = 44;
    const z = _clamp(Math.min((vw - pad * 2) / res.w, (vh - pad * 2) / res.h, 1.35), 0.2, 3.0);
    editor.stageZoom = z;
    editor.stagePan.x = (vw - res.w * z) * 0.5;
    editor.stagePan.y = (vh - res.h * z) * 0.5;
    applyStageTransform();
  }

  // ---------- Area 트리 조작 ----------

  function initDefaultAreaSplit() {
    if (!editor.draft) return;
    const id1 = nextAreaId(null);
    const id2 = "area_2";
    const id3 = "area_3";
    editor.draft.ui_screen.areas = {
      kind: "split",
      id: id1,
      dir: "h",
      ratio: 0.72,
      size_mode: "ratio",
      fixed_px: 340,
      a: {
        kind: "leaf",
        id: id2,
        name: "Viewport",
        role: "viewport",
        color: "blue",
        desc: "메인 작업 화면",
      },
      b: {
        kind: "leaf",
        id: id3,
        name: "Inspector",
        role: "inspector",
        color: "purple",
        desc: "속성 패널",
      },
    };
    editor.selectedAreaId = id2;
    editor.selectedElId = null;
    markDirty();
    renderAll();
  }

  function splitArea(leafId, dir) {
    if (!editor.draft || !editor.draft.ui_screen.areas) return;
    const root = editor.draft.ui_screen.areas;
    const target = findAreaNode(root, leafId);
    if (!target || target.kind !== "leaf") return;

    const newSplitId = nextAreaId(root);
    const numA = Number(newSplitId.split("_")[1] || 1) + 1;
    const newSiblingId = `area_${numA}`;
    const sibName = uniqueAreaName(root, dir === "v" ? "BottomPanel" : "SidePanel", null);
    const sibRole = dir === "v" ? "timeline" : "toolbar";
    const sibColor = dir === "v" ? "amber" : "emerald";

    const cloneA = { ...target };
    const leafB = {
      kind: "leaf",
      id: newSiblingId,
      name: sibName,
      role: sibRole,
      color: sibColor,
      desc: "",
    };

    const splitNode = {
      kind: "split",
      id: newSplitId,
      dir: dir === "v" ? "v" : "h",
      ratio: 0.65,
      size_mode: "ratio",
      fixed_px: 260,
      a: cloneA,
      b: leafB,
    };

    if (root.id === leafId) {
      editor.draft.ui_screen.areas = splitNode;
    } else {
      const parentInfo = findParentSplit(root, leafId, null);
      if (parentInfo && parentInfo.split) {
        parentInfo.split[parentInfo.branch] = splitNode;
      }
    }

    editor.selectedAreaId = leafB.id;
    editor.selectedElId = null;
    markDirty();
    renderAll();
  }

  function removeArea(leafId) {
    if (!editor.draft || !editor.draft.ui_screen.areas) return;
    const root = editor.draft.ui_screen.areas;
    const target = findAreaNode(root, leafId);
    if (!target) return;

    const br = editor.draft.ui_screen.base_res;
    const layoutBefore = computeAreaLayout(root, br, br);

    // 지워지는 Area에 속한 요소들은 전체 화면 기준으로 좌표를 유지한 채 area 해제
    for (const el of editor.draft.ui_screen.elements) {
      if (el.area === target.name) {
        const cRect = layoutBefore.rectByName[el.area];
        const absRect = computeElementRect(el, br, br, cRect);
        el.area = "";
        const nextCoords = rectToElementCoords(absRect, el, br, br, null);
        el.x = nextCoords.x;
        el.y = nextCoords.y;
        el.w = nextCoords.w;
        el.h = nextCoords.h;
      }
    }

    if (root.id === leafId) {
      editor.draft.ui_screen.areas = null;
      editor.selectedAreaId = null;
    } else {
      const parentInfo = findParentSplit(root, leafId, null);
      if (!parentInfo) return;
      const splitNode = parentInfo.split;
      const survivor = parentInfo.branch === "a" ? splitNode.b : splitNode.a;
      const grandInfo = findParentSplit(root, splitNode.id, null);
      if (!grandInfo) {
        editor.draft.ui_screen.areas = survivor;
      } else {
        grandInfo.split[grandInfo.branch] = survivor;
      }
      if (editor.draft.ui_screen.areas && editor.draft.ui_screen.areas.kind === "leaf") {
        // 루트에 리프 1개만 남으면 areas 분할 해제 (전체 화면과 동일)
        for (const el of editor.draft.ui_screen.elements) {
          if (el.area === editor.draft.ui_screen.areas.name) {
            el.area = "";
          }
        }
        editor.draft.ui_screen.areas = null;
        editor.selectedAreaId = null;
      } else {
        const leaves = listAreaLeaves(editor.draft.ui_screen.areas);
        editor.selectedAreaId = leaves[0] ? leaves[0].id : null;
      }
    }

    markDirty();
    renderAll();
  }

  function renameAreaLeaf(leaf, nextRawName) {
    if (!editor.draft || !leaf) return;
    const oldName = leaf.name;
    const cleaned = String(nextRawName || "").replaceAll("|", "/").replaceAll('"', "'").trim();
    if (!cleaned) return;
    const finalName = uniqueAreaName(editor.draft.ui_screen.areas, cleaned, leaf.id);
    leaf.name = finalName;
    for (const el of editor.draft.ui_screen.elements) {
      if (el.area === oldName) {
        el.area = finalName;
      }
    }
  }

  function selectArea(areaId) {
    editor.selectedAreaId = areaId;
    if (areaId) {
      editor.selectedElId = null;
    }
    renderAreasSidebar();
    renderLayers();
    renderStage();
    renderInspector();
  }

  // ---------- 요소 조작 ----------

  function nextElementId() {
    const els = editor.draft ? editor.draft.ui_screen.elements : [];
    let maxNum = 0;
    for (const el of els) {
      const m = /^el_(\d+)$/.exec(String(el.id || ""));
      if (m) maxNum = Math.max(maxNum, Number(m[1]));
    }
    return `el_${Math.max(maxNum + 1, els.length + 1)}`;
  }

  function nextElementName(type) {
    const els = editor.draft ? editor.draft.ui_screen.elements : [];
    const baseMap = {
      panel: "Panel",
      button: "Button",
      toolbar: "ToolBar",
      text: "Label",
      input: "Input",
      image: "Image",
      list: "ListView",
    };
    const base = baseMap[type] || "Element";
    let k = 1;
    while (els.some((e) => e.name === `${base}_${k}`)) {
      k += 1;
    }
    return `${base}_${k}`;
  }

  function addElement(type) {
    if (!editor.draft) return;
    const t = TYPE_META[type] ? type : "panel";
    const meta = TYPE_META[t];
    const br = editor.draft.ui_screen.base_res;
    const els = editor.draft.ui_screen.elements;
    const cascade = (els.length % 6) * 20;
    const colorMap = {
      panel: "slate",
      button: "blue",
      toolbar: "emerald",
      text: "emerald",
      input: "purple",
      image: "amber",
      list: "blue",
    };

    const selArea = getSelectedArea();
    const targetAreaName = selArea && selArea.kind === "leaf" ? selArea.name : "";

    const isToolbar = t === "toolbar";
    const items = isToolbar ? ["선택", "이동", "회전", "크기"] : [];
    const btnSize = 40;
    const btnGap = 6;
    const defW = isToolbar ? btnSize + 12 : Math.min(meta.defW, br.w - 40);
    const defH = isToolbar ? items.length * btnSize + Math.max(0, items.length - 1) * btnGap + 12 : Math.min(meta.defH, br.h - 40);

    const el = {
      id: nextElementId(),
      name: nextElementName(t),
      type: t,
      area: targetAreaName,
      anchor: isToolbar ? "tl" : "mc",
      pivot: isToolbar ? "tl" : "mc",
      x: isToolbar ? 12 : cascade,
      y: isToolbar ? 36 : cascade,
      x_unit: "px",
      y_unit: "px",
      w: defW,
      h: defH,
      w_unit: "px",
      h_unit: "px",
      scale_mode: "scale",
      color: colorMap[t] || "blue",
      btn_size: btnSize,
      btn_gap: btnGap,
      btn_dir: "v",
      items: items,
      desc: isToolbar ? "기능 전환 정사각 툴바" : "",
    };

    els.push(el);
    editor.selectedElId = el.id;
    editor.selectedAreaId = null;
    markDirty();
    renderAll();
  }

  function duplicateElement(elId) {
    if (!editor.draft) return;
    const els = editor.draft.ui_screen.elements;
    const idx = els.findIndex((e) => e.id === elId);
    if (idx < 0) return;
    const src = els[idx];
    let copyName = `${src.name}_copy`;
    let k = 2;
    while (els.some((e) => e.name === copyName)) {
      copyName = `${src.name}_copy${k}`;
      k += 1;
    }
    const copy = {
      ...src,
      items: Array.isArray(src.items) ? [...src.items] : [],
      id: nextElementId(),
      name: copyName,
      x: _snap2(src.x + (src.x_unit === "%" ? 2 : 24)),
      y: _snap2(src.y + (src.y_unit === "%" ? 2 : 24)),
    };
    els.splice(idx + 1, 0, copy);
    editor.selectedElId = copy.id;
    editor.selectedAreaId = null;
    markDirty();
    renderAll();
  }

  function removeElement(elId) {
    if (!editor.draft) return;
    const els = editor.draft.ui_screen.elements;
    const idx = els.findIndex((e) => e.id === elId);
    if (idx < 0) return;
    els.splice(idx, 1);
    if (editor.selectedElId === elId) {
      const next = els[Math.min(idx, els.length - 1)];
      editor.selectedElId = next ? next.id : null;
    }
    markDirty();
    renderAll();
  }

  function moveLayer(elId, delta) {
    if (!editor.draft) return;
    const els = editor.draft.ui_screen.elements;
    const idx = els.findIndex((e) => e.id === elId);
    const target = idx + delta;
    if (idx < 0 || target < 0 || target >= els.length) return;
    const tmp = els[idx];
    els[idx] = els[target];
    els[target] = tmp;
    markDirty();
    renderAll();
  }

  function selectElement(elId) {
    editor.selectedElId = elId;
    if (elId) {
      editor.selectedAreaId = null;
    }
    renderAreasSidebar();
    renderLayers();
    renderStage();
    renderInspector();
  }

  function getContainerRectForEl(el, baseRes, viewRes, areaLayout) {
    const layout = areaLayout || computeAreaLayout(editor.draft ? editor.draft.ui_screen.areas : null, baseRes, viewRes);
    if (el.area && layout.rectByName[el.area]) {
      return layout.rectByName[el.area];
    }
    return null;
  }

  /**
   * Preserve visual pixel rectangle in 720p base resolution when anchor, pivot, area, or units change.
   */
  function updateElementPreservingVisual(el, mutator) {
    if (!editor.draft) return;
    const br = editor.draft.ui_screen.base_res;
    const areaLayout = computeAreaLayout(editor.draft.ui_screen.areas, br, br);
    const beforeContainer = getContainerRectForEl(el, br, br, areaLayout);
    const baseRect = computeElementRect(el, br, br, beforeContainer);
    mutator(el);
    const afterContainer = getContainerRectForEl(el, br, br, areaLayout);
    const nextCoords = rectToElementCoords(baseRect, el, br, br, afterContainer);
    el.x = nextCoords.x;
    el.y = nextCoords.y;
    el.w = nextCoords.w;
    el.h = nextCoords.h;
    markDirty();
    renderStage();
    renderLayers();
    renderInspector();
  }

  function autoFitToolbarSize(el) {
    const items = Array.isArray(el.items) && el.items.length > 0 ? el.items : ["1"];
    const cnt = items.length;
    const sz = Math.max(16, Number(el.btn_size) || 40);
    const gap = Math.max(0, Number(el.btn_gap) || 6);
    const pad = 12;
    const spanMain = cnt * sz + Math.max(0, cnt - 1) * gap + pad;
    const spanCross = sz + pad;
    el.w_unit = "px";
    el.h_unit = "px";
    if (el.btn_dir === "h") {
      el.w = spanMain;
      el.h = spanCross;
    } else {
      el.w = spanCross;
      el.h = spanMain;
    }
  }

  // ---------- 스테이지 & 사이드바 렌더링 ----------

  function renderHud() {
    const hud = editor.dom.stageHud;
    if (!hud || !editor.draft) return;
    const res = getPreviewRes();
    const br = editor.draft.ui_screen.base_res;
    const pct = Math.round(editor.stageZoom * 100);
    let html = `<span class="ui-hud-chip">미리보기: <strong>${res.w}×${res.h}</strong> (줌 ${pct}%)</span>`;

    const sel = getSelectedElement();
    const selArea = getSelectedArea();
    if (sel) {
      const areaLayout = computeAreaLayout(editor.draft.ui_screen.areas, br, res);
      const cRect = getContainerRectForEl(sel, br, res, areaLayout);
      const r = computeElementRect(sel, br, res, cRect);
      const sm = SCALE_MODE_INFO[sel.scale_mode] || SCALE_MODE_INFO.scale;
      const areaTag = sel.area && areaLayout.rectByName[sel.area] ? ` [${escapeHtml(sel.area)}]` : "";
      html += `<span class="ui-hud-chip is-sel">요소: <strong>${escapeHtml(sel.name)}</strong>${areaTag} · (${Math.round(r.left)}, ${Math.round(r.top)}) · ${Math.round(r.width)}×${Math.round(r.height)}px · ${sm.label}</span>`;
    } else if (selArea && selArea.kind === "leaf") {
      const areaLayout = computeAreaLayout(editor.draft.ui_screen.areas, br, res);
      const ar = areaLayout.rectById[selArea.id];
      const sizeStr = ar ? ` · ${Math.round(ar.width)}×${Math.round(ar.height)}px` : "";
      html += `<span class="ui-hud-chip is-sel">영역: <strong>${escapeHtml(selArea.name)}</strong> [${escapeHtml(selArea.role)}]${sizeStr}</span>`;
    } else {
      html += `<span class="ui-hud-chip muted">휠: 커서 중심 줌 · 빈 공간 드래그: 이동 · 경계선 드래그: 영역 크기 조절</span>`;
    }
    hud.innerHTML = html;
  }

  function buildElementVisualContent(el, br, res) {
    const type = el.type || "panel";
    const wrap = document.createElement("div");
    wrap.className = `ui-el-inner ui-el-type-${type}`;

    if (type === "toolbar") {
      const metrics = computeToolbarMetrics(el, br, res);
      const head = document.createElement("div");
      head.className = "ui-el-tb-title";
      head.textContent = el.name;
      wrap.appendChild(head);

      const grid = document.createElement("div");
      grid.className = `ui-el-toolbar dir-${el.btn_dir === "h" ? "h" : "v"}`;
      grid.style.gap = `${metrics.gap}px`;
      grid.style.padding = `${metrics.pad}px`;
      const items = Array.isArray(el.items) && el.items.length > 0 ? el.items : ["1", "2", "3", "4"];
      for (let k = 0; k < items.length; k++) {
        const btn = document.createElement("div");
        btn.className = `ui-el-sq-btn${k === 0 ? " is-active" : ""}`;
        btn.style.width = `${metrics.btnSize}px`;
        btn.style.height = `${metrics.btnSize}px`;
        btn.textContent = items[k];
        btn.title = items[k];
        grid.appendChild(btn);
      }
      wrap.appendChild(grid);
      return wrap;
    }

    const top = document.createElement("div");
    top.className = "ui-el-head";

    const nameSpan = document.createElement("span");
    nameSpan.className = "ui-el-name";
    nameSpan.textContent = el.name;

    const badges = document.createElement("span");
    badges.className = "ui-el-badges";
    const meta = TYPE_META[type] || TYPE_META.panel;
    const sm = SCALE_MODE_INFO[el.scale_mode] || SCALE_MODE_INFO.scale;
    badges.textContent = `${meta.short} · ${el.anchor} · ${sm.short}`;

    top.appendChild(nameSpan);
    top.appendChild(badges);
    wrap.appendChild(top);

    if (type === "input") {
      const bar = document.createElement("div");
      bar.className = "ui-el-mock-input";
      bar.textContent = el.desc || "입력 텍스트...";
      wrap.appendChild(bar);
    } else if (type === "list") {
      const rows = document.createElement("div");
      rows.className = "ui-el-mock-list";
      for (let k = 0; k < 3; k++) {
        const row = document.createElement("div");
        row.className = "ui-el-mock-row";
        rows.appendChild(row);
      }
      wrap.appendChild(rows);
    } else if (type === "image") {
      const img = document.createElement("div");
      img.className = "ui-el-mock-img";
      img.textContent = "IMAGE";
      wrap.appendChild(img);
    } else if (el.desc) {
      const desc = document.createElement("div");
      desc.className = "ui-el-desc";
      desc.textContent = el.desc;
      wrap.appendChild(desc);
    }

    return wrap;
  }

  function renderStage() {
    const screen = editor.dom.stageScreen;
    if (!screen || !editor.draft) return;
    screen.innerHTML = "";
    const br = editor.draft.ui_screen.base_res;
    const res = getPreviewRes();
    const els = editor.draft.ui_screen.elements;
    const areaLayout = computeAreaLayout(editor.draft.ui_screen.areas, br, res);

    if (editor.showGuides) {
      const grid = document.createElement("div");
      grid.className = "ui-stage-grid-guides";
      screen.appendChild(grid);
    }

    // 1. Area 배경 구획 렌더링
    for (const leaf of areaLayout.leaves) {
      const nd = leaf.node;
      const r = leaf.rect;
      const isAreaSel = editor.selectedAreaId === nd.id;
      const pane = document.createElement("div");
      pane.className = `ui-area-pane${isAreaSel ? " selected" : ""}`;
      pane.dataset.areaId = nd.id;
      pane.dataset.color = nd.color || "slate";
      pane.style.left = `${r.left}px`;
      pane.style.top = `${r.top}px`;
      pane.style.width = `${r.width}px`;
      pane.style.height = `${r.height}px`;

      const head = document.createElement("div");
      head.className = "ui-area-header";

      const title = document.createElement("span");
      title.className = "ui-area-title";
      title.textContent = `${nd.name} [${nd.role}]`;
      head.appendChild(title);

      const qActs = document.createElement("div");
      qActs.className = "ui-area-quick-acts";
      const mkSplitBtn = (sym, titleTxt, splitDir) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "ui-area-qbtn";
        b.textContent = sym;
        b.title = titleTxt;
        b.addEventListener("pointerdown", (ev) => ev.stopPropagation());
        b.addEventListener("click", (ev) => {
          ev.stopPropagation();
          splitArea(nd.id, splitDir);
        });
        return b;
      };
      qActs.appendChild(mkSplitBtn("◫", "이 영역을 좌/우로 분할", "h"));
      qActs.appendChild(mkSplitBtn("⬓", "이 영역을 상/하로 분할", "v"));
      head.appendChild(qActs);
      pane.appendChild(head);

      pane.addEventListener("pointerdown", (ev) => {
        if (ev.button !== 0 && ev.pointerType === "mouse") return;
        if (ev.target.closest(".ui-area-qbtn")) return;
        // 영역 헤더나 빈 영역 클릭 시 Area 선택 (Space 누른 상태면 팬 우선)
        if (editor.spaceHeld) return;
        ev.stopPropagation();
        selectArea(nd.id);
      });

      screen.appendChild(pane);
    }

    // 2. UI 요소 렌더링
    let selectedRect = null;
    for (let i = 0; i < els.length; i++) {
      const el = els[i];
      const cRect = getContainerRectForEl(el, br, res, areaLayout);
      const rect = computeElementRect(el, br, res, cRect);
      const isSel = el.id === editor.selectedElId;
      if (isSel) {
        selectedRect = rect;
      }

      const box = document.createElement("div");
      box.className = `ui-el type-${el.type || "panel"}${isSel ? " selected" : ""}`;
      box.dataset.id = el.id;
      box.dataset.color = el.color || "blue";
      box.style.left = `${rect.left}px`;
      box.style.top = `${rect.top}px`;
      box.style.width = `${rect.width}px`;
      box.style.height = `${rect.height}px`;
      box.style.zIndex = String(i + 20);

      box.appendChild(buildElementVisualContent(el, br, res));

      box.addEventListener("pointerdown", (ev) => {
        if (ev.button !== 0 && ev.pointerType === "mouse") return;
        if (editor.spaceHeld || ev.target.closest(".ui-resize-handle")) return;
        ev.stopPropagation();
        const wasSel = editor.selectedElId === el.id;
        editor.selectedElId = el.id;
        editor.selectedAreaId = null;
        if (!wasSel) {
          renderAreasSidebar();
          renderLayers();
          renderInspector();
        }
        const curContainer = getContainerRectForEl(el, br, res, areaLayout);
        const curRect = computeElementRect(el, br, res, curContainer);
        editor.dragState = {
          kind: "move",
          pointerId: ev.pointerId,
          elId: el.id,
          containerRect: curContainer,
          startClientX: ev.clientX,
          startClientY: ev.clientY,
          origRect: curRect,
          moved: false,
        };
        if (!wasSel) {
          renderStage();
        }
      });

      if (isSel) {
        const dirs = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
        for (const dir of dirs) {
          const h = document.createElement("div");
          h.className = `ui-resize-handle dir-${dir}`;
          h.dataset.dir = dir;
          h.addEventListener("pointerdown", (ev) => {
            if (ev.button !== 0 && ev.pointerType === "mouse") return;
            ev.stopPropagation();
            const curContainer = getContainerRectForEl(el, br, res, areaLayout);
            const curRect = computeElementRect(el, br, res, curContainer);
            editor.dragState = {
              kind: "resize",
              dir: dir,
              pointerId: ev.pointerId,
              elId: el.id,
              containerRect: curContainer,
              startClientX: ev.clientX,
              startClientY: ev.clientY,
              origRect: curRect,
              moved: false,
            };
          });
          box.appendChild(h);
        }
      }

      screen.appendChild(box);
    }

    // 3. Area 경계선 드래그 핸들 렌더링
    for (const d of areaLayout.dividers) {
      const divEl = document.createElement("div");
      divEl.className = `ui-area-divider dir-${d.dir}`;
      if (d.dir === "h") {
        divEl.style.left = `${d.pos}px`;
        divEl.style.top = `${d.parentRect.top}px`;
        divEl.style.height = `${d.parentRect.height}px`;
      } else {
        divEl.style.left = `${d.parentRect.left}px`;
        divEl.style.top = `${d.pos}px`;
        divEl.style.width = `${d.parentRect.width}px`;
      }
      divEl.title = "드래그하여 영역 크기 비율 조절";
      divEl.addEventListener("pointerdown", (ev) => {
        if (ev.button !== 0 && ev.pointerType === "mouse") return;
        ev.stopPropagation();
        editor.dragState = {
          kind: "area-divider",
          pointerId: ev.pointerId,
          splitId: d.splitNode.id,
          dir: d.dir,
          parentRect: d.parentRect,
          origPos: d.pos,
          startClientX: ev.clientX,
          startClientY: ev.clientY,
          moved: false,
        };
      });
      screen.appendChild(divEl);
    }

    // 4. 선택된 요소의 Anchor / Pivot SVG 가이드 오버레이
    if (editor.showGuides && selectedRect) {
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("class", "ui-guide-svg");
      svg.setAttribute("viewBox", `0 0 ${res.w} ${res.h}`);
      svg.setAttribute("width", String(res.w));
      svg.setAttribute("height", String(res.h));

      const inv = 1 / Math.max(0.2, editor.stageZoom);
      const sw = (1.75 * inv).toFixed(2);
      const rA = (7 * inv).toFixed(2);
      const rP = (5.5 * inv).toFixed(2);

      const line = document.createElementNS("http://www.w3.org/2000/svg", "line");
      line.setAttribute("x1", String(selectedRect.anchorX));
      line.setAttribute("y1", String(selectedRect.anchorY));
      line.setAttribute("x2", String(selectedRect.pivotX));
      line.setAttribute("y2", String(selectedRect.pivotY));
      line.setAttribute("class", "ui-guide-link");
      line.setAttribute("stroke-width", sw);
      line.setAttribute("stroke-dasharray", `${(6 * inv).toFixed(1)} ${(4 * inv).toFixed(1)}`);
      svg.appendChild(line);

      const aCircle = document.createElementNS("http://www.w3.org/2000/svg", "circle");
      aCircle.setAttribute("cx", String(selectedRect.anchorX));
      aCircle.setAttribute("cy", String(selectedRect.anchorY));
      aCircle.setAttribute("r", rA);
      aCircle.setAttribute("class", "ui-guide-anchor");
      aCircle.setAttribute("stroke-width", sw);
      svg.appendChild(aCircle);

      const pSize = Number(rP);
      const px = selectedRect.pivotX;
      const py = selectedRect.pivotY;
      const pDiamond = document.createElementNS("http://www.w3.org/2000/svg", "polygon");
      pDiamond.setAttribute(
        "points",
        `${px},${py - pSize} ${px + pSize},${py} ${px},${py + pSize} ${px - pSize},${py}`
      );
      pDiamond.setAttribute("class", "ui-guide-pivot");
      pDiamond.setAttribute("stroke-width", sw);
      svg.appendChild(pDiamond);

      screen.appendChild(svg);
    }

    renderHud();
  }

  function applySnap(val) {
    if (!editor.snapEnabled) {
      return Math.round(val);
    }
    return Math.round(val / SNAP_STEP) * SNAP_STEP;
  }

  function onWindowPointerMove(ev) {
    if (editor.panState && editor.panState.pointerId === ev.pointerId) {
      const ps = editor.panState;
      const dx = ev.clientX - ps.startClientX;
      const dy = ev.clientY - ps.startClientY;
      if (!ps.moved && Math.hypot(dx, dy) > 4) {
        ps.moved = true;
      }
      if (ps.moved) {
        editor.stagePan.x = ps.origPanX + dx;
        editor.stagePan.y = ps.origPanY + dy;
        applyStageTransform();
      }
      return;
    }

    const ds = editor.dragState;
    if (!ds || ds.pointerId !== ev.pointerId || !editor.draft) {
      return;
    }
    const dxPx = ev.clientX - ds.startClientX;
    const dyPx = ev.clientY - ds.startClientY;
    if (!ds.moved && Math.hypot(dxPx, dyPx) < 3) {
      return;
    }
    ds.moved = true;

    const dx = dxPx / editor.stageZoom;
    const dy = dyPx / editor.stageZoom;

    if (ds.kind === "area-divider") {
      const splitNode = findAreaNode(editor.draft.ui_screen.areas, ds.splitId);
      if (!splitNode || splitNode.kind !== "split") return;
      const pr = ds.parentRect;
      const isV = ds.dir === "v";
      const span = isV ? pr.height : pr.width;
      const origin = isV ? pr.top : pr.left;
      const minChild = Math.min(40, span * 0.25);
      const rawPos = ds.origPos + (isV ? dy : dx);
      const clampedPos = _clamp(rawPos, origin + minChild, origin + Math.max(minChild, span - minChild));
      const firstSpan = clampedPos - origin;
      const ratio = _clamp(firstSpan / Math.max(1, span), 0.05, 0.95);
      splitNode.ratio = Math.round(ratio * 1000) / 1000;
      if (splitNode.size_mode === "fixed_a") {
        splitNode.fixed_px = Math.max(40, Math.round(firstSpan));
      } else if (splitNode.size_mode === "fixed_b") {
        splitNode.fixed_px = Math.max(40, Math.round(span - firstSpan));
      }
      markDirty();
      renderStage();
      return;
    }

    const el = editor.draft.ui_screen.elements.find((e) => e.id === ds.elId);
    if (!el) return;
    const br = editor.draft.ui_screen.base_res;
    const res = getPreviewRes();

    let nextRect;
    if (ds.kind === "move") {
      nextRect = {
        left: applySnap(ds.origRect.left + dx),
        top: applySnap(ds.origRect.top + dy),
        width: ds.origRect.width,
        height: ds.origRect.height,
      };
    } else {
      let l = ds.origRect.left;
      let t = ds.origRect.top;
      let r = ds.origRect.left + ds.origRect.width;
      let b = ds.origRect.top + ds.origRect.height;
      const dir = ds.dir;
      const minSize = 12;

      if (dir.includes("w")) l = Math.min(r - minSize, applySnap(l + dx));
      if (dir.includes("e")) r = Math.max(l + minSize, applySnap(r + dx));
      if (dir.includes("n")) t = Math.min(b - minSize, applySnap(t + dy));
      if (dir.includes("s")) b = Math.max(t + minSize, applySnap(b + dy));
      nextRect = {
        left: l,
        top: t,
        width: Math.max(minSize, r - l),
        height: Math.max(minSize, b - t),
      };
    }

    const coords = rectToElementCoords(nextRect, el, br, res, ds.containerRect);
    el.x = coords.x;
    el.y = coords.y;
    el.w = coords.w;
    el.h = coords.h;
    markDirty();
    renderStage();
    renderInspectorValuesOnly();
  }

  function onWindowPointerUp(ev) {
    if (editor.panState && editor.panState.pointerId === ev.pointerId) {
      const ps = editor.panState;
      editor.panState = null;
      if (editor.dom.stageViewport) {
        editor.dom.stageViewport.classList.remove("panning");
      }
      if (!ps.moved && ps.clearSelectionOnClick) {
        editor.selectedElId = null;
        editor.selectedAreaId = null;
        renderAreasSidebar();
        renderLayers();
        renderStage();
        renderInspector();
      }
    }

    const ds = editor.dragState;
    if (!ds || ds.pointerId !== ev.pointerId) {
      return;
    }
    const moved = ds.moved;
    editor.dragState = null;
    if (moved) {
      renderAreasSidebar();
      renderLayers();
      renderInspector();
    }
  }

  function renderAreasSidebar() {
    const list = editor.dom.areaList;
    const cntEl = editor.dom.areaCount;
    if (!list || !editor.draft) return;
    const leaves = listAreaLeaves(editor.draft.ui_screen.areas);
    if (cntEl) {
      cntEl.textContent = leaves.length > 0 ? `${leaves.length}개` : "전체";
    }
    list.innerHTML = "";
    if (leaves.length === 0) {
      const empty = document.createElement("div");
      empty.className = "ui-layer-empty";
      empty.textContent = "영역 분할 없음 (상단 '+영역 분할'로 나누기)";
      list.appendChild(empty);
      return;
    }
    for (const lf of leaves) {
      const row = document.createElement("div");
      row.className = `ui-layer-item${lf.id === editor.selectedAreaId ? " selected" : ""}`;
      row.addEventListener("click", () => selectArea(lf.id));

      const dot = document.createElement("span");
      dot.className = "ui-layer-dot";
      dot.dataset.color = lf.color || "slate";

      const info = document.createElement("div");
      info.className = "ui-layer-info";
      const nm = document.createElement("div");
      nm.className = "ui-layer-name";
      nm.textContent = lf.name;
      const meta = document.createElement("div");
      meta.className = "ui-layer-meta";
      meta.textContent = lf.role;
      info.appendChild(nm);
      info.appendChild(meta);

      const acts = document.createElement("div");
      acts.className = "ui-layer-acts";
      const mkBtn = (txt, title, fn) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "ui-mini-act";
        b.textContent = txt;
        b.title = title;
        b.addEventListener("click", (ev) => {
          ev.stopPropagation();
          fn();
        });
        return b;
      };
      acts.appendChild(mkBtn("◫", "좌/우 분할", () => splitArea(lf.id, "h")));
      acts.appendChild(mkBtn("⬓", "상/하 분할", () => splitArea(lf.id, "v")));
      acts.appendChild(mkBtn("✕", "영역 병합/삭제", () => removeArea(lf.id)));

      row.appendChild(dot);
      row.appendChild(info);
      row.appendChild(acts);
      list.appendChild(row);
    }
  }

  function renderLayers() {
    const list = editor.dom.layerList;
    const cntEl = editor.dom.layerCount;
    if (!list || !editor.draft) return;
    const els = editor.draft.ui_screen.elements;
    if (cntEl) {
      cntEl.textContent = `${els.length}개`;
    }
    list.innerHTML = "";
    if (els.length === 0) {
      const empty = document.createElement("div");
      empty.className = "ui-layer-empty";
      empty.textContent = "요소가 없습니다. 상단 팔레트로 추가하세요.";
      list.appendChild(empty);
      return;
    }

    for (let i = 0; i < els.length; i++) {
      const el = els[i];
      const row = document.createElement("div");
      row.className = `ui-layer-item${el.id === editor.selectedElId ? " selected" : ""}`;
      row.addEventListener("click", () => selectElement(el.id));

      const dot = document.createElement("span");
      dot.className = "ui-layer-dot";
      dot.dataset.color = el.color || "blue";

      const info = document.createElement("div");
      info.className = "ui-layer-info";
      const nm = document.createElement("div");
      nm.className = "ui-layer-name";
      nm.textContent = el.name;
      const meta = document.createElement("div");
      meta.className = "ui-layer-meta";
      const tm = TYPE_META[el.type] || TYPE_META.panel;
      const sm = SCALE_MODE_INFO[el.scale_mode] || SCALE_MODE_INFO.scale;
      const areaTag = el.area ? ` · @${el.area}` : "";
      meta.textContent = `${tm.label} · ${el.anchor} · ${sm.short}${areaTag}`;
      info.appendChild(nm);
      info.appendChild(meta);

      const acts = document.createElement("div");
      acts.className = "ui-layer-acts";
      const mkBtn = (txt, title, disabled, fn) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "ui-mini-act";
        b.textContent = txt;
        b.title = title;
        b.disabled = disabled;
        b.addEventListener("click", (ev) => {
          ev.stopPropagation();
          fn();
        });
        return b;
      };
      acts.appendChild(mkBtn("▲", "뒤로", i === 0, () => moveLayer(el.id, -1)));
      acts.appendChild(mkBtn("▼", "앞으로", i === els.length - 1, () => moveLayer(el.id, 1)));
      acts.appendChild(mkBtn("✕", "삭제", false, () => removeElement(el.id)));

      row.appendChild(dot);
      row.appendChild(info);
      row.appendChild(acts);
      list.appendChild(row);
    }
  }

  function makeAnchorPicker(currentVal, onPick) {
    const grid = document.createElement("div");
    grid.className = "ui-anchor-grid";
    const codes = ["tl", "tc", "tr", "ml", "mc", "mr", "bl", "bc", "br"];
    for (const code of codes) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `ui-anchor-cell${currentVal === code ? " active" : ""}`;
      btn.title = ANCHOR_LABELS[code] || code;
      btn.dataset.code = code;
      btn.addEventListener("click", () => onPick(code));
      grid.appendChild(btn);
    }
    return grid;
  }

  function renderInspectorValuesOnly() {
    const insp = editor.dom.inspector;
    const el = getSelectedElement();
    if (!insp || !el) return;
    const setNum = (sel, val) => {
      const inp = insp.querySelector(sel);
      if (inp && document.activeElement !== inp) {
        inp.value = String(_snap2(val));
      }
    };
    setNum('[data-field="x"]', el.x);
    setNum('[data-field="y"]', el.y);
    setNum('[data-field="w"]', el.w);
    setNum('[data-field="h"]', el.h);
  }

  function renderAreaInspector(insp, leaf) {
    const root = editor.draft.ui_screen.areas;
    const sec1 = document.createElement("div");
    sec1.className = "ui-insp-section";
    const head1 = document.createElement("div");
    head1.className = "ui-insp-head";
    head1.textContent = "선택된 화면 영역 (Area)";
    sec1.appendChild(head1);

    const rowName = document.createElement("div");
    rowName.className = "ui-insp-field";
    const lblName = document.createElement("label");
    lblName.textContent = "영역 이름";
    const inpName = document.createElement("input");
    inpName.type = "text";
    inpName.className = "text-input";
    inpName.value = leaf.name;
    inpName.addEventListener("change", () => {
      renameAreaLeaf(leaf, inpName.value);
      inpName.value = leaf.name;
      markDirty();
      renderAreasSidebar();
      renderLayers();
      renderStage();
    });
    rowName.appendChild(lblName);
    rowName.appendChild(inpName);
    sec1.appendChild(rowName);

    const rowRole = document.createElement("div");
    rowRole.className = "ui-insp-field";
    const lblRole = document.createElement("label");
    lblRole.textContent = "영역 역할";
    const selRole = document.createElement("select");
    selRole.className = "text-input";
    for (const r of ArchFormat.UI_AREA_ROLES) {
      const opt = document.createElement("option");
      opt.value = r;
      opt.textContent = AREA_ROLE_LABELS[r] || r;
      if (leaf.role === r) opt.selected = true;
      selRole.appendChild(opt);
    }
    selRole.addEventListener("change", () => {
      leaf.role = selRole.value;
      markDirty();
      renderAreasSidebar();
      renderStage();
    });
    rowRole.appendChild(lblRole);
    rowRole.appendChild(selRole);
    sec1.appendChild(rowRole);

    const rowCol = document.createElement("div");
    rowCol.className = "ui-insp-field";
    const lblCol = document.createElement("label");
    lblCol.textContent = "영역 색상";
    const swRow = document.createElement("div");
    swRow.className = "color-swatch-row";
    for (const c of ArchFormat.UI_ELEMENT_COLORS) {
      const sw = document.createElement("button");
      sw.type = "button";
      sw.className = `color-swatch ui-el-swatch${leaf.color === c ? " active" : ""}`;
      sw.dataset.color = c;
      sw.title = COLOR_LABELS[c] || c;
      sw.addEventListener("click", () => {
        leaf.color = c;
        markDirty();
        renderAreasSidebar();
        renderStage();
        renderInspector();
      });
      swRow.appendChild(sw);
    }
    rowCol.appendChild(lblCol);
    rowCol.appendChild(swRow);
    sec1.appendChild(rowCol);
    insp.appendChild(sec1);

    // 부모 분할 비율/고정 px 설정
    const parentInfo = findParentSplit(root, leaf.id, null);
    if (parentInfo && parentInfo.split) {
      const sp = parentInfo.split;
      const secSplit = document.createElement("div");
      secSplit.className = "ui-insp-section";
      const spHead = document.createElement("div");
      spHead.className = "ui-insp-head";
      spHead.textContent = `부모 분할 방식 (${sp.dir === "h" ? "좌/우" : "상/하"})`;
      secSplit.appendChild(spHead);

      const seg = document.createElement("div");
      seg.className = "ui-scale-seg";
      const modes = [
        ["ratio", "비율 %"],
        ["fixed_a", sp.dir === "h" ? "좌 고정 px" : "상 고정 px"],
        ["fixed_b", sp.dir === "h" ? "우 고정 px" : "하 고정 px"],
      ];
      for (const [mKey, mLabel] of modes) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = `ui-scale-btn${sp.size_mode === mKey ? " active" : ""}`;
        b.textContent = mLabel;
        b.addEventListener("click", () => {
          if (sp.size_mode !== mKey) {
            const br = editor.draft.ui_screen.base_res;
            const layout = computeAreaLayout(root, br, br);
            const divInfo = layout.dividers.find((d) => d.splitNode.id === sp.id);
            if (divInfo) {
              const span = sp.dir === "h" ? divInfo.parentRect.width : divInfo.parentRect.height;
              const firstSpan = divInfo.pos - (sp.dir === "h" ? divInfo.parentRect.left : divInfo.parentRect.top);
              sp.ratio = Math.round(_clamp(firstSpan / Math.max(1, span), 0.05, 0.95) * 1000) / 1000;
              if (mKey === "fixed_a") sp.fixed_px = Math.max(40, Math.round(firstSpan));
              if (mKey === "fixed_b") sp.fixed_px = Math.max(40, Math.round(span - firstSpan));
            }
            sp.size_mode = mKey;
            markDirty();
            renderStage();
            renderInspector();
          }
        });
        seg.appendChild(b);
      }
      secSplit.appendChild(seg);

      const valCell = document.createElement("div");
      valCell.className = "ui-axis-cell";
      const vLbl = document.createElement("span");
      vLbl.className = "ui-axis-lbl";
      vLbl.textContent = sp.size_mode === "ratio" ? "비율 (%)" : "크기 (px)";
      const vInp = document.createElement("input");
      vInp.type = "number";
      vInp.className = "text-input ui-axis-input";
      vInp.value = sp.size_mode === "ratio" ? String(Math.round(sp.ratio * 1000) / 10) : String(sp.fixed_px || 240);
      vInp.addEventListener("input", () => {
        const v = Number(vInp.value);
        if (!Number.isFinite(v)) return;
        if (sp.size_mode === "ratio") {
          sp.ratio = Math.round(_clamp(v / 100, 0.05, 0.95) * 1000) / 1000;
        } else {
          sp.fixed_px = Math.max(40, Math.round(v));
        }
        markDirty();
        renderStage();
      });
      valCell.appendChild(vLbl);
      valCell.appendChild(vInp);
      secSplit.appendChild(valCell);
      insp.appendChild(secSplit);
    }

    // 분할 & 설명 & 삭제
    const secAct = document.createElement("div");
    secAct.className = "ui-insp-section";
    const descLbl = document.createElement("label");
    descLbl.className = "ui-insp-head";
    descLbl.textContent = "영역 설명 (AI 참고용)";
    const descTa = document.createElement("textarea");
    descTa.className = "text-input ui-insp-desc";
    descTa.rows = 3;
    descTa.placeholder = "예: 3D 캔버스와 상단 툴바가 들어가는 메인 뷰포트";
    descTa.value = leaf.desc || "";
    descTa.addEventListener("input", () => {
      leaf.desc = descTa.value;
      markDirty();
    });
    secAct.appendChild(descLbl);
    secAct.appendChild(descTa);

    const splitBtns = document.createElement("div");
    splitBtns.className = "ui-insp-actions";
    const bH = document.createElement("button");
    bH.type = "button";
    bH.className = "mini-btn";
    bH.textContent = "◫ 좌/우 분할";
    bH.addEventListener("click", () => splitArea(leaf.id, "h"));
    const bV = document.createElement("button");
    bV.type = "button";
    bV.className = "mini-btn";
    bV.textContent = "⬓ 상/하 분할";
    bV.addEventListener("click", () => splitArea(leaf.id, "v"));
    splitBtns.appendChild(bH);
    splitBtns.appendChild(bV);
    secAct.appendChild(splitBtns);

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "mini-btn ui-btn-danger";
    delBtn.textContent = "이 영역 병합/삭제";
    delBtn.addEventListener("click", () => removeArea(leaf.id));
    secAct.appendChild(delBtn);

    insp.appendChild(secAct);
  }

  function renderInspector() {
    const insp = editor.dom.inspector;
    if (!insp || !editor.draft) return;
    insp.innerHTML = "";

    const selArea = getSelectedArea();
    if (selArea && selArea.kind === "leaf") {
      renderAreaInspector(insp, selArea);
      return;
    }

    const el = getSelectedElement();
    if (!el) {
      const empty = document.createElement("div");
      empty.className = "ui-inspector-empty";
      empty.innerHTML =
        "<p><strong>선택된 항목이 없습니다</strong></p>" +
        "<p>요소 또는 분할된 영역(Area)을 클릭해 편집하거나, 상단 버튼으로 새 UI 요소·영역 분할·정사각 툴바를 추가하세요.</p>";
      insp.appendChild(empty);
      return;
    }

    // 1. 이름 + 종류 + 소속 Area + 색상
    const secBase = document.createElement("div");
    secBase.className = "ui-insp-section";

    const rowName = document.createElement("div");
    rowName.className = "ui-insp-field";
    const lblName = document.createElement("label");
    lblName.textContent = "요소 이름";
    const inpName = document.createElement("input");
    inpName.type = "text";
    inpName.className = "text-input";
    inpName.value = el.name;
    inpName.addEventListener("input", () => {
      el.name = inpName.value;
      markDirty();
      renderStage();
      renderLayers();
    });
    rowName.appendChild(lblName);
    rowName.appendChild(inpName);
    secBase.appendChild(rowName);

    const rowType = document.createElement("div");
    rowType.className = "ui-insp-field";
    const lblType = document.createElement("label");
    lblType.textContent = "요소 종류";
    const selType = document.createElement("select");
    selType.className = "text-input";
    for (const t of ArchFormat.UI_ELEMENT_TYPES) {
      const opt = document.createElement("option");
      opt.value = t;
      opt.textContent = `${(TYPE_META[t] && TYPE_META[t].label) || t} (${t})`;
      if (el.type === t) opt.selected = true;
      selType.appendChild(opt);
    }
    selType.addEventListener("change", () => {
      el.type = selType.value;
      if (el.type === "toolbar" && (!Array.isArray(el.items) || el.items.length === 0)) {
        el.items = ["1", "2", "3", "4"];
      }
      markDirty();
      renderStage();
      renderLayers();
      renderInspector();
    });
    rowType.appendChild(lblType);
    rowType.appendChild(selType);
    secBase.appendChild(rowType);

    const leaves = listAreaLeaves(editor.draft.ui_screen.areas);
    if (leaves.length > 0 || el.area) {
      const rowArea = document.createElement("div");
      rowArea.className = "ui-insp-field";
      const lblArea = document.createElement("label");
      lblArea.textContent = "소속 영역 (Area 기준 배치)";
      const selA = document.createElement("select");
      selA.className = "text-input";
      const optFull = document.createElement("option");
      optFull.value = "";
      optFull.textContent = "전체 화면 (1280×720)";
      selA.appendChild(optFull);
      for (const lf of leaves) {
        const opt = document.createElement("option");
        opt.value = lf.name;
        opt.textContent = `${lf.name} [${lf.role}]`;
        if (el.area === lf.name) opt.selected = true;
        selA.appendChild(opt);
      }
      selA.addEventListener("change", () => {
        updateElementPreservingVisual(el, (target) => {
          target.area = selA.value;
        });
      });
      rowArea.appendChild(lblArea);
      rowArea.appendChild(selA);
      secBase.appendChild(rowArea);
    }

    const rowCol = document.createElement("div");
    rowCol.className = "ui-insp-field";
    const lblCol = document.createElement("label");
    lblCol.textContent = "구분 색상";
    const swatchRow = document.createElement("div");
    swatchRow.className = "color-swatch-row";
    for (const c of ArchFormat.UI_ELEMENT_COLORS) {
      const sw = document.createElement("button");
      sw.type = "button";
      sw.className = `color-swatch ui-el-swatch${el.color === c ? " active" : ""}`;
      sw.dataset.color = c;
      sw.title = COLOR_LABELS[c] || c;
      sw.addEventListener("click", () => {
        el.color = c;
        markDirty();
        renderStage();
        renderLayers();
        renderInspector();
      });
      swatchRow.appendChild(sw);
    }
    rowCol.appendChild(lblCol);
    rowCol.appendChild(swatchRow);
    secBase.appendChild(rowCol);
    insp.appendChild(secBase);

    // 1.5 정사각 버튼열(toolbar) 전용 설정
    if (el.type === "toolbar") {
      const secTb = document.createElement("div");
      secTb.className = "ui-insp-section";
      const tbHead = document.createElement("div");
      tbHead.className = "ui-insp-head";
      tbHead.textContent = "정사각형(1:1) 버튼 배열 설정";
      secTb.appendChild(tbHead);

      const dirSeg = document.createElement("div");
      dirSeg.className = "ui-tb-dir-seg";
      for (const [dKey, dLbl] of [["v", "세로 배열 (↓)"], ["h", "가로 배열 (→)"]]) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = `ui-scale-btn${el.btn_dir === dKey ? " active" : ""}`;
        b.textContent = dLbl;
        b.addEventListener("click", () => {
          el.btn_dir = dKey;
          autoFitToolbarSize(el);
          markDirty();
          renderStage();
          renderInspector();
        });
        dirSeg.appendChild(b);
      }
      secTb.appendChild(dirSeg);

      const tbGrid = document.createElement("div");
      tbGrid.className = "ui-geom-grid";
      const mkNum = (lblTxt, key, minV, maxV) => {
        const cell = document.createElement("div");
        cell.className = "ui-axis-cell";
        const l = document.createElement("span");
        l.className = "ui-axis-lbl";
        l.textContent = lblTxt;
        const inp = document.createElement("input");
        inp.type = "number";
        inp.min = String(minV);
        inp.max = String(maxV);
        inp.className = "text-input ui-axis-input";
        inp.value = String(el[key]);
        inp.addEventListener("input", () => {
          const v = Math.round(Number(inp.value));
          if (!Number.isFinite(v)) return;
          el[key] = _clamp(v, minV, maxV);
          markDirty();
          renderStage();
        });
        cell.appendChild(l);
        cell.appendChild(inp);
        return cell;
      };
      tbGrid.appendChild(mkNum("버튼(px)", "btn_size", 16, 160));
      tbGrid.appendChild(mkNum("간격(px)", "btn_gap", 0, 64));
      secTb.appendChild(tbGrid);

      const itemsField = document.createElement("div");
      itemsField.className = "ui-insp-field";
      const itemsLbl = document.createElement("label");
      itemsLbl.textContent = "버튼 항목 (줄바꿈 또는 쉼표 구분)";
      const itemsTa = document.createElement("textarea");
      itemsTa.className = "text-input ui-insp-desc";
      itemsTa.rows = 3;
      itemsTa.value = (el.items || []).join("\n");
      itemsTa.addEventListener("input", () => {
        el.items = itemsTa.value
          .split(/[\n,]/)
          .map((x) => x.trim().replaceAll("|", "/").replaceAll("]", ""))
          .filter((x) => x !== "");
        markDirty();
        renderStage();
      });
      itemsField.appendChild(itemsLbl);
      itemsField.appendChild(itemsTa);
      secTb.appendChild(itemsField);

      const fitBtn = document.createElement("button");
      fitBtn.type = "button";
      fitBtn.className = "mini-btn";
      fitBtn.textContent = "버튼 수에 맞춰 영역 자동 맞춤";
      fitBtn.addEventListener("click", () => {
        autoFitToolbarSize(el);
        markDirty();
        renderStage();
        renderInspector();
      });
      secTb.appendChild(fitBtn);
      insp.appendChild(secTb);
    }

    // 2. 기준점(Anchor) & 피벗(Pivot)
    const secAnchor = document.createElement("div");
    secAnchor.className = "ui-insp-section";
    const apGrid = document.createElement("div");
    apGrid.className = "ui-ap-pair";

    const aBox = document.createElement("div");
    aBox.className = "ui-ap-box";
    const aLbl = document.createElement("div");
    aLbl.className = "ui-ap-title";
    aLbl.textContent = el.area ? "영역 기준점" : "화면 기준점";
    const aSub = document.createElement("div");
    aSub.className = "ui-ap-sub";
    aSub.textContent = ANCHOR_LABELS[el.anchor] || el.anchor;
    aBox.appendChild(aLbl);
    aBox.appendChild(
      makeAnchorPicker(el.anchor, (code) => {
        updateElementPreservingVisual(el, (target) => {
          target.anchor = code;
        });
      })
    );
    aBox.appendChild(aSub);

    const pBox = document.createElement("div");
    pBox.className = "ui-ap-box";
    const pLbl = document.createElement("div");
    pLbl.className = "ui-ap-title";
    pLbl.textContent = "요소 기준점";
    const pSub = document.createElement("div");
    pSub.className = "ui-ap-sub";
    pSub.textContent = ANCHOR_LABELS[el.pivot] || el.pivot;
    pBox.appendChild(pLbl);
    pBox.appendChild(
      makeAnchorPicker(el.pivot, (code) => {
        updateElementPreservingVisual(el, (target) => {
          target.pivot = code;
        });
      })
    );
    pBox.appendChild(pSub);

    apGrid.appendChild(aBox);
    apGrid.appendChild(pBox);
    secAnchor.appendChild(apGrid);
    insp.appendChild(secAnchor);

    // 3. 위치 / 크기 (px / %)
    const secGeom = document.createElement("div");
    secGeom.className = "ui-insp-section";
    const geomLbl = document.createElement("div");
    geomLbl.className = "ui-insp-head";
    geomLbl.textContent = "위치 및 크기 (720p 기준)";
    secGeom.appendChild(geomLbl);

    const geomGrid = document.createElement("div");
    geomGrid.className = "ui-geom-grid";

    const makeAxisField = (label, fieldKey, unitKey, minVal) => {
      const cell = document.createElement("div");
      cell.className = "ui-axis-cell";
      const lbl = document.createElement("span");
      lbl.className = "ui-axis-lbl";
      lbl.textContent = label;

      const inp = document.createElement("input");
      inp.type = "number";
      inp.step = el[unitKey] === "%" ? "0.5" : "1";
      if (minVal != null) inp.min = String(minVal);
      inp.className = "text-input ui-axis-input";
      inp.dataset.field = fieldKey;
      inp.value = String(_snap2(el[fieldKey]));
      inp.addEventListener("input", () => {
        const v = Number(inp.value);
        if (!Number.isFinite(v)) return;
        el[fieldKey] = minVal != null ? Math.max(minVal, _snap2(v)) : _snap2(v);
        markDirty();
        renderStage();
      });

      const unitBtn = document.createElement("button");
      unitBtn.type = "button";
      unitBtn.className = `ui-unit-btn${el[unitKey] === "%" ? " is-pct" : ""}`;
      unitBtn.textContent = el[unitKey];
      unitBtn.title = "px / % 단위 전환 (현재 위치 유지)";
      unitBtn.addEventListener("click", () => {
        updateElementPreservingVisual(el, (target) => {
          target[unitKey] = target[unitKey] === "%" ? "px" : "%";
        });
      });

      cell.appendChild(lbl);
      cell.appendChild(inp);
      cell.appendChild(unitBtn);
      return cell;
    };

    geomGrid.appendChild(makeAxisField("X", "x", "x_unit", null));
    geomGrid.appendChild(makeAxisField("Y", "y", "y_unit", null));
    geomGrid.appendChild(makeAxisField("W", "w", "w_unit", 1));
    geomGrid.appendChild(makeAxisField("H", "h", "h_unit", 1));
    secGeom.appendChild(geomGrid);
    insp.appendChild(secGeom);

    // 4. 해상도 변경 대응 (scale_mode)
    const secScale = document.createElement("div");
    secScale.className = "ui-insp-section";
    const scLbl = document.createElement("div");
    scLbl.className = "ui-insp-head";
    scLbl.textContent = "해상도 변화 시 크기/오프셋";
    secScale.appendChild(scLbl);

    const seg = document.createElement("div");
    seg.className = "ui-scale-seg";
    for (const mode of ArchFormat.UI_SCALE_MODES) {
      const info = SCALE_MODE_INFO[mode];
      const b = document.createElement("button");
      b.type = "button";
      b.className = `ui-scale-btn${el.scale_mode === mode ? " active" : ""}`;
      b.textContent = info.label;
      b.addEventListener("click", () => {
        el.scale_mode = mode;
        markDirty();
        renderStage();
        renderLayers();
        renderInspector();
      });
      seg.appendChild(b);
    }
    secScale.appendChild(seg);

    const scHint = document.createElement("div");
    scHint.className = "ui-scale-hint";
    scHint.textContent = (SCALE_MODE_INFO[el.scale_mode] || SCALE_MODE_INFO.scale).hint;
    secScale.appendChild(scHint);
    insp.appendChild(secScale);

    // 5. 설명 + 복제/삭제
    const secDesc = document.createElement("div");
    secDesc.className = "ui-insp-section";
    const descLbl = document.createElement("label");
    descLbl.className = "ui-insp-head";
    descLbl.textContent = "AI 전달용 요소 설명 / 동작";
    const descTa = document.createElement("textarea");
    descTa.className = "text-input ui-insp-desc";
    descTa.rows = 3;
    descTa.placeholder = "예: 클릭 시 선택한 모드에 따라 우측 패널 탭을 전환";
    descTa.value = el.desc || "";
    descTa.addEventListener("input", () => {
      el.desc = descTa.value;
      markDirty();
      renderStage();
    });
    secDesc.appendChild(descLbl);
    secDesc.appendChild(descTa);

    const actRow = document.createElement("div");
    actRow.className = "ui-insp-actions";
    const dupBtn = document.createElement("button");
    dupBtn.type = "button";
    dupBtn.className = "mini-btn";
    dupBtn.textContent = "요소 복제";
    dupBtn.addEventListener("click", () => duplicateElement(el.id));

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "mini-btn ui-btn-danger";
    delBtn.textContent = "요소 삭제";
    delBtn.addEventListener("click", () => removeElement(el.id));

    actRow.appendChild(dupBtn);
    actRow.appendChild(delBtn);
    secDesc.appendChild(actRow);
    insp.appendChild(secDesc);
  }

  function renderAll() {
    renderAreasSidebar();
    renderLayers();
    renderStage();
    renderInspector();
  }

  function open(node, callbacks) {
    if (!ensureDom() || !node) return;
    editor.nodeId = node.id;
    editor.callbacks = callbacks || {};
    editor.draft = cloneDraft(node);
    editor.dirty = false;
    editor.previewPresetId = "720p";
    editor.selectedAreaId = null;
    editor.selectedElId =
      editor.draft.ui_screen.elements.length > 0 ? editor.draft.ui_screen.elements[0].id : null;

    const dom = editor.dom;
    dom.title.textContent = editor.draft.name || "UI 화면";
    const br = editor.draft.ui_screen.base_res;
    dom.baseBadge.textContent = `기준 ${br.w}×${br.h} (16:9)`;
    dom.previewSelect.value = "720p";
    dom.btnSnap.classList.toggle("active", editor.snapEnabled);
    dom.btnGuides.classList.toggle("active", editor.showGuides);

    dom.nodeName.value = editor.draft.name;
    dom.nodeDesc.value = editor.draft.desc;

    dom.inBox.innerHTML = "";
    dom.outBox.innerHTML = "";
    if (editor.callbacks.addPortRow) {
      for (const p of editor.draft.ins) {
        editor.callbacks.addPortRow(dom.inBox, p.uid, p.name, p.desc, false, onPortsChanged);
      }
      for (const p of editor.draft.outs) {
        editor.callbacks.addPortRow(dom.outBox, p.uid, p.name, p.desc, false, onPortsChanged);
      }
    }
    dom.portsDetails.open = false;
    updatePortsSummary();

    if (dom.appRoot) {
      dom.appRoot.classList.add("hidden");
    }
    dom.view.classList.remove("hidden");
    editor.isOpen = true;
    requestAnimationFrame(() => {
      fitStage();
      renderAll();
    });
  }

  function closeInternal() {
    if (!editor.bound) return;
    const ae = document.activeElement;
    if (ae && editor.dom.view.contains(ae) && typeof ae.blur === "function") {
      ae.blur();
    }
    editor.dom.view.classList.add("hidden");
    if (editor.dom.appRoot) {
      editor.dom.appRoot.classList.remove("hidden");
    }
    editor.isOpen = false;
    editor.dragState = null;
    editor.panState = null;
    editor.spaceHeld = false;
    editor.draft = null;
    editor.dirty = false;
    editor.selectedElId = null;
    editor.selectedAreaId = null;
    editor.nodeId = -1;
    requestAnimationFrame(() => {
      globalScope.dispatchEvent(new Event("resize"));
    });
  }

  function requestClose() {
    if (editor.dirty && !globalScope.confirm("수정 중인 UI 화면을 저장하지 않고 보드로 돌아갈까요?")) {
      return;
    }
    closeInternal();
  }

  function applyAndClose() {
    if (!editor.draft) {
      closeInternal();
      return;
    }
    const dom = editor.dom;
    const readPorts = editor.callbacks && editor.callbacks.readPortRows;
    const newIns = readPorts ? readPorts(dom.inBox) : editor.draft.ins;
    const newOuts = readPorts ? readPorts(dom.outBox) : editor.draft.outs;
    const payload = {
      nodeId: editor.nodeId,
      name: dom.nodeName.value,
      desc: dom.nodeDesc.value,
      ins: newIns,
      outs: newOuts,
      ui_screen: editor.draft.ui_screen,
    };
    const cb = editor.callbacks && editor.callbacks.onApply;
    closeInternal();
    if (cb) {
      cb(payload);
    }
  }

  function handleKeyDown(ev) {
    if (!editor.isOpen) return false;
    const activeTag = document.activeElement ? document.activeElement.tagName : "";
    const inField = activeTag === "INPUT" || activeTag === "TEXTAREA" || activeTag === "SELECT";
    const mod = ev.ctrlKey || ev.metaKey;

    if (ev.code === "Space" && !inField) {
      ev.preventDefault();
      editor.spaceHeld = true;
      if (editor.dom.stageViewport) {
        editor.dom.stageViewport.classList.add("space-pan");
      }
      return true;
    }

    if (ev.key === "Escape") {
      ev.preventDefault();
      if ((editor.selectedElId || editor.selectedAreaId) && !inField) {
        editor.selectedElId = null;
        editor.selectedAreaId = null;
        renderAreasSidebar();
        renderLayers();
        renderStage();
        renderInspector();
      } else {
        requestClose();
      }
      return true;
    }

    if (mod && ev.key === "Enter") {
      ev.preventDefault();
      applyAndClose();
      return true;
    }

    if (inField) return true;

    if (ev.key === "0" && mod) {
      ev.preventDefault();
      fitStage();
      return true;
    }

    const sel = getSelectedElement();
    if (!sel) return true;

    if (ev.key === "Delete" || ev.key === "Backspace") {
      ev.preventDefault();
      removeElement(sel.id);
      return true;
    }

    if (mod && ev.key.toLowerCase() === "d") {
      ev.preventDefault();
      duplicateElement(sel.id);
      return true;
    }

    const step = ev.shiftKey ? 8 : 1;
    let dx = 0;
    let dy = 0;
    if (ev.key === "ArrowLeft") dx = -step;
    if (ev.key === "ArrowRight") dx = step;
    if (ev.key === "ArrowUp") dy = -step;
    if (ev.key === "ArrowDown") dy = step;
    if (dx !== 0 || dy !== 0) {
      ev.preventDefault();
      const br = editor.draft.ui_screen.base_res;
      const res = getPreviewRes();
      const areaLayout = computeAreaLayout(editor.draft.ui_screen.areas, br, res);
      const cRect = getContainerRectForEl(sel, br, res, areaLayout);
      const r = computeElementRect(sel, br, res, cRect);
      r.left += dx;
      r.top += dy;
      const coords = rectToElementCoords(r, sel, br, res, cRect);
      sel.x = coords.x;
      sel.y = coords.y;
      markDirty();
      renderStage();
      renderInspectorValuesOnly();
      return true;
    }

    return true;
  }

  const UIEditor = {
    PREVIEW_PRESETS: PREVIEW_PRESETS,
    TYPE_META: TYPE_META,
    AREA_ROLE_LABELS: AREA_ROLE_LABELS,
    SCALE_MODE_INFO: SCALE_MODE_INFO,
    ANCHOR_LABELS: ANCHOR_LABELS,
    anchorToNorm: anchorToNorm,
    computeAreaLayout: computeAreaLayout,
    computeElementRect: computeElementRect,
    rectToElementCoords: rectToElementCoords,
    computeToolbarMetrics: computeToolbarMetrics,
    renderMiniPreview: renderMiniPreview,
    open: open,
    close: requestClose,
    isOpen: function () {
      return editor.isOpen;
    },
    handleKeyDown: handleKeyDown,
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = UIEditor;
  }
  if (globalScope) {
    globalScope.UIEditor = UIEditor;
  }
})(typeof window !== "undefined" ? window : globalThis);
