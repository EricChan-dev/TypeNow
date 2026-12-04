/** Explicit deployment selection; a typo must never fall back to legacy. */
export function resolveOASubject(value: string | undefined): "legacy" | "new" | "invalid" {
  const subject = value?.trim()
  if (!subject || subject === "legacy") return "legacy"
  return subject === "new" ? "new" : "invalid"
}

/**
 * 按用户实际访问的域名/origin 自动判定公众号主体：
 *   - `miaoxueshe.cn` / `www.miaoxueshe.cn` → `"new"`（新主体·妙学社）
 *   - `typenow.cn` / `www.typenow.cn`       → `"legacy"`（旧主体·TypeNow）
 *   - 缺失 / localhost / 其他                → 回落环境变量 `WECHAT_OA_SUBJECT`
 */
export function resolveOASubjectForOrigin(
  originOrHost?: string | null,
  envFallback: string | undefined = process.env.WECHAT_OA_SUBJECT,
): "legacy" | "new" | "invalid" {
  const raw = originOrHost?.trim().toLowerCase()
  if (raw) {
    let host = raw
    try {
      if (raw.startsWith("http://") || raw.startsWith("https://")) {
        host = new URL(raw).hostname.toLowerCase()
      } else {
        host = raw.split("/")[0]?.split(":")[0] ?? raw
      }
    } catch {
      host = raw.split(":")[0] ?? raw
    }
    if (host === "miaoxueshe.cn" || host === "www.miaoxueshe.cn") return "new"
    if (host === "typenow.cn" || host === "www.typenow.cn") return "legacy"
  }
  return resolveOASubject(envFallback)
}

/**
 * 新主体（妙学社）公众号模板 ID。
 *
 * 2026-11-17 在新主体公众号上直接跑过
 * `cgi-bin/template/get_all_private_template`，下面是接口原样返回的 ID。
 * 注意「账号登录成功通知」以 `mAeho8iz7Y-` 开头 —— 手工复制时漏掉 `Y`
 * 会得到一个不存在的 ID，发送报 40037 且只在日志里留一行，很难发现。
 */
export const NEW_OA_TEMPLATE_IDS = {
  paymentSuccess: "8-u37r4G_Qv43yQlw8N933g26G5PpYcekKkJBLX9zcs",
  withdrawPaid: "iT21V6wyQQLmlOq46I8Z8UnaypWUcC5UexTVyUvcYb4",
  withdrawFailed: "kBygITU0oQIFuKxVJ5fZyGX8m2l-Zr1o0afD7r95n5E",
  withdrawSubmitted: "0BqZN4bsteWcs-oG60Ra5lXNdgK9rn7rpvOC_26Xj80",
  orderCompleted: "3smq2luRUpJYz9G_OIqKvwA5jT5ZjEFO8Ew9yqZaNf8",
  loginSuccess: "mAeho8iz7Y-hdc_l_s1wL8yd2bhQX9EEDzpd3HZ2Ak8",
  refund: "hAbn-3ox-qu_G7wlsURk3qv2YWx3VNChAqgPcV3srag",
} as const

/**
 * 新主体模板的**真实字段键**（顺序即模板正文顺序，注释是公众号后台的字段名）。
 *
 * 这是**两套主体不能互相借键名**的证据：同一个「支付成功」，旧主体是
 * `time6/amount9/thing13`，新主体是 `amount4/phrase5/time6`。照旧模板拼载荷
 * 会被微信整条拒绝（40037），而失败又被吞成一行 warn，线上看起来只是"没收到"。
 *
 * 只为**当前真正接线**的事件维护；其余模板（refund / orderCompleted /
 * loginSuccess / withdrawSubmitted）字段已核对并记录在
 * `docs/oa-templates-miaoxueshe.md`，等对应业务事件落地时再往这里加。
 */
export const NEW_OA_TEMPLATE_FIELDS = {
  paymentSuccess: ["character_string2", "thing3", "amount4", "phrase5", "time6"],
  withdrawPaid: ["amount1", "thing2", "time3"],
  withdrawFailed: ["time2", "amount4", "character_string5"],
  withdrawSubmitted: ["amount1", "time2", "character_string3"],
  refund: ["thing2", "time4", "amount7", "character_string8"],
} as const satisfies Partial<Record<keyof typeof NEW_OA_TEMPLATE_IDS, readonly string[]>>
