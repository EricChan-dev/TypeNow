import fs from "node:fs"
import path from "node:path"
import { NextResponse } from "next/server"
import { SENTENCE_IMAGE_EXTS } from "@/lib/sentence-images"

export const runtime = "nodejs"

/**
 * 「句图目录里现在有哪些文件」。
 *
 * 存在的理由：句图用**约定式命名**（文件名 = 句子归一化后的哈希，见
 * `lib/sentence-images`），前端拿到这份清单后才能判断「这一句到底有没有图」。
 * 没有清单就只能拼 URL 让 404 兜底 —— 而 `next/image` 缺图时会走
 * `/_next/image` 让服务端去取文件，每条都是**一次真实的服务端往返**，
 * 一个 1800 句的课程能白打上千次请求。
 *
 * 缓存 30 秒：目录只在「补素材」时变，没必要每个请求都 readdir；
 * 30 秒也足够让新放的图在下一次进练习页时出现。
 *
 * 返回的是**文件名列表**而不是 URL：拼路径的规则只在 `lib/sentence-images`
 * 里写一份，避免前后端各写一套导致漂移。
 */
const CACHE_MS = 30_000
const IMAGE_RE = new RegExp(`\\.(${SENTENCE_IMAGE_EXTS.join("|")})$`, "i")

let cache: { at: number; names: string[] } = { at: 0, names: [] }

export async function GET() {
  const now = Date.now()
  if (now - cache.at > CACHE_MS) {
    try {
      const dir = path.join(process.cwd(), "public", "images", "sentences")
      const names = fs.readdirSync(dir).filter((n) => IMAGE_RE.test(n))
      cache = { at: now, names }
    } catch {
      // 目录不存在 = 一张图都没有，属于正常状态（素材还没生成）。
      cache = { at: now, names: [] }
    }
  }

  return NextResponse.json(
    { names: cache.names },
    // 前端自己缓存；CDN 不要缓存，否则补完图要等 CDN 过期。
    { headers: { "Cache-Control": "no-store" } },
  )
}
