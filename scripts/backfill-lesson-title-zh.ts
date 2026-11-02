#!/usr/bin/env tsx
/**
 * 给**视频课**的课时补中文标题（`lessons.title_zh`）。
 *
 * 用法：
 *   npx tsx scripts/backfill-lesson-title-zh.ts                 # 只出计划（dry-run）
 *   npx tsx scripts/backfill-lesson-title-zh.ts --course <id>   # 只处理一门课
 *   npx tsx scripts/backfill-lesson-title-zh.ts --apply         # 写库（先备份）
 *
 * ── 为什么需要它 ────────────────────────────────────────────────────────────
 *
 * 视频课的 `lessons.title` 是句乐部那边的**英文剧集名**（`Muddy Puddles`），
 * 而句子课的课时名本来就是中文。于是视频课详情页的目录只有英文一行，
 * 用户要求「课时显示中英文标题」。源站没有中文名，只能翻译后落库。
 *
 * ── 口径 ────────────────────────────────────────────────────────────────────
 *
 * 1. **只填空洞**：`title_zh` 已有值的一律不碰（人工改过的优先）。
 * 2. **按课分批**：一门课（一季 13~52 集）一次请求，模型能看见同季其它集名，
 *    译名口径才统一（`Hide and Seek` 不会一处叫「捉迷藏」一处叫「躲猫猫」）。
 * 3. **对不上就不写**：返回数组长度必须与请求的集数相同、且顺序一致 ——
 *    错位会让「第 3 集叫第 5 集的名字」，比留空糟得多。
 * 4. **长度收敛**：中文名压到 20 字以内（详情页标题行只有一行位置）。
 */

import { config } from "dotenv"
import { join, dirname } from "path"
import { fileURLToPath } from "url"
import fs from "node:fs"
import mysql from "mysql2/promise"
import { llmCall } from "../src/lib/llm"

const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)
config({ path: join(__dirname, "..", ".env.local") })

const argv = process.argv.slice(2)
const APPLY = argv.includes("--apply")
const COURSE = (() => {
  const i = argv.indexOf("--course")
  return i > -1 ? argv[i + 1] : undefined
})()

const SYSTEM_PROMPT = `你是儿童英语动画的本地化编辑。用户会给你一部动画某一季的英文集名列表（JSON 数组），
请给出对应的简体中文剧集名。

要求：
1. 输出 **JSON 数组**，长度与输入完全相同、顺序一致，每项是一个中文字符串，不要对象、不要解释。
2. 译名要像正式播出的剧集名：短（不超过 20 个汉字）、自然、不要「第 N 集」前缀、不要句号。
3. 角色名沿用小猪佩奇官方译名：Peppa=佩奇、George=乔治、Mummy Pig=猪妈妈、Daddy Pig=猪爸爸、
   Suzy Sheep=苏西、Rebecca Rabbit=瑞贝卡、Danny Dog=丹尼、Grandpa Pig=猪爷爷、Granny Pig=猪奶奶。
4. 其它剧集（小熊、蓝色小考拉等）按常见的儿童绘本译名习惯处理。
5. 只输出 JSON 数组本身。`

function extractJsonArray(text: string): string {
  const start = text.indexOf("[")
  const end = text.lastIndexOf("]")
  if (start < 0 || end <= start) throw new Error(`模型没有返回数组：${text.slice(0, 120)}`)
  return text.slice(start, end + 1)
}

function isRateLimited(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err)
  return /\b429\b|rate limit|too many requests/i.test(msg)
}

async function askTitles(courseTitle: string, titles: string[], attempts = 3): Promise<string[]> {
  for (let i = 0; i < attempts; i++) {
    try {
      const raw = await llmCall({
        systemPrompt: SYSTEM_PROMPT,
        userMessage: `动画：《${courseTitle}》\n集名列表：${JSON.stringify(titles, null, 0)}`,
        temperature: 0.2,
        feature: "backfill_lesson_title_zh",
      })
      const parsed = JSON.parse(extractJsonArray(raw)) as unknown
      if (!Array.isArray(parsed)) throw new Error("不是数组")
      return parsed.map((x) => String(x ?? "").trim())
    } catch (err) {
      if (!isRateLimited(err) || i === attempts - 1) throw err
      await new Promise((r) => setTimeout(r, 1500 * 2 ** i))
    }
  }
  throw new Error("unreachable")
}

