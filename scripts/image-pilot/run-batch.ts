#!/usr/bin/env tsx
/**
 * 万张级批量生图：生成 → 压成 1248×702 webp → 传 OSS `sentences-v3/` → 删本地。
 *
 * 为什么不能像 run.ts 那样存本地：单张 2048×1152 PNG 约 3.2 MB，1 万张就是 32 GB，
 * 这台机器只剩 13 GiB。所以「生成即上传」，本地只留当前并发数那么几张。
 *
 * 为什么压成 webp 1248×702：和现有 sentences-v2 池同规格（gen-sentence-images.ts 的产出），
 * 运行时 <img> 直接能换源，不用改前端尺寸；一张约 200–400 KB，OSS 存储压力也小。
 *
 * 用法：
 *   PIXEL_BASE=... PIXEL_KEY=... PIXEL_CONC=96 \
 *   npx tsx scripts/image-pilot/run-batch.ts --prompts=/tmp/clean10k.json --limit=10000
 *
 * 断点续跑：results.jsonl 里已成功过的 stem 会被跳过（--force 可强制重做）。
 *
 * ⚠️ 幂等复用已被实测证伪（2026-12-01 13:14，同键「qimg3-idemtest-001」同内容提交两次
 *    返回不同 request_id）：平台【不复用】幂等任务，每次提交都新建并计费。所以：
 *   - 网络类错误（fetch failed / 超时 / 断线）【禁止】同键重试 —— 那会生成第二个计费任务。
 *     正确姿势：提交即忘 + 回调驱动收割（回调地址 https://typenow.cn/img-hook/ack，
 *     回调可靠性已由 /home/admin/img-hook.log 实证：completed_at 后 0–1 分钟送达、零重试）；
 *     漏收的用 recover-orphans.mts 按回调清单逐任务找回。
 *   - 服务端显式失败（HTTP 错误/任务 failed）换新键重试是安全的（旧任务未创建成功）。
 *   - 平台受理态（202 / queued / running）自动转 GET /v1/images/tasks/{id} 轮询收割
 *     （【实测查询需要 Authorization 头】，无鉴权返回 API_KEY_REQUIRED）。
 *   - 高并发教训：2000 并发提交风暴会让响应腿连接被重置（任务已在服务端创建+计费但客户端
 *     拿不到响应 → 记 fetch failed → 重试 = 重复计费，当天浪费 ≈78 元）。提交层并发用
 *     PIXEL_NET_CONC（实测 ≤200 socket 零失败，≥400 开始大量连接重置），在途任务让平台排队。
 */
import { createHmac } from "node:crypto"
import { createRequire } from "node:module"
import fs from "node:fs"
import path from "node:path"
import { config as loadEnv } from "dotenv"

const ROOT = path.join(__dirname, "..", "..")
loadEnv({ path: path.join(ROOT, ".env.local") })

const require2 = createRequire(path.join(ROOT, "package.json"))
let sharp: any
try {
  sharp = require2("sharp")
} catch {
  sharp = createRequire(require2.resolve("next/package.json"))("sharp")
}

