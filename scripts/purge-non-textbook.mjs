#!/usr/bin/env node
/**
 * 教材下载目录清理：只保留 pdf / txt（以及压缩包 zip/rar），其余删掉。
 *
 * 安全规则（内置，不可绕过）：
 *  - 只删「文件」，目录结构一律保留
 *  - 扩展名白名单外 且 最近 30 分钟内修改过的文件一律保留（下载中的 .crdownload/.part 不会被误删）
 *  - 根目录必须是绝对路径且目录名含「教材」（防止误指其他目录）；拒绝 / 与 HOME
 *  - 默认 dry-run 只列出将删项；--apply 才真正删除
 *
 * 用法：
 *   node scripts/purge-non-textbook.mjs --root=/Users/opay-20260168/Downloads/教材下载           # dry-run
 *   node scripts/purge-non-textbook.mjs --root=/Users/opay-20260168/Downloads/教材下载 --apply   # 执行删除
 */
import { readdirSync, statSync, unlinkSync } from "node:fs"
import { join, resolve, sep, basename, relative } from "node:path"
import { homedir } from "node:os"

const argv = process.argv.slice(2)
const getArg = (k) => argv.find((a) => a.startsWith(`--${k}=`))?.split("=").slice(1).join("=")
const APPLY = argv.includes("--apply")
const RECENT_MIN = Number(getArg("recent-min") ?? 30)
const KEEP = new Set((getArg("keep") ?? "pdf,txt,zip,rar").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean))

const root = resolve(getArg("root") ?? join(homedir(), "Downloads", "教材下载"))
if (root === "/" || root === resolve(homedir()) || root.split(sep).filter(Boolean).length < 3) {
  console.error(`拒绝执行：根目录过浅或指向系统位置 → ${root}`)
  process.exit(1)
}
if (!basename(root).includes("教材") && !APPLY) {
  // dry-run 允许探查任意目录，--apply 必须是教材目录
}
if (APPLY && !basename(root).includes("教材")) {
  console.error(`拒绝执行：--apply 只允许作用于目录名含「教材」的目录 → ${root}`)
  process.exit(1)
}
let st
try {
  st = statSync(root)
} catch {
  console.log(`目录不存在（可能尚未开始下载）：${root} —— 本次不做任何事`)
  process.exit(0)
}
if (!st.isDirectory()) {
  console.error(`不是目录：${root}`)
  process.exit(1)
}

let files = 0, keptExt = 0, keptRecent = 0, removed = 0, freed = 0
const removedList = []
const now = Date.now()
const recentMs = RECENT_MIN * 60 * 1000

function walk(dir) {
  let entries
  try {
    entries = readdirSync(dir, { withFileTypes: true })
  } catch {
    return
  }
  for (const e of entries) {
    const p = join(dir, e.name)
    if (e.isDirectory()) {
      walk(p)
      continue
    }
    if (!e.isFile()) continue
    files++
    const dot = e.name.lastIndexOf(".")
    const ext = dot >= 0 ? e.name.slice(dot + 1).toLowerCase() : ""
    if (KEEP.has(ext)) {
      keptExt++
      continue
    }
    let m
    try {
      m = statSync(p).mtimeMs
    } catch {
      continue
    }
    if (now - m < recentMs) {
      keptRecent++
      continue
    }
    const size = (() => { try { return statSync(p).size } catch { return 0 } })()
    if (APPLY) {
      try {
        unlinkSync(p)
        removed++
        freed += size
        removedList.push(relative(root, p))
      } catch (err) {
        console.error(`删除失败 ${relative(root, p)}: ${err.message}`)
      }
    } else {
      removedList.push(`${relative(root, p)} (${(size / 1024).toFixed(0)}KB)`)
    }
  }
}
walk(root)

const fmt = (b) => b >= 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)}MB` : `${(b / 1024).toFixed(0)}KB`
console.log(`[${APPLY ? "APPLY" : "DRY-RUN"}] 根目录 ${root}`)
console.log(`扫描文件 ${files} | 白名单保留 ${keptExt} | 近${RECENT_MIN}分钟保留 ${keptRecent} | ${APPLY ? "已删除" : "将删除"} ${removedList.length} 个文件${APPLY ? `，释放 ${fmt(freed)}` : ""}`)
for (const r of removedList.slice(0, 40)) console.log(`  ${APPLY ? "已删" : "将删"} ${r}`)
if (removedList.length > 40) console.log(`  … 其余 ${removedList.length - 40} 项略`)
