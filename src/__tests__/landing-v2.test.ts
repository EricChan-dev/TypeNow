import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"
import {
  APP_WINDOW_DEMO,
  DEMO_POOL_ORDER,
  splitDemo,
} from "@/components/landing-v2/demo-sentence"

/**
 * 落地页改版（方案 08「应用即首页」）的接线约束。
 *
 * 用户这次的要求有三条，都很容易在后续改动里被悄悄改回去，所以用源码断言钉住：
 *
 *   1. **旧的落地页不能删** —— 它整体挪到了 `/classic`，且内容一个字没改；
 *   2. **新开发一套界面** —— 新落地页是独立的路由组 + 独立的样式文件，
 *      不复用旧页面的 CSS/组件；
 *   3. 首屏界面下面那三条注解要**换成用户视角的话**（原来写的是
 *      「这就是你每天打开的界面 / 落地页展示的不是插画……」这类自我说明）。
 *
 * 与 login-page-redesign.test.ts 同样的理由：Vitest 是 node 环境、没有 jsdom，
 * React 组件跑不起来，所以用源码文本断言锁接线点。
 */

const ROOT = process.cwd()
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), "utf8")
const has = (p: string) => fs.existsSync(path.join(ROOT, p))
function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1")
}

const V2_DIR = "src/app/(landing-v2)"
const V2_PAGE = `${V2_DIR}/page.tsx`
const V2_CSS = `${V2_DIR}/landing-v2.css`
const OLD_PAGE = "src/app/(landing)/classic/page.tsx"

describe("旧落地页完整保留在 /classic", () => {
  it("旧页面文件还在，且原来的关键文案没丢", () => {
    expect(has(OLD_PAGE)).toBe(true)
    const src = read(OLD_PAGE)
    for (const copy of [
      "三种玩法，全方位攻克句法语感",
      "单一枯燥的死记单词",
      "准备好开始你的英语游戏了吗？",
    ]) {
      expect(src).toContain(copy)
    }
  })

  it("(landing)/page.tsx 已让位 —— 否则会和 (landing-v2) 抢同一个 /", () => {
    expect(has("src/app/(landing)/page.tsx")).toBe(false)
  })

  it("旧样式文件仍在，没有被新页面的 CSS 取代", () => {
    expect(has("src/app/(landing)/landing.css")).toBe(true)
    expect(read("src/app/(landing)/landing.css")).toContain(".landing-ref .word-btn")
    expect(read("src/app/(landing)/layout.tsx")).toContain("landing-fonts.css")
  })

  it("robots 禁掉了 /classic（内容与 / 重复，不该被收录）", () => {
    expect(read("src/app/robots.ts")).toContain('"/classic"')
  })
})

