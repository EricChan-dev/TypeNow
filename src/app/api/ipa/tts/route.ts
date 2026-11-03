import { NextRequest, NextResponse } from "next/server"
import { eq } from "drizzle-orm"
import { db } from "@/lib/db"
import { ttsCache } from "@/lib/db/schema"
import { getSession } from "@/lib/auth/session"
import { canSynthesizeIpa, ipaCacheKey, synthesizeIpaWav } from "@/lib/ipa-speech"

/**
 * 音标合成：`GET /api/ipa/tts?ipa=naʊ&voice=en-gb` → `audio/wav`
 *
 * ── 为什么要单独一个接口 ──────────────────────────────────────────────────
 * `/api/youdao/tts` 吃的是**文本**，喂音标进去它念字母名。拼读训练要的是
 * "bə 这个音节本身怎么念"，而 `bə` 不是任何英文单词，只能靠音素合成。
 * 详见 `src/lib/ipa-speech.ts`（含「eSpeak 不吃 IPA，只吃自己的助记符」这个坑）。
 *
 * ── 降级 ────────────────────────────────────────────────────────────────
 * 二进制没装（本地开发、CI、还没配的服务器）→ 503 + `code: "unconfigured"`。
 * 与 AI 能力同一条规则：宁可明确说"没配"，也不返回一段假音频。
 *
 * ── 为什么不设限流 ───────────────────────────────────────────────────────
 * 理由与 `/api/youdao/tts` 相同（那边文件头有完整论述）：缓存命中后零成本，
 * 而给正常使用设配额伤的是正常用户。这里加两条更实在的护栏：**只接受能被
 * 映射表完整解析的音标**（非法输入在合成前就 400），以及**单次合成 5s 超时**。
 */

const CACHE_CONTROL = "public, max-age=604800, immutable"
const MAX_IPA_CHARS = 120

/** 只放行英美两种：别的 voice 是别的语种，喂英式音标过去只会得到乱码音频 */
function resolveVoice(raw: string | null): string {
  return (raw ?? "").trim().toLowerCase() === "en-us" ? "en-us" : "en-gb"
}

function wavResponse(buffer: Buffer): NextResponse {
  // 必须切出独立的 ArrayBuffer：Node 的 Buffer 是池化切片，直接当 BodyInit
  // 在类型上不合法，运行期也可能带上别的请求的尾巴。
  const body = buffer.buffer.slice(
    buffer.byteOffset,
    buffer.byteOffset + buffer.byteLength,
  ) as ArrayBuffer
  return new NextResponse(body, {
    headers: { "Content-Type": "audio/wav", "Cache-Control": CACHE_CONTROL },
  })
}

export async function GET(request: NextRequest) {
  const session = await getSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const ipa = (request.nextUrl.searchParams.get("ipa") ?? "").trim()
  if (!ipa) return NextResponse.json({ error: "invalid_ipa" }, { status: 400 })
  if (ipa.length > MAX_IPA_CHARS) return NextResponse.json({ error: "too_long" }, { status: 400 })

  // 合成不了就早点拒绝：既省一次查库，也避免把"有一半音素认不出"的串
  // 当成合法请求去合成（那会得到半截音频，比没声音更误导）。
  if (!canSynthesizeIpa(ipa)) {
    return NextResponse.json({ error: "unsupported_ipa" }, { status: 400 })
  }

  const voice = resolveVoice(request.nextUrl.searchParams.get("voice"))
  const cacheKey = ipaCacheKey(ipa, voice)

  if (db) {
    const [cached] = await db
      .select({ audioData: ttsCache.audioData })
      .from(ttsCache)
      .where(eq(ttsCache.cacheKey, cacheKey))
      .limit(1)
    if (cached) return wavResponse(Buffer.from(cached.audioData, "base64"))
  }

  const wav = await synthesizeIpaWav(ipa, { voice })
  if (!wav) {
    // 最常见的原因是二进制没装 —— 给出可判读的 code，别只说 500
    return NextResponse.json({ error: "tts_unavailable", code: "unconfigured" }, { status: 503 })
  }

  if (db) {
    const audioData = wav.toString("base64")
    await db
      .insert(ttsCache)
      .values({ cacheKey, text: ipa, voiceName: `ipa:espeak:${voice}`, audioData })
      .onDuplicateKeyUpdate({ set: { audioData } })
      .catch(() => {})
  }

  return wavResponse(wav)
}
