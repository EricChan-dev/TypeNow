/**
 * 课程分类迁移执行器（默认只读，--apply 才写库）
 *
 * 背景：课程广场新增「零基础」「背单词」两个大分类，需要把经人工审核的现有课程
 * 从原分类迁入。这是**生产库**上的写操作，而且本仓库生产库是唯一的库、没有 staging，
 * 所以整个脚本按「先看、再备份、后单事务」的顺序设计：
 *
 *   1. 默认只读：逐条连库 SELECT 当前值，打印「将更新 / 已在目标分类跳过 / 校验不通过」，
 *      不执行任何 UPDATE。
 *   2. --apply：先以独占模式（wx）写时间戳备份文件，备份失败就完全不碰数据库；
 *      然后在一个事务里逐条 `SELECT ... FOR UPDATE` 复核标题、原分类、发布与软删状态，
 *      用 Task 3 生成的参数化 UPDATE 写入；任何冲突或 affectedRows ≠ 1 都整笔回滚。
 *   3. --rollback <备份>：按备份逆向恢复，且**只回退当前分类仍等于迁移目标的行**，
 *      绝不覆盖迁移之后的人工调整。
 *
 * 校验规则与 SQL 生成**只有一份**，在 scripts/course-reclassification.ts：
 * `movesFromJson` 内部就会调用 `validateMoves`（见 scripts/course-reclassification.ts:201），
 * `moveStatement` 负责 null-safe 的参数化 UPDATE。本脚本不重抄任何一条。
 *
 * 用法：
 *   npx tsx scripts/reclassify-courses.ts [--input <清单>]            # 只读预览
 *   npx tsx scripts/reclassify-courses.ts [--input <清单>] --apply    # 备份 + 单事务写入
 *   npx tsx scripts/reclassify-courses.ts --rollback <备份文件>       # 逆向恢复
 *   npx tsx scripts/reclassify-courses.ts --help
 */

import fs from "node:fs"
import path from "node:path"
import { config as loadEnv } from "dotenv"
import { createConnection, type Connection } from "mysql2/promise"
import { moveStatement, movesFromJson, type CourseMove } from "./course-reclassification"

const ROOT = path.join(__dirname, "..")

// .env.local 只是「兜底来源」：dotenv 默认不覆盖进程里已存在的环境变量，
// 所以 `DATABASE_URL=... npx tsx ...` 传入的测试库优先，避免误连生产库。
loadEnv({ path: path.join(ROOT, ".env.local") })

const DEFAULT_INPUT = path.join(ROOT, "docs/superpowers/specs/course-reclassification-candidates.json")
const DEFAULT_BACKUP_DIR = path.join(ROOT, "db-backup")

/** courses 表里本脚本关心的列；其余列一律不读不写。 */
interface CourseRow {
  id: string
  title: string
  category_key: string | null
  sub_category_key: string | null
  is_published: number
  deleted_at: Date | string | null
}

/** 备份文件里的一行：既存「迁移前原值」也存「迁移目标值」，回滚时才能保护当前值。 */
interface BackupRow {
  id: string
  title: string
  fromCategory: string | null
  fromSubCategory: string | null
  toCategory: string
  toSubCategory: string
}

interface BackupFile {
  kind: "course-reclassification"
  createdAt: string
  input: string
  counts: { moves: number; willUpdate: number; already: number }
  rows: BackupRow[]
}

type Verdict =
  | { status: "update"; row: CourseRow }
  | { status: "already"; row: CourseRow }
  | { status: "conflict"; reason: string }

interface Args {
  input: string
  apply: boolean
  rollback: string | null
  backupDir: string
  help: boolean
}

