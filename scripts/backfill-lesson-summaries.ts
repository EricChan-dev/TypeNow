#!/usr/bin/env tsx
/**
 * 给动画跟练课补「每课时简介」（lessons.summary）。
 *
 * Run: npx tsx scripts/backfill-lesson-summaries.ts            # dry-run：只打印计划
 *      npx tsx scripts/backfill-lesson-summaries.ts --apply    # 调模型 + 写库
 *      DATABASE_URL=mysql://root:***@127.0.0.1:13306/typenow ... --apply
 *
 * ── 为什么需要这一步 ────────────────────────────────────────────────────────
 *
 * 视频课的课时是批处理生成的，导入时 `summary` 直接写成了课程名
 * （`scripts/build-course-from-video.ts` 里 `summary: args.course`）。详情页
 * 的课时列表把 summary 渲染在标题下面，于是 108 集每一行的副标题都是
 * 「小猪佩奇（Peppa Pig）第一季」—— 等于没有简介，还占了两行。
 *
 * 这里拿每集自己的台词（前 30 句，英文+中文）让文本模型写一句话剧情概要，
 * 风格对齐手工写的那门《美猴王》（「本集讲述…」）。
 *
 * ── 幂等 ────────────────────────────────────────────────────────────────────
 *
 * 只处理「summary 为空或等于课程名」的课时，已经写好的一句话简介不会被覆盖，
 * 所以可以反复跑、也可以边导入边跑（新导入的课时下次跑会自动补上）。
 */

import { config } from "dotenv"
import { join, dirname } from "path"
import { fileURLToPath } from "url"
import mysql from "mysql2/promise"
import { chat, loadEnv } from "./lib/media-pipeline"

const __dirname = dirname(fileURLToPath(import.meta.url))
config({ path: join(__dirname, "..", ".env.local") })

const APPLY = process.argv.includes("--apply")
const CONCURRENCY = Number(process.env.CONCURRENCY ?? 3)
const SENTENCE_SAMPLE = 30

interface Row {
  lessonId: string
  lessonTitle: string
  courseTitle: string
  summary: string | null
}

/** 台词的取样：开头 30 句足够交代情节，也避开了模型把整集复述一遍。 */
async function buildPrompt(conn: mysql.Connection, row: Row): Promise<string> {
  const [rows] = await conn.query<Array<{ english: string; chinese: string }>>(
    `select english, chinese from sentences where lesson_id = ? order by sort_order limit ${SENTENCE_SAMPLE}`,
    [row.lessonId],
  )
  const lines = rows.map((r, i) => `${i + 1}. ${r.english}\n   ${r.chinese}`).join("\n")
  return [
    `下面是一集英文动画的台词（中英对照）。课程：${row.courseTitle}；本集标题：${row.lessonTitle}。`,
    "",
    "请用 1–2 句中文概括这一集的剧情，写成一门课的课时简介。要求：",
    "1. 以「本集」开头，40–80 个汉字，一句话说完，不要分点。",
    "2. 只写剧情，不评价、不写学习目标、不提「台词」「视频」「动画」这些介质词。",
    "3. 不要剧透结局的最后反转，写到「孩子们一起…」这种程度即可。",
    "4. 直接输出这句话本身，不要引号、不要标题、不要解释。",
    "",
    "台词：",
    lines,
  ].join("\n")
}

function clean(text: string): string {
  return text
    .trim()
    .replace(/^["“「']|["”」']$/g, "")
    .replace(/\s+/g, "")
    .slice(0, 120)
}

async function main() {
  const url = process.env.DATABASE_URL
  if (!url) throw new Error("缺少 DATABASE_URL")
  const u = new URL(url)
  const conn = await mysql.createConnection({
    host: u.hostname,
    port: Number(u.port || 3306),
    user: decodeURIComponent(u.username),
    password: decodeURIComponent(u.password),
    database: u.pathname.replace(/^\//, ""),
  })

  // 认领条件：动画课 + summary 为空或与课程名相同（= 占位符）
  const [rows] = await conn.query<Row[]>(
    `select l.id as lessonId, l.title as lessonTitle, c.title as courseTitle, l.summary
       from lessons l join courses c on c.id = l.course_id
      where c.category_key = 'animation'
        and c.deleted_at is null and l.deleted_at is null
        and (l.summary is null or l.summary = '' or l.summary = c.title)
      order by c.title, l.sort_order`,
  )

  console.log(`待补简介 ${rows.length} 课时${APPLY ? "" : "（dry-run，加 --apply 才写库）"}`)
  if (!APPLY || rows.length === 0) {
    for (const r of rows.slice(0, 10)) console.log(`  · ${r.courseTitle} / ${r.lessonTitle}`)
    await conn.end()
    return
  }

  const env = loadEnv()
  let cursor = 0
  let done = 0
  let failed = 0

  const worker = async () => {
    for (;;) {
      const i = cursor++
      if (i >= rows.length) return
      const row = rows[i]
      try {
        const prompt = await buildPrompt(conn, row)
        let text = ""
        for (let attempt = 1; attempt <= 3; attempt++) {
          try {
            text = clean(await chat(env, prompt, "qwen-plus"))
            if (text.length >= 20) break
            console.log(`  ! ${row.lessonTitle} 返回过短（${text.length}），第 ${attempt} 次重试`)
          } catch (e) {
            console.log(`  ! ${row.lessonTitle} 调用失败：${String((e as Error).message).slice(0, 60)}`)
          }
        }
        if (text.length < 20) {
          failed++
          continue
        }
        await conn.query(`update lessons set summary = ? where id = ?`, [text, row.lessonId])
        done++
        process.stdout.write(`  写入 ${done}/${rows.length}\r`)
      } catch (e) {
        failed++
        console.log(`\n  ! ${row.lessonTitle}: ${String((e as Error).message).slice(0, 80)}`)
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, rows.length) }, () => worker()))
  process.stdout.write("\n")
  console.log(`完成：写入 ${done}，失败 ${failed}`)
  await conn.end()
}

main().catch((e) => {
  console.error("❌", e instanceof Error ? e.message : e)
  process.exit(1)
})
