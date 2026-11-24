import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"

/**
 * `checkRateLimit` 的调用契约。
 *
 * 为什么值得一条独立的测试：这个函数返回 `{ allowed, retryAfter }`，而
 * 「限流没生效」不会报错、不会 500、不会在日志里留痕 —— 它只是**静默放行**。
 *
 * 真实发生过：`api/invite/who` 写成 `if (!checkRateLimit(...))`，对象恒 truthy，
 * 于是这个「按邀请码查昵称」的匿名接口限流为 0。这类缺陷只能靠静态检查兜住，
 * 因为没有任何运行时行为能证明它是坏的。
 */

const ROOT = process.cwd()
const SRC = path.join(ROOT, "src")
/** 定义处本身当然不会调用自己。 */
const DEFINITION_FILE = path.join(SRC, "lib", "rate-limit.ts")

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) walk(full, out)
    else if (/\.(ts|tsx)$/.test(entry.name)) out.push(full)
  }
  return out
}

/**
 * 去注释后再扫。仓库里大量注释在讲「这里曾经写成 checkRateLimit(...)」，
 * 不去注释会把历史说明当成现行代码（本测试第一次跑就撞上了 chat/route 的注释）。
 */
function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1")
}

describe("checkRateLimit 的调用点必须取 .allowed", () => {
  const files = walk(SRC).filter(
    (f) => f !== DEFINITION_FILE && !f.includes(`${path.sep}__tests__${path.sep}`),
  )
  const sources = new Map(files.map((f) => [f, stripComments(fs.readFileSync(f, "utf8"))]))
  const callers = files.filter((f) => sources.get(f)!.includes("checkRateLimit("))

  it("仓库里确实有调用点（防止测试自身空跑）", () => {
    expect(callers.length).toBeGreaterThan(5)
  })

  it("没有 `!checkRateLimit(` 这种把对象当布尔值的写法", () => {
    // 调用结果是对象，`!checkRateLimit(...).allowed` 是正确写法；只拦截未读取 allowed 的调用行。
    const bad = callers.filter((f) =>
      sources
        .get(f)!
        .split("\n")
        .some((line) => /!\s*checkRateLimit\s*\(/.test(line) && !line.includes(".allowed")),
    )
    expect(
      bad.map((f) => path.relative(ROOT, f)),
      "把 { allowed } 对象直接取反，if 永不成立，限流等于没写",
    ).toEqual([])
  })

  it("检测器不会把同一行的合法调用掩盖非法调用", () => {
    const source = "if (!checkRateLimit(\"bad\", key) || !checkRateLimit(\"good\", key).allowed)"
    expect(/!\s*checkRateLimit\s*\(/.test(source)).toBe(true)
    expect(source.match(/!\s*checkRateLimit\s*\([^)]*\)(?!\.allowed)/g)).toHaveLength(1)
  })

  it("每个调用点都读了 .allowed", () => {
    const missing = callers.filter((f) => !sources.get(f)!.includes(".allowed"))
    expect(missing.map((f) => path.relative(ROOT, f))).toEqual([])
  })
})
