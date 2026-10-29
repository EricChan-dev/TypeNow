import { describe, expect, it } from "vitest"

import {
  COURSE_ORIGINS,
  DEFAULT_COURSE_ORIGIN,
  courseDetailHref,
  parseCourseOrigin,
  resolveCourseOrigin,
  storeDetailHref,
  withCourseOrigin,
} from "@/lib/course-origin"

describe("parseCourseOrigin", () => {
  it("认得四个已知来源", () => {
    expect(parseCourseOrigin("my-courses")).toBe("my-courses")
    expect(parseCourseOrigin("store")).toBe("store")
    expect(parseCourseOrigin("vocab")).toBe("vocab")
    expect(parseCourseOrigin("textbook")).toBe("textbook")
  })

  it("重复参数（数组）取第一个", () => {
    expect(parseCourseOrigin(["vocab", "store"])).toBe("vocab")
    expect(parseCourseOrigin(["nope", "vocab"])).toBeNull()
  })

  it("没传 / 空串 / 未知值一律 null", () => {
    expect(parseCourseOrigin(undefined)).toBeNull()
    expect(parseCourseOrigin(null)).toBeNull()
    expect(parseCourseOrigin("")).toBeNull()
    expect(parseCourseOrigin("VOCAB")).toBeNull()
    expect(parseCourseOrigin(" vocabulary ")).toBeNull()
  })

  it("外链与路径注入都不认（防止开放重定向）", () => {
    expect(parseCourseOrigin("https://evil.example")).toBeNull()
    expect(parseCourseOrigin("//evil.example")).toBeNull()
    expect(parseCourseOrigin("/home/vocab")).toBeNull()
    expect(parseCourseOrigin("javascript:alert(1)")).toBeNull()
  })
})

describe("resolveCourseOrigin", () => {
  it("已知来源给出对应 href 与文案", () => {
    expect(resolveCourseOrigin("vocab")).toEqual({
      href: "/home/vocab",
      label: "返回单词营地",
      name: "单词营地",
    })
    expect(resolveCourseOrigin("my-courses").href).toBe("/home/courses")
    expect(resolveCourseOrigin("textbook").href).toBe("/home/textbook")
  })

  it("未知来源落回默认（不抛错、不回外链）", () => {
    expect(resolveCourseOrigin("https://evil.example")).toEqual(DEFAULT_COURSE_ORIGIN)
    expect(resolveCourseOrigin(undefined)).toEqual(DEFAULT_COURSE_ORIGIN)
  })

  it("默认去向是「我的课程」，不是课程广场", () => {
    // 详情页的正常入口是已获取的课，回到自己的课程列表才有「继续学习」的意义
    expect(DEFAULT_COURSE_ORIGIN.href).toBe("/home/courses")
  })

  it("每个来源的名字不为空，且不重复、不带「返回」二字（面包屑首层要直接用）", () => {
    const names = Object.values(COURSE_ORIGINS).map((o) => o.name)
    expect(new Set(names).size).toBe(names.length)
    for (const name of names) {
      expect(name.length).toBeGreaterThan(0)
      expect(name.startsWith("返回")).toBe(false)
    }
  })
})

describe("withCourseOrigin", () => {
  it("没有来源时原样返回", () => {
    expect(withCourseOrigin("/home/courses/abc", null)).toBe("/home/courses/abc")
    expect(withCourseOrigin("/home/courses/abc", undefined)).toBe("/home/courses/abc")
  })

  it("无 query 用 ?，已有 query 用 &", () => {
    expect(withCourseOrigin("/home/courses/abc", "vocab")).toBe("/home/courses/abc?from=vocab")
    expect(withCourseOrigin("/home/store/abc?source=textbook-sync", "textbook")).toBe(
      "/home/store/abc?source=textbook-sync&from=textbook",
    )
  })

  it("路径以 ? 或 & 结尾时不再补分隔符", () => {
    expect(withCourseOrigin("/home/store/abc?", "store")).toBe("/home/store/abc?from=store")
    expect(withCourseOrigin("/home/store/abc?x=1&", "store")).toBe("/home/store/abc?x=1&from=store")
  })
})

describe("详情页链接", () => {
  it("courseDetailHref 带上来源", () => {
    expect(courseDetailHref("c1", "vocab")).toBe("/home/courses/c1?from=vocab")
    expect(courseDetailHref("c1")).toBe("/home/courses/c1")
  })

  it("storeDetailHref 带上来源", () => {
    expect(storeDetailHref("c1", "textbook")).toBe("/home/store/c1?from=textbook")
    expect(storeDetailHref("c1")).toBe("/home/store/c1")
  })

  it("未知来源不会写进链接", () => {
    expect(courseDetailHref("c1", null)).toBe("/home/courses/c1")
  })
})
