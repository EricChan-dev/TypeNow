import { describe, it, expect } from "vitest"
import { POST, handleLivebotReply, type ReplyDeps } from "@/app/api/partner/livebot/reply/route"

let seq = 0
const nextUserId = () => `partner_livebot_u_${Date.now()}_${++seq}`

function makeDeps(overrides: Partial<ReplyDeps> = {}): ReplyDeps {
  const uid = nextUserId()
  return {
    getUserId: async () => uid,
    checkPartnerAccess: async () => "partner",
    callLlm: async () => "一起坚持每天练十句英语吧",
    ...overrides,
  }
}

describe("POST /api/partner/livebot/reply", () => {
  it("未登录返回 401，非合伙人返回 403，数据库不可用返回 503 db_unavailable", async () => {
    const r401 = await handleLivebotReply(
      { stage: "traffic_convert", persona: "mom", viewerName: "小美", viewerMessage: "怎么背单词" },
      makeDeps({ getUserId: async () => null, checkPartnerAccess: async () => "non_partner" }),
    )
    expect(r401.status).toBe(401)
    expect(r401.body.code).toBe("unauthorized")

    const r403 = await handleLivebotReply(
      { stage: "traffic_convert", persona: "mom", viewerName: "小美", viewerMessage: "怎么背单词" },
      makeDeps({ checkPartnerAccess: async () => "non_partner" }),
    )
    expect(r403.status).toBe(403)
    expect(r403.body.code).toBe("partner_required")

    const r503Db = await handleLivebotReply(
      { stage: "traffic_convert", persona: "mom", viewerName: "小美", viewerMessage: "怎么背单词" },
      makeDeps({ checkPartnerAccess: async () => "db_unavailable" }),
    )
    expect(r503Db.status).toBe(503)
    expect(r503Db.body.code).toBe("db_unavailable")
  })

  it("空消息、非字符串消息或非法 JSON 请求体返回 400", async () => {
    for (const invalidMsg of ["", "   ", null, 123, undefined]) {
      const res = await handleLivebotReply(
        { stage: "cold_start", persona: "mom", viewerName: "小美", viewerMessage: invalidMsg },
        makeDeps(),
      )
      expect(res.status).toBe(400)
      expect(res.body.code).toBe("invalid_message")
    }

    const badJsonReq = new Request("http://localhost/api/partner/livebot/reply", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{bad json",
    })
    const badJsonRes = await POST(badJsonReq)
    expect(badJsonRes.status).toBe(400)
    await expect(badJsonRes.json()).resolves.toEqual({ code: "invalid_json" })
  })

  it("正常调用 LLM：柔化改写 typenow.cn、剥离首尾引号、按 Unicode 码点安全截断", async () => {
    const emojiTail = "🌟".repeat(30)
    const res = await handleLivebotReply(
      {
        stage: "traffic_convert",
        persona: "mom",
        viewerName: "🌹王姐",
        viewerMessage: `孩子不爱背单词咋办${"😊".repeat(120)}`,
      },
      makeDeps({
        callLlm: async ({ systemPrompt, userMessage }) => {
          expect(systemPrompt).toContain("左上角主播头像进粉丝群")
          // viewerMessage 按 120 个码点截断，不产生残损代理对
          expect(userMessage).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/)
          const msgBody = userMessage.split("在直播间说：")[1] ?? ""
          expect(Array.from(msgBody)).toHaveLength(120)
          return `“试试看中文敲英文句子，比干背有趣多啦，可去 typenow.cn 看看${emojiTail}”`
        },
      }),
    )

    expect(res.status).toBe(200)
    const reply = String(res.body.reply)
    expect(reply.startsWith("@王姐 ")).toBe(true)
    expect(reply).not.toContain("typenow.cn")
    expect(reply).not.toContain("“")
    expect(reply).not.toContain("”")
    expect(Array.from(reply).length).toBeLessThanOrEqual(60)
    expect(reply).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/)
  })

  it("当大模型输出已自带 @viewerName 前缀时自动去重，绝不拼出双 @王姐", async () => {
    const res1 = await handleLivebotReply(
      { stage: "cold_start", persona: "buddy", viewerName: "🌹王姐✨", viewerMessage: "背课文总忘" },
      makeDeps({
        callLlm: async ({ systemPrompt }) => {
          expect(systemPrompt).toContain("严禁提到软件、粉丝群")
          return "“@王姐 试试遮住英文看中文自己敲一遍，印象深很多～”"
        },
      }),
    )
    expect(res1.status).toBe(200)
    expect(res1.body.reply).toBe("@王姐 试试遮住英文看中文自己敲一遍，印象深很多～")

    const res2 = await handleLivebotReply(
      { stage: "cold_start", persona: "buddy", viewerName: "王姐", viewerMessage: "怎么复习" },
      makeDeps({
        callLlm: async () => "@王姐，错题隔天再敲一遍最牢靠",
      }),
    )
    expect(res2.status).toBe(200)
    expect(res2.body.reply).toBe("@王姐 错题隔天再敲一遍最牢靠")
  })

  it("支持 recentContext：过滤非法项、最多取最近 4 条且每条按 80 码点安全截断传入 userMessage", async () => {
    let capturedUserMsg = ""
    const longEmoji = `第一句铺垫${"🔥".repeat(85)}`

    const res = await handleLivebotReply(
      {
        stage: "traffic_convert",
        persona: "teacher",
        viewerName: "李妈妈",
        viewerMessage: "那初二跟得上吗？",
        recentContext: [
          { role: "user", content: "最早第1条应被挤出窗口" },
          { role: "system", content: "非法role应忽略" },
          { role: "user", content: "   " },
          null,
          { role: "user", content: longEmoji },
          { role: "assistant", content: "初一初二同步词汇都能按句子练" },
          { role: "user", content: "孩子基础偏弱" },
          { role: "assistant", content: "可以从短句闯关开始循序渐进" },
        ],
      },
      makeDeps({
        callLlm: async ({ userMessage }) => {
          capturedUserMsg = userMessage
          return "初二完全跟得上，先从课本短句开始敲就很稳"
        },
      }),
    )

    expect(res.status).toBe(200)
    expect(capturedUserMsg).not.toContain("最早第1条应被挤出窗口")
    expect(capturedUserMsg).not.toContain("非法role应忽略")
    expect(capturedUserMsg).toContain("第一句铺垫")
    expect(capturedUserMsg).toContain("初一初二同步词汇都能按句子练")
    expect(capturedUserMsg).toContain("孩子基础偏弱")
    expect(capturedUserMsg).toContain("可以从短句闯关开始循序渐进")
    expect(capturedUserMsg).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/)
    // 末尾仍以当前观众提问收尾
    expect(capturedUserMsg.endsWith("观众「李妈妈」在直播间说：那初二跟得上吗？")).toBe(true)
  })

  it("大模型输出命中硬红线违禁词（含 @昵称 拼接跨界组合）时返回 200 skipped: safety_blocked", async () => {
    const blockedDirect = await handleLivebotReply(
      { stage: "traffic_convert", persona: "leader", viewerName: "小张", viewerMessage: "效果好不好" },
      makeDeps({
        callLlm: async () => "全网最专业的英语方法，学完必提分！",
      }),
    )
    expect(blockedDirect.status).toBe(200)
    expect(blockedDirect.body).toEqual({ skipped: true, reason: "safety_blocked" })

    // 边界场景：观众昵称「包」+ 回复首字「过...」拼成「@包 过去式...」（去空白含「包过」）也必须被后置安全盾拦下
    const blockedBoundary = await handleLivebotReply(
      { stage: "cold_start", persona: "teacher", viewerName: "包", viewerMessage: "时态怎么记" },
      makeDeps({
        callLlm: async () => "过去式放进完整句子里敲几遍就熟啦",
      }),
    )
    expect(blockedBoundary.status).toBe(200)
    expect(blockedBoundary.body).toEqual({ skipped: true, reason: "safety_blocked" })

    // 仅返回空串或仅有 @昵称 无正文时同样安全跳过，不发空 @
    const blockedEmptyAfterMention = await handleLivebotReply(
      { stage: "cold_start", persona: "mom", viewerName: "王姐", viewerMessage: "在吗" },
      makeDeps({
        callLlm: async () => "“@王姐 ”",
      }),
    )
    expect(blockedEmptyAfterMention.status).toBe(200)
    expect(blockedEmptyAfterMention.body).toEqual({ skipped: true, reason: "safety_blocked" })
  })

  it("每分钟超过 8 次触发 429 内存限流并携带 Retry-After 响应头，保护 2核2G 服务器与 API 余额", async () => {
    const deps = makeDeps()
    for (let i = 0; i < 8; i++) {
      const ok = await handleLivebotReply(
        { stage: "cold_start", persona: "mom", viewerName: "学友", viewerMessage: `问题${i}` },
        deps,
      )
      expect(ok.status).toBe(200)
    }

    const limited = await handleLivebotReply(
      { stage: "cold_start", persona: "mom", viewerName: "学友", viewerMessage: "第9次" },
      deps,
    )
    expect(limited.status).toBe(429)
    expect(limited.body.code).toBe("rate_limited")
    expect(typeof limited.body.retryAfter).toBe("number")
    expect(Number(limited.headers?.["Retry-After"])).toBeGreaterThan(0)
  })

  it("上游大模型异常时严格返回 503 ai_unavailable，绝不伪造假文案", async () => {
    const res = await handleLivebotReply(
      { stage: "cold_start", persona: "teacher", viewerName: "小明", viewerMessage: "语法怎么学" },
      makeDeps({
        callLlm: async () => {
          throw new Error("DEEPSEEK_API_KEY not configured")
        },
      }),
    )
    expect(res.status).toBe(503)
    expect(res.body).toEqual({ code: "ai_unavailable" })
  })
})
