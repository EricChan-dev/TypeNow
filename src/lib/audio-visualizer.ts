/**
 * 底栏声音频谱条（`.audio-visualizer > #audioCanvas`）的绘制层。
 *
 * 频谱条的绘制层，几何参数是反复调试后的定稿：
 * 画布 300×60、48 根柱、柱间距 2px、`globalAlpha 0.6`、填充 `#9ca3af`、
 * 柱高 `(value/255) * 60 * 0.6`、最小高度 4、居中、圆角 `min(barWidth/2, 1.5)`。
 *
 * ## 与 TTS 播放器接线的结构约束
 *
 * 我们的 `useTTSSettings` 每念一句都 `new Audio(blobUrl)`，不是全局复用同一个
 * `<audio>`，所以每次播放都得
 * 给新的元素建节点；旧节点必须 `disconnect()` 掉，否则每念一句就往
 * AudioContext 里挂一个永不释源的节点。
 *
 * ## 为什么用模块级单例而不是 React 组件
 *
 * AudioContext 与 canvas 都是「同一时刻只应有一份」的东西：练习页重新挂载
 * （切课、切模式）时若各自新建，浏览器会因 AudioContext 数量上限而静默失效。
 * 按仓库既有约定（`lib/sfx.ts`、`lib/hooks/useTTSSettings.ts`）用模块级单例。
 */

/** 柱子数量与画布尺寸（绘制函数里的几何参数与此处一致）。 */
const CANVAS_W = 300
const CANVAS_H = 60
const BAR_COUNT = 48
const BAR_GAP = 2
const BAR_COLOR = "#9ca3af"
/** 音频暂停多久后自动收尾（3000ms）。pause() 不触发 ended。 */
const PAUSE_GRACE_MS = 3000

let audioCtx: AudioContext | null = null
let analyser: AnalyserNode | null = null
let source: MediaElementAudioSourceNode | null = null
let attached: HTMLAudioElement | null = null

/**
 * 页面注册的「播放前接线」回调。
 *
 * 为什么需要它：频谱必须在 `<audio>` 开始播放**之前**接进 AudioContext。
 * 之前的顺序是 `play()` → `setSpeaking(true)` → effect 里再
 * `createMediaElementSource`，等于在播放途中把声音改道；iOS Safari 上这会造成
 * 一次明显的断音，严重时整段被吞掉。现在由练习页注册回调，`globalSpeak`
 * 在 `play()` 前调用，接线一次完成。
 */
let prepareHook: ((el: HTMLAudioElement) => boolean) | null = null

export function setVisualizerPrepareHook(
  hook: ((el: HTMLAudioElement) => boolean) | null,
): void {
  prepareHook = hook
}

/** 播放前调用；没有页面注册频谱时是空操作。 */
export function prepareVisualizer(el: HTMLAudioElement): void {
  prepareHook?.(el)
}

function getAudioContextCtor(): typeof AudioContext | null {
  if (typeof window === "undefined") return null
  return (
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext ??
    null
  )
}

/**
 * 在用户手势里调用：创建或恢复 AudioContext。
 *
 * iOS 的 AudioContext 必须在手势里 resume；在 `fetch` 之后、`play()` 之前
 * 才创建的话，它会一直停在 suspended。此时再把 `<audio>` 接进来，声音会被
 * 路由到一个不运行的图里 —— 表现就是「进度在走但没有声音」。
 */
export function unlockAudioContext(): void {
  const Ctor = getAudioContextCtor()
  if (!Ctor) return
  try {
    if (!audioCtx) audioCtx = new Ctor()
    if (audioCtx.state !== "running") void audioCtx.resume().catch(() => {})
  } catch { /* ignore */ }
}
let raf = 0
let freqData: Uint8Array | null = null
let canvas: HTMLCanvasElement | null = null
let ctx2d: CanvasRenderingContext2D | null = null
/**
 * 当前上下文是按哪个 devicePixelRatio 缩放的。
 *
 * 为什么必须记住：`<canvas width={600} height={120}>` 的 JSX 属性恰好等于
 * `300 * dpr(2)`，旧代码用「canvas.width !== 300*dpr 才初始化」做判据 ——
 * 在 2 倍屏（Mac/Retina）上两者相等，于是既没设 backing store、也没 scale，
 * 300×60 的图被画进 600×120 位图的左上角，显示出来就是**贴在左半边、
 * 整体偏左**。判据必须与「是否已经应用过缩放」解耦。
 */
let dprUsed = 0
/** 音频「已暂停」的起始时刻，用于兜底收尾。 */
let pausedSince = 0

