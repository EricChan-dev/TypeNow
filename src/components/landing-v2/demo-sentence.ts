/**
 * 首屏界面里演示的那道题 —— **唯一事实源**。
 *
 * 几个字段必须自洽：`tokens` 按顺序拼起来要等于 `en`，`placed` 不能超过 tokens 长度。
 *
 * 为什么单独成文件：
 *  · 早先这些词块是手写在 JSX 里的，结果多了一个 `the`（它本来就包含在
 *    `at the office` 里），虚线空槽还画了 5 个、剩下的词只有 3 个；
 *  · 后来演示又需要"能点、能判断对错"，那就得有个地方放标准答案。
 * 抽成纯数据模块后，静态展示（AppWindow / ModeShot）和可交互演示（PuzzleDemo）
 * 共用同一份事实，空槽数、待选词数、正确答案永远同步。
 *
 * 纯 TS、无 JSX —— 所以既能被服务端组件引用，也能被客户端组件引用，
 * 还能被 node 环境的单测直接 import（vitest 没有 jsdom）。
 */

export const APP_WINDOW_DEMO = {
  cn: "我昨天把钥匙落在办公室了。",
  en: "I left my keys at the office yesterday.",
  /** 整句按"意群"切分后的词块（拼图模式的最小单位） */
  tokens: ["I", "left", "my keys", "at the office", "yesterday"],
  /** 打开时已经落位的词块数：留 3 个给用户点，既像样又不会让人花时间 */
  placed: 2,
  /**
   * 待选词块的**展示顺序**（故意打乱，不等于答案顺序）。
   *
   * 为什么写成字面量、而不是运行时 shuffle：客户端组件会在服务端也渲一次，
   * 任何"算出来的顺序"都必须保证两端逐字一致，否则就是 hydration mismatch
   * （实测踩过一次：改代码时页面没关，新旧 chunk 混用，报错就是待选顺序对不上）。
   * 写死之后这个前提不需要任何推理，改词也只改一处。
   * 必须是 pending 词块的一个排列、且不能等于答案顺序 —— 两条都有测试兜着。
   */
  poolOrder: ["yesterday", "my keys", "at the office"],
} as const

/**
 * 空槽宽度：按词长估算，让空槽看起来"装得下那个词"。
 * 12.5px 字号下每个字符约 6.2px，两侧再留 16px 内边距。
 */
export function slotWidth(token: string): number {
  return Math.max(40, Math.round(token.length * 6.2 + 16))
}

/** 拆成「已锁定的前缀」+「需要用户排的词」 */
export function splitDemo(): { locked: string[]; answer: string[] } {
  return {
    locked: APP_WINDOW_DEMO.tokens.slice(0, APP_WINDOW_DEMO.placed),
    answer: APP_WINDOW_DEMO.tokens.slice(APP_WINDOW_DEMO.placed),
  }
}

/** 待选词块的展示顺序（一次引用，组件里直接 filter） */
export const DEMO_POOL_ORDER = APP_WINDOW_DEMO.poolOrder
