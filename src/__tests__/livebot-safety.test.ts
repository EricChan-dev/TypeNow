import { describe, it, expect } from "vitest"
import { cleanViewerName, sanitizeLiveReply } from "@/lib/livebot/safety"

describe("cleanViewerName", () => {
  it("去除花哨表情保留中英文数字核心称呼，纯符号回退原值", () => {
    expect(cleanViewerName("🌹宝妈小美✨")).toBe("宝妈小美")
    expect(cleanViewerName("Tom_2026")).toBe("Tom2026")
    expect(cleanViewerName("🌟🌟🌟")).toBe("🌟🌟🌟")
    expect(cleanViewerName("   ")).toBe("家人")
  })
})

describe("sanitizeLiveReply 双层违禁词盾牌", () => {
  it("第一层：将站外链接、微信、下载、typenow.cn 自动柔化为合规粉丝群资料表述", () => {
    const r1 = sanitizeLiveReply("去 typenow.cn 注册账号或者加微信私聊发你链接")
    expect(r1.blocked).toBe(false)
    expect(r1.rewritten).toBe(true)
    expect(r1.text).not.toMatch(/typenow|注册|微信|私聊|链接/i)
    expect(r1.text).toContain("粉丝群")
  })

  it("第二层：命中绝对化极限词、利益诱导词、躺赚返佣词时直接硬拦截", () => {
    expect(sanitizeLiveReply("全网最专业的英语平台，学完必提分！")).toMatchObject({
      blocked: true,
    })
    expect(sanitizeLiveReply("想要的扣1，亮灯牌送福利")).toMatchObject({
      blocked: true,
    })
    expect(sanitizeLiveReply("边学边躺赚，稳赚不赔零风险")).toMatchObject({
      blocked: true,
    })
  })

  it("正常合规助播话术原样放行", () => {
    const msg = "点开左上角主播头像进粉丝群，群里飞书资料有整理好的练习入口哦😊"
    expect(sanitizeLiveReply(msg)).toEqual({
      blocked: false,
      rewritten: false,
      text: msg,
    })
  })
})