const t0 = Date.now()
const P = (s: string) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0)}s] ${s}`)
const N = (n: unknown) => Number(n).toLocaleString("en-US")
/** null 与空串在展示上必须可区分：NULL 是「未分类」，空串是坏数据。 */
const fmt = (v: string | null) => (v === null ? "NULL" : JSON.stringify(v))

/** MySQL 的 `<=>` 语义：两边的 null 视为相等。JS 侧复核必须用同一口径。 */
const same = (a: string | null, b: string | null) => (a ?? null) === (b ?? null)

/** 非空字符串才返回其值，否则返回 null（用于校验不可信输入）。 */
function str(v: unknown): string | null {
  return typeof v === "string" && v.trim() !== "" ? v : null
}

/** 返回 string / null 表示合法；undefined 表示非法（既非字符串也非 null）。 */
function nullableStr(v: unknown): string | null | undefined {
  if (v === null || v === undefined) return null
  return typeof v === "string" ? v : undefined
}

const SELECT_ROW_BY_ID =
  "SELECT id, title, category_key, sub_category_key, is_published, deleted_at FROM courses WHERE id = ?"

async function rows<T>(c: Connection, sql: string, p?: unknown[]): Promise<T[]> {
  const [r] = await c.execute(sql, p)
  return r as T[]
}

function resolvePath(p: string): string {
  return path.isAbsolute(p) ? p : path.join(ROOT, p)
}

function maskUrl(url: string): string {
  return url.replace(/:\/\/([^:/@]+):[^@]*@/, "://$1:***@")
}

function dbUrl(): string {
  const url = process.env.DATABASE_URL
  if (!url) throw new Error("找不到 DATABASE_URL：请在 .env.local 配置，或用环境变量显式传入")
  return url
}

const HELP = `课程分类迁移执行器（TypeNow）

用法：
  npx tsx scripts/reclassify-courses.ts [--input <清单>]            # 只读预览（默认）
  npx tsx scripts/reclassify-courses.ts [--input <清单>] --apply    # 备份 + 单事务写入
  npx tsx scripts/reclassify-courses.ts --rollback <备份文件>       # 按备份逆向恢复
  npx tsx scripts/reclassify-courses.ts --help

参数：
  --input <path>       候选清单 JSON（默认 docs/superpowers/specs/course-reclassification-candidates.json）
  --apply              真正写库；不加时为只读预览，绝不写任何数据
  --rollback <path>    按备份文件逆向恢复分类
  --backup-dir <path>  备份目录（默认 db-backup/）
  相对路径一律按仓库根目录解析；--x=v 与 --x v 两种写法都支持。

