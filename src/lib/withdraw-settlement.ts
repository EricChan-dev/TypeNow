/**
 * 提现到账口径（2026-11 业务确认）。
 *
 * 资金流：用户用微信支付 / 支付宝支付会员费 → 款项进入公司的**对公账户**；
 * 推广佣金从对公账户出款到推广员微信零钱。对公账户每个自然日的出款窗口
 * 截止到 **23:00**（Asia/Shanghai）：
 *
 *   · 23:00 之前提交的提现 → 次日批次审核出款
 *   · 23:00 之后提交的提现 → 后日批次审核出款
 *
 * 两个不能省的口径：
 *   1. 这是**平台出款时间**，最终到账还要收款方确认（微信「商家转账」要求
 *      收款人点确认），所以文案一律带「以微信收款确认为准」，绝不承诺实时到账。
 *   2. 日期一律按上海时区算。用 `new Date().getHours()` 在非 +08:00 的浏览器
 *      上会按本地时区算，用户在境外或系统时区不是中国时会看到错的「今日/明日」。
 *
 * 纯函数、无服务端依赖，客户端与服务端共用同一份判断（历史上提现文案与真实
 * 出款时间对不上，就是因为两边各写了一套）。
 */

import { shiftShanghaiDate, toShanghaiDateStr } from "@/lib/practice-stats"

/**
 * 当日出款截止小时（上海时间）。17 点整算「已过」，按次日到账展示。
 *
 * 2026-11-19 业务确认：改为 17:00。原先是 23:00 —— 22 点提交的单子对公账户
 * 当天根本走不完流程，却写着「次日到账」，用户第二天来问客服。
 */
export const WITHDRAW_CUTOFF_HOUR = 17

/** 给用户看的截止时间文案。 */
export const WITHDRAW_CUTOFF_LABEL = "17:00"

/** 收款时限说明的后缀，所有口径都要带上。 */
export const WITHDRAW_CONFIRM_NOTE = "以微信收款确认为准"

/**
 * 支付宝通道的到账口径（2026-11-19）。
 *
 * 微信「商家转账」是**收款方点确认**才到账，所以微信那边一律写「以微信收款确认为准」；
 * 支付宝是直接转账到账户，没有确认这一步。两边的差别只在这一个后缀上，
 * 但漏掉就会让我在支付宝模式下读到「以微信收款确认为准」——用户会以为钱去了微信。
 */
export const WITHDRAW_ALIPAY_ARRIVAL_NOTE = "支付宝转账即时入账"

export type PayoutChannel = "wechat" | "alipay"

/** 按通道给出「多久到账」的后缀。默认微信，保持历史调用方行为不变。 */
export function withdrawConfirmNote(provider: PayoutChannel = "wechat"): string {
  return provider === "alipay" ? WITHDRAW_ALIPAY_ARRIVAL_NOTE : WITHDRAW_CONFIRM_NOTE
}

/** 按上海时间计算实际出款批次日期：T 日申请在截止前进入 T+1，截止后进入 T+2。 */
export function withdrawBatchDate(
  now: Date = new Date(),
  cutoffHour: number = WITHDRAW_CUTOFF_HOUR,
): string {
  const today = toShanghaiDateStr(now)
  const safeCutoff = Number.isInteger(cutoffHour) && cutoffHour >= 0 && cutoffHour <= 23
    ? cutoffHour
    : WITHDRAW_CUTOFF_HOUR
  return shiftShanghaiDate(today, shanghaiHour(now) < safeCutoff ? 1 : 2)
}

export interface WithdrawEta {
  /** 当前时刻是否落在当日出款窗口内 */
  beforeCutoff: boolean
  /** 短标签：「明日到账」/「后日到账」 */
  label: string
  /** 预计到账日（Asia/Shanghai 的 YYYY-MM-DD） */
  etaDate: string
  /** 完整一句，直接可渲染 */
  detail: string
}

/** 取 Asia/Shanghai 的小时（0-23）。避免依赖运行环境的本地时区。 */
export function shanghaiHour(d: Date = new Date()): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Shanghai",
    hour: "2-digit",
    hourCycle: "h23",
  }).formatToParts(d)
  const hour = parts.find((p) => p.type === "hour")?.value
  const n = Number(hour)
  return Number.isFinite(n) ? n : 0
}

/** 把 YYYY-MM-DD 折成 MM-DD，用于「明日（11-10）到账」这种短文案。 */
function shortDate(dateStr: string): string {
  return dateStr.length >= 10 ? dateStr.slice(5) : dateStr
}

/**
 * 按「现在」判断这笔提现什么时候到账。
 *
 * @param now 便于测试注入；生产用默认值即可
 * @param provider 出款通道，只影响「多久到账」的后缀（支付宝没有确认收款这一步）
 */
export function estimateWithdrawEta(
  now: Date = new Date(),
  provider: PayoutChannel = "wechat",
): WithdrawEta {
  const today = toShanghaiDateStr(now)
  const beforeCutoff = shanghaiHour(now) < WITHDRAW_CUTOFF_HOUR
  // 17:00 前是**当日**审核出款，之后顺延到**次日**（instant 模式下审核=发起转账）
  const etaDate = shiftShanghaiDate(today, beforeCutoff ? 0 : 1)
  const label = beforeCutoff ? "当日到账" : "次日到账"
  const note = withdrawConfirmNote(provider)
  const detail = beforeCutoff
    ? `${WITHDRAW_CUTOFF_LABEL} 前提交，当日（${shortDate(etaDate)}）审核出款（${note}）`
    : `已过 ${WITHDRAW_CUTOFF_LABEL}，次日（${shortDate(etaDate)}）审核出款（${note}）`
  return { beforeCutoff, label, etaDate, detail }
}

/**
 * 服务端回执用的一句话：`平台将于今日（11-10）到账` / `平台将于明日（11-10）到账`。
 *
 * 单独抽出来是因为服务端消息里不能出现「今日」这种硬编码 —— 过了 17:00 提交的
 * 单子说「今日到账」就是骗人，用户第二天来问客服。
 */
export function withdrawEtaSentence(
  now: Date = new Date(),
  provider: PayoutChannel = "wechat",
): string {
  const { beforeCutoff, etaDate } = estimateWithdrawEta(now, provider)
  const note = withdrawConfirmNote(provider)
  return beforeCutoff
    ? `平台将于今日（${shortDate(etaDate)}）审核后发起转账，${note}`
    : `已过 ${WITHDRAW_CUTOFF_LABEL}，平台将于明日（${shortDate(etaDate)}）审核后发起转账，${note}`
}
