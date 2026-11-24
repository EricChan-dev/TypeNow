import { createHash } from "crypto"
import { describe, expect, it } from "vitest"
import {
  asrErrorCode,
  buildAsrParams,
  parseAsrResponse,
  truncateAudioInput,
} from "@/lib/youdao-asr"

describe("truncateAudioInput", () => {
  it("短字符串原样返回", () => {
    expect(truncateAudioInput("abc")).toBe("abc")
  })

  it("超过 20 字符时取前 10 + 长度 + 后 10", () => {
    const q = "0123456789abcdefghijXYZ"
    expect(truncateAudioInput(q)).toBe(q.slice(0, 10) + q.length + q.slice(-10))
  })

  it("21 字符也要截断（边界）", () => {
    const q = "0123456789abcdefghijX"
    expect(truncateAudioInput(q)).toBe(q.slice(0, 10) + 21 + q.slice(-10))
  })
})

describe("buildAsrParams", () => {
  const base = {
    appKey: "kid",
    appSecret: "secret",
    audio: "QUJDREVGR0hJSktMTU5PUFFSU1RVVldYWVo=",
    salt: "salt-uuid",
    curtime: "1700000000",
  }

  it("签名 = sha256(appKey + 截断后的 q + salt + curtime + secret)", () => {
    const params = buildAsrParams(base)
    const expected = createHash("sha256")
      .update(base.appKey + truncateAudioInput(base.audio) + base.salt + base.curtime + base.appSecret)
      .digest("hex")
    expect(params.get("sign")).toBe(expected)
  })

  it("表单字段与文档一致（wav / 16k / 单声道 / base64 / v2）", () => {
    const params = buildAsrParams(base)
    expect(params.get("q")).toBe(base.audio)
    expect(params.get("format")).toBe("wav")
    expect(params.get("rate")).toBe("16000")
    expect(params.get("channel")).toBe("1")
    expect(params.get("type")).toBe("1")
    expect(params.get("signType")).toBe("v2")
    expect(params.get("docType")).toBe("json")
    expect(params.get("appKey")).toBe("kid")
    expect(params.get("salt")).toBe("salt-uuid")
    expect(params.get("curtime")).toBe("1700000000")
  })

  it("语言码默认 en（短语音的美式英语），可覆盖成 en-GBR", () => {
    expect(buildAsrParams(base).get("langType")).toBe("en")
    expect(buildAsrParams({ ...base, langType: "en-GBR" }).get("langType")).toBe("en-GBR")
  })
})

describe("asrErrorCode", () => {
  it("字符串与数字都归一成字符串", () => {
    expect(asrErrorCode({ errorCode: "0" })).toBe("0")
    expect(asrErrorCode({ errorCode: 4304 })).toBe("4304")
  })

  it("缺失时返回 null，而不是猜成成功", () => {
    expect(asrErrorCode({})).toBeNull()
    expect(asrErrorCode(null)).toBeNull()
    expect(asrErrorCode("oops")).toBeNull()
  })
})

describe("parseAsrResponse", () => {
  it("成功：result 是字符串数组", () => {
    expect(parseAsrResponse({ errorCode: "0", result: ["I like apples"] })).toEqual({
      ok: true,
      text: "I like apples",
    })
  })

  it("成功：result 是单个字符串（历史形态）", () => {
    expect(parseAsrResponse({ errorCode: "0", result: " hello  world " })).toEqual({
      ok: true,
      text: "hello  world",
    })
  })

  it("多段结果用空格拼接并折叠空白", () => {
    const out = parseAsrResponse({ errorCode: "0", result: ["one", " ", "two"] })
    expect(out).toEqual({ ok: true, text: "one two" })
  })

  it("errorCode=0 但结果为空 → 422 empty（让用户再说一次，不是重试）", () => {
    const out = parseAsrResponse({ errorCode: "0", result: [] })
    expect(out.ok).toBe(false)
    if (!out.ok) {
      expect(out.code).toBe("empty")
      expect(out.status).toBe(422)
    }
  })

  it("4304（识别结果为空）与空结果同义", () => {
    const out = parseAsrResponse({ errorCode: "4304" })
    expect(out.ok).toBe(false)
    if (!out.ok) expect(out.code).toBe("empty")
  })

  it("限流错误码 → 429 busy", () => {
    for (const code of ["411", "2411", "4411", "9411"]) {
      const out = parseAsrResponse({ errorCode: code })
      expect(out.ok).toBe(false)
      if (!out.ok) {
        expect(out.code).toBe("busy")
        expect(out.status).toBe(429)
      }
    }
  })

  it("配置类错误（108/110）→ 503 unconfigured", () => {
    const out = parseAsrResponse({ errorCode: "108" })
    expect(out.ok).toBe(false)
    if (!out.ok) {
      expect(out.code).toBe("unconfigured")
      expect(out.status).toBe(503)
    }
  })

  it("音频格式错误（11001）→ 502 server（说明我们的录音链路坏了）", () => {
    const out = parseAsrResponse({ errorCode: "11001" })
    expect(out.ok).toBe(false)
    if (!out.ok) expect(out.code).toBe("server")
  })

  it("没有 errorCode → 502 server", () => {
    const out = parseAsrResponse({})
    expect(out.ok).toBe(false)
    if (!out.ok) {
      expect(out.code).toBe("server")
      expect(out.status).toBe(502)
    }
  })
})
