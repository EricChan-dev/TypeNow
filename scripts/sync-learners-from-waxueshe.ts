#!/usr/bin/env tsx
/**
 * 用「哇学社」教材同步课的真实学习人数（human_num），按 1/10 重新初始化我们的
 * school_sync 课程学习人数（learner_count / usage_count）。
 *
 * Run: npx tsx scripts/sync-learners-from-waxueshe.ts [--apply]
 *   默认 dry：打印映射结果与分布预览，不写库；--apply 才落库（先备份到 db-backup/）。
 *
 * 数据来源（2026-10 抓取，公开接口，无需登录）：
 *   - db/waxueshe-textbook-tree.json  GET /api/v2/lesson_categories?type=1
 *     学段(id 2 小学/3 初中/4 小学五-四/5 初中五-四/6 高中) → 教材版本 → 年级叶子 id
 *   - db/waxueshe-lesson-mall.json    GET /api/v2/lesson_mall?lesson_category_id=0&mode=0&type=1
 *     教材课（type===1）的 name / lesson_category_id（=年级叶子 id）/ human_num / course_num
 *
 * 口径：
 *   - 新学习人数 = round(哇学社 human_num × 0.1 × jitter)，jitter ∈ [0.95, 1.05]，
 *     由课程 id 的 SHA-256 派生 → 同一份数据重复跑结果一致。
 *   - usage_count ≈ 学习人数 × 0.55~0.9（与 seed-engagement.ts 同口径）。
 *   - **不做全量模拟**：匹配不上的课程保持原值（vocational / big_cat / 无年级 / 无版本 一律跳过）。
 *
 * 匹配规则（保守优先，宁缺勿错）：
 *   1. 学段必须一致（我们 小学/初中/高中 ↔ 哇学社 同名学段，五四制单列）；
 *   2. 版本必须落在我们 textbook_version 对应的候选名单里（见 buildCandidates）；
 *   3. 小学/初中：年级必须相等（sub_category_key 优先，其次标题里的「X年级 / X上 / X下」）；
 *   4. 高中：按 必修/选修（选必）对齐，带序号（选必三→选修3）时必须相等；
 *   5. 上下册：双方都有时必相等；
 *   6. 同分按 章节数 desc → 学习人数 desc → 哇学社 id asc 取第一条，并记录分数便于抽查。
 */

import { config } from "dotenv"
import { createHash } from "crypto"
import { mkdirSync, readFileSync, writeFileSync } from "fs"
import { dirname, join } from "path"
import { fileURLToPath } from "url"
import mysql from "mysql2/promise"

const __dirname = dirname(fileURLToPath(import.meta.url))
config({ path: join(__dirname, "..", ".env.local") })

const APPLY = process.argv.includes("--apply")
/** 折算系数：新学习人数 = 哇学社 human_num × RATIO。默认 0.1；可用 --ratio=0.3333 改成「约对方 1/3」。 */
const ratioArg = process.argv.find((a) => a.startsWith("--ratio="))
const RATIO = ratioArg ? Number(ratioArg.slice("--ratio=".length)) : 0.1
if (!Number.isFinite(RATIO) || RATIO <= 0 || RATIO > 10) {
  console.error(`--ratio 需为 (0, 10] 之间的数字，收到：${ratioArg}`)
  process.exit(1)
}
/**
 * 离线审阅：--courses=<json> 用本地导出的课程行替代 MySQL 读取（仅限 dry-run）。
 * 用于数据库不允许本机直连时，先看 1/3 口径的落点再决定是否上机执行。
 */
const coursesArg = process.argv.find((a) => a.startsWith("--courses="))
const COURSES_FILE = coursesArg ? coursesArg.slice("--courses=".length) : null
if (COURSES_FILE && APPLY) {
  console.error("--courses 只用于 dry-run 审阅；落库必须直连数据库（去掉 --courses，加 --apply）")
  process.exit(1)
}
/**
 * 匹配不上的课程（哇学社没有对应课程）压低到 1~UNMATCHED_LEARNER_MAX。
 * 已映射课程中位 11、p25 8，所以压到 1~4 后 93% 的已映射课程都排在它们前面，
 * 「最热门」榜单由有哇学社参照的课程主导。仍保留 1~4 而不是统一 1，
 * 是为了让它们之间也有自然高低差，不出现一整屏并列。
 */
