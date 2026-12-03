/**
 * 抖音英语教育直播双层违禁词盾牌（对齐 docs/douyin-live-playbook.html 第 11 节）。
 *
 * 为什么要分「柔化改写」和「硬红线阻断」两层：
 * AI 生成或合伙人手动插话时，极易顺口带出「点链接 / 搜 typenow.cn / 下载软件 / 注册」，
 * 如果一刀切全部丢弃，观众问题就没人回了；把引流载体词自动替换成抖音允许的
 * 「粉丝群学习资料」，既保住回复率又守住账号安全；而极限承诺词与利益诱导词无法靠替换洗白，必须硬拦。
 */

/**
 * 第一层柔化规则顺序约束：
 * 1. URL 仅匹配合法的 ASCII URL 字符并以字母/数字/路径符收尾，避免无空格中文句子吞掉中文逗号后的正文；
 * 2. `加v` / `下载app` 必须加英文右边界 `(?![a-z])`，防止误伤「前面加 very」「主语后加 verb」「下载 apple」等英语讲解；
 * 3. 「登录网站 / 打开网页 / 注册账号」等复合短语必须排在泛化词「网站 / 网页 / 链接」之前，避免拆碎后残留敏感词「登录」。
 */
const REWRITE_RULES: Array<[RegExp, string]> = [
  [/https?:\/\/[a-z0-9._~:/?#[\]@!$&'()*+,;=%-]*[a-z0-9/_~#=-]/gi, "粉丝群飞书学习资料"],
  [/typenow\.cn|typenow/gi, "咱们连词成句练习"],
  [/加(?:我|个)?微信(?:号|码)?|加微|加\s*v(?:x|信)?(?![a-z])|微信号|微信码|发微信|微信|私聊发你|私信发你/gi, "进粉丝群了解"],
  [
    /去?登录网站|去?登录网页|注册账号|注册登录|去注册|去登录|打开网页|下载软件|下载\s*app(?![a-z])|安装软件|扫码|二维码|注册|登录/gi,
    "查看粉丝群学习资料",
  ],
  [/发链接|点链接|看链接|链接|网址|网站|网页/g, "粉丝群飞书资料"],
]

export const HARD_BANNED_WORDS = [
  // 1. 绝对化与虚假提分承诺
  "最佳", "最优", "顶级", "史上最强", "全国第一", "唯一正品", "全网独售",
  "全网最专业", "最有效", "绝对有效", "100%有效", "一定能提分", "必提分",
  "学完必过", "必过", "包过", "零基础必成大神", "永久保修",
  // 2. 利益诱导互动
  "想要软件就亮灯牌", "亮灯牌送", "点关注送福利", "不买亏", "限时必抢",
  "最后一波", "不买后悔", "喜欢的扣1", "想要的打想要", "疯狂刷666",
  // 3. 金融与违规分销词
  "保本", "稳赚不赔", "零风险", "躺赚", "保底盈利", "保底收益",
  "保证赚钱", "轻松赚钱", "返佣", "拉人头", "多级分销", "分销",
] as const

/**
 * 新号起号期（第 1–7 天）额外硬拦截词：
 * 起号期严禁任何导流、提软件或转化动作；即便第一层 REWRITE_RULES 将「网站/微信」
 * 柔化成了「粉丝群飞书资料」，在起号期也必须由第二层立即阻断，防止新号被打营销标签。
 */
export const COLD_START_EXTRA_BANNED = [
  "粉丝群",
  "进群",
  "飞书",
  "资料",
  "软件",
  "购买",
  "下单",
] as const

/**
 * 需结合上下文边界判定的诱导互动词：
 * 英语直播常讲「拼错单词扣1分」「折扣10」，纯子串匹配「扣1」会误杀正常教学讲解。
 */
const HARD_BANNED_PATTERNS: Array<[RegExp, string]> = [
  [/(?<!折)扣\s*1(?![0-9.点分])/, "扣1"],
  [/扣\s*666(?![0-9])/, "扣666"],
]

export interface SanitizeResult {
  blocked: boolean
  rewritten: boolean
  hitWord?: string
  text: string
}

export function cleanViewerName(raw: string): string {
  const trimmed = String(raw ?? "").trim()
  if (!trimmed) return "家人"
  const core = trimmed.replace(/[^\p{L}\p{N}]/gu, "")
  // 按 Unicode 码点截断，防止纯符号/Emoji 昵称在代理对中间被切碎产生乱码
  return Array.from(core || trimmed)
    .slice(0, 14)
    .join("")
}

export function sanitizeLiveReply(raw: string, extraBanned: readonly string[] = []): SanitizeResult {
  let text = String(raw ?? "").trim()
  if (!text) return { blocked: true, rewritten: false, hitWord: "empty", text: "" }

  let rewritten = false
  for (const [pattern, replacement] of REWRITE_RULES) {
    const next = text.replace(pattern, replacement)
    if (next !== text) {
      rewritten = true
      text = next
    }
  }

  const normalized = text.replace(/\s+/g, "")
  const allBanned = [...HARD_BANNED_WORDS, ...extraBanned.filter(Boolean)]
  for (const word of allBanned) {
    const cleanWord = word.replace(/\s+/g, "")
    if (cleanWord && normalized.toLowerCase().includes(cleanWord.toLowerCase())) {
      return { blocked: true, rewritten, hitWord: word, text }
    }
  }

  for (const [pattern, label] of HARD_BANNED_PATTERNS) {
    if (pattern.test(text)) {
      return { blocked: true, rewritten, hitWord: label, text }
    }
  }

  return { blocked: false, rewritten, text }
}
