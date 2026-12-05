import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, "..");
const boardsDir = path.join(repoRoot, "boards");
const indexPath = path.join(boardsDir, "index.json");

const DEFAULT_REPO = {
  owner: "meshgamja",
  name: "ArchCanvas",
  branch: "main",
  dir: "boards",
};

function loadExistingIndex() {
  if (!fs.existsSync(indexPath)) {
    return { repo: { ...DEFAULT_REPO }, byFile: new Map() };
  }
  try {
    const raw = fs.readFileSync(indexPath, "utf8");
    const parsed = JSON.parse(raw);
    const repo = {
      owner: parsed?.repo?.owner || DEFAULT_REPO.owner,
      name: parsed?.repo?.name || DEFAULT_REPO.name,
      branch: parsed?.repo?.branch || DEFAULT_REPO.branch,
      dir: parsed?.repo?.dir || DEFAULT_REPO.dir,
    };
    const byFile = new Map();
    if (Array.isArray(parsed?.boards)) {
      for (const item of parsed.boards) {
        if (item && typeof item.file === "string") {
          byFile.set(item.file, item);
        }
      }
    }
    return { repo, byFile };
  } catch (err) {
    console.warn("기존 index.json 파싱 실패, 기본 설정으로 재생성합니다:", err.message);
    return { repo: { ...DEFAULT_REPO }, byFile: new Map() };
  }
}

function normalizePin(rawPin) {
  if (!Array.isArray(rawPin) || rawPin.length !== 4) {
    return null;
  }
  const out = [];
  for (let i = 0; i < 4; i++) {
    const raw = rawPin[i];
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

function extractBoardStats(text) {
  const lines = String(text || "").replace(/\r\n/g, "\n").split("\n");
  const topLines = [];
  let fenceLen = 0;
  let cutIdx = -1;

  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i];
    const trimmed = ln.trim();
    if (fenceLen > 0) {
      const closeMatch = /^(`+)\s*$/.exec(trimmed);
      if (closeMatch && closeMatch[1].length >= fenceLen) {
        fenceLen = 0;
      }
      topLines.push(ln);
      continue;
    }
    const openMatch = /^(?:format:\s*)?(`{3,})([^`]*)$/.exec(trimmed);
    if (openMatch) {
      fenceLen = openMatch[1].length;
      topLines.push(ln);
      continue;
    }
    if (ln.startsWith("-----") && ln.includes("✂")) {
      cutIdx = i;
      break;
    }
    topLines.push(ln);
  }

  const hasCutLine = cutIdx >= 0;
  let pin = null;
  if (hasCutLine && cutIdx + 1 < lines.length) {
    try {
      const layout = JSON.parse(lines.slice(cutIdx + 1).join("\n"));
      if (layout && typeof layout === "object" && !Array.isArray(layout)) {
        pin = normalizePin(layout.pin);
      }
    } catch {
      pin = null;
    }
  }

  let mode = "nodes";
  let section = "";
  let nodes = 0;
  let chains = 0;
  let uis = 0;
  let groups = 0;
  let edges = 0;
  const nodeNames = [];

  for (const raw of topLines) {
    const line = raw.trim();
    const indent = raw.length - raw.trimStart().length;
    if (line === "" || (indent === 0 && line.startsWith(">"))) {
      continue;
    }

    const headingMatch = /^(#+)\s+(.*)$/.exec(line);
    if (headingMatch && (section !== "stages" || indent === 0)) {
      const hc = headingMatch[1].length;
      const title = headingMatch[2].trim();
      section = "";
      if (hc === 1) {
        const lower = title.toLowerCase();
        if (lower.startsWith("groups")) {
          mode = "groups";
        } else if (lower.startsWith("connections")) {
          mode = "conn";
        } else {
          mode = "nodes";
        }
        continue;
      }
      if (hc >= 2) {
        if (mode === "groups" || title.endsWith("[group]")) {
          groups += 1;
        } else {
          nodes += 1;
          let cleanTitle = title;
          if (cleanTitle.endsWith("[chain]")) {
            chains += 1;
            cleanTitle = cleanTitle.slice(0, -7).trim();
          } else if (cleanTitle.endsWith("[ui]")) {
            uis += 1;
            cleanTitle = cleanTitle.slice(0, -4).trim();
          }
          if (cleanTitle && nodeNames.length < 4) {
            nodeNames.push(cleanTitle);
          }
        }
        continue;
      }
    }

    if (mode === "conn" && line.includes("->")) {
      edges += 1;
      continue;
    }

    if (mode === "nodes" && indent === 0) {
      const secMatch = /^(desc|in|out|format|stages|screen|areas|elements)\s*:/i.exec(line);
      if (secMatch) {
        section = secMatch[1].toLowerCase() === "stages" ? "stages" : "";
      }
    }
  }

  return {
    stats: { nodes, groups, chains, uis, edges },
    nodeNames,
    hasCutLine,
    pin,
  };
}

function getGitUpdatedDate(fileName, fullPath) {
  try {
    const out = execFileSync(
      "git",
      ["-C", repoRoot, "log", "-1", "--format=%cs", "--", `boards/${fileName}`],
      { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }
    ).trim();
    if (out) {
      return out;
    }
  } catch {
    // Fallback to file mtime
  }
  const st = fs.statSync(fullPath);
  return st.mtime.toISOString().slice(0, 10);
}

function main() {
  fs.mkdirSync(boardsDir, { recursive: true });
  const { repo, byFile } = loadExistingIndex();

  const files = fs
    .readdirSync(boardsDir, { withFileTypes: true })
    .filter((d) => d.isFile() && d.name.toLowerCase().endsWith(".txt"))
    .map((d) => d.name)
    .sort((a, b) => a.localeCompare(b));

  const boards = files.map((fileName) => {
    const fullPath = path.join(boardsDir, fileName);
    const id = fileName.slice(0, -4);
    const rawText = fs.readFileSync(fullPath, "utf8");
    const { stats, nodeNames, hasCutLine, pin } = extractBoardStats(rawText);
    const prev = byFile.get(fileName);

    const defaultTitle = id.replace(/[-_]+/g, " ").trim() || id;
    const title = prev?.title && String(prev.title).trim() ? String(prev.title) : defaultTitle;
    const autoDesc =
      nodeNames.length > 0 ? `주요 구성: ${nodeNames.join(", ")}` : "공유 Archboard 파일";
    const desc = prev?.desc && String(prev.desc).trim() ? String(prev.desc) : autoDesc;
    const updatedAt = getGitUpdatedDate(fileName, fullPath);
    const finalPin = hasCutLine ? pin : normalizePin(prev?.pin);

    const entry = {
      id,
      file: fileName,
      title,
      desc,
      updatedAt,
      stats,
    };
    if (finalPin) {
      entry.pin = finalPin;
    }
    return entry;
  });

  const payload = {
    version: 1,
    repo,
    updatedAt: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
    boards,
  };

  fs.writeFileSync(indexPath, JSON.stringify(payload, null, 2) + "\n", "utf8");
  console.log(`Updated ${indexPath} (${boards.length} board(s)).`);
}

main();
