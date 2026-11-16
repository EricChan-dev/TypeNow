/**
 * 仅供 miaoxueshe.cn 联调使用的固定短信测试账号。
 *
 * 该账号故意不对 typenow.cn 开放，避免新主体的测试入口污染旧主体。
 * 上线前可通过 MIAOXUESHE_TEST_ACCOUNT_ENABLED=false 关闭；默认关闭，
 * 需要在新站部署环境显式开启。
 */
// 必须能过 send-sms 的 /^1[3-9]\d{9}$/：第二位是 2 的号码（如 12345678910）会被
// 参数校验直接打回 400，联调路径根本走不到。13000000000 是常见占位号，第二位 3 合法。
export const TEST_ACCOUNT_PHONE = "13000000000"
export const TEST_ACCOUNT_CODE = "123456"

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
