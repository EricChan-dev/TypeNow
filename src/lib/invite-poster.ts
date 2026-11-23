/**
 * 邀请海报（SVG）的生成逻辑 —— 纯函数，不碰 DOM，Node 里也能跑。
 *
 * 为什么是 SVG 而不是 canvas 手绘：
 *   1. 同一份字符串既能当 `<img>` 预览、又能栅格化成 PNG 保存，**只有一份版式**，
 *      不会出现「预览好看、保存错位」；
 *   2. 纯字符串 → 可以在 Node 里直接断言（见 __tests__/invite-poster.test.ts），
 *      不需要 jsdom / canvas；
 *   3. 二维码用 `qrcode` 的矩阵自己拼 path，不解析它输出的 SVG 文本，少一层脆弱解析。
 *
 * 二维码纠错等级固定 **H（30%）**：中间要盖专属头像，不留出足够的纠错余量时，
 * 头像会直接影响扫码成功率。头像直径取二维码边长的 22%，是 H 等级下仍能稳定
 * 识别、又被普遍采用的占比。
 */
import QRCode from "qrcode"
import { INVITE_REGISTER_DAYS } from "@/lib/invite-rules"

/** 海报版式的唯一事实源（预览比例、栅格化尺寸都从这里取）。 */
export const INVITE_POSTER = {
  width: 750,
  height: 1000,
  /** 二维码边长与左上角坐标 */
  qrSize: 400,
  qrX: 175,
  qrY: 410,
  /** 二维码中心头像直径（qrSize 的 22%，H 纠错等级下安全） */
  avatarSize: 88,
  /** 白卡范围（二维码 + 说明文字都在卡内，卡外是渐变底） */
  cardX: 90,
  cardY: 350,
  cardW: 570,
  cardH: 540,
} as const

/**
 * 邀请海报可用的高清风景背景（public/poster，1080×1440）。
 * canvas 版（推广中心）与 SVG 版（邀请弹窗）共用这一份清单，避免两边漂移。
 */
export const INVITE_POSTER_BACKGROUNDS = [
  "/poster/landscape-1.jpg",
  "/poster/landscape-2.jpg",
  "/poster/landscape-3.jpg",
  "/poster/landscape-4.jpg",
  "/poster/landscape-5.jpg",
] as const

/** 随机取一张背景。调用方应在事件/打开弹窗时取，别在 render 里反复随机。 */
export function pickInvitePosterBackground(): string {
  return INVITE_POSTER_BACKGROUNDS[Math.floor(Math.random() * INVITE_POSTER_BACKGROUNDS.length)]
}

/** 二维码纠错等级。改成 L/M/Q 会让「中间盖头像」开始丢码，别动。 */
export const INVITE_QR_EC = "H" as const

export interface PosterInput {
  /** 邀请链接（二维码内容），例如 https://typenow.cn/ref/AB12CD */
  link: string
  /**
   * 头像地址。内联预览时可以直接给站内路径（`/avatars/cat-1.png`）；
   * **栅格化保存前必须换成 data URL** —— SVG 作为图片加载时取不到外链。
   */
  avatarSrc?: string | null
  /** 邀请人昵称，用于「来自 X 的邀请」 */
  inviterName?: string | null
  /** 邀请码，用于底部胶囊（没有就不画） */
  inviteCode?: string | null
  /** 品牌名，默认从调用方传入（lib/brand 的 BRAND.nameZh） */
  brandName?: string
  /** 品牌图标地址（同上：内联预览可用站内路径，保存前要 data URL） */
  iconSrc?: string | null
  /**
   * 风景背景图地址。内联预览可给站内路径；**保存前必须换成 data URL** ——
   * SVG 作为图片栅格化时同样取不到外链。不给则退回渐变底。
   */
  backgroundSrc?: string | null
}

/** XML 文本转义。昵称来自用户输入，不转义会直接把海报 SVG 弄坏。 */
export function escapeXml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;")
}

/** 昵称过长会顶出画面：按字符截断（中文一字一宽，10 字约 200px）。 */
export function clipName(name: string | null | undefined, max = 10): string {
  if (!name) return ""
  const trimmed = name.trim()
  if (!trimmed) return ""
  return trimmed.length > max ? `${trimmed.slice(0, max)}…` : trimmed
}

/**
 * 二维码的 path 数据（单位=模块，1 个模块画 1×1 方块）。
 *
 * 自己拼而不是让 qrcode 输出整段 SVG，是为了能用 `<g transform>` 精确缩放、
 * 也便于测试断言（H 等级的模块数一定比 L 多）。
 */
export function qrPath(link: string, ec: "L" | "M" | "Q" | "H" = INVITE_QR_EC): {
  d: string
  modules: number
} {
  const qr = QRCode.create(link, { errorCorrectionLevel: ec })
  const size = qr.modules.size
  const data = qr.modules.data
  const parts: string[] = []
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (data[y * size + x]) parts.push(`M${x} ${y}h1v1h-1z`)
    }
  }
  return { d: parts.join(""), modules: size }
}

/** 保存文件名的安全化：只留字母数字与短横线。 */
export function posterFileName(inviteCode: string | null | undefined): string {
  const safe = (inviteCode ?? "").replace(/[^A-Za-z0-9-]/g, "").slice(0, 16)
  return safe ? `maoxueshe-invite-${safe}.png` : "maoxueshe-invite.png"
}

