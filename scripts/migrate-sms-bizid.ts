#!/usr/bin/env tsx
/**
 * verification_codes 增加 biz_id 列。
 *
 * 背景：2026-10-27 有个微信新用户在绑定手机号页 8 分钟发了 4 条验证码、一条都没收到
 * （接口全 200）。要判断「我们没发 / 阿里云没发 / 运营商没送到」，只能查阿里云的
 * 投递回执，而回执查询函数此前没有、发送时返回的 bizId 也被丢掉了 —— 那天是临时
 * 写脚本上服务器才查出来的。这一列就是把 bizId 留下来，让后台能直接查。
 *
 * 幂等：列已存在时打印「已存在」而不是报错。
 * 安全：纯新增可空列，不动既有数据；老数据的 biz_id 为 NULL，后台按「无 bizId」展示。
 */
import { config } from "dotenv"
import { join, dirname } from "path"
import { fileURLToPath } from "url"
import mysql from "mysql2/promise"

const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)
config({ path: join(__dirname, "..", ".env.local") })

const pool = mysql.createPool(process.env.DATABASE_URL!)

const migrations = [
  {
    label: "verification_codes: add biz_id",
    sql: `ALTER TABLE verification_codes ADD COLUMN biz_id VARCHAR(64) NULL AFTER ip`,
  },
]

async function main() {
  const conn = await pool.getConnection()
  let ok = 0
  let fail = 0
  for (const m of migrations) {
    try {
      await conn.query(m.sql)
      console.log("✓", m.label)
      ok++
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e)
      if (msg.includes("Duplicate column")) {
        console.log("~", m.label, "(already applied)")
        ok++
      } else {
        console.error("✗", m.label, "-", msg)
        fail++
      }
    }
  }

  // 结果核对：把列的真实定义打出来，不依赖上面的成功计数
  const [cols] = await conn.query(
    `SELECT COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'verification_codes' AND COLUMN_NAME = 'biz_id'`
  )
  console.log("\nbiz_id column:", JSON.stringify(cols))

  conn.release()
  await pool.end()
  console.log(`\n${ok} succeeded, ${fail} failed`)
  if (fail > 0) process.exit(1)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