安全提示：
  - 默认只读：预览逐条 SELECT 当前状态，不执行任何 UPDATE。
  - --apply 先用独占模式（wx）写时间戳备份，备份失败则不写库；备份路径会打印到日志。
  - --apply 是单个事务，逐条 SELECT ... FOR UPDATE 复核标题 / 原分类 / 软删 / 发布状态；
    不符或 affectedRows ≠ 1 一律整笔 ROLLBACK，退出码非 0。
  - 事务内复查「全部课程（deleted_at IS NULL）总数」与事务前一致、且每门课都落到目标分类，否则回滚。
  - --rollback 只回退「当前分类仍等于迁移目标」的行，迁移后的人工调整不会被覆盖。
  - 连接串取自 .env.local 的 DATABASE_URL；显式传入的同名环境变量优先（便于指向测试库）。
  - 生产库是唯一的库、没有 staging：确认清单与预览无误后再 --apply。`

function parseArgs(argv: string[]): Args {
  const args: Args = {
    input: DEFAULT_INPUT,
    apply: false,
    rollback: null,
    backupDir: DEFAULT_BACKUP_DIR,
    help: false,
  }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === "--help" || a === "-h") {
      args.help = true
      continue
    }
    if (a === "--apply") {
      args.apply = true
      continue
    }
    const eq = a.indexOf("=")
    const name = eq >= 0 ? a.slice(0, eq) : a
    if (name !== "--input" && name !== "--rollback" && name !== "--backup-dir") {
      throw new Error(`未知参数：${a}（用 --help 查看用法）`)
    }
    let value = eq >= 0 ? a.slice(eq + 1) : null
    if (value === null) {
      value = argv[++i] ?? null
      if (value === null || value.startsWith("--")) throw new Error(`${name} 缺少取值`)
    }
    if (name === "--input") args.input = resolvePath(value)
    else if (name === "--rollback") args.rollback = resolvePath(value)
    else args.backupDir = resolvePath(value)
  }
  return args
}

/**
 * 判定一条迁移在**当前**数据库状态下的走向。
 *
 * 判定顺序是有意的：先排除「不存在 / 已软删 / 未发布」这类硬失败，再判「已在目标分类」，
 * 最后才比对标题与原分类。已到目标分类的行即便标题有漂移也按跳过处理 —— 它已经不需要
 * 迁移了，把它计为冲突只会让重复执行变成失败。
 */
function classify(move: CourseMove, row: CourseRow | undefined): Verdict {
  if (!row) return { status: "conflict", reason: "课程不存在" }
  if (row.deleted_at !== null) {
    return { status: "conflict", reason: `课程已软删除（deleted_at=${String(row.deleted_at)}）` }
  }
  if (Number(row.is_published) !== 1) {
    return { status: "conflict", reason: `课程未发布（is_published=${row.is_published}）` }
  }
  if (same(row.category_key, move.toCategory) && same(row.sub_category_key, move.toSubCategory)) {
    return { status: "already", row }
  }
  if (row.title !== move.title) {
    return { status: "conflict", reason: `标题不一致（清单 ${JSON.stringify(move.title)} vs 库 ${JSON.stringify(row.title)}）` }
  }
  if (!same(row.category_key, move.fromCategory) || !same(row.sub_category_key, move.fromSubCategory)) {
    return {
      status: "conflict",
      reason:
        `原分类不一致（清单 ${fmt(move.fromCategory)}/${fmt(move.fromSubCategory)}` +
        ` vs 库 ${fmt(row.category_key)}/${fmt(row.sub_category_key)}）`,
    }
  }
  return { status: "update", row }
}

const VERDICT_LABEL: Record<Verdict["status"], string> = {
  update: "将更新",
  already: "已在目标分类跳过",
  conflict: "校验不通过",
}

async function countLiveCourses(c: Connection): Promise<number> {
  const [r] = await rows<{ n: number }>(c, "SELECT COUNT(*) AS n FROM courses WHERE deleted_at IS NULL")
  return Number(r.n)
}

async function loadMoves(input: string): Promise<CourseMove[]> {
  if (!fs.existsSync(input)) throw new Error(`候选清单不存在：${input}`)
  let parsed: unknown
  try {
    parsed = JSON.parse(fs.readFileSync(input, "utf8"))
  } catch (e) {
    throw new Error(`候选清单不是合法 JSON（${input}）：${e instanceof Error ? e.message : String(e)}`)
  }
  // movesFromJson → validateMoves：清单的合法性只由 Task 3 那一份规则决定。
  return movesFromJson(parsed)
}

/** 事务外逐条读取并分类；返回的顺序与清单一致，便于编号对照。 */
async function classifyAll(c: Connection, moves: CourseMove[]): Promise<Verdict[]> {
  const out: Verdict[] = []
  for (const move of moves) {
    const row = (await rows<CourseRow>(c, SELECT_ROW_BY_ID, [move.id]))[0]
    out.push(classify(move, row))
  }
  return out
}

function printPreview(moves: CourseMove[], verdicts: Verdict[]) {
  console.log(`\n${"=".repeat(100)}`)
  console.log("迁移预览（只读，不写任何数据）")
  console.log("=".repeat(100))
  moves.forEach((move, i) => {
    const v = verdicts[i]
    const line =
      `[${String(i + 1).padStart(3)}/${moves.length}] ${move.title.slice(0, 34).padEnd(34)} ` +
      `${(move.fromCategory ?? "NULL")}/${(move.fromSubCategory ?? "NULL")} → ${move.toCategory}/${move.toSubCategory}`
    if (v.status === "conflict") {
      console.log(`${line}  ✗ ${VERDICT_LABEL[v.status]}：${v.reason}`)
    } else {
      console.log(`${line}  ${v.status === "update" ? "✓" : "~"} ${VERDICT_LABEL[v.status]}`)
    }
  })
  const n = (s: Verdict["status"]) => verdicts.filter((v) => v.status === s).length
  console.log(
    `\n合计 ${N(moves.length)} 条 · 将更新 ${N(n("update"))} · 已在目标分类跳过 ${N(n("already"))} · 校验不通过 ${N(n("conflict"))}`,
  )
}

function timestamp(): string {
  const d = new Date()
  const p = (x: number) => String(x).padStart(2, "0")
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`
}

/**
 * 写时间戳备份。`wx` 是独占创建：同名文件已存在会直接抛 EEXIST，绝不覆盖上一次备份
 * （同一秒内重复执行会因此失败，这正是我们要的效果）。
 */
