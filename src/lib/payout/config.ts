/**
 * 提现额度与出款模式的配置（**服务端专用**，不要 import 到客户端组件）。
 *
 * 为什么单独一个模块：这些数字同时被三处使用 ——
 *   · `api/partner/withdraw`（下单时的额度校验）
 *   · `api/partner/dashboard`（推广中心展示"今日还能提多少"）
 *   · `api/internal/payout-batch`（批量出款时的兜底校验）
 * 如果每处各读一次 env，迟早出现"界面说能提、接口说不能提"的漂移。
 *
 * ── 微信「商家转账」的三道额度闸口（**与转账场景无关**）────────────────────
 *
 *   ① 单笔限额      ¥200    —— 可调范围 0.1–200，**没有提额途径**。
 *                               单笔超过 ¥200 只能拆成多笔转账单，这是产品上限。
 *   ② 单用户单日    ¥2,000  —— 同一收款人一天最多收到这么多（≈10 笔 200）。
 *   ③ 商户单日总额  ¥50,000 —— 所有用户共享的池子，撞线后微信侧直接拒单。
 *
 * 以上是官方「设置转账额度」里**商户号主体不为个体户**的默认值。若主体是个体工商户，
 * 默认收紧成 200 / 200 / 5,000（单月 10 万），届时调小下面三个 env 即可，不用改代码。
 *
 * ⚠️ 2026-11 实测生产商户号：单笔 200 / 单用户单日 2,000 / 单日 5 万，商户平台上
 * 三项都显示「当前最高可修改至」同样的值 —— 即**已在顶格**。所以：
 *   · 不要在产品上承诺"一次提 ¥500"，也不要用「正在申请提额」安抚用户；
 *   · 单日 5 万如需更高，走「产品中心 > 运营工具 > 商家转账 > 前往功能」的提额申请，
 *     而官方注明提额前置条件是完成**场景审核**（见 docs/partner-payout-2026-10.md）。
 *
 * ── 支付宝「单笔转账」的额度 ────────────────────────────────────────────────
 *
 * 支付宝没有微信那种 ¥200/笔 的硬上限（额度取决于签约产品与账户风控），但为了
 * 不把「一次提多少」的决策权交给通道，这里仍给一组保守默认值，全部可用 env 调：
 * 单笔 ¥2,000 / 单人单日 ¥20,000 / 商户单日 ¥200,000。大额提现由 split 拆单。
 *
 * ── `PAYOUT_MODE` 是出款通道的**唯一开关**（三个业务状态，一个变量）────────────
 *
 *   · `wechat` —— 提现只接微信（商家转账到零钱）。
 *   · `alipay` —— 提现只接支付宝（单笔转账，无用户确认环节，发起即入账）。
 *   · `both`   —— 两个都接，按提现单上的 `payout_provider` 分流，用户自己选。
 *   · `review`（默认）—— 两个通道都**能申请**，但一单都不自动出款：只落单，
 *     由管理员线下打款后标记完成。通道权限没开通 / 刚切换时用这个当安全档位。
 *
 * 这三个业务状态（wechat / alipay / both）就是全部口径，**不要**再去设
 * `PAYOUT_WECHAT_ENABLED` / `PAYOUT_ALIPAY_ENABLED` —— 那两个 env 已废弃并被忽略，
 * 由 `modeOpensChannel()` 从模式推导（`lib/channel-config` 里也已改成推导值）。
 * 两个开关各说各话会生成「能落单、永远发不出去」的悬挂单，2026-11 踩过一次。
 */
export type PayoutMode = "review" | "wechat" | "alipay" | "both"

/** 与 payout/provider-adapter 的 PayoutProvider 同形；放这里避免循环依赖。 */
export type PayoutProviderName = "wechat" | "alipay"

export const PAYOUT_MODES: readonly PayoutMode[] = ["review", "wechat", "alipay", "both"]

type EnvLike = Readonly<Record<string, string | undefined>>

function intEnv(name: string, fallback: number): number {
  const raw = process.env[name]
  if (!raw) return fallback
  const n = Number(raw)
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : fallback
}

/**
 * 解析出款通道开关。非法值/未设一律回落 `review`（安全默认：不发钱）。
 *
 * 接受 `env` 是为了让 `lib/channel-config` 能在**同一份 env 快照**上推导通道开关，
 * 避免它读传入的 env、这里读 `process.env` 而得出两套结论。
 */
