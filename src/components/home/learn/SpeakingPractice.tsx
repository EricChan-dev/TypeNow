"use client"

/**
 * 口语跟读模式。
 *
 * ── 它在页面里的位置 ────────────────────────────────────────────────────────
 *
 * 本组件**不重造外壳**：作为 `DictationPractice` 里 `main#practiceContent`
 * 的内容渲染（见那边的 `mode` 分支），顶栏、底部工具栏、进度条、计时器
 * 全部照旧。这一点很重要：另起一个满屏组件会让顶栏/底栏/模式切换器全部消失。
 *
 * ── 三处关键设计 ──────────────────────────────────────────────────────────
 *
 * 1. **评测后端是有道。** 走既有的 `POST /api/youdao/evaluate`
 *    （`lib/pronunciation.ts` 已把响应映射成 0–100 的
 *    总分/准确度/流畅度/完整度 + 逐词分）。因此：
 *      · 不做流式帧上传，直接走 HTTP，录完再评；
 *      · 逐词分直接来自结构化 JSON —— 换算细节收敛在
 *        `lib/speaking-score.ts` 的注释里。
 * 界面与文案保持与站内其他练习模式同一套观感。
 *
 * 2. **没有真正的「连接」阶段。** 没有连接可建，
 * `'connecting'` 只在「查额度」的这段异步里短暂出现，文案就是
 *    「正在连接服务...」。绝不省略这个状态：省了的话按钮在查额度的空窗里
 *    是可点的，连点会开两次录音。
 *
 * 3. **额度来源是自己的只读接口。**
 *    打 `GET /api/youdao/evaluate/limit`（见该路由的注释：它**只读不消费**，
 * 与 evaluate 路由共用同一个额度桶）。放行口径与 evaluate 路由一致 —— 只认会员身份，
 *    在这里显示「无限次」而路由照旧 429 就是界面撒谎。
 *
 * ── 为什么录音链路复用了 `lib/recorder.ts` ──────────────────────────────────
 *
 * 音频必须与内联口语条（`InlineSpeakingBar.tsx`）产出**同一种**东西：
 * 16k / 16bit / 单声道 WAV（有道只收这个格式）。重采样、mimeType 协商、
 * 权限诊断这些决定点都已经收在 `lib/recorder.ts` 里，两处各抄一份必然漂移
 * —— 同一句话在两个入口评出不同的分。这里只保留口语模式**独有**的部分：
 * 中央大按钮、声波可视化、VAD 自动停止、评测结果卡片。
 */

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react"
import { toast } from "sonner"
import { UpgradeCta } from "@/components/home/UpgradeCta"
import { PracticeImage } from "@/components/home/learn/PracticeImage"
import { getPracticeSettingsSnapshot } from "@/lib/practice-settings"
import type { ResolvedPracticeImage } from "@/lib/practice-image"
import { globalSpeak, stopSpeaking } from "@/lib/hooks/useTTSSettings"
import { buildWordPhoneticMap, phoneticForToken } from "@/lib/slot-phonetics"
import type { Word } from "@/types"
import {
  blobToEvaluateWavBase64,
  detectRecordingSupport,
  MAX_RECORD_MS,
  micErrorMessage,
  pickMimeType,
  requestEvaluate,
  REQUEST_TIMEOUT_MS,
} from "@/lib/recorder"
import {
  describeEvaluateFailure,
  isYoudaoSuccess,
  mapYoudaoEvaluate,
  type EvaluateResult,
} from "@/lib/pronunciation"
import {
  buildSpeakingLimitMessage,
  formatSpeakingClock,
  getFeedbackMessage,
  getScoreColor,
  getSpeakingScoreLevel,
  mapEvaluateToSpeakingWords,
  speakingWordStatus,
  type SpeakingWordDetail,
} from "@/lib/speaking-score"
import { playTick } from "@/lib/sfx"

const TAG = "[SpeakingPractice]"

const TOUCH_MEDIA_QUERY = "(hover: none), (pointer: coarse)"
const subscribeTouchMedia = (onChange: () => void) => {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return () => {}
  const mq = window.matchMedia(TOUCH_MEDIA_QUERY)
  mq.addEventListener?.("change", onChange)
  return () => mq.removeEventListener?.("change", onChange)
}
const getTouchSnapshot = () =>
  typeof window !== "undefined" &&
  typeof window.matchMedia === "function" &&
  window.matchMedia(TOUCH_MEDIA_QUERY).matches
const getTouchServerSnapshot = () => false

/** 开录/停录按钮的物理去抖，单位毫秒（防连点双开）。 */
const TOGGLE_DEBOUNCE_MS = 250
/** 额度缓存 TTL。 */
const LIMIT_CACHE_TTL_MS = 15_000
/** VAD 三阈值（人声阈值/最短录音时长/静音判定时长）。 */
const VAD_VOICE_THRESHOLD = 15
const VAD_MIN_RECORD_MS = 1000
const VAD_SILENCE_MS = 1500
/** 声波条数量。 */
const VISUALIZER_BARS = 20
/** 条高区间（px）：4/60。 */
const BAR_MIN_HEIGHT = 4
const BAR_MAX_HEIGHT = 60

