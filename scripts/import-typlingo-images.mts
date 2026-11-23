#!/usr/bin/env tsx
/**
 * 把 typlingo 的句图 / 词图导入我们自己的 OSS（`sentences-v2/`、`words-v2/` 前缀）。
 *
 * ── 为什么不直接热链 ────────────────────────────────────────────────────────
 * 跨站引用竞品 CDN 既不稳定（他们可随时关目录 / 加 referer 白名单），也会把
 * 我们页面的可用性绑在别人身上。图必须先落到 `typenow-covers` 桶里再对外。
 *
 * ── 为什么用 `-v2` 前缀而不是覆盖旧对象 ─────────────────────────────────────
 * 旧图（`sentences/`、`words/`）一个字节都不动，回滚只需要把常量前缀改回去；
 * 覆盖同名对象是不可逆的（OSS 没有回收站）。
 *
 * ── 两段式 ──────────────────────────────────────────────────────────────────
 *   npx tsx scripts/import-typlingo-images.mts --plan    # 只算清单，不联网写
 *   npx tsx scripts/import-typlingo-images.mts --apply   # 下载 + 上传（幂等，可中断重跑）
 *
 * 清单来源：`/tmp/tp-all.json`（typlingo 全量句子，已抓）与 `/tmp/our-sent-keys.txt`
 * （我们库的归一化句子键）。两个文件缺一个就拒绝运行 —— 宁可报错也不要静默少导。
 */
import { config } from "dotenv"
import { createHash, createHmac } from "crypto"
import { readFileSync, writeFileSync, existsSync } from "fs"
import { join, dirname } from "path"
import { fileURLToPath } from "url"
import { normalizeSentenceKey, sentenceImageStem } from "../src/lib/sentence-images"

const __dirname = dirname(fileURLToPath(import.meta.url))
config({ path: join(__dirname, "..", ".env.local") })

const APPLY = process.argv.includes("--apply")
const PLAN_FILE = "/tmp/typlingo-import.json"
const BUCKET = process.env.OSS_BUCKET || "typenow-covers"
const OSS_ENDPOINT = `${BUCKET}.oss-cn-hangzhou.aliyuncs.com`
const CONCURRENCY = 8

const akId = process.env.ALIYUN_ACCESS_KEY_ID?.trim()
const akSecret = process.env.ALIYUN_ACCESS_KEY_SECRET?.trim()

function ossAuth(verb: string, key: string, contentType: string, date: Date): string {
  const resource = `/${BUCKET}/${key}`
  const sts = `${verb}\n\n${contentType}\n${date.toUTCString()}\n${resource}`
  return `OSS ${akId}:${createHmac("sha1", akSecret!).update(sts).digest("base64")}`
}

async function put(key: string, body: Buffer, contentType: string): Promise<void> {
  const date = new Date()
  const res = await fetch(`https://${OSS_ENDPOINT}/${key}`, {
    method: "PUT",
    headers: {
      Date: date.toUTCString(),
      Authorization: ossAuth("PUT", key, contentType, date),
      "Content-Type": contentType,
      "Cache-Control": "public, max-age=31536000, immutable",
    },
    body,
  })
  if (res.status !== 200) throw new Error(`PUT ${key} → ${res.status} ${(await res.text()).slice(0, 160)}`)
}

const sha256 = (w: string) => createHash("sha256").update(w).digest("hex")

interface Plan {
  sentences: { stem: string; en: string; src: string }[]
  words: { word: string; src: string }[]
}