function writeBackup(dir: string, input: string, moves: CourseMove[], verdicts: Verdict[]): { file: string; rows: BackupRow[] } {
  // 备份范围必须是**超集**：只要预览判定为「已在目标分类」以外的行都进备份。
  // 原因是预览分类与事务内复核之间隔着一段时间，期间并发写可能把某行从 conflict/already
  // 翻成 update；那一行会被真正 UPDATE，却不在按预览结果裁剪过的备份里，事后无法回滚。
  // 多备的行若最终没被写入，--rollback 时会因 `<=>` 保护条件匹配不上而自然跳过，无副作用。
  const backupRows: BackupRow[] = moves
    .filter((_, i) => verdicts[i].status !== "already")
    .map((m) => ({
      id: m.id,
      title: m.title,
      fromCategory: m.fromCategory,
      fromSubCategory: m.fromSubCategory,
      toCategory: m.toCategory,
      toSubCategory: m.toSubCategory,
    }))

  const body: BackupFile = {
    kind: "course-reclassification",
    createdAt: new Date().toISOString(),
    input,
    counts: {
      moves: moves.length,
      willUpdate: backupRows.length,
      already: verdicts.filter((v) => v.status === "already").length,
    },
    rows: backupRows,
  }

  fs.mkdirSync(dir, { recursive: true })
  const file = path.join(dir, `course-reclassification-${timestamp()}.json`)
  fs.writeFileSync(file, `${JSON.stringify(body, null, 2)}\n`, { flag: "wx" })
  return { file, rows: backupRows }
}

/**
 * 回滚前把「即将被回滚的那批行」当前值落盘。
 *
 * 为什么需要：--rollback 本身也会改数据，但它默认不留痕。如果操作者选错了备份文件，
 * 或者回滚后才发现需要再回滚回去，没有这份快照就只能依赖更早的备份兜底。
 * 同样用 `wx` 独占创建，同名（同秒）不覆盖。
 */
function writeRollbackSnapshot(dir: string, rowsToRollback: BackupRow[]): string {
  fs.mkdirSync(dir, { recursive: true })
  const file = path.join(dir, `course-reclassification-rollback-${timestamp()}.json`)
  const body = {
    kind: "course-reclassification-rollback",
    createdAt: new Date().toISOString(),
    note: "回滚前的状态快照：记录每行在回滚前的目标分类值，便于对账或反向恢复",
    rows: rowsToRollback.map((r) => ({
      id: r.id,
      title: r.title,
      beforeRollback: { category: r.toCategory, subCategory: r.toSubCategory },
      afterRollback: { category: r.fromCategory, subCategory: r.fromSubCategory },
    })),
  }
  fs.writeFileSync(file, `${JSON.stringify(body, null, 2)}\n`, { flag: "wx" })
  return file
}

async function runApply(c: Connection, moves: CourseMove[], args: Args) {
  const before = await countLiveCourses(c)
  console.log(`\n事务前：全部课程（deleted_at IS NULL）${N(before)} 门`)
  if (before === 0) throw new Error("courses 表里没有未删除课程，疑似连错库；拒绝执行 --apply")

  P("只读分类（用于确定备份内容）")
  const verdicts = await classifyAll(c, moves)

  P("写时间戳备份（独占创建）")
  const { file, rows: backupRows } = writeBackup(args.backupDir, args.input, moves, verdicts)
  console.log(`   备份 ${N(backupRows.length)} 行（待迁移行的原始分类与目标分类）→ ${file}`)
  const backedUp = new Set(backupRows.map((r) => r.id))

  const conflictsAtPreview = verdicts.filter((v) => v.status === "conflict").length
  if (conflictsAtPreview > 0) {
    console.log(`   ! 预览已发现 ${conflictsAtPreview} 条校验不通过；事务内复核会把第一条冲突抛错并整笔回滚。`)
  }

  P("开始写入（单事务）")
  await c.beginTransaction()
  let updated = 0
  let skipped = 0
  try {
    for (let i = 0; i < moves.length; i++) {
      const move = moves[i]
      // 事务内复核：`FOR UPDATE` 锁住候选行，保证「复核」与「写入」之间没有窗口。
      const row = (await rows<CourseRow>(c, `${SELECT_ROW_BY_ID} FOR UPDATE`, [move.id]))[0]
      const verdict = classify(move, row)
      if (verdict.status === "already") {
        skipped++
        console.log(`   跳过 第 ${i + 1} 条 ${JSON.stringify(move.title)}：已在目标分类`)
        continue
      }
      if (verdict.status === "conflict") {
        throw new Error(`第 ${i + 1} 条校验不通过（id=${move.id}）：${verdict.reason}`)
      }
      // 兜底断言：即将写入的行必须在备份里。备份是按预览结果生成的超集，正常情况下必然成立；
      // 若这里失败，说明预览与事务内复核之间发生了我们没有预料的状态漂移，
      // 与其写下一行无法回滚的数据，不如整笔回滚。
      if (!backedUp.has(move.id)) {
        throw new Error(`第 ${i + 1} 条（id=${move.id}）不在备份范围内，拒绝写入以免无法回滚，整笔回滚`)
      }
      const { sql, params } = moveStatement(move)
      const [res] = await c.execute(sql, params)
      const affected = (res as { affectedRows: number }).affectedRows
      if (affected !== 1) {
        throw new Error(`第 ${i + 1} 条 affectedRows=${affected}，期望 1（id=${move.id}），整笔回滚`)
      }
      updated++
    }

    // 事务内复查：总数不变 + 每条待迁移项确实落到目标分类。放在 commit 之前，
    // 这样「复查失败」真的能回滚；提交之后再发现就只能靠 --rollback 兜底了。
    const inside = await countLiveCourses(c)
    if (inside !== before) {
      throw new Error(`课程总数变化：事务前 ${before} → 事务内 ${inside}，整笔回滚`)
    }
    const bad: string[] = []
    for (const move of moves) {
      const row = (await rows<CourseRow>(c, SELECT_ROW_BY_ID, [move.id]))[0]
      if (!row || !same(row.category_key, move.toCategory) || !same(row.sub_category_key, move.toSubCategory)) {
        bad.push(move.id)
      }
    }
    if (bad.length > 0) {
      throw new Error(`复查发现 ${bad.length} 门课程未落到目标分类：${bad.join(", ")}，整笔回滚`)
    }

    await c.commit()
    console.log(`   提交完成 · 更新 ${N(updated)} 条 · 跳过 ${N(skipped)} 条`)
  } catch (e) {
    await c.rollback()
    console.error(`   已回滚：${e instanceof Error ? e.message : String(e)}`)
    throw e
  }

  P("写入后复查")
  const after = await countLiveCourses(c)
  console.log(`   全部课程（deleted_at IS NULL）${N(after)} 门（事务前 ${N(before)}，应一致）`)
  if (after !== before) {
    console.error(`   ✗ 提交后总数与事务前不一致，请用 --rollback ${file} 恢复`)
    process.exitCode = 1
  }
  console.log(`   回滚命令：npx tsx scripts/reclassify-courses.ts --rollback ${file}`)
}

