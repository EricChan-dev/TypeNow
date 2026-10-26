/**
 * 公众号自动回复文案的**唯一事实源**。
 *
 * ── 为什么要单独抽出来 ───────────────────────────────────────────────────────
 * 事件路由（app/api/wechat/oa/event/route.ts）里曾经散着七八段中文字符串，
 * 其中「退订成功」这类回执是隐私政策里写明过的承诺。文案和逻辑混在一起，
 * 改一句话要读一遍路由，也没法单测。抽出来后：
 *   · 文案可以单测（见 src/__tests__/wechat-oa-reply.test.ts）；
 *   · 菜单点击、关键词、关注欢迎语共用同一份，不会出现「三处欢迎语各不相同」。
 *
 * ── 欢迎语为什么长这样 ───────────────────────────────────────────────────────
 * 结构照搬对标产品「哇学社」的关注回复：一句感谢 → 这个公众号能干什么 →
 * 一个蓝色的「点这里开始学习」。刻意保持短：关注是转化最高的一个触点，
 * 多一段话就多一次划走。
 *
 * 注意：消息文本里的 `<a href>` 是微信文本消息支持的写法（不是 HTML），
 * 只在公众号客户端里会渲染成蓝色可点链接。
 */

import { BRAND, brandLockupWithEn } from "@/lib/brand"
import { OA_MENU_KEYS, WECHAT_OA_ORIGIN } from "@/lib/wechat-oa-menu"

const LEARN_URL = `${WECHAT_OA_ORIGIN}/login`
/** 登录后回到合伙人页；LoginForm 认 ?next= 并做了站内校验。 */
const PARTNER_URL = `${WECHAT_OA_ORIGIN}/login?next=/home/partner`
/**
 * 扫码后直达站内首页。
 *
 * 与 LEARN_URL 的区别：那条是给「还没登录的人」的入口（/login 探测到已有会话
 * 会自己跳 /home，见 app/login/page.tsx:74）。而扫码登录的回执发出时，用户
 * 在浏览器里**已经建好会话**了，再绕一次 /login 等于让他多等一次跳转。
 */
const HOME_URL = `${WECHAT_OA_ORIGIN}/home`

/**
 * 关注欢迎语。
 *
 * 与对标产品逐行对齐（包括空行位置）—— 空行不是排版偏好，而是让
 * 「感谢」「说明」「行动」三段在手机窄屏上自然分组，挤成一段会变成一坨字。
 */
export function buildWelcomeReply(): string {
  return [
    "👋 感谢关注！",
    "",
    "这是你的学习配套公众号",
    "可接收学习提醒，后续产品更新第一时间知晓，随时快速打开你的学习路径",
    "",
    `👉 <a href="${LEARN_URL}">点这里开始学习</a>`,
  ].join("\n")
}

/** 「开始学习」类关键词 / 通用入口。 */
export function buildLearnReply(): string {
  return [
    "🔤 开始学习",
    "",
    `👉 <a href="${LEARN_URL}">打开${BRAND.lockup}，继续你的学习</a>`,
  ].join("\n")
}

/** 菜单「我要合伙」与相关关键词共用。 */
export function buildPartnerReply(): string {
  return [
    "🤝 我要合伙",
    "",
    "邀请好友注册并开通会员，可获得佣金分成，支持提现。",
    "",
    `👉 <a href="${PARTNER_URL}">了解合伙人计划并申请</a>`,
  ].join("\n")
}

/**
 * 菜单「联系客服」与「客服」关键词共用。
 *
 * 不给链接：站内唯一稳定的联系通道就是公众号本身（见
 * components/auth/ContactModal.tsx 顶部注释），再跳网页等于让用户绕路。
 * 明确写「附注册手机号」是因为注销、支付类问题在后台只能靠手机号定位账号。
 */
export function buildContactReply(): string {
  return [
    "💬 联系客服",
    "",
    "遇到登录、支付或学习问题，直接在本公众号发消息即可，我们会在工作时间尽快回复。",
    "",
    "涉及账号注销、会员权益的问题，请一并告知注册手机号，方便核对。",
  ].join("\n")
}

// ─── 服务通知开关的回执（隐私政策 §2.1 / 用户协议 §9 的承诺）─────────────────

