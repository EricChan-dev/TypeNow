import { spawn } from "node:child_process"
import { createHash } from "node:crypto"
import { splitPhonetic } from "@/lib/phonetic-split"

/**
 * 用 eSpeak NG 把**音标**合成音频。
 *
 * ── 为什么需要它 ──────────────────────────────────────────────────────────
 * 有道 TTS 只吃文本，喂 `naʊ` 进去它念的是字母名。而拼读训练要的是"这几个音
 * 连起来是什么声音"——多音节词的某个音节（`banana` 的第一个 `bə`）根本没有
 * 对应的英文单词可以交给 TTS。
 *
 * ── 关键事实：eSpeak **不吃 IPA**（实测，2026-11）─────────────────────────
 * 直觉写法 `espeak-ng '[[naʊ]]'` 只会解析出 `n'a` —— 它在 `[[ ]]` 里收的是
 * **自己的音素助记符**，不是 IPA 符号，遇到非 ASCII 就停下。必须先把 IPA 转成
 * 助记符：
 *
 *     naʊ  →  naU        （espeak 念出 /naʊ/）
 *     kæt  →  kat
 *     bɜːd →  b3:d
 *
 * 映射表见 `IPA_TO_ESPEAK`，是按 eSpeak 对 50 个例词的 `-x` 输出反推出来的，
 * 并用「文本转录 vs 助记符转录应当一致」交叉验证过（13 个词里 10 个逐字一致，
 * 另外 3 个的差异全部来自 espeak 默认美音带 r 音，不是映射错）。
 *
 * ── 为什么不转成 mp3 ─────────────────────────────────────────────────────
 * 转码要额外依赖 ffmpeg/lame，而这条链路只在"拼读示范"上用，一次几百毫秒的
 * wav 完全够。少一个二进制依赖就少一处线上"缺东西"。
 */

/**
 * 本站 48 音标 → eSpeak 音素助记符。
 *
 * 来源：`espeak-ng -q -x <例词>` 的输出（见文件头）。改这张表之前请先跑
 * `npx tsx scripts/verify-espeak-ipa.ts`，它会拿 13 个词做交叉验证。
 */
export const IPA_TO_ESPEAK: Record<string, string> = {
  // 单元音
  "iː": "i:",
  "ɪ": "I",
  e: "E",
  "æ": "a",
  "ɜː": "3:",
  "ə": "@",
  "ʌ": "V",
  "ɔː": "O:",
  "ɒ": "0",
  "ɑː": "A:",
  "ʊ": "U",
  "uː": "u:",
  // 双元音
  "eɪ": "eI",
  "aɪ": "aI",
  "ɔɪ": "OI",
  "aʊ": "aU",
  "əʊ": "oU",
  "ɪə": "i@",
  "eə": "e@",
  "ʊə": "U@",
  // 辅音
  b: "b",
  p: "p",
  d: "d",
  t: "t",
  g: "g",
  k: "k",
  f: "f",
  v: "v",
  s: "s",
  z: "z",
  θ: "T",
  ð: "D",
  "ʃ": "S",
  "ʒ": "Z",
  h: "h",
  ts: "ts",
  dz: "dz",
  tr: "tr",
  dr: "dr",
  "tʃ": "tS",
  "dʒ": "dZ",
  l: "l",
  r: "r",
  m: "m",
  n: "n",
  "ŋ": "N",
  j: "j",
  w: "w",
}

/** 重音符号，前面要加转义（`'` 在 eSpeak 里是主重音，`,` 是次重音） */
const STRESS_TO_ESPEAK: Record<string, string> = { "ˈ": "'", "ˌ": "," }

/**
 * 把 IPA 串转成 eSpeak 助记符。
 *
 * 严格模式：只要有一个音素在表里找不到就返回 `null`。**不做近似替换** ——
 * 合成出错误的音，比"这段没声音"糟糕得多，尤其是给小孩听的拼音示范。
 */
