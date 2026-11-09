import { describe, it, expect } from "vitest"
import {
  STUDIO_DEFAULT_LESSON_SIZE,
  STUDIO_MAX_LESSONS,
  STUDIO_MAX_TITLE,
  defaultLessonDrafts,
  defaultLessonTitle,
  isDefaultLessonLayout,
  lessonIndexOf,
  lessonRanges,
  mergeLessonWithNext,
  moveLessonBoundary,
  normalizeLessonDrafts,
  renameLesson,
  splitLessonAt,
  syncLessonDrafts,
  validateLessonDrafts,
  type StudioLessonDraft,
} from "@/lib/studio-lessons"

/**
 * 课时分组的规则。
 *
 * 这组用例守三条底线，任一条破了用户就会看到「改坏的课」：
 *   1. 覆盖完整 —— 每个句子恰好属于一个课时，不多不少；
 *   2. 不产生空课时 —— 拖拽/合并怎么点都不会出现 0 句的课时；
 *   3. 服务端与前端同一套 —— 审校台预览的区间 = 上架落库的区间。
 */

/** 覆盖完整性：区间连续、无重叠、首尾对得上总句数。 */
function expectCoverage(drafts: StudioLessonDraft[], count: number) {
  const ranges = lessonRanges(drafts, count)
  expect(ranges[0].start).toBe(0)
  expect(ranges[ranges.length - 1].end).toBe(count - 1)
  for (let i = 1; i < ranges.length; i++) {
    expect(ranges[i].start).toBe(ranges[i - 1].end + 1)
  }
  for (const r of ranges) expect(r.count).toBeGreaterThan(0)
  return ranges
}

describe("defaultLessonDrafts", () => {
  it("默认每 20 句一个课时", () => {
    expect(STUDIO_DEFAULT_LESSON_SIZE).toBe(20)
    const drafts = defaultLessonDrafts(50)
    expect(drafts).toEqual([
      { title: "第 1 课时", start: 0 },
      { title: "第 2 课时", start: 20 },
      { title: "第 3 课时", start: 40 },
    ])
    expectCoverage(drafts, 50)
  })

  it("句子数正好整除时不产生空的尾课时", () => {
    expect(defaultLessonDrafts(40).map((d) => d.start)).toEqual([0, 20])
  })

  it("没有句子就没有课时", () => {
    expect(defaultLessonDrafts(0)).toEqual([])
    expect(defaultLessonDrafts(-5)).toEqual([])
  })

  it("课时数有上限（防每句一节把目录撑爆）", () => {
    const drafts = defaultLessonDrafts(STUDIO_MAX_LESSONS * STUDIO_DEFAULT_LESSON_SIZE * 3)
    expect(drafts).toHaveLength(STUDIO_MAX_LESSONS)
  })

  it("标题编号从 1 开始", () => {
    expect(defaultLessonTitle(0)).toBe("第 1 课时")
    expect(defaultLessonTitle(9)).toBe("第 10 课时")
  })
})

describe("normalizeLessonDrafts", () => {
  it("从 0 开始的合法输入原样保留", () => {
    const input = [
      { title: "问候", start: 0 },
      { title: "购物", start: 12 },
    ]
    expect(normalizeLessonDrafts(input, 30)).toEqual(input)
  })

  it("乱序输入按边界排序", () => {
    const out = normalizeLessonDrafts(
      [
        { title: "B", start: 10 },
        { title: "A", start: 0 },
      ],
      20,
    )
    expect(out.map((d) => d.start)).toEqual([0, 10])
    expect(out.map((d) => d.title)).toEqual(["A", "B"])
  })

  it("第一条不是 0 时补一个 0（句子不能没人要）", () => {
    const out = normalizeLessonDrafts([{ title: "后半段", start: 8 }], 20)
    expect(out.map((d) => d.start)).toEqual([0, 8])
    expect(out[0].title).toBe("第 1 课时")
  })

  it("越界、负数、非数字一律丢掉", () => {
    const out = normalizeLessonDrafts(
      [
        { title: "ok", start: 0 },
        { title: "越界", start: 20 },
        { title: "负数", start: -3 },
        { title: "NaN", start: "abc" },
        null,
        "nope",
      ],
      20,
    )
    expect(out.map((d) => d.start)).toEqual([0])
  })

  it("重复边界并成一个", () => {
    const out = normalizeLessonDrafts(
      [
        { title: "先到的", start: 0 },
        { title: "重复", start: 0 },
      ],
      10,
    )
    expect(out).toEqual([{ title: "先到的", start: 0 }])
  })

  it("空标题补默认名，长标题截断", () => {
    const out = normalizeLessonDrafts(
      [
        { title: "   ", start: 0 },
        { title: "x".repeat(STUDIO_MAX_TITLE + 30), start: 5 },
      ],
      10,
    )
    expect(out[0].title).toBe("第 1 课时")
    expect(out[1].title).toHaveLength(STUDIO_MAX_TITLE)
  })

  it("完全非数组的输入退化成按 1 句切（仍然合法）", () => {
    const out = normalizeLessonDrafts(undefined, 10)
    expect(out).toEqual([{ title: "第 1 课时", start: 0 }])
  })
})

