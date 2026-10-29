/**
 * 「单句最长」课程体检 —— 为下架决策提供每门课的句长分布。
 *
 * 只看在架（is_published = 1）的课程，按单句最长字符数取前 N 门，
 * 逐门给出：句数、均长、中位数、P90、最长，以及 >100 / >150 / >200 字符
 * 的句数与占比 —— 决定下架还是只切分那几句，看的就是这一列。
 *
 * 另外顺手统计三种「这不是给人打的内容」的特征，命中任一项基本可以直接下架：
 *   raw      ：超过 100 字符却**一个句号问号都没有** —— 视频/口播转写没分句
 *   spacedPunct：逗号前多了空格（`boy , and`）—— 按 token 拼接的导入残留
 *   markdown ：残留 `**` `__` `#` 标记 —— 把 Markdown 当正文导进来了
 *
 * 用法：npx tsx scripts/course-longest-sentence-audit.ts [N]
 */
import { config } from "dotenv"
import mysql from "mysql2/promise"
import fs from "node:fs"

config({ path: ".env.local" })

const TOP_N = Number(process.argv[2]) || 40
const OUT_CSV = "docs/course-longest-sentence-audit.csv"

type Sentence = { len: number; text: string; zh: string | null; lesson: string }

async function main() {
  const pool = mysql.createPool(process.env.DATABASE_URL!)

  // 第一步：按单句最长排序取前 N 门
  const [tops] = await pool.query<any[]>(
    `SELECT c.id, c.title, c.learner_count learners, c.usage_count uses,
            c.category_key cat, c.sub_category_key sub,
            MAX(CHAR_LENGTH(s.english)) mx, COUNT(*) n
       FROM sentences s
       JOIN lessons l ON l.id = s.lesson_id AND l.deleted_at IS NULL
       JOIN courses c ON c.id = l.course_id AND c.deleted_at IS NULL AND c.is_published = 1
      GROUP BY c.id, c.title, c.learner_count, c.usage_count, c.category_key, c.sub_category_key
      ORDER BY mx DESC LIMIT ${TOP_N}`
  )

  // 第二步：把这些课的句子全拉回来算分布
  const ids = tops.map((t) => t.id)
  const byCourse = new Map<string, Sentence[]>()
  for (let i = 0; i < ids.length; i += 20) {
    const batch = ids.slice(i, i + 20)
    const [rows] = await pool.query<any[]>(
      `SELECT l.course_id cid, l.title lesson, s.english, s.chinese
         FROM sentences s
         JOIN lessons l ON l.id = s.lesson_id AND l.deleted_at IS NULL
        WHERE l.course_id IN (${batch.map(() => "?").join(",")})`,
      batch
    )
    for (const r of rows) {
      const arr = byCourse.get(String(r.cid)) ?? []
      arr.push({
        len: String(r.english).length,
        text: String(r.english),
        zh: r.chinese ?? null,
        lesson: String(r.lesson),
      })
      byCourse.set(String(r.cid), arr)
    }
  }

  const pct = (arr: number[], p: number) => {
    if (!arr.length) return 0
    const s = [...arr].sort((a, b) => a - b)
    return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]
  }

  type Audit = {
    id: string
    title: string
    learners: number
    cat: string | null
    n: number
    mx: number
    avg: number
    median: number
    p90: number
    over100: number
    over150: number
    over200: number
    raw: number
    spacedPunct: number
    markdown: number
    verdict: string
    reason: string
    samples: Sentence[]
  }

  const audits: Audit[] = tops.map((t) => {
    const list = byCourse.get(String(t.id)) ?? []
    const lens = list.map((s) => s.len)
    const over100 = lens.filter((x) => x > 100).length
    const over150 = lens.filter((x) => x > 150).length
    const over200 = lens.filter((x) => x > 200).length
    const raw = list.filter((s) => s.len > 100 && !/[.!?]/.test(s.text)).length
    const spacedPunct = list.filter((s) => / [,.!?;:]/.test(s.text)).length
    const markdown = list.filter((s) => /\*\*|__|^\s*#{1,6}\s/.test(s.text)).length
    const avg = lens.reduce((a, b) => a + b, 0) / (lens.length || 1)

    // 下架判定：先看「内容形态是否根本不是句子」，再看长句占比
    let verdict = "保留"
    let reason = ""
    const badRaw = raw / (list.length || 1)
    const badSpaced = spacedPunct / (list.length || 1)
    const badMd = markdown / (list.length || 1)

    if (badMd > 0.2) {
      verdict = "建议下架"
      reason = `Markdown 残留 ${markdown} 句（${(badMd * 100).toFixed(0)}%），用户要打 ** 和 #`
    } else if (badRaw > 0.3) {
      verdict = "建议下架"
      reason = `超长且无标点 ${raw} 句（${(badRaw * 100).toFixed(0)}%），视频转写没分句`
    } else if (badSpaced > 0.5) {
      verdict = "建议下架"
      reason = `标点前多空格 ${spacedPunct} 句（${(badSpaced * 100).toFixed(0)}%），Token 拼接残留`
    } else if (over150 >= 3 && avg > 60) {
      verdict = "建议下架"
      reason = `${over150} 句超 150 字符且均长 ${avg.toFixed(0)}，大半打不动`
    } else if (over150 >= 1) {
      verdict = "切分后保留"
      reason = `仅 ${over150} 句超 150 字符，把它们拆成单句即可`
    } else if (over100 >= 5) {
      verdict = "可保留"
      reason = `${over100} 句超 100 字符，属长句练习范围`
    }

    const samples = [...list].sort((a, b) => b.len - a.len).slice(0, 3)
    return {
      id: String(t.id),
      title: String(t.title),
      learners: Number(t.learners) || 0,
      cat: t.cat ?? null,
      n: lens.length,
      mx: Math.max(...lens, 0),
      avg,
      median: pct(lens, 50),
      p90: pct(lens, 90),
      over100,
      over150,
      over200,
      raw,
      spacedPunct,
      markdown,
      verdict,
      reason,
      samples,
    }
  })

  console.log(`在架课程中单句最长的前 ${TOP_N} 门\n`)
  console.log(
    "均长  中位  P90  最长  句数  学员  >100 >150 >200  判定         课程"
  )
  for (const a of audits) {
    console.log(
      `${String(a.avg.toFixed(0)).padStart(4)} ${String(a.median).padStart(5)} ${String(a.p90).padStart(4)} ${String(a.mx).padStart(5)} ${String(a.n).padStart(5)} ${String(a.learners).padStart(4)}  ${String(a.over100).padStart(4)} ${String(a.over150).padStart(4)} ${String(a.over200).padStart(4)}  ${a.verdict.padEnd(10)} ${a.title}`
    )
  }

  console.log("\n\n──── 判定明细")
  for (const a of audits) {
    if (a.verdict === "保留") continue
    console.log(`\n【${a.verdict}】${a.title}  [学员${a.learners} · ${a.n}句 · 最长${a.mx}]  ${a.id}`)
    console.log(`  理由：${a.reason}`)
    for (const s of a.samples) {
      const t = s.text.slice(0, 110).replace(/\s+/g, " ")
      console.log(`  · ${String(s.len).padStart(4)} 字符  ${t}${s.text.length > 110 ? "…" : ""}`)
    }
  }

  // CSV
  const csv = [
    "判定,理由,课程,学员,分类,句数,最长,均长,中位数,P90,超100句,超150句,超200句,无标点长句,标点前空格,Markdown残留,课程ID",
    ...audits.map((a) =>
      [
        a.verdict,
        `"${a.reason.replace(/"/g, '""')}"`,
        `"${a.title.replace(/"/g, '""')}"`,
        a.learners,
        a.cat ?? "",
        a.n,
        a.mx,
        a.avg.toFixed(1),
        a.median,
        a.p90,
        a.over100,
        a.over150,
        a.over200,
        a.raw,
        a.spacedPunct,
        a.markdown,
        a.id,
      ].join(",")
    ),
  ].join("\n")
  fs.writeFileSync(OUT_CSV, csv, "utf8")
  console.log(`\n清单已写入 ${OUT_CSV}`)

  const counts = new Map<string, number>()
  for (const a of audits) counts.set(a.verdict, (counts.get(a.verdict) ?? 0) + 1)
  console.log(
    "判定汇总：" +
      [...counts.entries()].map(([k, v]) => `${k} ${v}`).join(" / ")
  )

  await pool.end()
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
