/**
 * 短信投递排查能力的两块：纯逻辑（src/lib/sms-delivery.ts）+ 接线契约。
 *
 * 背景（2026-10-27 线上实例）：微信新用户在 /bind-phone 八分钟发了 4 条验证码，
 * 一条都没收到，接口全部 200。判断「我们没发 / 阿里云没发 / 运营商没送到」时只能
 * 临时写脚本登上服务器查阿里云回执。事后补了三件事，这里把它们钉住，防止回退：
 *   ① 发送时把 bizId 落库；② 后台能按号码/日期查回执；③ 绑定页给出「收不到」引导。
 *
 * 纯逻辑部分全是「错一个字符就会把人带偏」的东西（日期格式、时区边界、
 * 单条回执是对象而不是数组），所以单独测，不依赖 SDK 与数据库。
 */
import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"
import {
  countAwaitingReceipt,
  dayRange,
  normalizeDeliveryRows,
  todayShanghai,
} from "@/lib/sms-delivery"

const ROOT = process.cwd()
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), "utf8")

describe("todayShanghai：上海时区的今天", () => {
  it("UTC 16:30 已经是上海次日（跨零点不能被算回前一天）", () => {
    expect(todayShanghai(new Date("2026-10-27T16:30:00Z"))).toBe("20261028")
  })

  it("UTC 15:59 仍是上海当天", () => {
    expect(todayShanghai(new Date("2026-10-27T15:59:00Z"))).toBe("20261027")
  })

  it("输出永远是 8 位数字（阿里云只认 yyyyMMdd）", () => {
    expect(todayShanghai(new Date("2026-01-05T03:00:00Z"))).toMatch(/^\d{8}$/)
  })
})

describe("dayRange：yyyyMMdd → [00:00, 24:00) 的 UTC 区间", () => {
  it("上海当天 00:00 是 UTC 前一天 16:00", () => {
    const r = dayRange("20261027")!
    expect(r.start.toISOString()).toBe("2026-10-26T16:00:00.000Z")
    expect(r.end.toISOString()).toBe("2026-10-27T16:00:00.000Z")
  })

  it("带分隔符（阿里云会静默返回空结果的那种写法）直接判错", () => {
    expect(dayRange("2026-10-27")).toBeNull()
  })

  it("不存在的日期不能被 Date 悄悄滚到下个月", () => {
    expect(dayRange("20260231")).toBeNull()
    expect(dayRange("20261301")).toBeNull()
  })

  it("长度不对一律判错", () => {
    expect(dayRange("")).toBeNull()
    expect(dayRange("2026102")).toBeNull()
  })
})

describe("normalizeDeliveryRows：单条是对象、多条是数组", () => {
  it("只有一条时是对象（直接 iterate 会抛 object is not iterable）", () => {
    const rows = normalizeDeliveryRows({
      phoneNum: "19164846721",
      sendStatus: 1,
      templateCode: "SMS_506090103",
      content: "验证码123456",
    })
    expect(rows).toHaveLength(1)
    expect(rows[0].sendStatus).toBe(1)
    expect(rows[0].content).toBe("验证码123456")
  })

  it("多条时是数组，逐条映射", () => {
    const rows = normalizeDeliveryRows([
      { phoneNum: "1", sendStatus: "3", receiveDate: "2026-10-26 12:10:31", errCode: "DELIVERED" },
      { phoneNum: "1", sendStatus: 1 },
    ])
    expect(rows).toHaveLength(2)
    expect(rows[0].sendStatus).toBe(3)
    expect(rows[0].receiveDate).toBe("2026-10-26 12:10:31")
    // 空串要归一成 null，否则页面上会出现一个空白的「接收时间」
    expect(rows[1].receiveDate).toBeNull()
    expect(rows[1].errCode).toBeNull()
    expect(rows[1].sendStatus).toBe(1)
  })

  it("null / undefined 当空列表，不炸", () => {
    expect(normalizeDeliveryRows(undefined)).toEqual([])
    expect(normalizeDeliveryRows(null)).toEqual([])
  })

  it("没有 phoneNum 时回落到入参号码", () => {
    const rows = normalizeDeliveryRows({ sendStatus: 1 }, "19164846721")
    expect(rows[0].phoneNum).toBe("19164846721")
  })
})

describe("countAwaitingReceipt：卡在运营商侧的条数", () => {
  const base = { phoneNum: "1", sendDate: null, errCode: null, templateCode: null, content: null }

  it("sendStatus=1 且无接收时间 才算「没送到」", () => {
    expect(
      countAwaitingReceipt([
        { ...base, sendStatus: 1, receiveDate: null },
        { ...base, sendStatus: 3, receiveDate: "2026-10-26 12:10:31" },
        { ...base, sendStatus: 2, receiveDate: null },
        // 有接收时间的 1 是「回执还没更新但已送达」，不算卡住
        { ...base, sendStatus: 1, receiveDate: "2026-10-26 12:10:31" },
      ])
    ).toBe(1)
  })
})

describe("接线契约：三件事都不能被改回去", () => {
  it("① 发送时把 bizId 落库（schema + send-sms 路由）", () => {
    expect(read("src/lib/db/schema.ts")).toMatch(/bizId: varchar\("biz_id"/)
    expect(read("src/app/api/auth/send-sms/route.ts")).toContain("bizId: result.bizId")
    expect(read("src/lib/aliyun-sms.ts")).toContain("bizId: response.body?.bizId")
  })

  it("② 后台回执接口：鉴权、号码校验、日期校验、查阿里云", () => {
    const route = read("src/app/api/admin/sms/route.ts")
    expect(route).toContain("requireAdmin()")
    expect(route).toContain("/^1[3-9]\\d{9}$/")
    expect(route).toContain("querySendDetails(phone, date)")
    expect(route).toContain("日期格式应为 yyyyMMdd")
    // 号码不能整段返回给前端：脱敏口径与后台其它页面一致
    expect(route).toContain("maskPhone(phone)")
  })

  it("② 后台菜单里挂了「短信回执」，且归在「系统」分组", () => {
    const res = read("src/lib/refine/resources.tsx")
    expect(res).toContain('name: "sms"')
    expect(res).toContain('list: "/admin/sms"')
    expect(res).toMatch(/name: "sms",[\s\S]{0,200}parent: "system"/)
  })

  it("③ 绑定页给出「收不到验证码？」的自助排查与客服入口", () => {
    const form = read("src/app/bind-phone/BindPhoneForm.tsx")
    expect(form).toContain("收不到验证码？")
    expect(form).toContain("垃圾短信")
    expect(form).toContain("停机")
    expect(form).toContain("ContactModal")
  })
})
