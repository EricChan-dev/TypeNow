/**
 * 词图清单（src/lib/word-images.ts）。
 *
 * 三件事必须钉住：
 *   1. **大小写/空格不敏感** —— 接口拿到的 word 来自用户输入或词表，
 *      `Book` / ` book ` 都得能查到同一张图，否则「点同一句里的同一个词，有时有图有时没图」。
 *   2. **没有图就返回 null，不是空串、不是占位图** —— 组件靠 `null` 决定整块不渲染，
 *      返回 "" 会渲染出一个加载失败的空框（2026-04 删掉 16:9 灰块时踩过）。
 *   3. **清单里每个词都真的能查到** —— 清单和映射是同一份数据，错位就会
 *      出现「清单里有、查出来是 null」的静默空洞。
 */
import { describe, it, expect } from "vitest"
import {
  getWordImage,
  hasWordImage,
  lemmaCandidates,
  wordImageCount,
  WORD_IMAGE_ALIASES,
  WORD_IMAGE_3D,
  WORD_IMAGES,
} from "@/lib/word-images"
import { CDN_WORD_KEYS } from "@/lib/word-image-keys"

/** 2026-11 换源：所有词图都走自家 OSS 的 `words-v2/` 前缀。 */
const CDN = "https://cdn.typenow.cn/words-v2"

