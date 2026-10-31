/**
 * 视频跟练的时间轴定位 —— 纯函数，无 React、无 DOM。
 *
 * ## 为什么需要它
 *
 * 视频课的每句话都有一对真实时间码（`sentence_timelines.start_ms / end_ms`），
 * 但**句与句之间大量是静音**：实测「The Monkey」77 句里 72 个间隔 > 300ms，
 * 句子区间只覆盖全片 65.5%，最大空隙 11.7 秒。
 *
 * 原先观看模式是这样推进指针的：`currentTime >= 当前句.endMs` 就把下标 +1。
 * 于是**静音一开始字幕就切到下一句**，比实际开口提前了一整段空隙 ——
 * 用户看到的就是「字幕进度和画面里说话的时间对不上」，而且因为 +1 是纯顺序推进、
 * 永不校准，一旦错位就再也回不来（跨过一句就永久差一句）。
 *
 * 现在改成按时间查表：给定视频当前毫秒数，返回「此刻该显示哪一句」。
 * 口径与拖进度条一致（那边一直是按时间查的），两处不会再各说各话。
 *
 * ## 为什么落在「已经开始、还没结束」的上一句，而不是下一句
 *
 * 静音期间应该继续显示**刚说完的那句**（字幕的常规行为：停留到被下一句替换）。
 * 若返回下一句，字幕会在静音里提前出现，又回到原来的问题。
 * 所以取「最后一个 `startMs <= ms` 的句子」，并额外用 `endMs` 兜住越界。
 */
export interface TimedSentence {
  startMs?: number | null
  endMs?: number | null
}

/**
 * 当前时刻应显示第几句。
 *
 * @param ms 视频当前时间（毫秒）
 * @param list 按 `startMs` 升序排列的句子（调用方保证顺序，接口就是按 startMs 排的）
 * @returns 下标；列表为空返回 -1。早于第一句时返回 0（避免第一句之前出现空白）。
 */
export function sentenceIndexAt(ms: number, list: readonly TimedSentence[]): number {
  if (list.length === 0) return -1
  // 二分找「最后一个 startMs <= ms」。句子数最多几百条，二分是为了让
  // 播放时每次 timeupdate（每秒约 4 次）都跑得起，不必依赖调用方缓存。
  let lo = 0
  let hi = list.length - 1
  let ans = 0
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    const start = list[mid]?.startMs ?? 0
    if (start <= ms) {
      ans = mid
      lo = mid + 1
    } else {
      hi = mid - 1
    }
  }
  return ans
}

/**
 * 是否已经播过最后一句的结尾。
 *
 * 观看模式原本靠「下标走到最后一句且越过它的 endMs」来收尾；改成按时间查表后，
 * 下标在最后的静音里不会再前进，所以收尾判定要独立出来，否则会一直"播着但不结束"。
 */
export function isPastLastSentence(ms: number, list: readonly TimedSentence[]): boolean {
  if (list.length === 0) return false
  const last = list[list.length - 1]
  const end = last?.endMs
  if (end == null) return false
  return ms >= end
}
