/**
 * 功能介绍的唯一事实源。
 *
 * 为什么单开一份而不是直接在页面里写 JSX：
 * 落地页与价格页已经吃过一次亏 —— 同一个功能在不同页面各写一份，然后漂移出
 * 「代码里根本不存在的四项能力」（出题练习 / 场景对话 / AI 写作批改 /
 * 报告导出）。功能介绍页如果又内联一份文案，就是第三个副本。
 *
 * 因此这里的每一条都遵循「**能在代码里指出落点**」这个准入标准，并由
 * `src/__tests__/product-features.test.ts` 把当时的具体错误固化成回归约束：
 *   - 列入的黑名单词（分块模式 / 自定义上传 / 报告导出 / FSRS / 音素级 …）
 *     不得出现；
 *   - 数量类宣称必须写「向下取整」的安全值（如 700+ 而不是精确值）。
 *
 * 已知的能力边界也一并写在这里（`caveat`），而不是藏起来 —— 用户提前知道
 * 比事后失望好，这也是本页存在的意义。
 */

// 数字一律从事实源取（免费时长 lib/free-time、佣金 lib/partner-rules），
// 本文件不出现写死的额度或比例 —— 那正是这里要防的「第三份副本漂移」。
import { FREE_PRACTICE_MINUTES_PER_DAY } from "@/lib/free-time"
import {
  ATTRIBUTION_LABEL,
  ATTRIBUTION_WINDOW_DAYS,
  COMMISSION_RATE,
  commissionPercent,
} from "@/lib/partner-rules"

export interface FeatureItem {
  title: string
  detail: string
}

export interface FeatureGroup {
  id: string
  /** 锚点用（/features#typing） */
  anchor: string
  title: string
  summary: string
  items: FeatureItem[]
  /** 该组能力的已知边界；不写表示没有需要提前说明的限制。 */
  caveat?: string
}

export const FEATURE_GROUPS: readonly FeatureGroup[] = [
  {
    id: "typing",
    anchor: "typing",
    title: "中译英打字练习",
    summary: "看中文、敲英文。以「能用出来」为目标，而不是认得出。",
    items: [
      {
        title: "逐词判分",
        detail: "每敲完一个词立刻判定，错在哪一格当场就能看见，不必等整句提交。",
      },
      {
        title: "整句连打",
        detail: "熟练之后可以一句到底，按空格与回车推进，判分规则与逐词模式一致。",
      },
      {
        title: "错误可重打",
        detail: "打错的词标红并清空重敲；不会静默吞掉按键，也不会替你跳过。",
      },
      {
        title: "键盘优先",
        detail:
          "Ctrl+1 本课大纲、Ctrl+2 语法树、Ctrl+/ AI 讲解、Ctrl+N 收录生词、Ctrl+M 标记掌握、Ctrl+P 暂停，练习全程不必离开键盘。",
      },
    ],
    caveat:
      "练习需要物理键盘。触屏设备可查看课程与进度，但打字体验以电脑为准 —— 这是刻意的取舍（软键盘在部分输入法下无法稳定识别按键）。语法树分析仍在逐步补齐，部分句子会显示为空。",
  },
  {
    id: "review",
    anchor: "review",
    title: "复习与巩固",
    summary: "练过的句子按遗忘规律排队回访，而不是练完就散。",
    items: [
      {
        title: "间隔重复复习",
        detail: "按答题表现安排回访间隔：答得稳的往后放，答错的很快再见一次。",
      },
      {
        title: "错句自动入队",
        detail: "练习中出错的句子自动进入复习队列，不用自己记哪里薄弱。",
      },
      {
        title: "标记掌握后出队",
        detail: "觉得已经练透，按 Ctrl+M 标记掌握，该句即从复习队列移出。",
      },
    ],
    caveat: "复习范围包含全部历史记录，没有条数上限。",
  },
  {
    id: "explain",
    anchor: "explain",
    title: "句子讲解",
    summary: "一句读不懂时，能就地把它拆开看。",
    items: [
      {
        title: "点词详情",
        detail: "练完的词可悬停查看中文释义、音标与词性；未作答的词不挂浮层，避免悬停即看答案。",
      },
      {
        title: "AI 句子讲解",
        detail: "按 Ctrl+/ 唤出讲解，从语法结构到用词习惯逐条说明；同一句子的讲解会缓存，不重复消耗额度。",
      },
      {
        title: "生词本与笔记",
        detail: "Ctrl+N 把当前词收进生词本，也可以给句子写笔记，复习时一并回看。",
      },
    ],
    caveat:
      "AI 讲解依赖外部模型服务；服务不可用时会如实提示「暂不可用」并允许重试，不会用占位文案冒充真实结果。",
  },
  {
    id: "courses",
    anchor: "courses",
    title: "课程内容",
    summary: "按场景与难度分级的句子库，从小学到考研、雅思托福都能找到入口。",
    items: [
      {
        title: "700+ 门课程",
        detail: "覆盖生活日常、职场办公、旅行出行、校园学习等场景，按难度递进。",
      },
      {
        title: `每天免费练 ${FREE_PRACTICE_MINUTES_PER_DAY} 分钟`,
        detail: "非会员每天可练 30 分钟，全站课程完整可用，次日自动重置；先充分感受再决定要不要开通会员。",
      },
    ],
    caveat:
      "课程数量按「已发布」口径向下取整展示，只写安全值；实际数量随内容补充而增长。",
  },
  {
    id: "progress",
    anchor: "progress",
    title: "学习记录",
    summary: "练了多少、错在哪、进步如何，都能回头看。",
    items: [
      {
        title: "学习统计与曲线",
        detail: "按时间查看练习量、正确率与连续天数，并给出进步曲线。",
      },
      {
        title: "每日打卡与任务",
        detail: "当天练够目标句数即可打卡，累积连续天数；打卡、任务与分享可获得金币。",
      },
      {
        title: "双货币：金币与钻石",
        detail:
          "金币靠学习获得（练习、打卡、任务、分享），可兑换会员天数与道具；" +
          "钻石由会员每天赠送，用于 AI 私教助手与语音评测的超额消耗。两者用途不交叉。",
      },
    ],
    caveat: "学习统计对所有用户开放，不区分会员。",
  },
  {
    id: "partner",
    anchor: "partner",
    title: "推广计划",
    summary: "边学边推广，按实际成交拿佣金。",
    items: [
      {
        title: "推广素材一键生成",
        detail: "专属邀请链接、二维码与分享海报，注册即自动绑定归因。",
      },
      {
        title: `佣金 ${commissionPercent(COMMISSION_RATE.subscription.first)} / ${commissionPercent(COMMISSION_RATE.subscription.renewal)} / ${commissionPercent(COMMISSION_RATE.partner.first)}`,
        detail: `按被推荐人购买的产品分档：畅学版首单 ${commissionPercent(COMMISSION_RATE.subscription.first)}、续签 ${commissionPercent(COMMISSION_RATE.subscription.renewal)}；合伙人版固定 ${commissionPercent(COMMISSION_RATE.partner.first)}。邀请关系${ATTRIBUTION_LABEL}：被推荐人注册后 ${ATTRIBUTION_WINDOW_DAYS} 天内首付即正式绑定，此后续费一直计佣。`,
      },
      {
        title: "全额提现",
        detail: "收益可全额提现至微信零钱，数据看板实时查看邀请数与待结算金额。",
      },
    ],
    caveat: "推广权益随合伙人版（¥699）附赠，开通后即可使用。佣金按被推荐人的实际付费金额计算，仅单级推广。",
  },
]
