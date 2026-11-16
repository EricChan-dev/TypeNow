import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { userFeedback, users } from "@/lib/db/schema"
import { eq } from "drizzle-orm"
import { getSession } from "@/lib/auth/session"
import { isAdminUser } from "@/lib/admin-identity"
import { checkRateLimit } from "@/lib/rate-limit"
import { sniffImageType } from "@/lib/image-sniff"
import { validIdentityNumber, maskIdentityNumber, redactIdentityNumbers, identityStorageConfigured, saveApplicationIdentity, deleteApplicationIdentity } from "@/lib/partner-apply-identity"
import {
  PARTNER_APPLY_IMAGE_MAX_BYTES,
  PARTNER_APPLY_IMAGE_MAX_COUNT,
  PARTNER_APPLY_NOTE_MAX,
  PARTNER_APPLY_NOTE_MIN,
  partnerApplyFileUrl,
  savePartnerApplyImage,
} from "@/lib/partner-apply-files"

/**
 * 「申请免费开通推广权益」。
 *
 * ── 为什么必须有这个入口 ────────────────────────────────────────────────────
 *
 * 现在的结构是「付 ¥699 合伙人才有推广资格」，这正是《禁止传销条例》第七条(二)
 * 「变相交纳费用…取得加入或者发展其他人员加入的资格」的要件形态。
 *
 * 要让这条不成立，靠改文案不够，必须存在一条**真实可走的不付费路径**：
 * 只要「不交钱也能拿到资格」成立，费用就不再是取得资格的对价，而是会员
 * （真实内容权益）的对价。所以这个接口不是装饰，它是这条合规逻辑的支点。
 *
 * ── 2026-11-02 变更：从「一键申请」改成「提交材料」 ─────────────────────────
 *
 * 原来 `POST` 空 body 就完成申请，后台只看到一行"用户申请免费获得推广权益"，
 * 运营没有任何判断依据，实际上只能全批或全拒。现在要求：
 *   · `note`（必填）说明**推广意愿与推广能力**；
 *   · `images`（选填，≤3 张）社群 / 账号 / 作品截图。
 *
 * ⚠️ 这里**不收集教师证、在职证明一类的证件**。教师档（免费 + 70% 佣金）
 * 已于 2026-11-02 明确取消；证件类敏感个人信息一旦落库，个保法要求的单独同意、
 * 加密存储、保存期限与删除机制全都要建，工程量远大于改佣金比例，且泄露即事故。
 * 若将来确要收集，必须先补这条链路，不要在这个接口里顺手加个字段。
 *
 * ── 实现取舍 ────────────────────────────────────────────────────────────────
 *
 * · 不新建表：开通量极低（人工审核），复用 `user_feedback` 就能进现有的后台
 *   反馈列表，运营按 `source='partner-apply'` 筛选处理。加一张表要手写迁移、
 *   在生产库执行一次 DDL，为一个低频入口不值得。
 * · 附件本体落 `.private-uploads/`（不进 public），后台经 admin 鉴权路由查看，
 *   理由见 lib/partner-apply-files 文件头。
 * · 审核后由运营在后台把 `users.is_partner` 置 1（接口见 admin/users/[id]）。
 * · 限流 2 次/小时：防止有人反复提交把后台刷满。
 */
