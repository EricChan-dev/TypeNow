import { describe, expect, it } from "vitest"
import { existsSync, statSync } from "fs"
import { join } from "path"
import manifest from "@/data/phoneme-audios.json"
import { PHONEME_IPA_ORDER, PHONEME_SLUGS } from "@/lib/phoneme-slugs"
import { PHONETICS_MEDIA_BASE } from "@/lib/phoneme-videos"
import { phonemeAudioCoverage, phonemeAudioUrl } from "@/lib/phoneme-audio"

/**
 * 单音音频清单的守卫。
 *
 * 这套断言拦的是「转码跑了一半」「重录了但忘了重跑 ingest」「清单与磁盘不同步」
 * 这类**静默失败** —— 它们在页面上表现为「点音标没声音」，而且只在线上那一条音
 * 上出现，本地点点别的音是发现不了的。
 */

const AUDIO_DIR = join(process.cwd(), "public", "media", "phonetics", "audio")

const audios = manifest.audios

describe("phoneme-audios.json 清单", () => {
  it("覆盖全部 48 个音标，不多不少", () => {
    const inManifest = audios.map((a) => a.ipa).sort()
    expect(inManifest).toEqual([...PHONEME_IPA_ORDER].sort())
    expect(new Set(inManifest).size).toBe(inManifest.length)
  })

  it("slug 与 PHONEME_SLUGS 完全一致（转码、上传、前端共用同一套命名）", () => {
    for (const a of audios) {
      expect(PHONEME_SLUGS[a.ipa]).toBe(a.slug)
    }
  })

  it("文件名唯一（带内容哈希，同名的语义就是同内容）", () => {
    const files = audios.map((a) => a.file)
    expect(new Set(files).size).toBe(files.length)
  })

  it("时长与非空大小都合理（挡掉转码出来的近空文件）", () => {
    for (const a of audios) {
      // 爆破音 t/p 剪掉首尾静音后只有 0.13s，下限给到 0.05s。
      expect(a.durationSec, a.ipa).toBeGreaterThan(0.05)
      expect(a.durationSec, a.ipa).toBeLessThan(3)
      expect(a.bytes, a.ipa).toBeGreaterThan(1000)
    }
  })

  // 媒体文件不进 git（`.gitignore` 里 `/public/media/phonetics/`），只有清单和转码脚本进库。
  // 所以这条断言在「刚 clone 下来还没转码」的环境里必须跳过，否则 CI 上必红。
  it.skipIf(!existsSync(AUDIO_DIR))("清单里的文件都在磁盘上，且字节数对得上", () => {
    for (const a of audios) {
      const p = join(AUDIO_DIR, a.file)
      expect(existsSync(p), `${a.ipa} → ${a.file} 不存在，先跑 ingest-phoneme-audio.ts`).toBe(true)
      expect(statSync(p).size, a.ipa).toBe(a.bytes)
    }
  })
})

describe("phonemeAudioUrl", () => {
  it("拼成 <CDN>/audio/<文件>，与视频共用前缀环境变量", () => {
    for (const a of audios) {
      expect(phonemeAudioUrl(a.ipa)).toBe(`${PHONETICS_MEDIA_BASE}/audio/${a.file}`)
    }
  })

  it("没有音频的音素返回 null，不抛错（调用方回落成播例词）", () => {
    expect(phonemeAudioUrl("ʘ")).toBeNull()
    expect(phonemeAudioUrl("")).toBeNull()
  })

  it("coverage 报的是 48/48", () => {
    expect(phonemeAudioCoverage()).toEqual({ total: 48, withAudio: 48 })
  })
})
