/**
 * 课程孵化间 · 课时分组（2026-11）。
 *
 * 独立成文件的原因和 `studio-split` 一样：切课时是**纯规则**，不碰数据库、
 * 不碰 LLM。审校台（客户端）与审核落库（服务端）必须用同一套判定 ——
 * 否则会出现「预览 4 课时、上架 1 课时」这种最难查的分裂。
 *
 * 数据形状：一串**边界**，不存「每句属于第几课时」。
 *
 *   lessons[i].start = 第 i 个课时第一句的下标（0 基）
 *
 * 于是课时 i 覆盖 `[start_i, start_{i+1})`，最后一个课时一直到最后一句。
 * 为什么不用「句 → 课时」映射：一句话拖动会让两个数组同时变；边界模型下
 * 拖拽 = 改一个整数，且天然保证「不重叠、不缺句、顺序不乱」。
 *
 * 三条不变量（`normalizeLessonDrafts` 负责守住）：
 *   ① 第一个边界恒为 0 —— 课时必须从第一句开始，不能有"没人要的句"；
 *   ② 升序且严格递增 —— 每个课时至少 1 句；
 *   ③ 边界都落在 `[0, sentenceCount)` 内 —— 句子被删/合并后不留下空课时。
 */

/** 默认每 20 句切一个课时（2026-11 用户指定）。 */
export const STUDIO_DEFAULT_LESSON_SIZE = 20

/** 课时数上限：防"每句一个课时"把练习页的目录撑成几百条。 */
export const STUDIO_MAX_LESSONS = 60

/** 课时标题长度上限（`lessons.title` 是 varchar(120)，留足余量）。 */
export const STUDIO_MAX_TITLE = 60

export interface StudioLessonDraft {
  /** 课时标题。空串在保存/落库时补默认值（`第 N 课时`）。 */
  title: string
  /** 起始句子下标（0 基，含）。第一个课时恒为 0。 */
  start: number
}

export interface StudioLessonRange extends StudioLessonDraft {
  index: number
  /** 结束下标（含）。 */
  end: number
  /** 本课时的句子数。 */
  count: number
}

export function defaultLessonTitle(index: number): string {
  return `第 ${index + 1} 课时`
}

/** 按「每 size 句一课时」切分。没有句子就没有课时（返回空数组）。 */
export function defaultLessonDrafts(
  sentenceCount: number,
  size = STUDIO_DEFAULT_LESSON_SIZE,
): StudioLessonDraft[] {
  const total = Math.max(0, Math.floor(sentenceCount))
  const step = Math.max(1, Math.floor(size))
  const out: StudioLessonDraft[] = []
  for (let start = 0; start < total && out.length < STUDIO_MAX_LESSONS; start += step) {
    out.push({ title: defaultLessonTitle(out.length), start })
  }
  return out
}

/**
 * 当前分组是否就是"默认切法"。
 *
 * 用途：句子数被批量修复改变后，判断该不该重新按 20 句切。
 * 用户手动调过边界就**不动**（他只想要自己调过的那份），
 * 没调过则跟随新句数走 —— 否则拆了 3 句后最后一个课时会变成 2 句。
 */
export function isDefaultLessonLayout(
  drafts: readonly StudioLessonDraft[],
  sentenceCount: number,
  size = STUDIO_DEFAULT_LESSON_SIZE,
): boolean {
  const def = defaultLessonDrafts(sentenceCount, size)
  if (drafts.length !== def.length) return false
  return drafts.every((d, i) => d.start === def[i].start)
}

/** 句子数变化后同步分组：默认切法跟着重算，手动切法只做合法化。 */
export function syncLessonDrafts(
  drafts: readonly StudioLessonDraft[],
  prevCount: number,
  nextCount: number,
): StudioLessonDraft[] {
  if (drafts.length === 0 || isDefaultLessonLayout(drafts, prevCount)) {
    return defaultLessonDrafts(nextCount)
  }
  return normalizeLessonDrafts(drafts, nextCount)
}

/**
 * 把任意外来数据收成合法分组。
 *
 * 宽松策略：非法项**丢**、重复边界**并**、空标题**补** —— 保存接口宁可吞掉
 * 一个坏边界，也不该让用户整页 400（他改了一小时）。
 */
export function normalizeLessonDrafts(
  input: unknown,
  sentenceCount: number,
): StudioLessonDraft[] {
  const total = Math.max(0, Math.floor(sentenceCount))
  if (total === 0) return []

  const raw = Array.isArray(input) ? input : []
  const starts: number[] = []
  const titles = new Map<number, string>()

  for (const item of raw) {
    if (!item || typeof item !== "object") continue
    const rec = item as { title?: unknown; start?: unknown }
    const start = Math.floor(Number(rec.start))
    if (!Number.isFinite(start) || start < 0 || start >= total) continue
    if (starts.includes(start)) continue
    starts.push(start)
    const title = typeof rec.title === "string" ? rec.title.trim().slice(0, STUDIO_MAX_TITLE) : ""
    if (title) titles.set(start, title)
  }

  starts.sort((a, b) => a - b)
  // ① 必须从 0 开始
  if (starts[0] !== 0) starts.unshift(0)

  // 上限：超了就只留前 N 个边界（数组已升序，截断等价于合并尾部课时）
  const capped = starts.slice(0, STUDIO_MAX_LESSONS)

  return capped.map((start, i) => ({
    start,
    title: titles.get(start) || defaultLessonTitle(i),
  }))
}

