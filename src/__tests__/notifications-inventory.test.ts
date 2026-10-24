import { describe, expect, it } from "vitest"
import fs from "node:fs"
import path from "node:path"
import { SCENARIO_KEYS } from "@/lib/lifecycle-scenarios"
import { OA_TEMPLATE_IDS } from "@/lib/oa-notify"

/**
 * `docs/notifications-inventory.md` 的**同步守卫**。
 *
 * 用户的原话是「整理出来，并成为文档，以后有变动，这个文档也跟着变」。
 * 只靠"记得改文档"必然腐烂 —— 所以这里把文档的每个表格和代码里的单一事实源
 * 对比，任一边漏改就红。
 *
 * 失败时的修法：按报错里打印的差集，去改 `docs/notifications-inventory.md`
 * 对应的表格（§1 站内 / §2 模板消息 / §3 短信 / §4 生命周期），本文件不用动。
 */

const ROOT = process.cwd()
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), "utf8")
const DOC = read("docs/notifications-inventory.md")

/**
 * 按章节取一段。**必须带范围**：§1 和 §4 的表格第一列都是反引号标识符，
 * 全文正则会把生命周期场景当成站内通知的 kind（初版就这么错了）。
 */
function section(startMarker: string, endMarker: string): string {
  const from = DOC.indexOf(startMarker)
  const to = DOC.indexOf(endMarker, from + startMarker.length)
  expect(from, `文档里找不到章节：${startMarker}`).toBeGreaterThan(-1)
  return DOC.slice(from, to === -1 ? undefined : to)
}

/** 取某章节表格第一列的标识符。 */
function firstColumnIds(text: string): string[] {
  return [...text.matchAll(/^\| `([a-z0-9_]+)` \|/gm)].map((m) => m[1])
}

/** 从 `export type NoticeKind = | "a" | "b" ...` 里抽出所有成员。 */
function noticeKindsFromSource(): string[] {
  const src = read("src/lib/notices.ts")
  const block = src.match(/export type NoticeKind =([\s\S]*?)\n\nexport/)?.[1] ?? ""
  return [...block.matchAll(/"([a-z0-9_]+)"/g)].map((m) => m[1])
}

/** 扫全仓所有 `pushNotice({ kind: "x" })` 的 kind（用来排除僵尸条目）。 */
function kindsWithCallSites(): Set<string> {
  const found = new Set<string>()
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) walk(full)
      else if (/\.(ts|tsx)$/.test(entry.name)) {
        const src = fs.readFileSync(full, "utf8")
        for (const m of src.matchAll(/pushNotice\(\{[\s\S]{0,600}?kind:\s*"([a-z0-9_]+)"/g)) {
          found.add(m[1])
        }
      }
    }
  }
  walk(path.join(ROOT, "src"))
  return found
}

describe("通知清单文档：站内通知", () => {
  const kinds = noticeKindsFromSource()

  it("NoticeKind 联合类型能被解析出来（解析失败说明代码结构变了，需同步改测试）", () => {
    expect(kinds.length).toBeGreaterThan(5)
  })

  it("§1 表格行数与 NoticeKind 数量一致（不是「只要出现就算」）", () => {
    const rows = firstColumnIds(section("## 1. 站内通知", "## 2. 公众号模板消息"))
    expect(rows.sort()).toEqual([...kinds].sort())
  })

  it("每个 NoticeKind 都在文档 §1 表格里", () => {
    const missing = kinds.filter((k) => !DOC.includes(`\`${k}\``))
    expect(missing, `这些 kind 缺文档：${missing.join(", ")}`).toEqual([])
  })

  it("文档里没有已经删掉的 kind（僵尸条目）", () => {
    const documented = firstColumnIds(section("## 1. 站内通知", "## 2. 公众号模板消息"))
    const stale = documented.filter((k) => !kinds.includes(k))
    expect(stale, `文档里还有已废弃的 kind：${stale.join(", ")}`).toEqual([])
  })

  it("每个 kind 至少有一处 pushNotice 调用（类型还在、调用点已删也算僵尸）", () => {
    const withCallSites = kindsWithCallSites()
    const orphan = kinds.filter((k) => !withCallSites.has(k))
    expect(orphan, `这些 kind 已无调用点，应删掉类型与文档：${orphan.join(", ")}`).toEqual([])
  })
})

