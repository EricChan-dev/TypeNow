/**
 * visitor cookie 的**迁移**接线（src/lib/analytics.ts 的 writeVisitorCookie）。
 *
 * 为什么单独一个文件：lib/visitor.ts 里的两个纯函数（visitorCookieDomain /
 * needsHostOnlyCleanup）已经有单测，但从「函数判对了」到「浏览器里真的只剩一份
 * cookie」之间还隔着一段接线，而这段接线错了两头都不报错：
 *
 *   · 只在新访客时写 cookie → 老用户永远补不上 Domain，一人多 id 对他们
 *     最长再持续一年（VISITOR_MAX_AGE_DAYS=365）；
 *   · 先删 host-only 再写父域 → 两次写之间读到的可能是旧值；
 *   · 在 apex 上也去"删 host-only" → 把刚写好的那份删掉，用户每次进站都是
 *     新访客。「独立访客数暴涨」看起来像功能生效了，比没修更危险。
 *
 * analytics.ts 是 "use client" 模块、直接摸 document/window，node 环境下
 * import 进来就跑不起来，所以这里读源码切片断言（与 practice-*.test.ts 一致）。
 */
import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"

const root = process.cwd()
const read = (p: string) => fs.readFileSync(path.join(root, p), "utf8")

const analytics = read("src/lib/analytics.ts")

/** 取出 writeVisitorCookie 函数体（到下一个顶层 function 之前） */
function writeFn(): string {
  const start = analytics.indexOf("function writeVisitorCookie")
  expect(start, "writeVisitorCookie 不见了 —— 迁移逻辑被删了？").toBeGreaterThan(-1)
  const end = analytics.indexOf("\nfunction ", start + 10)
  return analytics.slice(start, end > 0 ? end : start + 2000)
}

/** 取出 getVisitorId 函数体 */
function getFn(): string {
  const start = analytics.indexOf("function getVisitorId")
  expect(start).toBeGreaterThan(-1)
  const end = analytics.indexOf("\nfunction ", start + 10)
  return analytics.slice(start, end > 0 ? end : start + 3000)
}

describe("writeVisitorCookie", () => {
  it("写 cookie 时挂父域，且路径为 /", () => {
    const body = writeFn()
    expect(body).toContain("visitorCookieDomain(")
    expect(body).toContain("Domain=${domain}")
    expect(body).toContain("path=/")
  })

  it("先写父域，再删 host-only（顺序反了可能读到旧值）", () => {
    const body = writeFn()
    const writeAt = body.indexOf("Domain=${domain}")
    const delAt = body.indexOf("max-age=0")
    expect(writeAt).toBeGreaterThan(-1)
    expect(delAt).toBeGreaterThan(writeAt)
  })

  it("删除只在子域做（apex 上删会抹掉刚写好的那份）", () => {
    const body = writeFn()
    // 删除动作必须被 needsHostOnlyCleanup 包住，不能无条件执行
    expect(body).toContain("needsHostOnlyCleanup(")
    const delAt = body.indexOf("max-age=0")
    const guardAt = body.lastIndexOf("if (needsHostOnlyCleanup(", delAt)
    expect(guardAt).toBeGreaterThan(-1)
  })

  it("删除的那一条不带 Domain（带 Domain 就是删父域那份，与初衷相反）", () => {
    const body = writeFn()
    const delLine = body.slice(body.indexOf("max-age=0") - 120, body.indexOf("max-age=0") + 40)
    expect(delLine).not.toContain("Domain=")
  })

  it("保留 SameSite=Lax 与一年有效期（迁移不该顺带改掉生命周期）", () => {
    const body = writeFn()
    expect(body).toContain("SameSite=Lax")
    expect(body).toContain("VISITOR_MAX_AGE_DAYS")
  })

  it("不加 Secure（本地 http 调试要能写，生产是 https）", () => {
    expect(writeFn()).not.toContain("Secure")
  })
})

describe("getVisitorId 的迁移路径", () => {
  it("读到已有值时也重写一次（否则老用户永远补不上 Domain）", () => {
    const body = getFn()
    const existing = body.indexOf("if (existing)")
    expect(existing).toBeGreaterThan(-1)
    const branch = body.slice(existing, body.indexOf("}", existing) + 1)
    expect(branch).toContain("writeVisitorCookie(existing)")
  })

  it("重写用的是**已有的那个值**，不是新建一个（否则老访客会变成新访客）", () => {
    const body = getFn()
    const existing = body.indexOf("if (existing)")
    const branch = body.slice(existing, body.indexOf("}", existing) + 1)
    expect(branch).not.toContain("newVisitorId()")
  })

  it("新建路径也走 writeVisitorCookie（两条路径共用同一套写法）", () => {
    const body = getFn()
    const created = body.indexOf("newVisitorId()")
    expect(created).toBeGreaterThan(-1)
    expect(body.slice(created)).toContain("writeVisitorCookie(created)")
    // 不该再有一处内联的 document.cookie 写入（两处写法迟早会漂移）
    expect(body).not.toContain("document.cookie =")
  })

  it("写不进去不认这个值（内存与 cookie 不能长期不一致）", () => {
    const body = getFn()
    const created = body.indexOf("writeVisitorCookie(created)")
    expect(body.slice(created)).toContain("parseVisitorId(readCookie(VISITOR_COOKIE))")
  })
})
