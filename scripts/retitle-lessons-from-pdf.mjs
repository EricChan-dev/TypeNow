/**
 * 课时标题优化（2026-12-01，用户要求 m01330/m01546）：
 *   正文 · pX-Y  →  Unit N 主题 · pX-Y
 *
 * 机制：库课时标题里的 pX-Y 是 11 月原始 draft 的章节边界（= PDF 页序坐标，可信）。
 * 因此**不做章节切分**（重切边界会漂移，实测命中率 <10%），而是直接从 PDF 建
 * 「页 → 单元」映射：逐页找 UNIT/MODULE 头（带主题），向后携带到全书正文范围，
 * 再用每节课时自己的页码区间查多数单元。查不到或跨界明显的一律不动。
 * 纯本地计算，不调 LLM。
 *
 * Track B（--track-b）：与 PDF 无关的库内标题归一——
 *   `UNIT One · p18-20` → `Unit 1 · p18-20`（序数词→数字）
 *   `Unit 2 Weather--Lesson 1-【例句】` → `Unit 2 Weather · Lesson 1`（去【例句】尾、分隔符归一）
 *
 * 用法：
 *   node scripts/retitle-lessons-from-pdf.mjs                 # dry-run 出计划
 *   node scripts/retitle-lessons-from-pdf.mjs --apply
 *   node scripts/retitle-lessons-from-pdf.mjs --root=<dir> --only=沪教版 --verbose
 */
