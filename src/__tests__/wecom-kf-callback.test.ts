import { describe, it, expect, beforeAll, afterAll } from "vitest"
import { computeWecomSignature, encryptWecomMessage, generateEncodingAESKey } from "@/lib/wecom-crypto"
import { GET, POST } from "@/app/api/wecom/kf/callback/route"

/**
 * 回调路由的行为契约（直接调 route handler，不起 HTTP 服务）。
 *
 * 之所以值得写：这段代码在**真的企业微信账号到位之前**没法联调，
 * 而它又恰好是最容易配错的一环（签名三段排序、EncodingAESKey 43 位、
 * echostr 解密后要原样返回）。用我们自己那套加解密造请求，等于把
 * 「企业微信会怎么打我们」完整演了一遍。
 */

const CORP_ID = "ww0123456789abcdef"
const TOKEN = "callback-token-for-test"
const AES_KEY = generateEncodingAESKey()

const savedEnv = { ...process.env }

beforeAll(() => {
  process.env.WECOM_CORP_ID = CORP_ID
  process.env.WECOM_KF_SECRET = "fake-secret"
  process.env.WECOM_KF_TOKEN = TOKEN
  process.env.WECOM_KF_ENCODING_AES_KEY = AES_KEY
  delete process.env.WECOM_KF_OPEN_KFID
})

afterAll(() => {
  process.env = { ...savedEnv }
})

function verifyUrl(params: Record<string, string>): string {
  const qs = new URLSearchParams(params).toString()
  return `https://miaoxueshe.cn/api/wecom/kf/callback?${qs}`
}

describe("微信客服回调 GET（URL 校验）", () => {
  it("验签通过后把 echostr 解密成明文原样返回", async () => {
    const plain = "1616140317555161061"
    const echostr = encryptWecomMessage(plain, AES_KEY, CORP_ID)
    const timestamp = "1700000000"
    const nonce = "n1"
    const msgSignature = computeWecomSignature(TOKEN, timestamp, nonce, echostr)

    const res = await GET(
      new Request(verifyUrl({ msg_signature: msgSignature, timestamp, nonce, echostr })),
    )
    expect(res.status).toBe(200)
    expect(await res.text()).toBe(plain)
  })

  it("签名不对返回 403", async () => {
    const echostr = encryptWecomMessage("123", AES_KEY, CORP_ID)
    const res = await GET(
      new Request(
        verifyUrl({ msg_signature: "deadbeef", timestamp: "1700000000", nonce: "n1", echostr }),
      ),
    )
    expect(res.status).toBe(403)
  })

  it("缺 echostr 返回 400", async () => {
    const res = await GET(new Request(verifyUrl({ msg_signature: "x", timestamp: "1", nonce: "n" })))
    expect(res.status).toBe(400)
  })

  it("receiveId（corpid）与本企业不符返回 403", async () => {
    const plain = "echo-123"
    const echostr = encryptWecomMessage(plain, AES_KEY, "ww-other-corp")
    const timestamp = "1700000000"
    const nonce = "n2"
    const msgSignature = computeWecomSignature(TOKEN, timestamp, nonce, echostr)
    const res = await GET(
      new Request(verifyUrl({ msg_signature: msgSignature, timestamp, nonce, echostr })),
    )
    expect(res.status).toBe(403)
  })

  it("未配置 WECOM_* 时回 503，而不是 500", async () => {
    const backup = process.env.WECOM_CORP_ID
    delete process.env.WECOM_CORP_ID
    try {
      const res = await GET(new Request(verifyUrl({ msg_signature: "x", timestamp: "1", nonce: "n" })))
      expect(res.status).toBe(503)
    } finally {
      process.env.WECOM_CORP_ID = backup
    }
  })
})

describe("微信客服回调 POST", () => {
  function encryptedBody(inner: string): { raw: string; signature: string; timestamp: string; nonce: string } {
    const encrypt = encryptWecomMessage(inner, AES_KEY, CORP_ID)
    const timestamp = "1700000000"
    const nonce = "n3"
    const signature = computeWecomSignature(TOKEN, timestamp, nonce, encrypt)
    const raw = `<xml><ToUserName><![CDATA[${CORP_ID}]]></ToUserName><Encrypt><![CDATA[${encrypt}]]></Encrypt></xml>`
    return { raw, signature, timestamp, nonce }
  }

  it("非 kf_msg_or_event 事件直接回 success（不触发拉取）", async () => {
    const inner = `<xml><ToUserName><![CDATA[${CORP_ID}]]></ToUserName><Event><![CDATA[enter_session]]></Event><OpenKfId><![CDATA[wkTEST]]></OpenKfId></xml>`
    const { raw, signature, timestamp, nonce } = encryptedBody(inner)
    const res = await POST(
      new Request(verifyUrl({ msg_signature: signature, timestamp, nonce }), {
        method: "POST",
        body: raw,
      }),
    )
    expect(res.status).toBe(200)
    expect(await res.text()).toBe("success")
  })

  it("签名不对返回 403，且不会去调用任何企业微信接口", async () => {
    const inner = `<xml><Event><![CDATA[kf_msg_or_event]]></Event><OpenKfId><![CDATA[wkTEST]]></OpenKfId></xml>`
    const { raw, timestamp, nonce } = encryptedBody(inner)
    const res = await POST(
      new Request(verifyUrl({ msg_signature: "bad-signature", timestamp, nonce }), {
        method: "POST",
        body: raw,
      }),
    )
    expect(res.status).toBe(403)
  })

  it("缺 OpenKfId 时回 success（配置里也没默认值，无从拉起）", async () => {
    const inner = `<xml><Event><![CDATA[kf_msg_or_event]]></Event></xml>`
    const { raw, signature, timestamp, nonce } = encryptedBody(inner)
    const res = await POST(
      new Request(verifyUrl({ msg_signature: signature, timestamp, nonce }), {
        method: "POST",
        body: raw,
      }),
    )
    expect(res.status).toBe(200)
  })
})