function ensureGraph(el: HTMLAudioElement): AnalyserNode | null {
  if (attached === el && analyser) return analyser
  const Ctor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!Ctor) return null
  try {
    if (!audioCtx) audioCtx = new Ctor()
    // 关键：AudioContext 没跑起来时绝不能接线。iOS 在用户手势外创建的
    // AudioContext 会一直 suspended，`createMediaElementSource` 把声音接到
    // 这个不运行的图里，表现就是「进度在走但没声音」。恢复动作留给手势里的
    // `unlockAudioContext()`；这里只尝试 resume，然后放弃本次频谱。
    if (audioCtx.state !== "running") {
      void audioCtx.resume().catch(() => {})
      return null
    }
    // 换元素时必须先断开旧节点：MediaElementAudioSourceNode 一经创建就把
    // 该元素的声音接到图里，不断开就会越积越多。
    if (source) {
      try { source.disconnect() } catch { /* ignore */ }
      source = null
    }
    source = audioCtx.createMediaElementSource(el)
    if (!analyser) {
      analyser = audioCtx.createAnalyser()
      analyser.fftSize = 256
    }
    source.connect(analyser)
    analyser.connect(audioCtx.destination)
    attached = el
    pausedSince = 0
    return analyser
  } catch {
    // 元素已经被别的 AudioContext 接过（同一元素只能 createMediaElementSource
    // 一次），或浏览器不支持 Web Audio —— 静默降级为「只有声音、没有频谱」。
    return null
  }
}

/**
 * 取得（必要时重建）画布上下文，并按 devicePixelRatio 设好 backing store 与坐标系。
 *
 * 两个必须处理的边界：
 *  · 2 倍屏：JSX 的 width/height 属性（600×120）与 CSS 尺寸（300×60）不是同一坐标系，
 *    必须 setTransform(dpr) 后按 CSS 像素绘制，否则内容只占左上角；
 *  · 练习页重挂载 / 显示器 DPR 变化：旧 canvas 元素已脱离文档、或缩放系数过期，
 *    都要重新取元素并重设变换（backing store 赋值会重置上下文状态）。
 */
/** 只依赖 canvas 的最小接口，便于在 node 单测里用假对象验证缩放逻辑。 */
interface Canvas2DLike {
  width: number
  height: number
  style: { width: string; height: string }
  getContext: (id: "2d") => { setTransform: (a: number, b: number, c: number, d: number, e: number, f: number) => void } | null
}

/**
 * 把画布的 backing store 与坐标系对齐到 CSS 尺寸 × dpr。
 *
 * 关键：**即使 width 已经等于 300×dpr，也必须应用 setTransform(dpr)**。
 * JSX 把 canvas 写成 width={600} height={120}，在 2 倍屏上它恰好等于
 * `300*2`，旧代码用「尺寸不等才初始化」当判据，于是缩放从未应用 ——
 * 300×60 的图被画进左上角，频谱条整体偏左（用户反馈「没有水平居中」）。
 * 独立成导出函数是为了让这条判据有单测覆盖，不必真的跑浏览器。
 */
export function prepareCanvas(canvas: Canvas2DLike, dpr: number): void {
  const w = Math.round(CANVAS_W * dpr)
  const h = Math.round(CANVAS_H * dpr)
  if (canvas.width !== w) canvas.width = w
  if (canvas.height !== h) canvas.height = h
  canvas.style.width = `${CANVAS_W}px`
  canvas.style.height = `${CANVAS_H}px`
  // setTransform 而不是 scale：重设 width/height 会重置矩阵，DPR 变化时
  // 重复 scale 会把图形越缩越小。
  canvas.getContext("2d")?.setTransform(dpr, 0, 0, dpr, 0, 0)
}

function ensureCanvasContext(): CanvasRenderingContext2D | null {
  // 每帧都 getElementById 太浪费：缓存元素只要还挂在文档上就复用，
  // 练习页重挂载（切课/切模式）后 isConnected 变 false，再重新取。
  const cached = canvas && canvas.isConnected ? canvas : null
  const el = cached ?? (document.getElementById("audioCanvas") as HTMLCanvasElement | null)
  if (!el) return null
  if (el !== canvas) {
    canvas = el
    ctx2d = null
    dprUsed = 0
  }
  if (!ctx2d) {
    ctx2d = el.getContext("2d")
    if (!ctx2d) return null
  }
  const dpr = window.devicePixelRatio || 1
  if (dprUsed !== dpr) {
    prepareCanvas(el, dpr)
    dprUsed = dpr
  }
  return ctx2d
}

let visualizerStyle: "bars" | "wave" | "dots" = "bars"

export function setVisualizerStyle(style: "bars" | "wave" | "dots"): void {
  visualizerStyle = style
}

