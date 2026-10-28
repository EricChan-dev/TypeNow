#!/usr/bin/env tsx
/**
 * 音标教学视频：本地素材 → 站内可直接播放的一套文件 + 清单。
 *
 * Run: npx tsx scripts/ingest-phoneme-videos.ts
 *      npx tsx scripts/ingest-phoneme-videos.ts --src ~/Downloads/BBC音标视频 --force
 *
 * ── 这一步做什么 ────────────────────────────────────────────────────────────
 *
 * 1. 扫素材文件夹里的 `*.mp4`，从文件名中方括号里取 IPA（`01 短元音[ɪ].mp4` → `ɪ`）
 * 2. 和 `src/lib/phoneme-slugs.ts` 的 48 条比对：不认识的音标 → 警告并跳过，不猜
 * 3. ffmpeg 统一转成浏览器友好的 H.264 / yuv420p / +faststart，并抽一张首帧封面
 * 4. 产物按 `<slug>.<内容哈希8位>.mp4` 命名 —— 内容变则名字变，于是可以放心上一年的
 *    `immutable` 缓存，也不需要刷 CDN（同 `upload-covers-oss.ts` 的 URL 版本化口径）
 * 5. 写清单 `src/data/phoneme-videos.json`
 *
 * ── 为什么要重新编码，而不是直接传原片 ──────────────────────────────────────
 *
 * 原片是下载来的，编码参数不可控（可能是 HEVC / 高码率 / moov 在文件尾）。
 * moov 在文件尾的 mp4 在手机上要等整个文件拉完才能播，表现为「点了没反应」。
 * `+faststart` 把 moov 挪到前面，这是能不能边下边播的分界线，不是优化项。
 *
 * 同时把分辨率**只降不升**（`min(1280,iw)`）：源片 852×480 就保持 852×480，
 * 放大到 720p 只会变大不会变清楚。
 *
 * ── 素材缺口是正常状态 ──────────────────────────────────────────────────────
 *
 * 本站是 48 音标口径，英式素材是 44，必然缺 `ts` `dz` `tr` `dr`。脚本把缺的列出来
 * 但**正常退出**（exit 0）；只有「一个都没匹配上」才 exit 1，那说明路径或文件名变了。
 */

import { execFileSync } from "child_process"
import { createHash } from "crypto"
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync } from "fs"
import { homedir } from "os"
import { basename, extname, join } from "path"
import { fileURLToPath } from "url"

import { PHONEME_IPA_ORDER, slugOf } from "../src/lib/phoneme-slugs"

const __dirname = fileURLToPath(new URL(".", import.meta.url))
const ROOT = join(__dirname, "..")

function argValue(name: string, fallback: string): string {
  const i = process.argv.indexOf(name)
  if (i >= 0 && process.argv[i + 1]) return process.argv[i + 1]
  return fallback
}

const SRC = argValue("--src", join(homedir(), "Downloads", "BBC音标视频"))
const OUT_DIR = join(ROOT, "public", "media", "phonetics")
const MANIFEST_PATH = join(ROOT, "src", "data", "phoneme-videos.json")
const FORCE = process.argv.includes("--force")

interface VideoRecord {
  ipa: string
  slug: string
  file: string
  poster: string
  durationSec: number
  bytes: number
  width: number
  height: number
  /** 配套讲义 PDF 的文件名（带内容哈希）。BBC 原版 worksheet，`null`/缺省表示没有。 */
  handout?: string
}

/** 读 mp4 的时长与分辨率。失败返回 null，调用方跳过该文件。 */
function probe(file: string): { durationSec: number; width: number; height: number } | null {
  try {
    const out = execFileSync(
      "ffprobe",
      [
        "-v", "error",
        "-select_streams", "v:0",
        "-show_entries", "stream=width,height",
        "-show_entries", "format=duration",
        "-of", "default=noprint_wrappers=1:nokey=1",
        file,
      ],
      { encoding: "utf-8", stdio: ["ignore", "pipe", "ignore"] },
    )
    const nums = out
      .split("\n")
      .map((l) => Number(l.trim()))
      .filter((n) => Number.isFinite(n) && n > 0)
    // 顺序是 width, height, duration（与上面 -show_entries 的先后一致）
    if (nums.length < 3) return null
    return { width: nums[0], height: nums[1], durationSec: nums[2] }
  } catch {
    return null
  }
}

