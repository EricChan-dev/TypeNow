/**
 * 句子文本的格式归一 —— 只修「导入时按 token 拼接」留下的痕迹，不改任何词。
 *
 * 这批脏数据是怎么来的：把 PDF/网页/字幕按 token 拼回句子时，每个 token 之间
 * 无条件补了一个空格，于是出现 `boy , and` `give up .`；另有一批是把 Markdown
 * 当正文导进来，`**overdraft**` `# 第一节` 原样落库。用户打字练习时这些空格和
 * 星号都得照着打，所以必须清掉。
 *
 * 刻意**不做**的事：
 *   · 不碰 `—` `…` `“”` 等排版符号的间距（中文排版习惯不同，误改风险高）；
 *   · 不动大小写、不补句末句号（那是内容问题，不是格式问题）；
 *   · 不合并被拆开的词（`some thing` 到底是不是 `something` 需要人判断）。
 */

/**
 * 不换行空格 U+00A0 —— 从 PDF / 网页复制出来的文本里极常见，
 * 肉眼看与普通空格一样，却是另一个字符。不先归一成普通空格，
 * 所有基于 `[ \t]` 的规则都会静默漏掉它们（线上确实还剩 1 句是这种）。
 */
const NBSP = /\u00A0/g

/** 在标点**前面**不该出现的空格：英文里这四种标点前永远不留空格。 */
const SPACE_BEFORE_PUNCT = /[ \t]+([,.!?;:])/g

/** 括号内两侧多余的空格（`( fodder , hay )` → `(fodder, hay)`）。 */
const SPACE_AFTER_OPEN = /\([ \t]+/g
const SPACE_BEFORE_CLOSE = /[ \t]+\)/g

/** Markdown 残留。 */
const MD_BOLD_STAR = /\*\*([^*]+)\*\*/g
const MD_BOLD_UNDER = /__([^_]+)__/g
/** 行首 `#` 标题与 `- ` `* ` `+ ` 列表符；只清行首，正文里的连字符不动。 */
const MD_LINE_PREFIX = /(^|\n)[ \t]*(?:#{1,6}[ \t]+|[-*+][ \t]+)/g
/** 清理后仍残留的孤立 `**` / `__`（不成对时）。 */
const MD_LEFTOVER = /\*\*|__/g

const MULTI_SPACE = /[ \t]{2,}/g

export type NormalizeKind = "punctSpace" | "markdown"

/** 返回命中的脏类型；空数组表示这条句子是干净的。 */
export function detectDirty(text: string): NormalizeKind[] {
  const hits: NormalizeKind[] = []
  if (/[ \t\u00A0]+[,.!?;:]/.test(text)) hits.push("punctSpace")
  if (/\*\*|__|(^|\n)[ \t]*#{1,6}[ \t]/.test(text)) hits.push("markdown")
  return hits
}

/**
 * 归一化一条句子。幂等：对结果再跑一次不会有变化。
 *
 * 顺序有讲究：先去掉标点前空格，再拆 Markdown —— 反过来会让 `**bold** .`
 * 变成 `bold .` 之后又留下新的标点前空格。
 */
export function normalizeSentenceText(text: string): string {
  let out = text
  // NBSP 必须先归一，否则下面基于 `[ \t]` 的规则全都看不见它
  out = out.replace(NBSP, " ")
  out = out.replace(SPACE_BEFORE_PUNCT, "$1")
  out = out.replace(SPACE_AFTER_OPEN, "(")
  out = out.replace(SPACE_BEFORE_CLOSE, ")")
  out = out.replace(MD_BOLD_STAR, "$1")
  out = out.replace(MD_BOLD_UNDER, "$1")
  out = out.replace(MD_LINE_PREFIX, "$1")
  out = out.replace(MD_LEFTOVER, "")
  out = out.replace(MULTI_SPACE, " ")
  return out.trim()
}