import { execFileSync } from "node:child_process"
import { readdirSync, statSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { config } from "dotenv"
import mysql from "mysql2/promise"

config({ path: join(dirname(fileURLToPath(import.meta.url)), "..", ".env.local") })

const argOf = (k, dflt = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=").slice(1).join("=") ?? dflt
const ROOT = argOf("root", "/Users/opay-20260168/Downloads/喵学社资料/教材")
const ONLY = argOf("only")
const VERBOSE = process.argv.includes("--verbose")
const APPLY = process.argv.includes("--apply")
const TRACK_B = process.argv.includes("--track-b")

// 版本目录名 → taxonomy key（沪教版初中可能是 shsj54，匹配时两个 key 都试）
const VERSION_FOLDER_MAP = {
  人教版: ["pep"], 外研版: ["fltrp"], "外研社版（主编：陈琳）": ["fltrp"], 译林版: ["yilin"], 鲁科版: ["luke"], 鲁教版: ["lujiao"],
  北师大版: ["bnup"], 沪教版: ["shsj", "shsj54"], "沪教版（五四制）": ["shsj54"], 冀教版: ["hebei"],
  闽教版: ["fujian"], 教科版: ["jiaoke"], 粤人版: ["yueren"], 重庆版: ["chongqing"], 陕旅版: ["shanlv"],
  北京版: ["beijing"], 牛津上海版: ["oxford_sh"], 仁爱版: ["renai"], 科普版: ["kepu"],
  沪外教版: ["huwai"], 粤教沪外教版: ["yuejiao_huwai"], 清华版: ["tsinghua"], 湘少版: ["xiangshao"],
  "外研社版（主编：孙有中）": ["fltrp"], 重庆大学版: ["chongqing"],
  湘鲁版: ["xianglu"], 辽师大版: ["liaoshida"], 川教版: ["chuanjiao"], 接力版: ["jieli"],
}
const GRADE_FOLDER_MAP = {
  一年级: "grade_1", 二年级: "grade_2", 三年级: "grade_3", 四年级: "grade_4",
  五年级: "grade_5", 六年级: "grade_6", 七年级: "grade_7", 八年级: "grade_8", 九年级: "grade_9",
}

// ——— 以下版面噪声/正文定位逻辑逐字取自 scripts/build-textbook-drafts.mts（保持行为一致）———
const ABBREV = ["Mr", "Mrs", "Ms", "Dr", "St", "Jr", "Prof", "vs", "etc", "e.g", "i.e", "No"]
const COMMON_WORDS = new Set(
  ("the a an and or but if then than that this these those there here what when where who how why which is are was were be been being am do does did done have has had will would can could should may might must shall not no yes i you he she it we they me him her us them my your his its our their mine yours of to in on at by for with from about into over after before under between out up down off again very too also just only so as such more most much many some any all both each few other another own same one two three four five six seven eight nine ten first second next last new old good bad big small great little long high low right left same different next please thanks thank hello hi hey bye goodbye ok okay sorry excuse let get got go goes going went gone come comes came make makes made take takes took see sees saw look looks looked know knows knew want wants wanted like likes liked need needs needed use used using work works worked help helps helped tell tells told ask asks asked say says said speak speaks spoke read reads read write writes wrote listen listens listened play plays played find finds found give gives gave put puts try tries tried call calls called turn turns turned start starts started keep keeps kept mean means meant show shows showed hear hears heard think thinks thought feel feels felt leave leaves left bring brings brought begin begins began seem seems seemed talk talks talked although because while whether though since until unless during without within among across behind beyond")
    .split(/\s+/)
)
function isNoise(line) {
  const t = line.trim().replace(/^[^A-Za-z"'(]+/, "")
  if (!t) return true
  if (/^[\d\s.,·\-—−_/|]+$/.test(t)) return true
  if (/^(unit|module|lesson)\s*\d+\s*$/i.test(t)) return true
  if (/^\d{1,3}$/.test(t)) return true
  if (/义务教育教科书|课程标准|定价|ISBN|版权所有|出版|印刷|http/i.test(t) && !/[a-z]{4,}/i.test(t)) return true
  if (!/[a-zA-Z]/.test(t)) return true
  if (/^[A-Z\s]{1,3}$/.test(t)) return true
  const cjk = (t.match(/[\u4e00-\u9fa5]/g) || []).length
  if (cjk >= 4 && cjk / t.length > 0.25) return true
  if (/\(\d{1,3}\)/.test(t) && t.split(/\s+/).length < 12) return true
  if (/[A-Za-z].*\s\d{1,3}$/.test(t) && !/[.!?…]["'”’)]?$/.test(t)) return true
  const words = t.toLowerCase().match(/[a-z']{2,}/g) || []
  if (words.length >= 2) {
    const common = words.filter((w) => COMMON_WORDS.has(w)).length
    if (words.length >= 3 && (common < 3 || common / words.length < 0.4)) return true
  }
  const letters = (t.match(/[A-Za-z]/g) || []).length
  if (letters / t.length < 0.6) return true
  if (t.split(/\s+/).filter((w) => /[A-Za-z]{2,}/.test(w)).length < 2) return true
  if ((t.match(/[^A-Za-z0-9 ,.'"!?:;()\-]/g) || []).length > 2) return true
  if (/^(unit|lesson|module|section)\b[\s\dA-Za-z]{0,20}$/i.test(t)) return true
  if (/^\d{1,2}\s+[A-Z][^.!?]{0,30}$/.test(t)) return true
  if (/^(listen|read|look|say|point|write|choose|match|tick|circle|act|sing|repeat|work in|work with|ask|answer|talk|discuss|think|fill|complete|draw|colour|color|trace|number|count|play|game|song|chant|revision|activity|project|let.?s|step\s*\d|now\s+(look|listen|read))/i.test(t)) return true
  return false
}
function pageSentences(page) {
  const out = []
  const seen = new Set()
  const merged = []
  for (const line of page.split("\n").map((l) => l.replace(/\s+/g, " ").trim())) {
    if (isNoise(line)) continue
    const prev = merged[merged.length - 1]
    const continues = prev && !/[.!?…”’"']\s*$/.test(prev) && (/^[a-z,;]/.test(line) || /^[,.;!?)]/.test(line))
    if (continues) merged[merged.length - 1] = `${prev} ${line}`.trim()
    else merged.push(line)
  }
  for (const line of merged) {
    if (isNoise(line)) continue
    if (/英语\s*[一二三四五六七八九]?\s*年级/.test(line) && line.length < 30) continue
    for (const s of splitSentences(line)) {
      if (s.length < 3 || s.length > 220) continue
      if (!/[a-zA-Z]{2,}/.test(s)) continue
      const key = s.toLowerCase().replace(/[^a-z]/g, "")
      if (seen.has(key)) continue
      seen.add(key)
      out.push(s)
    }
  }
  return out
}
function splitSentences(line) {
  let s = line.replace(/\s+/g, " ").trim()
  if (!s) return []
  for (const a of ABBREV) s = s.replace(new RegExp(`\\b${a.replace(/\./g, "\\.")}\\.`, "g"), `${a}<DOT>`)
  s = s.replace(/(\d)\.(\d)/g, "$1<DOT>$2")
  const parts = s.split(/(?<=[.!?])\s+(?=["“'A-Z])/)
  return parts.map((p) => p.replace(/<DOT>/g, ".").trim()).filter(Boolean)
}
function isTocPage(page) {
  if (/目录|Contents/i.test(page)) return true
  const lines = page.split("\n").filter((l) => l.trim())
  const toc = lines.filter((l) => /[A-Za-z].*\s\d{1,3}$/.test(l.trim()) && !/[.!?…]$/.test(l.trim()))
  return lines.length > 0 && toc.length / lines.length > 0.35
}
// ——— 辅助逻辑结束 ———

const UNIT_RE = /^\s*(?:\d{1,3}\s+)?(UNIT|Unit|MODULE|Module)\s+(ONE|TWO|THREE|FOUR|FIVE|SIX|SEVEN|EIGHT|NINE|TEN|ELEVEN|TWELVE|[0-9]{1,2}|[IVX]{1,4})\b\s*[:：]?\s*(.*)$/i
const MODULE_RE = /^\s*(?:\d{1,3}\s+)?(Module|MODULE)\s+([0-9]{1,2})\b\s*[:：]?\s*(.*)$/
const ORDINAL = { one: "1", two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9", ten: "10", eleven: "11", twelve: "12" }

/** 主题可信度过滤：拒 CJK、音标斜杠、星号、Lesson/Module 编号串（目录表格与词表页的垃圾尾巴）。 */
function plausibleTheme(s) {
  const t = (s || "").replace(/\s+/g, " ").trim()
  if (!t || t.length < 3) return ""
  if (/[\u4e00-\u9fff]/.test(t)) return ""
  if (/\/|\*/.test(t)) return ""
  if (/Lesson\s*\d|Module\s*\d|Unit\s*\d/i.test(t)) return ""
  if (!/[A-Za-z]{3,}/.test(t)) return ""
  return t.replace(/[;；:：,，\.。]+$/, "").slice(0, 60)
}

/** 从目录页收集「单元号 → 主题」字典：running head 只有 Unit N 没主题时兜底。
 * 两种版式：① Unit N Theme 同行；② 「Unit N」行 + 下一行主题（冀教版目录是分栏表格，取 2+ 空格分栏第一段）。 */
function harvestUnitThemes(pages) {
  const themes = new Map()
  for (const p of pages) {
    if (!isTocPage(p)) continue
    const lines = p.split("\n")
    let pending = null
    for (let li = 0; li < lines.length; li++) {
      const line = lines[li]
      const m = line.match(/^\s*(?:\d{1,3}\s+)?(?:UNIT|Unit|MODULE|Module)\s+([0-9]{1,2}|ONE|TWO|THREE|FOUR|FIVE|SIX|SEVEN|EIGHT|NINE|TEN|ELEVEN|TWELVE)\b\s*[:：]?\s*(.*?)\s*\d{0,3}$/i)
      if (m) {
        const num = ORDINAL[m[1].toLowerCase()] ?? (Number.isFinite(Number(m[1])) ? String(Number(m[1])) : null)
        if (!num) continue
        // 多栏目录行（沪教）会在同一条 pdftotext 行里串进第二三栏，只取第一个 2+ 空格分隔的段；
        // 段内若夹 (p. N)，页码之后是其他栏内容，截断
        const seg0 = (m[2] ?? "").split(/\s{2,}/)[0] ?? ""
        const pm = seg0.match(/\(p\.?\s*\d+\)/i)
        const theme = plausibleTheme(pm ? seg0.slice(0, pm.index) : seg0)
        if (theme) themes.set(num, theme)
        pending = themes.has(num) ? null : num
        continue
      }
      if (pending != null) {
        // 主题在下一行：分栏版式取第一个非空列（2+ 空格分隔），再按 Lesson 边界截断；
        // 人教目录主题折行成「1 The/Changing/World」——续行若是纯大写开头短词则拼接
        const seg = line.split(/\s{2,}/).find((s) => s.trim()) ?? ""
        let cut = seg.split(/\bLesson\b/i)[0]
        const pm = cut.match(/\(p\.?\s*\d+\)/i)
        if (pm) cut = cut.slice(0, pm.index)
        for (let k = li + 1; k <= li + 2; k++) {
          const cont = (lines[k] ?? "").trim().split(/\s{2,}/)[0]?.trim() ?? ""
          if (/^[A-Z][a-zA-Z'!?&-]{1,14}$/.test(cont) && !/Unit|Lesson|Module/i.test(cont) && cut.split(" ").length < 4) cut += " " + cont
          else break
        }
        const theme = plausibleTheme(cut)
        if (theme && !themes.has(pending)) themes.set(pending, theme)
        pending = null
      }
    }
  }
  // 沪教四栏目录：左缘无缩进列才是单元真名（如「Amazing numbers」「Going on an exchange trip」），
  // Unit 行后的第一栏是阅读篇目名。标签行可距 Unit 行 6-8 行（栏目折行 + 空隙），折行时按「(p. N)」收尾拼接。
  const leftLabels = new Map()
  for (const p of pages) {
    if (!isTocPage(p)) continue
    const lines = p.split("\n")
    for (let li = 0; li < lines.length; li++) {
      const row = lines[li].match(/^\s*(?:\d{1,3}\s+)?(?:Unit|MODULE)\s+([0-9]{1,2})\b\s*[:：]?\s*\S.*\s{2,}\S/)
      if (!row) continue
      const num = String(Number(row[1]))
      if (leftLabels.has(num)) continue
      let acc = ""
      // 冀教多栏目录：Unit 行内「Lesson 1」列起点即主题列右界——下方行先按边界截断再取首段，
      // 否则相邻栏 Lesson 标题（Hello! / A trip to China）会串进主题（实测冀教七上/七下中毒）
      const lb = lines[li].search(/\bLesson\s*\d/i)
      const colCut = lb > 5 ? lb : lines[li].length
      for (let k = li + 1; k <= li + 15 && k < lines.length; k++) {
        const nl = (lines[k] ?? "").slice(0, colCut)
        if (!/^\S/.test(nl)) continue
        if (/Key question/i.test(nl) || /^\s*(?:Unit|MODULE)\s+[0-9]{1,2}\b/.test(nl)) break
        const seg = (nl.split(/\s{2,}/)[0] ?? "").trim()
        if (!seg) continue
        const hasPage = /\(p\.?\s*\d+\)/i.test(seg)
        // (p. N) 是左缘标签的收尾标记：同段页码之后的文字属于其他栏（如阅读栏「chance for students」），截断
        const pm = seg.match(/\(p\.?\s*\d+\)/i)
        const piece = (pm ? seg.slice(0, pm.index) : seg).replace(/\s*•\s*$/, "").trim()
        // 纯页码/页码区间段（冀教目录的「1-16」列）不拼进主题
        if (piece && !/^[\d\s.-]+$/.test(piece)) acc = acc ? `${acc} ${piece}` : piece
        if (hasPage) break
        if (acc.split(" ").length >= 6) break
      }
      const label = acc.replace(/\s*•\s*$/, "").trim()
      // 存归一后的值（plausibleTheme 会折叠空白/剥尾标点），不存原始拼接串
      const norm = plausibleTheme(label)
      if (norm) leftLabels.set(num, norm)
    }
  }
  for (const [n, t] of leftLabels) themes.set(n, t)
  return themes
}

/** 每页找单元头：返回 null 或 {kind, num, tail}。目录页跳过（主题另从目录收）；尾部的孤立页码剥掉。 */
function detectUnitInfo(pages) {
  return pages.map((p) => {
    if (isTocPage(p)) return null
    const lines = p.split("\n")
    for (let li = 0; li < lines.length; li++) {
      const line = lines[li]
      const m = line.match(UNIT_RE) || line.match(MODULE_RE)
      if (m) {
        const kind = m[1].toUpperCase() === "MODULE" ? "Module" : "Unit"
        const numRaw = m[2].toLowerCase()
        const num = ORDINAL[numRaw] ?? (/^[0-9]+$/.test(numRaw) ? String(Number(numRaw)) : null)
        if (!num) return null // 罗马数字等不认识的编号不动
        // running head 行若串进页面其他栏目（2+ 空格），只取第一段
        const tailSeg = (m[3] || "").split(/\s{2,}/)[0] ?? ""
        const tail = plausibleTheme(tailSeg)
        return { kind, num, tail }
      }
      // 堆叠式单元头（科普版/人教版）：裸 UNIT 行 + 相邻 1-3 行的「N 主题」或「N」
      // （科普 opener 的 UNIT 与主题行隔两个空行；人教 opener 主题折行「1 The Changing/World」需续行拼接）。
      // 北师大版 running head 是竖排散字 + 练习指令行（"3 Tell a tpartner"）会伪装成单元号，故拒绝练习动词开头。
      const bare = line.match(/^\s*(?:\d{1,3}\s+)?(UNIT|Unit|MODULE|Module)\s*[:：]?\s*$/)
      if (bare) {
        const kind = bare[1].toUpperCase() === "MODULE" ? "Module" : "Unit"
        for (let d = 1; d <= 3; d++) {
          for (const j of [li + d, li - d]) {
            const nl = lines[j] ?? ""
            const pure = nl.match(/^\s*(\d{1,2})\s*[:：]?\.?\s*$/)
            if (pure) return { kind, num: String(Number(pure[1])), tail: "" }
            const cand = nl.match(/^\s*(\d{1,2})\s*[:：]?\s*(\S.*)$/)
            if (!cand) continue
            // 该行若串进页面其他栏目（2+ 空格），只取第一段
            let tail = plausibleTheme((cand[2] ?? "").split(/\s{2,}/)[0] ?? "")
            if (tail && /^(Tell|Ask|Answer|Discuss|Share|Practice|Choose|Check|Find|Draw|Compare|Think|Say|Retell|Report|Interview|Complete|Match|Listen|Read|Look|Circle|Write|Talk|Fill)\b/i.test(tail)) tail = ""
            if (tail && /^[A-Z]/.test(tail) && tail.split(" ").length <= 6) {
              if (tail.split(" ").length < 3) {
                for (let k = j + 1; k <= j + 2 && tail.split(" ").length < 3; k++) {
                  const cont = (lines[k] ?? "").trim().split(/\s{2,}/)[0]?.trim() ?? ""
                  if (/^[A-Z][a-zA-Z'!?&-]*(\s+[A-Z][a-zA-Z'!?&-]*)*$/.test(cont) && !/Unit|Lesson|Module|Big Question/i.test(cont)) tail += " " + cont
                  else break
                }
              }
              return { kind, num: String(Number(cand[1])), tail }
            }
          }
        }
      }
    }
    return null
  })
}

/** 「页 → 单元」映射：正文范围内逐页携带最近的单元头。返回 {start,end,map:unitName[]} */
function pageUnitMap(pages) {
  let start = 0
  for (let i = 0; i < pages.length; i++) {
    if (isTocPage(pages[i])) continue
    if (/版权|前言|Preface|Contents|目录|致谢|Acknowledg/i.test(pages[i])) continue
    if (/CIP|图书在版编目|ISBN\s*978|版权所有|出版发行|定价|Printed in/i.test(pages[i])) continue
    if (pageSentences(pages[i]).length >= 8) { start = i; break }
  }
  // 词表/附录断尾：关键词必须出现在页的前几行，且该页几乎无正文句子
  // （单元内的 Vocabulary 小节标题会误触发，实测沪教八上正文被截到 p29）
  let end = pages.length
  for (let i = start + 6; i < pages.length; i++) {
    const head = pages[i].split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 3).join(" ")
    if (/词汇表|生词表|单词表|Vocabulary|Word List|附录|Appendix|Notes to the Texts|Vocabulary in Each Unit|Words in Each Unit|Useful Expressions/i.test(head) && pageSentences(pages[i]).length < 5) { end = i; break }
  }
  const themes = harvestUnitThemes(pages)
  const info = detectUnitInfo(pages)
  const map = new Array(pages.length).fill(null)
  let carry = null
  for (let i = start; i < end; i++) {
    if (info[i]) {
      // carry 合并：running head 只有编号没有主题时，保留上一个同名单元的主题
      if (carry && carry.kind === info[i].kind && carry.num === info[i].num && carry.tail && !info[i].tail) {
        carry = { ...info[i], tail: carry.tail }
      } else carry = info[i]
    }
    if (carry) {
      const tail = carry.tail || themes.get(carry.num) || ""
      map[i] = tail ? `${carry.kind} ${carry.num} ${tail}` : `${carry.kind} ${carry.num}`
      if (process.env.RETITLE_DEBUG && /\s{2,}/.test(map[i])) console.log(`  [debug3] p${i + 1} themeMap codes=${[...(themes.get(carry.num) ?? "")].map((c) => c.codePointAt(0).toString(16)).join(" ")}`)
    } else map[i] = null
  }
  const distinct = new Set(map.filter(Boolean))
  if (process.env.RETITLE_DEBUG) map.forEach((v, k) => { if (v && /\s{2,}/.test(v)) console.log(`  [debug2] p${k + 1}: ${JSON.stringify(v)}`) })
  if (process.env.RETITLE_DEBUG) console.log("  [debug] map:", map.slice(start, Math.min(start + 30, end)).map((v, k) => `${start + k + 1}:${v ?? "·"}`).join(" | "))
  return { start, end, map, unitCount: distinct.size }
}

const parseLessonRange = (title) => {
  const m = title.match(/p(\d+)(?:-(\d+))?/)
  if (!m) return null
  const a = Number(m[1])
  const b = m[2] ? Number(m[2]) : a
  return { a, b, str: a === b ? `p${a}` : `p${a}-${b}` }
}

// 标题质量：`Unit N 主题 · pX-Y` 优于 `Unit N · pX-Y` 优于 `正文 · pX-Y`。
// 同书多年度版映射同一门课，每班次两份 PDF 都会重算比较，必须防降级。
const unitLabelOf = (title) => {
  const m = title.match(/^(Unit\s*\d+[^·]*?)\s*·/) || title.match(/^(Unit\s*\d+)\s*$/i)
  return m ? m[1].trim() : null
}
const hasTheme = (label) => !!label && !/^Unit\s*\d+$/i.test(label)

function scanBooks(root) {
  const books = []
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      if (name.startsWith(".")) continue
      const p = join(dir, name)
      const st = statSync(p)
      if (st.isDirectory()) walk(p)
      else if (name.toLowerCase().endsWith(".pdf")) books.push(p)
    }
  }
  walk(root)
  return books.map((path) => {
    const rel = path.slice(root.length + 1).split("/")
    // 新布局：英语/<版本>/<年级>/<册次>/xx.pdf（无学段层，学段由年级推断）
    const editionFolder = rel[1] ?? "unknown"
    const gradeFolder = rel[2] ?? "unknown"
    const term = rel[3] ?? "unknown"
    return { path, editionFolder, gradeFolder, term, gradeKey: GRADE_FOLDER_MAP[gradeFolder] ?? null, versionKeys: VERSION_FOLDER_MAP[editionFolder] ?? null }
  })
}

async function main() {
  let books = scanBooks(ROOT)
  if (ONLY) books = books.filter((b) => b.editionFolder.includes(ONLY))
  console.log(`PDF ${books.length} 本（root=${ROOT}${APPLY ? "，APPLY" : "，dry-run"}）`)

  const db = await mysql.createConnection(process.env.DATABASE_URL)
  const plan = []
  let changedTotal = 0

  for (const book of books) {
    if (!book.versionKeys || !book.gradeKey) {
      console.log(`  跳过（目录无法识别）：${book.path.slice(ROOT.length + 1)}`)
      continue
    }
    let pages = []
    try {
      const txt = execFileSync("pdftotext", ["-layout", book.path, "-"], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024, timeout: 180000 })
      pages = txt.split("\f")
      const textChars = txt.replace(/\s+/g, "").length
      if (textChars < 2000) {
        console.log(`  跳过（无文字层/扫描件，需 OCR）：${book.path.slice(ROOT.length + 1)}`)
        continue
      }
    } catch (err) {
      console.log(`  跳过（pdftotext 失败：${err.message}）：${book.path.slice(ROOT.length + 1)}`)
      continue
    }
    const { start, end, map, unitCount } = pageUnitMap(pages)
    if (unitCount < 3) {
      console.log(`  跳过（单元头不足，只检出 ${unitCount} 个）：${book.path.slice(ROOT.length + 1)}`)
      continue
    }
    if (VERBOSE) {
      const seen = [...new Set(map.filter(Boolean))]
      console.log(`    单元头（${seen.length}）：${seen.join(" | ")}`)
    }

    // 课程匹配：2026 未发布同步课，版本 key 命中，年级+册次都对上
    const verList = book.versionKeys
    const [courses] = await db.query(
      `SELECT id, title, textbook_version, sub_category_key FROM courses
       WHERE category_key='school_sync' AND edition_tag='2026' AND deleted_at IS NULL
         AND sub_category_key = ?
         AND textbook_version IN (?)
         AND title LIKE ?`,
      [book.gradeKey, verList, `%${book.term}%`],
    )
    if (!courses.length) {
      console.log(`  未找到课程：${book.editionFolder}/${book.gradeFolder}/${book.term}（单元 ${unitCount} 个）`)
      continue
    }

    let bestCourse = null
    let bestStats = null
    for (const course of courses) {
      const [lessons] = await db.query(
        `SELECT id, title, sort_order FROM lessons WHERE course_id=? AND deleted_at IS NULL ORDER BY sort_order`,
        [course.id],
      )
      const withRange = lessons.map((l) => ({ l, range: parseLessonRange(l.title) })).filter((x) => x.range)
      const inBody = withRange.filter((x) => x.range.a - 1 >= start && x.range.b - 1 < end)
      const mapped = inBody.filter((x) => {
        const counts = new Map()
        for (let p = x.range.a - 1; p <= x.range.b - 1; p++) {
          const u = map[p]
          if (u) counts.set(u, (counts.get(u) ?? 0) + 1)
        }
        if (!counts.size) return false
        const sorted = [...counts.entries()].sort((x1, x2) => x2[1] - x1[1])
        return sorted[0][1] > (x.range.b - x.range.a + 1) / 2
      })
      const withUnit = mapped.filter((x) => map[Math.min(x.range.b - 1, end - 1)] ?? map[x.range.a - 1])
      const score = withRange.length ? mapped.length / withRange.length : 0
      if (!bestCourse || mapped.length > bestStats.mapped) {
        bestCourse = { course, lessons }
        bestStats = { withRange: withRange.length, mapped: mapped.length, withUnit: withUnit.length, score }
      }
    }
    const { course, lessons } = bestCourse
    const entry = {
      pdf: book.path.slice(ROOT.length + 1),
      course: { id: course.id, title: course.title, version: course.textbook_version },
      bodyPages: [start + 1, end],
      unitCount,
      lessons: lessons.length,
      stats: bestStats,
      renames: [],
      candidates: courses.length > 1 ? courses.map((c) => c.title) : undefined,
    }
    for (const l of lessons) {
      const range = parseLessonRange(l.title)
      if (!range) continue
      if (range.a - 1 < start || range.b - 1 >= end) continue
      const counts = new Map()
      for (let p = range.a - 1; p <= range.b - 1; p++) {
        const u = map[p]
        if (u) counts.set(u, (counts.get(u) ?? 0) + 1)
      }
      if (!counts.size) continue
      const sorted = [...counts.entries()].sort((x1, x2) => x2[1] - x1[1])
      if (sorted[0][1] <= (range.b - range.a + 1) / 2) continue // 跨单元无明显多数，不动
      const newTitle = `${sorted[0][0]} · ${range.str}`
      // 多年度版竞写防降级：候选无主题而库内已带主题时保留库内更优标题
      if (!hasTheme(sorted[0][0]) && hasTheme(unitLabelOf(l.title))) continue
      if (newTitle !== l.title) entry.renames.push({ id: l.id, old: l.title, new: newTitle })
    }
    changedTotal += entry.renames.length
    plan.push(entry)
    console.log(
      `  ${book.editionFolder}/${book.gradeFolder}/${book.term} → ${course.title.slice(0, 30)} | 正文p${start + 1}-${end} 单元${unitCount} 课时${entry.lessons} 区间映射${bestStats.mapped}/${bestStats.withRange} 可改名${entry.renames.length}`,
    )
  }

  // Track B：与 PDF 无关的库内标题归一
  if (TRACK_B) {
    const [rows] = await db.query(
      `SELECT id, title, course_id FROM lessons WHERE deleted_at IS NULL
         AND course_id IN (SELECT id FROM courses WHERE category_key='school_sync' AND edition_tag='2026' AND deleted_at IS NULL)
         AND (title LIKE '%【例句】%' OR title REGEXP 'UNIT (ONE|TWO|THREE|FOUR|FIVE|SIX|SEVEN|EIGHT|NINE|TEN|ELEVEN|TWELVE) ')`,
    )
    const tbEntry = { pdf: "(track-b 库内归一)", renames: [] }
    for (const r of rows) {
      let t = r.title.replace(/-{1,2}Lesson\s*\d+-【例句】$/i, "").replace(/【例句】$/, "").trim()
      t = t.replace(/-{1,2}/g, " · ").replace(/\s*·\s*【/, " · 【").trim()
      t = t.replace(/^(UNIT|MODULE)\s+(ONE|TWO|THREE|FOUR|FIVE|SIX|SEVEN|EIGHT|NINE|TEN|ELEVEN|TWELVE)\b/i, (mm, kind, num) => `${kind.toUpperCase() === "MODULE" ? "Module" : "Unit"} ${ORDINAL[num.toLowerCase()]}${mm.slice(mm.indexOf(num) + num.length)}`)
      if (t !== r.title) tbEntry.renames.push({ id: r.id, old: r.title, new: t, course_id: r.course_id })
    }
    changedTotal += tbEntry.renames.length
    plan.push(tbEntry)
    console.log(`  track-b：可归一 ${tbEntry.renames.length} 条`)
  }

  const stamp = new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14)
  const planPath = `db-backup/retitle-plan-${stamp}.json`
  writeFileSync(planPath, JSON.stringify({ root: ROOT, apply: APPLY, plan }, null, 1))
  console.log(`\n计划：${plan.length} 本，可改名 ${changedTotal} 条 → ${planPath}`)
  if (APPLY && changedTotal) {
    const conn = await mysql.createConnection(process.env.DATABASE_URL)
    let ok = 0
    for (const entry of plan) {
      for (const r of entry.renames) {
        await conn.query(`UPDATE lessons SET title=? WHERE id=?`, [r.new, r.id])
        ok++
      }
    }
    await conn.end()
    console.log(`✓ 已更新 ${ok} 条课时标题`)
  }
  await db.end()
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
