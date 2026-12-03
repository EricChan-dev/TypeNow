import { describe, it, expect } from "vitest"
import { cleanViewerName, sanitizeLiveReply } from "@/lib/livebot/safety"

describe("cleanViewerName", () => {
  it("去除花哨表情保留中英文数字核心称呼，纯符号回退原值", () => {
    expect(cleanViewerName("🌹宝妈小美✨")).toBe("宝妈小美")
    expect(cleanViewerName("Tom_2026")).toBe("Tom2026")
    expect(cleanViewerName("🌟🌟🌟")).toBe("🌟🌟🌟")
    expect(cleanViewerName("   ")).toBe("家人")
  })

  it("纯符号与代理对 Emoji 按 14 个 Unicode 码点安全截断，不产生半个代理对乱码", () => {
    const sixteenStars = "🌟".repeat(16)
    const cleanedStars = cleanViewerName(sixteenStars)
    expect(Array.from(cleanedStars)).toHaveLength(14)
    expect(cleanedStars).toBe("🌟".repeat(14))

    // 奇数位 ASCII 符号混合双字节 Emoji，若用 UTF-16 slice(0, 14) 会切碎第 5 个 Emoji
    const mixedSymbols = "!🌟".repeat(10)
    const cleanedMixed = cleanViewerName(mixedSymbols)
    expect(Array.from(cleanedMixed)).toHaveLength(14)
    expect(cleanedMixed).toBe("!🌟".repeat(7))
    expect(cleanedMixed).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/)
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

  it("中英混排语法讲解（加 very / 加 verb / 下载 apple 例句）不误触发柔化改写", () => {
    const grammarMsg = "前面加 very 强调，主语后加 verb 原形"
    expect(sanitizeLiveReply(grammarMsg)).toEqual({
      blocked: false,
      rewritten: false,
      text: grammarMsg,
    })

    const appleSentence = "例句里下载 apple 图标不要漏敲字母"
    expect(sanitizeLiveReply(appleSentence)).toEqual({
      blocked: false,
      rewritten: false,
      text: appleSentence,
    })
  })

  it("无空格中文标点紧跟 URL 时只替换网址本身，保留后续中文正文", () => {
    const res = sanitizeLiveReply("打开 https://typenow.cn，先听再敲句子")
    expect(res.blocked).toBe(false)
    expect(res.rewritten).toBe(true)
    expect(res.text).toContain("，先听再敲句子")
    expect(res.text).not.toContain("typenow")
  })

  it("引流短语（加我微信 / 加vx / 去登录网站 / 打开网页）完整柔化，不残留微信或登录", () => {
    for (const raw of ["加我微信领资料", "下播后加vx聊", "去登录网站练习", "电脑打开网页就能练"]) {
      const res = sanitizeLiveReply(raw)
      expect(res.blocked).toBe(false)
      expect(res.rewritten).toBe(true)
      expect(res.text).not.toMatch(/微信|vx|登录|网站|网页/i)
      expect(res.text).toContain("粉丝群")
    }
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

  it("覆盖「必过」「分销」红线拦截，且区分诱导「想要的扣1」与正常判分「拼错单词扣1分」", () => {
    expect(sanitizeLiveReply("跟着练四级必过")).toMatchObject({
      blocked: true,
      hitWord: "必过",
    })
    expect(sanitizeLiveReply("支持二级分销赚学费")).toMatchObject({
      blocked: true,
      hitWord: "分销",
    })
    expect(sanitizeLiveReply("想要的扣1")).toMatchObject({
      blocked: true,
      hitWord: "扣1",
    })

    const gradingMsg = "听写测试拼错单词扣1分，满分100分"
    expect(sanitizeLiveReply(gradingMsg)).toEqual({
      blocked: false,
      rewritten: false,
      text: gradingMsg,
    })
  })

  it("支持合伙人自定义 extraBanned 屏蔽词扩展拦截", () => {
    const res = sanitizeLiveReply("这款竞品背单词太慢了", ["竞品"])
    expect(res).toMatchObject({
      blocked: true,
      hitWord: "竞品",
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
