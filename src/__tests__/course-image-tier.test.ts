import { describe, it, expect } from "vitest"
import { COURSE_IMAGE_HOT_MIN_LEARNERS, courseImageTier } from "@/lib/course-image-tier"

/** 课程热度分档（2026-12-02 用户定）：练习页配图默认策略的开关。 */
describe("courseImageTier：按 learner_count 分档", () => {
  it("门槛（含）以上 hot，以下 cold", () => {
    expect(COURSE_IMAGE_HOT_MIN_LEARNERS).toBe(100)
    expect(courseImageTier(100)).toBe("hot")
    expect(courseImageTier(101)).toBe("hot")
    expect(courseImageTier(99)).toBe("cold")
    expect(courseImageTier(0)).toBe("cold")
  })

  it("缺数据（null/undefined/NaN）一律 cold", () => {
    expect(courseImageTier(null)).toBe("cold")
    expect(courseImageTier(undefined)).toBe("cold")
    expect(courseImageTier(Number.NaN)).toBe("cold")
  })
})
