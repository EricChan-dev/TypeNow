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

  it("幅度要够大：62% 起跳 → 118% 过冲 → 三次回摆收尾", () => {
    // 2026-11 第二次加大（用户：「效果要更大一些，抖动更明显，缩放也更明显」）。
    // 这些数字是刻意写死的：动画全靠关键帧，没有任何运行时逻辑，改坏了没人会发现。
    expect(tuning).toMatch(/@keyframes practice-image-pop \{[\s\S]{0,600}scale\(0\.62\) rotate\(-6deg\)/)
    expect(tuning).toContain("scale(1.18) rotate(3.2deg)")
    expect(tuning).toContain("scale(0.92) rotate(-2.4deg)")
    expect(tuning).toContain("scale(1.08) rotate(1.4deg)")
    expect(tuning).toContain("scale(0.97) rotate(-0.6deg)")
    expect(tuning).toMatch(/animation: practice-image-pop 0\.82s/)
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

describe("配图顺序与口语开关（2026-11 用户三条反馈的后两条）", () => {
  const src = read(PRACTICE)
  const speaking = read("src/components/home/learn/SpeakingPractice.tsx")
  const image = read("src/components/home/learn/PracticeImage.tsx")

  it("四个分支一律「中文在上、图在下」", () => {
    // 曾经：拼图 / 学习 / 整句听写把图放在中文**上方**，只有拆句重组是中文在上。
    // 「拆句重组」是全局开关，于是用户在不同课程里看到两种排法，误以为是 bug。
    // 锁法：在每个 `<PracticeImage …sentenceStageImage…` 之前，最近的
    // `mission-prompt-wrapper` 必须比它更早出现 —— 用出现顺序断言。
    const promptAt = (from: number) => src.lastIndexOf("mission-prompt-wrapper", from)
    const imageIdx: number[] = []
    let i = src.indexOf("<PracticeImage key={sentenceStageImage.url}")
    while (i !== -1) {
      imageIdx.push(i)
      i = src.indexOf("<PracticeImage key={sentenceStageImage.url}", i + 1)
    }
    // 拼图 / 学习 / 整句听写三处（拆句重组用的是 fragmentStageImage，另算）
    expect(imageIdx).toHaveLength(3)
    for (const at of imageIdx) {
      expect(promptAt(at)).toBeGreaterThan(-1)
      // 图必须排在中文提示块之后
      expect(promptAt(at)).toBeLessThan(at)
    }

    // 拆句重组分支：中文 → 图 → 输入容器
    const fragPrompt = src.indexOf('<div className="chinese-prompt">', src.indexOf("inFragmentPractice && currentFragment"))
    const fragImage = src.indexOf("<PracticeImage key={fragmentStageImage.url}")
    const fragInput = src.indexOf('id="fragmentInputContainer"')
    expect(fragPrompt).toBeGreaterThan(-1)
    expect(fragPrompt).toBeLessThan(fragImage)
    expect(fragImage).toBeLessThan(fragInput)
  })

  it("口语模式：配图受设置里的 sentenceImage 开关控制，且复用同一个偏好", () => {
    // 不新开 localStorage 键 —— 用户心智是「练的时候要不要看图」，
    // 不是听写/口语各一套。父组件已经读好偏好，这里只透传。
    // （2026-12-02 起开关生效值由 courseImageTier/imagePref 派生为 effectiveSentenceImage。）
    expect(src).toContain("image={effectiveSentenceImage ? sentenceStageImage : null}")
  })

  it("口语模式：图由 SpeakingPractice 自己画在译文下方", () => {
    expect(speaking).toContain("speaking-translation")
    const translationAt = speaking.indexOf('className="speaking-translation fade-in"')
    const imageAt = speaking.indexOf("<PracticeImage key={image.url}")
    expect(translationAt).toBeGreaterThan(-1)
    expect(imageAt).toBeGreaterThan(-1)
    // 「中文在图片上方」在口语里同样成立
    expect(translationAt).toBeLessThan(imageAt)
    // 口语用 compact 槽位（下面还有声波图与评分卡）
    expect(speaking).toContain("<PracticeImage key={image.url} image={image} compact />")
  })

  it("配图组件已独立成模块（两处共用，避免循环 import）", () => {
    expect(image).toContain("export function PracticeImage")
    // 听写侧只剩 import，不再有本地定义
    expect(src).not.toContain("function PracticeImage(")
    expect(src).toContain('from "@/components/home/learn/PracticeImage"')
  })
})