function main() {
  if (!existsSync(SRC)) {
    console.error(`✗ 素材目录不存在：${SRC}`)
    process.exit(1)
  }
  for (const bin of ["ffmpeg", "ffprobe"]) {
    try {
      execFileSync(bin, ["-version"], { stdio: "ignore" })
    } catch {
      console.error(`✗ 找不到 ${bin}，先 brew install ffmpeg`)
      process.exit(1)
    }
  }
  mkdirSync(OUT_DIR, { recursive: true })

  const files = readdirSync(SRC).filter((f) => extname(f).toLowerCase() === ".mp4")
  const pending = readdirSync(SRC).filter((f) => f.toLowerCase().endsWith(".downloading"))
  console.log(`\n🎬 音标视频转码`)
  console.log(`  素材目录：${SRC}`)
  console.log(`  找到 ${files.length} 个 mp4${pending.length ? `，另有 ${pending.length} 个仍在下载（已跳过）` : ""}`)
  if (pending.length) for (const p of pending) console.log(`    ⏳ ${p}`)

  /** ipa → 源文件。同名音标取第一个，重复的记下来。 */
  const sourceOf = new Map<string, string>()
  /** ipa → 序号（01–44）。讲义按序号配对，见下方 PDF 段落。 */
  const numberByIpa = new Map<string, string>()
  const unknown: string[] = []
  const duplicated: string[] = []
  for (const f of files.sort()) {
    const bracket = basename(f, extname(f)).match(/\[([^\]]+)\]/)?.[1]?.trim()
    if (!bracket) {
      unknown.push(`${f}（文件名里没有方括号音标）`)
      continue
    }
    if (!slugOf(bracket)) {
      unknown.push(`${f}（音标 ${bracket} 不在 48 音标表里）`)
      continue
    }
    if (sourceOf.has(bracket)) {
      duplicated.push(`${bracket} ← 已有 ${sourceOf.get(bracket)}，忽略 ${f}`)
      continue
    }
    sourceOf.set(bracket, join(SRC, f))
    const num = f.match(/^(\d+)/)?.[1]
    if (num) numberByIpa.set(bracket, num)
  }

  const records: VideoRecord[] = []
  let skippedExisting = 0
  for (const ipa of PHONEME_IPA_ORDER) {
    const slug = slugOf(ipa)
    const src = sourceOf.get(ipa)
    if (!slug || !src) continue

    const info = probe(src)
    if (!info) {
      console.log(`  ⚠ ${ipa} 读不出时长/分辨率，跳过：${basename(src)}`)
      continue
    }

    // 输出名要含内容哈希，所以先在临时名上转码，算完哈希再改名。
    const tmpMp4 = join(OUT_DIR, `${slug}.tmp.mp4`)
    const tmpJpg = join(OUT_DIR, `${slug}.tmp.jpg`)

    const already = readdirSync(OUT_DIR).find((f) => f.startsWith(`${slug}.`) && f.endsWith(".mp4"))
    if (already && !FORCE) {
      const poster = already.replace(/\.mp4$/, ".jpg")
      const prev = loadPreviousRecord(ipa)
      if (prev && prev.file === already && existsSync(join(OUT_DIR, poster))) {
        records.push(prev)
        skippedExisting++
        continue
      }
    }

    process.stdout.write(`  · ${ipa.padEnd(4)} ${basename(src)}\n`)

    execFileSync(
      "ffmpeg",
      [
        "-y", "-loglevel", "error",
        "-i", src,
        "-vf", "scale='min(1280,iw)':-2:flags=lanczos",
        "-c:v", "libx264", "-crf", "23", "-preset", "medium", "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-b:a", "96k", "-ac", "2",
        "-movflags", "+faststart",
        tmpMp4,
      ],
      { stdio: ["ignore", "ignore", "inherit"] },
    )
    execFileSync(
      "ffmpeg",
      [
        "-y", "-loglevel", "error",
        "-ss", "2", "-i", src, "-frames:v", "1",
        "-vf", "scale=480:-2", "-q:v", "3",
        tmpJpg,
      ],
      { stdio: ["ignore", "ignore", "inherit"] },
    )

    const buf = readFileSync(tmpMp4)
    const hash = createHash("sha256").update(buf).digest("hex").slice(0, 8)
    const file = `${slug}.${hash}.mp4`
    const poster = `${slug}.${hash}.jpg`
    renameSync(tmpMp4, join(OUT_DIR, file))
    renameSync(tmpJpg, join(OUT_DIR, poster))

    const outInfo = probe(join(OUT_DIR, file)) ?? info
    records.push({
      ipa,
      slug,
      file,
      poster,
      durationSec: Math.round(outInfo.durationSec * 10) / 10,
      bytes: buf.length,
      width: outInfo.width,
      height: outInfo.height,
    })
  }

  // ── 配套讲义（PDF）─────────────────────────────────────────────────────
  //
  // 讲义文件名用的是 ASCII 记音（`[i]` 其实是 ɪ、`[i..]` 才是 iː），跟视频的真 IPA
  // 对不上，所以**按序号配对**（01–44 两套编号完全一致），不去解析方括号内容。
  // PDF 不用转码，只算内容哈希后原样拷贝，属于纯静态分发。
  const pdfByNumber = new Map<string, string>()
  for (const f of readdirSync(SRC).filter((x) => extname(x).toLowerCase() === ".pdf").sort()) {
    const n = f.match(/^(\d+)/)?.[1]
    if (n) pdfByNumber.set(n, join(SRC, f))
  }
  let handoutCount = 0
  let reusedHandout = 0
  for (const r of records) {
    const n = numberByIpa.get(r.ipa)
    const src = n ? pdfByNumber.get(n) : undefined
    if (!src) continue
    const buf = readFileSync(src)
    const hash = createHash("sha256").update(buf).digest("hex").slice(0, 8)
    const name = `${r.slug}.${hash}.pdf`
    if (existsSync(join(OUT_DIR, name))) reusedHandout++
    else writeFileSync(join(OUT_DIR, name), buf)
    r.handout = name
    handoutCount++
  }

  records.sort((a, b) => PHONEME_IPA_ORDER.indexOf(a.ipa) - PHONEME_IPA_ORDER.indexOf(b.ipa))

  const totalBytes = records.reduce((s, r) => s + r.bytes, 0)
  const totalSec = records.reduce((s, r) => s + r.durationSec, 0)
  const missing = PHONEME_IPA_ORDER.filter((ipa) => !sourceOf.has(ipa))

  writeFileSync(
    MANIFEST_PATH,
    JSON.stringify({ version: 1, generatedAt: new Date().toISOString(), videos: records }, null, 2) + "\n",
  )

  console.log(`\n📊 结果`)
  console.log(`  写入清单：${records.length} 条 → ${MANIFEST_PATH.replace(ROOT + "/", "")}`)
  console.log(`  这次新转码 ${records.length - skippedExisting} 条，复用已有 ${skippedExisting} 条`)
  console.log(`  合计 ${(totalBytes / 1048576).toFixed(1)} MB / ${Math.round(totalSec / 60)} 分钟`)
  console.log(`  配套讲义 ${handoutCount} 份（新拷贝 ${handoutCount - reusedHandout}，已存在 ${reusedHandout}）`)

  if (duplicated.length) {
    console.log(`\n⚠ 重复音标（只取第一个）`)
    for (const d of duplicated) console.log(`    ${d}`)
  }
  if (unknown.length) {
    console.log(`\n⚠ 无法识别（已跳过）`)
    for (const u of unknown) console.log(`    ${u}`)
  }
  if (missing.length) {
    console.log(`\n⏳ 还缺 ${missing.length} 个音标的视频：${missing.join(" ")}`)
    console.log(`   英式素材是 44 音标口径，缺的通常是 ts / dz / tr / dr 这类破擦音。`)
    console.log(`   前端拿不到视频会回落成 SVG 口型图，不影响页面可用。`)
  }
  console.log("")

  if (records.length === 0) {
    console.error("✗ 一个都没匹配上：检查 --src 目录，或文件名里是否有 [音标]")
    process.exit(1)
  }
}

/** 从上一版清单里找回某音标的记录（复用已转码产物，避免每次全量重编）。 */
function loadPreviousRecord(ipa: string): VideoRecord | null {
  try {
    const prev = JSON.parse(readFileSync(MANIFEST_PATH, "utf-8")) as { videos?: VideoRecord[] }
    return prev.videos?.find((v) => v.ipa === ipa) ?? null
  } catch {
    return null
  }
}

main()
