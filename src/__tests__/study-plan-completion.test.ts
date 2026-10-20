/**
 * 批次 C（C1+C2）纯函数测试：自由练习三序（weak/textbook/random）+ 单元状态。
 *
 * vitest node 环境（无 jsdom）。metaFromCourseSentences 是 DB 兜底查询，
 * 不在纯函数范围内；它的迁移接线由 tsc 类型检查 + session 路由回归覆盖。
 */
import { describe, expect, it } from "vitest"
import { resolveFreeOrder, unitStatus, type FreeOrderRow } from "@/lib/study-plan"

const row = (word: string, over: Partial<FreeOrderRow> = {}): FreeOrderRow => ({
  word,
  lessonId: "L1",
  wrongCount: 0,
  correctCount: 0,
  consecutiveOk: 0,
  lastAnsweredAt: null,
  ...over,
})

/** 固定时刻（2026-01 的某天），避免依赖 Date.now()。 */
const t = (day: number) => new Date(Date.UTC(2026, 0, day))

describe("resolveFreeOrder: weak 薄弱优先", () => {
  it("多关键字：错数↓ → 对数↑ → 连对↑ → 最久没练↑（null 最早）", () => {
    const rows = [
      row("a", { wrongCount: 2 }),
      row("b", { wrongCount: 1, correctCount: 5, lastAnsweredAt: t(3) }),
      row("c", { wrongCount: 1, correctCount: 1, consecutiveOk: 9, lastAnsweredAt: t(2) }),
      row("d", { consecutiveOk: 3 }),
      row("e", { consecutiveOk: 1, lastAnsweredAt: t(4) }),
      row("f", { consecutiveOk: 1, lastAnsweredAt: t(5) }),
      row("g", { consecutiveOk: 1, lastAnsweredAt: t(1) }),
      row("h", { consecutiveOk: 1, lastAnsweredAt: null }),
    ]
    expect(resolveFreeOrder(rows, "weak")).toEqual([
      "a", // wrongCount=2 独占第一梯队
      "c", "b", // wrong=1 组内 correct 1 < 5
      "h", "g", "e", "f", // wrong=0 且连对=1：null 最早 → t(1) → t(4) → t(5)
      "d", // 连对=3 垫底
    ])
  })

  it("四键全同时按 word 字典序收尾：结果与输入行序无关", () => {
    const base = { wrongCount: 1, correctCount: 1, consecutiveOk: 1, lastAnsweredAt: t(1) }
    expect(resolveFreeOrder([row("pear", base), row("apple", base)], "weak")).toEqual([
      "apple",
      "pear",
    ])
    expect(resolveFreeOrder([row("apple", base), row("pear", base)], "weak")).toEqual([
      "apple",
      "pear",
    ])
  })
})

describe("resolveFreeOrder: textbook 课本顺序", () => {
  it("按 lessonOrder 升序排单元，同单元内 word 字典序", () => {
    // lessonOrder 故意不是字典序（L2 < L1 < L3），证明按 map 值排而非 lessonId 字符串
    const lessonOrder = new Map([
      ["L2", 0],
      ["L1", 1],
      ["L3", 2],
    ])
    const rows = [
      row("milk", { lessonId: "L1" }),
      row("ant", { lessonId: "L2" }),
      row("bee", { lessonId: "L3" }),
      row("ape", { lessonId: "L2" }),
      row("nut", { lessonId: "L1" }),
    ]
    expect(resolveFreeOrder(rows, "textbook", lessonOrder)).toEqual([
      "ant", "ape", // L2（index 0）内字典序
      "milk", "nut", // L1（index 1）
      "bee", // L3（index 2）
    ])
  })

  it("lessonId 不在 map：沉到已知单元之后（缺项间按 word）；map 整个缺席退化为纯 word 字典序", () => {
    const lessonOrder = new Map([["L1", 0]])
    const rows = [
      row("zoo", { lessonId: "LX" }),
      row("bee", { lessonId: "L1" }),
      row("ace", { lessonId: "LX" }),
    ]
    expect(resolveFreeOrder(rows, "textbook", lessonOrder)).toEqual(["bee", "ace", "zoo"])
    expect(resolveFreeOrder(rows, "textbook")).toEqual(["ace", "bee", "zoo"])
  })
})

