import { NextResponse } from "next/server"
import { createHash } from "crypto"
import { mkdir, writeFile } from "fs/promises"
import path from "path"
import { requireAdmin } from "@/lib/admin-auth"

const MAX_SIZE = 1 * 1024 * 1024 // 1MB
const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"]

export async function POST(request: Request) {
  const auth = await requireAdmin()
  if (auth instanceof NextResponse) return auth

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
  if (Number.isFinite(declared) && declared > MAX_SIZE + 64 * 1024) {
    return NextResponse.json(
      { error: `图片不能超过 ${Math.floor(MAX_SIZE / 1024 / 1024)}MB（请求体过大，已提前拒绝）` },
      { status: 413 },
    )
  }

  const formData = await request.formData()
  const file = formData.get("file") as File | null

  if (!file) return NextResponse.json({ error: "未提供文件" }, { status: 400 })
  if (!ALLOWED_TYPES.includes(file.type)) {
    return NextResponse.json({ error: "仅支持 JPEG/PNG/WebP/GIF 格式" }, { status: 400 })
  }
  if (file.size > MAX_SIZE) {
    return NextResponse.json({ error: "图片不能超过 1MB" }, { status: 400 })
  }

  const buffer = Buffer.from(await file.arrayBuffer())

  // ── 2026-10 改造：base64 dataURL → 内容寻址文件 ────────────────────────────
  //
  // 原实现把图片转成 base64 dataURL 塞进 courses.cover_url（mediumtext）：
  // 一张 300KB 的图变 400KB 字符串，列表接口一旦整行拖走就是 MB 级载荷。
  // 现在落盘 public/uploads/covers/，cover_url 只存几十字节的路径：
  //   · 文件名 = sha256(内容) + 真实扩展名 → 同图天然去重；
  //   · 内容不变 ⇒ 文件名不变 ⇒ next.config 里 /uploads/* 可以放心 immutable。
  //
  // 魔数核对：file.type 是客户端声明，写盘前 sniff 文件头核对真实格式 ——
  // 拦两类东西：a) 把任意字节当图片落进可公开访问的目录；
  // b) 扩展名与真实格式不符（浏览器按 Content-Type 严格渲染，假图不显示）。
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
    console.error("[admin/upload] 封面落盘失败:", err)
    return NextResponse.json({ error: "封面上传失败，请稍后重试" }, { status: 500 })
  }

  return NextResponse.json({ url: `/uploads/covers/${fileName}` })
}

/** MIME → 扩展名。文件名由内容哈希生成，扩展名只影响静态服务的 Content-Type 猜测。 */
const EXT_BY_TYPE: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
}

/**
 * 魔数 sniff：用文件头字节判断真实图片格式，不信任客户端声明的 file.type ——
 * 声明可以是任何东西，文件头骗不了人。
 */
function sniffImageType(buf: Buffer): string | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return "image/jpeg"
  }
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return "image/png"
  }
  if (buf.length >= 4 && buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38) {
    return "image/gif"
  }
  if (
    buf.length >= 12 &&
    buf.toString("ascii", 0, 4) === "RIFF" &&
    buf.toString("ascii", 8, 12) === "WEBP"
  ) {
    return "image/webp"
  }
  return null
}