/**
 * 分数环的弧线路径（`viewBox="0 0 36 36"`、r=15.9155 → 周长正好 100，
 * 所以 `stroke-dasharray` 可以直接喂百分数，见 `SCORE_RING_CIRCUMFERENCE`）。
 * 抽成常量是因为背景弧和进度弧必须是**同一条**路径，抄两份迟早会漂。
 */
const RING_PATH =
  "M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"

/**
 * 「需要重读」最多列几个词。
 *
 * 诊断区只有一行：超过 3 个用户就不会去逐个重读了，这时候补一句
 * 「等 N 个词」比继续堆 chip 有用。按分数从低到高取，先修最拖分的那几个。
 */
const WEAK_WORD_LIMIT = 3

type Status = "idle" | "connecting" | "recording" | "processing"

interface LimitState {
  allowed: boolean
  /**
   * 会员／合伙人不限次数（2026-11-19）。为 true 时 `used / maxCount / remaining`
   * 都是 null —— 不是 0，因为「剩 0 次」和「没有次数这个概念」在界面上必须
   * 长得不一样，用 0 兜底会渲染出「今日 0/0 次」这种自相矛盾的话。
   */
  unlimited: boolean
  used: number | null
  maxCount: number | null
  remaining: number | null
  message: string
  needUpgrade: boolean
  /** 钻石兜底口径（2026-10）：超额后会员能否继续（钻石余额 ≥ diamondCost）；免费用户恒 false */
  canPayWithDiamonds: boolean
  diamondBalance: number
  diamondCost: number
}

/**
 * 拉取额度。**纯函数、不碰 React state** —— 模块级而不是组件内。
 *
 * 拆出来是为了绕开 `react-hooks/set-state-in-effect`：那条规则会**穿透**
 * 被调用的函数去追 `setState`，所以只要挂载 effect 直接调用一个内部
 * `setLimit` 的 `refreshLimit`，就会被判成「在 effect 体内同步 setState」。
 * 把「取数据」与「落状态」分开后，effect 里只剩 `promise.then(落状态)`，
 * 落状态发生在回调里、不在 effect 体内，规则与运行时语义都干净：
 * 首帧先渲染「未知额度」，数据回来再补 —— 这本就是外部系统订阅该有的样子。
 */
async function fetchEvaluateLimit(): Promise<LimitState | null> {
  try {
    const res = await fetch("/api/youdao/evaluate/limit")
    if (!res.ok) return null
    const data = (await res.json()) as Partial<LimitState>
    return {
      allowed: data.allowed !== false,
      unlimited: data.unlimited === true,
      used: data.used === null || data.used === undefined ? null : Number(data.used),
      maxCount: data.maxCount === null || data.maxCount === undefined ? null : Number(data.maxCount),
      remaining:
        data.remaining === null || data.remaining === undefined ? null : Number(data.remaining),
      message: typeof data.message === "string" ? data.message : "",
      needUpgrade: data.needUpgrade === true,
      canPayWithDiamonds: data.canPayWithDiamonds === true,
      diamondBalance: Number(data.diamondBalance ?? 0),
      diamondCost: Number(data.diamondCost ?? 0),
    }
  } catch (err) {
    console.error(`${TAG} 查询评测额度失败:`, err)
    return null
  }
}

