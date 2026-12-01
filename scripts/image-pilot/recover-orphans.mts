#!/usr/bin/env tsx
/**
 * 回收孤儿任务：平台已完成但客户端从未收割的生图。
 *
 * 背景（2026-12-01）：2000 并发提交风暴期间，平台「受理并计费」了远多于待跑句数的任务
 * （回调日志 13,883 个去重任务，实际只对应 ~2,100 个句子），客户端因连接重置拿不到 202/结果，
 * 轮询从未覆盖这些 rid。任务查询响应带 client_reference（=stem）与原图 url，可无成本回收。
 *
 * 流程：
 *   A. 读回调清单 /tmp/cb.tsv（rid\tcompleted_at\tasset_id\turl），逐 rid GET /v1/images/tasks/{rid}
 *      （带鉴权，conc 40），取 client_reference + data[0].url（缺则 recovery.original_assets[0].url）。
 *      结果缓存 out/batch/orphan-tasks.tsv，重跑不重复查询。
 *   B. 按 stem 去重：已在 results.jsonl ok 的 stem 记为重复（丢弃）；其余下载 → 1248×702 webp →
 *      OSS sentences-v3/ → 追加 results.jsonl（带 recovered:true 与原 rid）。
 *
 * 用法：npx tsx scripts/image-pilot/recover-orphans.mts [--reuse] [--max=0]
 */
import { createHmac } from "node:crypto"
import { createRequire } from "node:module"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { config as loadEnv } from "dotenv"

const HERE = path.dirname(fileURLToPath(import.meta.url)) // .mts 是 ESM，没有 __dirname
const ROOT = path.join(HERE, "..", "..")
loadEnv({ path: path.join(ROOT, ".env.local") })
const require2 = createRequire(path.join(ROOT, "package.json"))
let sharp: any
try {
  sharp = require2("sharp")
} catch {
  sharp = createRequire(require2.resolve("next/package.json"))("sharp")
}

const BASE = (process.env.PIXEL_BASE ?? "https://agent3.shyfai.cn").replace(/\/+$/, "")
const KEY =
  (process.env.PIXEL_KEY ??
    fs.readFileSync(path.join(ROOT, "keys/pic_api.txt"), "utf8").match(/sk-[a-f0-9]+/)?.[0] ??
    "").trim()
const akId = (process.env.ALIYUN_ACCESS_KEY_ID ?? "").trim()
const akSecret = (process.env.ALIYUN_ACCESS_KEY_SECRET ?? "").trim()
if (!KEY) throw new Error("缺少 PIXEL_KEY")
if (!akId || !akSecret) throw new Error("缺少 ALIYUN_ACCESS_KEY_ID / SECRET")

const WORDS = process.argv.includes("--words") // 词图回收：client_reference=词本身，上传 words-v3/，结果写 out/batch-words/
const PREFIX = WORDS ? "words-v3" : "sentences-v3"
const BUCKET = process.env.OSS_BUCKET || "typenow-covers"
const OSS_HOST = `${BUCKET}.oss-cn-hangzhou.aliyuncs.com`
const CB = "/tmp/cb.tsv"
const OUT_DIR = path.join(ROOT, "out", WORDS ? "batch-words" : "batch")
const RESULTS = path.join(OUT_DIR, "results.jsonl")
const CACHE = path.join(OUT_DIR, "orphan-tasks.tsv")
const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3)
const QUEUE = arg("queue") ?? "/tmp/queue-replace.json"
const REUSE = process.argv.includes("--reuse")
const MAX = Number(arg("max") ?? 0)

