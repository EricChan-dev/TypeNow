/**
 * 提现出款失败的**归因与处置指引**（纯函数，便于单测）。
 *
 * 背景：后台「提现流水」原来把微信的原始报错整串丢在「失败原因」列里，
 * 运营看到的是
 *   `出款失败：WeChat Pay error 403: {"code":"NOT_ENOUGH","message":"商户运营账户…"}`
 * 这种东西。能看懂的人不用看，看不懂的人看了也不知道下一步做什么 ——
 * 而这列存在的唯一意义就是告诉运营「现在该去干什么」。
 *
 * 所以这里做三件事，输出给后台直接渲染：
 *   ① **是什么问题**（title）：一句中文，不带 JSON；
 *   ② **该怎么办**（action）：具体到商户平台的哪个菜单；
 *   ③ **要不要马上处理**（urgent）：余额 / IP / 权限必须人来做，
 *      限流、超时这类等一等会自己好。
 *
 * 原始报文不丢：后台仍会在 tooltip 里展示 `raw`，方便原样复制给微信客服。
 */

export type WithdrawFailureKind =
  | "balance"
  | "ip"
  | "permission"
  | "scene"
  | "payee"
  | "duplicate"
  | "rate"
  | "signature"
  | "certificate"
  | "unknown_result"
  | "unknown"

export interface WithdrawFailureDiagnosis {
  kind: WithdrawFailureKind
  /** 一句话说清是什么问题（不含 JSON / 错误码） */
  title: string
  /** 下一步动作，具体到菜单或操作 */
  action: string
  /** 从原文抽出的微信错误码（如 NOT_ENOUGH），没有则 null */
  code: string | null
  /** 必须人立刻处理 = true；等一会儿会自愈 = false */
  urgent: boolean
  /** 原始报文，后台用于 tooltip / 复制 */
  raw: string
}

/** 从 `{"code":"NOT_ENOUGH",...}` 或 `error 403: NOT_ENOUGH` 里抽错误码。 */
function extractCode(raw: string): string | null {
  const jsoned = raw.match(/"code"\s*:\s*"([A-Z_]+)"/)
  if (jsoned) return jsoned[1]
  const bare = raw.match(/\b([A-Z][A-Z_]{3,})\b/)
  return bare ? bare[1] : null
}

/**
 * 诊断一条出款失败原因。认不出来时**不编原因**，只如实说"未归类"并给出
 * 兜底动作（查单 / 找微信客服），避免运营被一句错判带偏。
 */
