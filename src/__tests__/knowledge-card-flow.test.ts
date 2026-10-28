/**
 * 知识库表现形式改版（方案A·卡片流）测试（2026-11）。
 *
 * 覆盖三层：
 *  1. kb-cards 的取图纯函数（确定性、关键词命中、兜底轮转）；
 *  2. kb-read 已读登记的真实行为（stub window + localStorage）；
 *  3. 两个客户端组件的源码契约（卡片网格 / 标签筛选 / 已读角标 / 目录 /
 *     例句卡强化），沿用本仓库「读源码断言」的组件测试风格。
 */
import { describe, expect, it, afterEach } from "vitest"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { pickKnowledgeEmoji } from "@/components/home/knowledge/kb-cards"
import {
  getKbReadKeys,
  isKbRead,
  kbReadKey,
  markKbRead,
  onKbReadChange,
} from "@/components/home/knowledge/kb-read"

const root = join(__dirname, "..", "..")
const channelSrc = readFileSync(
  join(root, "src/components/home/knowledge/KnowledgeChannelClient.tsx"),
  "utf-8",
)
const lessonSrc = readFileSync(
  join(root, "src/components/home/knowledge/KnowledgeLessonClient.tsx"),
  "utf-8",
)
const kbReadSrc = readFileSync(join(root, "src/components/home/knowledge/kb-read.ts"), "utf-8")

// ── 1. 取图 ──────────────────────────────────────────────────────────────

describe("pickKnowledgeEmoji", () => {
  it("同一篇永远同一个图标（slug 哈希确定性）", () => {
    const a = pickKnowledgeEmoji({ slug: "future-perfect", title: "将来完成时", tags: ["时态"] })
    const b = pickKnowledgeEmoji({ slug: "future-perfect", title: "将来完成时", tags: ["时态"] })
    expect(a).toBe(b)
  })

  it("标签优先于标题：标签「语法」先命中 🧩，标题关键词兜后", () => {
    expect(pickKnowledgeEmoji({ slug: "a", title: "标题", tags: ["现在完成时"] })).toBe("⏳")
    expect(pickKnowledgeEmoji({ slug: "b", title: "虚拟语气", tags: ["语法"] })).toBe("🧩")
  })

  it("标题关键词也能命中：无标签时 虚拟语气 → 🪄", () => {
    expect(pickKnowledgeEmoji({ slug: "b2", title: "虚拟语气详解", tags: [] })).toBe("🪄")
  })

  it("长关键词先匹配：现在完成 命中 ⏳ 而不是被 时态 抢走", () => {
    expect(pickKnowledgeEmoji({ slug: "c", title: "现在完成时", tags: [] })).toBe("⏳")
  })

  it("无关键词时走兜底池且不越界", () => {
    const emoji = pickKnowledgeEmoji({ slug: "zzz-unknown", title: "某某", tags: [] })
    expect(emoji).toMatch(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u)
  })
})

// ── 2. 已读登记 ──────────────────────────────────────────────────────────

type Listener = (e: { type: string }) => void

function stubWindow() {
  const store = new Map<string, string>()
  const listeners = new Map<string, Set<Listener>>()
  const win = {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, String(v)),
    },
    addEventListener: (t: string, h: Listener) => {
      if (!listeners.has(t)) listeners.set(t, new Set())
      listeners.get(t)!.add(h)
    },
    removeEventListener: (t: string, h: Listener) => void listeners.get(t)?.delete(h),
    dispatchEvent: (e: { type: string }) => {
      for (const h of listeners.get(e.type) ?? []) h(e)
      return true
    },
  }
  ;(globalThis as { window?: unknown }).window = win
  return store
}

afterEach(() => {
  delete (globalThis as { window?: unknown }).window
})

describe("kb-read", () => {
  it("markKbRead 写入 localStorage，isKbRead/getKbReadKeys 可读回", () => {
    const store = stubWindow()
    expect(isKbRead("grammar", "tenses-101")).toBe(false)
    markKbRead("grammar", "tenses-101")
    expect(isKbRead("grammar", "tenses-101")).toBe(true)
    expect(getKbReadKeys()).toEqual([kbReadKey("grammar", "tenses-101")])
    expect(JSON.parse(store.get("typenow_kb_read_v1")!)).toEqual(["grammar/tenses-101"])
  })

  it("重复标记幂等：不重复写入、不重复广播", () => {
    stubWindow()
    let fired = 0
    const off = onKbReadChange(() => void fired++)
    markKbRead("vocabulary", "word-roots")
    markKbRead("vocabulary", "word-roots")
    expect(fired).toBe(1)
    off()
  })

  it("localStorage JSON 损坏时按空集处理，不抛错", () => {
    stubWindow().set("typenow_kb_read_v1", "{not-json")
    expect(isKbRead("grammar", "x")).toBe(false)
    expect(getKbReadKeys()).toEqual([])
  })
})

// ── 3. 组件源码契约 ─────────────────────────────────────────────────────

describe("KnowledgeChannelClient 卡片流契约", () => {
  it("卡片网格：手机 1 列 / 平板 2 列 / 桌面 3 列", () => {
    expect(channelSrc).toContain("grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3")
  })

  it("标签筛选存在且带可访问性角色（全部 + 动态标签 tab）", () => {
    expect(channelSrc).toContain('role="tablist"')
    expect(channelSrc).toContain("aria-selected={activeTag === null}")
    expect(channelSrc).toContain("全部")
  })

  it("已读角标挂在图形区右上角，频道头也有已读计数", () => {
    expect(channelSrc).toContain("已读")
    expect(channelSrc).toMatch(/read && \(/)
    expect(channelSrc).toContain("text-emerald-600")
  })

  it("取图走 kb-cards，已读走 kb-read（不各自手搓 localStorage key）", () => {
    expect(channelSrc).toContain('from "./kb-cards"')
    expect(channelSrc).toContain('from "./kb-read"')
    expect(channelSrc).not.toContain("typenow_kb_read_v1")
  })
})

describe("KnowledgeLessonClient 目录与例句卡契约", () => {
  it("节有锚点 id + 滚动偏移，目录按钮平滑滚动", () => {
    expect(lessonSrc).toContain("kb-sec-")
    expect(lessonSrc).toContain("scroll-mt-6")
    expect(lessonSrc).toContain('behavior: "smooth"')
  })

  it("目录高亮用 IntersectionObserver，无 heading 时不渲染目录", () => {
    expect(lessonSrc).toContain("new IntersectionObserver")
    expect(lessonSrc).toContain("toc.length === 0")
  })

  it("移动端目录是可折叠块，桌面端目录吸附右侧", () => {
    expect(lessonSrc).toContain("xl:hidden")
    expect(lessonSrc).toContain("sticky top-8")
    expect(lessonSrc).toContain("setTocOpen")
  })

  it("例句卡强化：accent 朗读钮 + 「例句 · EXAMPLE」小标，打开即登记已读", () => {
    expect(lessonSrc).toContain("例句 · EXAMPLE")
    expect(lessonSrc).toContain("markKbRead(channel.key, lesson.slug)")
    expect(lessonSrc).toContain("globalSpeak(text, { count: 1 })")
  })
})

describe("知识库改版边界", () => {
  it("内容模型未被牵动：kb-read 不碰服务端 / schema", () => {
    expect(kbReadSrc).not.toMatch(/@\/lib\/db/)
    expect(kbReadSrc).not.toMatch(/fetch\(/)
  })
})
