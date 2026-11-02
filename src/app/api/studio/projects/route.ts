import { randomUUID } from "node:crypto"
import { NextResponse } from "next/server"
import { desc, eq, and, inArray } from "drizzle-orm"
import { db } from "@/lib/db"
import { incubatorProjects } from "@/lib/db/schema"
import { hasStudioAccess, getStudioAccess } from "@/lib/studio-auth"
import { finishJob, startJob, studioTokenBudget, usageAccumulator } from "@/lib/studio-jobs"
import { extractTextFromFile } from "@/lib/file-parser"
import {
  STUDIO_MAX_CHARS,
  validateStudioRights,
  normalizeStudioText,
  parseStudioMaterial,
  studioTextHash,
} from "@/lib/studio"

/**
 * 孵化间：项目列表与「新建 + AI 解析」。
 *
 * 为什么创建和解析合成一个接口：用户点「开始孵化」之后要的就是一份草稿，
 * 中间那个「已创建、解析中」的空记录对他没有价值，反而会留下一堆僵尸项目。
 * 解析失败 = 不落库，直接返回错误让他重试/改素材。
 */
export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/** 素材大小上限：文本 200KB（约 6 万字，已经远超单次分析上限），文件 10MB。 */
const MAX_TEXT_CHARS = 200_000
const MAX_FILE_BYTES = 10 * 1024 * 1024

export async function GET() {
  const access = await getStudioAccess()
  if (!access) return NextResponse.json({ error: "请先登录" }, { status: 401 })
  if (!(await hasStudioAccess())) {
    return NextResponse.json({ error: "孵化间仅对会员开放", code: "members_only" }, { status: 403 })
  }
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const rows = await db
    .select({
      id: incubatorProjects.id,
      title: incubatorProjects.title,
      status: incubatorProjects.status,
      sentenceCount: incubatorProjects.sentenceCount,
      reviewNote: incubatorProjects.reviewNote,
      courseId: incubatorProjects.courseId,
      sourceName: incubatorProjects.sourceName,
      createdAt: incubatorProjects.createdAt,
      updatedAt: incubatorProjects.updatedAt,
    })
    .from(incubatorProjects)
    .where(eq(incubatorProjects.ownerId, access.userId))
    .orderBy(desc(incubatorProjects.createdAt))
    .limit(100)

  return NextResponse.json({ projects: rows })
}

