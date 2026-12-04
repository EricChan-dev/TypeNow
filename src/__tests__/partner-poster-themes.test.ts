import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"
import { INVITE_REGISTER_DAYS } from "@/lib/invite-rules"
import { findBannedWords } from "@/lib/promotion-materials"
import {
  PARTNER_PACK_INFO,
  PARTNER_POSTER_THEMES,
  getPartnerPosterTheme,
} from "@/lib/partner-poster-themes"

const ROOT = process.cwd()

describe("合伙人 4 大人群专属海报主题配置", () => {
  it("包含 general / k12 / exam / speaking 四套唯一主题，默认可安全回退", () => {
    expect(PARTNER_POSTER_THEMES.map((t) => t.id)).toEqual([
      "general",
      "k12",
      "exam",
      "speaking",
    ])
    expect(getPartnerPosterTheme("k12").id).toBe("k12")
    expect(getPartnerPosterTheme("unknown-id").id).toBe("general")
  })

  it("副标题动态引用 INVITE_REGISTER_DAYS 常量，源码不硬编码体验天数", () => {
    const src = fs
      .readFileSync(path.join(ROOT, "src/lib/partner-poster-themes.ts"), "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/(^|[^:])\/\/.*$/gm, "$1")
    expect(src).toContain("INVITE_REGISTER_DAYS")
    expect(src).not.toMatch(/[0-9]\s*天体验会员/)
    for (const t of PARTNER_POSTER_THEMES) {
      expect(t.subheadline).toContain(`${INVITE_REGISTER_DAYS}`)
    }
  })

  it("所有海报主题与素材包说明均零禁用词，且不残留 349.5 旧分佣口径", () => {
    for (const t of PARTNER_POSTER_THEMES) {
      for (const text of [t.tabLabel, t.audienceHint, t.headline, t.subheadline, ...t.features]) {
        expect(findBannedWords(text), `${t.id} 命中禁用词: ${text}`).toEqual([])
        expect(text).not.toContain("349.5")
      }
    }
    for (const item of PARTNER_PACK_INFO.highlights) {
      expect(findBannedWords(item.title)).toEqual([])
      expect(findBannedWords(item.desc)).toEqual([])
      expect(item.desc).not.toContain("349.5")
    }
    expect(PARTNER_PACK_INFO.downloadUrl).toMatch(/^https:\/\/cdn\.(typenow|miaoxueshe)\.cn\/partner-pack\/.+\.zip$/)
  })

  it("4 张预渲染主题底图在 public/poster/themes/ 下真实存在且体积精简（15KB ~ 480KB）", () => {
    for (const t of PARTNER_POSTER_THEMES) {
      const abs = path.join(ROOT, "public", t.bgSrc.replace(/^\//, ""))
      expect(fs.existsSync(abs), `缺少底图: ${abs}`).toBe(true)
      const size = fs.statSync(abs).size
      expect(size).toBeGreaterThan(15 * 1024)
      expect(size).toBeLessThan(480 * 1024)
    }
  })
})

describe("PartnerDashboard 分享工具四栏集成与既有红线兼容", () => {
  it("接入 PARTNER_POSTER_THEMES 与 PARTNER_PACK_INFO，包含高清素材包 Tab 且不触碰禁词/门槛字面量断言", () => {
    const raw = fs.readFileSync(
      path.join(ROOT, "src/app/home/partner/PartnerDashboard.tsx"),
      "utf8",
    )
    const stripped = raw
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/(^|[^:])\/\/.*$/gm, "$1")

    expect(stripped).toContain("PARTNER_POSTER_THEMES")
    expect(stripped).toContain("PARTNER_PACK_INFO")
    expect(stripped).toContain("高清素材包")
    expect(stripped).toContain("buildCopyText")
    expect(stripped).toContain("withdrawProgress")
    expect(stripped).not.toContain("满 ¥")
    expect(stripped).not.toContain("¥50")
  })
})