describe("新落地页是一套独立实现", () => {
  it("独立路由组：layout 挂自己的字体层与样式层", () => {
    const layout = read(`${V2_DIR}/layout.tsx`)
    expect(layout).toContain('import "./landing-v2-fonts.css"')
    expect(layout).toContain('import "./landing-v2.css"')
    expect(layout).toContain('className="landing-v2"')
  })

  it("样式全部作用域在 .landing-v2 下，不污染站内其它页面", () => {
    const css = stripComments(read(V2_CSS))
    const offenders = css
      .split("\n")
      .map((line) => line.trim())
      .filter(
        (line) =>
          line.endsWith("{") &&
          !line.startsWith("@") &&
          !line.startsWith(".landing-v2") &&
          // keyframes 的停靠点（`0% {` / `50%, 100% {` / `from {`）允许出现在顶层
          !/^\d+(\.\d+)?%(\s*,\s*\d+(\.\d+)?%)*\s*\{$/.test(line) &&
          !/^(from|to)\s*\{$/.test(line),
      )
    expect(offenders).toEqual([])
  })

  it("首屏界面是 HTML 复刻（AppWindow），不是一张图", () => {
    const page = read(V2_PAGE)
    expect(page).toContain("<AppWindow />")
    const win = read("src/components/landing-v2/AppWindow.tsx")
    // 地址栏文案跟随 NEXT_PUBLIC_SITE_URL（src/lib/site.ts），不再写死域名
    expect(win).toContain("{SITE_HOST}/home/learn")
    // 词块/交互已下沉到 PuzzleDemo，外壳保持服务端组件
    expect(win).toContain("<PuzzleDemo />")
    // 三块玩法小界面同样复用同一套深色语言
    expect(read("src/components/landing-v2/ModeShot.tsx")).toContain("shotbox")
  })
})

describe("首屏界面里的演示句子自洽", () => {
  /**
   * 用户实际抓到过一次：单词拼图里多了一个 `the`（它本来就包含在 `at the office`
   * 里），而且空槽画了 5 个、剩下的词只有 3 个。这两处都是"手写词块"造成的，
   * 所以改成从 APP_WINDOW_DEMO.tokens 派生，并把自洽性本身钉成测试。
   */
  it("tokens 按顺序拼起来就是那句英文", () => {
    // 句子末尾有句号，词块拼起来没有，所以比对时去掉标点再比
    const fromTokens = APP_WINDOW_DEMO.tokens.join(" ")
    const fromSentence = APP_WINDOW_DEMO.en.replace(/[.?!]$/, "")
    expect(fromTokens).toBe(fromSentence)
  })

  it("词块不重复（`the` 不能既在 `at the office` 里又单独出现）", () => {
    expect(new Set(APP_WINDOW_DEMO.tokens).size).toBe(APP_WINDOW_DEMO.tokens.length)
  })

  it("已落位数不超过总词块数，且至少留一个空槽（否则不成题）", () => {
    expect(APP_WINDOW_DEMO.placed).toBeGreaterThanOrEqual(0)
    expect(APP_WINDOW_DEMO.placed).toBeLessThan(APP_WINDOW_DEMO.tokens.length)
  })

  it("组件不再手写词块（空槽数与词数永远同步）", () => {
    const demo = stripComments(read("src/components/landing-v2/PuzzleDemo.tsx"))
    expect(demo).toContain("splitDemo()")
    // 曾经写死过的那个多余词块
    expect(demo).not.toContain('<span className="word">the</span>')
    // 三种玩法里的拼图小样也接同一个事实源，别再手写一遍
    expect(read("src/components/landing-v2/ModeShot.tsx")).toContain("APP_WINDOW_DEMO")
    expect(read("src/components/landing-v2/demo-sentence.ts")).toContain("splitDemo")
  })
})

describe("待选词块是打乱的（否则点过去就对了）", () => {
  const { answer } = splitDemo()

  it("展示顺序是答案词块的一个排列，但不能等于答案顺序", () => {
    expect([...DEMO_POOL_ORDER].sort()).toEqual([...answer].sort())
    expect([...DEMO_POOL_ORDER]).not.toEqual([...answer])
  })

  it("是写死的字面量，不在渲染期算 —— 两端渲染必须逐字一致（hydration）", () => {
    const data = stripComments(read("src/components/landing-v2/demo-sentence.ts"))
    expect(data).toContain("poolOrder")
    // 运行时 shuffle / 随机数都会让 SSR 与客户端算出不同顺序
    expect(data).not.toContain("Math.random")
    expect(data).not.toContain(".sort(")
  })

  it("拼图组件用写死的顺序，不自己算一遍", () => {
    const demo = stripComments(read("src/components/landing-v2/PuzzleDemo.tsx"))
    expect(demo).toContain("DEMO_POOL_ORDER.filter")
    expect(demo).not.toContain("Math.random")
    // 三种玩法的小样共用同一份顺序，否则两块界面里同一道题显示两种排列
    expect(stripComments(read("src/components/landing-v2/ModeShot.tsx"))).toContain(
      "DEMO_POOL_ORDER",
    )
  })
})

describe("首屏拼图是可交互的（不是静态截图）", () => {
  const raw = read("src/components/landing-v2/PuzzleDemo.tsx")
  const demo = stripComments(raw)

  it("是客户端组件，交互入口都是 <button>（键盘也能用）", () => {
    expect(raw.trimStart().startsWith('"use client"')).toBe(true)
    expect(demo).toContain("<button")
    expect(demo).toContain('type="button"')
    expect(demo).toContain('aria-live="polite"')
  })

  it("有对错反馈，也有重置", () => {
    expect(demo).toContain("拼对了")
    expect(demo).toContain("顺序不对")
    expect(demo).toContain("重置")
    expect(demo).toContain("setStatus")
  })

  it("对错依据来自事实源，不在组件里另写一份答案", () => {
    expect(demo).toContain("splitDemo()")
    expect(demo).toContain("answer[i]")
  })

  it("不发任何网络请求（首屏不该有副作用）", () => {
    expect(demo).not.toContain("fetch(")
    expect(demo).not.toContain("/api/")
  })
})

describe("首屏文案与转化路径", () => {
  const page = stripComments(read(V2_PAGE))

  it("H1 从 BRAND.slogan 派生（在全角逗号处断行、后半句染色）", () => {
    expect(page).toContain('BRAND.slogan.split("，")')
    expect(page).toContain("HERO_LINE_2")
    expect(page).toContain('className="accent"')
  })

  it("三处主 CTA 走 AuthLink（登录态分流），不是裸 Link", () => {
    const authLinks = page.match(/<AuthLink/g) ?? []
    expect(authLinks.length).toBeGreaterThanOrEqual(3)
    // 「看看怎么玩」是页内锚点，保持普通 <a>
    expect(page).toContain('href="#features"')
  })

  it("页脚协议与备案齐全", () => {
    for (const href of ["/terms", "/privacy", "/children-privacy", "beian.miit.gov.cn"]) {
      expect(page).toContain(href)
    }
  })
})

describe("课程库区块（把「课程够全」这件事实体化）", () => {
  const page = stripComments(read(V2_PAGE))

  it("区块存在，导航里也能点到", () => {
    expect(page).toContain('id="courses"')
    expect(page).toContain('href="#courses"')
    expect(page).toContain("一套课程库全接住")
  })

  it("规模数字走同一份快照常量，不散落成字面量", () => {
    // 2026-10-29 按生产库实测整体上调（lessons 11,239 → 12,955、sentences
    // 667,506 → 702,228）。旧值继续挂着就是对外虚报规模，所以这里跟真值一起改。
    expect(page).toContain("COURSE_SNAPSHOT")
    for (const n of ["700+", "1.2 万+", "70 万+", "textbookVersions"]) {
      expect(page, n).toContain(n)
    }
  })

  it("四个大类的标签直接取 COURSE_CATEGORIES，不手抄（分类改了这里自动跟）", () => {
    expect(page).toContain("@/types/course")
    expect(page).toContain("COURSE_CATEGORIES")
    expect(page).toContain('cat.key !== "all"')
    expect(page).toContain("cat.subCategories")
  })

  it("快照注明来源与重测口径（数字会漂，必须能复量）", () => {
    // 这几句在**注释**里，所以要用未剥离注释的原文来断言
    const raw = read(V2_PAGE)
    expect(raw).toContain("生产库")
    expect(raw).toContain("COUNT(*) FROM courses")
    expect(raw).toContain("deleted_at IS NULL")
  })
})

describe("界面下方三条注解已换成用户视角的话", () => {
  const page = stripComments(read(V2_PAGE))

  it("新文案在位（01 卖课程库，02 卖练法，03 卖复习闭环）", () => {
    // 02 在 2026-11 随产品从「三种练法」扩成「四种练法」（多了逐句精讲与
    // 视频跟练），文案随之改口 —— 断言跟着改，不是把这条测试删掉。
    for (const copy of [
      "从分级阅读到考研",
      "6 大类 46 个方向",
      "一句话，四种练法",
      "练错的，会自动回来",
    ]) {
      expect(page, copy).toContain(copy)
    }
  })

  it("第 1 条不再卖「零摩擦」（免安装 / 免教程 / 真题 这类弱卖点已弃用）", () => {
    // 用户明确否掉过：「打开就是练习页 / 不用安装，也没有新手教程，从第一句话
    // 开始就在做真题」——减少阻力不是价值，而且"真题"站不住。别改回去。
    expect(page).not.toContain("打开就是练习页")
    expect(page).not.toContain("没有新手教程")
    // 「真题」这个词本身没被禁用：2026-11 的落地页在 FAQ 里**主动澄清**
    // 「课程是考试真题吗？—— 不是真题」。要禁的是拿它当卖点，别再改回去。
    expect(page).not.toContain("就在做真题")
    expect(page).toContain("不是真题")
  })

  it("原来那两句自我说明已经删掉", () => {
    expect(page).not.toContain("这就是你每天打开的界面")
    expect(page).not.toContain("落地页展示的不是插画")
    expect(page).not.toContain("同一个界面、同一套交互")
  })
})