function arg(name: string): string | undefined {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`))
  return hit?.slice(name.length + 3)
}

const BASE = (process.env.PIXEL_BASE ?? "").replace(/\/+$/, "")
const KEY = process.env.PIXEL_KEY ?? ""
const MODEL = arg("model") ?? process.env.PIXEL_MODEL ?? "gpt-image-2"
const WORDS = arg("words") // 词图模式：--words=<json 路径>（[{word,zh,scene}]），stem=word、上传 words-v3/
const SIZE = process.env.PIXEL_SIZE ?? "2048x1152"
const CONC = Number(process.env.PIXEL_CONC ?? 96)
const RETRY = Number(process.env.PIXEL_RETRY ?? 2)
const LIMIT = Number(arg("limit") ?? 10000)
const OFFSET = Number(arg("offset") ?? 0)
const PROMPTS = WORDS ?? arg("prompts") ?? "/tmp/clean10k.json"
const OUT_DIR = path.join(ROOT, "out", WORDS ? "batch-words" : "batch")
const TMP_DIR = path.join(OUT_DIR, "tmp")
const RESULTS = path.join(OUT_DIR, "results.jsonl")
const PREFIX = process.env.OSS_PREFIX ?? (WORDS ? "words-v3" : "sentences-v3")
const BUCKET = process.env.OSS_BUCKET || "typenow-covers"
const OSS_HOST = `${BUCKET}.oss-cn-hangzhou.aliyuncs.com`
const FORCE = process.argv.includes("--force")
const LOCAL_ONLY = process.env.LOCAL_ONLY === "1"
const IDEM_PREFIX = process.env.PIXEL_IDEM_PREFIX ?? "qimg3" // 提示词模板/风格变了就换前缀，避免同键不同内容 409
const CALLBACK = process.env.PIXEL_CALLBACK ?? "" // 设了才带 callback_url 进平台异步模式（须公网可达），默认同步
const REQUEST_TIMEOUT_MS = 420_000 // 官方文档 curl 示例同款 --max-time 420
const POLL_INTERVAL_MS = Number(process.env.PIXEL_POLL_MS ?? "") || 5_000
const POLL_BUDGET_MS = 420_000
// 幂等批次：粘在 out/batch/.idem-bucket 文件里，同一队列跨轮次/跨进程共享，
// 断线熔断后在途任务仍能用同键找回（官方文档：同键同内容复用任务，不重复计费）。
// 队列全部完成（exit 0）时删除，下一个队列开新批次。
const IDEM_FILE = path.join(OUT_DIR, ".idem-bucket")
fs.mkdirSync(OUT_DIR, { recursive: true }) // 词图模式首跑时 out/batch-words/ 还不存在，先建目录再写桶文件
const IDEM_BUCKET = fs.existsSync(IDEM_FILE)
  ? fs.readFileSync(IDEM_FILE, "utf8").trim()
  : (() => {
      const b = Math.floor(Date.now() / 900_000).toString(36)
      fs.writeFileSync(IDEM_FILE, b)
      return b
    })()

// 连接闸门：平台网关对「同时建立的 TLS 连接数」敏感（实测 128+ 就开始重置连接），
// 高逻辑并发必须在本机限制提交/轮询/下载的实际 socket 总数，否则连接风暴 → fetch failed → 熔断。
// 提交/轮询/下载三类请求统一过这道闸；逻辑并发（worker 数）不受影响，只在本机排队。
const NET_CONC = Number(process.env.PIXEL_NET_CONC ?? "") || 400
let netUsed = 0
const netQueue: Array<() => void> = []
async function netGate<T>(fn: () => Promise<T>): Promise<T> {
  if (netUsed >= NET_CONC) await new Promise<void>((r) => netQueue.push(r))
  netUsed++
  try {
    return await fn()
  } finally {
    netUsed--
    const next = netQueue.shift()
    if (next) next()
  }
}

fs.mkdirSync(TMP_DIR, { recursive: true })

const akId = (process.env.ALIYUN_ACCESS_KEY_ID ?? "").trim()
const akSecret = (process.env.ALIYUN_ACCESS_KEY_SECRET ?? "").trim()
if (!BASE || !KEY) throw new Error("缺少 PIXEL_BASE / PIXEL_KEY")
if (!akId || !akSecret) throw new Error("缺少 ALIYUN_ACCESS_KEY_ID / ALIYUN_ACCESS_KEY_SECRET")

// ── 与 src/lib/sentence-images.ts 完全同口径的 stem，保证运行时能命中 ──────────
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

const STYLE =
  "面向中国小学英语教材的3D皮克斯风格儿童动画，健康阳光、温暖明亮、柔和自然光，浅色干净背景，圆润可爱的卡通角色，穿着保守得体的日常童装或正装，单一视觉中心，画面干净，无文字、无水印，16:9 横幅"

const SAFETY_RULE =
  "安全红线（必须严格遵守）：全年龄儿童适宜（G级），严禁出现任何暴露、低胸、内衣、文胸、泳装、紧身性感身材、成人化或挑逗姿态、捆绑、血腥暴力、持刀持枪、恐怖鬼怪、抽烟喝酒画面；涉及人物时默认画穿着整洁T恤或卫衣的健康儿童或卡通角色。"

function buildPrompt(sentence: string): string {
  return `${STYLE}。画面内容：这句话描述的日常场景 —— “${sentence}”。硬性要求：①画面中只出现这句话里提到的人物和物品，不得自行添加其他人物或宠物；②人物的性别、动作、朝向、数量必须与句子严格一致；③句子里的形容词或状态（胖、短、干净、乱、累、冷、热、断、湿、暗、挤、生气等）必须用画面明确表达；④画面里不要出现任何文字、字幕、标签；⑤${SAFETY_RULE}`
}

// 词图：单体、无场景、纯浅底（与 run.ts 已试产验证的模板一致，防「奶好」文字卡）
function buildWordPrompt(scene: string, word: string): string {
  const body = scene.trim() || `用简洁画面表现英文单词 ${word} 的含义`
  return `${STYLE}。${body}。要求：只画一个主体，居中，占画面 60%~70%，纯浅色背景，不要场景、不要文字、不要多个物体。${SAFETY_RULE}`
}

// ── OSS v1 签名（与 scripts/upload-word-images-oss.ts 同口径）────────────────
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

async function toWebp(raw: Buffer): Promise<Buffer> {
  return sharp(raw).resize(1248, 702, { fit: "cover" }).webp({ quality: 82 }).toBuffer()
}

// 网络类失败（连接被平台重置/超时/中断）：任务创建状态未知
function isNetError(s: string): boolean {
  return /fetch failed|abort|terminated|ECONNRESET|ECONNREFUSED|EPIPE|UND_ERR|socket|timeout|other side closed/i.test(s)
}

// 任务已确定创建（有 statusUrl/rid）但本轮没拿到图：绝不重发（重发=第二个计费任务），
// 交回调/img-hook.log + recover-orphans.mts 按 client_reference 找回。
class RecoverableError extends Error {
  statusUrl: string | null
  requestId: string | null
  constructor(message: string, statusUrl: string | null, requestId: string | null) {
    super(message)
    this.statusUrl = statusUrl
    this.requestId = requestId
  }
}

interface GenResult {
  url: string
  requestId: string | null
}

// 平台受理态轮询：GET /v1/images/tasks/{id}（文档说免鉴权，实测网关要 Authorization，带上无害）；HTTP 200 也可能带 failed，必须看 status
async function pollTask(statusUrl: string): Promise<GenResult> {
  const deadline = Date.now() + POLL_BUDGET_MS
  for (;;) {
    if (Date.now() > deadline)
      throw new RecoverableError(`任务轮询超时 ${statusUrl.slice(0, 120)}`, statusUrl, null)
    await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS + Math.random() * 3_000)) // 抖动错峰，避免齐步走打爆查询接口
    let res: Response
    try {
      res = await netGate(() =>
        fetch(statusUrl, {
          headers: { Authorization: `Bearer ${KEY}` },
          signal: AbortSignal.timeout(30_000),
        })
      )
    } catch {
      continue // 单次查询超时/网络抖动：丢掉本轮重查，不让一条挂起的请求废掉整个任务（预算兜底）
    }
    if (!res.ok) continue // 文档：短暂网络错误/繁忙逐步退避，继续轮
    const json: any = await res.json().catch(() => null)
    const status = String(json?.status ?? "")
    if (status === "completed") {
      const url = (json?.data ?? []).find((d: any) => typeof d?.url === "string")?.url ?? null
      if (!url)
        throw new RecoverableError(
          "任务完成但无图片字段",
          statusUrl,
          typeof json?.request_id === "string" ? json.request_id : null,
        )
      return { url, requestId: typeof json?.request_id === "string" ? json.request_id : null }
    }
    if (status === "failed" || status === "cancelled") {
      throw new Error(`任务 ${status} ${JSON.stringify(json?.error ?? {}).slice(0, 140)}`)
    }
    // queued / running / 未知 → 继续等
  }
}

type Accepted =
  | { kind: "url"; url: string; requestId: string | null }
  | { kind: "task"; statusUrl: string; requestId: string | null }

// 队列条目：句图模式 text=句子（stem 由 normalize+hash 算）；词图模式 text=word、scene=画面描述
interface QueueItem {
  no: number
  text: string
  stem: string
  scene?: string
}

const itemPrompt = (it: QueueItem) => (it.scene !== undefined ? buildWordPrompt(it.scene, it.text) : buildPrompt(it.text))

// 提交一步（受连接闸门约束）：POST /v1/images/generations → 同步完成返回 url，或 202 受理态返回 statusUrl
async function submitOnce(it: QueueItem, idemSuffix: string): Promise<Accepted> {
  const stem = it.stem
  if (!stem) throw new Error("空 stem")
  const body: Record<string, unknown> = {
    model: MODEL,
    prompt: itemPrompt(it),
    n: 1,
    size: SIZE,
    response_format: "url",
    client_reference: stem,
  }
  if (CALLBACK) body.callback_url = CALLBACK
  // cdn_key 交付：平台生成完直接上传到我们的七牛 bucket，返回国内 CDN 链接，跳过其海外资产网关的挂起（实测每张 12-40s）
  if (process.env.PIXEL_CDN_KEY) body.cdn_key = process.env.PIXEL_CDN_KEY
  const res = await netGate(() =>
    fetch(`${BASE}/v1/images/generations`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${KEY}`,
        "Content-Type": "application/json",
        // 幂等键 = 模板版本 + 运行批次 + stem：同键同内容重发时平台复用原任务（不重复计费、找回结果）
        "Idempotency-Key": `${IDEM_PREFIX}-${IDEM_BUCKET}-${stem}${idemSuffix}`,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
  )
  const text = await res.text()
  if (!res.ok) throw new Error(`HTTP ${res.status} ${text.slice(0, 160)}`)
  const json: any = JSON.parse(text)
  const requestId: string | null = typeof json?.request_id === "string" ? json.request_id : null
  const status = String(json?.status ?? "")
  if (status && status !== "completed") {
    // 202 / queued / running 受理态：转任务查询收割。
    // status_url 可能是完整 URL 也可能是相对路径（实测 202 返回 "/v1/images/tasks/imgbill_..."，
    // 与 request_id 的 UUID 不同，所以必须用服务端原样给的地址，不能自己拼 request_id）。
    const raw =
      (typeof json?.status_url === "string" && json.status_url) ||
      (typeof json?.poll_url === "string" && json.poll_url) ||
      ""
    const statusUrl = raw
      ? raw.startsWith("http")
        ? raw
        : `${BASE}${raw}`
      : requestId
        ? `${BASE}/v1/images/tasks/${requestId}`
        : null
    if (!statusUrl) throw new Error(`受理但缺 status_url ${text.slice(0, 140)}`)
    return { kind: "task", statusUrl, requestId }
  }
  let src: string | null = null
  for (const d of json?.data ?? []) {
    if (typeof d?.url === "string") src = d.url
    else if (typeof d?.b64_json === "string") src = `data:image/png;base64,${d.b64_json}`
    if (src) break
  }
  if (!src) {
    // 同步响应丢了图但带 request_id → 查询兜底找回
    if (requestId) return { kind: "task", statusUrl: `${BASE}/v1/images/tasks/${requestId}`, requestId }
    throw new Error(`无图片字段 ${text.slice(0, 140)}`)
  }
  return { kind: "url", url: src, requestId }
}

