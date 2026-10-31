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

/**
 * 句内「念到第几个词」。
 *
 * ## 为什么不能直接按整句时长均分
 *
 * 词级时间**没有入库**（`sentence_timelines` 只有句级 start/end），所以逐词高亮
 * 只能估。原先的做法是把 `[startMs, endMs]` 按词数平均切分 —— 这在句级时间码准确、
 * 且说话均匀时是对的。但实际数据里，有些「一句话」的时间窗根本不是一句：
 *
 *   在架视频课实测：最长的单句窗口 **136.8 秒**；每词摊到 >2 秒的有 **280 句
 *   （69 个课时）**，最坏一句摊到 **33 秒/词**（小熊第五季）。
 *
 * 这种窗口通常是把「一段场景」当成了「一句台词」（含大段静音/音效），
 * 匀速摊开的效果就是字幕一个词一个词慢慢爬，跟画面里早已说完的对话完全对不上。
 *
 * ## 规则
 *
 * 按 `[150ms, 1200ms]` 夹住「每词时长」。正常句（区间均值 632ms/词）行为不变；
 * 只有明显是「静音被算进了句子」的极端窗口会把步长压到 1.2 秒 —— 结果是这句话的
 * 词**提前念完、然后停在最后一个词上**，而不是用半分钟爬完。宁可早停，也不要慢爬：
 * 早停看起来是「这句已经念完了」，慢爬看起来是「字幕坏了」。
 *
 * @param startMs 句首（缺省按 0）
 * @param endMs   句尾（缺省按 startMs，即退化成一个词）
 * @param count   词数（含标点槽位，与 `tokens` 等长）
 * @param ms      视频当前时间（毫秒）
 * @returns 正在念的词下标；未开始返回 -1；`count <= 0` 返回 -1
 */
export function spokenWordIndex(
  startMs: number | null | undefined,
  endMs: number | null | undefined,
  count: number,
  ms: number,
): number {
  if (count <= 0) return -1
  const start = startMs ?? 0
  const window = Math.max(1, (endMs ?? start) - start)
  const perWord = Math.min(1200, Math.max(150, window / count))
  const step = Math.max(1, perWord)
  const idx = Math.floor((ms - start) / step)
  if (idx < 0) return -1
  // 扫完就不再往下走：窗口里剩下的部分（静音/音效）不算「还在念字」。
  return Math.min(count - 1, idx)
}
