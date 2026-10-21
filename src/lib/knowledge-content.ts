/**
 * 知识库正文的内容模型与校验器。
 *
 * 为什么需要它（而不是直接塞 markdown）：
 *   · 仓库里没有 markdown 渲染器，新增一个依赖只为 4 个频道不值得；
 *   · AI 种子生成（scripts/generate-knowledge-lessons.ts）与 admin 手工编辑
 *     都会写 content 列，必须在**写入前**挡住畸形结构，否则公开页会渲染出空卡片；
 *   · 公开页只读校验通过的行，历史脏数据直接跳过（宁缺勿烂）。
 *
 * 结构刻意保持扁平：一篇文章 = 若干「段落组」，每组可带小标题、若干中文段落、
 * 一条可朗读例句、一条小贴士。音标/时态两个频道不落这张表（沿用既有页面）。
 */

export interface KnowledgeExample {
  /** 英文例句（用于 globalSpeak 朗读） */
  en: string
  /** 例句中文翻译 */
  zh: string
}

export interface KnowledgeSection {
  /** 小标题，可省略 */
  heading?: string
  /** 中文讲解段落，可省略 */
  paragraphs?: string[]
  /** 可朗读例句，可省略 */
  example?: KnowledgeExample
  /** 小贴士，可省略 */
  tip?: string
}

const MAX_SECTIONS = 80
const MAX_PARAGRAPHS = 20
const MAX_HEADING = 200
const MAX_PARAGRAPH = 500
const MAX_EN = 500
const MAX_ZH = 200
const MAX_TIP = 200

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v)

const isText = (v: unknown): v is string => typeof v === "string"

/**
 * 校验并归一化正文。
 *
 * 成功返回 trim 后的 sections（空白段落被丢掉，全空的一节视为非法）；
 * 失败返回可直接展示给编辑者的中文错误（带节序号，便于定位）。
 */
export function validateKnowledgeContent(
  raw: unknown
): { ok: true; sections: KnowledgeSection[] } | { ok: false; error: string } {
  if (!Array.isArray(raw)) {
    return { ok: false, error: "正文必须是数组（每项为一节）" }
  }
  if (raw.length < 1) {
    return { ok: false, error: "正文至少要有 1 节" }
  }
  if (raw.length > MAX_SECTIONS) {
    return { ok: false, error: `正文最多 ${MAX_SECTIONS} 节，当前 ${raw.length} 节` }
  }

  const sections: KnowledgeSection[] = []

  for (let i = 0; i < raw.length; i++) {
    const item = raw[i]
    const at = `第 ${i + 1} 节`
    if (!isRecord(item)) {
      return { ok: false, error: `${at}格式不对：应为对象` }
    }

    const section: KnowledgeSection = {}

    if (item.heading !== undefined && item.heading !== null) {
      if (!isText(item.heading)) return { ok: false, error: `${at}的小标题应为文本` }
      const heading = item.heading.trim()
      if (heading.length > MAX_HEADING) {
        return { ok: false, error: `${at}的小标题超过 ${MAX_HEADING} 字` }
      }
      if (heading) section.heading = heading
    }

    if (item.paragraphs !== undefined && item.paragraphs !== null) {
      if (!Array.isArray(item.paragraphs)) {
        return { ok: false, error: `${at}的段落应为文本数组` }
      }
      if (item.paragraphs.length > MAX_PARAGRAPHS) {
        return { ok: false, error: `${at}的段落超过 ${MAX_PARAGRAPHS} 段` }
      }
      const paragraphs: string[] = []
      for (let j = 0; j < item.paragraphs.length; j++) {
        const p = item.paragraphs[j]
        if (!isText(p)) return { ok: false, error: `${at}第 ${j + 1} 段应为文本` }
        const text = p.trim()
        if (!text) continue
        if (text.length > MAX_PARAGRAPH) {
          return { ok: false, error: `${at}第 ${j + 1} 段超过 ${MAX_PARAGRAPH} 字` }
        }
        paragraphs.push(text)
      }
      if (paragraphs.length > 0) section.paragraphs = paragraphs
    }

    if (item.example !== undefined && item.example !== null) {
      const ex = item.example
      if (!isRecord(ex)) return { ok: false, error: `${at}的例句应为 { en, zh } 对象` }
      if (!isText(ex.en) || !ex.en.trim()) {
        return { ok: false, error: `${at}的例句缺少英文（en）` }
      }
      if (!isText(ex.zh) || !ex.zh.trim()) {
        return { ok: false, error: `${at}的例句缺少中文翻译（zh）` }
      }
      const en = ex.en.trim()
      const zh = ex.zh.trim()
      if (en.length > MAX_EN) return { ok: false, error: `${at}的例句英文超过 ${MAX_EN} 字符` }
      if (zh.length > MAX_ZH) return { ok: false, error: `${at}的例句中文超过 ${MAX_ZH} 字` }
      section.example = { en, zh }
    }

    if (item.tip !== undefined && item.tip !== null) {
      if (!isText(item.tip)) return { ok: false, error: `${at}的小贴士应为文本` }
      const tip = item.tip.trim()
      if (tip.length > MAX_TIP) {
        return { ok: false, error: `${at}的小贴士超过 ${MAX_TIP} 字` }
      }
      if (tip) section.tip = tip
    }

    // 空节（只有 heading 也算空）会把公开页渲染成一条光秃秃的标题，判为非法
    if (!section.paragraphs && !section.example && !section.tip) {
      return { ok: false, error: `${at}没有任何内容：段落/例句/小贴士至少要有一样` }
    }

    sections.push(section)
  }

  return { ok: true, sections }
}
