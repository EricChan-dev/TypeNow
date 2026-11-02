/**
 * 「免费开通推广权益」申请材料的落盘与读取。
 *
 * ── 为什么存在这个模块 ──────────────────────────────────────────────────────
 *
 * 2026-11-02 起申请不再是一键提交：申请人要说明推广意愿与推广能力，并可以
 * 附上社群/账号/作品截图供人工审核（用户原话「包括但不限于文字和图片」）。
 *
 * ── 为什么存在 `.private-uploads/` 而不是 `public/uploads/` ────────────────
 *
 * 课程封面那类素材写在 `public/uploads/covers/`（见 api/admin/upload/image）：
 * 它们本来就是公开资源，内容寻址 + 静态服务是最省事的做法。
 *
 * 但**用户上传的申请材料不是公开资源**：里面可能有他的社群截图、账号后台、
 * 聊天记录。放进 public 就等于"URL 猜不到但谁拿到都能看"，一旦被转发出去
 * 我们没有任何补救手段。所以这里落在仓库根目录的 `.private-uploads/`
 * （`/public/` 之外，静态服务不会暴露），读取必须经过
 * `GET /api/admin/partner-apply-file/[name]`，那道 API 有 `requireAdmin`。
 *
 * 文件名 = 内容 sha256 + 扩展名：
 *   · 同一张图重复提交天然去重（同一推广员反复申请不会占多份磁盘）；
 *   · 名字里没有原始文件名，不会把「我的身份证.jpg」这类信息带进磁盘路径；
 *   · 天然满足下面的白名单校验（读取侧只接受这个形状，杜绝路径穿越）。
 *
 * ⚠️ 已知缺口：不做生命周期清理。申请被审核完、或用户注销后，文件仍留在
 * `.private-uploads/` 里。真要做需要加一个定时任务按 `user_feedback` 的
 * 处理状态扫，或用对象存储的生命周期规则。当前量级（人工审核、低频）先记着。
 */

import { createHash } from "crypto"
import { mkdir, readFile, writeFile } from "fs/promises"
import path from "path"

/** 单张图片上限。比课程封面的 1MB 宽一点：手机截图原图常在 1~2MB。 */
export const PARTNER_APPLY_IMAGE_MAX_BYTES = 2 * 1024 * 1024

/** 一次最多附几张。审核是人工看的，多了没人看得完，也容易被当图床。 */
export const PARTNER_APPLY_IMAGE_MAX_COUNT = 3

/** 文字说明的上下限：太短说明不了"推广意愿/能力"，太长后台看不完。 */
export const PARTNER_APPLY_NOTE_MIN = 10
export const PARTNER_APPLY_NOTE_MAX = 2000

/** 读取侧的**唯一**合法文件名形状（内容哈希 + 白名单扩展名）。 */
export const PARTNER_APPLY_FILE_NAME_RE = /^[a-f0-9]{64}\.(jpg|png|webp|gif)$/

const EXT_BY_MIME: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
}

export function partnerApplyExtFor(mime: string): string | null {
  return EXT_BY_MIME[mime] ?? null
}

/** 落盘目录。用 `process.cwd()`：与 public/uploads 同一套定位方式，部署后仍指向应用根。 */
export function partnerApplyDir(): string {
  return path.join(process.cwd(), ".private-uploads", "partner-apply")
}

/**
 * 保存一张申请截图，返回**文件名**（不含路径）。
 *
 * 调用方负责在此之前的格式/大小校验（本函数只认 buffer 与已嗅探出的 mime）。
 */
export async function savePartnerApplyImage(buffer: Buffer, mime: string): Promise<string> {
  const ext = partnerApplyExtFor(mime)
  if (!ext) throw new Error(`不支持的图片类型: ${mime}`)

  const hash = createHash("sha256").update(buffer).digest("hex")
  const name = `${hash}.${ext}`

  const dir = partnerApplyDir()
  await mkdir(dir, { recursive: true })
  await writeFile(path.join(dir, name), buffer)
  return name
}

/**
 * 读取一张申请截图。文件名不合法或文件不存在一律返回 null（由路由转 404）。
 *
 * 双保险：先用正则卡死形状，再用 `path.basename` 兜一层 —— 即使将来正则被
 * 改松，`../` 也不可能越过目录。
 */
export async function readPartnerApplyImage(name: string): Promise<Buffer | null> {
  if (!PARTNER_APPLY_FILE_NAME_RE.test(name)) return null
  if (path.basename(name) !== name) return null
  try {
    return await readFile(path.join(partnerApplyDir(), name))
  } catch {
    return null
  }
}

/** 审核员查看图片的地址（admin 鉴权）。写进 `user_feedback.content` 供后台点击。 */
export function partnerApplyFileUrl(name: string): string {
  return `/api/admin/partner-apply-file/${name}`
}

/** 反向解析：从 URL 取出文件名。后台渲染链接时用不到，留给将来的清理任务。 */
export function partnerApplyNameFromUrl(url: string): string | null {
  const m = /\/api\/admin\/partner-apply-file\/([a-f0-9]{64}\.(?:jpg|png|webp|gif))$/.exec(url)
  return m ? m[1] : null
}
