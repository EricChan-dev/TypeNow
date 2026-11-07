import { describe, it, expect, beforeAll } from "vitest"
import crypto from "crypto"
import {
  decryptWeChatMessage,
  encryptWeChatMessage,
  verifyWeChatSignature,
} from "@/lib/wechat-crypto"
import { extractEncrypt } from "@/app/api/wechat/kf/callback/route"
import { shouldEscalate, isRateLimited } from "@/lib/kf-reply"
import { NextRequest } from "next/server"
import { GET, POST } from "@/app/api/wechat/kf/callback/route"

/** 微信给的是 43 位无填充 base64，这里按同样格式生成，避免测试比线上"宽松"。 */
const AES_KEY = crypto.randomBytes(32).toString("base64").replace(/=$/, "")
const CORP_ID = "ww1234567890abcdef"

describe("wechat-crypto", () => {
  it("加解密往返后内容与 receiveId 都不变", () => {
    const plain = JSON.stringify({ Event: "kf_msg_or_event", Token: "abc" })
    const encrypted = encryptWeChatMessage(plain, AES_KEY, CORP_ID)
    const { content, receiveId } = decryptWeChatMessage(encrypted, AES_KEY)
    expect(content).toBe(plain)
    expect(receiveId).toBe(CORP_ID)
  })

  it("中文与换行不会被截断（msg_len 按字节算）", () => {
    const plain = "你好\n这是一条测试消息 with english"
    const encrypted = encryptWeChatMessage(plain, AES_KEY, CORP_ID)
    expect(decryptWeChatMessage(encrypted, AES_KEY).content).toBe(plain)
  })

  it("key 长度不对时抛错，而不是悄悄解出乱码", () => {
    expect(() => decryptWeChatMessage("anything", "short-key")).toThrow(/EncodingAESKey/)
  })

  it("签名：同一组参数可复现，改一位就不匹配", () => {
    const timestamp = "1730000000"
    const nonce = "12345"
    const encrypt = "abc"
    const sig = crypto
      .createHash("sha1")
      .update([ "t", timestamp, nonce, encrypt ].sort().join(""))
      .digest("hex")

    expect(verifyWeChatSignature("t", timestamp, nonce, encrypt, sig)).toBe(true)
    expect(verifyWeChatSignature("t", timestamp, nonce, "abd", sig)).toBe(false)
    expect(verifyWeChatSignature("t2", timestamp, nonce, encrypt, sig)).toBe(false)
    // 长度不同的签名直接 false，不会让 timingSafeEqual 抛错
    expect(verifyWeChatSignature("t", timestamp, nonce, encrypt, "short")).toBe(false)
  })
})

describe("回调体解析", () => {
  it("JSON 形式（企业微信实际发的是这个）", () => {
    expect(extractEncrypt('{"ToUserName":"ww1","Encrypt":"CIPHER"}')).toBe("CIPHER")
  })

  it("小写 encrypt 也认（公众号风格的兼容）", () => {
    expect(extractEncrypt('{"encrypt":"CIPHER"}')).toBe("CIPHER")
  })

  it("XML + CDATA 形式", () => {
    const xml = "<xml><ToUserName><![CDATA[ww1]]></ToUserName><Encrypt><![CDATA[CIPHER]]></Encrypt></xml>"
    expect(extractEncrypt(xml)).toBe("CIPHER")
  })

  it("没有密文时返回 null，由路由回 success 让微信别再推", () => {
    expect(extractEncrypt("not a message")).toBeNull()
    expect(extractEncrypt('{"foo":1}')).toBeNull()
  })
})

describe("转人工判定", () => {
  it("退款/发票/人工/投诉一类的直接拦下来", () => {
    for (const q of ["我要退款", "能开发票吗", "帮我转人工", "我要投诉", "扣了两次钱"]) {
      expect(shouldEscalate(q), q).toBe(true)
    }
  })

  it("普通产品问题不转人工", () => {
    for (const q of ["年卡多少钱", "怎么领体验会员", "今天还能练多久", "错题怎么复习"]) {
      expect(shouldEscalate(q), q).toBe(false)
    }
  })
})

