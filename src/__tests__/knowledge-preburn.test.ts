/**
 * 讲解预烧执行器（src/lib/knowledge-preburn.ts）。
 *
 * 执行器本身是 fire-and-forget 副作用（db + LLM），单测只盯纯逻辑：
 * 哈希口径必须与 /api/knowledge/analyze 完全一致（同键才能命中同一份缓存），
 * 去重/清洗必须对不受信的请求体输入稳健；挂载点用源码断言守卫（见文件底部）。
 */
import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"
import { createHash } from "crypto"
import { dedupeForPreburn, sentenceKnowledgeHash, queueKnowledgePreburn } from "@/lib/knowledge-preburn"

const ROOT = process.cwd()
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex")

describe("sentenceKnowledgeHash", () => {
  it("与既定口径一致：sha256(english.trim())", () => {
    expect(sentenceKnowledgeHash("hello world")).toBe(sha256("hello world"))
    // 首尾空白不参与哈希 —— 与 /api/knowledge/analyze 的缓存键完全对齐
    expect(sentenceKnowledgeHash("  hello world  ")).toBe(sha256("hello world"))
  })
})

describe("dedupeForPreburn", () => {
  it("trim 后去重去空，保持首次出现顺序", () => {
    expect(dedupeForPreburn(["  hello  ", "hello", "", "   ", "world", "world"])).toEqual([
      "hello",
      "world",
    ])
  })

  it("null/undefined 及非字符串真值直接丢弃，不抛错（入参来自请求体，不受信）", () => {
    expect(dedupeForPreburn([undefined, "ok", null])).toEqual(["ok"])
    expect(dedupeForPreburn([])).toEqual([])
    // non-string 真值（未校验的请求体可能给数字/对象）也直接丢弃，
    // 而不是在 .trim() 上抛 TypeError 炸掉整个批次。
    // cast 只绕过编译期检查：request.json() 返回 any 时这类值运行时真的会流进来
    const untrusted = [123, {}] as unknown as Array<string | null | undefined>
    expect(() => dedupeForPreburn(untrusted)).not.toThrow()
    expect(dedupeForPreburn(untrusted)).toEqual([])
  })
})

describe("queueKnowledgePreburn", () => {
  it("fire-and-forget：空列表/全空输入静默返回，不抛错不挂 promise", () => {
    expect(() => queueKnowledgePreburn([])).not.toThrow()
    expect(() => queueKnowledgePreburn(["", "   "])).not.toThrow()
  })
})

describe("预烧挂载点", () => {
  const MOUNTS = [
    "src/app/api/admin/materials/save/route.ts",
    "src/app/api/admin/sentences/route.ts",
  ]

  it("两个建课入口都挂了预烧，且都走 knowledge-preburn 配额", () => {
    for (const p of MOUNTS) {
      const src = fs.readFileSync(path.join(ROOT, p), "utf8")
      expect(src).toContain("queueKnowledgePreburn")
      expect(src).toContain('checkAdminAiQuota("knowledge-preburn"')
    }
  })
})