describe("lessonRanges / lessonIndexOf", () => {
  it("区间闭合且覆盖完整", () => {
    const ranges = expectCoverage(defaultLessonDrafts(50), 50)
    expect(ranges.map((r) => [r.start, r.end, r.count])).toEqual([
      [0, 19, 20],
      [20, 39, 20],
      [40, 49, 10],
    ])
  })

  it("每句都能落到一个课时，且不会越到下一个", () => {
    const ranges = lessonRanges(defaultLessonDrafts(50), 50)
    expect(lessonIndexOf(ranges, 0)).toBe(0)
    expect(lessonIndexOf(ranges, 19)).toBe(0)
    expect(lessonIndexOf(ranges, 20)).toBe(1)
    expect(lessonIndexOf(ranges, 49)).toBe(2)
  })

  it("没有课时时兜底到 0，不抛", () => {
    expect(lessonIndexOf([], 3)).toBe(0)
  })
})

describe("moveLessonBoundary", () => {
  const drafts = defaultLessonDrafts(50)

  it("拖到合法位置只改一个整数", () => {
    const moved = moveLessonBoundary(drafts, 1, 25, 50)
    expect(moved.map((d) => d.start)).toEqual([0, 25, 40])
    expectCoverage(moved, 50)
    // 标题跟着课时走，不跟着句子走
    expect(moved.map((d) => d.title)).toEqual(["第 1 课时", "第 2 课时", "第 3 课时"])
  })

  it("往前拖也不会越过上一课时", () => {
    const moved = moveLessonBoundary(drafts, 1, -10, 50)
    expect(moved.map((d) => d.start)).toEqual([0, 1, 40])
    expectCoverage(moved, 50)
  })

  it("往后拖也不会吞掉下一课时（下一课时至少留 1 句）", () => {
    const moved = moveLessonBoundary(drafts, 1, 999, 50)
    expect(moved.map((d) => d.start)).toEqual([0, 39, 40])
    expectCoverage(moved, 50)
  })

  it("最后一个课时可以拖到末句（此时它是 1 句）", () => {
    const moved = moveLessonBoundary(drafts, 2, 49, 50)
    expect(moved.map((d) => d.start)).toEqual([0, 20, 49])
    expectCoverage(moved, 50)
  })

  it("第 1 课时（index 0）的起点恒为 0，拖不动", () => {
    expect(moveLessonBoundary(drafts, 0, 10, 50).map((d) => d.start)).toEqual([0, 20, 40])
  })

  it("下标越界时原样返回", () => {
    expect(moveLessonBoundary(drafts, 9, 10, 50).map((d) => d.start)).toEqual([0, 20, 40])
  })

  it("句子数变少后不留下越界边界", () => {
    const shrunk = moveLessonBoundary(drafts, 2, 45, 20)
    expectCoverage(shrunk, 20)
  })
})

