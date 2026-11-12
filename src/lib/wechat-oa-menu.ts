/**
 * 微信公众号自定义菜单的**唯一事实源**。
 *
 * ── 为什么放在代码里 ─────────────────────────────────────────────────────────
 * 在此之前菜单只存在于「公众号后台点出来的那一次」，没人说得清线上是哪一版，
 * 改动也没有评审和回滚记录。放进仓库后，改菜单就是一次可 diff、可 review、
 * 可回滚的提交；推送动作交给 `scripts/wechat-oa-menu.ts`（--push / --get）。
 *
 * ── 结构 ─────────────────────────────────────────────────────────────────────
 * 三项照搬对标产品「哇学社」的菜单：官网登录 / 我要合伙 / 联系客服。
 * 有一处刻意不同：
 *   · 对方「联系客服」是跳网页（菜单项后面挂的是链接图标），我们改成点击后
 *     直接**回复客服说明**。原因是站内唯一稳定的联系通道就是公众号本身
 *     （见 components/auth/ContactModal.tsx 顶部注释：手上只有公众号二维码），
 *     把已经站在公众号里的人再跳去一个网页，等于多绕一步。
 *
 * 菜单名称的硬限制：微信按 **UTF-8 字节**算 16 字节，中文一个字 3 字节，
 * 所以一级菜单中文最多 5 个字。validateOAMenu() 会在推送前把这类问题挡住，
 * 而不是等微信回一个 40033 让人猜。
 */

import { SITE_URL } from "@/lib/site"

/**
 * 站点线上域名。菜单链接必须指向生产环境，不能用相对路径。
 * 跟随 NEXT_PUBLIC_SITE_URL（见 src/lib/site.ts）—— 换域名时菜单链接跟着换，
 * 但公众号后台的「网页授权域名」仍要人工加一次，那是平台侧配置。
 */
export const WECHAT_OA_ORIGIN = SITE_URL

export type OAMenuButtonType = "view" | "click"

export interface OAMenuButton {
  /** view = 跳网页；click = 点击后由我们的事件路由回复消息。 */
  type: OAMenuButtonType
  /** 菜单标题，≤16 字节（中文最多 5 个字）。 */
  name: string
  /** type=view 时必填，必须是 https 链接。 */
  url?: string
  /** type=click 时必填，会作为 CLICK 事件的 EventKey 回到事件路由。 */
  key?: string
}

export interface OAMenu {
  button: OAMenuButton[]
}

/**
 * 点击菜单的 key。
 *
 * 与应用内的其它常量一样，**不要在事件路由里再写一遍字面量**：
 * 一旦 key 改了而路由没跟着改，表现是「点菜单毫无反应」，
 * 而这类静默失败在公众号里没有任何报错可看。
 */
export const OA_MENU_KEYS = {
  PARTNER: "PARTNER",
  CONTACT: "CONTACT",
} as const

export type OAMenuKey = (typeof OA_MENU_KEYS)[keyof typeof OA_MENU_KEYS]

/** 生成要推给微信的菜单结构。origin 只在测试/预发时覆盖。 */
export function buildOAMenu(origin: string = WECHAT_OA_ORIGIN): OAMenu {
  return {
    button: [
      { type: "view", name: "官网登录", url: `${origin}/login` },
      { type: "click", name: "我要合伙", key: OA_MENU_KEYS.PARTNER },
      { type: "click", name: "联系客服", key: OA_MENU_KEYS.CONTACT },
    ],
  }
}

/** UTF-8 字节数（微信的长度限制都按字节算，不是字符数）。 */
function utf8Bytes(value: string): number {
  return new TextEncoder().encode(value).length
}

/**
 * 推送前自检，返回**全部**问题而不是遇到第一个就停 ——
 * 一次把菜单改对，比「修一个推一次」省事，也少几次线上变更。
 */
export function validateOAMenu(menu: OAMenu): string[] {
  const errors: string[] = []
  const buttons = Array.isArray(menu.button) ? menu.button : []

  if (buttons.length < 1 || buttons.length > 3) {
    errors.push(`一级菜单必须是 1–3 个，当前 ${buttons.length} 个`)
  }

  const names = new Set<string>()
  const keys = new Set<string>()

  buttons.forEach((button, index) => {
    const where = `第 ${index + 1} 个菜单`

    if (!button.name) {
      errors.push(`${where}：缺少标题`)
    } else {
      if (utf8Bytes(button.name) > 16) {
        errors.push(
          `${where}：标题「${button.name}」超过 16 字节（中文最多 5 个字）`
        )
      }
      if (names.has(button.name)) {
        errors.push(`${where}：标题「${button.name}」与其他菜单重复`)
      }
      names.add(button.name)
    }

    if (button.type === "view") {
      if (!button.url) {
        errors.push(`${where}：view 类型必须给 url`)
      } else if (!/^https:\/\//i.test(button.url)) {
        // 微信在 http 下会静默降级/被拦，直接要求 https，别给自己埋坑
        errors.push(`${where}：url 必须是 https 链接（当前 ${button.url}）`)
      }
    } else if (button.type === "click") {
      if (!button.key) {
        errors.push(`${where}：click 类型必须给 key`)
      } else {
        if (utf8Bytes(button.key) > 128) {
          errors.push(`${where}：key 超过 128 字节`)
        }
        if (keys.has(button.key)) {
          errors.push(`${where}：key「${button.key}」与其他菜单重复`)
        }
        keys.add(button.key)
      }
    } else {
      errors.push(`${where}：不支持的菜单类型 ${String(button.type)}`)
    }
  })

  return errors
}
