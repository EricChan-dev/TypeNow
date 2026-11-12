#!/usr/bin/env tsx
/**
 * 建表：word_detail_cache（AI 逐词详解，全站共享）
 *
 * 为什么不是 drizzle 迁移：仓库里没有 drizzle 目录，惯例就是 `scripts/migrate-*.ts`
 * 手写幂等 SQL（已有 6 个先例）。
 *
 * 幂等：`CREATE TABLE IF NOT EXISTS` + 逐条 `ADD INDEX` 前先查
 * `information_schema.statistics` —— MySQL 8 没有 `CREATE INDEX IF NOT EXISTS`，
 * 重复执行会直接 1061 报错退出，所以索引单独判重。
 *
 * 用法：
 *   npx tsx scripts/migrate-word-details.ts            # 干跑，只打印要做什么
 *   npx tsx scripts/migrate-word-details.ts --apply    # 真正执行
 */
import { config } from "dotenv"
import { join, dirname } from "path"
import { fileURLToPath } from "url"
import mysql from "mysql2/promise"

const __dirname = dirname(fileURLToPath(import.meta.url))
config({ path: join(__dirname, "..", ".env.local") })

const APPLY = process.argv.includes("--apply")

const CREATE_TABLE = `
CREATE TABLE IF NOT EXISTS word_detail_cache (
  id VARCHAR(36) PRIMARY KEY DEFAULT (UUID()),
  word VARCHAR(128) NOT NULL,
  details JSON NOT NULL,
  prompt_version VARCHAR(32) NOT NULL,
  source_hash VARCHAR(64) NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'ready',
  error VARCHAR(512) NULL,
  model VARCHAR(64) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uniq_word_detail (word),
  KEY idx_word_detail_prompt (prompt_version),
  KEY idx_word_detail_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
`

async function main() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL not configured (.env.local)")
  const pool = mysql.createPool(process.env.DATABASE_URL)

  const [before] = await pool.query<mysql.RowDataPacket[]>(
    `SELECT COUNT(*) AS n FROM information_schema.tables
      WHERE table_schema = DATABASE() AND table_name = 'word_detail_cache'`
  )
  const exists = Number(before[0]?.n ?? 0) > 0

  if (!APPLY) {
    console.log(`[dry-run] word_detail_cache ${exists ? "已存在，跳过" : "不存在，将创建"}`)
    if (!exists) console.log(CREATE_TABLE.trim())
    await pool.end()
    return
  }

  if (exists) {
    console.log("word_detail_cache 已存在，跳过建表")
  } else {
    await pool.query(CREATE_TABLE)
    console.log("✅ 已创建 word_detail_cache")
  }

  // 建表语句里带了索引；表已存在但索引缺失（历史手工建表）时补上，免得唯一键
  // 缺位导致并发写出现重复行 —— 那是这套缓存唯一的数据完整性风险。
  const [idx] = await pool.query<mysql.RowDataPacket[]>(
    `SELECT DISTINCT index_name FROM information_schema.statistics
      WHERE table_schema = DATABASE() AND table_name = 'word_detail_cache'`
  )
  const have = new Set(idx.map((r) => String(r.INDEX_NAME)))

  if (!have.has("uniq_word_detail")) {
    await pool.query(`ALTER TABLE word_detail_cache ADD UNIQUE KEY uniq_word_detail (word)`)
    console.log("✅ 已补 uniq_word_detail")
  }
  if (!have.has("idx_word_detail_prompt")) {
    await pool.query(`ALTER TABLE word_detail_cache ADD KEY idx_word_detail_prompt (prompt_version)`)
    console.log("✅ 已补 idx_word_detail_prompt")
  }
  if (!have.has("idx_word_detail_status")) {
    await pool.query(`ALTER TABLE word_detail_cache ADD KEY idx_word_detail_status (status)`)
    console.log("✅ 已补 idx_word_detail_status")
  }

  const [count] = await pool.query<mysql.RowDataPacket[]>(`SELECT COUNT(*) AS n FROM word_detail_cache`)
  console.log(`现有详解行数：${Number(count[0]?.n ?? 0)}`)
  await pool.end()
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