export function payoutMode(env: EnvLike = process.env): PayoutMode {
  const raw = (env.PAYOUT_MODE ?? "").trim()
  return (PAYOUT_MODES as readonly string[]).includes(raw) ? (raw as PayoutMode) : "review"
}

/**
 * 该模式下这个通道**对用户是否开放**（能不能申请提现）—— 唯一判定口径。
 *
 *   · `wechat` / `alipay` —— 只开放与模式同名的那个；
 *   · `both` —— 两个都开放；
 *   · `review` —— 两个都开放，但一单都不自动出款（只落单，线下打款后标记完成）。
 *
 * 注意与「能不能自动出款」是两件事：`payoutModeAllows` 在 `review` 下对两个通道都是
 * false，而这里在 `review` 下对两个通道都是 true。混用就会要么挡死线下流程，
 * 要么放进永远发不出去的悬挂单。
 */
export function modeOpensChannel(mode: PayoutMode, provider: PayoutProviderName): boolean {
  if (mode === "review") return true
  return mode === "both" || mode === provider
}

/**
 * 该通道现在是否允许**自动发起转账**。
 *
 * `review` 一律不允许；`both` 允许任一通道；否则只允许与模式同名的通道。
 * 调用方还必须再叠加通道开关与通道配置（见各 route）。
 */
export function payoutModeAllows(provider: PayoutProviderName, env: EnvLike = process.env): boolean {
  const mode = payoutMode(env)
  return mode !== "review" && modeOpensChannel(mode, provider)
}

export interface WithdrawLimits {
  /** 单笔上限（分）。微信通道硬上限 ¥200，**无提额途径**，超过只能拆单。 */
  maxFen: number
  /** 单用户单日上限（分）。通道默认 ¥2,000。 */
  dailyMaxFen: number
  /** 商户单日总额度（分）。所有用户共享，通道默认 ¥50,000。 */
  merchantDailyMaxFen: number
  /**
   * 自动审核阈值（分）：不超过该金额的提现创建时直接标记为「已审核」。
   * 2026-11 起默认 = 单用户单日上限，即**额度内全部自动审核**，配合「即日结」；
   * 设 `WITHDRAW_AUTO_APPROVE_FEN=0` 可恢复逐笔人工审核（风控或对账需要时）。
   */
  autoApproveFen: number
}

/**
 * 按通道读取额度。
 *
 * 微信沿用全局 `WITHDRAW_*`（历史口径，线上已按这组值跑了一个月，不要改名）；
 * 支付宝用 `WITHDRAW_ALIPAY_*` 覆盖，未配置时落回保守默认值。
 */
export function withdrawLimits(provider: PayoutProviderName = "wechat"): WithdrawLimits {
  if (provider === "alipay") {
    /**
     * 2026-11 支付宝「商家转账」开通，实测限额 **单笔 ¥5,000 / 单日 ¥50,000**，
     * 默认值按这个口径重设。原来那组 ¥2,000 / ¥20,000 / ¥200,000 是签约前的
     * 保守猜测，单笔还卡 ¥2,000 会把 ¥3,000 的提现白白拆成两笔。
     *
     * 单用户单日故意设得比商户日池子低（¥10,000 vs ¥50,000）：一个人一天把
     * 整个商户日额度抽干，后面所有人当天都提不出来。推广员的日佣金远到不了
     * 这个量级，真要放开就调 `WITHDRAW_ALIPAY_DAILY_MAX_FEN`。
     */
    const dailyMaxFen = intEnv("WITHDRAW_ALIPAY_DAILY_MAX_FEN", 1000000)
    return {
      maxFen: intEnv("WITHDRAW_ALIPAY_MAX_FEN", 500000),
      dailyMaxFen,
      merchantDailyMaxFen: intEnv("WITHDRAW_ALIPAY_MERCHANT_DAILY_MAX_FEN", 5000000),
      autoApproveFen: intEnv("WITHDRAW_ALIPAY_AUTO_APPROVE_FEN", dailyMaxFen),
    }
  }

  const maxFen = intEnv("WITHDRAW_MAX_FEN", 20000)
  return {
    maxFen,
    /**
     * 注意：这个默认值曾经是 20000（¥200），那是照抄个体工商户的口径算错的 ——
     * 通道对非个体户允许每人每天 ¥2,000，我们却把用户卡在 ¥200，
     * 攒了 ¥1,500 的合伙人要提 8 天，和「当日结算」的对外口径直接冲突。
     */
    dailyMaxFen: intEnv("WITHDRAW_DAILY_MAX_FEN", 200000),
    merchantDailyMaxFen: intEnv("WITHDRAW_MERCHANT_DAILY_MAX_FEN", 5000000),
    // 自动审核阈值跟单笔上限走：提现接口本来就卡着单笔/单日额度，
    // 再叠一层人工审核只会把「即日结」拖成 T+1。
    /**
     * 自动审核阈值默认 = 单用户单日上限（¥2,000）。
     *
     * 2026-11 起提现单可以超过单笔 ¥200（超出部分自动拆单），如果阈值还停在
     * ¥200，每一笔大额提现都会掉进人工审核，"当日结"承诺就破了。
     * 要更保守就把 `WITHDRAW_AUTO_APPROVE_FEN` 调小（如 20000），代价是大额转人工。
     */
    autoApproveFen: intEnv("WITHDRAW_AUTO_APPROVE_FEN", intEnv("WITHDRAW_DAILY_MAX_FEN", 200000)),
  }
}

