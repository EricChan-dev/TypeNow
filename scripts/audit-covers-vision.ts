/**
 * 用视觉模型给封面打分，挑出**真正需要替换**的那些。
 *
 * 背景（用户 2026-10-18）：「先筛选一下哪些封面需要替换，一些不错的封面就不用管」，
 * 而且出图额度只剩 282 张 —— 必须先有客观排序，不能凭"来源是免费模型"一刀切。
 *
 * 判据三条，都是用户明确提过的：
 *   ① 主题是否与课程标题/分类相符（"不符合主题或内容"）
 *   ② 是否有明显缺陷（油画/水彩手写体、模糊、乱码文字、裁切怪异、大片空白）
 *   ③ 人群是否错位（应试/实用英语不该出现幼儿、小学生）
 *
 * 为什么用视觉模型而不是看图人工挑：488 张不可能逐张看，而"像不像这门课"
 * 又无法用尺寸/色彩统计判断。模型只做**排序初筛**，最终名单由用户过目确认。
 *
 * 用法：
 *   npx tsx scripts/audit-covers-vision.ts                     # 全量（可断点续跑）
 *   npx tsx scripts/audit-covers-vision.ts --slot=practical    # 只审一类
 *   npx tsx scripts/audit-covers-vision.ts --top=40            # 打印最差的 40 张
 */

import fs from "node:fs"
import path from "node:path"
import { config as loadEnv } from "dotenv"
import { createConnection } from "mysql2/promise"

const ROOT = path.join(__dirname, "..")
loadEnv({ path: path.join(ROOT, ".env.local") })

const OUT_FILE = path.join(ROOT, ".covers-build", "cover-audit.json")
const MODEL = "glm-4v-flash" // 免费视觉模型；换 glm-4v-plus 更准但要钱
const CONCURRENCY = 3
const BASE = "https://typenow.cn"

const SUBCAT_LABEL: Record<string, string> = {
  ielts_toefl: "雅思/托福", cet_4_6: "四六级", pte: "PTE", gaokao: "高考英语",
  zhuan_sheng_ben: "专升本", zhongkao: "中考英语", postgraduate: "考研英语",
  degree_english: "学位英语", pet: "PET", tem_4_8: "专四专八", gre: "GRE",
  ket: "KET", toeic: "托业", fce: "FCE",
  movies_stories: "影视英语", classic_textbooks: "经典教材", grammar_vocab: "语法词汇",
  listening_speaking: "听说训练", daily_oral: "日常口语", business_career: "商务职场",
  travel_english: "旅行英语",
}
const CAT_LABEL: Record<string, string> = {
  exam_prep: "应试考试", practical: "实用英语", school_sync: "中小学同步", graded_reading: "分级阅读",
}

interface Row {
  id: string
  title: string
  categoryKey: string
  subCategoryKey: string | null
  coverUrl: string
}
interface Score {
  match: number
  defects: string[]
  style: string
  note: string
  model?: string
  at?: string
}