async function main() {
  const dbUrl = (() => {
    const text = fs.readFileSync(join(__dirname, "..", ".env.local"), "utf8")
    const m = text.match(/^DATABASE_URL=(.*)$/m)
    if (!m) throw new Error(".env.local 里没有 DATABASE_URL")
    return m[1].trim().replace(/^["']|["']$/g, "")
  })()

  const conn = await mysql.createConnection(dbUrl)
  try {
    const params: unknown[] = []
    let where = `c.content_type = 'video' AND c.deleted_at IS NULL AND l.deleted_at IS NULL
      AND (l.title_zh IS NULL OR l.title_zh = '')`
    if (COURSE) {
      where += " AND c.id = ?"
      params.push(COURSE)
    }
    const [rows] = await conn.query(
      `SELECT l.id, l.title, l.sort_order, c.id AS course_id, c.title AS course_title
       FROM lessons l JOIN courses c ON c.id = l.course_id
       WHERE ${where}
       ORDER BY c.title, l.sort_order`,
      params,
    )
    const list = rows as Array<{
      id: string
      title: string
      sort_order: number
      course_id: string
      course_title: string
    }>

    if (list.length === 0) {
      console.log("\n✅ 没有需要补中文标题的课时。\n")
      return
    }

    // 按课分组：同一季一次请求，译名口径才统一
    const byCourse = new Map<string, { title: string; items: typeof list }>()
    for (const r of list) {
      const g = byCourse.get(r.course_id) ?? { title: r.course_title, items: [] }
      g.items.push(r)
      byCourse.set(r.course_id, g)
    }

    console.log(`\n🎬 待补中文标题：${list.length} 集 / ${byCourse.size} 门课`)
    console.log(`   模式：${APPLY ? "APPLY（写库）" : "dry-run"}\n`)

    const plan: Array<{ id: string; title: string; titleZh: string }> = []
    for (const [, group] of byCourse) {
      const titles = group.items.map((i) => i.title)
      let zh: string[]
      try {
        zh = await askTitles(group.title, titles)
      } catch (err) {
        console.log(`   ⚠️ ${group.title}：${err instanceof Error ? err.message : String(err)}`)
        continue
      }
      if (zh.length !== titles.length) {
        console.log(`   ⚠️ ${group.title}：返回 ${zh.length} 条 / 请求 ${titles.length} 条，跳过整门课`)
        continue
      }
      group.items.forEach((item, i) => {
        const t = zh[i].slice(0, 20)
        if (!t) return
        plan.push({ id: item.id, title: item.title, titleZh: t })
      })
      console.log(`   ${group.title}`)
      group.items.forEach((item, i) => {
        console.log(`     ${item.title.padEnd(34, " ")} → ${zh[i]}`)
      })
    }

    if (!APPLY) {
      console.log(`\n（dry-run）计划 ${plan.length} 条；确认无误后加 --apply 写库。\n`)
      return
    }

    const backupDir = join(__dirname, "..", "db-backup")
    fs.mkdirSync(backupDir, { recursive: true })
    const stamp = new Date().toISOString().replace(/[:.]/g, "-")
    const backupPath = join(backupDir, `lesson-title-zh-${stamp}.json`)
    fs.writeFileSync(
      backupPath,
      JSON.stringify(
        list.map((r) => ({ id: r.id, title: r.title, title_zh: null })),
        null,
        2,
      ),
    )
    console.log(`\n📦 备份：${backupPath}`)

    let n = 0
    for (const p of plan) {
      await conn.query(`UPDATE lessons SET title_zh = ? WHERE id = ? AND (title_zh IS NULL OR title_zh = '')`, [
        p.titleZh,
        p.id,
      ])
      n++
    }
    console.log(`✅ 已写入 ${n} 条中文标题\n`)
  } finally {
    await conn.end()
  }
}

main().catch((err) => {
  console.error("Fatal error:", err)
  process.exit(1)
})