export function buildOptOutReply(): string {
  return [
    "已为你关闭服务通知。会员到期、学习提醒等消息不会再发送。",
    "账号与会员权益不受影响；如需重新开启，可在「设置 → 消息通知」里打开，或回复「订阅」。",
  ].join("\n")
}

export function buildOptInReply(): string {
  return [
    "已为你重新开启服务通知。你会收到会员到期与学习提醒（不含促销内容）。",
    "如需关闭，可在「设置 → 消息通知」里操作，或回复「退订」。",
  ].join("\n")
}

// ─── 扫码登录链路的回执 ───────────────────────────────────────────────────────

export function buildSceneReturningReply(name: string): string {
  // 原来这句到「继续你的英语学习之旅吧～」就结束了，**没有任何链接** ——
  // 用户收到一条叫他去学习的消息，却没有任何地方可点，只能自己退出公众号
  // 再去找网站。对回访用户（最有可能留下来的人）来说这是白扔的一次触达。
  return (
    `👋 欢迎回来，${name}！\n\n` +
    `已成功登录 ${BRAND.nameZh}，继续你的英语学习之旅吧～\n\n` +
    `👉 <a href="${HOME_URL}">点这里进入${BRAND.nameZh}</a>`
  )
}

export function buildSceneNewUserReply(name: string): string {
  // 末尾原本是「已自动登录，快去网站开始学习吧！」—— 一句**没有链接**的行动号召。
  // 用户此刻正在公众号里，让他「快去网站」等于要求他自己想起域名。
  // 扫码登录那一步已经在浏览器建好会话，所以这里直接给 /home，不再绕 /login。
  return (
    `🎉 ${name}，欢迎关注 ${brandLockupWithEn()}！\n\n` +
    "🔤 AI 驱动中译英打字练习\n" +
    "📚 丰富课程 + 智能复习\n" +
    "🎯 碎片时间，轻松提升\n\n" +
    `👉 <a href="${HOME_URL}">点这里开始学习</a>`
  )
}

// ─── 菜单点击 / 文本关键词 ────────────────────────────────────────────────────

/**
 * 菜单点击（CLICK 事件）的回复。
 *
 * 返回 null 表示「这个 key 没有对应文案」—— 调用方**必须**静默处理，
 * 不要回一句兜底话术：菜单如果被改坏了，用户收到「暂不支持」只会更困惑。
 */
export function buildClickReply(key: string): string | null {
  switch (key) {
    case OA_MENU_KEYS.PARTNER:
      return buildPartnerReply()
    case OA_MENU_KEYS.CONTACT:
      return buildContactReply()
    default:
      return null
  }
}

/**
 * 文本指令归一化：去掉空白与首尾标点，再小写英文比较。
 *
 * 中文里「不想退订」「怎么退订」都含「退订」，所以匹配一律走**精确相等**，
 * 不能 includes（见事件路由里 OPT_OUT_COMMANDS 的注释）。
 */
export function normalizeOACommand(raw: string): string {
  return raw
    .replace(/\s+/g, "")
    .replace(/^[，。！？、,.!?]+|[，。！？、,.!?]+$/g, "")
}

/**
 * 关键词 → 回复。
 *
 * 只认下面的完整词，其余文本一律不回复 —— 这个公众号不是客服机器人，
 * 对任意消息回话会让人以为有人工在 7×24 值守，反而拉高预期。
 * 「退订 / 订阅」不在这里：它们要改数据库状态，由事件路由单独处理。
 */
const KEYWORD_REPLIES: Record<string, () => string> = {
  客服: buildContactReply,
  联系客服: buildContactReply,
  人工: buildContactReply,
  合伙: buildPartnerReply,
  合伙人: buildPartnerReply,
  分销: buildPartnerReply,
  推广: buildPartnerReply,
  佣金: buildPartnerReply,
  学习: buildLearnReply,
  开始学习: buildLearnReply,
  官网: buildLearnReply,
}

export function buildKeywordReply(raw: string): string | null {
  const command = normalizeOACommand(raw)
  if (!command) return null
  return KEYWORD_REPLIES[command]?.() ?? null
}
