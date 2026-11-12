/**
 * 单词课的「年级」筛选维度。
 *
 * ── 为什么年级要从标题里推，而不是读某一列 ──────────────────────────────────
 *
 * 教材同步课（`category_key='school_sync'`）把年级放在 `courses.sub_category_key`
 * （`grade_1`…`grade_9` / `high_school`），版本放在 `courses.textbook_version`。
 * 单词课（`category_key='vocabulary'`）**不是这样**：它的 `sub_category_key`
 * 表达的是词汇子类（`school_vocab` / `basic_vocab` / `exam_vocab` /
 * `practical_vocab`），没有多余的列存年级。
 *
 * 实测生产库（2026-11，只读 SELECT）：
 *   · `school_vocab` 116 门有 `textbook_version`、2 门为空；
 *   · `basic_vocab` 6 / `exam_vocab` 13 / `practical_vocab` 7，版本全为空 ——
 *     这三类本来就不是教材同步词表，没有年级是**正常**的，不该硬塞进某一册。
 *
 * 但年级在标题里是**稳定且规整**的：
 *   `【北京版】四年级上册【单词】`、`【北师大版】七年级上册【单词】`、
 *   `【北师大版】高中必修第三册【单词】`、`【重庆大学版】六年级上册【单词】`。
 * 只有一小撮非同步词表没有年级（`小学英语词汇大满贯`、`美国中小学英语词汇…`），
 * 它们归到「未分年级」，不是错误状态。
 *
 * ── 为什么用 `LIKE` 而不是内存过滤 ──────────────────────────────────────────
 *
 * 列表是服务端分页的。如果「先取一页、再在内存里筛」，第 2 页会因为前 20 条被
 * 筛掉而少给甚至给空 —— 表现为「翻到第二页就没了」，比没有筛选更糟。
 * 所以年级必须变成 SQL 条件，和分页、计数走同一套 where。
 *
 * ── 一致性的硬约束 ──────────────────────────────────────────────────────────
 *
 * `vocabGradeCondition()`（SQL）与 `parseVocabGrade()`（JS）**共用下面这张
 * `VOCAB_GRADE_FILTERS` 表**，且规则只能是「标题里包含 pattern」这一条。
 * 一旦两边各自演化出第二条规则，标签上的数字就会和点进去的列表对不上 ——
 * 那种「看起来差不多对」的 bug 最难自查（同样的教训见 `lib/course-query.ts`
 * 顶部注释）。要加规则，先改这张表。
 */

import { courses } from "@/lib/db/schema"
import { like, not, or, type SQL } from "drizzle-orm"

export interface VocabGradeFilter {
  /** 稳定的 key，出现在 URL 的 `vocabGrade` 参数里 */
  key: string
  /** 按钮文案 */
  label: string
  /** 标题里出现的字样；同时是 SQL `LIKE '%pattern%'` 的 pattern */
  pattern: string
}

/**
 * 顺序即展示顺序：小学 → 初中 → 高中。
 *
 * 刻意**不**复用 `textbook-taxonomy.ts` 的 `STAGES`：那张表用
 * `sub_category_key` 的取值（`grade_1`…）做键，而这里的键是标题字样，
 * 两件事只是**看起来**像。硬合并会让以后改教材同步的分类法时，
 * 单词课的筛选静默跟着变。
 */
export const VOCAB_GRADE_FILTERS: readonly VocabGradeFilter[] = [
  { key: "grade_1", label: "一年级", pattern: "一年级" },
  { key: "grade_2", label: "二年级", pattern: "二年级" },
  { key: "grade_3", label: "三年级", pattern: "三年级" },
  { key: "grade_4", label: "四年级", pattern: "四年级" },
  { key: "grade_5", label: "五年级", pattern: "五年级" },
  { key: "grade_6", label: "六年级", pattern: "六年级" },
  { key: "grade_7", label: "七年级", pattern: "七年级" },
  { key: "grade_8", label: "八年级", pattern: "八年级" },
  { key: "grade_9", label: "九年级", pattern: "九年级" },
  // 高中三册怎么分（必修 1-3 / 选择性必修 1-4）在标题里都有，但用户挑书时
  // 是按「高中」找的，拆开只会多出四个只有一个选项的分组。
  { key: "high_school", label: "高中", pattern: "高中" },
]

/** key → 定义；未知 key 返回 null（调用方据此不加条件）。 */
export function findVocabGrade(key: string | null | undefined): VocabGradeFilter | null {
  if (!key) return null
  return VOCAB_GRADE_FILTERS.find((g) => g.key === key) ?? null
}

/** 「没有年级」这一桶的 key。facets 与列表都必须认它，否则点进去会是全量。 */
export const VOCAB_GRADE_NONE = "__none__"

/**
 * 「没有教材版本」这一桶的 key（`textbook_version IS NULL`）。
 *
 * 与年级那个桶不是一回事：年级是从标题推的（没有列），版本是**真列**为空。
 * 共用字符串 `__none__` 只是为了让 facets 返回的两个数组结构一致，
 * 但落到 SQL 的条件完全不同（见列表接口）。
 */
export const VOCAB_VERSION_NONE = "__none__"

/**
 * 年级 → SQL 条件。未知 key 返回 `undefined`，表示「不加条件」。
 *
 * 返回 undefined 而不是恒假条件：调用方拿 `if (cond)` 就跳过，
 * 少一个 AND 子句（与 `courseSearchCondition` 同一约定）。
 *
 * `VOCAB_GRADE_NONE` 特殊：它不是「不筛」，而是「标题里一个年级字样都没有」。
 * 用 `NOT (… OR …)` 表达，与 `parseVocabGrade` 返回 null 的条件**互为补集** ——
 * 两边都从同一张表生成 pattern，所以「全部」= 各年级之和 + 未分年级。
 */
export function vocabGradeCondition(key: string | null | undefined): SQL | undefined {
  if (key === VOCAB_GRADE_NONE) {
    const all = VOCAB_GRADE_FILTERS.map((g) => like(courses.title, `%${g.pattern}%`))
    // `or()` 在 drizzle 里签名返回 `SQL | undefined`（空数组时是 undefined）。
    // 表为空 → 没有「年级字样」可排除 → 退回「不加条件」，语义上「未分年级」
    // 就是全部，仍然对。
    const anyGrade = or(...all)
    return anyGrade ? not(anyGrade) : undefined
  }
  const grade = findVocabGrade(key)
  if (!grade) return undefined
  return like(courses.title, `%${grade.pattern}%`)
}

/**
 * 标题 → 年级 key；推导不出时返回 null。
 *
 * 只做一件事：按表里的 pattern 顺序找第一个子串。**不要**在这里加
 * 「第X册」「上册/下册」之类的额外推断 —— 那些对筛选没有帮助
 * （同一册的上/下册属于同一年级），却会让它和 SQL 条件分叉。
 */
export function parseVocabGrade(title: string | null | undefined): string | null {
  if (!title) return null
  for (const grade of VOCAB_GRADE_FILTERS) {
    if (title.includes(grade.pattern)) return grade.key
  }
  return null
}

/**
 * 多选年级 → SQL 条件（「一年级 或 二年级」）。
 *
 * 单选时直接复用 `vocabGradeCondition`，两者口径才真正一致。
 */
export function vocabGradeConditionAny(keys: readonly string[]): SQL | undefined {
  const conditions = keys
    .map((k) => vocabGradeCondition(k))
    .filter((c): c is SQL => c !== undefined)
  if (conditions.length === 0) return undefined
  if (conditions.length === 1) return conditions[0]
  return or(...conditions)
}