// ── 与 run-batch.ts 完全同口径的 stem / OSS / webp ────────────────────────────
function fnv1a32(str: string, seed: number): number {
  let h = seed >>> 0
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 16777619) >>> 0
  }
  return h >>> 0
}
function normalizeSentenceKey(sentence: string): string {
  return String(sentence ?? "")
    .replace(/[\u2018\u2019\u201B\u2032]/g, "'")
    .replace(/[\u201C\u201D\u201E\u2033]/g, '"')
    .toLowerCase()
    .replace(/[^a-z0-9' ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
}
function hashSentenceKey(key: string): string {
  const a = fnv1a32(key, 2166136261)
  const b = fnv1a32(key, (2166136261 ^ 0x9e3779b9) >>> 0)
  return (a.toString(16).padStart(8, "0") + b.toString(16).padStart(8, "0")).slice(0, 12)
}
const stemOf = (s: string) => {
  const k = normalizeSentenceKey(s)
  return k ? hashSentenceKey(k) : null
}
const STEM_RE = WORDS ? /^[a-z][a-z0-9'-]{0,23}$/ : /^[0-9a-f]{12}$/

function ossAuth(verb: string, key: string, contentType: string, date: Date): string {
  const resource = `/${BUCKET}/${key}`
  const sts = `${verb}\n\n${contentType}\n${date.toUTCString()}\n${resource}`
  return `OSS ${akId}:${createHmac("sha1", akSecret).update(sts).digest("base64")}`
}
async function upload(key: string, body: Buffer, contentType: string): Promise<void> {
  for (let attempt = 0; attempt <= 2; attempt += 1) {
    const date = new Date()
    try {
      const res = await fetch(`https://${OSS_HOST}/${key}`, {
        method: "PUT",
        headers: {
          Date: date.toUTCString(),
          Authorization: ossAuth("PUT", key, contentType, date),
          "Content-Type": contentType,
        },
        body: new Uint8Array(body),
      })
      if (res.ok) return
      const text = await res.text()
      if (res.status < 500 && res.status !== 429) throw new Error(`OSS ${res.status} ${text.slice(0, 120)}`)
    } catch (e) {
      if (attempt === 2) throw e
    }
    await new Promise((r) => setTimeout(r, 800 * (attempt + 1)))
  }
}
const toWebp = (raw: Buffer) => sharp(raw).resize(1248, 702, { fit: "cover" }).webp({ quality: 82 }).toBuffer()

async function pool<T, R>(items: T[], conc: number, fn: (x: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length)
  let cursor = 0
  const worker = async () => {
    for (;;) {
      const i = cursor++
      if (i >= items.length) return
      out[i] = await fn(items[i], i)
    }
  }
  await Promise.all(Array.from({ length: Math.min(conc, items.length) }, worker))
  return out
}

interface Probe {
  rid: string
  stem: string | null
  status: string
  url: string | null
  url2: string | null
}

async function probeOne(rid: string): Promise<Probe> {
  for (let a = 0; a < 2; a += 1) {
    try {
      const r = await fetch(`${BASE}/v1/images/tasks/${rid}`, {
        headers: { Authorization: `Bearer ${KEY}` },
        signal: AbortSignal.timeout(30_000),
      })
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      const j: any = await r.json()
      const d = (j.data ?? [])[0] ?? {}
      const rec = ((j.recovery ?? {}).original_assets ?? [])[0] ?? {}
      return {
        rid,
        stem: typeof j.client_reference === "string" ? j.client_reference : null,
        status: String(j.gateway_status ?? j.status ?? "?"),
        url: typeof d.url === "string" ? d.url : null,
        url2: typeof rec.url === "string" ? rec.url : null,
      }
    } catch (e) {
      if (a === 1) return { rid, stem: null, status: `ERR:${String(e).slice(0, 40)}`, url: null, url2: null }
      await new Promise((r) => setTimeout(r, 1_500))
    }
  }
  throw new Error("unreachable")
}

async function main() {
  // ── A. 查询全部孤儿任务（带缓存）───────────────────────────────────────────
  const cbRows = fs
    .readFileSync(CB, "utf8")
    .trim()
    .split("\n")
    .map((l) => l.split("\t"))
    .filter((p) => p.length >= 4 && p[0].length > 20) // rid 是完整 UUID；stem 校验在 B 段做
  console.log(`回调清单 ${cbRows.length} 个 rid`)

  let probes: Probe[]
  if (REUSE && fs.existsSync(CACHE)) {
    probes = fs
      .readFileSync(CACHE, "utf8")
      .trim()
      .split("\n")
      .filter(Boolean)
      .map((l) => {
        const [rid, stem, status, url, url2] = l.split("\t")
        return { rid, stem: stem === "-" ? null : stem, status, url: url === "-" ? null : url, url2: url2 === "-" ? null : url2 }
      })
    console.log(`缓存命中 ${probes.length} 条（--reuse）`)
  } else {
    const slice = MAX > 0 ? cbRows.slice(0, MAX) : cbRows
    // 增量探查：缓存里已有的 rid 直接复用，只探新 rid（wrapper 每轮前跑一次，几秒级）
    const cached = new Map<string, Probe>()
    if (fs.existsSync(CACHE)) {
      for (const l of fs.readFileSync(CACHE, "utf8").split("\n")) {
        if (!l.trim()) continue
        const [rid, stem, status, url, url2] = l.split("\t")
        cached.set(rid, { rid, stem: stem === "-" ? null : stem, status, url: url === "-" ? null : url, url2: url2 === "-" ? null : url2 })
      }
    }
    const fresh = slice.filter((p) => !cached.has(p[0]))
    let probed: Probe[] = []
    if (fresh.length) {
      const t0 = Date.now()
      probed = await pool(fresh, 40, async (p, i) => {
        const r = await probeOne(p[0])
        if ((i + 1) % 500 === 0) console.log(`已查询 ${i + 1}/${fresh.length}（${((Date.now() - t0) / 60000).toFixed(1)} 分）`)
        return r
      })
      console.log(`新探 ${probed.length} 条（缓存复用 ${slice.length - fresh.length}），耗时 ${((Date.now() - t0) / 60000).toFixed(1)} 分`)
    } else {
      console.log(`无新 rid，全部走缓存 ${slice.length} 条`)
    }
    // 只保留本次清单内的 rid，避免缓存陈旧 rid 混入
    const inList = new Set(slice.map((p) => p[0]))
    probes = [...cached.values(), ...probed].filter((p) => inList.has(p.rid))
    fs.writeFileSync(
      CACHE,
      probes.map((p) => [p.rid, p.stem ?? "-", p.status, p.url ?? "-", p.url2 ?? "-"].join("\t")).join("\n") + "\n",
    )
  }

  // ── B. 按 stem 分组回收 ──────────────────────────────────────────────────
  const done = new Set<string>()
  for (const line of fs.readFileSync(RESULTS, "utf8").split("\n")) {
    if (!line.trim()) continue
    try {
      const r = JSON.parse(line)
      if (r.ok && r.stem) done.add(r.stem)
    } catch {}
  }

  const queueSent: string[] = (() => {
    try {
      const j = JSON.parse(fs.readFileSync(QUEUE, "utf8"))
      return (Array.isArray(j) ? j : j.items ?? []).map((x: any) => (typeof x === "string" ? x : x.en ?? x.english ?? "")).filter(Boolean)
    } catch {
      return []
    }
  })()
  const enByStem = new Map<string, string>()
  if (!WORDS) {
    for (const s of queueSent) {
      const st = stemOf(s)
      if (st && !enByStem.has(st)) enByStem.set(st, s)
    }
  } // 词图模式 en=词本身，无需队列反查
  const extractSentence = (p: string | null): string | null => {
    if (!p) return null
    const m = p.match(/[“"]([^”"]{2,300})[”"]/)
    return m ? m[1].trim() : null
  }

  const byStem = new Map<string, Probe[]>()
  let noStem = 0
  for (const p of probes) {
    // 词图模式额外排除 12 位 hex（那是句图 stem；真英文词不可能长成 12 位纯 hex）
    if (!p.stem || !STEM_RE.test(p.stem) || (WORDS && /^[0-9a-f]{12}$/.test(p.stem))) {
      noStem += 1
      continue
    }
    const arr = byStem.get(p.stem) ?? []
    arr.push(p)
    byStem.set(p.stem, arr)
  }
  // 同一句子可能有多个重复任务：按完成时间倒序排，先试最新的（旧资产可能已过期）
  const doneAt = new Map(cbRows.map((p) => [p[0], Number(p[1]) || 0]))

  let dupTasks = 0
  const pending: { stem: string; cands: Probe[] }[] = []
  for (const [stem, arr] of byStem) {
    if (done.has(stem)) {
      dupTasks += arr.length
      continue
    }
    const cands = arr
      .filter((x) => x.url || x.url2)
      .sort((a, b) => (doneAt.get(b.rid) ?? 0) - (doneAt.get(a.rid) ?? 0))
    if (cands.length) pending.push({ stem, cands })
  }
  console.log(
    `孤儿任务 ${probes.length}｜无 stem(测试/异常) ${noStem}｜不同句子 ${byStem.size}｜其中已完成句子(重复浪费) ${dupTasks} 任务｜可回收句子 ${pending.length}`,
  )

  const log = fs.createWriteStream(RESULTS, { flags: "a" })
  let okN = 0
  let failN = 0
  let expiredN = 0
  const t1 = Date.now()
  await pool(pending, 12, async (item) => {
    const { stem, cands } = item
    let lastErr: unknown = null
    let sawExpired = false
    let recovered = false
    outer: for (const probe of cands) {
      const urls = [probe.url, probe.url2].filter((u): u is string => !!u)
      for (const u of urls) {
        try {
          const res = await fetch(u, {
            signal: AbortSignal.timeout(120_000),
            headers: u.includes("/tasks/") ? { Authorization: `Bearer ${KEY}` } : {},
          })
          if (!res.ok) throw new Error(`HTTP ${res.status}`)
          const raw = Buffer.from(await res.arrayBuffer())
          const webp = await toWebp(raw)
          const key = `${PREFIX}/${stem}.webp`
          await upload(key, webp, "image/webp")
          log.write(
            JSON.stringify({
              ts: Date.now(),
              no: 0,
              en: enByStem.get(stem) ?? stem,
              stem,
              key,
              ok: true,
              ms: 0,
              bytes: webp.length,
              rid: probe.rid,
              recovered: true,
            }) + "\n",
          )
          okN += 1
          if (okN % 50 === 0)
            console.log(`已回收 ${okN}/${pending.length}（${((Date.now() - t1) / 60000).toFixed(1)} 分）`)
          recovered = true
          break outer
        } catch (e) {
          lastErr = e
          if (/HTTP 477/.test(String(e))) sawExpired = true
        }
      }
    }
    if (!recovered) {
      failN += 1
      if (sawExpired) expiredN += 1
      console.error(`回收失败 ${stem}: ${String(lastErr).slice(0, 120)}${sawExpired ? "（资产过期）" : ""}`)
    }
  })
  log.end()
  console.log(`回收完成：成功 ${okN}，失败 ${failN}（其中资产过期 ${expiredN}），耗时 ${((Date.now() - t1) / 60000).toFixed(1)} 分`)
  console.log(`浪费统计：重复生成任务 ${dupTasks} 个（每张 0.006 元 ≈ ${(dupTasks * 0.006).toFixed(1)} 元）`)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