export function diagnoseWithdrawFailure(
  reason: string | null | undefined,
): WithdrawFailureDiagnosis | null {
  const raw = (reason ?? "").trim()
  if (!raw) return null
  const upper = raw.toUpperCase()
  const code = extractCode(raw)

  // ── 支付宝专属：报错形态与微信完全不同，先按支付宝的码识别 ────────────
  if (raw.includes("付款方余额不足") || upper.includes("BALANCE_IS_NOT_ENOUGH")) {
    return {
      kind: "balance",
      title: "支付宝账户余额不足",
      action:
        "登录 B.alipay.com > 资金管理 > 充值（转账扣的是账户「余额」，不是余额宝/银行卡）。充值后在后台点「重新出款」按原单号重试",
      code: code ?? "BALANCE_IS_NOT_ENOUGH",
      urgent: true,
      raw,
    }
  }

  if (/cert[-_]?sn|证书序列号|根证书|INVALID-ALIPAY|MISSING-APP-CERT/i.test(raw)) {
    return {
      kind: "certificate",
      title: "支付宝证书序列号不对（应用/根证书）",
      action:
        "核对 ALIPAY_APP_CERT_SN 与 ALIPAY_ROOT_CERT_SN：SN = md5(证书 issuer 反转去空格 + 十进制序列号)，根证书只取 RSA 签名的那几张。可用 `node scripts/alipay-cert-sn.mjs <证书>` 直接算",
      code: code ?? "isv.invalid-alipay-cert-sn",
      urgent: true,
      raw,
    }
  }

  if (/TRANSFER_SCENE|转账场景|REPORT_INFO/i.test(raw)) {
    return {
      kind: "scene",
      title: "支付宝转账场景未报备 / 报备信息不匹配",
      action:
        "开放平台 > 转账场景里确认场景已生效（佣金发放用「佣金报酬」+ info_type「佣金报酬说明」），填进 ALIPAY_TRANSFER_SCENE_NAME / ALIPAY_TRANSFER_SCENE_REPORT_INFOS 后重启；可用 alipay.fund.trans.scene.query 列出生效场景",
      code: code ?? "TRANSFER_SCENE_REPORT_INFO_ILLEGAL",
      urgent: true,
      raw,
    }
  }

  if (/insufficient-isv-permissions|接口调用权限不足|isv\.insufficient/i.test(raw)) {
    return {
      kind: "permission",
      title: "支付宝产品权限不足（转账/分账未开通）",
      action:
        "开放平台 > 产品中心确认「转账到支付宝账户」已签约生效；未签约时所有转账都会被拒，需走审批或改权益发放",
      code: code ?? "isv.insufficient-isv-permissions",
      urgent: true,
      raw,
    }
  }

  if (/PAYEE|收款方|实名不一致|USER_NOT_MATCH/i.test(raw)) {
    return {
      kind: "payee",
      title: "收款人支付宝账户与实名不符",
      action: "通知用户核对绑定的支付宝账号与实名（必须完全一致），改好后在后台点「重新出款」；钱还在平台账上",
      code: code ?? "PAYEE_NOT_MATCH",
      urgent: false,
      raw,
    }
  }

  // ── 资金侧：最常见，也最容易连夜出问题 ──────────────────────────────
  if (upper.includes("NOT_ENOUGH") || raw.includes("资金不足")) {
    return {
      kind: "balance",
      title: "商户运营账户余额不足",
      action:
        "到微信商户平台给「运营账户」充值（不是结算账户）。充值后点「通过审核」按原单号重试，或等每小时 :07 的兜底任务自动重试",
      code: code ?? "NOT_ENOUGH",
      urgent: true,
      raw,
    }
  }

  if (upper.includes("INVALID_REQUEST") && (upper.includes("IP") || raw.includes("IP地址"))) {
    return {
      kind: "ip",
      title: "调用方 IP 不在微信白名单",
      action:
        "商户平台 > 产品中心 > 商家转账 > 设置接口安全 IP，把服务器出口 IP 加进去；改完点「通过审核」按原单号重试",
      code: code ?? "INVALID_REQUEST",
      urgent: true,
      raw,
    }
  }

  if (upper.includes("NO_AUTH") || upper.includes("权限")) {
    return {
      kind: "permission",
      title: "没有商家转账权限（或该场景未报备）",
      action:
        "商户平台 > 产品中心 > 商家转账，确认产品已开通；再确认 WECHAT_PAY_TRANSFER_SCENE 指向的场景已报备通过",
      code: code ?? "NO_AUTH",
      urgent: true,
      raw,
    }
  }

  if (
    upper.includes("PARAM_ERROR") ||
    raw.includes("转账场景报备信息") ||
    raw.includes("场景")
  ) {
    return {
      kind: "scene",
      title: "转账场景 / 报备信息不匹配",
      action:
        "核对当前场景与报备明细是否成套：1000 用「活动名称+奖励说明」，1005 用「岗位类型+报酬说明」。改配置后重试",
      code: code ?? "PARAM_ERROR",
      urgent: true,
      raw,
    }
  }

  if (upper.includes("USER_ERROR") || upper.includes("PAYEE_ACCOUNT_ABNORMAL")) {
    return {
      kind: "payee",
      title: "收款人微信账户异常（未实名或收款受限）",
      action: "通知用户先在微信完成实名 / 解除收款限制，再点「通过审核」重试；这类单不要驳回，钱还在平台账上",
      code: code ?? "USER_ERROR",
      urgent: false,
      raw,
    }
  }

  if (upper.includes("ALREADY_EXISTS") || upper.includes("ORDER_CLOSED")) {
    return {
      kind: "duplicate",
      title: "该商户单号已存在，不能重复发起",
      action: "先去微信商户平台按商户单号查单，确认结果后再处置。**绝不换号重发**，否则会重复打款",
      code: code ?? "ALREADY_EXISTS",
      urgent: true,
      raw,
    }
  }

  if (
    upper.includes("SYSTEM_ERROR") ||
    upper.includes("超时") ||
    upper.includes("TIMEOUT") ||
    upper.includes("UNKNOWN") || upper.includes("结果未知")
  ) {
    return {
      kind: "unknown_result",
      title: "结果未知（超时 / 5xx / 应答验签失败）",
      action:
        "**不要驳回也不要重发新单**：先去微信商户平台按商户单号查单，确认没出去再处理。钱可能已经到账",
      code: code ?? null,
      urgent: true,
      raw,
    }
  }

  if (upper.includes("FREQUENCY_LIMIT") || upper.includes("RATELIMIT") || upper.includes("429")) {
    return {
      kind: "rate",
      title: "调用频率超限，本次结果不明确",
      action: "不需要人工处理：等下一轮兜底任务用原单号重试即可；连续出现再查是否被脚本刷",
      code: code ?? "FREQUENCY_LIMIT",
      urgent: false,
      raw,
    }
  }

  if (
    upper.includes("SYSTEM_ERROR") ||
    upper.includes("超时") ||
    upper.includes("TIMEOUT") ||
    upper.includes("UNKNOWN") || upper.includes("结果未知")
  ) {
    return {
      kind: "unknown_result",
      title: "结果未知（超时 / 5xx / 应答验签失败）",
      action:
        "**不要驳回也不要重发新单**：先去微信商户平台按商户单号查单，确认没出去再处理。钱可能已经到账",
      code: code ?? null,
      urgent: true,
      raw,
    }
  }

  if (upper.includes("SIGN_ERROR") || upper.includes("验签")) {
    return {
      kind: "signature",
      title: "签名 / 验签失败",
      action: "检查商户私钥、证书序列号与 APIv3 密钥是否与商户平台一致（这类错误通常是配置漂移）",
      code: code ?? "SIGN_ERROR",
      urgent: true,
      raw,
    }
  }

  if (upper.includes("查不到") || upper.includes("NOT_FOUND")) {
    return {
      kind: "unknown",
      title: "微信侧查不到这个转账单",
      action:
        "说明该单可能从未创建成功；30 天内的单可以安全按原单号重试，超过 30 天只能人工核对资金账单",
      code: code ?? "NOT_FOUND",
      urgent: true,
      raw,
    }
  }

  return {
    kind: "unknown",
    title: "未归类的出款失败",
    action: "把原始报文复制给微信支付技术支持；处置前先按商户单号查单，确认钱到底有没有出去",
    code,
    urgent: true,
    raw,
  }
}

/**
 * 子单状态的**人话**（后台「分笔」列用）。
 *
 * 微信的状态机是 ACCEPTED / PROCESSING / TRANSFERING / SUCCESS / FAIL / CANCELLED，
 * 后台没必要让运营记这套词；但也不能把它们混成一档 —— 「失败」可以重试，
 * 「已到账」不能再动。
 */
export function transferStateLabel(state: string | null | undefined): string {
  switch ((state ?? "").toUpperCase()) {
    case "SUCCESS":
      return "已到账"
    case "FAIL":
      return "失败（钱未到账）"
    case "CANCELLED":
      return "已撤销（钱已退回）"
    case "WAIT_USER_CONFIRM":
      return "待用户确认收款"
    case "TRANSFERING":
      return "转账中"
    case "PROCESSING":
      return "锁定资金中"
    case "ACCEPTED":
      return "已受理"
    case "UNKNOWN":
      return "结果未知（需查单）"
    case "":
      return "未发出"
    default:
      return state ?? "未发出"
  }
}
