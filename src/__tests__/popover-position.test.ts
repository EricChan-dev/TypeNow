/**
 * 浮层定位（src/lib/popover-position.ts）与它唯一的调用方（站内信面板）。
 *
 * 起因（2026-11 用户反馈）：站内信「点开后被遮挡」。
 * 根因不在样式表，而在结构：
 *   1. 面板是 `absolute` 挂在侧栏里，而 `.ref-sidebar` 是 `width:200px; overflow:hidden`，
 *      300px 宽的面板右半边直接被裁掉；
 *   2. 侧栏 `z-index:30` 自成层叠上下文，面板里的 `z-50` 只在侧栏内部有效，
 *      挂在 body 上的弹窗（同为 z-50）会盖住它。
 * 修法是把面板 portal 到 body + fixed 定位。这里既测定位数学，也用源码断言
 * 钉住「回到 absolute 就会重新被裁」这件事。
 */
import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"
import { panelPosition } from "@/lib/popover-position"

const ROOT = process.cwd()
const read = (f: string) => fs.readFileSync(path.join(ROOT, f), "utf8")
function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1")
}

const VIEWPORT = { width: 1000, height: 800 }

describe("panelPosition", () => {
  it("贴锚点左侧对齐（up：底边在锚点上方 gap 处）", () => {
    const pos = panelPosition({ top: 700, bottom: 740, left: 100 }, VIEWPORT, { width: 300, gap: 8 })
    expect(pos).toEqual({ left: 100, bottom: 800 - 700 + 8 })
  })

  it("down：顶边贴锚点下方", () => {
    const pos = panelPosition({ top: 40, bottom: 80, left: 16 }, VIEWPORT, {
      width: 300,
      placement: "down",
      gap: 8,
    })
    expect(pos).toEqual({ left: 16, top: 88 })
  })

  it("右侧越界时左移，面板右缘不超出视口安全边距", () => {
    const pos = panelPosition({ top: 700, bottom: 740, left: 900 }, VIEWPORT, { width: 300, pad: 8 })
    expect(pos.left).toBe(1000 - 300 - 8)
    expect(pos.left + 300).toBeLessThanOrEqual(VIEWPORT.width - 8)
  })

  it("左侧越界（负坐标 / 贴着 0）时夹回安全边距", () => {
    expect(panelPosition({ top: 700, bottom: 740, left: -40 }, VIEWPORT, { width: 300 }).left).toBe(8)
    expect(panelPosition({ top: 700, bottom: 740, left: 0 }, VIEWPORT, { width: 300 }).left).toBe(8)
  })

  it("视口比面板还窄时退化为安全边距，而不是负值", () => {
    const pos = panelPosition({ top: 300, bottom: 340, left: 20 }, { width: 280, height: 600 }, {
      width: 300,
    })
    expect(pos.left).toBe(8)
  })
})

describe("站内信面板：必须 portal 到 body（否则被侧栏裁剪）", () => {
  const bell = stripComments(read("src/components/home/NoticeBell.tsx"))

  it("用 createPortal 挂到 document.body", () => {
    expect(bell).toContain("createPortal")
    expect(bell).toMatch(/document\.body/)
  })

  it("面板是 fixed 定位 + 视口坐标，不再用 absolute 相对铃铛", () => {
    expect(bell).toMatch(/position:\s*"fixed"/)
    expect(bell).toContain("panelPosition")
    // 旧的绝对定位写法（bottom-12 / top-12 挂在侧栏里）必须消失
    expect(bell).not.toMatch(/absolute left-0 z-50/)
  })

  it("点外部关闭时同时排除面板本身（portal 之后它不在 rootRef 里）", () => {
    expect(bell).toContain("panelRef")
    expect(bell).toMatch(/panelRef\.current\?\.contains/)
  })

  it("打开期间跟随滚动/缩放重新定位（capture 捕获内部滚动容器）", () => {
    expect(bell).toMatch(/addEventListener\("scroll", onMove, true\)/)
    expect(bell).toMatch(/addEventListener\("resize", onMove\)/)
  })
})

describe("邀请天数只有一个来源（防再次写死）", () => {
  it("邀请海报的副标题用 INVITE_REGISTER_DAYS 插值，不写死数字", () => {
    const src = stripComments(read("src/lib/invite-poster.ts"))
    expect(src).toContain("INVITE_REGISTER_DAYS")
    expect(src).not.toMatch(/[0-9] 天体验会员/)
  })

  it("首页邀请弹窗同样只用常量（历史上落地页写过 5 天）", () => {
    // 2026-11 起独立落地页已删除，天数展示移到首页弹窗（见 invite-landing-flow.test.ts）
    const src = stripComments(read("src/components/landing-v2/InviteWelcomeModal.tsx"))
    expect(src).toContain("INVITE_REGISTER_DAYS")
    expect(src).not.toMatch(/[0-9] 天体验/)
  })
})
