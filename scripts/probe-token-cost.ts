#!/usr/bin/env tsx
/**
 * 实测「补一条句子」在三个任务上各烧多少 token —— 用于全站成本估算。
 *
 * 为什么不用字符数硬算：中英混排 + JSON + 中文 explanation 的 token/字符比
 * 在三种输出上差异很大（structure 带大段中文解释、chunks 是短中文片段、
 * words 是逐词条目），按字符估会偏出 2 倍以上。这里直接拿网关返回的
 * usage 字段统计。
 *
 * 用法：npx tsx scripts/probe-token-cost.ts [每档样本数]
 *
 * 不写库、不改数据，只读 10~15 条按长度分档的样本句子，每个任务各调一次。
 */

import { config } from "dotenv"
import { join, dirname } from "path"
import { fileURLToPath } from "url"
import mysql from "mysql2/promise"
import fs from "node:fs"

const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)
config({ path: join(__dirname, "..", ".env.local") })

const PER_BUCKET = Math.max(1, Number(process.argv[2] ?? 3))

interface Usage {
  prompt_tokens?: number
  completion_tokens?: number
  prompt_cache_hit_tokens?: number
}

/** 与 scripts/llm-provider.ts 的 custom provider 同参，否则测出来的不是生产口径。 */
async function call(messages: Array<{ role: string; content: string }>, maxTokens?: number) {
  const res = await fetch(`${process.env.CUSTOM_LLM_BASE_URL!.replace(/\/+$/, "")}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${process.env.CUSTOM_LLM_API_KEY}`,
    },
    body: JSON.stringify({
      model: process.env.CUSTOM_LLM_MODEL,
      messages,
      temperature: 0.3,
      max_tokens: maxTokens,
      reasoning_effort: "none",
      chat_template_kwargs: { enable_thinking: false },
    }),
  })
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`)
  const j = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>
    usage?: Usage
  }
  return {
    content: j.choices?.[0]?.message?.content ?? "",
    usage: j.usage ?? {},
  }
}

function sys(path: string, name: string): string {
  const s = fs.readFileSync(path, "utf8")
  const key = `const ${name} = \``
  const i = s.indexOf(key)
  if (i < 0) throw new Error(`${path} 里找不到 ${name}`)
  const start = i + key.length
  const end = s.indexOf("`", start)
  return s.slice(start, end)
}

interface Sample {
  english: string
  chinese: string
}

async function main(): Promise<void> {
  const pool = mysql.createPool(process.env.DATABASE_URL!)
  // 三档长度：短句（≤20）、常见句（30-50）、长句（90-140）。分档是因为
  // 输入 token 与句长近似线性，只抽均值会低估长尾。
  const buckets: Array<[number, number]> = [
    [8, 22],
    [30, 50],
    [90, 140],
  ]
  const samples: Sample[] = []
  for (const [lo, hi] of buckets) {
    const [rows] = await pool.query(
      `SELECT english, chinese FROM sentences
       WHERE deleted_at IS NULL AND CHAR_LENGTH(english) BETWEEN ? AND ?
       ORDER BY RAND() LIMIT ?`,
      [lo, hi, PER_BUCKET]
    )
    for (const r of rows as Array<{ english: string; chinese: string }>) samples.push(r)
  }

  const structureSys = sys("scripts/analyze-structure.ts", "SYSTEM_PROMPT")
  const chunksSys = sys("scripts/analyze-chunks.ts", "SYSTEM")
  const wordsSys = sys("scripts/analyze-words.ts", "SYSTEM_PROMPT")

  const tasks: Array<{
    name: string
    system: string
    user: (s: Sample) => string
    maxTokens?: number
  }> = [
    {
      name: "structure",
      system: structureSys,
      user: (s) =>
        `句子：${s.english}\n中文：${s.chinese}\n分词表：${s.english
          .split(/\s+/)
          .filter(Boolean)
          .map((t, i) => `${i}:${t}`)
          .join(" ")}`,
    },
    {
      name: "chunks",
      system: chunksSys,
      user: (s) => `句子：${s.english}\n中文参考：${s.chinese}`,
      maxTokens: 1500,
    },
    {
      name: "words",
      system: wordsSys,
      user: (s) => `句子：${s.english}\n中文：${s.chinese}`,
    },
  ]

  console.log(`\n样本数：${samples.length}（每档 ${PER_BUCKET}），模型 ${process.env.CUSTOM_LLM_MODEL}\n`)

  for (const t of tasks) {
    let pt = 0
    let ct = 0
    let hit = 0
    let ok = 0
    for (const s of samples) {
      try {
        const r = await call(
          [
            { role: "system", content: t.system },
            { role: "user", content: t.user(s) },
          ],
          t.maxTokens
        )
        pt += r.usage.prompt_tokens ?? 0
        ct += r.usage.completion_tokens ?? 0
        hit += r.usage.prompt_cache_hit_tokens ?? 0
        ok++
      } catch (e) {
        console.error(`  ${t.name} 样本失败：${e instanceof Error ? e.message : e}`)
      }
    }
    if (ok === 0) {
      console.log(`${t.name}: 全部失败`)
      continue
    }
    console.log(
      `${t.name.padEnd(10)} 输入 ${(pt / ok).toFixed(0).padStart(5)} tok/句` +
        `（缓存命中 ${(hit / ok).toFixed(0)}）` +
        ` · 输出 ${(ct / ok).toFixed(0).padStart(4)} tok/句` +
        ` · 样本 ${ok}`
    )
  }

  await pool.end()
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
