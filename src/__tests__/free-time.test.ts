/**
 * 免费档每日练习时长（src/lib/free-time.ts）。
 *
 * 存在的理由：免费档的价值口径 = 「每天 30 分钟、全站内容完整可用」，全站
 * 文案（会员页、落地页、课程详情、AI 知识库）都从这里插值。本文件把数值、
 * 状态推导与展示格式钉死 —— 额度一调，这里的常量断言会提醒所有展示端同步。
 */
import { describe, it, expect } from "vitest"
import {
  FREE_PRACTICE_MINUTES_PER_DAY,
  FREE_PRACTICE_SECONDS_PER_DAY,
  FREE_TIER_DAILY_LABEL,
  FREE_TIME_BEAT_SECONDS,
  FREE_TIME_MAX_BEAT_GAP_SECONDS,
  normalizeUsedSeconds,
  freeTimeInfo,
  formatRemainingSeconds,
} from "@/lib/free-time"

describe("额度常量", () => {
  it("免费档每天 30 分钟（1800 秒），分钟与秒同源", () => {
    expect(FREE_PRACTICE_MINUTES_PER_DAY).toBe(30)
    expect(FREE_PRACTICE_SECONDS_PER_DAY).toBe(1800)
    expect(FREE_PRACTICE_SECONDS_PER_DAY).toBe(FREE_PRACTICE_MINUTES_PER_DAY * 60)
  })

  it("对外文案标签由常量插值（展示端不得手写数字）", () => {
    expect(FREE_TIER_DAILY_LABEL).toBe("每天 30 分钟")
  })

  it("客户端心跳节拍必须低于服务端最大记账间隔（真实练习时间被完整记账）", () => {
    expect(FREE_TIME_BEAT_SECONDS).toBeLessThan(FREE_TIME_MAX_BEAT_GAP_SECONDS)
  })
})

describe("normalizeUsedSeconds", () => {
  it("非法输入一律归 0（DB 脏值 / 客户端乱传不抛异常）", () => {
    expect(normalizeUsedSeconds(Number.NaN)).toBe(0)
    expect(normalizeUsedSeconds(undefined)).toBe(0)
    expect(normalizeUsedSeconds(null)).toBe(0)
    expect(normalizeUsedSeconds("abc")).toBe(0)
    expect(normalizeUsedSeconds(-5)).toBe(0)
    expect(normalizeUsedSeconds(0)).toBe(0)
  })

  it("小数向下取整为整数秒", () => {
    expect(normalizeUsedSeconds(90.9)).toBe(90)
  })

  it("合法正整数原样通过", () => {
    expect(normalizeUsedSeconds(1234)).toBe(1234)
  })
})

describe("freeTimeInfo · 状态推导", () => {
  it("未使用 → 剩余全额，未耗尽", () => {
    const r = freeTimeInfo(0)
    expect(r.limitSeconds).toBe(1800)
    expect(r.usedSeconds).toBe(0)
    expect(r.remainingSeconds).toBe(1800)
    expect(r.exhausted).toBe(false)
  })

  it("用到三分之一 → 剩余等量减少", () => {
    const r = freeTimeInfo(600)
    expect(r.remainingSeconds).toBe(1200)
    expect(r.exhausted).toBe(false)
  })

  it("恰好用满 → exhausted（判定与显示同源，不能出现「显示还剩 0 秒却没被拦」）", () => {
    const r = freeTimeInfo(1800)
    expect(r.remainingSeconds).toBe(0)
    expect(r.exhausted).toBe(true)
  })

  it("略超额度（跨额度那一拍真实发生）→ remaining 夹 0 且 exhausted", () => {
    const r = freeTimeInfo(1830)
    expect(r.usedSeconds).toBe(1830)
    expect(r.remainingSeconds).toBe(0)
    expect(r.exhausted).toBe(true)
  })

  it("脏值输入 → 按 0 秒处理（全量剩余）", () => {
    const r = freeTimeInfo(Number.NaN)
    expect(r.usedSeconds).toBe(0)
    expect(r.remainingSeconds).toBe(1800)
    expect(r.exhausted).toBe(false)
  })

  it("自定义额度生效（测试 / 灰度可调）", () => {
    const r = freeTimeInfo(30, 60)
    expect(r.remainingSeconds).toBe(30)
    expect(r.exhausted).toBe(false)
    expect(freeTimeInfo(60, 60).exhausted).toBe(true)
  })
})

describe("formatRemainingSeconds", () => {
  it("mm:ss 补零格式（练习页底栏与付费墙共用）", () => {
    expect(formatRemainingSeconds(0)).toBe("00:00")
    expect(formatRemainingSeconds(65)).toBe("01:05")
    expect(formatRemainingSeconds(600)).toBe("10:00")
    expect(formatRemainingSeconds(1799)).toBe("29:59")
  })

  it("负数 / 小数收敛到合法显示", () => {
    expect(formatRemainingSeconds(-3)).toBe("00:00")
    expect(formatRemainingSeconds(90.9)).toBe("01:30")
  })
})