function paint() {
  const context = ensureCanvasContext()
  if (!context || !canvas) return
  if (!analyser) return

  const bufferLength = analyser.frequencyBinCount
  if (!freqData || freqData.length !== bufferLength) {
 // 用裸 Uint8Array 按 frequencyBinCount 取数。
    freqData = new Uint8Array(bufferLength)
  }
  analyser.getByteFrequencyData(freqData as Uint8Array<ArrayBuffer>)

  const barWidth = (CANVAS_W - (BAR_COUNT - 1) * BAR_GAP) / BAR_COUNT
  context.clearRect(0, 0, CANVAS_W, CANVAS_H)
  context.globalAlpha = 0.65
  context.fillStyle = BAR_COLOR
  context.strokeStyle = BAR_COLOR

  if (visualizerStyle === "wave") {
    context.lineWidth = 2
    context.beginPath()
    for (let i = 0; i < BAR_COUNT; i++) {
      const dataIndex = Math.floor((i * (bufferLength / 2.5)) / BAR_COUNT)
      const value = freqData[dataIndex]
      const amp = (value / 255) * CANVAS_H * 0.42
      const x = i * (barWidth + BAR_GAP) + barWidth / 2
      const y = CANVAS_H / 2 + (i % 2 === 0 ? -amp : amp)
      if (i === 0) context.moveTo(x, y)
      else context.lineTo(x, y)
    }
    context.stroke()
    return
  }

  context.beginPath()
  for (let i = 0; i < BAR_COUNT; i++) {
    const dataIndex = Math.floor((i * (bufferLength / 2.5)) / BAR_COUNT)
    const value = freqData[dataIndex]
    const barHeight = (value / 255) * CANVAS_H * 0.6
    const x = i * (barWidth + BAR_GAP)
    if (visualizerStyle === "dots") {
      const r = Math.max(2, Math.min(barWidth * 0.8, 2 + (value / 255) * 4))
      const y = CANVAS_H / 2 - (value / 255) * (CANVAS_H * 0.25)
      const cx = x + barWidth / 2
      context.moveTo(cx + r, y)
      context.arc(cx, y, r, 0, Math.PI * 2)
      continue
    }
 // y 用未夹紧的 barHeight 算，但绘制高度夹到至少 4px。
    const y = (CANVAS_H - barHeight) / 2
    const h = Math.max(barHeight, 4)
    const radius = Math.min(barWidth / 2, 1.5)
    if (typeof context.roundRect === "function") context.roundRect(x, y, barWidth, h, radius)
    else context.rect(x, y, barWidth, h)
  }
  context.fill()
}

function loop() {
  // 音频已经停下超过 3s 就自己收尾：pause() 不触发 ended，若只靠外部
  // 调 stopVisualizer，遇到「播放被打断」的路径会让 rAF 永远转下去。
  if (attached && attached.paused && !attached.seeking) {
    if (!pausedSince) pausedSince = Date.now()
    else if (Date.now() - pausedSince > PAUSE_GRACE_MS) {
      stopVisualizer()
      return
    }
  } else {
    pausedSince = 0
  }
  paint()
  raf = requestAnimationFrame(loop)
}

/**
 * 播放前把 `<audio>` 接进频谱，返回是否接上。
 *
 * 只应在 `audio.play()` 之前调用：等播放开始后再 `createMediaElementSource`
 * 等于中途改道，iOS 上会断音。接不上（AudioContext 尚未在手势里解锁）时
 * 返回 false，调用方照常播放，只是没有频谱。
 */
export function attachVisualizer(el: HTMLAudioElement): boolean {
  return ensureGraph(el) !== null
}

/**
 * 开始绘制。`el` 是当前正在播的 `<audio>`；传 null 表示只清空、不接线。
 * 幂等：重复调用不会叠加 rAF。
 */
export function startVisualizer(el: HTMLAudioElement | null): void {
  if (el) {
    // 播到一半才发现接不上就别再起 rAF；否则空转且画不出任何东西。
    if (!ensureGraph(el)) return
  } else if (!analyser) {
    return
  }
  if (raf) return
  raf = requestAnimationFrame(loop)
}

/** 停止绘制并清空画布。安全重复调用。 */
export function stopVisualizer(): void {
  if (raf) {
    cancelAnimationFrame(raf)
    raf = 0
  }
  const context = ensureCanvasContext()
  if (context && canvas) context.clearRect(0, 0, CANVAS_W, CANVAS_H)
  pausedSince = 0
  // 保留 analyser/canvas 引用以复用；只断开当前元素。
  if (source) {
    try { source.disconnect() } catch { /* ignore */ }
    source = null
  }
  attached = null
}

/** 测试与热重载用：彻底释放 AudioContext。 */
export function disposeVisualizer(): void {
  stopVisualizer()
  if (source) {
    try { source.disconnect() } catch { /* ignore */ }
  }
  source = null
  attached = null
  analyser = null
  canvas = null
  ctx2d = null
  dprUsed = 0
  freqData = null
  if (audioCtx) {
    void audioCtx.close().catch(() => {})
    audioCtx = null
  }
}