async function runRollback(c: Connection, file: string, backupDir: string) {
  if (!fs.existsSync(file)) throw new Error(`备份文件不存在：${file}`)
  let parsed: unknown
  try {
    parsed = JSON.parse(fs.readFileSync(file, "utf8"))
  } catch (e) {
    throw new Error(`备份文件不是合法 JSON：${e instanceof Error ? e.message : String(e)}`)
  }
  const backup = parsed as Partial<BackupFile>
  if (backup.kind !== "course-reclassification" || !Array.isArray(backup.rows)) {
    throw new Error("不是本迁移的备份文件（缺少 kind=course-reclassification 或 rows 数组），拒绝回滚")
  }
  // 逐行校验：备份文件是磁盘上的不可信输入（可能被手改、或来自旧版本格式）。
  // 尤其 toCategory 若缺失会变成 `<=> NULL`，恰好匹配「原分类为 NULL」的行并把它改写 —— 
  // 回滚路径改错数据比不回滚更糟，所以这里必须校验而非直接断言类型。
  const rollbackRows = backup.rows.map((raw, i) => {
    const at = `第 ${i + 1} 行`
    if (typeof raw !== "object" || raw === null) throw new Error(`备份文件 ${at} 不是对象，拒绝回滚`)
    const r = raw as Record<string, unknown>
    const id = str(r.id)
    const title = str(r.title)
    // toCategory/toSubCategory 是回滚的「保护当前值」guard 值，缺失会让 guard 失效，必须是字符串。
    const toCategory = str(r.toCategory)
    const toSubCategory = str(r.toSubCategory)
    if (!id) throw new Error(`备份文件 ${at} 缺少 id，拒绝回滚`)
    if (!title) throw new Error(`备份文件 ${at}（id=${id}）缺少 title，拒绝回滚`)
    if (!toCategory) throw new Error(`备份文件 ${at}（id=${id}）缺少 toCategory，拒绝回滚`)
    if (!toSubCategory) throw new Error(`备份文件 ${at}（id=${id}）缺少 toSubCategory，拒绝回滚`)
    const fromCategory = nullableStr(r.fromCategory)
    const fromSubCategory = nullableStr(r.fromSubCategory)
    if (fromCategory === undefined || fromSubCategory === undefined) {
      throw new Error(`备份文件 ${at}（id=${id}）的 fromCategory/fromSubCategory 既不是字符串也不是 null，拒绝回滚`)
    }
    return { id, title, fromCategory, fromSubCategory, toCategory, toSubCategory }
  })

  const before = await countLiveCourses(c)
  console.log(`\n回滚来源 ${file}（备份于 ${backup.createdAt ?? "?"}，共 ${N(rollbackRows.length)} 行）`)
  P("写回滚前快照（独占创建，供二次回滚/对账）")
  const snapshot = writeRollbackSnapshot(backupDir, rollbackRows)
  console.log(`   回滚前快照 → ${snapshot}`)
  P("开始回滚（单事务）")
  await c.beginTransaction()
  let restored = 0
  let kept = 0
  let missing = 0
  try {
    for (const r of rollbackRows) {
      // WHERE 上的两个 guard 是「保护当前值」的关键：只有当该行当前分类**仍等于
      // 迁移时写入的目标**才回退；迁移之后有人工调整过（当前值 ≠ 目标）就原样保留。
      const [res] = await c.execute(
        "UPDATE courses SET category_key=?, sub_category_key=? WHERE id=? AND category_key<=>? AND sub_category_key<=>?",
        [r.fromCategory, r.fromSubCategory, r.id, r.toCategory, r.toSubCategory],
      )
      const affected = (res as { affectedRows: number }).affectedRows
      if (affected === 1) {
        restored++
        console.log(
          `   ↩ ${r.id} ${fmt(r.toCategory)}/${fmt(r.toSubCategory)} → ${fmt(r.fromCategory)}/${fmt(r.fromSubCategory)}  ${JSON.stringify(r.title)}`,
        )
        continue
      }
      // affectedRows=0 有两种完全不同的成因，必须查一次才能区分，否则日志会误导操作者。
      const row = (await rows<CourseRow>(c, SELECT_ROW_BY_ID, [r.id]))[0]
      if (!row) {
        missing++
        console.log(`   · 跳过 ${r.id} ${JSON.stringify(r.title)}：库中已无此课程（可能已被删除），无处可回退`)
      } else {
        kept++
        console.log(
          `   · 跳过 ${r.id} ${JSON.stringify(r.title)}：当前分类 ${fmt(row.category_key)}/${fmt(row.sub_category_key)}` +
            ` 已不等于迁移目标 ${fmt(r.toCategory)}/${fmt(r.toSubCategory)}，疑似人工调整，不覆盖`,
        )
      }
    }
    const inside = await countLiveCourses(c)
    if (inside !== before) throw new Error(`课程总数变化：回滚前 ${before} → 回滚中 ${inside}，整笔回滚`)
    await c.commit()
    console.log(`   提交完成 · 恢复 ${N(restored)} 条 · 保留人工调整 ${N(kept)} 条 · 已不存在 ${N(missing)} 条`)
    if (restored === 0) {
      console.warn(`   ! 本次没有回退任何行，数据库未被修改；请确认备份文件是否选错（预览：先不加 --rollback 跑一次）`)
      process.exitCode = 1
    }
  } catch (e) {
    await c.rollback()
    console.error(`   已回滚：${e instanceof Error ? e.message : String(e)}`)
    throw e
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  if (args.help) {
    console.log(HELP)
    return
  }

  if (args.rollback) {
    const c = await createConnection(dbUrl())
    try {
      console.log(`目标库 ${maskUrl(dbUrl())}`)
      await runRollback(c, args.rollback, args.backupDir)
    } finally {
      await c.end()
    }
    return
  }

  P("读取并校验候选清单")
  const moves = await loadMoves(args.input)
  console.log(`   ${args.input}`)
  console.log(`   通过校验 ${N(moves.length)} 条`)

  const c = await createConnection(dbUrl())
  try {
    console.log(`目标库 ${maskUrl(dbUrl())}`)

    if (!args.apply) {
      P("只读预览")
      const verdicts = await classifyAll(c, moves)
      printPreview(moves, verdicts)
      console.log("\n当前为只读预览模式，未写入任何数据。确认无误后加 --apply 执行迁移。")
      if (verdicts.some((v) => v.status === "conflict")) {
        console.error("存在校验不通过的条目：--apply 会整笔回滚，请先修正清单或数据库状态。")
        process.exitCode = 1
      }
      return
    }

    await runApply(c, moves, args)
  } finally {
    await c.end()
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e)
  process.exit(1)
})