/** 本次额度被哪一道闸收窄（给接口文案归因用）。 */
export type WithdrawLimitGate = "user_daily" | "merchant_daily" | "single"

export interface WithdrawHeadroom {
  /** 本次提现单最多能提多少（分）= 单人日剩余 与 商户日剩余 取最小 */
  capFen: number
  /**
   * 谁在收窄额度。
   *
   * `single` 已经不参与提现总额的计算 —— 单笔上限是**每张转账单**的上限，
   * 提现单可以超过它，超过的部分在发起时拆成多笔（见 lib/payout/split）。
   * 保留这个取值是为了兼容老调用方的类型，实际不会再从这里返回。
   */
  limitedBy: WithdrawLimitGate
}

/**
 * 计算**一笔提现单**的可提额度。纯函数，便于单测（这里错一位就是资金事故）。
 *
 * ⚠️ 单笔上限不在这里生效：它约束的是"每张转账单"，而不是"一次提现"。
 * 一笔 ¥344.5 的提现是合法的 —— 发起时拆成 200 + 144.5 两笔。真正卡住提现总额的
 * 只有两个日额度：用户自己的日上限和商户共享的日上限。
 */
export function withdrawHeadroom(input: {
  limits: WithdrawLimits
  userUsedFen: number
  merchantUsedFen: number
}): WithdrawHeadroom {
  const { limits } = input
  const userRemaining = Math.max(0, limits.dailyMaxFen - input.userUsedFen)
  const merchantRemaining = Math.max(0, limits.merchantDailyMaxFen - input.merchantUsedFen)
  const capFen = Math.max(0, Math.min(userRemaining, merchantRemaining))

  // 归因：谁更小谁背锅；并列时报用户日额度（更可行动：等明天即可）
  const limitedBy: WithdrawLimitGate =
    userRemaining <= merchantRemaining ? "user_daily" : "merchant_daily"

  return { capFen, limitedBy }
}

/** 给前端展示的额度快照（不含任何内部阈值语义）。 */
export interface WithdrawLimitsView {
  mode: PayoutMode
  provider: PayoutProviderName
  /** 每张转账单的上限，只用于向用户解释"会分几笔到账" */
  maxFen: number
  dailyMaxFen: number
  /** 本次可提额度（分），已扣掉用户今日已提与商户今日已出款 */
  remainingTodayFen: number
  /** 上面这个数被谁收窄，前端据此区分「你的额度用完」和「平台今日出款额度用完」 */
  limitedBy: WithdrawLimitGate
}

export function limitsView(
  input: { userUsedFen: number; merchantUsedFen: number },
  provider: PayoutProviderName = "wechat",
): WithdrawLimitsView {
  const limits = withdrawLimits(provider)
  const headroom = withdrawHeadroom({ limits, ...input })
  return {
    mode: payoutMode(),
    provider,
    maxFen: limits.maxFen,
    dailyMaxFen: limits.dailyMaxFen,
    remainingTodayFen: headroom.capFen,
    limitedBy: headroom.limitedBy,
  }
}