const UNMATCHED_LEARNER_MAX = 4
const TREE_FILE = join(__dirname, "..", "db", "waxueshe-textbook-tree.json")
const MALL_FILE = join(__dirname, "..", "db", "waxueshe-lesson-mall.json")
const BACKUP_DIR = join(__dirname, "..", "db-backup")

const STAMP = new Date().toISOString().replace(/[-:]/g, "").replace(/\..+$/, "").replace("T", "-")

// ───────────────────────────── 哇学社数据 ─────────────────────────────

interface TreeGrade { id: number; name: string }
interface TreeVersion { id: number; name: string; threeList?: TreeGrade[] }
interface TreeStage { id: number; name: string; twoList?: TreeVersion[] }
interface TreeResp { code: number; msg: string; data: TreeStage[] }

interface MallItem {
  id: number
  name: string
  lesson_category_id?: number
  type?: number
  human_num?: number
  course_num?: number
}

interface Leaf {
  leafId: number
  stage: string
  version: string
  rawVersion: string
  gradeNum: number | null
  kind: "必修" | "选修" | null
}

interface TheirItem {
  id: number
  name: string
  clean: string
  human: number
  chapters: number
  leaf: Leaf
  sem: Sem | null
  bookNum: number | null
  /** 条目名里写明的年级（哇学社有不少条目挂错年级叶子，名称比叶子可信） */
  gradeNum: number | null
}

type Sem = "up" | "down"

const CN_NUM: Record<string, number> = {
  一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10,
}

function cnToNum(s: string): number | null {
  if (/^\d+$/.test(s)) return parseInt(s, 10)
  if (s === "十") return 10
  const m = s.match(/^十([一二三四五六七八九])$/)
  if (m) return 10 + (CN_NUM[m[1]] ?? 0)
  return CN_NUM[s] ?? null
}

/** 版本名归一：去空白，剥掉末尾「陈主编 / 孙主编」这类主编后缀。 */
function normVersion(raw: string): string {
  return raw.replace(/\s+/g, "").replace(/[\u4e00-\u9fa5]{1,2}主编$/, "")
}

function normGradeName(raw: string): string {
  // 树里有错字「七年纪 / 五年纪」，只把「X年纪」改成「X年级」，不能全局替换「纪→年」
  return raw.replace(/\s+/g, "").replace(/([一二三四五六七八九])年纪/g, "$1年级")
}

const tree = JSON.parse(readFileSync(TREE_FILE, "utf8")) as TreeResp
const mall = JSON.parse(readFileSync(MALL_FILE, "utf8")) as MallItem[]

const leaves: Leaf[] = []
const versionIndex: { stage: string; name: string; raw: string }[] = []

for (const stage of tree.data) {
  for (const v of stage.twoList ?? []) {
    const name = normVersion(v.name)
    versionIndex.push({ stage: stage.name, name, raw: v.name })
    for (const g of v.threeList ?? []) {
      const gn = normGradeName(g.name)
      const gm = gn.match(/([一二三四五六七八九]|\d+)年级/)
      const kind: Leaf["kind"] = /选择性必修|选修/.test(gn) ? "选修" : /必修/.test(gn) ? "必修" : null
      leaves.push({
        leafId: g.id,
        stage: stage.name,
        version: name,
        rawVersion: v.name,
        gradeNum: gm ? cnToNum(gm[1]) : null,
        kind,
      })
    }
  }
}

const leafById = new Map<number, Leaf>(leaves.map((l) => [l.leafId, l]))