describe("getWordImage", () => {
  it("小写词直接命中", () => {
    expect(getWordImage("book")).toBe(`${CDN}/book.webp`)
  })

  it("大小写与首尾空格都归一化", () => {
    expect(getWordImage("Book")).toBe(`${CDN}/book.webp`)
    expect(getWordImage("  BOOK ")).toBe(`${CDN}/book.webp`)
  })

  it("没有配图的词返回 null（而不是空串）", () => {
    // typlingo 的 by-text 池本身是随机的，governance 这类词就没有
    expect(getWordImage("governance")).toBeNull()
    expect(getWordImage("zzzz")).toBeNull()
  })

  it("空值不炸", () => {
    expect(getWordImage("")).toBeNull()
    expect(getWordImage(null)).toBeNull()
    expect(getWordImage(undefined)).toBeNull()
    expect(getWordImage("   ")).toBeNull()
  })

  it("清单里的每个词都能查到，且数量与清单一致", () => {
    // 2026-12-01 起 = typlingo 池 ∪ 自产 3D 词图（manifest 同键覆盖 typlingo 旧图，
    // 映射按后者覆盖前者，去重后总数 = 两池并集大小）。
    const typlingo = new Set(CDN_WORD_KEYS)
    const union = new Set([...CDN_WORD_KEYS, ...WORD_IMAGE_3D])
    expect(wordImageCount()).toBe(union.size)
    expect(wordImageCount()).toBe(CDN_WORD_KEYS.length + WORD_IMAGE_3D.filter((w) => !typlingo.has(w)).length)
    for (const word of CDN_WORD_KEYS) {
      expect(getWordImage(word)).toBe(`${CDN}/${word}.webp`)
    }
    for (const word of WORD_IMAGE_3D) {
      expect(getWordImage(word)).toBe(`${CDN}/${word}.webp`)
    }
  })

  it("3D 词条按 1248×702 报宽高（words-v2 已被自产图同键覆盖）", () => {
    const threeD = WORD_IMAGE_3D[0]
    expect(WORD_IMAGES[threeD]?.width).toBe(1248)
    expect(WORD_IMAGES[threeD]?.height).toBe(702)
    // typlingo 独有的词仍按 620×349（没被覆盖）
    const typlingoOnly = CDN_WORD_KEYS.find((w) => !WORD_IMAGE_3D.includes(w))
    expect(typlingoOnly).toBeTruthy()
    expect(WORD_IMAGES[typlingoOnly!]?.width).toBe(620)
    expect(WORD_IMAGES[typlingoOnly!]?.height).toBe(349)
  })

  // 2026-11 起本地 50 张（/images/words/）不再进映射，同名词也走 CDN。
  it("全部走 CDN，不再有本地 /images/words 批次", () => {
    expect(getWordImage("bag")).toBe(`${CDN}/bag.webp`)
    expect(getWordImage("mooncakes")).toBe(`${CDN}/mooncakes.webp`)
    for (const word of CDN_WORD_KEYS.slice(0, 200)) {
      expect(getWordImage(word)).not.toMatch(/^\/images\/words\//)
    }
  })
})

/**
 * 词形回退（2026-11）。
 *
 * 池子里有 `watch` 没有 `watching`、有 `rate` 没有 `rates`，回退能让一张图覆盖整串变体。
 * 但**候选顺序**是这套逻辑唯一的风险点：顺序错了不会报错，只会静默显示另一张词的图，
 * 所以下面每个用例都写死了「必须命中哪个原形」，而不是「只要非 null 就算过」。
 */
describe("词形回退", () => {
  it("复数优先剥 s，不剥 es（rates→rate，不是 rat）", () => {
    // rat / rate 两个词池子里都有，剥错就是「老鼠」配在「比率」上。
    expect(getWordImage("rates")).toBe(`${CDN}/rate.webp`)
    expect(getWordImage("cares")).toBe(`${CDN}/care.webp`)
    expect(getWordImage("sites")).toBe(`${CDN}/site.webp`)
  })

  it("咝音词尾的复数剥 es（boxes→box）", () => {
    expect(getWordImage("boxes")).toBe(`${CDN}/box.webp`)
    expect(getWordImage("wishes")).toBe(`${CDN}/wish.webp`)
  })

  it("-ed 优先只剥 d（hoped→hope，不是 hop；sited→site，不是 sit）", () => {
    expect(getWordImage("hoped")).toBe(`${CDN}/hope.webp`)
    expect(getWordImage("sited")).toBe(`${CDN}/site.webp`)
    expect(getWordImage("ranged")).toBe(`${CDN}/range.webp`)
  })

  it("-ing 优先补 e，再试双写辅音（watching→watch，sunning→sun）", () => {
    expect(getWordImage("watching")).toBe(`${CDN}/watch.webp`)
    expect(getWordImage("sunning")).toBe(`${CDN}/sun.webp`)
    expect(getWordImage("claimed")).toBe(`${CDN}/claim.webp`)
  })

  it("原词有图时绝不回退（hoping 有自己的图，不能变成 hope）", () => {
    expect(getWordImage("hoping")).toBe(`${CDN}/hoping.webp`)
  })

  it("-er/-est 只对白名单形容词回退（colder→cold，flower 仍不能拿到 flow）", () => {
    expect(getWordImage("colder")).toBe(`${CDN}/cold.webp`)
    expect(getWordImage("happier")).toBe(`${CDN}/happy.webp`)
    expect(getWordImage("happiest")).toBe(`${CDN}/happy.webp`)
    expect(getWordImage("nicest")).toBe(`${CDN}/nice.webp`)
    // 池子里本来就有该词形时直接用自己（biggest 有自己的图，不回退到 big）
    expect(getWordImage("biggest")).toBe(`${CDN}/biggest.webp`)
    // flow 在池子里、flower 不在；白名单里没有 flow，所以不会被切成「流动」。
    // flower 现在走借图（→ rose），但仍然不能拿到 flow。
    expect(lemmaCandidates("flower")).not.toContain("flow")
    expect(getWordImage("flower")).toBe(`${CDN}/rose.webp`)
    // 以 er 结尾的名词同样不受影响：teacher 不能拿到 teach。
    expect(lemmaCandidates("teacher")).not.toContain("teach")
  })

  it("规则会切出别的真词时用黑名单挡住（daming 不能拿到 dam）", () => {
    expect(lemmaCandidates("daming")).toEqual([])
    expect(getWordImage("daming")).toBeNull()
  })

  it("候选不重复、不含自己、不产出过短的原形", () => {
    for (const word of ["studies", "ties", "running", "passes", "watches"]) {
      const c = lemmaCandidates(word)
      expect(new Set(c).size).toBe(c.length)
      expect(c).not.toContain(word)
      for (const cand of c) expect(cand.length).toBeGreaterThanOrEqual(2)
    }
  })

  it("不规则复数走专门映射（wolves→wolf），歧义词不动（leaves 不配 leaf）", () => {
    expect(getWordImage("wolves")).toBe(`${CDN}/wolf.webp`)
    expect(lemmaCandidates("teeth")).toContain("tooth")
    expect(lemmaCandidates("leaves")).not.toContain("leaf")
  })

  it("借图只接同一所指（supermarket→shop、third→three），且不覆盖已有图", () => {
    expect(getWordImage("supermarket")).toBe(`${CDN}/shop.webp`)
    expect(getWordImage("grandfather")).toBe(`${CDN}/grandpa.webp`)
    expect(getWordImage("sneakers")).toBe(`${CDN}/shoe.webp`)
    expect(getWordImage("third")).toBe(`${CDN}/three.webp`)
    expect(getWordImage("pretty")).toBe(`${CDN}/beautiful.webp`)
    // 借图词自己在清单里没有图（hasWordImage 必须仍为 false，否则拆句挑词会重复计入）
    expect(hasWordImage("supermarket")).toBe(false)
    // 不同所指不许借：水牛不是奶牛
    expect(getWordImage("buffalo")).toBeNull()
  })

  it("-ly 副词只回退白名单原形（slowly→slow），语义跑偏的不动（hardly 不配 hard）", () => {
    expect(getWordImage("slowly")).toBe(`${CDN}/slow.webp`)
    expect(getWordImage("quietly")).toBe(`${CDN}/quiet.webp`)
    expect(lemmaCandidates("hardly")).not.toContain("hard")
    expect(lemmaCandidates("lately")).not.toContain("late")
  })

  it("借图表里每条都有效：目标是真图、借词自己不在清单（否则是死映射）", () => {
    for (const [word, target] of Object.entries(WORD_IMAGE_ALIASES)) {
      expect(hasWordImage(target), `目标缺图: ${target}`).toBe(true)
      expect(hasWordImage(word), `借词已有图，映射多余: ${word}`).toBe(false)
      expect(getWordImage(word), `借图未生效: ${word}`).toBe(`${CDN}/${target}.webp`)
    }
  })
})
