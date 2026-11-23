/**
 * 收款支付宝绑定的入参校验。
 *
 * 2026-11 生产事故：用户填邮箱绑定时 `POST /api/partner/alipay` 回 400。
 * 原因是账号正则写成了 `/^[^\s@]{3,100}$/` —— 字符类里把 `@` 也排除了，
 * 于是输入框 placeholder 明写着「name@example.com」、后端一律判非法。
 * 校验只该拦「明显无效」，不该拦「合法但形状多样」：
 * 手机号、邮箱、支付宝登录名都是合法账号，实名也可能是带 `·` 的少数民族
 * 名字或英文名。宁可放过一个可疑值（绑定失败时支付宝侧会报错、账也打不出去），
 * 也不能把正常用户挡在门外。
 */

export type AlipayBindField = "account" | "realName"

export type AlipayBindValidation =
  | { ok: true; account: string; realName: string }
  | { ok: false; field: AlipayBindField; error: string }

const MAX_ACCOUNT = 100
const MAX_NAME = 40

/** 中文、英文字母、间隔号（·/•）、单个内部空格。数字与其它符号一律不收。 */
const REAL_NAME_RE = /^[\u4e00-\u9fa5A-Za-z·• ]+$/

export function validateAlipayBind(accountRaw: string, realNameRaw: string): AlipayBindValidation {
  const account = (accountRaw ?? "").trim()
  const realName = (realNameRaw ?? "").trim()

  if (account.length < 3 || account.length > MAX_ACCOUNT) {
    return { ok: false, field: "account", error: "支付宝账号请填手机号或邮箱（3–100 位）" }
  }
  if (/\s/.test(account)) {
    return { ok: false, field: "account", error: "支付宝账号不能包含空格" }
  }
  // 手机号 13800138000 / 邮箱 name@example.com / 登录名 abc.def 都含字母或数字；
  // 纯符号（"***"、"..."）必错，直接拦。
  if (!/[A-Za-z0-9]/.test(account)) {
    return { ok: false, field: "account", error: "支付宝账号请填手机号或邮箱" }
  }

  if (realName.length < 2 || realName.length > MAX_NAME) {
    return { ok: false, field: "realName", error: "真实姓名请填 2–40 个字，必须与支付宝实名一致" }
  }
  if (!REAL_NAME_RE.test(realName)) {
    return {
      ok: false,
      field: "realName",
      error: "真实姓名只填中文或字母，必须与支付宝实名完全一致",
    }
  }

  return { ok: true, account, realName }
}
