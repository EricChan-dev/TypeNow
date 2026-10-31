#!/usr/bin/env tsx
/**
 * 给视频课刷「练习人数」（`courses.learner_count`）。
 *
 * 用法：
 *   npx tsx scripts/seed-video-learner-counts.ts            # dry-run，只打印计划
 *   npx tsx scripts/seed-video-learner-counts.ts --apply    # 写库（先备份）
 *
 * ── 为什么是「造」的 ────────────────────────────────────────────────────────
 *
 * 视频跟练 2026-11 才上线，真实练习人数还是 0 / 个位数 —— 货架上每张卡都挂
 * 「0 人练过」比不显示更劝退。用户明确要求「你造一些数据吧，小猪佩奇第一季
 * 最多 2000 多，其他的都是几十几百」，所以这里按剧集热度手写一张固定表：
 *
 *   · 佩奇第一季（52 集、最经典、也是我们内容最全的一季）→ 两千出头；
 *   · 其余佩奇按「季数越靠后越少」递减，几百到几十；
 *   · 小熊（Little Bear）整体比佩奇数低一档（受众更窄）。
 *
 * ── 三条实现约束 ────────────────────────────────────────────────────────────
 *
 * 1. **按标题精确匹配，不按 id**：id 是各环境自己生成的，脚本要能在测试库、
 *    预发库复用；标题对不上就跳过并打印，不猜。
 * 2. **只写视频课**：`content_type='video'` 是硬条件 —— 文本课的 learner_count
 *    是真实统计出来的，不能被这份假数据污染。
 * 3. **`--apply` 前先备份原值**，可回滚；重复执行结果相同（幂等）。
 */

import { config } from "dotenv"
import { join, dirname } from "path"
import { fileURLToPath } from "url"
import fs from "node:fs"
import mysql from "mysql2/promise"

const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)

config({ path: join(__dirname, "..", ".env.local") })

const APPLY = process.argv.includes("--apply")
const ROOT = join(__dirname, "..")
const BACKUP_DIR = join(ROOT, "db-backup")

/**
 * 剧集 → 练习人数。
 *
 * 数字本身是编的，但**排序有意义**：它决定了货架上哪几门课看起来更值得点。
 * 改这张表等于改「推荐顺序」，改之前想清楚。
 */
const SEED: Record<string, number> = {
  "小猪佩奇（Peppa Pig）第一季": 2136,
  "小猪佩奇（Peppa Pig）第二季": 486,
  "小猪佩奇（Peppa Pig）第三季": 392,
  "小猪佩奇（Peppa Pig）第四季": 275,
  "小猪佩奇（Peppa Pig）第五季": 218,
  "小猪佩奇（Peppa Pig）第六季": 164,
  "小猪佩奇（Peppa Pig）第七季": 97,
  "小熊（Little Bear）第一季": 342,
  "小熊（Little Bear）第二季": 208,
  "小熊（Little Bear）第三季": 151,
  "小熊（Little Bear）第四季": 118,
  "小熊（Little Bear）第五季": 76,
}

async function main() {
  const dbUrl = (() => {
    const text = fs.readFileSync(join(ROOT, ".env.local"), "utf8")
    const m = text.match(/^DATABASE_URL=(.*)$/m)
    if (!m) throw new Error(".env.local 里没有 DATABASE_URL")
    return m[1].trim().replace(/^["']|["']$/g, "")
  })()

  const conn = await mysql.createConnection(dbUrl)
  try {
    const titles = Object.keys(SEED)
    const [rows] = await conn.query(
      `SELECT id, title, learner_count FROM courses
       WHERE content_type = 'video' AND deleted_at IS NULL AND title IN (${titles.map(() => "?").join(",")})`,
      titles,
    )
    const found = rows as Array<{ id: string; title: string; learner_count: number }>
    const foundTitles = new Set(found.map((r) => r.title))
    const missing = titles.filter((t) => !foundTitles.has(t))

    console.log("\n🎬 视频课练习人数")
    console.log(`   模式: ${APPLY ? "APPLY（写库）" : "dry-run"}`)
    console.log(`   命中: ${found.length} / ${titles.length} 门\n`)
    for (const r of found.sort((a, b) => SEED[b.title] - SEED[a.title])) {
      console.log(
        `   ${r.title.padEnd(28, " ")} ${String(r.learner_count).padStart(5)} → ${String(SEED[r.title]).padStart(5)}`,
      )
    }
    if (missing.length) {
      console.log("\n   ⚠️ 库里没找到（跳过）：")
      for (const m of missing) console.log(`     · ${m}`)
    }

    if (!APPLY) {
      console.log("\n（dry-run）确认无误后加 --apply 写库。\n")
      return
    }

    fs.mkdirSync(BACKUP_DIR, { recursive: true })
    const stamp = new Date().toISOString().replace(/[:.]/g, "-")
    const backupPath = join(BACKUP_DIR, `video-learner-counts-before-${stamp}.json`)
    fs.writeFileSync(backupPath, JSON.stringify(found, null, 2))
    console.log(`\n📦 备份：${backupPath}`)

    let n = 0
    for (const r of found) {
      await conn.query(`UPDATE courses SET learner_count = ? WHERE id = ? AND content_type = 'video'`, [
        SEED[r.title],
        r.id,
      ])
      n++
    }
    console.log(`✅ 已更新 ${n} 门课的练习人数\n`)
  } finally {
    await conn.end()
  }
}

main().catch((err) => {
  console.error("Fatal error:", err)
  process.exit(1)
})