export function toEspeakPhonemes(ipa: string | null | undefined): string | null {
  const raw = (ipa ?? "").trim()
  if (!raw) return null

  const out: string[] = []
  let phonemes = 0
  for (const token of splitPhonetic(raw)) {
    if (token.kind === "stress") {
      out.push(STRESS_TO_ESPEAK[token.raw] ?? "")
      continue
    }
    // break（斜杠、空格、括号）是排版，跳过；
    // unknown 是**没认出来的符号**，必须整段拒绝 —— 跳过它继续合成，
    // 结果就是"少念一个音"的假音频，比没声音更难察觉。
    if (token.kind === "unknown") return null
    if (token.kind !== "phoneme") continue
    const mnemonic = IPA_TO_ESPEAK[token.ipa ?? token.raw]
    if (!mnemonic) return null
    out.push(mnemonic)
    phonemes += 1
  }

  if (phonemes === 0) return null
  const joined = out.join("")
  // eSpeak 的 `[[ ]]` 里出现这些字符会把解析带偏，直接拒绝
  if (/[[\]\s]/.test(joined)) return null
  return joined
}

/** 音标串能不能合成（不实际合成，只查表） */
export function canSynthesizeIpa(ipa: string | null | undefined): boolean {
  return toEspeakPhonemes(ipa) !== null
}

/** 合成用的可执行文件；线上通过 ESPEAK_BIN 指到解包/安装路径 */
export function espeakBinary(): string {
  return process.env.ESPEAK_BIN?.trim() || "espeak-ng"
}

export interface SynthesizeOptions {
  /** eSpeak 的 voice，如 `en-us` / `en-gb`；默认英式（本站音标表按英式口径录） */
  voice?: string
  /** 超时毫秒数，默认 5s */
  timeoutMs?: number
}

/**
 * 合成一段 IPA，返回 wav 字节。
 *
 * 失败一律返回 `null`（二进制缺失 / 退出码非 0 / 超时 / 没有产物），
 * **不抛异常** —— 拼读是增强功能，不能让它的抖动把请求打成 500。
 */
export async function synthesizeIpaWav(
  ipa: string,
  options: SynthesizeOptions = {},
): Promise<Buffer | null> {
  const phonemes = toEspeakPhonemes(ipa)
  if (!phonemes) return null

  const voice = options.voice ?? "en-gb"
  const timeoutMs = options.timeoutMs ?? 5000

  // 用 `--stdout` 而不是 `-w out.wav`：不落临时文件就不需要 mkdtemp/readFile，
  // 也就不会让 Turbopack 的文件追踪把整个项目当成运行时依赖收进产物
  // （踩过：`Encountered unexpected file in NFT list` 直接让 next build 失败）。
  // 另外注意**不能加 `-q`**——那是"不要出声"，会把音频合成一起关掉，
  // 得到的是 0 字节输出。
  return new Promise<Buffer | null>((resolve) => {
    let settled = false
    const done = (value: Buffer | null) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(value)
    }

    const child = spawn(espeakBinary(), ["-v", voice, "--stdout", `[[${phonemes}]]`], {
      stdio: ["ignore", "pipe", "ignore"],
    })

    // 一段音标正常产出几十 KB；超过 4MB 说明参数异常或进程跑飞了
    const MAX_BYTES = 4 * 1024 * 1024
    const chunks: Buffer[] = []
    let size = 0

    const timer = setTimeout(() => {
      child.kill("SIGKILL")
      done(null)
    }, timeoutMs)

    child.stdout.on("data", (chunk: Buffer) => {
      size += chunk.length
      if (size > MAX_BYTES) {
        child.kill("SIGKILL")
        done(null)
        return
      }
      chunks.push(chunk)
    })
    child.on("error", () => done(null))
    child.on("close", (code) => {
      if (code !== 0) return done(null)
      const buf = Buffer.concat(chunks)
      // 空产物（0 字节或只有 wav 头）当作失败，别把静音当成功缓存起来
      done(buf.length > 64 ? buf : null)
    })
  })
}

/** 缓存键：同一段音标 + 同一个 voice 只合成一次 */
export function ipaCacheKey(ipa: string, voice: string): string {
  return createHash("sha256").update(`ipa|${voice}|${ipa}`).digest("hex")
}
