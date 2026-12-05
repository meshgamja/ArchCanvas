(function (globalScope) {
  "use strict";

  const CUT = "----- ✂ 절취선 · 이 아래는 GUI 전용 (AI에게 보여주지 마세요) -----";
  const HEADER = "# Archboard v1";
  const LEGEND =
    "> 노드 = 클래스. [chain] = 순차 공정 연쇄노드(stages = 단계별 사용 UI·조작·설명, 인접 단계 간 -> 올린다 / <- 내린다 전환). [ui] = 16:9 모의 화면 노드(screen = 기준 해상도, areas = 화면 분할 영역 트리, elements = anchor/pivot/pos/size/scale_mode 기반 UI 요소 및 정사각 toolbar 배치). [group] = 노드 뒤에 깔리는 시각적 소속 구역(포트 없음, members = 구역 안의 소속 노드). in = 받는 소통, out = 내보내는 소통. 연결은 보내는노드.출력 -> 받는노드.입력 으로 표현한다.";

  const GROUP_COLORS = ["blue", "teal", "emerald", "purple", "amber", "rose", "slate"];
  const UI_ANCHORS = ["tl", "tc", "tr", "ml", "mc", "mr", "bl", "bc", "br"];
  const UI_ELEMENT_TYPES = ["panel", "button", "toolbar", "text", "input", "image", "list"];
  const UI_SCALE_MODES = ["scale", "fixed", "stretch"];
  const UI_ELEMENT_COLORS = ["slate", "blue", "emerald", "amber", "purple", "rose"];
  const UI_AREA_ROLES = ["viewport", "inspector", "outliner", "toolbar", "timeline", "console", "custom"];

  /**
   * Normalize a group zone color name against the preset palette.
   */
  function normalizeGroupColor(c) {
    const s = String(c == null ? "" : c).trim().toLowerCase();
    return GROUP_COLORS.includes(s) ? s : GROUP_COLORS[0];
  }

  /**
   * Normalize an optional 4-integer PIN array [n0, n1, n2, n3], or return null.
   */
  function normalizePin(pin) {
    if (!Array.isArray(pin) || pin.length !== 4) {
      return null;
    }
    const out = [];
    for (let i = 0; i < 4; i++) {
      const raw = pin[i];
      if (raw === null || raw === undefined || typeof raw === "boolean" || String(raw).trim() === "") {
        return null;
      }
      const num = Number(raw);
      if (!Number.isInteger(num)) {
        return null;
      }
      out.push(num);
    }
    return out;
  }

  /**
   * Create a default 16:9 720p UI screen specification.
   */
  function makeDefaultUiScreen() {
    return {
      base_res: { w: 1280, h: 720 },
      areas: null,
      elements: [],
    };
  }

  /**
   * Create a new root-level node object.
   */
  function makeNode(id, nm) {
    return {
      id: id,
      name: nm,
      desc: "",
      ins: [],
      outs: [],
      pos: { x: 0, y: 0 },
      is_chain: false,
      stages: [],
      transitions: [],
      ascii_format: "",
      is_ui: false,
      ui_screen: null,
    };
  }

  /**
   * Create a new visual group zone object.
   */
  function makeGroup(id, nm, color) {
    return {
      id: id,
      name: nm,
      desc: "",
      color: normalizeGroupColor(color),
      pos: { x: 0, y: 0 },
      size: { w: 460, h: 300 },
    };
  }

  /**
   * Remove format-breaking characters from a node or group name.
   */
  function clean(s) {
    let r = String(s == null ? "" : s)
      .replaceAll(".", "_")
      .replaceAll(",", "_")
      .replaceAll("/", "_")
      .replaceAll("\n", " ")
      .replaceAll("\r", " ")
      .replaceAll("->", "-")
      .trim();
    if (r.startsWith("@")) {
      r = "_" + r.slice(1);
    }
    return r;
  }

  /**
   * Sanitize a port name.
   */
  function cleanPort(s) {
    return clean(s).replaceAll(":", "_");
  }

  /**
   * Sanitize a description string.
   */
  function cleanDesc(s) {
    return String(s == null ? "" : s)
      .replaceAll("\n", " ")
      .replaceAll("\r", " ")
      .trim();
  }

  /**
   * Sanitize a chain stage title (single-line; allows dots and slashes).
   */
  function cleanStageName(s) {
    return String(s == null ? "" : s)
      .replaceAll("\r\n", " ")
      .replaceAll("\r", " ")
      .replaceAll("\n", " ")
      .trim();
  }

  /**
   * Sanitize multi-line prose while trimming each non-empty line for lossless round-trips.
   */
  function cleanMultiline(s) {
    if (s == null) {
      return "";
    }
    return String(s)
      .replaceAll("\r\n", "\n")
      .replaceAll("\r", "\n")
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line !== "")
      .join("\n");
  }

  /**
   * Normalize line endings in ASCII format blocks while preserving spaces and blank lines.
   */
  function cleanAscii(s) {
    if (s == null) {
      return "";
    }
    const normalized = String(s).replaceAll("\r\n", "\n").replaceAll("\r", "\n");
    return normalized.trim() === "" ? "" : normalized;
  }

  /**
   * Normalize a chain node's stages, transitions (length = max(0, stages - 1)), and ascii_format.
   */
  function normalizeChain(node) {
    if (!node || typeof node !== "object") {
      return node;
    }
    const rawStages = Array.isArray(node.stages) ? node.stages : [];
    const stages = [];
    for (let i = 0; i < rawStages.length; i++) {
      const st = rawStages[i] && typeof rawStages[i] === "object" ? rawStages[i] : {};
      const nm = cleanStageName(st.name);
      stages.push({
        name: nm !== "" ? nm : i + "단계",
        ui: cleanDesc(st.ui),
        ops: cleanMultiline(st.ops),
        desc: cleanMultiline(st.desc),
      });
    }
    const rawTrans = Array.isArray(node.transitions) ? node.transitions : [];
    const targetTrans = Math.max(0, stages.length - 1);
    const transitions = [];
    for (let i = 0; i < targetTrans; i++) {
      const tr = rawTrans[i] && typeof rawTrans[i] === "object" ? rawTrans[i] : {};
      transitions.push({
        up: cleanMultiline(tr.up),
        down: cleanMultiline(tr.down),
      });
    }
    node.stages = stages;
    node.transitions = transitions;
    node.ascii_format = cleanAscii(node.ascii_format);
    return node;
  }

  function _snap2(val) {
    return Math.round(val * 100) / 100;
  }

  function _pickEnum(val, list, fallback) {
    const s = String(val == null ? "" : val).trim().toLowerCase();
    return list.includes(s) ? s : fallback;
  }

  function _numOr(val, fallback) {
    const n = Number(val);
    return Number.isFinite(n) ? n : fallback;
  }

  function _normalizeUiItems(rawItems, type) {
    const list = Array.isArray(rawItems) ? rawItems : [];
    const res = [];
    for (const item of list) {
      const s = cleanStageName(item).replaceAll("|", "/").replaceAll(",", "/").replaceAll("]", "");
      if (s !== "") {
        res.push(s);
      }
    }
    if (type === "toolbar" && res.length === 0) {
      return ["1", "2", "3", "4"];
    }
    return res;
  }

  /**
   * Normalize a Blender-style binary split area tree for a [ui] node.
   */
  function normalizeUiAreaTree(node, counter) {
    const ctr = counter || [1];
    if (!node || typeof node !== "object") {
      return null;
    }
    if (node.kind === "split") {
      const id =
        typeof node.id === "string" && node.id.trim() !== ""
          ? node.id.trim()
          : "area_" + ctr[0]++;
      const dir = String(node.dir || "h").toLowerCase() === "v" ? "v" : "h";
      const ratio = Math.min(0.95, Math.max(0.05, _numOr(node.ratio, 0.5)));
      const sizeMode =
        node.size_mode === "fixed_a" || node.size_mode === "fixed_b"
          ? node.size_mode
          : "ratio";
      const fixedPx = Math.max(40, Math.round(_numOr(node.fixed_px, 240)));
      const a = normalizeUiAreaTree(node.a, ctr) || {
        kind: "leaf",
        id: "area_" + ctr[0]++,
        name: "Area_" + ctr[0],
        role: "custom",
        color: "slate",
        desc: "",
      };
      const b = normalizeUiAreaTree(node.b, ctr) || {
        kind: "leaf",
        id: "area_" + ctr[0]++,
        name: "Area_" + ctr[0],
        role: "custom",
        color: "blue",
        desc: "",
      };
      return {
        kind: "split",
        id: id,
        dir: dir,
        ratio: Math.round(ratio * 1000) / 1000,
        size_mode: sizeMode,
        fixed_px: fixedPx,
        a: a,
        b: b,
      };
    }
    const id =
      typeof node.id === "string" && node.id.trim() !== ""
        ? node.id.trim()
        : "area_" + ctr[0]++;
    const nm = cleanStageName(node.name).replaceAll("|", "/").replaceAll('"', "'");
    return {
      kind: "leaf",
      id: id,
      name: nm !== "" ? nm : "Area_" + ctr[0],
      role: _pickEnum(node.role, UI_AREA_ROLES, "custom"),
      color: _pickEnum(node.color, UI_ELEMENT_COLORS, "slate"),
      desc: cleanDesc(node.desc).replaceAll("|", "/"),
    };
  }

  /**
   * Normalize a single UI element definition inside a [ui] node.
   */
  function normalizeUiElement(el, idx) {
    const src = el && typeof el === "object" ? el : {};
    const type = _pickEnum(src.type, UI_ELEMENT_TYPES, "panel");
    const anchor = _pickEnum(src.anchor, UI_ANCHORS, "tl");
    const pivot = _pickEnum(src.pivot, UI_ANCHORS, anchor);
    const name = cleanStageName(src.name).replaceAll("|", "/");
    const area = cleanStageName(src.area).replaceAll("|", "/").replaceAll('"', "'");
    const fallbackUnitPos = src.pos_unit === "%" ? "%" : "px";
    const fallbackUnitSize = src.size_unit === "%" ? "%" : "px";
    const xUnit = src.x_unit === "%" || (src.x_unit == null && fallbackUnitPos === "%") ? "%" : "px";
    const yUnit = src.y_unit === "%" || (src.y_unit == null && fallbackUnitPos === "%") ? "%" : "px";
    const wUnit = src.w_unit === "%" || (src.w_unit == null && fallbackUnitSize === "%") ? "%" : "px";
    const hUnit = src.h_unit === "%" || (src.h_unit == null && fallbackUnitSize === "%") ? "%" : "px";
    const btnSize = Math.min(160, Math.max(16, Math.round(_numOr(src.btn_size, 40))));
    const btnGap = Math.min(64, Math.max(0, Math.round(_numOr(src.btn_gap, 6))));
    const btnDir = String(src.btn_dir || "v").toLowerCase() === "h" ? "h" : "v";
    return {
      id: typeof src.id === "string" && src.id.trim() !== "" ? src.id.trim() : "el_" + (idx + 1),
      name: name !== "" ? name : "Element_" + (idx + 1),
      type: type,
      area: area,
      anchor: anchor,
      pivot: pivot,
      x: _snap2(_numOr(src.x, 0)),
      y: _snap2(_numOr(src.y, 0)),
      x_unit: xUnit,
      y_unit: yUnit,
      w: _snap2(Math.max(1, _numOr(src.w, 200))),
      h: _snap2(Math.max(1, _numOr(src.h, 100))),
      w_unit: wUnit,
      h_unit: hUnit,
      scale_mode: _pickEnum(src.scale_mode, UI_SCALE_MODES, "scale"),
      color: _pickEnum(src.color, UI_ELEMENT_COLORS, "blue"),
      btn_size: btnSize,
      btn_gap: btnGap,
      btn_dir: btnDir,
      items: _normalizeUiItems(src.items, type),
      desc: cleanDesc(src.desc).replaceAll("|", "/"),
    };
  }

  /**
   * Normalize a [ui] node's screen specification (base_res + areas + elements).
   */
  function normalizeUiScreen(node) {
    if (!node || typeof node !== "object") {
      return node;
    }
    const raw = node.ui_screen && typeof node.ui_screen === "object" ? node.ui_screen : {};
    const rawRes = raw.base_res && typeof raw.base_res === "object" ? raw.base_res : {};
    const bw = Math.max(320, Math.round(Number(rawRes.w) || 1280));
    const bh = Math.max(180, Math.round(Number(rawRes.h) || 720));
    const areas = raw.areas ? normalizeUiAreaTree(raw.areas, [1]) : null;
    const rawEls = Array.isArray(raw.elements) ? raw.elements : [];
    const elements = [];
    for (let i = 0; i < rawEls.length; i++) {
      elements.push(normalizeUiElement(rawEls[i], i));
    }
    node.ui_screen = {
      base_res: { w: bw, h: bh },
      areas: areas,
      elements: elements,
    };
    return node;
  }

  /**
   * Sanitize a slash-separated path (used for migrating legacy nested group paths).
   */
  function cleanPath(s) {
    const res = [];
    for (const p of String(s == null ? "" : s).split("/")) {
      const c = clean(p);
      if (c !== "") {
        res.push(c);
      }
    }
    return res.join("/");
  }

  /**
   * Estimate or look up a node's rendered dimensions on the canvas.
   */
  function estimateNodeSize(n, nodeSizes) {
    if (n && nodeSizes && Object.prototype.hasOwnProperty.call(nodeSizes, n.id)) {
      const s = nodeSizes[n.id];
      if (s && s.w > 0 && s.h > 0) {
        return { w: Number(s.w), h: Number(s.h) };
      }
    }
    if (n && n.is_chain) {
      const cnt = Array.isArray(n.stages) && n.stages.length > 0 ? n.stages.length : 2;
      return {
        w: Math.max(360, Math.min(960, cnt * 170 + 44)),
        h: 200,
      };
    }
    if (n && n.is_ui) {
      return { w: 300, h: 250 };
    }
    return { w: 280, h: 130 };
  }

  /**
   * Return true if the node's center point lies inside the visual group zone rectangle.
   */
  function isNodeInGroup(n, g, nodeSizes) {
    if (!n || !g || !n.pos || !g.pos || !g.size) {
      return false;
    }
    const sz = estimateNodeSize(n, nodeSizes);
    const cx = n.pos.x + sz.w * 0.5;
    const cy = n.pos.y + sz.h * 0.5;
    return (
      cx >= g.pos.x &&
      cx <= g.pos.x + g.size.w &&
      cy >= g.pos.y &&
      cy <= g.pos.y + g.size.h
    );
  }

  /**
   * Return all nodes whose centers lie inside the given visual group zone.
   */
  function getGroupMembers(g, nodes, nodeSizes) {
    if (!g || !Array.isArray(nodes)) {
      return [];
    }
    return nodes.filter((n) => isNodeInGroup(n, g, nodeSizes));
  }

  /**
   * Find a port index by its numeric uid.
   */
  function findPort(ports, uid) {
    for (let i = 0; i < ports.length; i++) {
      if (ports[i].uid === uid) {
        return i;
      }
    }
    return -1;
  }

  /**
   * Find a port index by its name.
   */
  function findPortByName(ports, nm) {
    for (let i = 0; i < ports.length; i++) {
      if (ports[i].name === nm) {
        return i;
      }
    }
    return -1;
  }

  function _portLines(out, label, ports) {
    out.push(label + ":");
    for (const p of ports) {
      out.push("  - " + p.name + (p.desc !== "" ? ": " + p.desc : ""));
    }
  }

  function _fenceFor(text) {
    let len = 3;
    const lines = String(text || "").split("\n");
    while (true) {
      const fence = "`".repeat(len);
      if (!lines.some((ln) => ln.trimStart().startsWith(fence))) {
        return fence;
      }
      len += 1;
    }
  }

  function _emitIndentedField(out, indent, key, value) {
    const cleaned = cleanMultiline(value);
    if (cleaned === "") {
      return;
    }
    const lines = cleaned.split("\n");
    const pad = " ".repeat(indent);
    const contPad = " ".repeat(indent + 2);
    out.push(pad + key + ": " + lines[0]);
    for (let i = 1; i < lines.length; i++) {
      out.push(contPad + lines[i]);
    }
  }

  function _connLines(out, edges, byId) {
    for (const e of edges) {
      const na = byId[e.a];
      const nb = byId[e.b];
      if (!na || !nb) {
        continue;
      }
      const i = findPort(na.outs, e.ap);
      const j = findPort(nb.ins, e.bp);
      if (i < 0 || j < 0) {
        continue;
      }
      out.push(na.name + "." + na.outs[i].name + " -> " + nb.name + "." + nb.ins[j].name);
    }
  }

  function _emitAreaTree(out, node, depth) {
    if (!node || typeof node !== "object") {
      return;
    }
    const pad = " ".repeat(depth * 2);
    if (node.kind === "split") {
      const pct = _snap2((Number(node.ratio) || 0.5) * 100);
      let line = pad + "- split " + (node.dir === "v" ? "v" : "h") + " " + pct + "%";
      if (node.size_mode === "fixed_a") {
        line += " fixed_a=" + Math.round(node.fixed_px || 240) + "px";
      } else if (node.size_mode === "fixed_b") {
        line += " fixed_b=" + Math.round(node.fixed_px || 240) + "px";
      }
      out.push(line);
      _emitAreaTree(out, node.a, depth + 1);
      _emitAreaTree(out, node.b, depth + 1);
    } else {
      let line = pad + "- " + node.name + " [" + node.role + "] color=" + node.color;
      if (node.desc !== "") {
        line += " | " + node.desc.replaceAll("|", "/");
      }
      out.push(line);
    }
  }

  /**
   * Serialize only the AI-facing structure (above the cut line).
   */
  function serializeTop(nodes, edges, groups, nodeSizes) {
    const byId = {};
    for (const n of nodes) {
      byId[n.id] = n;
    }
    const grpList = Array.isArray(groups) ? groups : [];
    const out = [HEADER, LEGEND, ""];

    for (const n of nodes) {
      if (n.is_chain) {
        normalizeChain(n);
      }
      if (n.is_ui) {
        normalizeUiScreen(n);
      }
      const tag = n.is_chain ? " [chain]" : n.is_ui ? " [ui]" : "";
      out.push("## " + n.name + tag);
      if (n.desc !== "") {
        out.push("desc: " + n.desc);
      }
      _portLines(out, "in", n.ins);
      _portLines(out, "out", n.outs);
      if (n.is_chain) {
        if (n.ascii_format !== "") {
          const fence = _fenceFor(n.ascii_format);
          out.push("format:");
          out.push(fence + "ascii");
          for (const ln of n.ascii_format.split("\n")) {
            out.push(ln);
          }
          out.push(fence);
        }
        if (n.stages.length > 0) {
          out.push("stages:");
          for (let i = 0; i < n.stages.length; i++) {
            const st = n.stages[i];
            out.push("  [" + i + "] " + st.name);
            if (st.ui !== "") {
              out.push("    ui: " + cleanDesc(st.ui));
            }
            if (st.ops !== "") {
              _emitIndentedField(out, 4, "ops", st.ops);
            }
            if (st.desc !== "") {
              _emitIndentedField(out, 4, "desc", st.desc);
            }
            if (i < n.stages.length - 1) {
              const tr = n.transitions[i];
              if (tr.up !== "") {
                _emitIndentedField(out, 2, "-> 올린다 (" + i + " -> " + (i + 1) + ")", tr.up);
              }
              if (tr.down !== "") {
                _emitIndentedField(out, 2, "<- 내린다 (" + (i + 1) + " -> " + i + ")", tr.down);
              }
            }
          }
        }
      } else if (n.is_ui && n.ui_screen) {
        const sc = n.ui_screen;
        const br = sc.base_res;
        const ratioTag = Math.abs(br.w / br.h - 16 / 9) < 0.01 ? " (16:9)" : "";
        out.push("screen: " + br.w + "x" + br.h + ratioTag);
        if (sc.areas) {
          out.push("areas:");
          _emitAreaTree(out, sc.areas, 1);
        }
        if (sc.elements.length > 0) {
          out.push("elements:");
          for (const el of sc.elements) {
            const areaPart =
              el.area && el.area !== ""
                ? /\s/.test(el.area)
                  ? ' area="' + el.area.replaceAll('"', "'") + '"'
                  : " area=" + el.area
                : "";
            const toolbarPart =
              el.type === "toolbar"
                ? " btn=" +
                  el.btn_size +
                  "px gap=" +
                  el.btn_gap +
                  "px dir=" +
                  el.btn_dir +
                  " items=[" +
                  el.items.join(",") +
                  "]"
                : "";
            let line =
              "  - " +
              el.name +
              " [" +
              el.type +
              "]" +
              areaPart +
              " anchor=" +
              el.anchor +
              " pivot=" +
              el.pivot +
              " pos=(" +
              _snap2(el.x) +
              el.x_unit +
              ", " +
              _snap2(el.y) +
              el.y_unit +
              ")" +
              " size=(" +
              _snap2(el.w) +
              el.w_unit +
              ", " +
              _snap2(el.h) +
              el.h_unit +
              ")" +
              " scale=" +
              el.scale_mode +
              " color=" +
              el.color +
              toolbarPart;
            if (el.desc !== "") {
              line += " | " + el.desc.replaceAll("|", "/");
            }
            out.push(line);
          }
        }
      }
      out.push("");
    }

    if (grpList.length > 0) {
      out.push("# groups");
      for (const g of grpList) {
        out.push("## " + g.name + " [group]");
        if (g.desc !== "") {
          out.push("desc: " + g.desc);
        }
        out.push("members:");
        const members = getGroupMembers(g, nodes, nodeSizes);
        for (const m of members) {
          out.push("  - " + m.name);
        }
        out.push("");
      }
    }

    out.push("# connections");
    _connLines(out, edges, byId);
    return out.join("\n");
  }

  /**
   * Serialize structure plus GUI layout JSON below the cut line.
   */
  function serializeFull(nodes, edges, groups, view, nodeSizes, meta) {
    const grpList = Array.isArray(groups) ? groups : [];
    let vwObj = view;
    if (!Array.isArray(groups) && groups && typeof groups === "object") {
      vwObj = groups[""] || groups["0"] || groups;
    }

    const layNodes = {};
    for (const n of nodes) {
      layNodes[n.name] = [Math.round(n.pos.x), Math.round(n.pos.y)];
    }
    const layGroups = {};
    for (const g of grpList) {
      layGroups[g.name] = {
        pos: [Math.round(g.pos.x), Math.round(g.pos.y)],
        size: [Math.round(g.size.w), Math.round(g.size.h)],
        color: normalizeGroupColor(g.color),
      };
    }
    const vw = {};
    if (vwObj && typeof vwObj === "object" && vwObj.scroll) {
      vw[""] = {
        scroll: [Math.round(vwObj.scroll.x), Math.round(vwObj.scroll.y)],
        zoom: _snap2(vwObj.zoom),
      };
    }
    const layout = { nodes: layNodes, groups: layGroups, views: vw };
    const normPin = meta && meta.pin ? normalizePin(meta.pin) : null;
    if (normPin) {
      layout.pin = normPin;
    }
    return serializeTop(nodes, edges, grpList, nodeSizes) + "\n\n" + CUT + "\n" + JSON.stringify(layout);
  }

  function _addPort(list, nm, desc, uidCounter) {
    const i = findPortByName(list, nm);
    if (i >= 0) {
      return i;
    }
    list.push({ uid: uidCounter[0], name: nm, desc: desc });
    uidCounter[0] += 1;
    return list.length - 1;
  }

  function _clamp(val, min, max) {
    return Math.min(max, Math.max(min, val));
  }

  function _parseUiAreaLine(rawBody, areaCounter) {
    const splitM = /^split\s+(h|v)\s+(\d+(?:\.\d+)?)%(?:\s+(.*))?$/i.exec(rawBody.trim());
    if (splitM) {
      const dir = splitM[1].toLowerCase() === "v" ? "v" : "h";
      const ratio = _clamp((Number(splitM[2]) || 50) / 100, 0.05, 0.95);
      const tail = splitM[3] || "";
      const fixM = /(fixed_a|fixed_b)\s*=\s*(\d+(?:\.\d+)?)(?:px)?/i.exec(tail);
      const id = "area_" + areaCounter[0]++;
      return {
        kind: "split",
        id: id,
        dir: dir,
        ratio: Math.round(ratio * 1000) / 1000,
        size_mode: fixM ? fixM[1].toLowerCase() : "ratio",
        fixed_px: fixM ? Math.max(40, Math.round(Number(fixM[2]) || 240)) : 240,
        a: null,
        b: null,
      };
    }

    const pipeIdx = rawBody.indexOf("|");
    const head = (pipeIdx >= 0 ? rawBody.slice(0, pipeIdx) : rawBody).trim();
    const desc = pipeIdx >= 0 ? cleanDesc(rawBody.slice(pipeIdx + 1)).replaceAll("|", "/") : "";
    const colorM = /(?:^|\s)color=([a-z_-]+)/i.exec(head);
    const attrMatch = /(?:^|\s)color\s*=/.exec(head);
    const prefix = attrMatch ? head.slice(0, attrMatch.index).trim() : head;
    const roleMatch = /^(.*?)\s*\[([a-z0-9_-]+)\]\s*$/i.exec(prefix);
    const name = roleMatch ? roleMatch[1].trim() : prefix.trim();
    const role = roleMatch ? roleMatch[2].toLowerCase() : "custom";
    const id = "area_" + areaCounter[0]++;
    return {
      kind: "leaf",
      id: id,
      name: name !== "" ? name : "Area_" + areaCounter[0],
      role: _pickEnum(role, UI_AREA_ROLES, "custom"),
      color: _pickEnum(colorM ? colorM[1] : "slate", UI_ELEMENT_COLORS, "slate"),
      desc: desc,
    };
  }

  function _parseUiElementLine(rawBody, idx) {
    const pipeIdx = rawBody.indexOf("|");
    const head = (pipeIdx >= 0 ? rawBody.slice(0, pipeIdx) : rawBody).trim();
    const desc = pipeIdx >= 0 ? cleanDesc(rawBody.slice(pipeIdx + 1)).replaceAll("|", "/") : "";

    const attrMatch = /(?:^|\s)(?:area|anchor|pivot|pos|size|scale|color|btn|gap|dir|items)\s*=/.exec(head);
    const prefix = attrMatch ? head.slice(0, attrMatch.index).trim() : head;
    const typeMatch = /^(.*?)\s*\[([a-z0-9_-]+)\]\s*$/i.exec(prefix);
    const name = typeMatch ? typeMatch[1].trim() : prefix.trim();
    const type = typeMatch ? typeMatch[2].toLowerCase() : "panel";

    const areaM = /(?:^|\s)area=(?:"([^"]*)"|([^\s|]+))/i.exec(head);
    const anchorM = /(?:^|\s)anchor=([a-z]+)/i.exec(head);
    const pivotM = /(?:^|\s)pivot=([a-z]+)/i.exec(head);
    const posM = /(?:^|\s)pos=\(\s*([-+]?\d+(?:\.\d+)?)\s*(px|%)?\s*,\s*([-+]?\d+(?:\.\d+)?)\s*(px|%)?\s*\)/i.exec(head);
    const sizeM = /(?:^|\s)size=\(\s*([-+]?\d+(?:\.\d+)?)\s*(px|%)?\s*,\s*([-+]?\d+(?:\.\d+)?)\s*(px|%)?\s*\)/i.exec(head);
    const scaleM = /(?:^|\s)scale=([a-z_-]+)/i.exec(head);
    const colorM = /(?:^|\s)color=([a-z_-]+)/i.exec(head);
    const btnM = /(?:^|\s)btn=(\d+(?:\.\d+)?)(?:px)?/i.exec(head);
    const gapM = /(?:^|\s)gap=(\d+(?:\.\d+)?)(?:px)?/i.exec(head);
    const dirM = /(?:^|\s)dir=(h|v)/i.exec(head);
    const itemsM = /(?:^|\s)items=\[([^\]]*)\]/i.exec(head);

    const anchor = anchorM ? anchorM[1] : "tl";
    const pivot = pivotM ? pivotM[1] : anchor;
    const parsedItems = itemsM
      ? itemsM[1]
          .split(",")
          .map((x) => x.trim())
          .filter((x) => x !== "")
      : [];

    return normalizeUiElement(
      {
        id: "el_" + (idx + 1),
        name: name,
        type: type,
        area: areaM ? (areaM[1] != null ? areaM[1] : areaM[2]) : "",
        anchor: anchor,
        pivot: pivot,
        x: posM ? Number(posM[1]) : 0,
        y: posM ? Number(posM[3]) : 0,
        x_unit: posM && posM[2] === "%" ? "%" : "px",
        y_unit: posM && posM[4] === "%" ? "%" : "px",
        w: sizeM ? Number(sizeM[1]) : 200,
        h: sizeM ? Number(sizeM[3]) : 100,
        w_unit: sizeM && sizeM[2] === "%" ? "%" : "px",
        h_unit: sizeM && sizeM[4] === "%" ? "%" : "px",
        scale_mode: scaleM ? scaleM[1] : "scale",
        color: colorM ? colorM[1] : "blue",
        btn_size: btnM ? Number(btnM[1]) : 40,
        btn_gap: gapM ? Number(gapM[1]) : 6,
        btn_dir: dirM ? dirM[1].toLowerCase() : "v",
        items: parsedItems,
        desc: desc,
      },
      idx
    );
  }

  /**
   * Parse Archboard text (top-only or full with cut line + JSON layout).
   * Supports visual group zones (# groups) and migrates legacy nested [group] syntax to root + zones.
   */
  function parse(text) {
    const linesAll = String(text == null ? "" : text)
      .replaceAll("\r\n", "\n")
      .split("\n");
    let cutIdx = -1;
    let scanFenceLen = 0;
    for (let i = 0; i < linesAll.length; i++) {
      const trimmed = linesAll[i].trim();
      if (scanFenceLen > 0) {
        const closeMatch = /^(`+)\s*$/.exec(trimmed);
        if (closeMatch && closeMatch[1].length >= scanFenceLen) {
          scanFenceLen = 0;
        }
        continue;
      }
      const openMatch = /^(?:format:\s*)?(`{3,})([^`]*)$/.exec(trimmed);
      if (openMatch) {
        scanFenceLen = openMatch[1].length;
        continue;
      }
      if (linesAll[i].startsWith("-----") && linesAll[i].includes("✂")) {
        cutIdx = i;
        break;
      }
    }

    let topLines = linesAll;
    let layout = {};
    if (cutIdx >= 0) {
      topLines = linesAll.slice(0, cutIdx);
      const rawJson = linesAll.slice(cutIdx + 1).join("\n");
      try {
        const js = JSON.parse(rawJson);
        if (js && typeof js === "object" && !Array.isArray(js)) {
          layout = js;
        }
      } catch (_err) {
        layout = {};
      }
    }

    const uidCounter = [1];
    const warnings = [];
    const nodes = [];
    const byNodeName = {};
    const groups = [];
    const byGroupName = {};
    const legacyNodeMap = {};
    const legacyGroupPaths = new Set();
    const conns = [];

    let mode = "nodes"; // "nodes" | "legacy_group" | "groups" | "conn"
    let cur = null;
    let curGroup = null;
    let section = "";
    let scopePath = "";
    let inFormatBlock = false;
    let formatFenceLen = 0;
    let formatBuf = [];
    let stageCtx = null;
    let areaStack = [];
    const areaCounter = [1];

    function _getOrMakeGroup(rawName) {
      const nm = clean(rawName);
      if (nm === "") {
        return null;
      }
      if (Object.prototype.hasOwnProperty.call(byGroupName, nm)) {
        return byGroupName[nm];
      }
      const g = makeGroup(
        groups.length + 1,
        nm,
        GROUP_COLORS[groups.length % GROUP_COLORS.length]
      );
      g._members = [];
      g._memberSet = new Set();
      groups.push(g);
      byGroupName[nm] = g;
      return g;
    }

    function _addGroupMember(g, nodeName) {
      if (!g || !nodeName || g._memberSet.has(nodeName)) {
        return;
      }
      g._memberSet.add(nodeName);
      g._members.push(nodeName);
    }

    function _promoteNodeToGroup(name) {
      const existing = byNodeName[name];
      const g = _getOrMakeGroup(name);
      if (existing) {
        if (existing.desc && !g.desc) {
          g.desc = existing.desc;
        }
        const idx = nodes.indexOf(existing);
        if (idx >= 0) {
          nodes.splice(idx, 1);
        }
        delete byNodeName[name];
      }
      return g;
    }

    function _getOrMakeNode(rawName, legacyFullPath) {
      if (legacyFullPath && Object.prototype.hasOwnProperty.call(legacyNodeMap, legacyFullPath)) {
        return legacyNodeMap[legacyFullPath];
      }
      const nm = clean(rawName);
      if (nm === "") {
        return null;
      }
      if (!legacyFullPath && Object.prototype.hasOwnProperty.call(byNodeName, nm)) {
        return byNodeName[nm];
      }
      let finalName = nm;
      if (Object.prototype.hasOwnProperty.call(byNodeName, finalName)) {
        if (!legacyFullPath) {
          return byNodeName[finalName];
        }
        let k = 2;
        while (Object.prototype.hasOwnProperty.call(byNodeName, finalName + "_" + k)) {
          k += 1;
        }
        finalName = finalName + "_" + k;
      }
      const n = makeNode(nodes.length + 1, finalName);
      if (legacyFullPath) {
        n._legacyPath = legacyFullPath;
      }
      nodes.push(n);
      byNodeName[finalName] = n;
      if (legacyFullPath) {
        legacyNodeMap[legacyFullPath] = n;
      }
      return n;
    }

    function flushFormat() {
      if (cur !== null && formatBuf.length > 0) {
        cur.ascii_format = cleanAscii(formatBuf.join("\n"));
      }
      formatBuf = [];
      inFormatBlock = false;
      formatFenceLen = 0;
      if (section === "format_wait" || section === "format_indented") {
        section = "";
      }
    }

    function appendStageOrTrans(extraRaw, isUi) {
      if (!stageCtx || stageCtx.field === "" || cur === null) {
        return;
      }
      if (stageCtx.kind === "stage") {
        const st = cur.stages[stageCtx.stageIdx];
        if (!st) {
          return;
        }
        if (isUi) {
          const extra = cleanDesc(extraRaw);
          if (extra !== "") {
            st.ui = st.ui !== "" ? st.ui + " " + extra : extra;
          }
        } else {
          const extra = cleanMultiline(extraRaw);
          if (extra !== "") {
            st[stageCtx.field] = st[stageCtx.field] !== "" ? st[stageCtx.field] + "\n" + extra : extra;
          }
        }
      } else if (stageCtx.kind === "trans") {
        const tr = cur.transitions[stageCtx.transIdx];
        if (!tr) {
          return;
        }
        const extra = cleanMultiline(extraRaw);
        if (extra !== "") {
          tr[stageCtx.field] = tr[stageCtx.field] !== "" ? tr[stageCtx.field] + "\n" + extra : extra;
        }
      }
    }

    for (const raw of topLines) {
      if (inFormatBlock) {
        const closeMatch = /^(`+)\s*$/.exec(raw.trim());
        if (closeMatch && closeMatch[1].length >= formatFenceLen) {
          flushFormat();
        } else {
          formatBuf.push(raw);
        }
        continue;
      }

      const line = raw.trim();
      const indent = raw.length - raw.trimStart().length;

      if (section === "format_indented") {
        if (line === "") {
          formatBuf.push("");
          continue;
        }
        if (indent >= 2) {
          formatBuf.push(raw);
          continue;
        }
        while (formatBuf.length > 0 && formatBuf[formatBuf.length - 1].trim() === "") {
          formatBuf.pop();
        }
        flushFormat();
      }

      if (line === "" || (indent === 0 && line.startsWith(">"))) {
        continue;
      }

      if (section === "format_wait") {
        const fenceOpen = /^(`{3,})([^`]*)$/.exec(line);
        if (fenceOpen) {
          inFormatBlock = true;
          formatFenceLen = fenceOpen[1].length;
          formatBuf = [];
          section = "";
          continue;
        }
        if (indent >= 2 && !line.startsWith("#")) {
          section = "format_indented";
          formatBuf = [raw];
          continue;
        }
        section = "";
      }

      let hc = 0;
      while (hc < line.length && line[hc] === "#") {
        hc += 1;
      }
      const allowHeading = section !== "stages" || indent === 0;
      if (allowHeading && hc >= 2 && line.slice(hc, hc + 1) === " ") {
        flushFormat();
        section = "";
        stageCtx = null;
        let title = line.slice(hc + 1).trim();
        let isGroup = false;
        let isChain = false;
        let isUi = false;
        if (title.endsWith("[group]")) {
          isGroup = true;
          title = title.slice(0, title.length - 7).trim();
        } else if (title.endsWith("[chain]")) {
          isChain = true;
          title = title.slice(0, title.length - 7).trim();
        } else if (title.endsWith("[ui]")) {
          isUi = true;
          title = title.slice(0, title.length - 4).trim();
        }

        if (mode === "groups") {
          cur = null;
          curGroup = _getOrMakeGroup(title);
          continue;
        }

        const path = cleanPath(title);
        if (path === "") {
          cur = null;
          curGroup = null;
          mode = "nodes";
        } else if (isGroup) {
          // Legacy nested group header outside # groups -> migrate to visual group zone
          const parts = path.split("/");
          const topName = parts[0];
          legacyGroupPaths.add(path);
          curGroup = _promoteNodeToGroup(topName);
          cur = null;
          mode = "legacy_group";
        } else if (path.includes("/")) {
          // Legacy child node (e.g. ### Group/Child) -> flatten to root + add to top group
          mode = "nodes";
          const parts = path.split("/");
          const topName = parts[0];
          const leafName = parts[parts.length - 1];
          legacyGroupPaths.add(parts.slice(0, parts.length - 1).join("/"));
          const grp = _promoteNodeToGroup(topName);
          cur = _getOrMakeNode(leafName, path);
          if (cur) {
            if (isChain) {
              cur.is_chain = true;
            }
            if (isUi) {
              cur.is_ui = true;
            }
            _addGroupMember(grp, cur.name);
          }
          curGroup = null;
        } else {
          mode = "nodes";
          curGroup = null;
          cur = _getOrMakeNode(path, null);
          if (cur) {
            if (isChain) {
              cur.is_chain = true;
            }
            if (isUi) {
              cur.is_ui = true;
            }
          }
        }
      } else if (allowHeading && hc === 1 && line.slice(1, 2) === " ") {
        flushFormat();
        cur = null;
        curGroup = null;
        section = "";
        stageCtx = null;
        scopePath = "";
        let rest = line.slice(2).trim();
        const lower = rest.toLowerCase();
        if (lower.startsWith("groups")) {
          mode = "groups";
        } else if (lower.startsWith("connections")) {
          mode = "conn";
          rest = rest.slice(11).trim();
          if (rest.startsWith("in ") && !rest.includes("(root)")) {
            scopePath = cleanPath(rest.slice(3));
            if (scopePath !== "") {
              legacyGroupPaths.add(scopePath);
            }
          }
        } else {
          mode = "nodes";
        }
      } else if (mode === "conn" || (cur === null && curGroup === null && line.includes("->"))) {
        if (line.includes("->")) {
          conns.push([scopePath, line]);
        }
      } else if (mode === "groups" && curGroup !== null) {
        if (line.startsWith("desc:")) {
          section = "";
          curGroup.desc = cleanDesc(line.slice(5));
        } else if (line.startsWith("color:")) {
          section = "";
          curGroup.color = normalizeGroupColor(line.slice(6));
        } else if (line.startsWith("members:")) {
          section = "members";
          const rest2 = line.slice(8).trim();
          for (const mnRaw of rest2.split(",")) {
            const mn = clean(mnRaw);
            if (mn !== "") {
              const mNode = _getOrMakeNode(mn, null);
              if (mNode) {
                _addGroupMember(curGroup, mNode.name);
              }
            }
          }
        } else if (line.startsWith("- ") && section === "members") {
          const mn = clean(line.slice(2));
          if (mn !== "") {
            const mNode = _getOrMakeNode(mn, null);
            if (mNode) {
              _addGroupMember(curGroup, mNode.name);
            }
          }
        }
      } else if (mode === "legacy_group" && curGroup !== null) {
        if (line.startsWith("desc:")) {
          curGroup.desc = cleanDesc(line.slice(5));
        }
      } else if (mode === "nodes" && cur !== null) {
        if (section === "stages") {
          if (indent === 0 && /^(desc|in|out|format|stages|screen|areas|elements)\s*:/i.test(line)) {
            section = "";
            stageCtx = null;
          } else {
            if (indent <= 3) {
              const sm = /^(?:-\s*)?\[(\d+)\]\s*(.*)$/.exec(line);
              if (sm) {
                const stName = cleanStageName(sm[2]) || cur.stages.length + "단계";
                cur.stages.push({ name: stName, ui: "", ops: "", desc: "" });
                while (cur.transitions.length < cur.stages.length - 1) {
                  cur.transitions.push({ up: "", down: "" });
                }
                stageCtx = { kind: "stage", stageIdx: cur.stages.length - 1, field: "" };
                continue;
              }
              if (cur.stages.length > 0) {
                const um = /^(?:-\s*)?(?:->|→)\s*(?:올린다|up|next)?(?:\s*\([^)]*\))?\s*:(.*)$/i.exec(line);
                if (um) {
                  const tIdx = cur.stages.length - 1;
                  while (cur.transitions.length <= tIdx) {
                    cur.transitions.push({ up: "", down: "" });
                  }
                  cur.transitions[tIdx].up = cleanMultiline(um[1]);
                  stageCtx = { kind: "trans", transIdx: tIdx, field: "up" };
                  continue;
                }
                const dm = /^(?:-\s*)?(?:<-|←)\s*(?:내린다|down|prev)?(?:\s*\([^)]*\))?\s*:(.*)$/i.exec(line);
                if (dm) {
                  const tIdx = cur.stages.length - 1;
                  while (cur.transitions.length <= tIdx) {
                    cur.transitions.push({ up: "", down: "" });
                  }
                  cur.transitions[tIdx].down = cleanMultiline(dm[1]);
                  stageCtx = { kind: "trans", transIdx: tIdx, field: "down" };
                  continue;
                }
              }
            }

            if (indent >= 6 && stageCtx && stageCtx.kind === "stage" && stageCtx.field !== "") {
              appendStageOrTrans(line, stageCtx.field === "ui");
              continue;
            }

            if (indent >= 4 && stageCtx && stageCtx.kind === "trans" && stageCtx.field !== "") {
              appendStageOrTrans(line, false);
              continue;
            }

            if (stageCtx && stageCtx.kind === "stage") {
              const fm = /^(ui|ops|desc)\s*:(.*)$/i.exec(line);
              if (fm) {
                const key = fm[1].toLowerCase();
                const st = cur.stages[stageCtx.stageIdx];
                st[key] = key === "ui" ? cleanDesc(fm[2]) : cleanMultiline(fm[2]);
                stageCtx.field = key;
                continue;
              }
            }

            if (stageCtx && stageCtx.field !== "") {
              appendStageOrTrans(line, stageCtx.kind === "stage" && stageCtx.field === "ui");
            }
            continue;
          }
        }

        if (line.startsWith("desc:")) {
          section = "";
          stageCtx = null;
          cur.desc = cleanDesc(line.slice(5));
        } else if (line.startsWith("in:") || line.startsWith("out:")) {
          stageCtx = null;
          const isIn = line.startsWith("in:");
          section = isIn ? "in" : "out";
          const rest2 = line.slice(isIn ? 3 : 4).trim();
          for (const pn of rest2.split(",")) {
            const c = cleanPort(pn);
            if (c !== "") {
              _addPort(isIn ? cur.ins : cur.outs, c, "", uidCounter);
            }
          }
        } else if (line.startsWith("- ") && (section === "in" || section === "out")) {
          const t = line.slice(2).trim();
          const ci = t.indexOf(":");
          const pname = cleanPort(ci >= 0 ? t.slice(0, ci) : t);
          const pdesc = ci >= 0 ? cleanDesc(t.slice(ci + 1)) : "";
          if (pname !== "") {
            _addPort(section === "in" ? cur.ins : cur.outs, pname, pdesc, uidCounter);
          }
        } else if (line.startsWith("- ") && section === "areas") {
          cur.is_ui = true;
          if (!cur.ui_screen) {
            cur.ui_screen = makeDefaultUiScreen();
          }
          const body = line.slice(2).trim();
          if (body !== "") {
            const parsedArea = _parseUiAreaLine(body, areaCounter);
            while (areaStack.length > 0 && areaStack[areaStack.length - 1].indent >= indent) {
              areaStack.pop();
            }
            if (areaStack.length === 0) {
              if (!cur.ui_screen.areas) {
                cur.ui_screen.areas = parsedArea;
              }
            } else {
              const parent = areaStack[areaStack.length - 1].node;
              if (parent && parent.kind === "split") {
                if (!parent.a) {
                  parent.a = parsedArea;
                } else if (!parent.b) {
                  parent.b = parsedArea;
                }
              }
            }
            if (parsedArea.kind === "split") {
              areaStack.push({ indent: indent, node: parsedArea });
            }
          }
        } else if (line.startsWith("- ") && section === "elements") {
          cur.is_ui = true;
          if (!cur.ui_screen) {
            cur.ui_screen = makeDefaultUiScreen();
          }
          const body = line.slice(2).trim();
          if (body !== "") {
            cur.ui_screen.elements.push(_parseUiElementLine(body, cur.ui_screen.elements.length));
          }
        } else if (line.startsWith("screen:")) {
          cur.is_ui = true;
          section = "";
          stageCtx = null;
          areaStack = [];
          if (!cur.ui_screen) {
            cur.ui_screen = makeDefaultUiScreen();
          }
          const rm = /(\d+)\s*[xX×]\s*(\d+)/.exec(line.slice(7));
          if (rm) {
            cur.ui_screen.base_res = {
              w: Math.max(320, Math.round(Number(rm[1]) || 1280)),
              h: Math.max(180, Math.round(Number(rm[2]) || 720)),
            };
          }
        } else if (line.startsWith("areas:")) {
          cur.is_ui = true;
          section = "areas";
          stageCtx = null;
          areaStack = [];
          if (!cur.ui_screen) {
            cur.ui_screen = makeDefaultUiScreen();
          }
        } else if (line.startsWith("elements:")) {
          cur.is_ui = true;
          section = "elements";
          stageCtx = null;
          areaStack = [];
          if (!cur.ui_screen) {
            cur.ui_screen = makeDefaultUiScreen();
          }
        } else if (line.startsWith("format:")) {
          cur.is_chain = true;
          stageCtx = null;
          const after = line.slice(7).trim();
          const fenceSame = /^(`{3,})([^`]*)$/.exec(after);
          if (fenceSame) {
            inFormatBlock = true;
            formatFenceLen = fenceSame[1].length;
            formatBuf = [];
            section = "";
          } else if (after !== "") {
            cur.ascii_format = cleanAscii(after);
            section = "";
          } else {
            section = "format_wait";
            formatBuf = [];
          }
        } else if (line.startsWith("stages:")) {
          cur.is_chain = true;
          section = "stages";
          stageCtx = null;
        }
      }
    }

    if (section === "format_indented") {
      while (formatBuf.length > 0 && formatBuf[formatBuf.length - 1].trim() === "") {
        formatBuf.pop();
      }
    }
    flushFormat();

    // Normalize chain/ui nodes and re-index node IDs cleanly after any legacy promotions
    for (let i = 0; i < nodes.length; i++) {
      nodes[i].id = i + 1;
      if (nodes[i].is_chain) {
        normalizeChain(nodes[i]);
      }
      if (nodes[i].is_ui) {
        normalizeUiScreen(nodes[i]);
      }
    }

    let legacyPinWarned = false;
    const edges = [];
    for (const item of conns) {
      const sp = item[0];
      const c = item[1];
      const parts = c.split("->");
      if (parts.length !== 2) {
        warnings.push("연결 형식 오류: " + c);
        continue;
      }
      const l = parts[0].trim();
      const r = parts[1].trim();
      const ld = l.indexOf(".");
      const rd = r.indexOf(".");
      if (ld < 0 || rd < 0) {
        warnings.push("연결 형식 오류: " + c);
        continue;
      }
      const an = l.slice(0, ld).trim();
      const apn = cleanPort(l.slice(ld + 1));
      const bn = r.slice(0, rd).trim();
      const bpn = cleanPort(r.slice(rd + 1));
      if (an === "" || apn === "" || bn === "" || bpn === "") {
        warnings.push("연결 형식 오류: " + c);
        continue;
      }

      if (an === "@in" || bn === "@out") {
        if (!legacyPinWarned) {
          warnings.push("구버전 그룹 경계(@in/@out) 연결은 시각 구역 전환에 따라 제외되었습니다");
          legacyPinWarned = true;
        }
        continue;
      }

      const prefix = sp !== "" ? sp + "/" : "";
      const aPath = prefix !== "" ? prefix + clean(an) : null;
      const bPath = prefix !== "" ? prefix + clean(bn) : null;
      const na = _getOrMakeNode(an, aPath);
      const nb = _getOrMakeNode(bn, bPath);
      if (!na || !nb || na.id === nb.id) {
        continue;
      }

      if (sp !== "") {
        const topGrp = _getOrMakeGroup(sp.split("/")[0]);
        _addGroupMember(topGrp, na.name);
        _addGroupMember(topGrp, nb.name);
      }

      if (findPortByName(na.outs, apn) < 0) {
        warnings.push(`${na.name}에 없던 출력 포트 '${apn}' 자동 추가`);
      }
      const i = _addPort(na.outs, apn, "", uidCounter);

      if (findPortByName(nb.ins, bpn) < 0) {
        warnings.push(`${nb.name}에 없던 입력 포트 '${bpn}' 자동 추가`);
      }
      const j = _addPort(nb.ins, bpn, "", uidCounter);

      const e = { s: 0, a: na.id, ap: na.outs[i].uid, b: nb.id, bp: nb.ins[j].uid };
      const dup = edges.some(
        (x) =>
          x.a === e.a &&
          x.ap === e.ap &&
          x.b === e.b &&
          x.bp === e.bp
      );
      if (!dup) {
        edges.push(e);
      }
    }

    // Re-sync node IDs in case connection auto-creation added nodes
    for (let i = 0; i < nodes.length; i++) {
      nodes[i].id = i + 1;
    }

    // 1. Restore explicit node coordinates
    const layNodes =
      layout.nodes && typeof layout.nodes === "object" && !Array.isArray(layout.nodes)
        ? layout.nodes
        : {};
    const nodeHasPos = new Set();
    for (const n of nodes) {
      const p = layNodes[n.name] || (n._legacyPath ? layNodes[n._legacyPath] : null);
      if (Array.isArray(p) && p.length === 2) {
        n.pos = { x: Number(p[0]) || 0, y: Number(p[1]) || 0 };
        nodeHasPos.add(n.id);
      }
    }

    // 2. Restore explicit group coordinates/sizes/colors
    const layGroups =
      layout.groups && typeof layout.groups === "object" && !Array.isArray(layout.groups)
        ? layout.groups
        : {};
    const groupHasLayout = new Set();
    for (let i = 0; i < groups.length; i++) {
      const g = groups[i];
      g.id = i + 1;
      const lg = layGroups[g.name];
      if (lg && typeof lg === "object") {
        if (lg.color) {
          g.color = normalizeGroupColor(lg.color);
        }
        if (
          Array.isArray(lg.pos) &&
          lg.pos.length === 2 &&
          Array.isArray(lg.size) &&
          lg.size.length === 2
        ) {
          g.pos = { x: Number(lg.pos[0]) || 0, y: Number(lg.pos[1]) || 0 };
          g.size = {
            w: Math.max(220, Number(lg.size[0]) || 460),
            h: Math.max(140, Number(lg.size[1]) || 300),
          };
          groupHasLayout.add(g.id);
        }
      }
    }

    // 3. Auto-place groups lacking explicit layout and their unplaced member nodes
    let cursorX = 40;
    let cursorY = 40;
    let rowMaxH = 0;
    for (const g of groups) {
      if (groupHasLayout.has(g.id)) {
        const members = g._members.map((nm) => byNodeName[nm]).filter(Boolean);
        const unplaced = members.filter((m) => !nodeHasPos.has(m.id));
        if (unplaced.length > 0) {
          let rx = g.pos.x + 36;
          let ry = g.pos.y + 64;
          let rMaxH = 0;
          for (const m of unplaced) {
            const sz = estimateNodeSize(m);
            if (rx > g.pos.x + 36 && rx + sz.w > g.pos.x + g.size.w - 24) {
              rx = g.pos.x + 36;
              ry += rMaxH + 32;
              rMaxH = 0;
            }
            m.pos = { x: rx, y: ry };
            nodeHasPos.add(m.id);
            g.size.w = Math.max(g.size.w, rx + sz.w - g.pos.x + 36);
            g.size.h = Math.max(g.size.h, ry + sz.h - g.pos.y + 36);
            rx += sz.w + 36;
            rMaxH = Math.max(rMaxH, sz.h);
          }
        }
        continue;
      }

      const members = g._members.map((nm) => byNodeName[nm]).filter(Boolean);
      const placed = members.filter((m) => nodeHasPos.has(m.id));
      const unplaced = members.filter((m) => !nodeHasPos.has(m.id));

      if (members.length === 0) {
        if (cursorX > 40 && cursorX + 460 > 1500) {
          cursorX = 40;
          cursorY += rowMaxH + 48;
          rowMaxH = 0;
        }
        g.pos = { x: cursorX, y: cursorY };
        g.size = { w: 460, h: 300 };
        cursorX += g.size.w + 48;
        rowMaxH = Math.max(rowMaxH, g.size.h);
        continue;
      }

      if (placed.length > 0 && unplaced.length === 0) {
        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;
        for (const m of placed) {
          const sz = estimateNodeSize(m);
          minX = Math.min(minX, m.pos.x);
          minY = Math.min(minY, m.pos.y);
          maxX = Math.max(maxX, m.pos.x + sz.w);
          maxY = Math.max(maxY, m.pos.y + sz.h);
        }
        g.pos = { x: minX - 36, y: minY - 64 };
        g.size = {
          w: Math.max(300, maxX - minX + 72),
          h: Math.max(180, maxY - minY + 100),
        };
        continue;
      }

      if (placed.length === 0) {
        let rx = 0;
        let ry = 0;
        let rMaxH = 0;
        let contentW = 0;
        let contentH = 0;
        for (const m of unplaced) {
          const sz = estimateNodeSize(m);
          if (rx > 0 && rx + sz.w > 760) {
            rx = 0;
            ry += rMaxH + 32;
            rMaxH = 0;
          }
          m._relPos = { x: rx, y: ry };
          contentW = Math.max(contentW, rx + sz.w);
          contentH = Math.max(contentH, ry + sz.h);
          rx += sz.w + 36;
          rMaxH = Math.max(rMaxH, sz.h);
        }
        const gw = Math.max(360, contentW + 72);
        const gh = Math.max(200, contentH + 100);
        if (cursorX > 40 && cursorX + gw > 1500) {
          cursorX = 40;
          cursorY += rowMaxH + 48;
          rowMaxH = 0;
        }
        g.pos = { x: cursorX, y: cursorY };
        g.size = { w: gw, h: gh };
        for (const m of unplaced) {
          m.pos = { x: g.pos.x + 36 + m._relPos.x, y: g.pos.y + 64 + m._relPos.y };
          delete m._relPos;
          nodeHasPos.add(m.id);
        }
        cursorX += gw + 48;
        rowMaxH = Math.max(rowMaxH, gh);
      } else {
        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;
        for (const m of placed) {
          const sz = estimateNodeSize(m);
          minX = Math.min(minX, m.pos.x);
          minY = Math.min(minY, m.pos.y);
          maxX = Math.max(maxX, m.pos.x + sz.w);
          maxY = Math.max(maxY, m.pos.y + sz.h);
        }
        let rx = minX;
        let ry = maxY + 32;
        let rMaxH = 0;
        for (const m of unplaced) {
          const sz = estimateNodeSize(m);
          if (rx > minX && rx + sz.w > minX + 760) {
            rx = minX;
            ry += rMaxH + 32;
            rMaxH = 0;
          }
          m.pos = { x: rx, y: ry };
          nodeHasPos.add(m.id);
          maxX = Math.max(maxX, rx + sz.w);
          maxY = Math.max(maxY, ry + sz.h);
          rx += sz.w + 36;
          rMaxH = Math.max(rMaxH, sz.h);
        }
        g.pos = { x: minX - 36, y: minY - 64 };
        g.size = {
          w: Math.max(300, maxX - minX + 72),
          h: Math.max(180, maxY - minY + 100),
        };
      }
    }

    // 4. Auto-place remaining ungrouped nodes below existing groups/placed nodes
    let maxExistingY = 0;
    for (const g of groups) {
      maxExistingY = Math.max(maxExistingY, g.pos.y + g.size.h);
    }
    for (const n of nodes) {
      if (nodeHasPos.has(n.id)) {
        const sz = estimateNodeSize(n);
        maxExistingY = Math.max(maxExistingY, n.pos.y + sz.h);
      }
    }
    let ux = 40;
    let uy = maxExistingY > 0 ? maxExistingY + 60 : 40;
    let uRowMaxH = 0;
    for (const n of nodes) {
      if (!nodeHasPos.has(n.id)) {
        const sz = estimateNodeSize(n);
        if (ux > 40 && ux + sz.w > 1360) {
          ux = 40;
          uy += uRowMaxH + 40;
          uRowMaxH = 0;
        }
        n.pos = { x: ux, y: uy };
        nodeHasPos.add(n.id);
        ux += sz.w + 48;
        uRowMaxH = Math.max(uRowMaxH, sz.h);
      }
      delete n._legacyPath;
    }

    for (const g of groups) {
      delete g._members;
      delete g._memberSet;
    }

    let view = null;
    if (layout.views && typeof layout.views === "object" && !Array.isArray(layout.views)) {
      const v = layout.views[""] || layout.views["0"] || null;
      if (v && typeof v === "object" && Array.isArray(v.scroll) && v.scroll.length === 2) {
        view = {
          scroll: {
            x: Number(v.scroll[0]) || 0,
            y: Number(v.scroll[1]) || 0,
          },
          zoom: _clamp(Number(v.zoom !== undefined ? v.zoom : 1.0) || 1.0, 0.2, 2.0),
        };
      }
    }

    const pin = normalizePin(layout.pin);

    return {
      nodes: nodes,
      edges: edges,
      groups: groups,
      next_id: nodes.length + 1,
      next_group_id: groups.length + 1,
      next_uid: uidCounter[0],
      view: view,
      pin: pin,
      warnings: warnings,
    };
  }

  const ArchFormat = {
    CUT: CUT,
    HEADER: HEADER,
    LEGEND: LEGEND,
    GROUP_COLORS: GROUP_COLORS,
    UI_ANCHORS: UI_ANCHORS,
    UI_ELEMENT_TYPES: UI_ELEMENT_TYPES,
    UI_SCALE_MODES: UI_SCALE_MODES,
    UI_ELEMENT_COLORS: UI_ELEMENT_COLORS,
    UI_AREA_ROLES: UI_AREA_ROLES,
    normalizeGroupColor: normalizeGroupColor,
    normalizePin: normalizePin,
    makeDefaultUiScreen: makeDefaultUiScreen,
    normalizeUiAreaTree: normalizeUiAreaTree,
    normalizeUiElement: normalizeUiElement,
    normalizeUiScreen: normalizeUiScreen,
    makeNode: makeNode,
    makeGroup: makeGroup,
    estimateNodeSize: estimateNodeSize,
    isNodeInGroup: isNodeInGroup,
    getGroupMembers: getGroupMembers,
    clean: clean,
    cleanPort: cleanPort,
    cleanDesc: cleanDesc,
    cleanStageName: cleanStageName,
    cleanMultiline: cleanMultiline,
    cleanAscii: cleanAscii,
    normalizeChain: normalizeChain,
    cleanPath: cleanPath,
    findPort: findPort,
    findPortByName: findPortByName,
    serializeTop: serializeTop,
    serializeFull: serializeFull,
    parse: parse,
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = ArchFormat;
  }
  if (globalScope) {
    globalScope.ArchFormat = ArchFormat;
  }
})(typeof window !== "undefined" ? window : globalThis);
