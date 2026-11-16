/**
 * 仅供 miaoxueshe.cn 联调使用的固定短信测试账号。
 *
 * 该账号故意不对 typenow.cn 开放，避免新主体的测试入口污染旧主体。
 * 上线前可通过 MIAOXUESHE_TEST_ACCOUNT_ENABLED=false 关闭；默认关闭，
 * 需要在新站部署环境显式开启。
 */
// 这个号码本身不符合 /^1[3-9]\d{9}$/（第二位是 2），所以 send-sms 与 verify-code 的
// 参数校验里都留了 `|| isTestAccount` 的口子，SmsSlider 的前端校验同样放行；
// 否则联调请求根本走不到业务逻辑。真实号码必须照旧过正则。
export const TEST_ACCOUNT_PHONE = "12345678910"
export const TEST_ACCOUNT_CODE = "123456"

/** 是否为联调测试号（纯字符串判断，不读环境变量，客户端也可用）。 */
export function isTestAccountPhone(phone: string) {
  return phone.trim() === TEST_ACCOUNT_PHONE
}

export function isMiaoxuesheTestAccount(request: Request, phone: string, code?: string) {
  if (process.env.MIAOXUESHE_TEST_ACCOUNT_ENABLED !== "true") return false
  if (phone !== TEST_ACCOUNT_PHONE) return false
  if (code !== undefined && code !== TEST_ACCOUNT_CODE) return false

  const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim()
  const host = (forwardedHost || request.headers.get("host") || "")
    .split(":")[0]
    .toLowerCase()
  return host === "miaoxueshe.cn" || host === "www.miaoxueshe.cn"
}