describe("splitLessonAt / mergeLessonWithNext", () => {
  const drafts = defaultLessonDrafts(60)

  it("在句中插入新边界 = 把上一课时切开", () => {
    const out = splitLessonAt(drafts, 10, 60)
    expect(out.map((d) => d.start)).toEqual([0, 10, 20, 40])
    expectCoverage(out, 60)
    // 新课时按位置拿到默认名，其余保持
    expect(out[1].title).toBe("第 2 课时")
  })

  it("在第 1 句前拆没有意义", () => {
    expect(splitLessonAt(drafts, 0, 60).map((d) => d.start)).toEqual([0, 20, 40])
  })

  it("已有边界处不重复插入", () => {
    expect(splitLessonAt(drafts, 20, 60).map((d) => d.start)).toEqual([0, 20, 40])
  })

  it("合并 = 删掉下一个边界", () => {
    const merged = mergeLessonWithNext(drafts, 0, 60)
    expect(merged.map((d) => d.start)).toEqual([0, 40])
    expectCoverage(merged, 60)
  })

  it("最后一个课时没有下一课，合并是空操作", () => {
    expect(mergeLessonWithNext(drafts, 2, 60).map((d) => d.start)).toEqual([0, 20, 40])
  })
})

describe("renameLesson", () => {
  const drafts = defaultLessonDrafts(60)

  it("只改目标课时的标题", () => {
    const out = renameLesson(drafts, 1, "购物英语", 60)
    expect(out.map((d) => d.title)).toEqual(["第 1 课时", "购物英语", "第 3 课时"])
    expect(out.map((d) => d.start)).toEqual([0, 20, 40])
  })

  it("允许清空标题（保存/审核时再补默认名，输入途中不抢输入框）", () => {
    const out = renameLesson(drafts, 1, "", 60)
    expect(out[1].title).toBe("")
  })

  it("超长标题截断", () => {
    const out = renameLesson(drafts, 0, "长".repeat(STUDIO_MAX_TITLE + 5), 60)
    expect(out[0].title).toHaveLength(STUDIO_MAX_TITLE)
  })

  it("下标越界时原样返回", () => {
    expect(renameLesson(drafts, 9, "x", 60)).toEqual(drafts)
  })
})

describe("isDefaultLessonLayout / syncLessonDrafts", () => {
  it("默认切法识别得出来", () => {
    expect(isDefaultLessonLayout(defaultLessonDrafts(50), 50)).toBe(true)
    expect(isDefaultLessonLayout(moveLessonBoundary(defaultLessonDrafts(50), 1, 25, 50), 50)).toBe(
      false,
    )
  })

  it("没手动调过 → 句子数变了按新数量重切", () => {
    const out = syncLessonDrafts(defaultLessonDrafts(50), 50, 30)
    expect(out.map((d) => d.start)).toEqual([0, 20])
    expectCoverage(out, 30)
  })

  it("手动调过 → 保留用户的边界，只做合法化", () => {
    const custom = moveLessonBoundary(defaultLessonDrafts(50), 1, 25, 50)
    const out = syncLessonDrafts(custom, 50, 30)
    expect(out.map((d) => d.start)).toEqual([0, 25])
  })

  it("手动切法在句子变少到边界外时仍然合法", () => {
    const custom = moveLessonBoundary(defaultLessonDrafts(50), 2, 45, 50)
    const out = syncLessonDrafts(custom, 50, 10)
    expectCoverage(out, 10)
  })

  it("还没分组时按新句数补默认切法", () => {
    expect(syncLessonDrafts([], 0, 25).map((d) => d.start)).toEqual([0, 20])
  })
})

describe("validateLessonDrafts", () => {
  it("默认切法通过", () => {
    expect(validateLessonDrafts(defaultLessonDrafts(50), 50)).toEqual([])
  })

  it("空标题不算错误：按默认名处理（和「没传封面用默认封面」同一条口径）", () => {
    const drafts = renameLesson(defaultLessonDrafts(50), 1, "", 50)
    expect(validateLessonDrafts(drafts, 50)).toEqual([])
    // 上架落地时区间标题已经是默认名
    expect(lessonRanges(drafts, 50).map((r) => r.title)).toEqual([
      "第 1 课时",
      "第 2 课时",
      "第 3 课时",
    ])
  })

  it("没有句子的项目被拦下", () => {
    expect(validateLessonDrafts([], 0).join()).toContain("没有句子")
  })
})