function buildPlan(): Plan {
  if (!existsSync("/tmp/tp-all.json")) throw new Error("缺少 /tmp/tp-all.json（typlingo 全量句子）")
  if (!existsSync("/tmp/our-sent-keys.txt")) throw new Error("缺少 /tmp/our-sent-keys.txt（我们库的句子键）")

  const ours = new Set(readFileSync("/tmp/our-sent-keys.txt", "utf8").split("\n").filter(Boolean))
  const all = JSON.parse(readFileSync("/tmp/tp-all.json", "utf8")) as { en: string; img: string }[]

  // 句图：只导「typlingo 有图 且 我们库里有同一句」的，一图一句。
  const byStem = new Map<string, { stem: string; en: string; src: string }>()
  for (const s of all) {
    if (!s.img) continue
    const key = normalizeSentenceKey(s.en)
    if (!key || !ours.has(key)) continue
    const stem = sentenceImageStem(s.en)
    if (!stem || byStem.has(stem)) continue
    byStem.set(stem, { stem, en: s.en, src: s.img })
  }

  // 词图：我们词表里的词，typlingo 的 by-text 池有图就收。
  const ourWords = readFileSync("/tmp/our-words.txt", "utf8").split("\n").filter(Boolean)
  const words = ourWords.map((word) => ({
    word,
    src: `https://audio.typlingo.com/course-covers/by-text/${sha256(word)}.webp`,
  }))

  return { sentences: [...byStem.values()], words }
}

async function probeWords(plan: Plan): Promise<Plan> {
  const ok: { word: string; src: string }[] = []
  let i = 0
  async function worker() {
    while (i < plan.words.length) {
      const w = plan.words[i++]
      try {
        const r = await fetch(w.src, { method: "HEAD" })
        if (r.status === 200) ok.push(w)
      } catch { /* 网络抖动：不收录，下一轮可补 */ }
    }
  }
  await Promise.all(Array.from({ length: 12 }, worker))
  console.error(`词图探测完成：${ok.length}/${plan.words.length}`)
  return { ...plan, words: ok }
}

async function download(src: string): Promise<Buffer> {
  const r = await fetch(src)
  if (!r.ok) throw new Error(`GET ${src} → ${r.status}`)
  const buf = Buffer.from(await r.arrayBuffer())
  if (buf.length < 2000) throw new Error(`GET ${src} 返回疑似占位（${buf.length}B）`)
  return buf
}

async function main() {
  // apply 必须读 plan 阶段写好的清单：那里已经探过 404，直接用会去下载不存在的词图。
  const plan: Plan = APPLY && existsSync(PLAN_FILE) ? JSON.parse(readFileSync(PLAN_FILE, "utf8")) : await probeWords(buildPlan())
  if (!APPLY) writeFileSync(PLAN_FILE, JSON.stringify(plan, null, 1))

  console.log(`\n${APPLY ? "⬆️  上传" : "📋 规划"}  句图 ${plan.sentences.length} 张 / 词图 ${plan.words.length} 张\n`)
  if (!APPLY) {
    console.log("清单已写入", PLAN_FILE, "。确认后加 --apply 上传。")
    return
  }
  if (!akId || !akSecret) throw new Error("缺少 ALIYUN_ACCESS_KEY_ID / ALIYUN_ACCESS_KEY_SECRET")

  let i = 0, done = 0, fail = 0
  async function worker() {
    while (i < plan.sentences.length) {
      const item = plan.sentences[i++]
      try {
        const buf = await download(item.src)
        await put(`sentences-v2/${item.stem}.webp`, buf, "image/webp")
        done++
      } catch (e) { fail++; console.error("句图失败", item.stem, (e as Error).message) }
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker))
  console.log(`句图完成 ${done} 失败 ${fail}`)

  i = 0; done = 0; fail = 0
  async function worker2() {
    while (i < plan.words.length) {
      const item = plan.words[i++]
      try {
        const buf = await download(item.src)
        await put(`words-v2/${item.word}.webp`, buf, "image/webp")
        done++
        if (done % 500 === 0) console.error("词图", done, "/", plan.words.length)
      } catch (e) { fail++; console.error("词图失败", item.word, (e as Error).message) }
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker2))
  console.log(`词图完成 ${done} 失败 ${fail}`)
}

main().catch((e) => { console.error(e); process.exit(1) })
