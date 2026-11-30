#!/usr/bin/env node
/**
 * 把 courses.learner_count 的 22000 占位值换成「看起来真实」的随机热度（默认只读）。
 *
 * 背景：2026 版课本同步课批量导入时 `learner_count` 全被写成 22000
 * （实测 257 门，全部 category_key='school_sync' AND edition_tag='2026'，
 * 无一例外），于是「最热门」排序里新课整整齐齐排在最前面 —— 一眼假。
 *
 * 取值策略：**不发明分布**，直接按生产库里 982 门真实课的热度做经验分布抽样
 * （逆变换抽样）。这样新课的热度散布与老课完全同形：中位 ~68、p75 ~220、
 * p90 ~674，偶尔有个上千的，也不会出现离谱的巨值把榜首挤掉。
 *
 * 同一门课只写一次：脚本以 `learner_count = 22000` 为条件，
 * 跑第二遍不会再命中（幂等）。
 *
 * 用法：
 *   node scripts/randomize-learner-count.mjs                 # 预览（不写库）
 *   node scripts/randomize-learner-count.mjs --apply         # 执行
 *   node scripts/randomize-learner-count.mjs --apply --seed=42
 */
import { createConnection } from "mysql2/promise"
import fs from "node:fs"

const PLACEHOLDER = 22000
const APPLY = process.argv.includes("--apply")
const seedArg = process.argv.find((a) => a.startsWith("--seed="))
const SEED = seedArg ? Number(seedArg.split("=")[1]) : Date.now()

// mulberry32：小而稳的 PRNG。带 seed 是为了「跑出问题能一模一样复现」，
// 不然随机值不可重放，事后没法解释某一门课为什么热度是 317。
function mulberry32(a) {
  return function () {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const rnd = mulberry32(SEED)

function databaseUrl() {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL
  const m = fs.readFileSync(".env.local", "utf8").match(/^DATABASE_URL=(.*)$/m)
  if (!m) throw new Error("找不到 DATABASE_URL")
  return m[1].trim().replace(/^["']|["']$/g, "")
}

const conn = await createConnection(databaseUrl())
try {
  // 经验分布样本：排除 0（新课/冷门课）与 22000（占位本身）
  const [sample] = await conn.query(
    `SELECT learner_count n FROM courses
     WHERE deleted_at IS NULL AND learner_count NOT IN (0, ?) ORDER BY n`,
    [PLACEHOLDER],
  )
  const pool = sample.map((r) => Number(r.n))
  if (pool.length < 50) throw new Error(`真实热度样本太少（${pool.length}），不敢抽样`)

  const [targets] = await conn.query(
    `SELECT id, title, learner_count FROM courses
     WHERE deleted_at IS NULL AND learner_count = ? ORDER BY title`,
    [PLACEHOLDER],
  )

  console.log(`\n热度随机化${APPLY ? "" : "（预览）"}  seed=${SEED}`)
  console.log(`  经验分布样本：${pool.length} 门真实课`)
  console.log(`  待替换占位：${targets.length} 门（learner_count = ${PLACEHOLDER}）`)

  if (targets.length === 0) {
    console.log("  没有需要处理的占位值，退出。")
  } else {
    // 逆变换抽样：第 i 个目标取样本的 pool[floor(rnd * len)]
    const assigned = targets.map((t) => ({
      id: t.id,
      title: t.title,
      value: pool[Math.floor(rnd() * pool.length)],
    }))
    const vals = assigned.map((a) => a.value).sort((x, y) => x - y)
    const q = (p) => vals[Math.floor(vals.length * p)]
    console.log(`  新值分布：min ${vals[0]} / p50 ${q(0.5)} / p90 ${q(0.9)} / max ${vals[vals.length - 1]}`)
    console.log(`\n  抽样前 10 门：`)
    for (const a of assigned.slice(0, 10)) {
      console.log(`    ${String(a.value).padStart(6)}  ${a.title}`)
    }

    if (APPLY) {
      let updated = 0
      for (const a of assigned) {
        // 条件里再带一次 learner_count = PLACEHOLDER，防止并发下把别人改过的值覆盖掉
        const [res] = await conn.query(
          `UPDATE courses SET learner_count = ? WHERE id = ? AND learner_count = ?`,
          [a.value, a.id, PLACEHOLDER],
        )
        updated += res.affectedRows
      }
      console.log(`\n  已更新 ${updated} 行。`)
    } else {
      console.log(`\n  （预览）没有写库。确认后加 --apply 再跑一次。`)
    }
  }
} finally {
  await conn.end()
}
