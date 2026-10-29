#!/usr/bin/env tsx
/**
 * 把 48 个「单音标」录音转码成站内可播的静态音频 + 清单。
 *
 * Run: npx tsx scripts/ingest-phoneme-audio.ts --src "/path/to/音频MP3格式"
 *      npx tsx scripts/ingest-phoneme-audio.ts --src "..." --force   # 忽略已存在，全部重转
 *
 * ── 为什么要有这一步（而不是直接上传原 MP3）──────────────────────────────────
 *
 * 原始素材是 48 个来源不一的 MP3：采样率 44.1k / 48k 混着、单声道 / 立体声混着、
 * 首尾静音长短不一、响度差能到 6dB 以上。直接用会有两个后果：
 *   ① 点一个音标，有的要等半秒才出声（首部静音），孩子会以为没点到；
 *   ② 从 /p/（0.27s）跳到 /m/（1.13s），音量忽大忽小。
 * 所以统一做四件事：单声道 44.1k、裁掉首尾静音、响度归到 -16 LUFS、两端加淡入淡出。
 *
 * ── 为什么文件名带内容哈希 ──────────────────────────────────────────────────
 *
 * 与音标视频同一套理由：带哈希 ⇒ 内容变则文件名变 ⇒ 可以 `immutable` 缓存一年，
 * 换素材不需要刷 CDN、不需要担心用户听到旧音。
 *
 * ── 为什么清单是构建期 JSON ─────────────────────────────────────────────────
 *
 * 见 `src/lib/phoneme-videos.ts` 的头注：48 条、只在换素材时变一次，走接口只会
 * 多一个请求和一套失败处理。直接 import JSON，跟着构建走。
 */

import { execFileSync } from "child_process"
import { createHash } from "crypto"
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "fs"
import { dirname, extname, join } from "path"
import { fileURLToPath } from "url"

const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT = join(__dirname, "..")

const argv = process.argv.slice(2)
const argOf = (name: string): string | undefined => {
  const i = argv.indexOf(name)
  return i >= 0 ? argv[i + 1] : undefined
}
const SRC = argOf("--src")
const FORCE = argv.includes("--force")

if (!SRC) {
  console.error('✗ 缺少 --src，例：npx tsx scripts/ingest-phoneme-audio.ts --src "/path/to/音频MP3格式"')
  process.exit(1)
}
if (!existsSync(SRC)) {
  console.error(`✗ 源目录不存在：${SRC}`)
  process.exit(1)
}

/**
 * IPA → 原始文件名（不含扩展名）。
 *
 * 素材的命名是国内教材口径的「类别 + 符号」，而且符号是 ASCII 打字的近似写法，
 * 与站内 IPA 不是一对一（`长元音a` 是 `ɑː` 不是 `a`；`短元音i` 是 `ɪ` 不是 `i`）。
 * 所以必须显式列这张表，不能靠字符串匹配推。
 *
 * 扩展名 .mp3 / .MP3 两种混用，找文件时忽略大小写。
 */
const SOURCE_NAMES: Record<string, string> = {
  // 单元音 12
  "iː": "长元音i",
  "ɪ": "短元音i",
  e: "短元音e",
  æ: "短元音æ",
  "ɜː": "长元音ɜ",
  ə: "短元音ə",
  ʌ: "短元音ʌ",
  "ɔː": "长元音ɔ",
  ɒ: "短元音ɒ",
  "ɑː": "长元音a",
  ʊ: "短元音u",
  "uː": "长元音u",
  // 双元音 8
  eɪ: "双元音ei",
  aɪ: "双元音ai",
  ɔɪ: "双元音ɔi",
  aʊ: "双元音aʊ",
  əʊ: "双元音əʊ",
  ɪə: "双元音iə",
  eə: "双元音eə",
  ʊə: "双元音ʊə",
  // 爆破音 6
  p: "爆破音p",
  b: "爆破音b",
  t: "爆破音t",
  d: "爆破音d",
  k: "爆破音k",
  g: "爆破音g",
  // 摩擦音 10
  f: "摩擦音f",
  v: "摩擦音v",
  s: "摩擦音s",
  z: "摩擦音z",
  θ: "摩擦音θ",
  ð: "摩擦音ð",
  ʃ: "摩擦音ʃ",
  ʒ: "摩擦音ʒ",
  h: "摩擦音h",
  r: "摩擦音r",
  // 破擦音 6
  ts: "破擦音ts",
  dz: "破擦音dz",
  tr: "破擦音tr",
  dr: "破擦音dr",
  "tʃ": "破擦音tʃ",
  "dʒ": "破擦音dʒ",
  // 鼻辅音 3
  m: "鼻辅音m",
  n: "鼻辅音n",
  ŋ: "鼻辅音ŋ",
  // 舌边音 1、半元音 2
  l: "舌边音l",
  j: "半元音j",
  w: "半元音w",
}

