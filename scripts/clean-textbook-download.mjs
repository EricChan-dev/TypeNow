#!/usr/bin/env node
/**
 * 清理百度网盘「2026年秋国家中小学教材」下载目录。
 *
 * 背景：分享里的每个单元文件夹都放了一份整本教材 PDF + 本单元音频，
 * 全量 99,449 个文件 / 253.6 GB，其中真正要的只有 467 本教材 PDF（43 GB）。
 * 本脚本按清单「文件名 + 字节数」精确匹配，只保留教材 PDF，其余（mp3、
 * 重复 PDF、封面图）全部删掉。
 *
 * 用法：
 *   node scripts/clean-textbook-download.mjs <下载根目录> [选项]
 *     --manifest <csv>   清单，默认 .tmp-textbook-pdfs.csv
 *     --batch "<学段>/<版本>"  只校验这一批，例如 "小学/外研社版（主编：孙有中）"
 *     --apply            真正删除；不给就是 dry-run
 *
 * 匹配只依赖文件名与字节数，不依赖目录结构——网盘客户端下载时可能把
 * 文件夹压平或改名，按路径匹配会很脆。
 */
import fs from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const root = args.find((a) => !a.startsWith("--"));
const flag = (name, fallback = null) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : fallback;
};
const manifestPath = path.resolve(flag("manifest", ".tmp-textbook-pdfs.csv"));
const batch = flag("batch");
const apply = args.includes("--apply");
const organize = args.includes("--organize");

if (!root) {
  console.error("用法: node scripts/clean-textbook-download.mjs <下载根目录> [--manifest csv] [--batch 学段/版本] [--apply]");
  process.exit(2);
}
const rootAbs = path.resolve(root);
if (!fs.existsSync(rootAbs) || !fs.statSync(rootAbs).isDirectory()) {
  console.error(`目录不存在: ${rootAbs}`);
  process.exit(2);
}

// ---- 解析清单（只做最小 CSV 解析：文件名里可能带逗号，用引号规则处理）----
const parseCsv = (text) => {
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; }
    else if (c === "\r") continue;
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const header = rows.shift();
  return rows.filter((r) => r.length === header.length).map((r) => Object.fromEntries(header.map((h, i) => [h, r[i]])));
};

const rows = parseCsv(fs.readFileSync(manifestPath, "utf8"));
const keyOf = (name, size) => `${size}::${name}`;
const keepByKey = new Map();
for (const r of rows) {
  const k = keyOf(r.filename, Number(r.size));
  if (!keepByKey.has(k)) keepByKey.set(k, { ...r, count: 0 });
  keepByKey.get(k).count += 1;
}
const batchRows = batch ? rows.filter((r) => `${r.stage}/${r.edition}` === batch) : [];
const expected = new Set(batchRows.map((r) => keyOf(r.filename, Number(r.size))));

// ---- 遍历下载目录 ----
const occurrences = new Map();
const otherDelete = [];
const walk = (dir) => {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isSymbolicLink()) continue;
    if (ent.isDirectory()) { walk(p); continue; }
    if (!ent.isFile()) continue;
    const size = fs.statSync(p).size;
    const k = keyOf(ent.name, size);
    if (keepByKey.has(k)) {
      if (!occurrences.has(k)) occurrences.set(k, []);
      occurrences.get(k).push(p);
    } else {
      otherDelete.push(p);
    }
  }
};
walk(rootAbs);

// 同一本书常被复制到多个单元文件夹。保留层级最浅的那个（更接近原始目录结构），
// 其余算重复件；不要依赖遍历顺序，否则删掉哪个是不确定的。
const keep = [];
const dupDelete = [];
for (const [, paths] of occurrences) {
  const sorted = [...paths].sort((a, b) => a.split(path.sep).length - b.split(path.sep).length || a.localeCompare(b));
  keep.push(sorted[0]);
  dupDelete.push(...sorted.slice(1));
}
const seen = new Set([...occurrences.keys()]);

const bytes = (list) => list.reduce((a, p) => { try { return a + fs.statSync(p).size; } catch { return a; } }, 0);
const gb = (n) => `${(n / 1e9).toFixed(2)} GB`;
const missing = batch ? [...expected].filter((k) => !seen.has(k)) : [];

console.log(`清单: ${manifestPath} (${rows.length} 行)`);
console.log(`目录: ${rootAbs}`);
console.log(`保留教材 PDF: ${keep.length} 个，${gb(bytes(keep))}`);
console.log(`重复件(将删): ${dupDelete.length} 个，${gb(bytes(dupDelete))}`);
console.log(`非教材(将删): ${otherDelete.length} 个，${gb(bytes(otherDelete))}`);
if (batch) {
  console.log(`本批期望: ${expected.size} 本；已到位 ${expected.size - missing.length} 本；缺 ${missing.length} 本`);
  missing.slice(0, 10).forEach((k) => { const [size, name] = k.split("::"); console.log(`  缺: ${name} (${(Number(size) / 1e6).toFixed(0)} MB)`); });
}

if (!apply) {
  console.log("\n[dry-run] 加 --apply 执行删除");
  process.exit(0);
}
for (const p of [...dupDelete, ...otherDelete]) {
  try { fs.rmSync(p, { force: true }); } catch (e) { console.error(`删除失败 ${p}: ${e.message}`); }
}
console.log(`\n已删除 ${dupDelete.length + otherDelete.length} 个文件`);

if (organize) {
  const destRoot = path.join(rootAbs, "_kept");
  let moved = 0;
  for (const p of keep) {
    const size = fs.statSync(p).size;
    const meta = keepByKey.get(keyOf(path.basename(p), size));
    if (!meta) continue;
    // 同一册在同一年份下可能有多版（2024/2025/2026 年度），文件名完全相同。
    // 直接按 basename 归位会互相覆盖，这里把年份目录一并带上。
    const yearDir = path.basename(path.dirname(meta.path));
    const seg = /^\d{4}年度$/.test(yearDir) ? [meta.stage, meta.edition, meta.grade, meta.term, yearDir] : [meta.stage, meta.edition, meta.grade, meta.term];
    const destDir = path.join(destRoot, ...seg);
    fs.mkdirSync(destDir, { recursive: true });
    let dest = path.join(destDir, path.basename(p));
    if (fs.existsSync(dest)) dest = path.join(destDir, `${path.basename(p, ".pdf")}-${yearDir}.pdf`);
    if (path.resolve(dest) === path.resolve(p)) continue;
    fs.renameSync(p, dest);
    moved++;
  }
  console.log(`已按 学段/版本/年级/学期 归位 ${moved} 本到 _kept/`);
}
