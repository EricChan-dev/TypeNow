import { randomUUID } from "crypto"
import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { materialImports } from "@/lib/db/schema"
import { requireAdmin } from "@/lib/admin-auth"
import { logAdminAction } from "@/lib/admin-audit"
import { extractTextFromFile } from "@/lib/file-parser"
import { eq } from "drizzle-orm"

export async function POST(request: Request) {
  try {
    const auth = await requireAdmin()
    if (auth instanceof NextResponse) return auth
    if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

    const MAX_FILE_SIZE = 10 * 1024 * 1024 // 10MB

    // 先看 Content-Length 再读 body：formData() 会把整个请求体读进内存，
    // 在它之后再检查 file.size 已经晚了（见 upload/image 的同类注释）。
    // 头部缺失（chunked）或谎报时下面的真实大小检查仍然兜底。
    const declared = Number(request.headers.get("content-length") ?? "")
    if (Number.isFinite(declared) && declared > MAX_FILE_SIZE + 64 * 1024) {
      return NextResponse.json(
        { error: `文件大小不能超过 ${Math.floor(MAX_FILE_SIZE / 1024 / 1024)}MB（请求体过大，已提前拒绝）` },
        { status: 413 },
      )
    }

    const formData = await request.formData()
    const file = formData.get("file") as File | null
    const rawLessonId = (formData.get("lessonId") ?? formData.get("lesson_id")) as string | null
    const lessonId = rawLessonId?.trim() || null

    if (!file || !(file instanceof File)) {
      return NextResponse.json({ error: "请上传文件" }, { status: 400 })
    }
    if (file.size > MAX_FILE_SIZE) {
      return NextResponse.json({ error: "文件大小不能超过 10MB" }, { status: 400 })
    }

    const filename = file.name
    const ext = filename.split(".").pop()?.toLowerCase() ?? ""
    if (!["pdf", "docx", "doc", "txt"].includes(ext)) {
      return NextResponse.json(
        { error: "仅支持 PDF、Word（.docx/.doc）或 TXT 文件" },
        { status: 400 },
      )
    }

    let rawText = ""
    try {
      rawText = await extractTextFromFile(file)
    } catch (err) {
      return NextResponse.json(
        { error: err instanceof Error ? err.message : "文件解析失败" },
        { status: 400 },
      )
    }

    if (!rawText.trim()) {
      return NextResponse.json({ error: "文件内容为空或未能提取出有效文本" }, { status: 400 })
    }

    // material_imports.file_type 列枚举为 ["pdf", "txt"]，文档类（pdf/docx/doc）统一映射入 "pdf"，真实扩展名记入审计
    const fileType: "pdf" | "txt" = ext === "txt" ? "txt" : "pdf"
    const id = randomUUID()
    await db.insert(materialImports).values({
      id,
      lessonId: lessonId ?? undefined,
      filename,
      fileType,
      rawText,
      status: "pending",
      createdBy: auth.userId,
    })

    const [row] = await db.select().from(materialImports).where(eq(materialImports.id, id)).limit(1)
    // 上传的教材正文（rawText）**不进日志**：它可能是整本教材，几十上百 KB，
    // 记进去既撑爆日志又没有意义。审计只需要"谁在什么时候传了什么文件"。
    await logAdminAction(auth, {
      action: "upload",
      targetType: "material",
      targetId: id,
      targetLabel: filename,
      detail: { filename, fileType, ext, lessonId, charCount: rawText.length },
    }, request)
    return NextResponse.json({ data: row }, { status: 201 })
  } catch (err) {
    console.error("[admin/materials/upload POST]", err)
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "上传失败" },
      { status: 500 },
    )
  }
}
