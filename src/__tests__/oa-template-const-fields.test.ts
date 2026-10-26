/**
 * 公众号模板消息的 `const` 字段不能由发送方传值。
 *
 * 生产事故（2026-10-26）：`[oa-notify] 反馈处理结果 发送失败: failed 47003:
 * argument invalid! data.const1.value invalid`。
 *
 * 根因：`const1` / `const5` 在公众号模板里是**常量类型**字段 —— 取值在申请模板
 * 时就已经写死在模板正文里（「处理结果:{{const1.DATA}}」渲染出的就是申请时填的
 * 那句「已处理」）。发送时再带 `const1: { value: "已处理" }`，微信接口会判
 * `data.const1.value invalid` 并整条拒发。
 *
 * 所以：这两条反馈通知只传时间/商品这类**变量**字段，const 交给模板自己渲染。
 */
import { describe, it, expect } from "vitest"
import {
  buildFeedbackAcceptedData,
  buildFeedbackResolvedData,
} from "@/lib/oa-notify"

const CONST_KEY = /^const\d+$/

describe("反馈类模板消息：不传 const 字段", () => {
  it("已受理：只传 thing4 / time8，不再带 const5", () => {
    const data = buildFeedbackAcceptedData("英语语法课", new Date("2026-10-26T10:00:00+08:00"))
    expect(Object.keys(data).sort()).toEqual(["thing4", "time8"])
    expect(Object.keys(data).filter((k) => CONST_KEY.test(k))).toEqual([])
  })

  it("处理结果：只传 time6 / thing9，不再带 const1", () => {
    const data = buildFeedbackResolvedData("英语语法课", new Date("2026-10-26T10:00:00+08:00"))
    expect(Object.keys(data).sort()).toEqual(["thing9", "time6"])
    expect(Object.keys(data).filter((k) => CONST_KEY.test(k))).toEqual([])
  })

  it("时间仍是上海时区的可读格式（模板 time 字段只认这种）", () => {
    const data = buildFeedbackAcceptedData("课", new Date("2026-10-26T02:00:00Z"))
    expect(data.time8).toBe("2026-10-26 10:00:00")
  })
})
