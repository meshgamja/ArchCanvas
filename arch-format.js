(function (globalScope) {
  "use strict";

  const CUT = "----- ✂ 절취선 · 이 아래는 GUI 전용 (AI에게 보여주지 마세요) -----";
  const HEADER = "# Archboard v1";
  const LEGEND =
    "> 노드 = 클래스. [group] = 다른 노드를 담은 노드(에디터/공정/페이즈). [chain] = 순차 공정/파일 구조 연쇄노드(format = ASCII 파일 내부 구조, stages = 단계별 UI·조작·설명, 인접 단계 간 -> 올린다 / <- 내린다 전환 처리). in = 받는 소통, out = 내보내는 소통. 연결은 같은 그룹 안의 형제끼리만 하고(보내는노드.출력 -> 받는노드.입력), 그룹 경계는 그 그룹 자신의 포트 @in.입력포트 / @out.출력포트 로 표현한다. 노드 이름은 / 로 이은 경로로 가리킨다.";

  /**
   * Create a new node object matching the Godot ArchFormat structure.
   */
  function makeNode(id, nm, parent) {
    return {
      id: id,
      name: nm,
      desc: "",
      ins: [],
      outs: [],
      pos: { x: 0, y: 0 },
      parent: parent,
      is_group: false,
      is_chain: false,
      stages: [],
      transitions: [],
      ascii_format: "",
      pin_in: { x: -360, y: 40 },
      pin_out: { x: 1100, y: 40 },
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
    if (node.is_group) {
      node.is_chain = false;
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

  /**
   * Sanitize a slash-separated node path.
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

  /**
   * Resolve the full hierarchical path for a node id.
   */
  function nodePath(byId, id) {
    const parts = [];
    let cur = id;
    let guard = 0;
    while (cur !== 0 && Object.prototype.hasOwnProperty.call(byId, cur) && guard < 64) {
      parts.unshift(byId[cur].name);
      cur = byId[cur].parent;
      guard += 1;
    }
    return parts.join("/");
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

  function _emitNodes(out, nodes, byId, parent, depth, order) {
    for (const n of nodes) {
      if (n.parent !== parent) {
        continue;
      }
      order.push(n.id);
      if (n.is_chain) {
        normalizeChain(n);
      }
      const tag = n.is_group ? " [group]" : n.is_chain ? " [chain]" : "";
      out.push("#".repeat(depth + 1) + " " + nodePath(byId, n.id) + tag);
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
      }
      out.push("");
      _emitNodes(out, nodes, byId, n.id, depth + 1, order);
    }
  }

  function _connLines(out, edges, byId, scope) {
    const grp = byId[scope] || null;
    for (const e of edges) {
      if (e.s !== scope) {
        continue;
      }
      let l = "";
      let r = "";
      if (e.a === -1) {
        if (!grp) {
          continue;
        }
        const i = findPort(grp.ins, e.ap);
        if (i < 0) {
          continue;
        }
        l = "@in." + grp.ins[i].name;
      } else {
        const na = byId[e.a];
        if (!na) {
          continue;
        }
        const i = findPort(na.outs, e.ap);
        if (i < 0) {
          continue;
        }
        l = na.name + "." + na.outs[i].name;
      }

      if (e.b === -1) {
        if (!grp) {
          continue;
        }
        const j = findPort(grp.outs, e.bp);
        if (j < 0) {
          continue;
        }
        r = "@out." + grp.outs[j].name;
      } else {
        const nb = byId[e.b];
        if (!nb) {
          continue;
        }
        const j = findPort(nb.ins, e.bp);
        if (j < 0) {
          continue;
        }
        r = nb.name + "." + nb.ins[j].name;
      }
      out.push(l + " -> " + r);
    }
  }

  /**
   * Serialize only the AI-facing structure (above the cut line).
   */
  function serializeTop(nodes, edges) {
    const byId = {};
    for (const n of nodes) {
      byId[n.id] = n;
    }
    const out = [HEADER, LEGEND, ""];
    const order = [];
    _emitNodes(out, nodes, byId, 0, 1, order);
    out.push("# connections");
    _connLines(out, edges, byId, 0);
    for (const id of order) {
      const n = byId[id];
      if (!n || !n.is_group) {
        continue;
      }
      const has = edges.some((e) => e.s === id);
      if (has) {
        out.push("");
        out.push("# connections in " + nodePath(byId, id));
        _connLines(out, edges, byId, id);
      }
    }
    return out.join("\n");
  }

  function _snap2(val) {
    return Math.round(val * 100) / 100;
  }

  /**
   * Serialize structure plus GUI layout JSON below the cut line.
   * views: map of scope id (0 or "0" = root) -> { scroll: {x, y}, zoom }
   */
  function serializeFull(nodes, edges, views) {
    const byId = {};
    for (const n of nodes) {
      byId[n.id] = n;
    }
    const lay = {};
    for (const n of nodes) {
      const p = nodePath(byId, n.id);
      lay[p] = [Math.round(n.pos.x), Math.round(n.pos.y)];
      if (n.is_group) {
        lay[p + "/@in"] = [Math.round(n.pin_in.x), Math.round(n.pin_in.y)];
        lay[p + "/@out"] = [Math.round(n.pin_out.x), Math.round(n.pin_out.y)];
      }
    }
    const vw = {};
    if (views && typeof views === "object") {
      for (const rawId of Object.keys(views)) {
        const id = Number(rawId);
        if (id !== 0 && !Object.prototype.hasOwnProperty.call(byId, id)) {
          continue;
        }
        const v = views[rawId];
        if (!v || !v.scroll) {
          continue;
        }
        const key = id !== 0 ? nodePath(byId, id) : "";
        vw[key] = {
          scroll: [Math.round(v.scroll.x), Math.round(v.scroll.y)],
          zoom: _snap2(v.zoom),
        };
      }
    }
    const layout = { nodes: lay, views: vw };
    return serializeTop(nodes, edges) + "\n\n" + CUT + "\n" + JSON.stringify(layout);
  }

  function _getOrMake(nodes, byPath, path) {
    if (Object.prototype.hasOwnProperty.call(byPath, path)) {
      return byPath[path];
    }
    let parentId = 0;
    let nm = path;
    const slash = path.lastIndexOf("/");
    if (slash >= 0) {
      const pp = _getOrMake(nodes, byPath, path.slice(0, slash));
      pp.is_group = true;
      pp.is_chain = false;
      parentId = pp.id;
      nm = path.slice(slash + 1);
    }
    const n = makeNode(nodes.length + 1, nm, parentId);
    n._path = path;
    nodes.push(n);
    byPath[path] = n;
    return n;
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

  /**
   * Parse Archboard text (top-only or full with cut line + JSON layout).
   * Forgivingly auto-creates missing nodes/ports and places nodes lacking layout coordinates.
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
    const byPath = {};
    const conns = [];
    let cur = null;
    let section = "";
    let inConn = false;
    let scopePath = "";
    let inFormatBlock = false;
    let formatFenceLen = 0;
    let formatBuf = [];
    let stageCtx = null;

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
      if (!stageCtx || stageCtx.field === "") {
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
        inConn = false;
        section = "";
        stageCtx = null;
        let title = line.slice(hc + 1).trim();
        let isGroup = false;
        let isChain = false;
        if (title.endsWith("[group]")) {
          isGroup = true;
          title = title.slice(0, title.length - 7).trim();
        } else if (title.endsWith("[chain]")) {
          isChain = true;
          title = title.slice(0, title.length - 7).trim();
        }
        const path = cleanPath(title);
        if (path === "") {
          cur = null;
        } else {
          cur = _getOrMake(nodes, byPath, path);
          if (isGroup) {
            cur.is_group = true;
            cur.is_chain = false;
          } else if (isChain && !cur.is_group) {
            cur.is_chain = true;
          }
        }
      } else if (allowHeading && hc === 1 && line.slice(1, 2) === " ") {
        flushFormat();
        cur = null;
        section = "";
        stageCtx = null;
        let rest = line.slice(2).trim();
        inConn = rest.toLowerCase().startsWith("connections");
        scopePath = "";
        if (inConn) {
          rest = rest.slice(11).trim();
          if (rest.startsWith("in ") && !rest.includes("(root)")) {
            scopePath = cleanPath(rest.slice(3));
          }
        }
      } else if (inConn || (cur === null && line.includes("->"))) {
        if (line.includes("->")) {
          conns.push([scopePath, line]);
        }
      } else if (cur !== null) {
        if (section === "stages") {
          if (indent === 0 && /^(desc|in|out|format|stages)\s*:/i.test(line)) {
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
        } else if (line.startsWith("format:")) {
          if (!cur.is_group) {
            cur.is_chain = true;
          }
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
          if (!cur.is_group) {
            cur.is_chain = true;
          }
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

    const edges = [];
    for (const item of conns) {
      const sp = item[0];
      const c = item[1];
      let scope = null;
      let sid = 0;
      if (sp !== "") {
        scope = _getOrMake(nodes, byPath, sp);
        scope.is_group = true;
        scope.is_chain = false;
        sid = scope.id;
      }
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
      const prefix = sp !== "" ? sp + "/" : "";
      const e = { s: sid, a: 0, ap: 0, b: 0, bp: 0 };

      if (an === "@in") {
        if (!scope) {
          warnings.push("루트에서는 @in 사용 불가: " + c);
          continue;
        }
        const i = _addPort(scope.ins, apn, "", uidCounter);
        e.a = -1;
        e.ap = scope.ins[i].uid;
      } else {
        const na = _getOrMake(nodes, byPath, prefix + clean(an));
        if (findPortByName(na.outs, apn) < 0) {
          warnings.push(`${na.name}에 없던 출력 포트 '${apn}' 자동 추가`);
        }
        const i = _addPort(na.outs, apn, "", uidCounter);
        e.a = na.id;
        e.ap = na.outs[i].uid;
      }

      if (bn === "@out") {
        if (!scope) {
          warnings.push("루트에서는 @out 사용 불가: " + c);
          continue;
        }
        const j = _addPort(scope.outs, bpn, "", uidCounter);
        e.b = -1;
        e.bp = scope.outs[j].uid;
      } else {
        const nb = _getOrMake(nodes, byPath, prefix + clean(bn));
        if (findPortByName(nb.ins, bpn) < 0) {
          warnings.push(`${nb.name}에 없던 입력 포트 '${bpn}' 자동 추가`);
        }
        const j = _addPort(nb.ins, bpn, "", uidCounter);
        e.b = nb.id;
        e.bp = nb.ins[j].uid;
      }

      const dup = edges.some(
        (x) =>
          x.s === e.s &&
          x.a === e.a &&
          x.ap === e.ap &&
          x.b === e.b &&
          x.bp === e.bp
      );
      if (!dup) {
        edges.push(e);
      }
    }

    const layNodes =
      layout.nodes && typeof layout.nodes === "object" && !Array.isArray(layout.nodes)
        ? layout.nodes
        : {};
    const counters = {};
    for (const n of nodes) {
      if (n.is_group) {
        n.is_chain = false;
      } else if (n.is_chain) {
        normalizeChain(n);
      }
      const path = n._path;
      const p = layNodes[path];
      if (Array.isArray(p) && p.length === 2) {
        n.pos = { x: Number(p[0]) || 0, y: Number(p[1]) || 0 };
      } else {
        const k = counters[n.parent] || 0;
        counters[n.parent] = k + 1;
        n.pos = {
          x: 40 + (k % 4) * 320,
          y: 40 + Math.floor(k / 4) * 260,
        };
      }
      const pi = layNodes[path + "/@in"];
      if (Array.isArray(pi) && pi.length === 2) {
        n.pin_in = { x: Number(pi[0]) || 0, y: Number(pi[1]) || 0 };
      }
      const po = layNodes[path + "/@out"];
      if (Array.isArray(po) && po.length === 2) {
        n.pin_out = { x: Number(po[0]) || 0, y: Number(po[1]) || 0 };
      }
      delete n._path;
    }

    const views = {};
    if (layout.views && typeof layout.views === "object" && !Array.isArray(layout.views)) {
      for (const k of Object.keys(layout.views)) {
        const v = layout.views[k];
        if (v && typeof v === "object" && Array.isArray(v.scroll) && v.scroll.length === 2) {
          views[String(k)] = {
            scroll: {
              x: Number(v.scroll[0]) || 0,
              y: Number(v.scroll[1]) || 0,
            },
            zoom: _clamp(Number(v.zoom !== undefined ? v.zoom : 1.0) || 1.0, 0.2, 2.0),
          };
        }
      }
    }

    return {
      nodes: nodes,
      edges: edges,
      next_id: nodes.length + 1,
      next_uid: uidCounter[0],
      views: views,
      warnings: warnings,
    };
  }

  const ArchFormat = {
    CUT: CUT,
    HEADER: HEADER,
    LEGEND: LEGEND,
    makeNode: makeNode,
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
    nodePath: nodePath,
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
