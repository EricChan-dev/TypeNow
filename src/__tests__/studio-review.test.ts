import { describe, it, expect } from "vitest"
import {
  chineseHasLeakedEnglish,
  stripAllowedLatin,
  firstIssueIndex,
  nextIssueIndex,
  reviewIssue,
  reviewMark,
  reviewProgress,
  wordCount,
} from "@/lib/studio-review"

/**
 * 审校台的逐句状态判定。
 *
 * 这套判定必须和「发布关卡」同源（都从 `wordCount` 起、都认中英互串为硬伤），
 * 否则会出现最伤人的不一致：台面上全绿，点提交被关卡拦住。
 *
 * 同时它是键盘流（Enter / ⌘Enter）的寻址依据 —— `nextIssueIndex` 错一位，
 * 「跳到下一处待修」就会反复停在刚改完的那句上。
 */

const ok = (i: number) => ({
  english: `This is sentence number ${i} for the review console test.`,
  chinese: `这是第 ${i} 句，用来测试审校台。`,
})

describe("wordCount", () => {
  it("按空白切词，忽略多余空格", () => {
    expect(wordCount("  a  b   c ")).toBe(3)
    expect(wordCount("")).toBe(0)
  })
})

describe("reviewIssue", () => {
  it("正常句子没有问题", () => {
    expect(reviewIssue(ok(1))).toBeNull()
  })

  it("英文或中文为空 → 硬伤", () => {
    expect(reviewIssue({ english: "", chinese: "你好" })).toBe("bad")
    expect(reviewIssue({ english: "Hello there", chinese: "   " })).toBe("bad")
  })

  it("英文里混中文 / 中文里混英文 → 硬伤（AI 漏译的典型症状）", () => {
    expect(reviewIssue({ english: "I like 苹果 very much", chinese: "我喜欢苹果" })).toBe("bad")
    expect(reviewIssue({ english: "I like apples", chinese: "我喜欢 apples" })).toBe("bad")
  })

  it("句长越界 → 待修（能上架但不理想）", () => {
    expect(reviewIssue({ english: "Hi there", chinese: "你好" })).toBe("warn") // 2 词
    const long = Array.from({ length: 41 }, () => "word").join(" ")
    expect(reviewIssue({ english: long, chinese: "很长的一句" })).toBe("warn")
  })
})

describe("reviewMark", () => {
  it("没确认过、没问题 → 灰（todo）", () => {
    expect(reviewMark(ok(1), false)).toBe("todo")
  })

  it("确认过、没问题 → 绿（ok）", () => {
    expect(reviewMark(ok(1), true)).toBe("ok")
  })

  it("硬伤压过「已确认」—— 否则按一下 Enter 就能把错的洗成对的", () => {
    expect(reviewMark({ english: "I like 苹果", chinese: "我喜欢苹果" }, true)).toBe("bad")
    expect(reviewMark({ english: "Hi there", chinese: "你好" }, true)).toBe("warn")
  })
})

describe("nextIssueIndex / firstIssueIndex", () => {
  const list = [ok(1), ok(2), { english: "", chinese: "空英文" }, ok(4), { english: "Hi there", chinese: "短句" }]

  it("从头找得到第一个待修句", () => {
    expect(firstIssueIndex(list)).toBe(2)
  })

  it("从当前句往后找，跳过刚改好的那句", () => {
    // 从第 2 句（下标 1）出发 → 下一个问题是下标 2
    expect(nextIssueIndex(list, 1)).toBe(2)
    // 从下标 2（刚修好）出发 → 跳到下标 4
    expect(nextIssueIndex(list, 2)).toBe(4)
  })

  it("后面没有待修句时返回 null，且**不绕回**开头", () => {
    expect(nextIssueIndex(list, 4)).toBeNull()
    expect(nextIssueIndex([ok(1), ok(2)], -1)).toBeNull()
  })
})

describe("reviewProgress", () => {
  it("已确认只算「没问题且确认过」的句子", () => {
    const list = [ok(1), ok(2), { english: "", chinese: "坏句" }, ok(4)]
    const p = reviewProgress(list, new Set([0, 1, 2, 3]))
    expect(p.total).toBe(4)
    // 下标 2 有硬伤：即使点过确认也不算进度
    expect(p.confirmed).toBe(3)
    expect(p.issues).toBe(1)
    expect(p.untouched).toBe(0)
  })

  it("一句都没确认时全是未处理", () => {
    const p = reviewProgress([ok(1), ok(2)], new Set())
    expect(p).toEqual({ total: 2, confirmed: 0, issues: 0, untouched: 2 })
  })
})

/**
 * 「中英互串」的缩写白名单（2026-11 修）。
 *
 * 原来的规则是"中文里出现任何拉丁字母就判红"，结果「由 AI 补上的句子。」这种
 * 正常译文永远过不了关卡。这里把放行范围钉死：只放全大写 2–6 字母缩写
 * 与少数品牌名，**小写单词仍然算漏译** —— 否则把规则放太松，
 * 「我喜欢 apples」这种真漏译就会被一起放过去。
 */
describe("中文里的拉丁片段", () => {
  it("全大写缩写放行（AI / OK / APP / USB / GDP）", () => {
    for (const zh of ["由 AI 补上的句子。", "OK，就这么办。", "打开 APP 就能用。", "插上 USB 再试。", "GDP 增长很快。"]) {
      expect(chineseHasLeakedEnglish(zh)).toBe(false)
    }
  })

  it("品牌/产品名放行（大小写混写，大写规则覆盖不到）", () => {
    expect(chineseHasLeakedEnglish("用 iPhone 拍的。")).toBe(false)
    expect(chineseHasLeakedEnglish("在 Excel 里打开。")).toBe(false)
    expect(chineseHasLeakedEnglish("通过 WeChat 扫码。")).toBe(false)
  })

  it("小写英文单词仍然判为漏译", () => {
    expect(chineseHasLeakedEnglish("我喜欢 apples。")).toBe(true)
    expect(chineseHasLeakedEnglish("这句 I don't know。")).toBe(true)
  })

  it("夹在中文里不带空格也能识别", () => {
    expect(chineseHasLeakedEnglish("用AI帮忙")).toBe(false)
    expect(chineseHasLeakedEnglish("用app帮忙")).toBe(true)
  })

  it("纯中文不受影响", () => {
    expect(chineseHasLeakedEnglish("图书馆每个工作日九点关门。")).toBe(false)
    expect(chineseHasLeakedEnglish("")).toBe(false)
  })

  it("stripAllowedLatin 只删放行片段，其余原样保留", () => {
    expect(stripAllowedLatin("用 AI 和 iPhone 学 english")).toBe("用   和   学 english")
  })
})

describe("reviewIssue 与白名单的配合", () => {
  it("中文里有 AI 不算硬伤（此前会被判红，整门课过不了关）", () => {
    expect(reviewIssue({ english: "This sentence was fixed by AI.", chinese: "由 AI 补上的句子。" })).toBeNull()
  })

  it("中文里有小写英文仍然算硬伤", () => {
    expect(reviewIssue({ english: "I like apples.", chinese: "我喜欢 apples。" })).toBe("bad")
  })
})