/** 在指定学段里找版本（子串匹配，兼容全半角括号与主编后缀差异），保持树里的顺序。 */
function VAll(stageSub: string, verSub: string): { stage: string; name: string }[] {
  const seen = new Set<string>()
  const out: { stage: string; name: string }[] = []
  for (const v of versionIndex) {
    if (!v.stage.includes(stageSub)) continue
    if (!(v.name.includes(verSub) || v.raw.includes(verSub))) continue
    const key = `${v.stage}|${v.name}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push({ stage: v.stage, name: v.name })
  }
  return out
}

// ───────────────────────────── 我们的标题解析 ─────────────────────────────

type Stage = "primary" | "junior" | "senior"

interface OurInfo {
  stage: Stage | null
  gradeNum: number | null
  kind: "必修" | "选修" | null
  kindNum: number | null
  sem: Sem | null
}

function parseOwn(title: string): { clean: string; info: OurInfo } {
  // 「1年纪」「五年纪」这类错字先归一，否则年级解析不到
  const clean = title.replace(/\s+/g, "").replace(/([一二三四五六七八九\d])年纪/g, "$1年级")

  let sem: Sem | null = null
  const semM = clean.match(/上册|（上）|\(上\)|上学期/)
  if (semM) sem = "up"
  else if (/下册|（下）|\(下\)|下学期/.test(clean)) sem = "down"
  else {
    const bare = clean.match(/[（(](上|下)[）)]/)
    if (bare) sem = bare[1] === "上" ? "up" : "down"
  }

  let gradeNum: number | null = null
  const g1 = clean.match(/([一二三四五六七八九])年级/)
  if (g1) gradeNum = cnToNum(g1[1])
  if (gradeNum == null) {
    const g2 = clean.match(/([一二三四五六七八九\d])\s*[（(]\s*(上|下)?\s*[）)]/)
    if (g2) {
      gradeNum = cnToNum(g2[1])
      if (!sem && g2[2]) sem = g2[2] === "上" ? "up" : "down"
    }
  }
  if (gradeNum == null) {
    const g3 = clean.match(/(\d)([上下])/) ?? clean.match(/([一二三四五六七八九])([上下])/)
    if (g3) {
      gradeNum = cnToNum(g3[1])
      if (!sem) sem = g3[2] === "上" ? "up" : "down"
    }
  }

  let kind: "必修" | "选修" | null = null
  let kindNum: number | null = null
  const k = clean.match(/(选择性必修|选必|选修|必修)(?:第)?([一二三四五六七八九十\d]+)?/)
  if (k) {
    kind = k[1].startsWith("选") ? "选修" : "必修"
    kindNum = k[2] ? cnToNum(k[2]) : null
  }

  return { clean, info: { stage: null, gradeNum, kind, kindNum, sem } }
}

function stageFromSub(sub: string | null): Stage | null {
  if (!sub) return null
  const g = sub.match(/^grade_([1-9])$/)
  if (g) {
    const n = parseInt(g[1], 10)
    return n <= 6 ? "primary" : "junior"
  }
  if (sub === "high_school") return "senior"
  return null
}

// ───────────────────────────── 候选 (学段, 版本) ─────────────────────────────

interface Cand { stage: string; version: string }

function buildCandidates(verKey: string | null, clean: string, info: OurInfo): Cand[] {
  const out: Cand[] = []
  const push = (arr: { stage: string; name: string }[]): void => {
    for (const a of arr) {
      if (!out.some((o) => o.stage === a.stage && o.version === a.name)) {
        out.push({ stage: a.stage, version: a.name })
      }
    }
  }
  const has = (re: RegExp): boolean => re.test(clean)
  const v = (verKey ?? "").toLowerCase()

  switch (v) {
    case "pep": {
      if (info.stage === "senior") { push(VAll("高中", "人教版")); break }
      if (info.stage === "junior") { push(VAll("初中", "人教版")); break }
      // 注意：不能用「一年级起点」做子串——冀教版也有「一年级起点」版本，会串版本
      const yiqi = VAll("小学", "人教版（一年级起点）")
      const pep = VAll("小学", "PEP")
      if (has(/精通/)) { push(VAll("小学", "人教版（精通）")); break }
      if (has(/大同/)) { push(VAll("小学", "人教大同版")); break }
      if (has(/新起点|一起点/)) { push(yiqi); push(pep) }
      else if (has(/PEP|三起|三年级起点/) || (info.gradeNum != null && info.gradeNum >= 3)) { push(pep); push(yiqi) }
      else { push(yiqi); push(pep) }
      push(VAll("小学", "人教版（精通）"))
      push(VAll("小学", "人教大同版"))
      break
    }
    case "fltrp": {
      if (info.stage === "senior") { push(VAll("高中", "外研")); break }
      if (info.stage === "junior") { push(VAll("初中", "外研")); break }
      const sanqi = VAll("小学", "新标准三起")
      const yiqi = VAll("小学", "新标准一起")
      if (has(/新交际/)) { push(VAll("小学", "新交际")); push(sanqi); push(yiqi); break }
      if (has(/Join/i)) { push(VAll("小学", "Join")); push(sanqi); push(yiqi); break }
      if (has(/新启航/)) { push(VAll("小学", "新启航")); push(sanqi); push(yiqi); break }
      if (has(/一起点|一年级起点/)) { push(yiqi); push(sanqi); break }
      if (has(/三起|三年级起点/)) { push(sanqi); push(yiqi); break }
      push(sanqi)
      push(yiqi)
      push(VAll("小学", "新交际"))
      push(VAll("小学", "Join"))
      push(VAll("小学", "新启航"))
      push(VAll("小学", "孙主编"))
      push(VAll("小学", "张主编"))
      break
    }
    case "yilin": {
      if (info.stage === "senior") push(VAll("高中", "译林"))
      else if (info.stage === "junior") push(VAll("初中", "译林"))
      else push(VAll("小学", "译林"))
      break
    }
    case "luke": { push(VAll("五-四", "鲁科")); break }
    case "lujiao": { push(VAll("五-四", "鲁教")); break }
    case "bnup": {
      if (info.stage === "senior") push(VAll("高中", "北师大"))
      else if (info.stage === "junior") push(VAll("初中", "北师大"))
      else if (has(/一起/)) push(VAll("小学", "北师大版（一起）"))
      else if (has(/三起/)) push(VAll("小学", "北师大版（三起）"))
      else push(VAll("小学", "北师大"))
      break
    }
    case "shsj": {
      if (info.stage === "senior") push(VAll("高中", "沪教"))
      else if (info.stage === "junior") push(VAll("初中", "沪教"))
      else push(VAll("小学", "沪教"))
      break
    }
    case "hebei": {
      if (info.stage === "senior") push(VAll("高中", "冀教"))
      else if (info.stage === "junior") push(VAll("初中", "冀教"))
      else if (has(/一起/)) push(VAll("小学", "冀教版（一年级起点）"))
      else if (has(/三起/)) push(VAll("小学", "冀教版（三年级起点）"))
      else push(VAll("小学", "冀教"))
      break
    }
    case "beijing": { push(VAll("小学", "北京版")); break }
    case "oxford_sh": { push(VAll("小学", "牛津上海")); break }
    case "kepu": {
      if (info.stage === "junior") push(VAll("初中", "仁爱"))
      else push(VAll("小学", "科普版"))
      break
    }
    case "renai": { push(VAll("初中", "仁爱")); break }
    case "fujian": { push(VAll("小学", "闽教")); break }
    case "jiaoke": {
      if (info.stage === "junior") push(VAll("五-四", "教科"))
      else push(VAll("小学", "教科"))
      break
    }
    case "yueren": { push(VAll("小学", "粤人")); break }
    case "chongqing": {
      if (info.stage === "senior") push(VAll("高中", "重庆"))
      else if (info.stage === "junior") push(VAll("初中", "重庆"))
      else push(VAll("小学", "重庆"))
      break
    }
    case "shanlv": { push(VAll("小学", "陕旅")); break }
    default: {
      // other：标题里直接出现的版本名（≥3 字）+ 特殊简称
      const SKIP = /^(其他|课外阅读|等级考试|新视野|盲校.*)$/
      for (const vi of versionIndex) {
        if (SKIP.test(vi.name)) continue
        const core = vi.name.replace(/[（）()·]/g, "")
        if (core.length < 3) continue
        if (clean.includes(core)) push([{ stage: vi.stage, name: vi.name }])
      }
      const hints: [RegExp, string, string][] = [
        [/新起点/, "小学", "人教版（一年级起点）"],
        [/精通/, "小学", "人教版（精通）"],
        [/大同/, "小学", "人教大同版"],
        [/仁爱/, "初中", "仁爱"],
        [/PEP/i, "小学", "PEP"],
        [/清华/, "小学", "清华"],
        [/牛津上海/, "小学", "牛津上海"],
        [/剑桥/i, "小学", "剑桥"],
        [/湘少/, "小学", "湘少"],
        [/湘鲁/, "小学", "湘鲁"],
        [/接力/, "小学", "接力"],
        [/辽宁师大/, "小学", "辽宁师大"],
        [/川教/, "小学", "川教"],
        [/粤人/, "小学", "粤人"],
        [/重庆大学/, "初中", "重庆"],
      ]
      for (const [re, st, vs] of hints) if (re.test(clean)) push(VAll(st, vs))
      break
    }
  }
  return out
}

// ───────────────────────────── 哇学社条目索引 ─────────────────────────────

function parseTheirSem(clean: string): Sem | null {
  if (/上册|（上）|\(上\)|上学期/.test(clean)) return "up"
  if (/下册|（下）|\(下\)|下学期/.test(clean)) return "down"
  const bare = clean.match(/[（(](上|下)[）)]/)
  if (bare) return bare[1] === "上" ? "up" : "down"
  return null
}

function parseTheirBookNum(clean: string): number | null {
  const m = clean.match(/(?:选择性必修|选必|选修|必修)(?:第)?([一二三四五六七八九十\d]+)/)
  return m ? cnToNum(m[1]) : null
}

/**
 * 条目名里的年级。哇学社有相当多条目挂错年级叶子（如「外研社版（新标准一起）/二年级」
 * 叶子里放的是「三年级上册英语（外研版一起）」），所以名称里的年级优先于叶子年级。
 */
function parseTheirGrade(clean: string): number | null {
  const g1 = clean.match(/([一二三四五六七八九])年级/) ?? clean.match(/(\d)年级/)
  if (g1) return cnToNum(g1[1])
  const g2 = clean.match(/([一二三四五六七八九])(?:年级)?(上|下)册/) ?? clean.match(/(\d)(?:年级)?(上|下)册/)
  if (g2) return cnToNum(g2[1])
  return null
}

const theirByKey = new Map<string, TheirItem[]>()

for (const item of mall) {
  if (item.type !== 1) continue
  const leafId = item.lesson_category_id
  if (!leafId) continue
  const leaf = leafById.get(leafId)
  if (!leaf) continue
  const human = item.human_num ?? 0
  if (human <= 0) continue
  const clean = item.name.replace(/\s+/g, "")
  const key = `${leaf.stage}|${leaf.version}`
  const arr = theirByKey.get(key) ?? []
  arr.push({
    id: item.id,
    name: item.name,
    clean,
    human,
    chapters: item.course_num ?? 0,
    leaf,
    sem: parseTheirSem(clean),
    bookNum: parseTheirBookNum(clean),
    gradeNum: parseTheirGrade(clean),
  })
  theirByKey.set(key, arr)
}

// ───────────────────────────── 匹配 ─────────────────────────────

const KW = ["一起", "三起", "新起点", "精通", "大同", "新交际", "新标准", "join", "新启航", "五四", "五·四"]

interface Match { it: TheirItem; score: number; candIdx: number }

function matchCourse(clean: string, info: OurInfo, cands: Cand[]): Match | null {
  const lower = clean.toLowerCase()
  const scored: Match[] = []

  for (let i = 0; i < cands.length; i++) {
    const c = cands[i]
    const list = theirByKey.get(`${c.stage}|${c.version}`)
    if (!list) continue
    for (const it of list) {
      if (info.stage === "senior") {
        if (!it.leaf.kind) continue
        if (info.kind && it.leaf.kind !== info.kind) continue
        if (info.kindNum != null) {
          if (it.bookNum == null) continue
          if (it.bookNum !== info.kindNum) continue
        }
      } else {
        if (info.gradeNum == null) continue
        const itGrade = it.gradeNum ?? it.leaf.gradeNum
        if (itGrade !== info.gradeNum) continue
      }
      if (info.sem && it.sem && info.sem !== it.sem) continue
      let score = 0
      if (info.sem && it.sem) score += 4
      const itLower = it.clean.toLowerCase()
      for (const kw of KW) if (lower.includes(kw) && itLower.includes(kw)) score += 2
      score -= i * 0.5
      scored.push({ it, score, candIdx: i })
    }
  }

  if (!scored.length) return null
  scored.sort(
    (a, b) =>
      b.score - a.score ||
      b.it.chapters - a.it.chapters ||
      b.it.human - a.it.human ||
      a.it.id - b.it.id,
  )
  return scored[0]
}

// ───────────────────────────── 主流程 ─────────────────────────────

function rand01(seed: string, salt: string): number {
  const h = createHash("sha256").update(`${seed}|${salt}`).digest()
  return h.readUInt32BE(0) / 0x1_0000_0000
}

interface CourseRow {
  id: string
  title: string
  sub_category_key: string | null
  textbook_version: string | null
  learner_count: number
  usage_count: number
}

interface Planned {
  row: CourseRow
  wx: TheirItem
  score: number
  learner: number
  usage: number
}

interface Lowered {
  row: CourseRow
  learner: number
  usage: number
}

interface Unmatched {
  id: string
  title: string
  sub: string | null
  ver: string | null
  reason: string
}

/**
 * 离线读取课程行：给的是 docs/waxueshe-compare/typenow-course-catalog.json 这类导出。
 * textbook_version 该导出里没有，用 content-textbook-version.json（byVersion/ungraded）补；
 * 补不上的留 null，让 buildCandidates 退回按标题解析，与线上行为一致。
 */
function loadOfflineCourses(file: string): CourseRow[] {
  const raw = JSON.parse(readFileSync(file, "utf8"))
  const list = (Array.isArray(raw) ? raw : raw.courses) as Array<Record<string, unknown>>
  const verById = new Map<string, string>()
  try {
    const tv = JSON.parse(readFileSync(join(__dirname, "..", "content-textbook-version.json"), "utf8")) as {
      byVersion?: Record<string, unknown>
      ungraded?: Array<{ id: string; resolvedVersion?: string | null }>
    }
    for (const v of Object.values(tv.byVersion ?? {})) {
      if (!Array.isArray(v)) continue
      for (const it of v as Array<{ id: string; resolvedVersion?: string | null }>) {
        if (it?.id && it.resolvedVersion) verById.set(it.id, it.resolvedVersion)
      }
    }
    for (const it of tv.ungraded ?? []) {
      if (it?.id && it.resolvedVersion) verById.set(it.id, it.resolvedVersion)
    }
  } catch {
    // 没有这个文件就全按标题解析
  }
  return list
    .filter((c) => c.category_key === "school_sync" && Number(c.is_published) === 1)
    .map((c) => ({
      id: String(c.id),
      title: String(c.title),
      sub_category_key: (c.sub_category_key as string | null) ?? null,
      textbook_version: verById.get(String(c.id)) ?? null,
      learner_count: Number(c.learner_count ?? 0),
      usage_count: Number(c.usage_count ?? 0),
    }))
    .sort((a, b) => a.title.localeCompare(b.title))
}

async function main(): Promise<void> {
  let conn: mysql.Connection | null = null
  let courses: CourseRow[]
  if (COURSES_FILE) {
    courses = loadOfflineCourses(COURSES_FILE)
    console.log(`离线审阅：课程行来自 ${COURSES_FILE}（textbook_version 缺失时按标题解析）`)
  } else {
    conn = await mysql.createConnection(process.env.DATABASE_URL as string)
    const [rows] = await conn.query(
      `SELECT id, title, sub_category_key, textbook_version, learner_count, usage_count
         FROM courses
        WHERE category_key = 'school_sync'
          AND is_published = 1
          AND deleted_at IS NULL
        ORDER BY title`,
    )
    courses = rows as CourseRow[]
  }
  console.log(`\n${APPLY ? "APPLY" : "DRY-RUN"}  school_sync 已发布课程 ${courses.length} 门`)
  console.log(`哇学社教材课条目 ${[...theirByKey.values()].reduce((n, a) => n + a.length, 0)} 条\n`)

  const planned: Planned[] = []
  const unmatched: Unmatched[] = []
  const reasonTally = new Map<string, number>()

  for (const row of courses) {
    const { clean, info } = parseOwn(row.title)
    info.stage = stageFromSub(row.sub_category_key)

    const sub = row.sub_category_key
    if (sub === "vocational" || sub === "big_cat") {
      unmatched.push({ id: row.id, title: row.title, sub, ver: row.textbook_version, reason: sub })
      reasonTally.set(sub, (reasonTally.get(sub) ?? 0) + 1)
      continue
    }

    if (!info.stage) {
      if (info.kind) info.stage = "senior"
      else if (info.gradeNum != null) info.stage = info.gradeNum <= 6 ? "primary" : info.gradeNum <= 9 ? "junior" : null
    }

    const cands = buildCandidates(row.textbook_version, clean, info)
    if (!cands.length) {
      unmatched.push({ id: row.id, title: row.title, sub, ver: row.textbook_version, reason: "no-version-candidate" })
      reasonTally.set("no-version-candidate", (reasonTally.get("no-version-candidate") ?? 0) + 1)
      continue
    }
    if (info.stage !== "senior" && info.gradeNum == null) {
      unmatched.push({ id: row.id, title: row.title, sub, ver: row.textbook_version, reason: "no-grade" })
      reasonTally.set("no-grade", (reasonTally.get("no-grade") ?? 0) + 1)
      continue
    }

    const m = matchCourse(clean, info, cands)
    if (!m) {
      unmatched.push({ id: row.id, title: row.title, sub, ver: row.textbook_version, reason: "no-match" })
      reasonTally.set("no-match", (reasonTally.get("no-match") ?? 0) + 1)
      continue
    }

    const jitter = 0.95 + 0.1 * rand01(row.id, "wx-jitter")
    const learner = Math.max(1, Math.round(m.it.human * RATIO * jitter))
    const usage = Math.max(1, Math.round(learner * (0.55 + 0.35 * rand01(row.id, "usage"))))
    planned.push({ row, wx: m.it, score: m.score, learner, usage })
  }

  // ── 未匹配课程压低到 UNMATCHED_LEARNER_MAX 以下，保证已映射课程排在「最热门」前面
  const rowById = new Map(courses.map((c) => [c.id, c]))
  const lowered: Lowered[] = []
  for (const u of unmatched) {
    const row = rowById.get(u.id)
    if (!row) continue
    const base = 1 + Math.floor(rand01(row.id, "wx-low") * UNMATCHED_LEARNER_MAX)
    const learner = Math.max(1, Math.min(UNMATCHED_LEARNER_MAX, base))
    const usage = Math.max(1, Math.round(learner * (0.55 + 0.35 * rand01(row.id, "usage"))))
    lowered.push({ row, learner, usage })
  }

  // ── 预览
  const byStage = new Map<string, { n: number; oldSum: number; newSum: number }>()
  for (const p of planned) {
    const info = parseOwn(p.row.title).info
    const st = info.stage ?? (p.row.sub_category_key ?? "?")
    const b = byStage.get(st) ?? { n: 0, oldSum: 0, newSum: 0 }
    b.n += 1
    b.oldSum += p.row.learner_count
    b.newSum += p.learner
    byStage.set(st, b)
  }

  console.log("按学段：")
  for (const [st, b] of [...byStage.entries()].sort((a, b) => b[1].n - a[1].n)) {
    console.log(
      `  ${st.padEnd(10)} ${String(b.n).padStart(4)} 门   旧均值 ${(b.oldSum / b.n).toFixed(0).padStart(6)}   →   新均值 ${(b.newSum / b.n).toFixed(1)}`,
    )
  }

  const learners = planned.map((p) => p.learner).sort((a, b) => a - b)
  const q = (r: number): number => learners[Math.min(learners.length - 1, Math.floor(learners.length * r))] ?? 0
  console.log(
    `\n新学习人数：min ${q(0)} / p25 ${q(0.25)} / med ${q(0.5)} / p75 ${q(0.75)} / max ${q(0.999)}`,
  )

  console.log("\n匹配样例（按新学习人数 top 15）：")
  const top = [...planned].sort((a, b) => b.learner - a.learner).slice(0, 15)
  for (const p of top) {
    console.log(
      `  ${p.learner.toString().padStart(4)}  ${p.row.title.slice(0, 26).padEnd(28)} ← ${p.wx.name.slice(0, 24).padEnd(26)} human=${String(p.wx.human).padStart(5)} 章=${String(p.wx.chapters).padStart(3)} score=${p.score.toFixed(1)}`,
    )
  }

  const lowConf = planned.filter((p) => p.score < 4).sort((a, b) => a.score - b.score)
  console.log(`\n低置信匹配（score<4，无上下册对齐也无关键词加成）：${lowConf.length} 门，前 10：`)
  for (const p of lowConf.slice(0, 10)) {
    console.log(`  ${p.row.title.slice(0, 30).padEnd(32)} ← ${p.wx.name.slice(0, 26).padEnd(28)} score=${p.score.toFixed(1)}`)
  }

  console.log(`\n未匹配：${unmatched.length} 门（压低到 1~${UNMATCHED_LEARNER_MAX}）`)
  for (const [r, n] of [...reasonTally.entries()].sort((a, b) => b[1] - a[1])) {
    console.log(`  ${r.padEnd(22)} ${n}`)
  }
  console.log("未匹配样例（前 12）：")
  for (const u of unmatched.slice(0, 12)) {
    console.log(`  [${(u.sub ?? "-").padEnd(11)}${(u.ver ?? "-").padEnd(10)}] ${u.title.slice(0, 44)}`)
  }

  // ── 排序效果预览：合并后全库 top 15 应该全部来自已映射
  const merged = [
    ...planned.map((p) => ({ title: p.row.title, learner: p.learner, matched: true })),
    ...lowered.map((l) => ({ title: l.row.title, learner: l.learner, matched: false })),
  ].sort((a, b) => b.learner - a.learner)
  const matchedInTop = merged.slice(0, 15).filter((x) => x.matched).length
  console.log(`\n合并后「最热门」top 15 中已映射课程：${matchedInTop}/15`)
  for (const x of merged.slice(0, 6)) {
    console.log(`  ${String(x.learner).padStart(4)} ${x.matched ? "  " : "★ "} ${x.title.slice(0, 40)}`)
  }
  const loweredAbove = lowered.filter((l) => l.learner > 4).length
  console.log(`  未匹配中学习人数 >4 的：${loweredAbove} 门（应为 0）`)

  // ── 报告
  mkdirSync(BACKUP_DIR, { recursive: true })
  const reportFile = join(BACKUP_DIR, `waxueshe-learner-mapping-${STAMP}.json`)
  writeFileSync(
    reportFile,
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        ratio: RATIO,
        unmatchedLearnerMax: UNMATCHED_LEARNER_MAX,
        counts: { courses: courses.length, matched: planned.length, lowered: lowered.length, reasons: Object.fromEntries(reasonTally) },
        matched: planned.map((p) => ({
          ourId: p.row.id,
          ourTitle: p.row.title,
          sub: p.row.sub_category_key,
          version: p.row.textbook_version,
          oldLearner: p.row.learner_count,
          oldUsage: p.row.usage_count,
          newLearner: p.learner,
          newUsage: p.usage,
          score: p.score,
          wxId: p.wx.id,
          wxName: p.wx.name,
          wxHuman: p.wx.human,
          wxChapters: p.wx.chapters,
          wxVersion: p.wx.leaf.rawVersion,
          wxGrade: p.wx.leaf.stage,
        })),
        lowered: lowered.map((l) => ({
          ourId: l.row.id,
          ourTitle: l.row.title,
          sub: l.row.sub_category_key,
          version: l.row.textbook_version,
          oldLearner: l.row.learner_count,
          oldUsage: l.row.usage_count,
          newLearner: l.learner,
          newUsage: l.usage,
          reason: unmatched.find((u) => u.id === l.row.id)?.reason ?? "unknown",
        })),
        unmatched,
      },
      null,
      2,
    ),
  )
  console.log(`\n映射报告 → ${reportFile}`)

  if (!APPLY) {
    console.log("\nDRY-RUN：未写库。确认无误后加 --apply 落库。")
    await conn?.end()
    return
  }
  if (!conn) {
    console.error("落库需要数据库连接，当前是离线模式（--courses），已中止")
    process.exit(1)
  }

  // ── 备份（含被压低的未匹配课程）
  const backupFile = join(BACKUP_DIR, `learners-before-${STAMP}.json`)
  writeFileSync(
    backupFile,
    JSON.stringify(
      [
        ...planned.map((p) => ({
          id: p.row.id,
          title: p.row.title,
          learner_count: p.row.learner_count,
          usage_count: p.row.usage_count,
          kind: "matched",
        })),
        ...lowered.map((l) => ({
          id: l.row.id,
          title: l.row.title,
          learner_count: l.row.learner_count,
          usage_count: l.row.usage_count,
          kind: "lowered",
        })),
      ],
      null,
      2,
    ),
  )
  console.log(`\n备份 ${planned.length + lowered.length} 门旧值 → ${backupFile}`)

  // ── 写库
  await conn.beginTransaction()
  try {
    for (const p of planned) {
      await conn.execute(`UPDATE courses SET learner_count = ?, usage_count = ? WHERE id = ?`, [
        p.learner,
        p.usage,
        p.row.id,
      ])
    }
    for (const l of lowered) {
      await conn.execute(`UPDATE courses SET learner_count = ?, usage_count = ? WHERE id = ?`, [
        l.learner,
        l.usage,
        l.row.id,
      ])
    }
    await conn.commit()
  } catch (e) {
    await conn.rollback()
    throw e
  }

  const [check] = await conn.query(
    `SELECT COUNT(*) AS n, ROUND(AVG(learner_count),1) AS avg_l, MIN(learner_count) AS min_l, MAX(learner_count) AS max_l
       FROM courses WHERE category_key='school_sync' AND is_published=1 AND deleted_at IS NULL`,
  )
  console.log("写库完成，校验：", JSON.stringify(check))
  await conn.end()
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