export function SpeakingPractice({
  text,
  translation,
  sentenceId,
  sentenceWords,
  showPhonetics = false,
  image = null,
  onResult,
  onAdvance,
  onReplay,
  onRecordingStart,
  feedbackMode = "inline",
}: {
 /** 当前句英文原文。 */
  text: string
 /** 当前句中文翻译；为空时**整块不渲染**。 */
  translation: string
  /** 练习项 id，透传给评分的落库字段。 */
  sentenceId: string
  /** 本句词表，用于逐词音标（与评分返回的 `words` 状态区分）。 */
  sentenceWords?: Word[] | null
  /** 是否在英文每个词下方显示音标（缺音标的词留白）。 */
  showPhonetics?: boolean
  /**
   * 本句配图（2026-11 用户要求「口语模式也可以选是否展示配图」）。
   *
   * **由父组件决定要不要给**：开关是设置里那条 `sentenceImage`，与听写共用同一个
   * 偏好；这里只管画，不读 localStorage —— 偏好读写集中在 DictationPractice
   * 一处，两个模式才不会各存一份、各说各话。
   *
   * null / 不传 = 不显示（没有可用图时父组件也是给 null）。
   */
  image?: ResolvedPracticeImage | null
  /**
   * 评测成功回调。分数阈值（≥70 记完成 / ≥80 成功音效）由父组件判定 ——
   * 那两个阈值牵动的是进度上报与用户偏好（彩蛋开关），不属于本组件的职责。
   */
  onResult: (score: number) => void
 /** Enter 切下一句。 */
  onAdvance: () => void
  /**
   * 评分卡怎么摆：
   *   · `inline`（默认）—— 就地在句子下方展开，文本课练习页用的就是这个；
   *   · `modal`  —— 居中弹层 + 遮罩。视频课的练习区只有画面下方一条，评分卡
   *     原地展开会把句子和频谱挤成一团（用户 2026-11 反馈「内容挤压太厉害」）。
   * 逻辑完全一样，只是壳不同 —— 所以是同一个组件上的一个开关，不是两套实现。
   */
  /** 播放当前句原音；视频课由父组件接管并回放原视频片段。 */
  onReplay?: () => void
  /** 开始录音前通知父组件，避免原音回放继续被麦克风录入。 */
  onRecordingStart?: () => void
  feedbackMode?: "inline" | "modal"
}) {
  /** 逐词音标查表（按归一化词形；标点/大小写不影响）。 */
  const wordPhonetics = useMemo(() => buildWordPhoneticMap(sentenceWords), [sentenceWords])
  const isTouch = useSyncExternalStore(
    subscribeTouchMedia,
    getTouchSnapshot,
    getTouchServerSnapshot,
  )
  const [status, setStatus] = useState<Status>("idle")
  const [elapsed, setElapsed] = useState(0)
  const [result, setResult] = useState<EvaluateResult | null>(null)
  const [words, setWords] = useState<SpeakingWordDetail[] | null>(null)
  /**
   * 三个维度条的宽度**延迟 100ms** 才落值。
   *
   * 这不是随手写的延迟：`practice-ui-tuning.css` 里的 `.sfc-bar i` 带
   * `transition: width 0.5s ease`，而卡片与它是同时从 `display:none` 变为可见的。
   * 同一帧里既显示又设宽度，浏览器会把起始宽度当成目标宽度、**不做过渡** ——
   * 用户看到的是三条瞬间填满的进度条，而不是从 0 涨上去。
   * （旧卡片用的是 `.progress-fill`，过渡时长同样是 0.5s；换类名时别把这条
   * 时序前提一起丢掉。）
   */
  const [barScores, setBarScores] = useState<{
    accuracy: number | null
    fluency: number | null
    integrity: number | null
  } | null>(null)
  const [limit, setLimit] = useState<LimitState | null>(null)

  // ── refs ──────────────────────────────────────────────────────────────────
  const recorderRef = useRef<MediaRecorder | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const chunksRef = useRef<Blob[]>([])
  /** 卸载或重开时置位：让 onstop 知道这次录音已作废，不要发起评分。 */
  const discardRef = useRef(false)
  const abortRef = useRef<AbortController | null>(null)
  const capTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const tickTimerRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const lastToggleRef = useRef(0)
  const spaceDownRef = useRef(false)
  const statusRef = useRef<Status>("idle")

  // 频谱 + VAD
  const audioCtxRef = useRef<AudioContext | null>(null)
  const analyserRef = useRef<AnalyserNode | null>(null)
  const rafRef = useRef<number | null>(null)
  const barsRef = useRef<HTMLDivElement | null>(null)
  const startTimeRef = useRef(0)
  const vadLastVoiceRef = useRef(0)
  const vadDetectedRef = useRef(false)

 // 额度缓存（值 + 取值时间戳）
  const limitRef = useRef<LimitState | null>(null)
  const limitAtRef = useRef(0)

  const support = useRef(detectRecordingSupport()).current

  useEffect(() => {
    statusRef.current = status
  }, [status])

  /*
    换句时「上一句的评分还在」的问题（用户 2026-11 实测：切到下一句，画面上
    还是上一句的词和分数）**不在这里用 effect 清**：
    父组件给本组件挂了 `key={sentenceId}`，换句即重挂，所有状态天然归零。
    写成 effect 反而会踩 `react-hooks/set-state-in-effect`（在 effect 里同步
    setState 会引发级联渲染），而且「重挂」比「手动清五个 state」更难漏。
  */

  // ── 额度查询（只读，不消费） ────────────────────────────────────────────────
  const refreshLimit = useCallback(async (force: boolean): Promise<LimitState | null> => {
    const now = Date.now()
    if (!force && limitRef.current && now - limitAtRef.current < LIMIT_CACHE_TTL_MS) {
      return limitRef.current
    }
    const next = await fetchEvaluateLimit()
    if (!next) return null
    limitRef.current = next
    limitAtRef.current = Date.now()
    setLimit(next)
    return next
  }, [])

  useEffect(() => {
    let alive = true
    void fetchEvaluateLimit().then((next) => {
      if (!alive || !next) return
      limitRef.current = next
      limitAtRef.current = Date.now()
      setLimit(next)
    })
    return () => {
      alive = false
    }
  }, [])

  // ── 频谱 / VAD ────────────────────────────────────────────────────────────
  const resetBars = useCallback(() => {
    const bars = barsRef.current?.children
    if (!bars) return
    for (let i = 0; i < bars.length; i++) {
      ;(bars[i] as HTMLElement).style.height = `${BAR_MIN_HEIGHT}px`
    }
  }, [])

  /**
   * 停掉可视化并**释放麦克风**。录音与频谱共用同一个 MediaStream，
   * 所以两者必须一起收尾，否则麦克风指示灯会一直亮着。
   */
  const stopVisualization = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current)
      rafRef.current = null
    }
    if (tickTimerRef.current) {
      clearInterval(tickTimerRef.current)
      tickTimerRef.current = null
    }
    analyserRef.current = null
    const ctx = audioCtxRef.current
    audioCtxRef.current = null
    if (ctx) void ctx.close().catch(() => {})
    streamRef.current?.getTracks().forEach((t) => t.stop())
    streamRef.current = null
    resetBars()
  }, [resetBars])

  const stopRecording = useCallback(() => {
    const rec = recorderRef.current
    if (rec && rec.state === "recording") {
      try {
        rec.stop()
      } catch {
        /* 已经停了 */
      }
    }
  }, [])

  const clearTimers = useCallback(() => {
    if (capTimerRef.current) {
      clearTimeout(capTimerRef.current)
      capTimerRef.current = null
    }
    if (tickTimerRef.current) {
      clearInterval(tickTimerRef.current)
      tickTimerRef.current = null
    }
  }, [])

  // ── 开始录音 ──────────────────────────────────────────────────────────────
  const startRecording = useCallback(async () => {
    if (!support.ok) {
      toast.error(support.reason ?? "此浏览器不支持录音")
      return
    }

    // 互斥：参考音必须先停。否则扬声器外放会被麦克风采进去，评出虚高的分。
    onRecordingStart?.()
    stopSpeaking()

 // 查额度。用缓存（15s）—— 避免每次开录都打一次接口。
    // 「connecting」这个状态是必须的：不加的话按钮在 await 期间仍可点，
    // 连点会开出第二路录音而第一路的 onstop 没人接。
    setStatus("connecting")
    const state = await refreshLimit(false)
    if (statusRef.current !== "connecting") return // 期间被取消/卸载
    // 额度用完仍放行两种情况之外的拦截：会员钻石够时可继续录 ——
    // 服务端会在超额时自动扣钻（响应带 diamondsSpent），这里拦下来
    // 只是让用户白点一次按钮。
    if (state && !state.allowed && !state.canPayWithDiamonds) {
      setStatus("idle")
      return
    }

    let stream: MediaStream
    try {
      const enhance = getPracticeSettingsSnapshot().recordingEnhance
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: enhance,
          noiseSuppression: enhance,
          autoGainControl: enhance,
        },
      })
    } catch (err) {
      // 需要 await：要读一次站点权限状态才能判断到底是「站点被拒」
      // 还是「站点已允许、系统层面拦住了」。
      const msg = await micErrorMessage(err, TAG)
      setStatus("idle")
      toast.error(msg)
      return
    }

    const mime = pickMimeType()
    let recorder: MediaRecorder
    try {
      // 协商出来的 mimeType 才传，拿不到就让浏览器用默认容器，而不是硬编码
      // 一个该浏览器不支持的（Safari 会直接抛错）。
      recorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream)
    } catch (err) {
      console.error(`${TAG} MediaRecorder 构造失败:`, err)
      stream.getTracks().forEach((t) => t.stop())
      setStatus("idle")
      toast.error("此浏览器不支持录音，请在电脑上用 Chrome / Edge 练习。")
      return
    }

    streamRef.current = stream
    recorderRef.current = recorder
    chunksRef.current = []
    discardRef.current = false

 // 重新开录：清掉上一轮的结果与逐词标注（结果卡片随之消失）。
    setResult(null)
    setWords(null)
    setBarScores(null)

    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunksRef.current.push(e.data)
    }

    recorder.onstop = async () => {
      clearTimers()
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current)
        rafRef.current = null
      }
      if (discardRef.current) {
        stopVisualization()
        return
      }

      if (chunksRef.current.length === 0) {
        stopVisualization()
        setStatus("idle")
        toast.error("没有录到声音，请确认麦克风可用后重试。")
        return
      }

      setStatus("processing")
      const controller = new AbortController()
      abortRef.current = controller
      const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)

      try {
        const blob = new Blob(chunksRef.current, { type: mime ?? "audio/webm" })
        let wav: string
        try {
          wav = await blobToEvaluateWavBase64(blob)
        } catch (err) {
          console.error(`${TAG} 音频转码失败:`, err)
          toast.error("录音格式无法处理，请更新浏览器后重试。")
          return
        }

        const outcome = await requestEvaluate(wav, text, sentenceId, controller.signal)
        if (!outcome.ok) {
          const view = describeEvaluateFailure(outcome.status, outcome.payload, {
            timedOut: outcome.timedOut,
          })
          toast.error(`${view.title}：${view.detail}`)
          return
        }
        // 服务端成功分支直接回 `EvaluateResult`。仍然过一遍 `mapYoudaoEvaluate`：
        // 万一路由以后改成透传有道原始响应，这里能识别而不是渲染出一堆 undefined。
        const mapped = isYoudaoSuccess(outcome.data) ? mapYoudaoEvaluate(outcome.data) : null
        const data = mapped ?? (outcome.data as EvaluateResult)

        // 超额兜底扣了钻石必须立刻告诉用户（不提示等于悄悄扣钱）；
        // 0 = 走的是每日额度，不提示。
        const diamondsSpent = (outcome.data as { diamondsSpent?: number } | null)?.diamondsSpent ?? 0
        if (diamondsSpent > 0) toast.info(`今日额度已用完，本次消耗 ${diamondsSpent} 颗钻石`)

        setResult(data)
        setWords(mapEvaluateToSpeakingWords(data))
 // 逐词分立即落，三个维度条延迟 100ms 才涨上去（见 barScores 的注释）。
        setTimeout(() => {
          setBarScores({
            accuracy: data.accuracy,
            fluency: data.fluency,
            integrity: data.integrity,
          })
        }, 100)

        if (data.score >= 80) toast.success(`发音评分 ${data.score} 分`, { duration: 2000 })
        // 阈值判定交给父组件（≥70 记完成 / ≥80 成功音效）。
        onResult(data.score)
      } catch (err) {
        console.error(`${TAG} 评测失败:`, err)
        const view = describeEvaluateFailure(null, null)
        toast.error(`${view.title}：${view.detail}`)
      } finally {
        clearTimeout(timeoutId)
        abortRef.current = null
        stopVisualization()
        setStatus("idle")
        // 刚消费掉一次额度，强制重查 —— 命中最后一次时卡片要立刻出现。
        void refreshLimit(true)
      }
    }

    recorder.start()
    setStatus("recording")
    setElapsed(0)
    startTimeRef.current = Date.now()
    vadLastVoiceRef.current = Date.now()
    vadDetectedRef.current = false

 // 开录提示音：用 sfx 合成，不依赖任何音频文件资源。
    playTick()

    /*
      ⚠️ 计时器必须在**任何 await 之前**武装。
      `startRecording` 是 async 的，下面那段 WebAudio 初始化里有 await
      （`ctx.resume()`）；一旦它不 settle（headless 或没有用户手势上下文时
      就会这样），函数后半段永远不执行 —— 包括这里的 10 秒保底停录。
      实测过：探针里录音跑了 30 秒以上都没被截停。
      保底计时器是「麦克风不会一直开着」的最后一道闸，它不能排在任何可能
      挂起的 await 后面。
    */
    tickTimerRef.current = setInterval(() => {
      setElapsed(Math.floor((Date.now() - startTimeRef.current) / 1000))
    }, 1000)
    capTimerRef.current = setTimeout(() => stopRecording(), MAX_RECORD_MS)

    // 频谱 + VAD。合并成一个 rAF 循环：两者都要读 analyser，分成两个循环
    // 会在同一帧里读两次、还各自维护自己的 rAF id。
    const AudioCtor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (AudioCtor) {
      try {
        const ctx = new AudioCtor()
        // **不 await**：`resume()` 在没有用户手势上下文时可能永不 settle，
        // 而那会把整个 startRecording 卡死（录音已经在跑了，只是频谱起不来）。
        // 频谱只是装饰，不值得赌上一个挂起的 promise。
        if (ctx.state === "suspended") void ctx.resume().catch(() => {})
        const source = ctx.createMediaStreamSource(stream)
        const analyser = ctx.createAnalyser()
        analyser.fftSize = 256
        analyser.smoothingTimeConstant = 0.8
        source.connect(analyser)
        audioCtxRef.current = ctx
        analyserRef.current = analyser

        const data = new Uint8Array(analyser.frequencyBinCount)
 // 声波条取点口径：
        // 只用前半段频谱（`length / 2`），等距取样。
        const usableLength = Math.floor(data.length / 2)
        const step = Math.max(1, Math.floor(usableLength / VISUALIZER_BARS))

        const animate = () => {
          const a = analyserRef.current
          if (!a) return
          a.getByteFrequencyData(data)

          const bars = barsRef.current?.children
          if (bars) {
            for (let i = 0; i < bars.length; i++) {
              const val = data[i * step] ?? 0
              ;(bars[i] as HTMLElement).style.height = `${Math.max(
                BAR_MIN_HEIGHT,
                (val / 255) * BAR_MAX_HEIGHT,
              )}px`
            }
          }

          // VAD：检测到人声就刷新时间戳；此后静音超过阈值即认为读完了。
          let sum = 0
          for (let i = 0; i < data.length; i++) sum += data[i]
          const avg = sum / data.length
          const now = Date.now()
          if (avg > VAD_VOICE_THRESHOLD) {
            vadLastVoiceRef.current = now
            vadDetectedRef.current = true
          }
          if (
            vadDetectedRef.current &&
            now - startTimeRef.current > VAD_MIN_RECORD_MS &&
            now - vadLastVoiceRef.current > VAD_SILENCE_MS
          ) {
 // 先置「处理中」再停录音，让界面立即从录音态切走。
            setStatus("processing")
            stopRecording()
            return
          }
          rafRef.current = requestAnimationFrame(animate)
        }
        rafRef.current = requestAnimationFrame(animate)
      } catch (err) {
        // 频谱只是装饰，拿不到 analyser 不该让录音失败。
        console.error(`${TAG} 频谱初始化失败:`, err)
      }
    }
  }, [
    clearTimers,
    onRecordingStart,
    onResult,
    refreshLimit,
    sentenceId,
    stopRecording,
    stopVisualization,
    support,
    text,
  ])

  const toggle = useCallback(() => {
    const now = Date.now()
    if (now - lastToggleRef.current < TOGGLE_DEBOUNCE_MS) return
    lastToggleRef.current = now

    if (statusRef.current === "recording") {
      stopRecording()
      return
    }
    if (statusRef.current === "connecting" || statusRef.current === "processing") return
    void startRecording()
  }, [startRecording, stopRecording])

  // ── 键盘：Space 开关录音、Enter 切下一句 ────────────────────────────────────
  //
 // Space 与 Enter 在同一个监听里各管一摊：
  // 都跳过输入框、都要求没有其它修饰键。
  // Enter 的守卫尤其重要 —— 录音/连接中切句会让评测结果挂到下一句上。
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const el = document.activeElement as HTMLElement | null
      const tag = el?.tagName
      if (tag === "INPUT" || tag === "TEXTAREA" || el?.isContentEditable) return
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return

      if (e.key === "Enter") {
        if (statusRef.current === "recording" || statusRef.current === "connecting") return
        e.preventDefault()
        onAdvance()
        return
      }
      if (e.code !== "Space") return
      e.preventDefault()
      if (e.repeat || spaceDownRef.current) return
      spaceDownRef.current = true
      toggle()
    }
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === "Space") spaceDownRef.current = false
    }
    document.addEventListener("keydown", onKeyDown)
    document.addEventListener("keyup", onKeyUp)
    return () => {
      document.removeEventListener("keydown", onKeyDown)
      document.removeEventListener("keyup", onKeyUp)
    }
  }, [onAdvance, toggle])

  // 卸载即释放麦克风。少了这段，录着音切模式/退出页面，麦克风会一直被占用。
  useEffect(() => {
    return () => {
      discardRef.current = true
      clearTimers()
      abortRef.current?.abort()
      const rec = recorderRef.current
      if (rec && rec.state === "recording") {
        try {
          rec.stop()
        } catch {
          /* 已经停了 */
        }
      }
      stopVisualization()
    }
  }, [clearTimers, stopVisualization])

  // ── 派生展示状态 ──────────────────────────────────────────────────────────
  const busy = status === "connecting" || status === "processing"
  // 阻断式「次数用完」卡片只对真正无法继续的情况展示：会员钻石够时还能
  // 继续录（服务端自动扣钻），只换提示文案，不拦人 —— 否则卡片撒谎。
  const showFullLimit = limit !== null && !limit.allowed && !limit.canPayWithDiamonds && !busy
  const total = result ? Math.round(result.score) : null
  const level = result ? getSpeakingScoreLevel(result.score) : null
  const showWords = words !== null && words.length > 0

  const hint = showFullLimit
    ? "今日评测次数已用完"
    : status === "recording"
      ? "请开始朗读..."
      : status === "processing"
        ? "评测中..."
        : status === "connecting"
          ? "正在连接服务..."
          : limit !== null && !limit.allowed && limit.canPayWithDiamonds
            ? `今日次数已用完，继续将消耗 ${limit.diamondCost} 颗钻石/次`
            : result
              ? "点击重新录音"
              : isTouch
                ? "点击开始朗读"
                : "点击或按空格键开始"
 // 提示行类名：常态是 `speaking-hint <status>`，
  // 额度耗尽时改写为 `speaking-hint limit-exhausted`。
  const hintClass = showFullLimit ? "speaking-hint limit-exhausted" : `speaking-hint ${status}`

  /*
    三项指标条。`warm` 的阈值钉在 **80**，与逐词着色（`speakingWordStatus`
    的 warning 档）同一个口径 —— 同一个 78 分，在逐词区是黄色、在指标条是
    青色的话，用户会以为那是两个不同的分数。
  */
  const dim = (v: number | null | undefined) => {
    if (barScores === null || v === null || v === undefined)
      return { width: "0%", value: "-", warm: false }
    return { width: `${v}%`, value: String(Math.round(v)), warm: v < 80 }
  }
  const accuracy = dim(barScores?.accuracy)
  const fluency = dim(barScores?.fluency)
  const integrity = dim(barScores?.integrity)

  /*
    「需要重读」的词：评过分且低于 80 的。

    · 排除 `isMissing`：漏读的词没有分数可比，硬塞进诊断区会显示成「0 分」，
      而漏读在句子区已经有自己的标记，不重复计一遍。
    · 按分数升序：诊断区的意义是「先修哪个」，不是「按句子顺序复述」。
  */
  const weakWords = useMemo(() => {
    if (!words) return []
    return words.filter((w) => !w.isMissing && w.totalScore < 80).sort((a, b) => a.totalScore - b.totalScore)
  }, [words])
  const shownWeak = weakWords.slice(0, WEAK_WORD_LIMIT)

  /*
    卡片里的「再录一次」。

    必须先清结果再开录：`startRecording` 只改 `status`、不清 `result`，而
    卡片的可见性绑的正是 `result` —— 不清的话录音期间声波图和上一轮的评分卡
    会并排立着（主按钮那条路径也有同样的问题，只是那里卡片本来就有内容）。
  */
  const retrySpeaking = useCallback(() => {
    setResult(null)
    setWords(null)
    setBarScores(null)
    toggle()
  }, [toggle])

  return (
    <div className="speaking-mode-container centered-layout">
      {/* ── 句子显示区域 ─────────────────────────────────────────────────── */}
      <div className="speaking-sentence-wrapper">
        <div
          className={`speaking-sentence-content${showWords ? " evaluated" : ""}`}
          id="speakingSentenceWords"
        >
          {showWords ? (
            words.map((w, i) => (
              <span
                className={`speaking-word ${speakingWordStatus(w.totalScore, w.isMissing)}`}
                key={`${w.content}-${i}`}
              >
                <span className="word-text">{w.content}</span>
                <span className="word-score">
                  {w.isMissing ? "漏读" : Math.round(w.totalScore)}
                </span>
              </span>
            ))
          ) : showPhonetics ? (
            /*
              逐词音标：按空白切开、保留空白片段（不破坏原句空格），每个词一个
              纵向小块（词 + 音标）。缺音标的词用不换行空格占位，保证同一行
              词块高度一致、不会上下错位。
            */
            <span className="speaking-sentence-text speaking-sentence-with-phonetics">
              {text
                .split(/\s+/)
                .filter(Boolean)
                .map((chunk, i) => (
                  <span className="swp-word" key={`${chunk}-${i}`}>
                    <span className="swp-text">{chunk}</span>
                    <span className="swp-phonetic" aria-hidden="true">
                      {phoneticForToken(wordPhonetics, chunk) || "\u00A0"}
                    </span>
                  </span>
                ))}
            </span>
          ) : (
            <span className="speaking-sentence-text">{text}</span>
          )}
        </div>
  {/* 有翻译才渲染这一行。 */}
        {translation ? <div className="speaking-translation fade-in">{translation}</div> : null}
      </div>

      {/*
        本句配图（2026-11 用户要求「口语模式也可以选是否展示配图」）。

        位置在句子区**下方**：与听写 / 学习 / 拼图 / 拆句重组四个分支统一成
        「英文 → 中文 → 图」（用户在 2026-11 明确要求「统一把中文放到图片上方」）。
        别把它挪到 `speaking-sentence-wrapper` 里面 —— 那个 wrapper 带居中布局，
        图塞进去会和逐词音标、评分着色抢同一块垂直空间。

        `compact` 槽位（300×170）：口语下面还有声波图与评分卡，大图会把交互区
        挤出首屏；听写那边没有这层东西，才用 full-sentence-image。

        `key` 绑 URL：换句必须重挂载，入场动画才会每句重播（同 PracticeImage
        内部注释里的 key 说明）。
      */}
      {image ? <PracticeImage key={image.url} image={image} compact /> : null}

      {/*
        交互区：三个子块**必须同时在 DOM 里**，可见性靠行内 `display` 翻转。
        移植过来的 CSS 里 `.speaking-visualizer-container`、
        `.speaking-feedback-card`、`.speaking-limit-card`
        **基础态就是 `display:flex`、且没有 `.show` 类** —— 一旦条件渲染，
 可见/不可见的语义就反了。
      */}
      <div className="speaking-interaction-area">
        {/* 1. 录音中：声波 + 计时 */}
        <div
          className="speaking-visualizer-container"
          id="speakingVisualizerContainer"
          style={{ display: status === "recording" ? "flex" : "none" }}
        >
          <div className="speaking-visualizer-bars" id="speakingVisualizerBars" ref={barsRef}>
            {Array.from({ length: VISUALIZER_BARS }, (_, i) => (
              <div className="speaking-bar" key={i} />
            ))}
          </div>
          <div className="speaking-timer" id="speakingVisualizerTimer">
            {formatSpeakingClock(elapsed)}
          </div>
        </div>

        {/* 2. 评测结果卡片（`feedbackMode="modal"` 时撑成居中弹层，见上方的说明） */}
        {feedbackMode === "modal" && result ? (
          <div
            className="speaking-feedback-backdrop"
            onClick={() => {
              // 点遮罩 = 收起结果卡，回到「可以重录」的状态；不推进句子，
              // 免得用户只是想看一眼分数却被切走。
              setResult(null)
              setWords(null)
              setBarScores(null)
            }}
          />
        ) : null}
        <div
          className={"speaking-feedback-card" + (feedbackMode === "modal" ? " is-modal" : "")}
          id="speakingFeedbackCard"
          style={{ display: result ? "flex" : "none" }}
        >
          {/*
            布局（2026-11 用户从 5 个视觉稿里选了「诊断报告」那一版）：
            环在左、等级/评语在右 → 三项指标横排细行 → 「需要重读」词条 → 重录。

            与旧版的区别不只是排版：旧的只回答「多少分」，这一版多回答一句
            「接下来该练哪个词」。所以诊断区只在真有低分词时渲染 —— 全绿的
            评分不需要安慰，塞一句固定文案反而像模板。
          */}
          <div className="sfc-head">
            <div className="sfc-ring">
              <svg viewBox="0 0 36 36" className="circular-chart">
                <path className="circle-bg" d={RING_PATH} />
                {/*
 `stroke-dasharray` 与 `stroke` 都写在行内，
                  因为颜色走 CSS 变量，不能用
                  `lib/pronunciation.ts` 的 `scoreColor()`（那是硬编码 hex，
                  浅色主题下会是看不清的霓虹）。
                */}
                <path
                  className="circle"
                  id="feedbackScoreCircle"
                  d={RING_PATH}
                  style={
                    result
                      ? {
                          strokeDasharray: `${result.score}, 100`,
                          stroke: getScoreColor(result.score),
                        }
                      : { strokeDasharray: "0, 100" }
                  }
                />
              </svg>
              <div
                className="sfc-score"
                id="speakingTotalScore"
                style={result ? { color: getScoreColor(result.score) } : undefined}
              >
                {total ?? "--"}
              </div>
            </div>
            <div className="sfc-verdict">
              <div
                className={`sfc-level${level ? ` ${level.className}` : ""}`}
                id="speakingScoreLevel"
              >
                {level?.text ?? "--"}
              </div>
              <div className="sfc-msg" id="speakingFeedbackMsg">
                {result ? getFeedbackMessage(result.score) : "继续加油"}
              </div>
              {weakWords.length > 0 ? (
                <div className="sfc-note">
                  {weakWords.length} 个词偏弱，重读这几个词再评一次。
                </div>
              ) : null}
            </div>
          </div>

          <div className="sfc-metrics">
            <div className="sfc-metric">
              <span className="sfc-k">准确度</span>
              <span className="sfc-bar">
                <i
                  className={accuracy.warm ? "warm" : undefined}
                  id="speakingAccuracyFill"
                  style={{ width: accuracy.width }}
                />
              </span>
              <span className={`sfc-v${accuracy.warm ? " warm" : ""}`} id="speakingAccuracyScore">
                {accuracy.value}
              </span>
            </div>
            <div className="sfc-metric">
              <span className="sfc-k">流畅度</span>
              <span className="sfc-bar">
                <i
                  className={fluency.warm ? "warm" : undefined}
                  id="speakingFluencyFill"
                  style={{ width: fluency.width }}
                />
              </span>
              <span className={`sfc-v${fluency.warm ? " warm" : ""}`} id="speakingFluencyScore">
                {fluency.value}
              </span>
            </div>
            <div className="sfc-metric">
              <span className="sfc-k">完整度</span>
              <span className="sfc-bar">
                <i
                  className={integrity.warm ? "warm" : undefined}
                  id="speakingIntegrityFill"
                  style={{ width: integrity.width }}
                />
              </span>
              <span className={`sfc-v${integrity.warm ? " warm" : ""}`} id="speakingIntegrityScore">
                {integrity.value}
              </span>
            </div>
          </div>

          {shownWeak.length > 0 ? (
            <div className="sfc-diagnosis">
              <span className="sfc-diagnosis-tag">需要重读</span>
              {shownWeak.map((w, i) => (
                /*
                  `speakingWordStatus` 复用逐词区的三档阈值：诊断区红/黄与
                  句子区同色，用户扫一眼就能把两处对上。
                */
                <span
                  className={`sfc-chip ${speakingWordStatus(w.totalScore, w.isMissing)}`}
                  key={`${w.content}-${i}`}
                >
                  <span className="sfc-chip-word">{w.content}</span>
                  <b>{Math.round(w.totalScore)}</b>
                </span>
              ))}
              {weakWords.length > shownWeak.length ? (
                <span className="sfc-more">等 {weakWords.length} 个词</span>
              ) : null}
            </div>
          ) : null}

          <div className="sfc-foot">
            <button
              type="button"
              className="speaking-replay-btn"
              onClick={() => {
                stopSpeaking()
                if (onReplay) onReplay()
                else void globalSpeak(text)
              }}
              disabled={busy || status === "recording" || !text}
              aria-label="播放原句"
            >
              <span aria-hidden="true">▶</span>
              <span>听原音</span>
            </button>
            <button type="button" className="sfc-retry" onClick={retrySpeaking} disabled={busy}>
              再录一次
            </button>
          </div>
        </div>

        {/* 3. 额度用尽卡片 */}
        <div
          className="speaking-limit-card"
          id="speakingLimitCard"
          style={{ display: showFullLimit ? "flex" : "none" }}
        >
          <div className="speaking-limit-icon">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="12" cy="12" r="10" />
              <path d="M12 7v5" />
              <path d="M12 16h.01" />
            </svg>
          </div>
          <div className="speaking-limit-copy">
            <div className="speaking-limit-title" id="speakingLimitTitle">
              今日评测次数已用完
            </div>
            <div className="speaking-limit-message" id="speakingLimitMessage">
              {limit
                ? buildSpeakingLimitMessage({
                    message: limit.message,
                    currentCount: limit.used ?? 0,
                    maxCount: limit.maxCount ?? 0,
                  })
                : "明天 00:00 后恢复评测次数。"}
            </div>
          </div>
          {/*
 额度用尽时的引导：未领过体验的人先给「免费领 3 天」，领过/已是会员只给开通。
            路由必须是 `/home/membership`（我们自己的会员页），别写成其它路径。
          */}
          {limit?.needUpgrade ? (
            <UpgradeCta
              className="speaking-limit-actions"
              claimClassName="speaking-limit-action"
              upgradeClassName="speaking-limit-action"
              upgradeLabel="升级获取更多次数"
            />
          ) : null}
        </div>
      </div>

      {/* ── 控制按钮 ─────────────────────────────────────────────────────── */}
      <div className="speaking-controls">
        <button
          type="button"
          className={`speaking-main-btn${status === "recording" ? " recording" : ""}${
            showFullLimit ? " limit-exhausted" : ""
          }`}
          id="speakingMainBtn"
          title={limit && !limit.allowed ? limit.message : "开始口语评测"}
          disabled={busy}
          style={{ cursor: busy ? "wait" : "pointer", opacity: busy ? 0.7 : 1 }}
          onClick={toggle}
        >
          <div className="mic-icon">
            <svg
              width="32"
              height="32"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
              <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
              <line x1="12" x2="12" y1="19" y2="22" />
            </svg>
          </div>
        </button>
        <div className={hintClass} id="speakingStatusText">
          {hint}
        </div>
      </div>
    </div>
  )
}