describe("回复频率限制", () => {
  beforeAll(() => {
    // 每个用例用独立 user，避免相互影响
  })

  it("10 分钟内第 9 条被拦下", () => {
    const user = "rate-user-1"
    const now = 1_700_000_000_000
    for (let i = 0; i < 8; i++) expect(isRateLimited(user, now + i)).toBe(false)
    expect(isRateLimited(user, now + 100)).toBe(true)
  })

  it("过了窗口就恢复", () => {
    const user = "rate-user-2"
    const now = 1_700_000_000_000
    for (let i = 0; i < 8; i++) isRateLimited(user, now)
    expect(isRateLimited(user, now + 11 * 60 * 1000)).toBe(false)
  })
})

function sign(token: string, timestamp: string, nonce: string, encrypt: string): string {
  return crypto.createHash("sha1").update([token, timestamp, nonce, encrypt].sort().join("")).digest("hex")
}

describe("回调路由（不联网）", () => {
  const TOKEN = "kf-token-for-test"

  function configure() {
    process.env.WECHAT_KF_CORP_ID = CORP_ID
    process.env.WECHAT_KF_SECRET = "secret-not-used-here"
    process.env.WECHAT_KF_TOKEN = TOKEN
    process.env.WECHAT_KF_ENCODING_AES_KEY = AES_KEY
  }

  it("GET 握手：签名正确时把 echostr 解密后原样返回", async () => {
    configure()
    const echostr = encryptWeChatMessage("handshake-ok", AES_KEY, CORP_ID)
    const timestamp = "1730000000"
    const nonce = "n1"
    const sig = sign(TOKEN, timestamp, nonce, echostr)
    const url =
      `http://localhost/api/wechat/kf/callback?msg_signature=${sig}` +
      `&timestamp=${timestamp}&nonce=${nonce}&echostr=${encodeURIComponent(echostr)}`

    const res = await GET(new NextRequest(url))
    expect(res.status).toBe(200)
    expect(await res.text()).toBe("handshake-ok")
  })

  it("GET 握手：签名不对返回 403", async () => {
    configure()
    const echostr = encryptWeChatMessage("x", AES_KEY, CORP_ID)
    const url =
      `http://localhost/api/wechat/kf/callback?msg_signature=deadbeef` +
      `&timestamp=1&nonce=2&echostr=${encodeURIComponent(echostr)}`
    const res = await GET(new NextRequest(url))
    expect(res.status).toBe(403)
  })

  it("POST：非 kf 事件直接回 success，不触发拉取", async () => {
    configure()
    const encrypted = encryptWeChatMessage(JSON.stringify({ Event: "other" }), AES_KEY, CORP_ID)
    const timestamp = "1730000000"
    const nonce = "n2"
    const sig = sign(TOKEN, timestamp, nonce, encrypted)
    const url =
      `http://localhost/api/wechat/kf/callback?msg_signature=${sig}` +
      `&timestamp=${timestamp}&nonce=${nonce}`

    const res = await POST(
      new NextRequest(url, { method: "POST", body: JSON.stringify({ Encrypt: encrypted }) }),
    )
    expect(res.status).toBe(200)
    expect(await res.text()).toBe("success")
  })

  it("POST：签名不对不进入业务逻辑", async () => {
    configure()
    const encrypted = encryptWeChatMessage(JSON.stringify({ Event: "kf_msg_or_event" }), AES_KEY, CORP_ID)
    const url = `http://localhost/api/wechat/kf/callback?msg_signature=bad&timestamp=1&nonce=2`
    const res = await POST(
      new NextRequest(url, { method: "POST", body: JSON.stringify({ Encrypt: encrypted }) }),
    )
    expect(res.status).toBe(403)
  })
})