/**
 * 生成海报 SVG。
 *
 * 版式（750×1000）：
 *   渐变底 → 品牌行 → 「来自 X 的邀请」→ 大标题 / 副标题
 *   → 白卡（二维码居中 + 中心头像 + 扫码说明）→ 邀请码胶囊 → 页脚
 */
export function buildInvitePosterSvg(input: PosterInput): string {
  const { width, height, qrSize, qrX, qrY, avatarSize, cardX, cardY, cardW, cardH } = INVITE_POSTER
  const brand = escapeXml(input.brandName ?? "码上英语")
  const name = clipName(input.inviterName)
  const code = input.inviteCode ? escapeXml(input.inviteCode) : ""
  const { d, modules } = qrPath(input.link)

  const cx = qrX + qrSize / 2
  const cy = qrY + qrSize / 2
  const qrScale = qrSize / modules
  const avatarR = avatarSize / 2

  // 头像：给了地址就贴图并裁圆（内联预览可直接用站内路径；保存前调用方负责换成 data URL）；
  // 没给就用渐变圆 + 昵称首字兜底，避免海报中间出现一块空白。
  const avatarHref = input.avatarSrc ? escapeXml(input.avatarSrc) : null
  const hasIcon = !!input.iconSrc
  const initial = escapeXml((name || brand).slice(0, 1))

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="PingFang SC, Hiragino Sans GB, Microsoft YaHei, sans-serif">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#6d5efc"/>
      <stop offset="0.55" stop-color="#3b82f6"/>
      <stop offset="1" stop-color="#22b8cf"/>
    </linearGradient>
    <linearGradient id="av" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#8b5cf6"/>
      <stop offset="1" stop-color="#06b6d4"/>
    </linearGradient>
    <filter id="cardShadow" x="-20%" y="-20%" width="140%" height="140%">
      <feDropShadow dx="0" dy="18" stdDeviation="24" flood-color="#0f172a" flood-opacity="0.28"/>
    </filter>
    <clipPath id="avatarClip"><circle cx="${cx}" cy="${cy}" r="${avatarR}"/></clipPath>
    <clipPath id="iconClip"><rect x="90" y="58" width="56" height="56" rx="15"/></clipPath>
  </defs>

  <rect width="${width}" height="${height}" fill="url(#bg)"/>
${input.backgroundSrc
  ? `<image href="${escapeXml(input.backgroundSrc)}" x="0" y="0" width="${width}" height="${height}" preserveAspectRatio="xMidYMid slice"/>
  <rect width="${width}" height="${height}" fill="#0b1220" opacity="0.45"/>`
  : ""}
  <circle cx="${width - 60}" cy="90" r="170" fill="#ffffff" opacity="0.07"/>
  <circle cx="40" cy="${height - 40}" r="140" fill="#ffffff" opacity="0.06"/>

  ${hasIcon ? `<image href="${escapeXml(input.iconSrc as string)}" x="90" y="58" width="56" height="56" preserveAspectRatio="xMidYMid meet" clip-path="url(#iconClip)"/>` : ""}
  <text x="${hasIcon ? 162 : 90}" y="98" font-size="34" font-weight="700" fill="#ffffff" letter-spacing="1">${brand}</text>

  <text x="90" y="214" font-size="24" fill="#ffffff" opacity="0.82">${name ? `来自 ${escapeXml(name)} 的邀请` : "好友邀请"}</text>
  <text x="90" y="284" font-size="56" font-weight="800" fill="#ffffff">一起来练英语</text>
  <text x="90" y="330" font-size="24" fill="#ffffff" opacity="0.88">注册即得 ${INVITE_REGISTER_DAYS} 天体验会员 · 全站课程完整可用</text>

  <rect x="${cardX}" y="${cardY}" width="${cardW}" height="${cardH}" rx="32" fill="#ffffff" filter="url(#cardShadow)"/>

  <g transform="translate(${qrX} ${qrY}) scale(${qrScale})" fill="#111827" shape-rendering="crispEdges">
    <path d="${d}"/>
  </g>

  <circle cx="${cx}" cy="${cy}" r="${avatarR + 6}" fill="#ffffff"/>
  <circle cx="${cx}" cy="${cy}" r="${avatarR}" fill="url(#av)"/>
  ${
    avatarHref
      ? `<image href="${avatarHref}" x="${cx - avatarR}" y="${cy - avatarR}" width="${avatarSize}" height="${avatarSize}" preserveAspectRatio="xMidYMid slice" clip-path="url(#avatarClip)"/>`
      : `<text x="${cx}" y="${cy + avatarR * 0.36}" font-size="${avatarR * 1.05}" font-weight="700" fill="#ffffff" text-anchor="middle">${initial}</text>`
  }

  <text x="${cx}" y="${cardY + cardH - 34}" font-size="22" fill="#64748b" text-anchor="middle">微信扫码 · 自动绑定邀请</text>

  ${
    code
      ? `<rect x="${cx - 140}" y="906" width="280" height="52" rx="26" fill="#ffffff" opacity="0.16"/>
  <text x="${cx}" y="941" font-size="24" font-weight="600" fill="#ffffff" text-anchor="middle" letter-spacing="1">邀请码 ${code}</text>`
      : ""
  }

  <text x="${cx}" y="986" font-size="18" fill="#ffffff" opacity="0.7" text-anchor="middle">${brand} · 中译英打字练习</text>
</svg>`
}
