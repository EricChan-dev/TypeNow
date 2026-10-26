/**
 * 「开始第一课」的选课规则（src/lib/starter-course.ts）。
 *
 * 存在的理由：这条规则是**零练习新用户在首页唯一的动作**，而它有三条
 * 静默失效的路径 —— 分类是空的、课程没有可练课时、学习人数全是 0。
 * 每一条都不会报错，只会让新用户看到一个点不动或点进去没内容的按钮，
 * 而那正好是他们最容易流失的那一刻。所以这里把三件事都钉成回归约束。
 */
import { describe, it, expect } from "vitest"
import {
  compareStarterCourses,
  pickStarterCourse,
  STARTER_CATEGORY,
  STARTER_SUBCATEGORY,
  type StarterCourse,
} from "@/lib/starter-course"

function course(over: Partial<StarterCourse> = {}): StarterCourse {
  return {
    courseId: "c1",
    courseTitle: "入门课",
    lessonId: "l1",
    lessonTitle: "第一课时",
    learnerCount: 0,
    createdAt: "2026-01-01T00:00:00.000Z",
    ...over,
  }
}

describe("分类常量", () => {
  it("必须与 types/course.ts 的 COURSE_CATEGORIES 取值一致 —— 写错就等于永远走回退", () => {
    expect(STARTER_CATEGORY).toBe("beginner")
    expect(STARTER_SUBCATEGORY).toBe("starter_courses")
  })
})

describe("compareStarterCourses", () => {
  it("学习人数多的在前", () => {
    const hot = course({ courseId: "hot", learnerCount: 100 })
    const cold = course({ courseId: "cold", learnerCount: 3 })
    expect(compareStarterCourses(hot, cold)).toBeLessThan(0)
    expect(compareStarterCourses(cold, hot)).toBeGreaterThan(0)
  })

  it("学习人数相同时按创建时间倒序（新的在前）", () => {
    const older = course({ courseId: "old", createdAt: "2025-01-01T00:00:00.000Z" })
    const newer = course({ courseId: "new", createdAt: "2026-01-01T00:00:00.000Z" })
    expect(compareStarterCourses(newer, older)).toBeLessThan(0)
  })

  it("绝大多数学人数为 0 的课也有稳定次序（否则刷新两次推荐就变了）", () => {
    const a = course({ courseId: "a", learnerCount: 0, createdAt: "2026-01-01T00:00:00.000Z" })
    const b = course({ courseId: "b", learnerCount: 0, createdAt: "2026-02-01T00:00:00.000Z" })
    expect(compareStarterCourses(a, b)).toBeGreaterThan(0)
    // 同一对输入必须得到同一个结果，不能依赖不可控的稳定排序
    expect(compareStarterCourses(a, b)).toBe(compareStarterCourses(a, b))
  })

  it("接受 Date 与 ISO 字符串两种 createdAt（DB 给 Date、JSON 给 string）", () => {
    const asDate = course({ courseId: "d", createdAt: new Date("2026-03-01T00:00:00.000Z") })
    const asStr = course({ courseId: "s", createdAt: "2026-01-01T00:00:00.000Z" })
    expect(compareStarterCourses(asDate, asStr)).toBeLessThan(0)
  })

  it("createdAt 非法时按 0 处理，不抛异常也不产生 NaN 比较", () => {
    const bad = course({ courseId: "bad", createdAt: "not-a-date" })
    const ok = course({ courseId: "ok", createdAt: "2026-01-01T00:00:00.000Z" })
    const r = compareStarterCourses(bad, ok)
    expect(Number.isNaN(r)).toBe(false)
    expect(r).toBeGreaterThan(0)
  })
})

describe("pickStarterCourse · 分级回退", () => {
  it("第一级可用时直接取第一级里最优的那门", () => {
    const best = course({ courseId: "best", learnerCount: 50 })
    const worse = course({ courseId: "worse", learnerCount: 1 })
    const fallback = course({ courseId: "fb", learnerCount: 999 })
    const picked = pickStarterCourse([[worse, best], [fallback]])
    expect(picked?.courseId).toBe("best")
  })

  it("第一级为空时降到第二级（starter_courses 是空的也不会让新用户无课可上）", () => {
    const fb = course({ courseId: "fb", learnerCount: 5 })
    const picked = pickStarterCourse([[], [fb], [course({ courseId: "any" })]])
    expect(picked?.courseId).toBe("fb")
  })

  it("前两级都为空时降到任意课", () => {
    const any = course({ courseId: "any" })
    const picked = pickStarterCourse([[], [], [any]])
    expect(picked?.courseId).toBe("any")
  })

  it("三级全空返回 null（调用方据此不渲染卡片，而不是给一个死按钮）", () => {
    expect(pickStarterCourse([[], [], []])).toBeNull()
    expect(pickStarterCourse([])).toBeNull()
  })

  it("没有可练课时的课被剔除 —— 点进去什么也练不了比没有按钮更伤", () => {
    const emptyLesson = course({ courseId: "empty", lessonId: null, learnerCount: 999 })
    const usable = course({ courseId: "usable", learnerCount: 1 })
    const picked = pickStarterCourse([[emptyLesson, usable]])
    expect(picked?.courseId).toBe("usable")
  })

  it("整级都不可练时继续往下一级降，而不是返回 null", () => {
    const dead = course({ courseId: "dead", lessonId: null })
    const alive = course({ courseId: "alive" })
    const picked = pickStarterCourse([[dead], [alive]])
    expect(picked?.courseId).toBe("alive")
  })

  it("不改动入参数组（每次调用都从同一份候选里挑，不能因为排序污染缓存）", () => {
    const a = course({ courseId: "a", learnerCount: 1 })
    const b = course({ courseId: "b", learnerCount: 9 })
    const tier = [a, b]
    pickStarterCourse([tier])
    expect(tier.map((c) => c.courseId)).toEqual(["a", "b"])
  })
})
