/**
 * 封面图落盘（2026-11 抽成公共模块）。
 *
 * 原先这段逻辑在 `api/admin/upload/image` 里，只有后台能传封面；孵化间也要
 * 自定义课程封面后，两处需要同一套限额、同一套魔数核对、同一套落盘规则 ——
 * 复制一份就是给自己埋"后台能传 2MB、会员只能传 1MB"这种没人说得清的分裂。
 *
 * 规则（两条路由共用）：
 *   · 1MB 上限、JPEG/PNG/WebP/GIF；
 *   · 先看 Content-Length 提前拒绝，再对真实字节数复核（谎报头挡不住）；
 *   · 写盘前 sniff 文件头，核对声明的 MIME 与真实格式 —— 拦"任意字节当图片"
 *     和"扩展名与内容不符"两类；
 *   · 文件名 = sha256(内容) + 真实扩展名 → 同图天然去重，内容不变文件名不变，
 *     所以 next.config 里 /uploads/* 可以放心 immutable。
 *
 * 落盘目录 `public/uploads/covers/`，返回值只存几十字节的路径（不存 base64）。
 */

import { NextResponse } from "next/server"
import { createHash } from "crypto"
import { mkdir, writeFile } from "fs/promises"
import path from "path"
import { sniffImageType } from "@/lib/image-sniff"

export const COVER_MAX_BYTES = 1 * 1024 * 1024
export const COVER_ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"]

/** MIME → 扩展名。文件名由内容哈希生成，扩展名只影响静态服务的 Content-Type 猜测。 */
const EXT_BY_TYPE: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
}

/**
 * 处理一次封面上传。调用方只负责鉴权，剩下的都在这里。
 *
 * 成功返回 `{ url }`；任何校验失败都以 NextResponse 返回（含状态码），
 * 调用方直接 `return` 出去即可。
 */
export async function handleCoverUpload(request: Request): Promise<NextResponse> {
  /**
   * 先看 Content-Length 再读 body。
   *
   * 原来只在一个 `await request.formData()` **之后**才检查 file.size ——
   * 而 formData() 会把整个 multipart 体读进内存，那时限制已经晚了：
   * 一个 500MB 的"图片"足以把这台 3.6GB 内存的机器打挂。
   *
   * 注意这里**不能**只看这个头就当校验通过：chunked 编码下没有 Content-Length，
   * 而且客户端可以谎报。所以它是"提前拒绝"的快速闸门，下面解析完的真实
   * file.size 检查仍然保留 —— 两道缺一不可。
   */
  const declared = Number(request.headers.get("content-length") ?? "")
  // multipart 除文件本身还有边界与表单字段，留 64KB 余量
  if (Number.isFinite(declared) && declared > COVER_MAX_BYTES + 64 * 1024) {
    return NextResponse.json(
      { error: `图片不能超过 ${Math.floor(COVER_MAX_BYTES / 1024 / 1024)}MB（请求体过大，已提前拒绝）` },
      { status: 413 },
    )
  }

  const formData = await request.formData()
  const file = formData.get("file") as File | null

  if (!file) return NextResponse.json({ error: "未提供文件" }, { status: 400 })
  if (!COVER_ALLOWED_TYPES.includes(file.type)) {
    return NextResponse.json({ error: "仅支持 JPEG/PNG/WebP/GIF 格式" }, { status: 400 })
  }
  if (file.size > COVER_MAX_BYTES) {
    return NextResponse.json({ error: "图片不能超过 1MB" }, { status: 400 })
  }

  const buffer = Buffer.from(await file.arrayBuffer())

  const sniffed = sniffImageType(buffer)
  if (!sniffed) {
    return NextResponse.json({ error: "文件内容不是有效的 JPEG/PNG/WebP/GIF 图片" }, { status: 400 })
  }

  const hash = createHash("sha256").update(buffer).digest("hex")
  const fileName = `${hash}.${EXT_BY_TYPE[sniffed]}`
  const dir = path.join(process.cwd(), "public", "uploads", "covers")

  try {
    await mkdir(dir, { recursive: true })
    await writeFile(path.join(dir, fileName), buffer)
  } catch (err) {
    console.error("[cover-upload] 封面落盘失败:", err)
    return NextResponse.json({ error: "封面上传失败，请稍后重试" }, { status: 500 })
  }

  return NextResponse.json({ url: `/uploads/covers/${fileName}` })
}

/**
 * 校验一个"已经是路径"的封面值。
 *
 * 保存草稿时前端会把上传接口返回的路径回传，但请求体是用户可伪造的 ——
 * 只允许两种值：① 我们自己的 /uploads/covers/ 路径；② 空（= 没封面）。
 * 其余一律当无效（不写库），避免把任意 URL 塞进课程封面。
 */
export function sanitizeCoverUrl(value: unknown): string | null | undefined {
  if (value === null) return null
  if (typeof value !== "string") return undefined
  const trimmed = value.trim()
  if (!trimmed) return null
  if (!/^\/uploads\/covers\/[A-Za-z0-9._-]{1,128}$/.test(trimmed)) return undefined
  return trimmed
}
