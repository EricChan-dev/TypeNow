/**
 * 素材库（外链登记）的校验规则。
 *
 * 抽成纯函数的原因：这些规则要能单测，而且接口层（POST/PATCH）与后台页面
 * 用的是同一套口径 —— 复制一份就会变成「前端放过、后端拒绝」或者反过来。
 *
 * 这里只做**格式与长度**校验，不判断链接是否真的可访问：外链可能需要在登录态
 * 下才能打开（B 站、公众号素材库），后台去探测反而会把一次保存变成一次超时。
 */

export const MEDIA_KINDS = ["image", "video"] as const
export type MediaKind = (typeof MEDIA_KINDS)[number]

export const MEDIA_KIND_LABELS: Record<MediaKind, string> = {
  image: "图片",
  video: "视频",
}

export const MEDIA_URL_MAX = 1024
export const MEDIA_TITLE_MAX = 128
export const MEDIA_NOTE_MAX = 500

export function isMediaKind(value: unknown): value is MediaKind {
  return typeof value === "string" && (MEDIA_KINDS as readonly string[]).includes(value)
}

/**
 * 规范化访问地址。
 *
 * 只接受 http/https：`javascript:` 会被写进 <img src> / <a href>，等于给自己开
 * 一个存储型 XSS 的口子；`data:` 上限是 1024 字符，塞不下有意义的图片，却能把
 * 数据库撑成二进制垃圾场；`file:` 在浏览器里没有意义。
 */
export function normalizeMediaUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null
  const trimmed = raw.trim()
  if (!trimmed || trimmed.length > MEDIA_URL_MAX) return null

  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return null
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null
  if (!parsed.hostname) return null
  // 空白字符会被浏览器裁掉，但存进去会让「复制出来的链接」打不开
  return /\s/.test(trimmed) ? null : trimmed
}

export function normalizeMediaText(raw: unknown, max: number): string | null {
  if (typeof raw !== "string") return null
  const trimmed = raw.trim()
  if (!trimmed || trimmed.length > max) return null
  return trimmed
}

export type MediaLinkInput = {
  kind: MediaKind
  url: string
  title: string
  note: string | null
  sortOrder: number
}

export type MediaLinkValidation =
  | { ok: true; value: MediaLinkInput }
  | { ok: false; error: string }

/**
 * 校验一次新建/修改的入参。
 *
 * @param partial PATCH 用：只校验传了的字段，没传的保持原值。
 */
export function validateMediaLinkInput(body: unknown, partial = false): MediaLinkValidation {
  if (!body || typeof body !== "object") return { ok: false, error: "请求体格式不正确" }
  const raw = body as Record<string, unknown>

  const has = (k: string) => Object.prototype.hasOwnProperty.call(raw, k)
  const needsAll = !partial

  const kindRaw = raw.kind
  if (needsAll || has("kind")) {
    if (!isMediaKind(kindRaw)) return { ok: false, error: "类型只能是图片或视频" }
  }

  const urlRaw = raw.url
  let url: string | null = null
  if (needsAll || has("url")) {
    url = normalizeMediaUrl(urlRaw)
    if (!url) return { ok: false, error: "链接必须是 http(s) 地址，且不超过 1024 字符" }
  }

  let title: string | null = null
  if (needsAll || has("title")) {
    title = normalizeMediaText(raw.title, MEDIA_TITLE_MAX)
    if (!title) return { ok: false, error: `名称必填，且不超过 ${MEDIA_TITLE_MAX} 字` }
  }

  let note: string | null | undefined
  if (has("note")) {
    if (raw.note === null || raw.note === "") {
      note = null
    } else {
      note = normalizeMediaText(raw.note, MEDIA_NOTE_MAX)
      if (note === null) return { ok: false, error: `备注不超过 ${MEDIA_NOTE_MAX} 字` }
    }
  }

  let sortOrder: number | undefined
  if (has("sortOrder")) {
    const n = Number(raw.sortOrder)
    if (!Number.isFinite(n) || !Number.isInteger(n) || n < -9999 || n > 9999) {
      return { ok: false, error: "排序值必须是 -9999 到 9999 的整数" }
    }
    sortOrder = n
  }

  // partial 时调用方只取自己关心的字段，所以这里用断言而不是拼装默认值；
  // 全量模式下三个必填项在上面已经保证非空。
  return {
    ok: true,
    value: {
      kind: kindRaw as MediaKind,
      url: url as string,
      title: title as string,
      note: note as string | null | undefined as string | null,
      sortOrder: sortOrder as number,
    },
  }
}
