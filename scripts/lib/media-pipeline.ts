/**
 * 「拿一个视频文件生成一节动画跟练课」用到的外部能力：
 *   · 阿里云 OSS 上传（对象存储 + CDN）
 *   · DashScope 语音转写（paraformer-v2）
 *   · DashScope 文本模型（自有的其他素材没有原文，要靠它清洗/翻译）
 *   · ffmpeg 抽音轨与静音检测
 *
 * 为什么抽出来放 lib：导入一集是「转码 → 上传 → 转写 → 清洗 → 对齐」五步流水线，
 * 真正跑起来时这些会被调用很多次（108 集就是一个循环）。放在 lib 里，
 * `build-course-from-video.ts` 只负责业务编排。
 */

import crypto from "node:crypto"
import { readFileSync } from "node:fs"
import { spawnSync } from "node:child_process"
import https from "node:https"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

// ─── 环境 ─────────────────────────────────────────────────────────────────────

export interface PipelineEnv {
  ALIYUN_ACCESS_KEY_ID: string
  ALIYUN_ACCESS_KEY_SECRET: string
  /** 走 DashScope 转写 / 通义文本时才需要；本机 Whisper + 自建路由时可以为空。 */
  DASHSCOPE_API_KEY?: string
  /** CDN 域名（默认 cdn.typenow.cn）。上传后拼出的公开 URL 用它。 */
  CDN_BASE?: string
  /**
   * 自建 LLM 路由（与站点 `src/lib/llm.ts` 同一套环境变量）。
   * 三件套齐全时 `chat()` 走它，不再花 DashScope 的文本额度。
   */
  CUSTOM_LLM_BASE_URL?: string
  CUSTOM_LLM_API_KEY?: string
  CUSTOM_LLM_MODEL?: string
}

/**
 * 读 .env.local。之所以自己 parse 而不是用 dotenv：
 * 这个脚本要在 `npx tsx` 下裸跑、也可能被别的脚本 import，少一个隐式副作用。
 * 注意只取 `KEY=VALUE` 形态，`#` 开头与空行跳过，与仓库其它脚本一致。
 */
