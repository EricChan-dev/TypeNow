/**
 * 练习页加载时随机展示的双语励志短语（英文原句 + 中文翻译）。
 *
 * 约定：
 *   · 全部为简短有力的英文励志短语 + 走心中文翻译，在 390px 手机屏上各不超过两行；
 *   · 等待的 1~2 秒让用户顺手多读一句地道英文，建立学习仪式感；
 *   · 不放广告、不放价格、不做轮播，每次进课随机一条且避免与上次重复。
 */
export interface PracticeLoadingQuote {
  en: string
  zh: string
}

export const PRACTICE_LOADING_QUOTES: readonly PracticeLoadingQuote[] = [
  {
    en: "Small steps every day lead to big results.",
    zh: "每天一小步，终成大跨步。",
  },
  {
    en: "Consistency beats intensity.",
    zh: "贵在坚持，胜过一时热血。",
  },
  {
    en: "Start before you feel ready.",
    zh: "不必等到完美，开始就会渐入佳境。",
  },
  {
    en: "Every sentence you type brings fluency closer.",
    zh: "每敲下一句，离流利就更近一步。",
  },
  {
    en: "Practice makes progress, not just perfection.",
    zh: "练习带来进步，而不只求完美。",
  },
  {
    en: "Your future self will thank you.",
    zh: "未来的你，一定会感谢此刻的坚持。",
  },
  {
    en: "Trust the process.",
    zh: "相信过程，时间会给你答案。",
  },
  {
    en: "One sentence at a time.",
    zh: "一次一句，终能读懂世界。",
  },
  {
    en: "A little progress each day adds up to big things.",
    zh: "日积月累的微光，终将照亮前路。",
  },
  {
    en: "Mistakes are proof that you are trying.",
    zh: "每一次试错，都是你在努力的证明。",
  },
  {
    en: "Keep going. Everything you need will come to you.",
    zh: "继续向前，你想要的终会奔你而来。",
  },
  {
    en: "Done is better than perfect.",
    zh: "先完成，再完美。",
  },
  {
    en: "Show up today, and tomorrow gets easier.",
    zh: "今天坚持出现，明天就会更轻松。",
  },
  {
    en: "Fluency is built one habit at a time.",
    zh: "流利不是天赋，是一次次习惯的累积。",
  },
  {
    en: "Stay curious, stay brave, keep learning.",
    zh: "保持好奇，保持勇敢，一直学下去。",
  },
  {
    en: "You are closer than you think.",
    zh: "你离目标，比想象中更近。",
  },
  {
    en: "Focus on progress, not speed.",
    zh: "关注进步，而不必焦虑快慢。",
  },
  {
    en: "Great things never came from comfort zones.",
    zh: "真正的成长，总发生在舒适区之外。",
  },
  {
    en: "Speak it out, type it in, make it yours.",
    zh: "读出口、敲进手，让每句话真正属于你。",
  },
  {
    en: "Every expert was once a beginner.",
    zh: "所有高手，都曾从第一句开始。",
  },
  {
    en: "Quiet effort makes the loudest results.",
    zh: "默默攒下的努力，终会掷地有声。",
  },
  {
    en: "Make today count.",
    zh: "不负今天，从这一课开始。",
  },
  {
    en: "Little by little, a little becomes a lot.",
    zh: "积少成多，水滴石穿。",
  },
  {
    en: "Believe you can and you're halfway there.",
    zh: "相信自己能做到，你就已经走完一半。",
  },
]

const LAST_QUOTE_KEY = "tn_loading_quote_idx"

/** 随机抽取一条双语励志短语，尽量避免连续两次抽到同一条。 */
export function pickLoadingQuote(): PracticeLoadingQuote {
  const total = PRACTICE_LOADING_QUOTES.length
  let lastIdx = -1
  try {
    const raw = window.sessionStorage.getItem(LAST_QUOTE_KEY)
    if (raw !== null) lastIdx = Number(raw)
  } catch {
    /* 隐私模式忽略 */
  }
  let idx = Math.floor(Math.random() * total)
  if (total > 1 && idx === lastIdx) {
    idx = (idx + 1 + Math.floor(Math.random() * (total - 1))) % total
  }
  try {
    window.sessionStorage.setItem(LAST_QUOTE_KEY, String(idx))
  } catch {
    /* 忽略 */
  }
  return PRACTICE_LOADING_QUOTES[idx]
}
