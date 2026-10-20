/**
 * 非会员试学：每课免费放行前几句。
 *
 * 每个课程都放行前几节课免费试学。在此之前非会员请求
 * /api/courses/sentences 会被直接 403，用户还没体验到核心价值就先撞墙。
 *
 * 抽成纯函数是为了给「非会员最多只能拿到 limit 句」这条**内容泄露边界**加单测：
 * 它既是转化设计，也是防拖库的防线，不应该只靠 route 里一行 slice 口头保证。
 */

/**
 * 非会员每课可免费试学的句数。
 *
 * 从 3 提到 5（2026-09-29 决策）：这一屏是**唯一的转化决策点**（第 6 句起要付费），
 * 而 3 句不足以让用户判断「这个产品对我有没有用」，也凑不出一次完整练习的成就感。
 * 5 句约 2–3 分钟，刚好形成一次完整体验又不伤内容价值。
 *
 * 这个数字同时决定了价格页文案（见 lib/membership-benefits 的 PRO_BENEFITS
 * 与 COMPARISON_ROWS 都引用它），所以只能从这里改一处。
 */
export const FREE_TRIAL_SENTENCES = 5

export interface TrialInfo {
  /** 免费句数上限 */
  limit: number
  /** 是否还有被挡住的句子（前端据此在练完后展示付费引导） */
  truncated: boolean
  /**
   * 本课可用句子的**真实总数**（截断之前）。
   *
   * 为什么必须下发：非会员只拿到 5 句，前端若拿 `sentences.length` 当分母，
   * 练习页抬头就会显示「1/5」—— 用户会以为自己点开的是一节 5 句的课，而
   * 课时列表明明写着 517 句。「试学」看起来就成了「内容缺失」。
   * 会员的 trial 为 null，前端直接退回 `sentences.length`。
   */
  total: number
}

export interface TrialSlice<T> {
  visible: T[]
  /** 会员为 null，表示不受试学限制 */
  trial: TrialInfo | null
}

/**
 * 按会员身份切出可见句子。
 *
 * @param all   过滤后（已完成「可用句」筛选与兜底）的全部句子
 * @param isPro 是否为有效会员
 * @param limit 免费句数上限，默认 {@link FREE_TRIAL_SENTENCES}
 */
export function sliceForTrial<T>(
  all: readonly T[],
  isPro: boolean,
  limit: number = FREE_TRIAL_SENTENCES,
): TrialSlice<T> {
  // 会员不受限，且不返回 trial，避免前端误判为试学态
  if (isPro) return { visible: all.slice(), trial: null }

  const safeLimit = Math.max(0, Math.trunc(limit))
  return {
    visible: all.slice(0, safeLimit),
    trial: { limit: safeLimit, truncated: all.length > safeLimit, total: all.length },
  }
}