async function runOne(item: QueueItem, idemSuffix = ""): Promise<string | null> {
  const stem = item.stem
  if (!stem) throw new Error("空 stem")
  const key = `${PREFIX}/${stem}.webp`

  // 提交受闸门约束；轮询与下载在其外（下载也过闸门，避免完成风暴瞬间打爆出站连接）
  const acc = await submitOnce(item, idemSuffix)
  const gen = acc.kind === "url" ? { url: acc.url, requestId: acc.requestId } : await pollTask(acc.statusUrl)
  const raw = gen.url.startsWith("data:")
    ? Buffer.from(gen.url.slice(gen.url.indexOf(",") + 1), "base64")
    : await netGate(async () =>
        Buffer.from(await (await fetch(gen.url, { signal: AbortSignal.timeout(120_000) })).arrayBuffer())
      )
  const webp = await toWebp(raw)
  if (LOCAL_ONLY) {
    const dir = path.join(OUT_DIR, "preview")
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, `${String(item.no).padStart(3, "0")}-${stem}.webp`), webp)
    return gen.requestId
  }
  await upload(key, webp, "image/webp")
  return gen.requestId
}

async function main() {
  const rawJson = JSON.parse(fs.readFileSync(PROMPTS, "utf8"))
  const items: QueueItem[] = (Array.isArray(rawJson) ? rawJson : rawJson.items ?? [])
    .map((x: any, i: number): QueueItem | null => {
      if (WORDS) {
        const w = String(x.word ?? "").toLowerCase().trim()
        return w ? { no: i + 1, text: w, stem: w, scene: String(x.scene ?? "") } : null
      }
      const s = typeof x === "string" ? x : x.en ?? x.english ?? x.sentence ?? ""
      const stem = s ? stemOf(s) : null
      return stem ? { no: i + 1, text: s, stem } : null
    })
    .filter((x): x is QueueItem => x !== null)

  const done = new Set<string>()
  if (fs.existsSync(RESULTS) && !FORCE) {
    for (const line of fs.readFileSync(RESULTS, "utf8").split("\n")) {
      if (!line.trim()) continue
      try {
        const r = JSON.parse(line)
        if (r.ok && r.stem) done.add(r.stem)
      } catch {}
    }
  }

  const picked = items.slice(OFFSET, OFFSET + LIMIT).filter((it) => !done.has(it.stem))

  console.log(
    `模型 ${MODEL}｜并发 ${CONC}｜${WORDS ? "词图" : "句图"}模式｜待跑 ${picked.length} 条（已跳过 ${done.size}）｜上传 ${PREFIX}/｜日志 ${RESULTS}`,
  )

  const log = fs.createWriteStream(RESULTS, { flags: "a" })
  let cursor = 0
  let ok = 0
  let fail = 0
  let consecutiveFail = 0
  let consecutiveNet = 0 // 提交连接被重置是高并发常态（自愈靠 wrapper 下轮重跑），熔断阈值放宽到 50 连击
  const NET_BREAKER = Number(process.env.PIXEL_NET_BREAKER ?? "") || 50
  const t0 = Date.now()

  const worker = async () => {
    for (;;) {
      const i = cursor++
      if (i >= picked.length) return
      const item = picked[i]
      const started = Date.now()
      let err: string | null = null
      let rid: string | null = null
      let idemSuffix = ""
      let submittedUnknown = false
      let pending: { statusUrl: string | null; requestId: string | null } | null = null
      let queueFullTries = 0
      for (let attempt = 0; attempt <= RETRY; attempt += 1) {
        try {
          rid = await runOne(item, idemSuffix)
          err = null
          break
        } catch (e) {
          err = String(e).slice(0, 200)
          if (/HTTP 488|queue_full/i.test(err)) {
            // 网关排队满：任务未创建（不计费），退避后同键重试安全；不占 attempt 配额、不计熔断
            if (++queueFullTries > 8) break
            attempt -= 1
            await new Promise((r) => setTimeout(r, 15_000 + Math.random() * 15_000))
            continue
          }
          if (e instanceof RecoverableError) {
            // 任务已确定创建：绝不重发（重发=第二个计费任务）。挂起，交回调/回收按 client_reference 找回。
            pending = { statusUrl: e.statusUrl, requestId: e.requestId }
            break
          }
          if (err.includes("任务 failed")) {
            // 平台明确判定任务失败（如 image_validation_timeout / image_task_failed）：
            // 任务已建但已死、无产物，换新键重试安全（与显式 4xx 同路径）；不走 submittedUnknown。
            // 只重试一次：平台降级窗口内反复重试只会多烧死任务的计费，剩余交给下轮 wrapper + 孤儿回收
            if (attempt >= 1) break
            idemSuffix = `-${attempt + 1}`
            await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)))
            continue
          }
          const net = isNetError(err)
          const http5 = /^HTTP 5\d\d/.test(err)
          if (net || http5) {
            // 提交响应丢失（任务可能已创建并计费）：不重发。记 submitted-unknown，回调/img-hook.log 兜底。
            submittedUnknown = true
            break
          }
          // 显式拒绝（4xx）或任务 failed：没建成功/已失败无产物，换新键重试安全
          idemSuffix = `-${attempt + 1}`
          await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)))
        }
      }
      const ms = Date.now() - started
      if (pending) {
        fail += 1
        // 任务已在平台创建（服务器慢，非连接风暴）：下轮回调/回收兜底，不计入熔断
        log.write(
          JSON.stringify({
            ts: Date.now(),
            no: item.no,
            en: item.text,
            stem: item.stem,
            ok: false,
            pending: true,
            rid: pending.requestId,
            statusUrl: pending.statusUrl,
            ms,
            error: err,
          }) + "\n",
        )
      } else if (submittedUnknown) {
        fail += 1
        consecutiveNet += 1
        log.write(
          JSON.stringify({ ts: Date.now(), no: item.no, en: item.text, stem: item.stem, ok: false, submittedUnknown: true, ms, error: err }) + "\n",
        )
        if (consecutiveNet >= NET_BREAKER) {
          console.error(`!! 连续 ${consecutiveNet} 次提交连接失败，熔断退出：${err}`)
          log.end()
          process.exit(3)
        }
      } else if (err) {
        fail += 1
        consecutiveFail += 1
        log.write(JSON.stringify({ ts: Date.now(), no: item.no, en: item.text, stem: item.stem, ok: false, ms, error: err }) + "\n")
        if (consecutiveFail >= 10) {
          console.error(`!! 连续 ${consecutiveFail} 失败，熔断退出：${err}`)
          log.end()
          process.exit(3)
        }
      } else {
        ok += 1
        consecutiveFail = 0
        consecutiveNet = 0
        log.write(
          JSON.stringify({ ts: Date.now(), no: item.no, en: item.text, stem: item.stem, key: `${PREFIX}/${item.stem}.webp`, ok: true, ms, bytes: 0, rid }) +
            "\n",
        )
      }
      const total = ok + fail
      if (total % 25 === 0 || total === picked.length) {
        const mins = (Date.now() - t0) / 60000
        console.log(`进度 ${total}/${picked.length}｜成功 ${ok} 失败 ${fail}｜${(total / mins).toFixed(1)} 张/分｜剩余约 ${((picked.length - total) / Math.max(total / mins, 0.1)).toFixed(0)} 分`)
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(CONC, picked.length) }, worker))
  log.end()
  fs.rmSync(IDEM_FILE, { force: true }) // 队列跑完，幂等批次退役；下个队列开新批次
  console.log(`完成：成功 ${ok}，失败 ${fail}，耗时 ${((Date.now() - t0) / 60000).toFixed(1)} 分钟`)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
