import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"
import { isPastLastSentence, sentenceIndexAt } from "@/lib/sentence-timeline"

/**
 * 视频跟练：字幕/句子进度必须跟着**视频真实时间**走（2026-11 用户反馈）。
 *
 * 原话：「观看模式下，跟练的句子进度和实际动画里的进度不一致……字母和动画里的
 * 说话时间对不上」。
 *
 * 根因：观看模式用 `currentTime >= 当前句.endMs` 就把下标 +1。但句与句之间大量
 * 是静音（实测「The Monkey」77 句里 72 个间隔 > 300ms，最大 11.7 秒，句子区间
 * 只覆盖全片 65.5%），于是**静音一开始字幕就跳到下一句**，平均提前约 1.5 秒；
 * 而且 +1 是纯顺序推进，跨过一句就永久差一句。
 *
 * 这组断言盯的是「按时间查表」的口径：静音期间停在上一条（字幕常规行为），
 * 下一句真的开口才换。
 */

const ROOT = process.cwd()
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), "utf8")

/** 取真实数据的形态：句子很短、句间有大段静音。 */
const LIST = [
  { startMs: 2292, endMs: 6058 },     // 第 0 句
  { startMs: 17757, endMs: 21944 },   // 第 1 句（前面有 11.7 秒静音）
  { startMs: 22545, endMs: 27773 },   // 第 2 句
]

describe("sentenceIndexAt：按视频时间定位当前句", () => {
  it("句子正在说的时候指向它自己", () => {
    expect(sentenceIndexAt(3000, LIST)).toBe(0)
    expect(sentenceIndexAt(18000, LIST)).toBe(1)
    expect(sentenceIndexAt(27000, LIST)).toBe(2)
  })

  it("静音期间停在上一条，不提前跳到下一句", () => {
    // 第 0 句 6058ms 说完，第 1 句 17757ms 才开口 —— 中间 11.7 秒
    expect(sentenceIndexAt(6058, LIST)).toBe(0)
    expect(sentenceIndexAt(9000, LIST)).toBe(0)
    expect(sentenceIndexAt(17756, LIST)).toBe(0)
    expect(sentenceIndexAt(17757, LIST)).toBe(1) // 正好开口才换
  })

  it("早于第一句时给第 0 句（避免片头空白），越界给最后一句", () => {
    expect(sentenceIndexAt(0, LIST)).toBe(0)
    expect(sentenceIndexAt(999999, LIST)).toBe(2)
  })

  it("空列表返回 -1（页面还没拿到时间轴）", () => {
    expect(sentenceIndexAt(1234, [])).toBe(-1)
  })

  it("单调不减：时间往前走，下标不会倒退或跳格", () => {
    let prev = -1
    for (let ms = 0; ms <= 30000; ms += 137) {
      const i = sentenceIndexAt(ms, LIST)
      expect(i).toBeGreaterThanOrEqual(prev)
      expect(i - prev).toBeLessThanOrEqual(1)
      prev = i
    }
  })
})

describe("isPastLastSentence：收尾判定独立于下标", () => {
  it("越过最后一句的 endMs 才算看完", () => {
    expect(isPastLastSentence(27772, LIST)).toBe(false)
    expect(isPastLastSentence(27773, LIST)).toBe(true)
  })

  it("没有 endMs 时永远不算看完（避免误判 finished）", () => {
    expect(isPastLastSentence(999999, [{ startMs: 0, endMs: null }])).toBe(false)
    expect(isPastLastSentence(999999, [])).toBe(false)
  })
})

describe("接线：观看模式不再用「+1」推进", () => {
  const src = read("src/components/home/animation/AnimationPractice.tsx")

  it("引用了按时间查表的纯函数", () => {
    expect(src).toContain('from "@/lib/sentence-timeline"')
    expect(src).toContain("sentenceIndexAt(ms, sentences)")
  })

  it("观看模式不再在最后一句结尾处掐断播放（2026-11 用户反馈）", () => {
    // 旧写法是 `isPastLastSentence(ms, sentences)` → pause()：最后一句 4:30 说完就停，
    // 后面 40 秒片尾被当成「练完了」切掉。现在只有视频自己播到 ended 才算结束。
    expect(src).not.toContain("isPastLastSentence(ms, sentences)")
    expect(src).toContain("onEnded")
  })

  it("观看模式分支里没有 setIndex(index + 1)", () => {
    // 旧写法就是这一句。留着它就说明还在按「到句尾 +1」推进。
    expect(src).not.toContain("setIndex(index + 1)")
  })
})

/**
 * 句内逐词高亮（2026-11）。
 *
 * 词级时间没有入库，只能估。原先按「整句窗口 / 词数」匀速摊 —— 在架视频课里有
 * 280 句（69 个课时）被摊到 2 秒/词以上，最坏 33 秒/词（窗口把整段场景当成
 * 一句台词），表现就是字幕一个词一个词慢慢爬、和画面里早已说完的对话对不上。
 */
import { spokenWordIndex } from "@/lib/sentence-timeline"

describe("spokenWordIndex：句内逐词", () => {
  it("正常句（600ms/词）与匀速等价", () => {
    // 10 个词、6 秒 → 每词 600ms
    expect(spokenWordIndex(0, 6000, 10, 0)).toBe(0)
    expect(spokenWordIndex(0, 6000, 10, 599)).toBe(0)
    expect(spokenWordIndex(0, 6000, 10, 600)).toBe(1)
    expect(spokenWordIndex(0, 6000, 10, 5999)).toBe(9)
  })

  it("极端窗口（136 秒 / 4 词）不再按 34 秒/词慢爬", () => {
    // 夹到 1200ms 上限：2.4 秒念完，之后停在最后一个词
    expect(spokenWordIndex(0, 136000, 4, 1000)).toBe(0)
    expect(spokenWordIndex(0, 136000, 4, 1300)).toBe(1)
    expect(spokenWordIndex(0, 136000, 4, 2500)).toBe(2)
    // 3 秒后扫完，后面几十秒都停在最后一个词（而不是继续爬）
    expect(spokenWordIndex(0, 136000, 4, 4000)).toBe(3)
    expect(spokenWordIndex(0, 136000, 4, 120000)).toBe(3)
  })

  it("句首之前返回 -1（还没开始念）", () => {
    expect(spokenWordIndex(5000, 9000, 4, 4500)).toBe(-1)
    expect(spokenWordIndex(5000, 9000, 4, 5000)).toBe(0)
  })

  it("词数上限：永不越过最后一个词", () => {
    expect(spokenWordIndex(0, 2000, 3, 999999)).toBe(2)
  })

  it("词数 <= 0 返回 -1（不猜）", () => {
    expect(spokenWordIndex(0, 1000, 0, 500)).toBe(-1)
    expect(spokenWordIndex(0, 1000, -3, 500)).toBe(-1)
  })

  it("时间缺失时退化：start 缺省 0，end 缺省等于 start", () => {
    expect(spokenWordIndex(null, null, 2, 0)).toBe(0)
    expect(spokenWordIndex(undefined, undefined, 2, 10)).toBe(0)
  })

  it("极短窗口（200ms / 5 词）不会把步长压到 0", () => {
    // 40ms/词被抬到 150ms 下限：不会出现除以 0、也不会所有词同时亮
    const idx = [0, 160, 320].map((ms) => spokenWordIndex(0, 200, 5, ms))
    expect(idx).toEqual([0, 1, 2])
  })
})
