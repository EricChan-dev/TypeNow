/**
 * 音标视频链路的一致性守卫。
 *
 * 这条链上有四个东西必须互相对得上，任何一处漂移都会表现为「页面不报错但没视频」：
 *
 *   `phonetics.ts` 的 48 条 IPA
 *     ⇄ `phoneme-slugs.ts` 的 slug 表
 *       ⇄ `phoneme-videos.json` 清单（转码脚本产出）
 *         ⇄ OSS 上的对象名
 *
 * 其中前三者能在测试里守住；OSS 那一层靠 `upload-phoneme-videos.ts` 的 HEAD 校验。
 * 清单允许是空的（还没跑转码），但**不允许有对不上的条目**。
 */

import { describe, expect, it } from "vitest"

import { PHONEME_GROUPS } from "@/lib/phonetics"
import { PHONEME_IPA_ORDER, PHONEME_SLUGS, ipaOfSlug, slugOf } from "@/lib/phoneme-slugs"
import manifest from "@/data/phoneme-videos.json"
import type { PhonemeVideoManifest } from "@/lib/phoneme-videos"

const ALL_IPA = PHONEME_GROUPS.flatMap((g) => g.items.map((i) => i.ipa))

describe("音标 slug 表", () => {
  it("恰好覆盖 phonetics.ts 的 48 个音标", () => {
    expect(ALL_IPA).toHaveLength(48)
    expect(ALL_IPA.slice().sort()).toEqual(Object.keys(PHONEME_SLUGS).slice().sort())
  })

  it("slug 唯一，且只含 URL/文件名安全字符", () => {
    const slugs = Object.values(PHONEME_SLUGS)
    expect(new Set(slugs).size).toBe(slugs.length)
    for (const s of slugs) expect(s).toMatch(/^[a-z0-9-]+$/)
  })

  it("slug 与 IPA 可以互相反查", () => {
    for (const [ipa, slug] of Object.entries(PHONEME_SLUGS)) {
      expect(slugOf(ipa)).toBe(slug)
      expect(ipaOfSlug(slug)).toBe(ipa)
    }
    expect(slugOf("Ω")).toBeNull()
    expect(ipaOfSlug("nope")).toBeNull()
  })

  it("按 12 单元音 + 8 双元音 + 28 辅音三段排列", () => {
    // 只比集合不比顺序：slug 表按清浊成对排（p b t d k g），
    // phonetics.ts 的展示表格是浊清顺序，两者顺序不同是正常的，成员必须一致。
    const sort = (xs: string[]) => xs.slice().sort()
    expect(PHONEME_IPA_ORDER).toHaveLength(48)
    expect(sort(PHONEME_IPA_ORDER.slice(0, 12))).toEqual(sort(PHONEME_GROUPS[0].items.map((i) => i.ipa)))
    expect(sort(PHONEME_IPA_ORDER.slice(12, 20))).toEqual(sort(PHONEME_GROUPS[1].items.map((i) => i.ipa)))
    expect(sort(PHONEME_IPA_ORDER.slice(20))).toEqual(sort(PHONEME_GROUPS[2].items.map((i) => i.ipa)))
  })
})

describe("视频清单", () => {
  const videos = (manifest as unknown as PhonemeVideoManifest).videos

  it("清单里每一条都指向已知音标，且 slug 与表一致", () => {
    for (const v of videos) {
      expect(PHONEME_SLUGS[v.ipa], `未知音标 ${v.ipa}`).toBe(v.slug)
    }
  })

  it("清单不重复，文件名带内容哈希（8 位十六进制）", () => {
    const ipas = videos.map((v) => v.ipa)
    expect(new Set(ipas).size).toBe(ipas.length)
    for (const v of videos) {
      expect(v.file).toMatch(/^[a-z0-9-]+\.[0-9a-f]{8}\.mp4$/)
      expect(v.poster).toBe(v.file.replace(/\.mp4$/, ".jpg"))
      expect(v.durationSec).toBeGreaterThan(0)
      expect(v.bytes).toBeGreaterThan(0)
      // 讲义是可选的，但有就必须是同一 slug 的哈希命名 PDF。
      if (v.handout) {
        expect(v.handout).toMatch(/^[a-z0-9-]+\.[0-9a-f]{8}\.pdf$/)
        expect(v.handout.split(".")[0]).toBe(v.slug)
      }
    }
  })

  it("数量不超过 48", () => {
    expect(videos.length).toBeLessThanOrEqual(48)
  })
})
