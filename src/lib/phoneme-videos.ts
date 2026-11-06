/**
 * 音标教学视频清单（读 `src/data/phoneme-videos.json`，由 `scripts/ingest-phoneme-videos.ts` 生成）。
 *
 * ── 为什么是「构建期 JSON」而不是运行时接口 ──────────────────────────────────
 *
 * 清单只有 48 条、只在转码时变一次。走接口要多一个请求、多一套缓存与失败处理，
 * 换来的只是「改清单不用发版」—— 而改清单本来就意味着视频换了，那一定要重新
 * 上传 + 重新验证，顺手发个版反而是好事。所以直接 import JSON，跟着构建走。
 *
 * ── 为什么没有视频时不是报错，而是返回 null ─────────────────────────────────
 *
 * 素材是分批来的：第一批只按英式 44 音标录，缺 `ts` `dz` `tr` `dr`；之后补录、
 * 或者某个音重录期间临时撤下，清单里就会少几条。这是**正常状态**，不是故障：
 * 详情页拿不到视频就回落成已有的 SVG 口型剖面图，页面整体照常可用。
 *
 * ── URL 拼装 ────────────────────────────────────────────────────────────────
 *
 * 清单里存的是**文件名**（带内容哈希，如 `i-long.3f2a1b7c.mp4`），不存完整 URL。
 * 这样换 CDN 域名、从 OSS 默认域名切回 cdn.typenow.cn，都只改一个环境变量，
 * 不用重新转码、不用重写清单。文件名带哈希 ⇒ 内容变则名字变 ⇒ 可以放心用
 * 一年 `immutable` 缓存，也不需要刷 CDN。
 */

import manifestRaw from "@/data/phoneme-videos.json"
import { cdnUrl } from "./cdn"

/** 视频与封面图的 CDN 前缀（OSS `typenow-covers` 桶 `phonetics/` 前缀，经 cdn.typenow.cn）。 */
export const PHONETICS_MEDIA_BASE =
  process.env.NEXT_PUBLIC_PHONETICS_MEDIA_BASE ?? cdnUrl("phonetics")

/** 清单文件的结构。手写在代码里，是因为 JSON 导入的推断类型会随内容漂移。 */
export interface PhonemeVideoManifest {
  version: number
  generatedAt: string | null
  videos: PhonemeVideoRecord[]
}

export interface PhonemeVideoRecord {
  /** 国际音标符号，如 `"iː"`。与 `phonetics.ts` 的 48 条一一对应。 */
  ipa: string
  /** ASCII slug，如 `"i-long"`。与 `phoneme-slugs.ts` 一致。 */
  slug: string
  /** 带内容哈希的文件名，如 `"i-long.3f2a1b7c.mp4"`。 */
  file: string
  /** 首帧封面，如 `"i-long.3f2a1b7c.jpg"`。 */
  poster: string
  durationSec: number
  bytes: number
  width: number
  height: number
  /** 配套讲义 PDF 的文件名（带内容哈希），如 `"i-long.9c1f0a2b.pdf"`；缺省表示没有。 */
  handout?: string
}

/** 前端要用的形态：文件名已经拼成可直接放进 `<video src>` 的绝对地址。 */
export interface PhonemeVideo {
  ipa: string
  slug: string
  url: string
  posterUrl: string
  durationSec: number
}

const manifest = manifestRaw as unknown as PhonemeVideoManifest

/**
 * 讲义与视频是两条独立的可用性：某个音可能只有讲义没有视频（补录期），
 * 也可能只有视频没有讲义。所以不挂在 `PhonemeVideo` 上，单独一张表。
 */
const HANDOUT_BY_IPA = new Map<string, string>(
  manifest.videos
    .filter((v): v is PhonemeVideoRecord & { handout: string } => Boolean(v.handout))
    .map((v) => [v.ipa, `${PHONETICS_MEDIA_BASE}/${v.handout}`]),
)

const BY_IPA = new Map<string, PhonemeVideo>(
  manifest.videos.map((v) => [
    v.ipa,
    {
      ipa: v.ipa,
      slug: v.slug,
      url: `${PHONETICS_MEDIA_BASE}/${v.file}`,
      posterUrl: `${PHONETICS_MEDIA_BASE}/${v.poster}`,
      durationSec: v.durationSec,
    },
  ]),
)

/** 有多少个音标真的有视频（正常情况下应趋近 48）。 */
export const PHONEME_VIDEO_COUNT = BY_IPA.size

/** 清单生成时间，`null` 表示还没跑过转码脚本。 */
export const PHONEME_VIDEO_GENERATED_AT: string | null = manifest.generatedAt

/** 取某音标的视频；没有就返回 `null`（调用方回落 SVG 口型图）。 */
export function videoOf(ipa: string): PhonemeVideo | null {
  return BY_IPA.get(ipa) ?? null
}

/** 该音标有没有视频。与 `videoOf(...) !== null` 等价，用于条件渲染更直白。 */
export function hasVideo(ipa: string): boolean {
  return BY_IPA.has(ipa)
}

/** 取某音标的配套讲义 PDF 地址；没有就返回 `null`。 */
export function handoutOf(ipa: string): string | null {
  return HANDOUT_BY_IPA.get(ipa) ?? null
}

/** 有多少个音标带讲义。 */
export const PHONEME_HANDOUT_COUNT = HANDOUT_BY_IPA.size

/** 秒数 → `1:57` 形式，用于播放器下方的时长标注。 */
export function formatDuration(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return ""
  const total = Math.round(sec)
  const m = Math.floor(total / 60)
  const s = total % 60
  return `${m}:${String(s).padStart(2, "0")}`
}
