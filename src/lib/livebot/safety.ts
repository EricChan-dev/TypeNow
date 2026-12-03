/**
 * 抖音英语教育直播双层违禁词盾牌（对齐 docs/douyin-live-playbook.html 第 11 节）。
 *
 * 为什么要分「柔化改写」和「硬红线阻断」两层：
 * AI 生成或合伙人手动插话时，极易顺口带出「点链接 / 搜 typenow.cn / 下载软件 / 注册」，
 * 如果一刀切全部丢弃，观众问题就没人回了；把引流载体词自动替换成抖音允许的
 * 「粉丝群学习资料」，既保住回复率又守住账号安全；而极限承诺词与利益诱导词无法靠替换洗白，必须硬拦。
 */

const REWRITE_RULES: Array<[RegExp, string]> = [
  [/https?:\/\/[^\s]+/gi, "粉丝群飞书学习资料"],
  [/typenow\.cn|typenow/gi, "咱们连词成句练习"],
  [/加微信|加微|加\s*v|微信号|微信码|私聊发你|私信发你/gi, "进粉丝群了解"],
  [/发链接|点链接|看链接|链接|网址|网站/g, "粉丝群飞书资料"],
  [/下载软件|下载\s*app|安装软件|注册账号|扫码|二维码|登录网站/gi, "查看粉丝群学习资料"],
]

export const HARD_BANNED_WORDS = [
  // 1. 绝对化与虚假提分承诺
  "最佳", "最优", "顶级", "史上最强", "全国第一", "唯一正品", "全网独售",
  "全网最专业", "最有效", "绝对有效", "100%有效", "一定能提分", "必提分",
  "学完必过", "包过", "零基础必成大神", "永久保修",
  // 2. 利益诱导互动
  "想要软件就亮灯牌", "亮灯牌送", "点关注送福利", "不买亏", "限时必抢",
  "最后一波", "不买后悔", "喜欢的扣1", "扣1", "想要的打想要", "疯狂刷666", "扣666",
  // 3. 金融与违规分销词
  "保本", "稳赚不赔", "零风险", "躺赚", "保底盈利", "保底收益",
  "保证赚钱", "轻松赚钱", "返佣", "拉人头", "多级分销",
] as const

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
  return (core || trimmed).slice(0, 14)
}

export function sanitizeLiveReply(raw: string, extraBanned: string[] = []): SanitizeResult {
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

  return { blocked: false, rewritten, text }
}
