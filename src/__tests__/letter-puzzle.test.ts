/**
 * 字母拼图（单词条目的拼图玩法）源码锁。
 *
 * 这个仓库的练习页测试走「源码断言」路线（vitest 跑 node 环境，没有 jsdom）。
 * 字母拼图的问题是**装配性**的：判题基准用错数组、洗牌写进 `useMemo`、
 * 换题不重挂、单词条目仍然掉进词序拼图 —— 这些单跑逻辑都不会报错，
 * 只有真机上练一节背单词课才看得出来。锁在源码层面成本最低。
 *
 * 用户在 m02447 提的是「单词练习没有拼图模式吧」，随后在追问里给了方向：
 * 「参考哇学社，做字母拼图玩法」。
 */
import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"

const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), "utf8")

const LETTER = "src/components/home/learn/LetterPuzzlePractice.tsx"
const PRACTICE = "src/components/home/learn/DictationPractice.tsx"
const CSS = "src/app/home/learn/practice.css"

describe("字母拼图 · 判题与洗牌", () => {
  const src = read(LETTER)

  it("字母来源是 dictationTokens（小写、去标点），不是原始英文串", () => {
    expect(src).toContain('import { dictationTokens } from "@/lib/dictation-tokens"')
    expect(src).toContain("const token = dictationTokens(text)[0] ?? \"\"")
    expect(src).toContain("Array.from(token)")
  })

  it("洗牌只在挂载时发生一次（useState 懒初始化，不用 useMemo）", () => {
    expect(src).toContain("const [tiles] = useState<LetterTile[]>(() =>")
    expect(src).toContain(".sort(() => Math.random() - 0.5)")
    // useMemo 的工厂在渲染期执行，里面出现 Math.random() 会被
    // react-hooks/purity 判为渲染中调用不纯函数。
    expect(src).not.toMatch(/useMemo\(\(\) =>[\s\S]{0,200}Math\.random/)
  })

  it("判题基准是 canonical（原序），不是打乱后的 tiles", () => {
    expect(src).toContain('if (attempt === canonical.join("")) {')
    expect(src).toContain("onResult(true, attempt)")
  })

  it("填满后先停顿再判题，答错先抖动再清空", () => {
    expect(src).toContain("const CHECK_DELAY_MS = 280")
    expect(src).toContain("setShaking(true)")
    expect(src).toContain("onResult(false, attempt)")
    // 抖动结束后才清空：同一帧清空会让「填错」这件事完全看不见。
    const resetAfterShake = src.indexOf("setSlots(canonical.map(() => null))")
    expect(resetAfterShake).toBeGreaterThan(src.indexOf("setShaking(true)"))
  })

  it("提示要挑一个还没被用掉的同字母块（apple 里有两个 p）", () => {
    expect(src).toContain("t.letter === wanted && !used.has(t.id)")
    expect(src).toContain("hinted.has(index)")
  })

  it("卸载时清掉抖动定时器", () => {
    expect(src).toContain("clearTimeout(shakeTimerRef.current)")
  })
})

describe("字母拼图 · 与拼图模式的接线", () => {
  const src = read(PRACTICE)

  it("单词条目（只有一个 token）走字母拼图，其余仍走词序拼图", () => {
    expect(src).toContain('import { LetterPuzzlePractice } from "@/components/home/learn/LetterPuzzlePractice"')
    expect(src).toContain("{tokens.length <= 1 ? (")
    expect(src).toContain("<LetterPuzzlePractice")
    // 词序拼图必须还在 else 分支里，不能被替换掉。
    expect(src).toMatch(/\) : \(\s*<PuzzlePractice/)
  })

  it("两个拼图组件都用句子 id 做 key（换题整体重挂，重新洗牌）", () => {
    expect(
      (src.match(/key=\{sentence\?\.id \?\? ""\}/g) ?? []).length,
    ).toBeGreaterThanOrEqual(2)
  })

  it("字母拼图接的是同一条判题回调，且音标按词查表", () => {
    expect(src).toContain("phonetic={phoneticForToken(wordPhonetics, tokens[0])}")
    expect(src).toContain("onResult={handlePuzzleResult}")
  })

  it("中文提示条只由上面的整句模板给，组件不再重复显示", () => {
    const start = src.indexOf("<LetterPuzzlePractice")
    const end = src.indexOf("/>", start)
    expect(src.slice(start, end)).not.toContain("translation=")
  })
})

describe("字母拼图 · 样式", () => {
  const css = read(CSS)

  it("字母槽与字母块各有独立类名，不复用词序拼图的按钮尺寸", () => {
    for (const cls of [".letter-puzzle-answer", ".letter-slot", ".letter-tile", ".letter-puzzle-btn"]) {
      expect(css).toContain(`.practice-shell ${cls}`)
    }
  })

  it("被提示过的槽位有视觉区分，并且有入场动画", () => {
    expect(css).toContain(".practice-shell .letter-slot.hinted")
    expect(css).toContain("@keyframes letterSlotIn")
  })

  it("浅色主题下有对应覆盖（否则白底上看不清字母块）", () => {
    expect(css).toContain('.practice-shell[data-theme="light"] .letter-slot')
    expect(css).toContain('.practice-shell[data-theme="light"] .letter-tile')
    expect(css).toContain('.practice-shell[data-theme="light"] .letter-puzzle-answer')
  })
})