export function loadEnv(): PipelineEnv {
  const path = join(process.cwd(), ".env.local")
  const env: Record<string, string> = {}
  for (const line of readFileSync(path, "utf8").split("\n")) {
    if (!line.includes("=") || line.trim().startsWith("#")) continue
    const i = line.indexOf("=")
    env[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^["']|["']$/g, "")
  }
  // 只有 OSS 是硬性的：转写可以换本机 Whisper，文本可以走自建路由，
  // 但视频总得传上 CDN。DASHSCOPE_API_KEY 缺失时由各调用点自己报错。
  //
  // 进程环境变量**优先于** .env.local：新主体（miaoxueshe-covers）属于另一个阿里云
  // 账号，.env.local 里那对 AK 只能写旧桶。批量导素材时用 env 传新 AK 更安全，
  // 不必把两套密钥都塞进项目配置文件（2026-11 踩过：用旧 AK 写新桶报 403
  // "You have no right to access this object because of bucket acl."）。
  for (const key of ["ALIYUN_ACCESS_KEY_ID", "ALIYUN_ACCESS_KEY_SECRET", "CDN_BASE", "OSS_BUCKET", "OSS_REGION"]) {
    if (process.env[key]) env[key] = process.env[key] as string
  }
  const need = ["ALIYUN_ACCESS_KEY_ID", "ALIYUN_ACCESS_KEY_SECRET"]
  const missing = need.filter((k) => !env[k])
  if (missing.length) throw new Error(`.env.local 缺少：${missing.join(", ")}`)
  return env as unknown as PipelineEnv
}

// ─── OSS ──────────────────────────────────────────────────────────────────────

// 桶/区域允许用环境变量覆盖：新主体（miaoxueshe.cn）的素材在 miaoxueshe-covers，
// 与旧站 typenow-covers 并存；不写环境变量时行为与以前完全一致。
const OSS_BUCKET = process.env.OSS_BUCKET ?? "typenow-covers"
const OSS_REGION = process.env.OSS_REGION ?? "cn-hangzhou"
const OSS_HOST = `${OSS_BUCKET}.oss-${OSS_REGION}.aliyuncs.com`

/**
 * OSS V1 签名。两个坑都实测踩过：
 *   1. `CanonicalizedResource` **必须含桶名**（`/桶名/key`），即使请求发往
 *      `桶名.oss-cn-hangzhou.aliyuncs.com`。不含桶名会 403 SignatureDoesNotMatch
 *      —— 网上不少示例写的是不含，那是错的。
 *   2. 该桶禁用了路径风格（报 SecondLevelDomainForbidden），只能用三级域名。
 * 所以这里固定虚拟主机风格 + 含桶名的 resource。
 */
/**
 * 网络抖动兜底。
 *
 * 实测本机到阿里云偶发 `UND_ERR_CONNECT_TIMEOUT`（undici 的 connect timeout
 * 是 10 秒，抖一下就到）。这类失败会伪装成「上传/转写失败」，重试一次就好，
 * 所以除签名错误（4xx）之外一律重试。签名是成功后才处理的，重试不会重复扣费。
 */
/**
 * undici 抛的所有网络错误 message 都只有一句 `fetch failed`，真正的原因
 * （ENOTFOUND / UND_ERR_CONNECT_TIMEOUT / ECONNRESET / UND_ERR_HEADERS_TIMEOUT）
 * 藏在 `e.cause` 里。不打出来就永远分不清是 DNS、超时还是被服务端掐断，
 * 这一整轮批量导入的排查就是被这句空话拖慢的。
 */
function errorDetail(e: unknown): string {
  const base = e instanceof Error ? e.message : String(e)
  const seen = new Set<unknown>()
  const parts = [base]
  let cur: unknown = (e as { cause?: unknown })?.cause
  while (cur && !seen.has(cur) && parts.length < 4) {
    seen.add(cur)
    const c = cur as { message?: string; code?: string }
    const bit = [c.code, c.message].filter(Boolean).join(" ")
    if (bit) parts.push(bit)
    cur = (cur as { cause?: unknown })?.cause
  }
  return parts.join(" ← ")
}

async function retry<T>(label: string, fn: () => Promise<T>, attempts = 6): Promise<T> {
  let last: unknown
  for (let i = 1; i <= attempts; i++) {
    try {
      return await fn()
    } catch (e) {
      last = e
      const msg = errorDetail(e)
      // 4xx 是参数/权限问题，重试无用，直接抛。
      if (/失败 (4\d\d)/.test(msg)) throw e
      console.warn(`  ⚠️ ${label} 第 ${i}/${attempts} 次失败：${msg}`)
      // 大文件上传失败多半是连接被掐，退避久一点再试，别一秒一次撞墙。
      if (i < attempts) await new Promise((r) => setTimeout(r, 3000 * i))
    }
  }
  throw last
}

/**
 * 一个自己控超时的 HTTPS 请求，返回 { status, text }。
 *
 * 为什么不用 `fetch`（undici）：undici 的 **connect timeout 写死 10 秒**，
 * 只能通过自定义 Agent/dispatcher 改，而 Next 运行时里没有可用的 undici 包。
 * 实测本机到阿里云杭州 TLS 握手在 0.2s–14s 之间大幅抖动（`curl` 平均 1–2s，
 * 但明显有长尾），10 秒的上限意味着**正常链路也会被误判成失败** —— 这一轮
 * 批量导入里几十次 `fetch failed` 全是 `UND_ERR_CONNECT_TIMEOUT`，重试 6 次
 * 也照样挂，就是卡在这个写死的 10 秒上。
 *
 * 换 node:https 后超时由我们自己定（默认 120 秒，上传给 10 分钟），
 * 而且连接错误能拿到真正的 code（ECONNRESET / ETIMEDOUT / ENOTFOUND），
 * 不再只有一句 `fetch failed`。
 */
function httpsText(
  url: string,
  options: {
    method?: string
    headers?: Record<string, string>
    body?: string | Buffer
    /** 整个请求（含建连）的上限，毫秒 */
    timeoutMs?: number
  } = {},
): Promise<{ status: number; text: string }> {
  const { method = "GET", headers = {}, body, timeoutMs = 120_000 } = options
  return new Promise((resolve, reject) => {
    const req = https.request(url, { method, headers, timeout: timeoutMs }, (res) => {
      const chunks: Buffer[] = []
      res.on("data", (c: Buffer) => chunks.push(c))
      res.on("end", () => resolve({ status: res.statusCode ?? 0, text: Buffer.concat(chunks).toString("utf8") }))
      res.on("error", reject)
    })
    req.on("timeout", () => {
      req.destroy(new Error(`请求超时 ${timeoutMs}ms: ${method} ${url}`))
    })
    req.on("error", reject)
    req.end(body)
  })
}

function ossSign(secret: string, verb: string, contentType: string, date: string, resource: string) {
  const stringToSign = `${verb}\n\n${contentType}\n${date}\n${resource}`
  return crypto.createHmac("sha1", secret).update(stringToSign).digest("base64")
}

export async function ossPut(
  env: PipelineEnv,
  key: string,
  filePath: string,
  contentType: string,
): Promise<string> {
  const body = readFileSync(filePath)
  // Date 与签名每 15 分钟就会失效，所以放进重试闭包里重新生成。
  await retry(`OSS PUT ${key}`, async () => {
    const date = new Date().toUTCString()
    const signature = ossSign(env.ALIYUN_ACCESS_KEY_SECRET, "PUT", contentType, date, `/${OSS_BUCKET}/${key}`)
    const res = await httpsText(`https://${OSS_HOST}/${key}`, {
      method: "PUT",
      headers: {
        Date: date,
        Authorization: `OSS ${env.ALIYUN_ACCESS_KEY_ID}:${signature}`,
        "Content-Type": contentType,
        "Content-Length": String(body.length),
      },
      body,
      // Bear 一集 24 分钟、转码后 120-160M，给它 10 分钟。
      timeoutMs: 600_000,
    })
    if (res.status < 200 || res.status >= 300) {
      throw new Error(`OSS PUT ${key} 失败 ${res.status}: ${res.text.slice(0, 300)}`)
    }
  })
  // 与 OSS_BUCKET 同理：域名也可由环境变量决定，.env.local 里的 CDN_BASE 优先。
  // 两种写法都接受：`cdn.x.cn` 或 `https://cdn.x.cn`（后者不剥协议会拼出 https://https://…）。
  const cdnBase = (env.CDN_BASE ?? process.env.CDN_BASE ?? "cdn.typenow.cn")
    .replace(/^https?:\/\//, "")
    .replace(/\/+$/, "")
  return `https://${cdnBase}/${key}`
}

export async function ossDelete(env: PipelineEnv, key: string): Promise<void> {
  await retry(`OSS DELETE ${key}`, async () => {
    const date = new Date().toUTCString()
    const resource = `/${OSS_BUCKET}/${key}`
    const signature = ossSign(env.ALIYUN_ACCESS_KEY_SECRET, "DELETE", "", date, resource)
    const res = await httpsText(`https://${OSS_HOST}/${key}`, {
      method: "DELETE",
      headers: { Date: date, Authorization: `OSS ${env.ALIYUN_ACCESS_KEY_ID}:${signature}` },
    })
    // 404 说明目标本来就不在，对调用方是成功。
    if (res.status >= 300 && res.status !== 404) throw new Error(`OSS DELETE ${key} 失败 ${res.status}`)
  })
}

// ─── ffmpeg ───────────────────────────────────────────────────────────────────

function run(cmd: string, args: string[]): string {
  const r = spawnSync(cmd, args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })
  if (r.status !== 0) {
    throw new Error(`${cmd} 失败(${r.status}): ${(r.stderr ?? "").slice(-800)}`)
  }
  return `${r.stdout ?? ""}${r.stderr ?? ""}`
}

/** 媒体时长（毫秒）。用 ffprobe 而不是播放器上报：导入时还没有任何客户端。 */
export function probeDurationMs(file: string): number {
  const out = run("ffprobe", [
    "-v", "error",
    "-show_entries", "format=duration",
    "-of", "default=noprint_wrappers=1:nokey=1",
    file,
  ])
  const sec = Number.parseFloat(out.trim())
  if (!Number.isFinite(sec)) throw new Error(`读不到时长: ${out.slice(0, 200)}`)
  return Math.round(sec * 1000)
}

/**
 * 转成浏览器一定能播的形态：H.264 + AAC + faststart。
 *
 * 这步不能省。用户给的素材常见两种「看着是 mp4、其实浏览器放不了」：
 *   · mpeg4 (MPEG-4 Part 2) —— 实测《小猪佩奇》S101 就是，`ffprobe` 显示
 *     codec_name=mpeg4，Chrome/Safari 都只黑屏不报错；
 *   · H.265/HEVC —— 与目标播放器只收 H.264 的理由相同。
 * `+faststart` 把 moov 挪到文件头，否则必须整段下载完才能开播。
 */
export function transcodeToH264(
  input: string,
  output: string,
  scale = "1280:720",
  crf = "22",
  // 批量导入时同一台机器要并行跑好几路 ffmpeg，每路默认开满 8 线程会把
  // load 顶到 48（实测），CPU 抢成一片反而处处慢、连接还容易被掐。
  // 用 THREADS 环境变量限住单路线程数，并行才真正并行得起来。
  threads = process.env.THREADS ?? "4",
): void {
  run("ffmpeg", [
    "-y", "-hide_banner", "-loglevel", "error",
    // 素材里有坏包（实测 Peppa S3E01 的 AAC 音轨 scalefactor bands 越界，
    // 解码错误率 0.9985 > 默认上限 0.667 就整条转码失败）。
    // 这些开关让 ffmpeg 丢掉坏帧继续走，别为几帧坏数据废掉整集。
    "-err_detect", "ignore_err", "-fflags", "+discardcorrupt",
    "-max_error_rate", "1.0",
    "-i", input,
    // preset：medium→veryfast 实测同一集 13.4s→8.5s，体积 7.9M→7.8M
    // （crf 23 下 1080p→720p 几乎不涨），批量导入没有理由用 medium。
    "-c:v", "libx264", "-preset", "veryfast", "-crf", crf, "-threads", threads,
    "-profile:v", "high", "-level", "4.0", "-pix_fmt", "yuv420p",
    // 等比缩放 + 补边：佩奇是 16:9，1280:720 正好铺满；Little Bear 是 512x384 的
    // 4:3，直接 scale=1280:720 会把人拉横，这里改成等比缩放再补黑边。
    "-vf", `scale=${scale}:force_original_aspect_ratio=decrease,pad=${scale}:(ow-iw)/2:(oh-ih)/2`,
    "-c:a", "aac", "-b:a", "128k", "-ac", "2",
    "-movflags", "+faststart",
    output,
  ])
}

/** 抽 16k 单声道 mp3：转写只需要语音，压到 1/8 大小，上传和识别都快。 */
export function extractAudio(video: string, output: string): void {
  run("ffmpeg", [
    "-y", "-hide_banner", "-loglevel", "error",
    "-err_detect", "ignore_err", "-fflags", "+discardcorrupt",
    "-max_error_rate", "1.0",
    "-i", video, "-vn", "-ac", "1", "-ar", "16000",
    "-c:a", "libmp3lame", "-b:a", "64k",
    output,
  ])
}

export interface SpeechInterval {
  /** 毫秒 */
  start: number
  end: number
}

/**
 * 静音检测 → 说话区间。
 *
 * 为什么要自己算一遍而不直接用转写给的起止：paraformer 对英文给的是**整段**
 * 级别的时间，实测出现过 12.5 秒一段（内容其实是三句话）。静音点是真实声学
 * 边界，用它把长段切碎，比信任模型的分句靠谱。
 *
 * 参数取 -32dB / 0.45s：动画片配音底噪低、句间有明确停顿；再短会把词间停顿
 * 也当成句子边界。
 */
export function detectSpeechIntervals(audio: string, noiseDb = -32, minSilenceSec = 0.45): SpeechInterval[] {
  const out = run("ffmpeg", [
    "-hide_banner", "-nostats",
    "-i", audio,
    "-af", `silencedetect=noise=${noiseDb}dB:d=${minSilenceSec}`,
    "-f", "null", "-",
  ])
  const silences: Array<{ start: number; end?: number }> = []
  for (const line of out.split("\n")) {
    const s = line.match(/silence_start:\s*(-?[\d.]+)/)
    if (s) silences.push({ start: Number.parseFloat(s[1]) })
    const e = line.match(/silence_end:\s*([\d.]+)/)
    if (e && silences.length) silences[silences.length - 1].end = Number.parseFloat(e[1])
  }
  const total = probeDurationMs(audio) / 1000
  const intervals: SpeechInterval[] = []
  let cursor = 0
  for (const s of silences) {
    if (s.start > cursor + 0.05) intervals.push({ start: Math.round(cursor * 1000), end: Math.round(s.start * 1000) })
    cursor = s.end ?? total
  }
  if (total > cursor + 0.05) intervals.push({ start: Math.round(cursor * 1000), end: Math.round(total * 1000) })
  return intervals.filter((i) => i.end - i.start > 120)
}

// ─── DashScope ────────────────────────────────────────────────────────────────

const DS_BASE = "https://dashscope.aliyuncs.com/api/v1"

export interface AsrWord {
  begin_time: number
  end_time: number
  text: string
  punctuation?: string
}
export interface AsrSentence {
  begin_time: number
  end_time: number
  text: string
  words?: AsrWord[]
}
export interface AsrTranscript {
  sentences: AsrSentence[]
}

/**
 * 录音文件转写（异步任务）。返回逐句结果，含 begin_time/end_time（毫秒）。
 *
 * ⚠️ 实测 paraformer-v2 对英文的**词级时间是均匀铺的**（每个词恰好 429ms），
 * 不能直接拿来切句；句子级时间基本可信。所以下游一律用「静音边界 + 句级时间」
 * 做对齐，不用 words。
 */
export async function transcribe(env: PipelineEnv, audioUrl: string, model = "paraformer-v2"): Promise<AsrTranscript> {
  const submit = await retry("转写提交", () =>
    httpsText(`${DS_BASE}/services/audio/asr/transcription`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.DASHSCOPE_API_KEY}`,
        "Content-Type": "application/json",
        "X-DashScope-Async": "enable",
      },
      body: JSON.stringify({
        model,
        input: { file_urls: [audioUrl] },
        parameters: { language_hints: ["en"], channel_id: [0] },
      }),
    }),
  )
  const submitted = JSON.parse(submit.text) as { output?: { task_id?: string }; message?: string }
  const taskId = submitted.output?.task_id
  if (!taskId) throw new Error(`转写提交失败: ${submit.text.slice(0, 400)}`)

  const started = Date.now()
  for (;;) {
    await new Promise((r) => setTimeout(r, 5000))
    const res = await retry(`转写轮询 ${taskId}`, () =>
      httpsText(`${DS_BASE}/tasks/${taskId}`, {
        headers: { Authorization: `Bearer ${env.DASHSCOPE_API_KEY}` },
      }),
    )
    const json = JSON.parse(res.text) as {
      output?: { task_status?: string; results?: Array<{ transcription_url?: string }> }
    }
    const status = json.output?.task_status
    if (status === "SUCCEEDED") {
      const url = json.output?.results?.[0]?.transcription_url
      if (!url) throw new Error("转写成功但没有 transcription_url")
      const body = await retry("转写结果下载", async () => (await httpsText(url)).text)
      const parsed = JSON.parse(body) as { transcripts?: AsrTranscript[] }
      const transcript = parsed.transcripts?.[0]
      if (!transcript) throw new Error("转写结果里没有 transcripts[0]")
      return transcript
    }
    if (status === "FAILED" || status === "CANCELED") {
      throw new Error(`转写任务 ${status}: ${res.text.slice(0, 400)}`)
    }
    if (Date.now() - started > 15 * 60 * 1000) throw new Error("转写轮询超时")
  }
}

/**
 * 本机 Whisper 转写（mlx-whisper），不依赖任何账号余额。
 *
 * 为什么加这条路径：百炼欠费后 `transcribe` 报 `Arrearage`，整条流水线停在
 * 转写这一步，而转码、上传 CDN 都还是好的。本机推理把这一步变成离线操作。
 *
 * 与 DashScope 那版的差别：
 *   · 直接吃本机音频文件，不需要先把音轨传上 OSS（少一次上传 + 一次删除）；
 *   · whisper 给的是 segment 边界，句级时间质量够用 —— 下游 `detectSpeechIntervals`
 *     还要用静音边界重算，本来就不信 ASR 的边界。
 *
 * 模型与解释器可用环境变量覆盖：ASR_PYTHON / ASR_WHISPER_MODEL。
 */
export function transcribeLocal(audioPath: string): AsrTranscript {
  const python = process.env.ASR_PYTHON?.trim() || "python3"
  const model = process.env.ASR_WHISPER_MODEL?.trim() || "mlx-community/whisper-large-v3-turbo"
  const script = join(dirname(fileURLToPath(import.meta.url)), "..", "asr-whisper.py")
  const started = Date.now()
  const r = spawnSync(python, [script, audioPath, model], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    timeout: 30 * 60 * 1000,
  })
  if (r.status !== 0) {
    throw new Error(`本机转写失败(${r.status} ${python}): ${(r.stderr ?? "").slice(-800)}`)
  }
  let parsed: AsrTranscript
  try {
    parsed = JSON.parse(r.stdout ?? "") as AsrTranscript
  } catch {
    throw new Error(`本机转写输出不是 JSON: ${(r.stdout ?? "").slice(0, 300)}`)
  }
  if (!parsed.sentences?.length) throw new Error("本机转写没有结果（音频是静音？）")
  console.log(
    `  本机转写 ${parsed.sentences.length} 段，用时 ${((Date.now() - started) / 1000).toFixed(1)}s`,
  )
  return parsed
}

/**
 * 调文本模型（OpenAI 兼容模式）。
 *
 * 默认仍打 DashScope 的 compatible-mode；但 `.env.local` 里配了自建路由
 * （CUSTOM_LLM_BASE_URL / _API_KEY / _MODEL，与站点 `src/lib/llm.ts` 同一套）
 * 就走自建路由 —— 百炼欠费时翻译和课时简介不该跟着一起停。
 * 路由的模型名与 DashScope 不同，所以走路由时强制用 CUSTOM_LLM_MODEL，
 * 调用方传进来的 model 只在回落 DashScope 时生效。
 */
export async function chat(env: PipelineEnv, prompt: string, model = "qwen-plus", system?: string): Promise<string> {
  const messages: Array<{ role: string; content: string }> = []
  if (system) messages.push({ role: "system", content: system })
  messages.push({ role: "user", content: prompt })

  const baseUrl = env.CUSTOM_LLM_BASE_URL?.trim()
  const customKey = env.CUSTOM_LLM_API_KEY?.trim()
  const customModel = env.CUSTOM_LLM_MODEL?.trim()
  const useCustom = Boolean(baseUrl && customKey && customModel)

  const url = useCustom
    ? `${baseUrl!.replace(/\/+$/, "")}/chat/completions`
    : `${DS_BASE.replace("/api/v1", "")}/compatible-mode/v1/chat/completions`
  const apiKey = useCustom ? customKey! : env.DASHSCOPE_API_KEY
  const actualModel = useCustom ? customModel! : model
  if (!apiKey) throw new Error("文本模型缺少 API Key（DASHSCOPE_API_KEY 或 CUSTOM_LLM_API_KEY）")

  const res = await retry(`文本模型 ${actualModel}`, () =>
    httpsText(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ model: actualModel, messages, temperature: 0.1 }),
    }),
  )
  const json = JSON.parse(res.text) as {
    choices?: Array<{ message?: { content?: string } }>
    error?: { message?: string }
  }
  const content = json.choices?.[0]?.message?.content
  if (!content) throw new Error(`文本模型失败: ${res.text.slice(0, 400)}`)
  return content
}
