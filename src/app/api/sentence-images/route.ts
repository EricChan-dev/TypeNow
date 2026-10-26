import fs from "node:fs"
import path from "node:path"
import { NextResponse } from "next/server"
import { SENTENCE_IMAGE_EXTS } from "@/lib/sentence-images"

export const runtime = "nodejs"

/**
 * 「句图现在有哪些文件」。
 *
 * 存在的理由：句图用**约定式命名**（文件名 = 句子归一化后的哈希，见
 * `lib/sentence-images`），前端拿到这份清单后才能判断「这一句到底有没有图」。
 * 没有清单就只能拼 URL 让 404 兜底 —— 而 `next/image` 缺图时会走
 * `/_next/image` 让服务端去取文件，每条都是**一次真实的服务端往返**，
 * 一个 1800 句的课程能白打上千次请求。
 *
 * 清单来源：`public/sentence-image-manifest.json`，由上传脚本
 * （`docs/waxueshe-compare/oss-upload-sentences.mjs`）往 OSS 传图后生成，
 * 随仓库部署。图片本体在 OSS（`typenow-covers` 桶，经 cdn.typenow.cn），
 * 不在本机磁盘，所以这里读清单文件而不是 readdir —— 想加图就跑上传脚本
 * + 重新部署，而不是往目录里拷文件。
 *
 * 缓存 5 分钟：清单只在「补素材并部署」时变，没必要每个请求都读盘。
 *
 * 返回的是**文件名列表**而不是 URL：拼路径的规则只在 `lib/sentence-images`
 * 里写一份，避免前后端各写一套导致漂移。
 */
const CACHE_MS = 300_000
const IMAGE_RE = new RegExp(`\\.(${SENTENCE_IMAGE_EXTS.join("|")})$`, "i")
const MANIFEST_FILE = path.join(process.cwd(), "public", "sentence-image-manifest.json")

let cache: { at: number; names: string[] } = { at: 0, names: [] }

export async function GET() {
  const now = Date.now()
  if (now - cache.at > CACHE_MS) {
    try {
      const json = JSON.parse(fs.readFileSync(MANIFEST_FILE, "utf8")) as { names?: unknown }
      const names = Array.isArray(json.names)
        ? json.names.filter((n): n is string => typeof n === "string" && IMAGE_RE.test(n))
        : []
      cache = { at: now, names }
    } catch {
      // 清单缺失 = 一张图都没有，属于正常状态（素材还没上传生成）。
      cache = { at: now, names: [] }
    }
  }

  return NextResponse.json(
    { names: cache.names },
    // 前端自己缓存；CDN 不要缓存，否则补完图要等 CDN 过期。
    { headers: { "Cache-Control": "no-store" } },
  )
}
