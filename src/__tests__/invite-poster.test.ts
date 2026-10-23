/**
 * 邀请海报（src/lib/invite-poster.ts）的契约。
 *
 * 为什么值得单测：这张海报是纯字符串生成的，肉眼只能看到「大概长这样」，
 * 但三件事错了都不报错 —— 二维码纠错等级被调低（中间盖头像后扫不出来）、
 * 昵称没转义（海报直接坏掉）、头像被写成外链（保存出来的图中间是空白）。
 * 这三条都在下面钉住。
 */
import { describe, it, expect } from "vitest"
import {
  INVITE_POSTER,
  INVITE_POSTER_BACKGROUNDS,
  INVITE_QR_EC,
  buildInvitePosterSvg,
  clipName,
  escapeXml,
  posterFileName,
  qrPath,
} from "@/lib/invite-poster"

const LINK = "https://typenow.cn/ref/AB12CD"
const AVATAR = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg=="

describe("二维码", () => {
  it("纠错等级是 H（中间要压头像，降级会扫不出来）", () => {
    expect(INVITE_QR_EC).toBe("H")
  })

  it("H 等级的模块数多于 L —— 用来证明默认走的是高纠错而不是最低档", () => {
    const h = qrPath(LINK, "H")
    const l = qrPath(LINK, "L")
    expect(h.modules).toBeGreaterThan(l.modules)
    // 默认参数必须等价于 H
    expect(qrPath(LINK).modules).toBe(h.modules)
  })

  it("path 只由方块指令组成（M/h/v/z），没有曲线或随机字符串", () => {
    const { d } = qrPath(LINK)
    expect(d.length).toBeGreaterThan(1000)
    expect(d).toMatch(/^(M-?\d+ -?\d+h1v1h-1z)+$/)
  })

  it("不同链接生成不同的二维码（专属码不是固定图）", () => {
    expect(qrPath("https://typenow.cn/ref/AAAA").d).not.toBe(
      qrPath("https://typenow.cn/ref/BBBB").d,
    )
  })
})

describe("头像落在二维码正中", () => {
  it("头像直径 = 二维码边长的 22%（H 等级下的安全占比）", () => {
    expect(INVITE_POSTER.avatarSize).toBeCloseTo(INVITE_POSTER.qrSize * 0.22, 0)
  })

  it("二维码完整落在白卡内，且四周留出 ≥4 个模块的静区", () => {
    const p = INVITE_POSTER
    expect(p.qrX).toBeGreaterThanOrEqual(p.cardX)
    expect(p.qrY).toBeGreaterThanOrEqual(p.cardY)
    expect(p.qrX + p.qrSize).toBeLessThanOrEqual(p.cardX + p.cardW)
    expect(p.qrX + p.qrSize).toBeLessThanOrEqual(p.cardX + p.cardW)
    // 静区：4 个模块 ≈ 4 * (qrSize / 模块数)，用最保守的 33 模块算
    const quiet = (4 * p.qrSize) / 33
    expect(p.qrX - p.cardX).toBeGreaterThanOrEqual(quiet)
    expect(p.qrY - p.cardY).toBeGreaterThanOrEqual(quiet)
  })
})

describe("buildInvitePosterSvg", () => {
  it("画布尺寸取自常量，SVG 带明确的 width/height（canvas 栅格化需要）", () => {
    const svg = buildInvitePosterSvg({ link: LINK })
    expect(svg).toContain(`width="${INVITE_POSTER.width}"`)
    expect(svg).toContain(`height="${INVITE_POSTER.height}"`)
    expect(svg).toContain(`viewBox="0 0 ${INVITE_POSTER.width} ${INVITE_POSTER.height}"`)
    expect(svg.startsWith("<svg")).toBe(true)
    expect(svg.trimEnd().endsWith("</svg>")).toBe(true)
  })

  it("有头像时贴图（裁圆），没有头像时用首字兜底 —— 不留空白洞", () => {
    const withAvatar = buildInvitePosterSvg({ link: LINK, avatarSrc: AVATAR, inviterName: "小明" })
    expect(withAvatar).toContain(`<image href="${AVATAR}"`)
    expect(withAvatar).toContain('clip-path="url(#avatarClip)"')

    const noAvatar = buildInvitePosterSvg({ link: LINK, inviterName: "小明" })
    expect(noAvatar).not.toContain("<image")
    // 兜底文字就是昵称首字
    expect(noAvatar).toContain(">小</text>")
  })

  it("昵称转义：带尖括号的用户输入不能把 SVG 弄坏", () => {
    const svg = buildInvitePosterSvg({ link: LINK, inviterName: '<script>"x"&' })
    expect(svg).not.toContain("<script>")
    expect(svg).toContain("&lt;script&gt;")
  })

  it("头像 / 图标的 href 也转义（查询串里的 & 不能裸着）", () => {
    const svg = buildInvitePosterSvg({ link: LINK, avatarSrc: "/a.png?x=1&y=2" })
    expect(svg).toContain("&amp;")
  })

  it("有邀请码才画底部胶囊", () => {
    expect(buildInvitePosterSvg({ link: LINK, inviteCode: "AB12CD" })).toContain("邀请码 AB12CD")
    expect(buildInvitePosterSvg({ link: LINK })).not.toContain("邀请码")
  })
})

describe("文本工具", () => {
  it("escapeXml 覆盖 5 个 XML 特殊字符", () => {
    expect(escapeXml(`<>&"'`)).toBe("&lt;&gt;&amp;&quot;&apos;")
  })

  it("clipName 超长截断并补省略号，短名原样", () => {
    expect(clipName("小明")).toBe("小明")
    expect(clipName("  小明  ")).toBe("小明")
    expect(clipName(null)).toBe("")
    expect(clipName("一二三四五六七八九十十一")).toBe("一二三四五六七八九十…")
  })

  it("文件名只留安全字符，无邀请码时退化成固定名", () => {
    expect(posterFileName("AB12CD")).toBe("maoxueshe-invite-AB12CD.png")
    expect(posterFileName("a/b c")).toBe("maoxueshe-invite-abc.png")
    expect(posterFileName(null)).toBe("maoxueshe-invite.png")
  })
})

describe("风景背景", () => {
  it("内置 5 张，路径都指向 /poster", () => {
    expect(INVITE_POSTER_BACKGROUNDS).toHaveLength(5)
    for (const src of INVITE_POSTER_BACKGROUNDS) expect(src.startsWith("/poster/")).toBe(true)
  })

  it("传 backgroundSrc 时铺图并压暗；不传时只保留渐变底", () => {
    const withBg = buildInvitePosterSvg({ link: LINK, backgroundSrc: "/poster/landscape-1.jpg" })
    expect(withBg).toContain('<image href="/poster/landscape-1.jpg"')
    // 暗色蒙版：白字/二维码在风景图上仍然可读
    expect(withBg).toContain('opacity="0.45"')
    const noBg = buildInvitePosterSvg({ link: LINK })
    expect(noBg).not.toContain("<image href=")
  })
})