export async function POST(request: Request) {
  const access = await hasStudioAccess()
  if (!access) {
    const probe = await getStudioAccess()
    return NextResponse.json(
      probe ? { error: "孵化间仅对会员开放", code: "members_only" } : { error: "请先登录" },
      { status: probe ? 403 : 401 },
    )
  }
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  // ── 读输入：JSON（粘贴文本）或 multipart（上传文件） ──────────────────
  const contentType = request.headers.get("content-type") ?? ""
  let title = ""
  let rawText = ""
  let sourceType: "text" | "file" = "text"
  let sourceName: string | null = null
  // 版权声明（设计稿 §9.1）：两个形态都要读，且必须是显式勾选。
  let rightsBasis: unknown = undefined
  let rightsClaimed: unknown = undefined

  try {
    if (contentType.includes("multipart/form-data")) {
      const form = await request.formData()
      title = String(form.get("title") ?? "").trim()
      rightsBasis = form.get("rightsBasis")
      rightsClaimed = form.get("rightsClaimed") === "true"
      const file = form.get("file")
      if (!(file instanceof File)) {
        return NextResponse.json({ error: "没有收到文件" }, { status: 400 })
      }
      if (file.size > MAX_FILE_BYTES) {
        return NextResponse.json({ error: "文件超过 10MB，请拆分后再传" }, { status: 400 })
      }
      sourceType = "file"
      sourceName = file.name.slice(0, 255)
      rawText = await extractTextFromFile(file)
      if (!title) title = file.name.replace(/\.[^.]+$/, "")
    } else {
      const body = (await request.json()) as {
        title?: string
        text?: string
        rightsBasis?: string
        rightsClaimed?: boolean
      }
      title = String(body.title ?? "").trim()
      rawText = String(body.text ?? "")
      rightsBasis = body.rightsBasis
      rightsClaimed = body.rightsClaimed === true
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : "读取素材失败"
    return NextResponse.json({ error: msg }, { status: 400 })
  }

  /*
    版权闸门放在**最前面**（读完输入、还没 normalize / 还没调 LLM）。
    理由有两层：
      · 合规：没有声明就不该产生任何解析产物，否则等于先入库再补手续；
      · 成本：一次解析是 LLM 调用，先校验可以省掉无意义的 token。
  */
  const rightsError = validateStudioRights({ rightsBasis, rightsClaimed })
  if (rightsError) {
    return NextResponse.json({ error: rightsError, code: "rights_required" }, { status: 400 })
  }

  rawText = normalizeStudioText(rawText)
  if (!title) title = "未命名的课"
  if (title.length > 120) title = title.slice(0, 120)
  if (rawText.length < 40) {
    return NextResponse.json({ error: "素材太短，至少需要一句完整的话" }, { status: 400 })
  }
  if (rawText.length > MAX_TEXT_CHARS) {
    return NextResponse.json(
      { error: `素材超过 ${MAX_TEXT_CHARS} 字，请拆分后再导入` },
      { status: 400 },
    )
  }
  if (rawText.length > STUDIO_MAX_CHARS) {
    return NextResponse.json(
      {
        error: `单次最多解析 ${STUDIO_MAX_CHARS} 字（当前 ${rawText.length} 字），请拆分后再导入`,
        code: "too_long",
      },
      { status: 400 },
    )
  }

  const hash = studioTextHash(rawText)

  /*
    解析缓存：同一份素材（哪怕换个标题、换个人传）直接复用上一次的解析结果。
    只复用「已提交审核 / 已通过」的 —— draft 可能是别人半途放弃的半成品，
    rejected 的则是审校没通过的内容，都不该被复制给下一个人。
  */
  const [cached] = await db
    .select({ sentencesJson: incubatorProjects.sentencesJson })
    .from(incubatorProjects)
    .where(
      and(
        eq(incubatorProjects.textHash, hash),
        inArray(incubatorProjects.status, ["review", "approved"]),
      ),
    )
    .orderBy(desc(incubatorProjects.createdAt))
    .limit(1)

  let sentences = cached?.sentencesJson ?? null
  const cacheHit = sentences !== null
  let llmCalls = 0
  let errorMsg: string | null = null
  /*
    记账（设计稿 §5/§6）：解析发生在项目行落库之前，所以这里先把 token 累计在内存，
    插入项目拿到 id 之后再补一行 `incubator_jobs`。顺序不能反 —— project_id 是外键语义。
  */
  const usage = usageAccumulator()

  if (!sentences) {
    try {
      const parsed = await parseStudioMaterial(rawText, {
        feature: "studio_parse",
        userId: access.userId,
        onUsage: usage.onUsage,
      })
      sentences = parsed.sentences
      llmCalls = parsed.llmCalls
    } catch (err) {
      errorMsg = err instanceof Error ? err.message : "解析失败"
      return NextResponse.json({ error: errorMsg }, { status: 502 })
    }
  }

  // id 由应用侧生成（与后台建课 / 笔记同一习惯，便于日志里直接对上）
  const id = randomUUID()
  await db
    .insert(incubatorProjects)
    .values({
      id,
      ownerId: access.userId,
      title,
      sourceType,
      sourceName,
      rightsBasis: rightsBasis as "self" | "licensed" | "public-domain",
      rightsClaimedAt: new Date(),
      textHash: hash,
      rawText,
      sentencesJson: sentences,
      sentenceCount: sentences.length,
      status: "draft",
      cacheHit: cacheHit ? 1 : 0,
      llmCalls,
    })

  // 解析这一步的流水（命中缓存时 calls/tokens 都是 0，也会留一行：便于看出"这次没花钱"）
  if (!cacheHit) {
    const jobId = await startJob(id, "parse")
    await finishJob(jobId, usage.result)
  }

  return NextResponse.json({
    id,
    sentenceCount: sentences.length,
    cacheHit,
    llmCalls,
    usage: usage.result,
    tokenBudget: studioTokenBudget(),
  })
}