export async function POST(request: Request) {
  if (!db) return NextResponse.json({ error: "服务未配置" }, { status: 500 })

  const session = await getSession()
  if (!session) return NextResponse.json({ error: "请先登录" }, { status: 401 })

  /**
   * 邀请码门禁（2026-11-12 用户要求：「开通合伙人必须要邀请码」）。
   *
   * 在服务端拦，不靠前端藏按钮 —— 这个接口能被直接 POST。
   * 未绑定的人不是被拒绝使用产品（学习权益照旧），只是还不能开通推广资格；
   * 接口把「先去绑定邀请码」这条明确路径告诉前端，由弹窗承接。
   */
  const [applicant] = await db
    .select({ referredBy: users.referredBy, role: users.role, phone: users.phone })
    .from(users)
    .where(eq(users.id, session.userId))
    .limit(1)

  if (!applicant?.referredBy && !isAdminUser(applicant)) {
    return NextResponse.json(
      {
        error: "开通合伙人需要先绑定邀请码。没有邀请码请联系客服获取。",
        code: "NEED_INVITE_CODE",
      },
      { status: 409 },
    )
  }

  const [user] = await db
    .select({ isPartner: users.isPartner })
    .from(users)
    .where(eq(users.id, session.userId))
    .limit(1)

  if (!user) return NextResponse.json({ error: "账号不存在" }, { status: 404 })
  if (user.isPartner) {
    return NextResponse.json(
      { error: "你已经拥有推广权益，无需申请", code: "already_partner" },
      { status: 409 },
    )
  }

  /**
   * 先看 Content-Length 再读 body。
   *
   * `formData()` 会把整个 multipart 体读进内存，读完再检查 `file.size` 已经晚了
   * （同一个坑见 api/admin/upload/image 的注释）。头部可能缺失（chunked）或被
   * 谎报，所以下面解析完的真实大小检查仍然保留 —— 两道缺一不可。
   */
  const declared = Number(request.headers.get("content-length") ?? "")
  const bodyBudget =
    PARTNER_APPLY_IMAGE_MAX_BYTES * PARTNER_APPLY_IMAGE_MAX_COUNT + 256 * 1024
  if (Number.isFinite(declared) && declared > bodyBudget) {
    return NextResponse.json(
      {
        error: `附件总大小超出上限（最多 ${PARTNER_APPLY_IMAGE_MAX_COUNT} 张、每张 2MB）`,
      },
      { status: 413 },
    )
  }

  let form: FormData
  try {
    form = await request.formData()
  } catch {
    return NextResponse.json({ error: "请求格式不正确（需要表单提交）" }, { status: 400 })
  }

  const realName = String(form.get("realName") ?? "").trim()
  const idNumber = String(form.get("idNumber") ?? "").trim().toUpperCase()
  if (!/^(?=.*\p{L})[\p{L} ·•]{2,50}$/u.test(realName) || !validIdentityNumber(idNumber)) {
    return NextResponse.json({ error: "请填写真实姓名及有效的18位身份证号" }, { status: 400 })
  }
  if (form.get("identityConsent") !== "true") {
    return NextResponse.json({ error: "请单独确认身份信息处理授权" }, { status: 400 })
  }
  if (!identityStorageConfigured()) {
    return NextResponse.json({ error: "申请资料安全存储暂未配置，请稍后重试" }, { status: 503 })
  }

  // ── 文字说明 ──────────────────────────────────────────────────────────────
  const noteRaw = form.get("note")
  const note = typeof noteRaw === "string" ? noteRaw.trim() : ""
  if (note.length < PARTNER_APPLY_NOTE_MIN) {
    return NextResponse.json(
      {
        error: `请用不少于 ${PARTNER_APPLY_NOTE_MIN} 个字填写申请理由：聊聊对喵学社的理解、解决了什么问题，以及为什么想推广`,
        code: "note_too_short",
      },
      { status: 400 },
    )
  }
  if (note.length > PARTNER_APPLY_NOTE_MAX) {
    return NextResponse.json(
      { error: `说明不能超过 ${PARTNER_APPLY_NOTE_MAX} 字` },
      { status: 400 },
    )
  }

  // ── 附件：先全部校验，再统一落盘 ──────────────────────────────────────────
  //
  // 两段式是有意的：校验阶段任何一张不合格就整单 400，不会出现
  // 「前两张已经写进磁盘、第三张失败」的半成品（那些文件没有任何引用）。
  const files = form
    .getAll("images")
    .filter((f): f is File => f instanceof File && f.size > 0)
  if (files.length > PARTNER_APPLY_IMAGE_MAX_COUNT) {
    return NextResponse.json(
      { error: `最多上传 ${PARTNER_APPLY_IMAGE_MAX_COUNT} 张截图` },
      { status: 400 },
    )
  }

  const validated: Array<{ buffer: Buffer; mime: string }> = []
  for (const file of files) {
    if (file.size > PARTNER_APPLY_IMAGE_MAX_BYTES) {
      return NextResponse.json({ error: "单张图片不能超过 2MB" }, { status: 400 })
    }
    const buffer = Buffer.from(await file.arrayBuffer())
    // 客户端声明的 file.type 不可信，按文件头判断真实格式。
    const mime = sniffImageType(buffer)
    if (!mime) {
      return NextResponse.json(
        { error: "附件仅支持 JPEG / PNG / WebP / GIF 图片" },
        { status: 400 },
      )
    }
    validated.push({ buffer, mime })
  }

  /**
   * 限流 2 次/小时，防的是「反复提交把后台刷满」。
   *
   * 位置很关键：必须放在**所有校验之后**。这条限流以前在函数最前面，
   * 而 `checkRateLimit` 是「判 + 记账」一体的 —— 于是每一次被校验拒掉的提交
   * （漏填理由、图片超限、以及当时身份资料存储没配置的 503）也会扣掉一次额度。
   * 现实后果是：用户按提示改了两遍输入，第三次就被回「请 3600 秒后再试」，
   * 而他一次都没有真正提交成功过。
   *
   * 挪到这里之后，只有「本来就会被接收」的请求才消耗额度。
   * 前面那些解析与校验的开销有 nginx 的请求体上限和中间件兜底，不需要再叠一层。
   */
  const limit = checkRateLimit("partner-apply-user", session.userId, 2, 3600_000)
  if (!limit.allowed) {
    const seconds = limit.retryAfter ?? 3600
    // 秒数对用户没有意义（「请 3600 秒后再试」读起来像故障），换算成分钟。
    const minutes = Math.max(1, Math.ceil(seconds / 60))
    return NextResponse.json(
      {
        error: `提交过于频繁，请 ${minutes} 分钟后再试。`,
        code: "too_many_attempts",
        retryAfter: seconds,
      },
      { status: 429, headers: { "Retry-After": String(seconds) } },
    )
  }

  const savedNames: string[] = []
  for (const item of validated) {
    try {
      savedNames.push(await savePartnerApplyImage(item.buffer, item.mime))
    } catch (err) {
      // 落盘失败不阻断申请：文字说明已经足够运营判断。
      // 但必须留日志 —— 用户以为附件传上去了，后台却看不到。
      console.error("[partner/apply] 附件落盘失败:", err)
    }
  }

  /**
   * 写进 `content` 的正文。
   *
   * 后台反馈详情是纯文本渲染（admin/feedback 的 Paragraph），附件以
   * **单独一行的 URL** 给出，那里的 linkify 会把它们渲染成可点链接。
   */
  const attachmentLines = savedNames.map(
    (name, i) => `附件${i + 1}：${partnerApplyFileUrl(name)}`,
  )
  let identityRef: string
  try { identityRef = await saveApplicationIdentity(session.userId, realName, idNumber) } catch {
    return NextResponse.json({ error: "资料安全保存失败，请稍后重试" }, { status: 503 })
  }
  const content = [
    "【合伙人免费开通申请】用户申请免费获得推广权益（不购买会员）。",
    "",
    `身份证（脱敏）：${maskIdentityNumber(idNumber)}`,
    `身份资料：${identityRef}`,
    "【申请理由】",
    redactIdentityNumbers(note),
    ...(attachmentLines.length
      ? ["", `【附件 ${attachmentLines.length} 张】`, ...attachmentLines]
      : []),
  ].join("\n")

  try {
    await db.insert(userFeedback).values({
      userId: session.userId,
      category: "other",
      content,
      source: "partner-apply",
      via: "user",
    })
  } catch {
    await deleteApplicationIdentity(identityRef).catch(() => console.error("[partner/apply] orphan identity cleanup required", identityRef))
    return NextResponse.json({ error: "申请保存失败，请稍后重试" }, { status: 500 })
  }

  return NextResponse.json({ ok: true, attachments: savedNames.length })
}