/** 展开成区间（列表渲染、落库、质量关卡都用这一份）。 */
export function lessonRanges(
  drafts: readonly StudioLessonDraft[],
  sentenceCount: number,
): StudioLessonRange[] {
  const normalized = normalizeLessonDrafts(drafts, sentenceCount)
  const total = Math.max(0, Math.floor(sentenceCount))
  return normalized.map((d, i) => {
    const next = normalized[i + 1]
    const end = next ? next.start - 1 : total - 1
    return { index: i, title: d.title, start: d.start, end, count: end - d.start + 1 }
  })
}

/** 某句落在第几个课时（找不到时退到 0，兜底不抛）。 */
export function lessonIndexOf(ranges: readonly StudioLessonRange[], sentenceIndex: number): number {
  for (let i = ranges.length - 1; i >= 0; i--) {
    if (sentenceIndex >= ranges[i].start) return i
  }
  return 0
}

/**
 * 移动第 `index` 个课时的起点（拖拽分界条 = 调这个数）。
 *
 * 允许范围是 `(上一课时起点, 下一课时起点)` 开区间，且不超过末句 ——
 * 两端各留 1 句，拖动过程中不会把相邻课时挤成 0 句。
 */
export function moveLessonBoundary(
  drafts: readonly StudioLessonDraft[],
  index: number,
  newStart: number,
  sentenceCount: number,
): StudioLessonDraft[] {
  const ranges = lessonRanges(drafts, sentenceCount)
  if (index <= 0 || index >= ranges.length) return normalizeLessonDrafts(drafts, sentenceCount)

  const prev = ranges[index - 1].start
  const next = ranges[index + 1]?.start ?? sentenceCount
  const target = Math.min(Math.max(Math.floor(newStart), prev + 1), next - 1)

  return ranges.map((r, i) => ({
    title: r.title,
    start: i === index ? target : r.start,
  }))
}

/** 在第 `sentenceIndex` 句前插入一个新边界（即把上一课时从中间切开）。 */
export function splitLessonAt(
  drafts: readonly StudioLessonDraft[],
  sentenceIndex: number,
  sentenceCount: number,
): StudioLessonDraft[] {
  const ranges = lessonRanges(drafts, sentenceCount)
  if (ranges.length === 0) return []

  const at = Math.floor(sentenceIndex)
  if (at <= 0 || at >= sentenceCount) return ranges.map(toDraft)
  if (ranges.some((r) => r.start === at)) return ranges.map(toDraft)

  const result: StudioLessonDraft[] = []
  for (const r of ranges) {
    result.push({ title: r.title, start: r.start })
    if (r.start < at && at <= r.end) {
      result.push({ title: "", start: at })
    }
  }
  // 新插入的边界没有标题 → 交给 normalize 按位置补「第 N 课时」
  return normalizeLessonDrafts(result, sentenceCount)
}

/** 把第 index 个课时并进下一个（删掉 index+1 的边界）。 */
export function mergeLessonWithNext(
  drafts: readonly StudioLessonDraft[],
  index: number,
  sentenceCount: number,
): StudioLessonDraft[] {
  const ranges = lessonRanges(drafts, sentenceCount)
  if (index < 0 || index + 1 >= ranges.length) return ranges.map(toDraft)
  return normalizeLessonDrafts(
    ranges.filter((_, i) => i !== index + 1).map(toDraft),
    sentenceCount,
  )
}

/**
 * 改课时标题。
 *
 * 这里**刻意不做 normalize**：作者清空输入框准备重打时，normalize 会立刻把空标题
 * 补成「第 N 课时」塞回输入框，光标后面的字就接在默认名之后了。空标题允许停留，
 * 保存/审核时再由 `normalizeLessonDrafts` 统一补默认名。
 */
export function renameLesson(
  drafts: readonly StudioLessonDraft[],
  index: number,
  title: string,
  sentenceCount: number,
): StudioLessonDraft[] {
  const ranges = lessonRanges(drafts, sentenceCount)
  if (index < 0 || index >= ranges.length) return ranges.map(toDraft)
  return ranges.map((r, i) => ({
    start: r.start,
    title: i === index ? title.slice(0, STUDIO_MAX_TITLE) : r.title,
  }))
}

function toDraft(r: StudioLessonRange): StudioLessonDraft {
  return { title: r.title, start: r.start }
}

/**
 * 发布前的结构校验（返回问题列表，空数组 = 通过）。
 *
 * 注意**不校验空标题**：空标题不是错误，是「用默认名」的意思（和"没传封面就用
 * 默认封面"同一条产品口径），`normalizeLessonDrafts` 已经补成「第 N 课时」。
 * 真正拦人的是「没有句子」「覆盖不全」「课时过多」这类结构性错误。
 */
export function validateLessonDrafts(
  drafts: readonly StudioLessonDraft[],
  sentenceCount: number,
): string[] {
  const issues: string[] = []
  if (sentenceCount <= 0) {
    issues.push("没有句子，无法切分课时")
    return issues
  }
  const ranges = lessonRanges(drafts, sentenceCount)
  if (ranges.length === 0) {
    issues.push("至少要有 1 个课时")
    return issues
  }
  if (ranges.length > STUDIO_MAX_LESSONS) {
    issues.push(`课时数不能超过 ${STUDIO_MAX_LESSONS} 个`)
  }
  const covered = ranges.reduce((sum, r) => sum + r.count, 0)
  if (covered !== sentenceCount) {
    issues.push(`课时覆盖了 ${covered} 句，与总句数 ${sentenceCount} 不一致`)
  }
  return issues
}
