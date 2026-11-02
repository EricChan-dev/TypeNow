import { NextResponse } from "next/server"
import { requireAdmin } from "@/lib/admin-auth"
import { PARTNER_APPLY_FILE_NAME_RE, readPartnerApplyImage } from "@/lib/partner-apply-files"

/**
 * 查看「免费开通推广权益」申请里上传的截图。
 *
 * 为什么要绕一道 API 而不是放 public/：这些是**用户上传的材料**（社群截图、
 * 账号后台、聊天记录），不是公开资源。落盘在 `.private-uploads/`，只有这里
 * 能读，且必须过 `requireAdmin` —— 见 lib/partner-apply-files 文件头。
 *
 * 为什么 GET 也要鉴权：后台列表里的 `<img src>` 会自动带上 cookie，所以
 * 鉴权不会挡住正常查看；而一旦去掉鉴权，任何人拿到 URL 就能看别人的材料。
 *
 * 文件名白名单在两层都卡：这里先用 `PARTNER_APPLY_FILE_NAME_RE` 挡掉非法形状
 * （`../` 之类），`readPartnerApplyImage` 内部再挡一次。
 */
export const dynamic = "force-dynamic"

const MIME_BY_EXT: Record<string, string> = {
  jpg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
}

export async function GET(_request: Request, { params }: { params: Promise<{ name: string }> }) {
  const auth = await requireAdmin()
  if (auth instanceof NextResponse) return auth

  const { name } = await params
  if (!name || !PARTNER_APPLY_FILE_NAME_RE.test(name)) {
    return NextResponse.json({ error: "文件不存在" }, { status: 404 })
  }

  const buffer = await readPartnerApplyImage(name)
  if (!buffer) {
    return NextResponse.json({ error: "文件不存在" }, { status: 404 })
  }

  const ext = name.slice(name.lastIndexOf(".") + 1)
  return new NextResponse(new Uint8Array(buffer), {
    status: 200,
    headers: {
      "Content-Type": MIME_BY_EXT[ext] ?? "application/octet-stream",
      // 内容寻址 ⇒ 同一个 URL 永远是同一张图，可以缓存；
      // 但只能**私有缓存**（用户浏览器），不能被 CDN / 代理存成公开副本。
      "Cache-Control": "private, max-age=600",
      // inline：后台点击直接在浏览器里看图，不触发下载。
      "Content-Disposition": `inline; filename="${name}"`,
      // 用户上传的内容一律降权：即使将来有人把图片直链嵌进页面，也不给它脚本能力。
      "X-Content-Type-Options": "nosniff",
    },
  })
}