function argValue(name: string): string | undefined {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`))
  return hit ? hit.slice(name.length + 3) : undefined
}

async function dbRows(): Promise<Row[]> {
  const raw = fs.readFileSync(path.join(ROOT, ".env.local"), "utf8").match(/^DATABASE_URL=(.+)$/m)
  if (!raw) throw new Error("缺少 DATABASE_URL")
  const conn = await createConnection(raw[1].trim().replace(/^["']|["']$/g, ""))
  const [rows] = await conn.execute(
    `SELECT id, title, category_key, sub_category_key, cover_url FROM courses
      WHERE deleted_at IS NULL AND is_published = 1 AND cover_url IS NOT NULL AND cover_url <> ''
      ORDER BY category_key, sub_category_key`,
  )
  await conn.end()
  return (rows as any[]).map((r) => ({
    id: r.id, title: r.title, categoryKey: r.category_key,
    subCategoryKey: r.sub_category_key, coverUrl: r.cover_url,
  }))
}

const PROMPT = (r: Row) => `这是一门英语学习课程的封面图。课程标题：「${r.title}」，分类：${CAT_LABEL[r.categoryKey] ?? r.categoryKey}${r.subCategoryKey ? ` · ${SUBCAT_LABEL[r.subCategoryKey] ?? r.subCategoryKey}` : ""}。

请判断这张封面作为该课程的门面是否合格，只输出 JSON：
{"match": 0-100 的整数, "defects": ["..."], "style": "flat|photo|3d|oil|anime|other", "note": "20 字内中文点评"}

match 的含义：画面主题与课程内容的相符程度（100=一眼就知道讲什么，0=完全无关）。
defects 只能从这些里选（可多选，没有就空数组）：主题不符、图片模糊、文字乱码、油画水彩风、手写体落款、裁剪怪异、大片空白、出现幼儿或小学生、画面过暗、人物比例失调、与英语学习无关。
注意：封面上的中文标题文字不算缺陷。`

async function scoreOne(r: Row): Promise<Score> {
  const key = process.env.ZHIPU_API_KEY?.trim()
  if (!key) throw new Error("缺少 ZHIPU_API_KEY")
  const url = /^https?:/.test(r.coverUrl) ? r.coverUrl : `${BASE}${r.coverUrl}`
  const body = {
    model: MODEL,
    temperature: 0.2,
    messages: [
      {
        role: "user",
        content: [
          { type: "image_url", image_url: { url } },
          { type: "text", text: PROMPT(r) },
        ],
      },
    ],
  }
  for (let attempt = 1; attempt <= 4; attempt++) {
    const res = await fetch("https://open.bigmodel.cn/api/paas/v4/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    })
    const json: any = await res.json().catch(() => null)
    if (res.status === 429 || json?.error?.code === "1302" || json?.error?.code === "1305") {
      await new Promise((r2) => setTimeout(r2, 3000 * attempt))
      continue
    }
    if (!res.ok) throw new Error(`HTTP ${res.status} ${JSON.stringify(json).slice(0, 160)}`)
    const text: string = json?.choices?.[0]?.message?.content ?? ""
    const m = text.match(/\{[\s\S]*\}/)
    if (!m) throw new Error(`无法解析模型输出: ${text.slice(0, 120)}`)
    const parsed = JSON.parse(m[0]) as Partial<Score>
    return {
      match: Math.max(0, Math.min(100, Math.round(Number(parsed.match ?? 50)))),
      defects: Array.isArray(parsed.defects) ? parsed.defects.slice(0, 6).map(String) : [],
      style: String(parsed.style ?? "other").slice(0, 12),
      note: String(parsed.note ?? "").slice(0, 40),
      model: MODEL,
      at: new Date().toISOString(),
    }
  }
  throw new Error("重试 4 次仍限流")
}

async function main() {
  const slot = argValue("slot")
  const top = Number(argValue("top") ?? 30)
  const all = await dbRows()
  const rows = slot ? all.filter((r) => r.categoryKey === slot) : all
  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true })
  const cache: Record<string, Score> = fs.existsSync(OUT_FILE)
    ? JSON.parse(fs.readFileSync(OUT_FILE, "utf8"))
    : {}
  const todo = rows.filter((r) => !cache[r.id])
  console.log(`[audit] 待审 ${todo.length} / 共 ${rows.length}（已有缓存 ${rows.length - todo.length}）`)

  let done = 0
  const queue = [...todo]
  async function worker(no: number) {
    for (;;) {
      const r = queue.shift()
      if (!r) return
      try {
        cache[r.id] = await scoreOne(r)
      } catch (e) {
        cache[r.id] = { match: -1, defects: ["audit_failed"], style: "other", note: (e as Error).message.slice(0, 40) }
      }
      done++
      if (done % 10 === 0 || done === todo.length) {
        fs.writeFileSync(OUT_FILE, JSON.stringify(cache, null, 1))
        process.stdout.write(`\r  ${done}/${todo.length}`)
      }
      await new Promise((res) => setTimeout(res, 250))
    }
    void no
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, (_, i) => worker(i)))
  fs.writeFileSync(OUT_FILE, JSON.stringify(cache, null, 1))
  console.log(`\n[audit] 写入 ${path.relative(ROOT, OUT_FILE)}`)

  // 汇总
  const scored = rows.map((r) => ({ r, s: cache[r.id] })).filter((x) => x.s && x.s.match >= 0)
  const byCat = new Map<string, { n: number; sum: number; bad: number }>()
  for (const { r, s } of scored) {
    const b = byCat.get(r.categoryKey) ?? { n: 0, sum: 0, bad: 0 }
    b.n++; b.sum += s.match; if (s.match < 60) b.bad++
    byCat.set(r.categoryKey, b)
  }
  console.log("\n分类     张数  平均分  <60分")
  for (const [k, v] of [...byCat.entries()].sort((a, b) => b[1].n - a[1].n)) {
    console.log(`${(CAT_LABEL[k] ?? k).padEnd(8)} ${String(v.n).padStart(4)}  ${(v.sum / v.n).toFixed(1).padStart(5)}  ${String(v.bad).padStart(4)}`)
  }
  const worst = scored.filter((x) => x.s.match < 70).sort((a, b) => a.s.match - b.s.match)
  console.log(`\n最需要替换的前 ${Math.min(top, worst.length)} 张：`)
  for (const { r, s } of worst.slice(0, top)) {
    console.log(`  ${String(s.match).padStart(3)}  ${(CAT_LABEL[r.categoryKey] ?? "").padEnd(5)} ${r.title.slice(0, 26).padEnd(28)} ${s.defects.join("/") || "-"}  ${s.note}`)
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e)
  process.exit(1)
})
