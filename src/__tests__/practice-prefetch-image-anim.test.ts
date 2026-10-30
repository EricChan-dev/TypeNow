import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"

/**
 * 练习页四项反馈的接线契约（2026-11，用户一次提了四条）。
 *
 *   1.「句图还是没有动画呀」—— 第一版把 `key={url}` 写在 FullSentenceImage
 *      **内部的根节点**上，那等于没写（key 只在兄弟间参与比对），换句不重挂载，
 *      CSS 入场动画只播一次。而且 ±3px 的呼吸幅度肉眼看不出来。这两条都要锁住。
 *   2.「句子完成后，翻译还是会闪一下啊」—— 成分翻译原本只在复习屏才请求，
 *      回来 0.5–3s，占位由空变有就是那一下。现在提前 2 句预取。
 *   3.「句图、音标、翻译如果缺失的话是提前几句预载呢」—— 句图/音频各提前 1 句，
 *      翻译提前 2 句，这个数字是设计决定，写死在代码里就该有测试盯着。
 *   4.「解释（这是一个介词…）放到悬浮展示就行不要展示出来」—— 内联回落删掉，
 *      说明只留在 `title` 上。
 *
 * node 环境跑不动这个 5000+ 行的组件，沿用仓库既有做法：源码文本断言。
 */

const ROOT = process.cwd()
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), "utf8")
const PRACTICE = "src/components/home/learn/DictationPractice.tsx"
const STRUCT = "src/components/home/learn/StructuredAnswerView.tsx"
const CSS = "src/app/home/learn/practice.css"
const TUNING = "src/app/home/learn/practice-ui-tuning.css"

describe("配图：换片段必须重挂载，动画才会每次重播", () => {
  const src = read(PRACTICE)

  it("整句阶段三个渲染点（拼图 / 学习 / 纯整句听写）都带父级 key", () => {
    const hits = src.match(
      /<PracticeImage key=\{sentenceStageImage\.url\} image=\{sentenceStageImage\} \/>/g,
    )
    expect(hits).toHaveLength(3)
  })

  it("拆句重组渲染点带父级 key，并用 compact 槽位", () => {
    const hits = src.match(
      /<PracticeImage key=\{fragmentStageImage\.url\} image=\{fragmentStageImage\} compact \/>/g,
    )
    expect(hits).toHaveLength(1)
  })

  it("渲染点绝不会不带 key", () => {
    const sites = src.match(/<PracticeImage /g) ?? []
    const keyed = src.match(/<PracticeImage key=/g) ?? []
    expect(sites).toHaveLength(4)
    expect(keyed).toHaveLength(4)
  })

  it("两成回退：先句图后词图，判定逻辑在纯函数里（组件只负责画）", () => {
    expect(src).toContain("resolvePracticeImage(")
    expect(src).not.toContain("FullSentenceImage key=")
  })
})

describe("句图动画：出场要抖一下", () => {
  const css = read(CSS)
  const tuning = read(TUNING)

  it("抖动 keyframes 在覆盖层（practice.css 是生成物）", () => {
    expect(css).not.toContain("@keyframes practice-image-pop")
    expect(tuning).toContain("@keyframes practice-image-pop")
  })

  it("幅度看得出来：86% 起跳 → 106% 过冲 → 回弹两次收尾", () => {
    expect(tuning).toMatch(/@keyframes practice-image-pop \{[\s\S]{0,600}scale\(0\.86\) rotate\(-1\.8deg\)/)
    expect(tuning).toContain("scale(1.06) rotate(1.2deg)")
    expect(tuning).toContain("scale(0.975) rotate(-0.8deg)")
    expect(tuning).toMatch(/animation: practice-image-pop 0\.62s/)
  })

  it("句图与短语词图共用同一套出场", () => {
    expect(tuning).toMatch(/\{\s*opacity: 1;\s*animation: practice-image-pop/)
    expect(tuning).toContain(".practice-shell .fragment-word-image img")
  })

  it("减弱动态效果时仍然整套关闭", () => {
    expect(tuning).toMatch(/prefers-reduced-motion: reduce/)
    expect(tuning).toMatch(/\.practice-shell \.full-sentence-image\.has-image[\s\S]{0,240}animation: none/)
  })
})

describe("成分翻译预取：提前 2 句", () => {
  const src = read(PRACTICE)

  it("窗口是 currentIndex+1 到 +2", () => {
    expect(src).toContain("sentences.slice(currentIndex + 1, currentIndex + 3)")
  })

  it("同一句只预取一次，失败才重新记账", () => {
    expect(src).toContain("prefetchedSidsRef")
    expect(src).toContain("prefetchedSidsRef.current.add(sid)")
    expect(src).toContain("prefetchedSidsRef.current.delete(sid)")
  })

  it("确实打的是成分翻译接口，且有结构/已有翻译两道闸", () => {
    expect(src).toContain("`/api/sentences/${sid}/structure-translations`")
    expect(src).toContain("if (!Array.isArray(raw) || raw.length === 0) continue")
    expect(src).toContain('raw.every((c) => (c.translation ?? "").trim() !== "")')
  })

  it("音频仍然只预载下一句（大文件不铺开）", () => {
    expect(src).toMatch(/const next = sentences\[currentIndex \+ 1\]/)
  })

  it("句图预载器已随整句配图一起下线", () => {
    expect(src).not.toContain("SentenceImagePreloader")
    expect(src).not.toContain("nextSentenceImageUrl")
  })
})

describe("语法说明只做悬浮提示，不再内联", () => {
  const struct = read(STRUCT)

  it("内联回落分支已删除", () => {
    expect(struct).not.toContain("fallback-explain")
    expect(struct).toContain("component-meaning explain-tip")
  })

  it("说明挂到成分块的 title 上", () => {
    expect(struct).toContain("...(part.explanation ? { title: part.explanation } : {})")
  })

  it("占位与 pending 同一套隐藏规则，光标给出提示", () => {
    const tuning = read(TUNING)
    expect(tuning).toMatch(/\.component-meaning\.pending,\s*\n\.practice-shell \.component-meaning\.explain-tip \{/)
    expect(tuning).toMatch(/\.answer-component\[title\] \{\s*cursor: help;/)
  })

  it("点选后的说明栏仍然保留（触摸端的唯一入口）", () => {
    expect(struct).toContain("structure-explain-bar")
    expect(struct).toContain('pickedPart.explanation || "本成分暂无语法说明"')
  })
})
