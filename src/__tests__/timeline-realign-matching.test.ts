import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"
import { similarity, words } from "../../scripts/realign-video-timelines"

/**
 * 视频时间轴重对齐的匹配规则（2026-11）。
 *
 * 背景：佩奇 249 个课时里 141 个的时间轴是「从 0 首尾相连累加」出来的，
 * 与真实语音越播越偏（实测 20 秒内就差了 6.9 秒）。修法是拿 ASR 词级时间
 * 重新给**已有句子**打时间码。这里锁住匹配前最关键的两步归一化与相似度，
 * 它们错了，后面的时间码全会错位。
 */
describe("words：归一化（ASR 与库里的写法差异）", () => {
  it("撇号一律去掉（i'm / im、don't / dont 视为同一个词）", () => {
    expect(words("I'm Peppa Pig.")).toEqual(["im", "peppa", "pig"])
    expect(words("don't")).toEqual(["dont"])
    expect(words("Don’t")).toEqual(["dont"])
  })

  it("零宽字符与标点被清掉（句乐部数据里混过 U+200C/D）", () => {
    expect(words("beginning\u200c of")).toEqual(["beginning", "of"])
    expect(words("Hello, everyone!")).toEqual(["hello", "everyone"])
  })

  it("大小写与多余空格折叠", () => {
    expect(words("  GOOD   Morning  ")).toEqual(["good", "morning"])
  })

  it("数字保留（价格/日期句要靠它对齐）", () => {
    expect(words("Chapter 3, page 42")).toEqual(["chapter", "3", "page", "42"])
  })
})

describe("similarity：句子与 ASR 文本的重合度", () => {
  it("完全一致 = 1", () => {
    expect(similarity("It is a lovely sunny day", "it is a lovely sunny day")).toBe(1)
  })

  it("ASR 多吐词不惩罚（只要求句子里的词被覆盖）", () => {
    // 这句在 ASR 里可能和前后句连在一起
    expect(similarity("Thank you, Peppa.", "thank you peppa and now for something else")).toBe(1)
  })

  it("ASR 拼写差异会掉分（这正是低命中率的来源，需要人工抽查）", () => {
    const score = similarity("I love this motorhome.", "i love this motor home")
    expect(score).toBeLessThan(1)
    expect(score).toBeGreaterThan(0.5)
  })

  it("无关文本接近 0（音乐段幻觉不该被当成台词）", () => {
    expect(similarity("Happy birthday, Little Bear!", "i'm going to try to get a little bit of air")).toBeLessThan(0.4)
  })

  it("空句子 / 空 ASR 都返回 0，不炸", () => {
    expect(similarity("", "anything")).toBe(0)
    expect(similarity("hello", "")).toBe(0)
  })
})

describe("脚本安全默认", () => {
  const src = fs.readFileSync(path.join(process.cwd(), "scripts/realign-video-timelines.ts"), "utf8")

  it("默认演练，--apply 才写库", () => {
    expect(src).toContain('const APPLY = has("--apply")')
  })

  it("写库前先落备份，且逐课时落盘（可回滚、可续跑）", () => {
    expect(src).toContain("db-backup")
    expect(src.indexOf("fs.writeFileSync(backupPath")).toBeLessThan(src.indexOf("UPDATE sentence_timelines SET"))
  })

  it("命中率低于门槛不写库（宁缺毋滥）", () => {
    expect(src).toContain("MIN_APPLY")
    expect(src).toContain("跳过写库：命中率")
  })

  it("只改时间码，不碰句子内容", () => {
    expect(src).toContain("UPDATE sentence_timelines SET start_ms=?, end_ms=?")
    expect(src).not.toContain("UPDATE sentences")
    expect(src).not.toContain("DELETE FROM sentences")
  })

  it("只有直接执行才跑 main（可被测试 import）", () => {
    expect(src).toContain("if (process.argv[1]?.includes(\"realign-video-timelines\")) void main()")
  })
})