describe("通知清单文档：公众号模板消息", () => {
  const entries = Object.entries(OA_TEMPLATE_IDS)

  it("7 个模板全部在文档里，且 ID 对得上", () => {
    expect(entries.length).toBe(7)
    for (const [, id] of entries) {
      expect(DOC, `模板 ${id} 缺文档`).toContain(id)
    }
  })

  it("每个模板的 env 覆盖名都在文档里", () => {
    const src = read("src/lib/oa-notify.ts")
    const envs = [...src.matchAll(/(WECHAT_OA_TEMPLATE_[A-Z_]+)/g)].map((m) => m[1])
    const uniq = [...new Set(envs)]
    expect(uniq.length).toBeGreaterThanOrEqual(7)
    const missing = uniq.filter((e) => !DOC.includes(e))
    expect(missing, `这些 env 缺文档：${missing.join(", ")}`).toEqual([])
  })
})

describe("通知清单文档：短信", () => {
  it("三个短信模板 env 都在文档里", () => {
    for (const env of [
      "ALIYUN_SMS_TEMPLATE_CODE",
      "ALIYUN_SMS_MONEY_TEMPLATE_CODE",
      "ALIYUN_SMS_NOTIFY_TEMPLATE_CODE",
    ]) {
      expect(DOC, `${env} 缺文档`).toContain(env)
    }
  })

  it("钱相关短信的变量名与代码一致", () => {
    // moneySmsParams 传的是 type / amount，模板正文靠这两个渲染
    const src = read("src/lib/notices.ts")
    expect(src).toContain("return { type, amount:")
    expect(DOC).toContain("`type`")
    expect(DOC).toContain("`amount`")
  })

  it("生命周期短信的变量名与代码一致（tier / date / count）", () => {
    const src = read("src/lib/notify.ts")
    for (const name of ["tier:", "date:", "count:"]) {
      expect(src, `notify.ts 里应有 ${name}`).toContain(name)
    }
    for (const name of ["`tier`", "`date`", "`count`"]) {
      expect(DOC, `文档里应有变量 ${name}`).toContain(name)
    }
  })
})

describe("通知清单文档：生命周期主动触达", () => {
  it("§4 表格行数与 SCENARIO_KEYS 一致", () => {
    const rows = firstColumnIds(section("## 4. 生命周期主动触达", "## 5. 频率"))
    expect(rows.sort()).toEqual([...SCENARIO_KEYS].sort())
  })

  it("9 个场景全部在文档里", () => {
    expect(SCENARIO_KEYS.length).toBe(9)
    const missing = SCENARIO_KEYS.filter((k) => !DOC.includes(`\`${k}\``))
    expect(missing, `这些场景缺文档：${missing.join(", ")}`).toEqual([])
  })

  it("文档里没有已删除的场景", () => {
    const documented = firstColumnIds(section("## 4. 生命周期主动触达", "## 5. 频率"))
    const stale = documented.filter((k) => !SCENARIO_KEYS.includes(k))
    expect(stale, `文档里还有已废弃的场景：${stale.join(", ")}`).toEqual([])
  })

  it("模板 env 名都在文档里", () => {
    const src = read("src/lib/lifecycle-scenarios.ts")
    const envs = [...new Set([...src.matchAll(/"(WECHAT_TEMPLATE_[A-Z_]+)"/g)].map((m) => m[1]))]
    expect(envs.length).toBeGreaterThanOrEqual(5)
    const missing = envs.filter((e) => !DOC.includes(e))
    expect(missing, `这些 env 缺文档：${missing.join(", ")}`).toEqual([])
  })
})

describe("通知清单文档：结构与合规说明", () => {
  it("四个通道都有说明（站内 / 模板消息 / 客服消息 / 短信）", () => {
    for (const ch of ["站内收件箱", "公众号模板消息", "公众号客服消息", "短信"]) {
      expect(DOC, `缺少通道说明：${ch}`).toContain(ch)
    }
  })

  it("写清了短信的冷却、周上限、发送时段与退订口径", () => {
    expect(DOC).toContain("24h")
    expect(DOC).toContain("8:00–20:00")
    expect(DOC).toContain("退订")
    // 明确写了「不做回 T 退订」的原因，防止有人以为是漏写
    expect(DOC).toContain("阿里云不提供入站回复回调")
  })

  it("写清了已知缺口（通知不查 opt-out）", () => {
    expect(DOC).toContain("opt-out")
  })

  it("说明了本文档由测试守护，并给出怎么跑", () => {
    expect(DOC).toContain("notifications-inventory.test.ts")
    expect(DOC).toContain("pnpm test")
  })
})