interface AudioRecord {
  ipa: string
  slug: string
  file: string
  durationSec: number
  bytes: number
}

async function main() {
  const { PHONEME_SLUGS } = (await import("../src/lib/phoneme-slugs")) as {
    PHONEME_SLUGS: Record<string, string>
  }

  const outDir = join(ROOT, "public", "media", "phonetics", "audio")
  mkdirSync(outDir, { recursive: true })

  // 源目录里的文件按「去扩展名、小写」建索引，兼容 .mp3 / .MP3。
  const index = new Map<string, string>()
  for (const name of readdirSync(SRC)) {
    const ext = extname(name).toLowerCase()
    if (ext !== ".mp3") continue
    index.set(name.slice(0, -ext.length).toLowerCase(), join(SRC, name))
  }

  const audios: AudioRecord[] = []
  const missing: string[] = []
  const unknownIpa: string[] = []

  for (const ipa of Object.keys(SOURCE_NAMES)) {
    const slug = PHONEME_SLUGS[ipa]
    if (!slug) {
      unknownIpa.push(ipa)
      continue
    }
    const srcPath = index.get(SOURCE_NAMES[ipa].toLowerCase())
    if (!srcPath) {
      missing.push(`${ipa}（${SOURCE_NAMES[ipa]}.mp3）`)
      continue
    }

    const tmp = join(outDir, `${slug}.tmp.m4a`)
    // 依次：裁首尾静音（40dB 以下视为静音）→ 响度归一到 -16 LUFS → 尾巴补 70ms
    // → 两端各 6/25ms 淡入淡出（去掉切口爆音）→ 单声道 44.1k AAC。
    const filters = [
      "silenceremove=start_periods=1:start_threshold=-40dB:start_silence=0.01",
      "areverse",
      "silenceremove=start_periods=1:start_threshold=-40dB:start_silence=0.01",
      "areverse",
      "loudnorm=I=-16:TP=-2:LRA=9",
      "apad=pad_dur=0.07",
      "afade=t=in:st=0:d=0.006",
      "areverse",
      "afade=t=in:st=0:d=0.025",
      "areverse",
    ].join(",")

    execFileSync(
      "ffmpeg",
      ["-hide_banner", "-loglevel", "error", "-y", "-i", srcPath, "-af", filters,
       "-ac", "1", "-ar", "44100", "-c:a", "aac", "-b:a", "96k", tmp],
      { stdio: ["ignore", "ignore", "inherit"] },
    )

    const bytes = readFileSync(tmp)
    const hash = createHash("sha256").update(bytes).digest("hex").slice(0, 8)
    const file = `${slug}.${hash}.m4a`
    const dest = join(outDir, file)
    writeFileSync(dest, bytes)
    execFileSync("rm", ["-f", tmp])

    const durationSec = Number(
      execFileSync("ffprobe", [
        "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", dest,
      ])
        .toString()
        .trim(),
    )

    audios.push({
      ipa,
      slug,
      file,
      durationSec: Math.round(durationSec * 100) / 100,
      bytes: statSync(dest).size,
    })
  }

  // 清单按 IPA 顺序不重排：SOURCE_NAMES 的书写顺序就是教学顺序（单元音 → 双元音 → 辅音），
  // 未来若详情页想按类别分组，这个顺序也是想要的。
  const manifest = { version: 1, generatedAt: new Date().toISOString(), audios }
  const manifestPath = join(ROOT, "src", "data", "phoneme-audios.json")
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`)

  const totalBytes = audios.reduce((s, a) => s + a.bytes, 0)
  const durs = audios.map((a) => a.durationSec)
  console.log(`\n🎧 音标单音转码完成`)
  console.log(`  成功 ${audios.length}/48 · 合计 ${(totalBytes / 1024).toFixed(0)} KB`)
  if (durs.length) {
    console.log(`  时长 ${Math.min(...durs).toFixed(2)}s ~ ${Math.max(...durs).toFixed(2)}s`)
  }
  if (missing.length) {
    console.log(`  ⚠ 源目录缺 ${missing.length} 条：${missing.join("、")}`)
  }
  if (unknownIpa.length) {
    console.log(`  ⚠ 有 IPA 在 PHONEME_SLUGS 里找不到（表写错了）：${unknownIpa.join("、")}`)
  }
  console.log(`  清单 → src/data/phoneme-audios.json`)
  console.log(`  文件 → public/media/phonetics/audio/`)
  if (missing.length || unknownIpa.length) process.exit(1)
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e)
  process.exit(1)
})