describe("resolveFreeOrder: random 随机序", () => {
  it("同 rng 种序列给出同一结果，且是输入词的置换", () => {
    const words = ["alpha", "bravo", "charlie", "delta", "echo"]
    const rows = words.map((w) => row(w))
    const lcg = (seed: number) => {
      let s = seed
      return () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648
    }
    const first = resolveFreeOrder(rows, "random", undefined, lcg(42))
    const second = resolveFreeOrder(rows, "random", undefined, lcg(42))
    expect(first).toEqual(second)
    expect([...first].sort()).toEqual(words)
  })

  it("rng 恒 0：标准 Fisher-Yates 的固定迹（锁定洗牌方向，防实现悄悄换向）", () => {
    // i 从 n-1 递减到 1、j=floor(0*(i+1))=0：每轮把首位换到 i 位
    // [a,b,c,d,e] → [e,b,c,d,a] → [d,b,c,e,a] → [c,b,d,e,a] → [b,c,d,e,a]
    const rows = ["alpha", "bravo", "charlie", "delta", "echo"].map((w) => row(w))
    expect(resolveFreeOrder(rows, "random", undefined, () => 0)).toEqual([
      "bravo",
      "charlie",
      "delta",
      "echo",
      "alpha",
    ])
  })

  it("边界：空数组与单元素（循环体不执行，返回等长数组，不冒 undefined）", () => {
    expect(resolveFreeOrder([], "random", undefined, () => 0)).toEqual([])
    expect(resolveFreeOrder([row("solo")], "random", undefined, () => 0)).toEqual(["solo"])
  })

  it("越界 rng（契约外返回 1）被钳制：结果仍是词的置换且不混入 undefined", () => {
    const rows = ["alpha", "bravo", "charlie"].map((w) => row(w))
    const out = resolveFreeOrder(rows, "random", undefined, () => 1)
    expect(out).toHaveLength(3)
    expect([...out].sort()).toEqual(["alpha", "bravo", "charlie"])
  })
})

describe("resolveFreeOrder: 纯函数纪律", () => {
  it("三种顺序都不修改入参数组与元素对象", () => {
    const rows: FreeOrderRow[] = [
      row("pear", { lessonId: "L2", wrongCount: 3, lastAnsweredAt: t(2) }),
      row("apple", { lessonId: "L1", wrongCount: 1, lastAnsweredAt: t(1) }),
      row("fig", { lessonId: "L9" }),
    ]
    const snapshot = rows.map((r) => ({
      ...r,
      lastAnsweredAt: r.lastAnsweredAt ? new Date(r.lastAnsweredAt.getTime()) : null,
    }))
    const lessonOrder = new Map([
      ["L1", 0],
      ["L2", 1],
    ])
    for (const order of ["weak", "textbook", "random"] as const) {
      resolveFreeOrder(rows, order, lessonOrder, () => 0.42)
    }
    expect(rows).toEqual(snapshot)
  })
})

describe("unitStatus: 单元状态边界", () => {
  it("touched==total → finished；due>0 不吞掉 finished（待复习是筛选维度不并入状态）", () => {
    expect(unitStatus({ touched: 15, total: 15, due: 0 })).toBe("finished")
    expect(unitStatus({ touched: 15, total: 15, due: 3 })).toBe("finished")
    // >= 语义：异常计数（投影重复）也按学完算，不给 status 冒出第四种值
    expect(unitStatus({ touched: 16, total: 15, due: 0 })).toBe("finished")
  })

  it("0 < touched < total → learning（有无 due 都一样）", () => {
    expect(unitStatus({ touched: 7, total: 15, due: 0 })).toBe("learning")
    expect(unitStatus({ touched: 1, total: 15, due: 2 })).toBe("learning")
  })

  it("touched==0 → pending（带 due 计数也不升级——没碰过的单元谈不上复习）", () => {
    expect(unitStatus({ touched: 0, total: 15, due: 4 })).toBe("pending")
  })

  it("total==0 → pending（空单元）", () => {
    expect(unitStatus({ touched: 0, total: 0, due: 0 })).toBe("pending")
  })
})
