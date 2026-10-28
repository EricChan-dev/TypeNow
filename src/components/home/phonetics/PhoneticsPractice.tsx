"use client"

/**
 * 音标练习 —— 三种题型，全部基于「最小对立对」，不依赖任何新的音频资产。
 *
 * 为什么不做「放一个音素，选它是哪个音标」：
 *   我们只有单词级 TTS（有道），单独一个音素符号念不出来，硬做就会变成
 *   「看到符号点一下、什么都不用判断」的假练习。所以三题都锚在真实的单词上：
 *
 *   听音选词  —— 放 ship 的读音，在 ship / sheep 里选。测的是「听得出来吗」；
 *   看音选词  —— 给 /iː/，在四个词里挑出含这个音的。测的是「符号和词对不对得上」；
 *   看词选音  —— 给 sheep，选它含哪个音标。测的是「反向映射」。
 *
 * 三种题都落在同一个 `PhonemeEntry.minimalPairs` 上，题库不会短于 40 对，
 * 而且每答一题都能准确归因到某一个音标（用于掌握度），不会「练完了不知道哪儿弱」。
 */
import { useCallback, useMemo, useRef, useState } from "react"
import { toast } from "sonner"
import { ArrowLeft, Check, Play, RotateCcw, Volume2, X } from "lucide-react"
import { cn } from "@/lib/utils"
import { globalSpeak } from "@/lib/hooks/useTTSSettings"
import { PHONEME_ENTRIES, entryOf } from "@/lib/phonetics-view"

/** 有最小对立对的音标才出题 */
const QUIZ_POOL = PHONEME_ENTRIES.filter((e) => (e.detail?.minimalPairs.length ?? 0) > 0)

type Kind = "listen" | "ipa2word" | "word2ipa"

interface Option {
  label: string
  sub?: string
  correct: boolean
}

interface Question {
  kind: Kind
  ipa: string
  prompt: string
  /** 需要自动播放的单词（听音选词用） */
  speakWord?: string
  options: Option[]
  explain: string
}

function shuffle<T>(items: T[]): T[] {
  const out = [...items]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

function pickOne<T>(items: T[]): T {
  return items[Math.floor(Math.random() * items.length)]
}

/** 从池子里随机凑 n 个不等于 except 的音标 */
function otherIpas(except: string, n: number): string[] {
  const candidates = QUIZ_POOL.filter((e) => e.phoneme.ipa !== except).map((e) => e.phoneme.ipa)
  return shuffle(candidates).slice(0, n)
}

function buildQuestion(pool: typeof QUIZ_POOL, kind: Kind): Question {
  const entry = pickOne(pool)
  const ipa = entry.phoneme.ipa
  const pair = pickOne(entry.detail!.minimalPairs)

  if (kind === "listen") {
    // 随机决定读 pair.word 还是 pair.against
    const targetFirst = Math.random() < 0.5
    const target = targetFirst ? { w: pair.word, zh: pair.zh } : { w: pair.against, zh: pair.againstZh }
    const other = targetFirst ? { w: pair.against, zh: pair.againstZh } : { w: pair.word, zh: pair.zh }
    return {
      kind,
      ipa,
      prompt: "听发音，选出你听到的单词",
      speakWord: target.w,
      options: shuffle([
        { label: target.w, sub: target.zh, correct: true },
        { label: other.w, sub: other.zh, correct: false },
      ]),
      explain: `${target.w} 含 /${ipa}/，${other.w} 不含。`,
    }
  }

  if (kind === "ipa2word") {
    const correctWord = pair.word
    const distractors = shuffle(
      pool
        .filter((e) => e.phoneme.ipa !== ipa)
        .flatMap((e) => (e.detail?.minimalPairs ?? []).map((p) => p.word))
        .filter((w) => w !== correctWord)
    ).slice(0, 3)
    return {
      kind,
      ipa,
      prompt: `/ ${ipa} / 这个音出现在下面哪个单词里？`,
      options: shuffle([
        { label: correctWord, sub: pair.zh, correct: true },
        ...distractors.map((w) => ({ label: w, correct: false })),
      ]),
      explain: `${correctWord} 含 /${ipa}/（${entry.phoneme.name}）。`,
    }
  }

  const wrongIpas = otherIpas(ipa, 3)
  return {
    kind,
    ipa,
    prompt: `${pair.word}（${pair.zh}）里含哪个音标？`,
    speakWord: pair.word,
    options: shuffle([
      { label: `/${ipa}/`, sub: entry.phoneme.name, correct: true },
      ...wrongIpas.map((w) => ({
        label: `/${w}/`,
        sub: entryOf(w)?.phoneme.name ?? "",
        correct: false,
      })),
    ]),
    explain: `${pair.word} 里的关键音是 /${ipa}/（${entry.phoneme.name}）。`,
  }
}

function buildQueue(ipas: string[], count: number): Question[] {
  const pool = ipas.length > 0 ? QUIZ_POOL.filter((e) => ipas.includes(e.phoneme.ipa)) : QUIZ_POOL
  const safePool = pool.length > 0 ? pool : QUIZ_POOL
  const kinds: Kind[] = ["listen", "ipa2word", "word2ipa"]
  const out: Question[] = []
  for (let i = 0; i < count; i++) {
    out.push(buildQuestion(safePool, kinds[i % kinds.length]))
  }
  return out
}

const KIND_LABEL: Record<Kind, string> = {
  listen: "听音选词",
  ipa2word: "看音选词",
  word2ipa: "看词选音",
}

export function PhoneticsPractice({
  accent,
  focusIpa,
  onAnswer,
  onBack,
  onOpenPhoneme,
}: {
  accent: "us" | "uk"
  focusIpa?: string | null
  onAnswer: (ipa: string, correct: boolean) => void
  onBack: () => void
  onOpenPhoneme: (ipa: string) => void
}) {
  const voice = accent === "us" ? "youyating" : "youxiaoying"
  const [phase, setPhase] = useState<"idle" | "running" | "done">("idle")
  const [scope, setScope] = useState<string[]>(focusIpa ? [focusIpa] : [])
  const [queue, setQueue] = useState<Question[]>([])
  const [idx, setIdx] = useState(0)
  const [picked, setPicked] = useState<number | null>(null)
  const [correctCount, setCorrectCount] = useState(0)
  const [wrongIpas, setWrongIpas] = useState<string[]>([])
  const lastSpoken = useRef<string | null>(null)

  const speak = useCallback(
    async (word: string) => {
      const ok = await globalSpeak(word, { youdaoVoice: voice, count: 1 })
      if (!ok) toast("浏览器未允许自动播放，点页面空白处再试")
    },
    [voice]
  )

  const start = useCallback(() => {
    const q = buildQueue(scope, 10)
    setQueue(q)
    setIdx(0)
    setPicked(null)
    setCorrectCount(0)
    setWrongIpas([])
    setPhase("running")
    lastSpoken.current = null
    const first = q[0]
    if (first?.speakWord) {
      lastSpoken.current = first.speakWord
      // 等一帧，确保题目已经渲染出来再放音
      window.setTimeout(() => void speak(first.speakWord!), 260)
    }
  }, [scope, speak])

  const current = queue[idx]

  const choose = useCallback(
    (optionIndex: number) => {
      if (picked !== null || !current) return
      const option = current.options[optionIndex]
      setPicked(optionIndex)
      onAnswer(current.ipa, option.correct)
      if (option.correct) {
        setCorrectCount((n) => n + 1)
      } else {
        setWrongIpas((list) => (list.includes(current.ipa) ? list : [...list, current.ipa]))
      }
    },
    [picked, current, onAnswer]
  )

  const next = useCallback(() => {
    const nextIdx = idx + 1
    if (nextIdx >= queue.length) {
      setPhase("done")
      return
    }
    setIdx(nextIdx)
    setPicked(null)
    const q = queue[nextIdx]
    if (q?.speakWord) {
      lastSpoken.current = q.speakWord
      window.setTimeout(() => void speak(q.speakWord!), 200)
    }
  }, [idx, queue, speak])

  const summary = useMemo(() => {
    const total = queue.length || 10
    const accuracy = total === 0 ? 0 : Math.round((correctCount / total) * 100)
    return { total, accuracy }
  }, [queue.length, correctCount])

  /* ── 开始页 ── */
  if (phase === "idle") {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" />
          返回音标表
        </button>

        <div className="rounded-xl border border-border bg-card p-5">
          <h2 className="text-sm font-semibold text-foreground">音标听辨练习</h2>
          <p className="mt-2 text-sm leading-relaxed text-foreground/70">
            一轮 10 题，三种题型轮流出。全部基于「最小对立对」——
            两个词只差一个音，比如 ship / sheep。能把它们分开，这个音才算真的会了。
          </p>
          <ul className="mt-2.5 space-y-1 text-[11px] leading-relaxed text-foreground/50">
            <li>· 听音选词：先放出读音，再选词</li>
            <li>· 看音选词：给一个音标，挑出含它的单词</li>
            <li>· 看词选音：给一个单词，选出它含的关键音</li>
          </ul>

          <div className="mt-4">
            <div className="text-[11px] text-foreground/45">练习范围</div>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setScope([])}
                className={cn(
                  "rounded-lg border px-2.5 py-1 text-[11px] transition-colors",
                  scope.length === 0
                    ? "border-sky-400/50 bg-sky-400/10 text-sky-400"
                    : "border-border text-foreground/60 hover:text-foreground"
                )}
              >
                全部 {QUIZ_POOL.length} 个音标
              </button>
              {focusIpa && (
                <button
                  type="button"
                  onClick={() => setScope([focusIpa])}
                  className={cn(
                    "rounded-lg border px-2.5 py-1 text-[11px] transition-colors",
                    scope.length === 1 && scope[0] === focusIpa
                      ? "border-sky-400/50 bg-sky-400/10 text-sky-400"
                      : "border-border text-foreground/60 hover:text-foreground"
                  )}
                >
                  只练 /{focusIpa}/
                </button>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={start}
            className="mt-4 inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-sky-400 px-4 py-2.5 text-sm font-medium text-white transition-opacity hover:opacity-90"
          >
            <Play className="h-4 w-4" />
            开始一轮
          </button>
        </div>
      </div>
    )
  }

  /* ── 结果页 ── */
  if (phase === "done") {
    return (
      <div className="space-y-4">
        <div className="rounded-xl border border-border bg-card p-5 text-center">
          <div className="text-[11px] text-foreground/40">本轮正确率</div>
          <div
            className={cn(
              "mt-1 text-4xl font-bold",
              summary.accuracy >= 80
                ? "text-emerald-400"
                : summary.accuracy >= 60
                  ? "text-sky-400"
                  : "text-amber-400"
            )}
          >
            {summary.accuracy}%
          </div>
          <div className="mt-1 text-[11px] text-foreground/40">
            {correctCount} / {summary.total} 题
          </div>
          <p className="mx-auto mt-3 max-w-sm text-xs leading-relaxed text-foreground/60">
            {summary.accuracy >= 80
              ? "这些对立对你已经能分开了。下一轮可以只练没做过的音标。"
              : summary.accuracy >= 60
                ? "大体能分开，但还有几个会混。下面列出来的音标建议回去看一眼口型再练一轮。"
                : "现在混得比较多，先别急着加量 —— 回到「口型」视图把错的那几个对着镜子做一遍，再回来练。"}
          </p>
        </div>

        {wrongIpas.length > 0 && (
          <div className="rounded-xl border border-amber-400/25 bg-amber-400/5 p-4">
            <h3 className="text-sm font-semibold text-foreground">这一轮混掉的音标</h3>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {wrongIpas.map((ipa) => (
                <button
                  key={ipa}
                  type="button"
                  onClick={() => onOpenPhoneme(ipa)}
                  className="rounded-lg bg-background/70 px-2 py-1 text-sm font-semibold text-amber-400 transition-colors hover:bg-amber-400/10"
                >
                  {ipa}
                  <span className="ml-1 text-[10px] font-normal text-foreground/40">
                    {entryOf(ipa)?.phoneme.name}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="flex gap-2">
          <button
            type="button"
            onClick={start}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-sky-400 px-4 py-2.5 text-sm font-medium text-white transition-opacity hover:opacity-90"
          >
            <RotateCcw className="h-4 w-4" />
            再来一轮
          </button>
          <button
            type="button"
            onClick={onBack}
            className="flex-1 rounded-xl border border-border px-4 py-2.5 text-sm text-foreground/70 transition-colors hover:text-foreground"
          >
            返回音标表
          </button>
        </div>
      </div>
    )
  }

  /* ── 答题页 ── */
  if (!current) return null
  const isLast = idx === queue.length - 1

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" />
          退出
        </button>
        <span className="ml-auto text-[11px] text-foreground/40">
          {idx + 1} / {queue.length}
        </span>
      </div>

      <div className="h-1 overflow-hidden rounded-full bg-border">
        <div
          className="h-full rounded-full bg-sky-400 transition-all duration-300"
          style={{ width: `${((idx + (picked !== null ? 1 : 0)) / queue.length) * 100}%` }}
        />
      </div>

      <div className="rounded-xl border border-border bg-card p-5">
        <div className="flex items-center gap-1.5">
          <span className="rounded bg-sky-400/10 px-1.5 py-0.5 text-[10px] text-sky-400">
            {KIND_LABEL[current.kind]}
          </span>
          <span className="text-[10px] text-foreground/30">/{current.ipa}/</span>
        </div>

        <p className="mt-2.5 text-sm font-medium leading-relaxed text-foreground">{current.prompt}</p>

        {current.speakWord && (
          <button
            type="button"
            onClick={() => void speak(current.speakWord!)}
            className="mt-2.5 inline-flex items-center gap-1.5 rounded-lg bg-sky-400/10 px-3 py-1.5 text-xs font-medium text-sky-400 transition-colors hover:bg-sky-400/20"
          >
            <Volume2 className="h-3.5 w-3.5" />
            再听一遍
          </button>
        )}

        <div className="mt-3 space-y-1.5">
          {current.options.map((option, i) => {
            const isPicked = picked === i
            const reveal = picked !== null
            return (
              <button
                key={`${option.label}-${i}`}
                type="button"
                disabled={reveal}
                onClick={() => choose(i)}
                className={cn(
                  "flex w-full items-center gap-2 rounded-lg border px-3 py-2.5 text-left transition-colors",
                  !reveal && "border-border hover:border-sky-400/50 hover:bg-sky-400/5",
                  reveal && option.correct && "border-emerald-400/50 bg-emerald-400/10",
                  reveal && isPicked && !option.correct && "border-destructive/50 bg-destructive/10",
                  reveal && !option.correct && !isPicked && "border-border opacity-50"
                )}
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium text-foreground">{option.label}</span>
                  {option.sub && (
                    <span className="block text-[10px] text-foreground/40">{option.sub}</span>
                  )}
                </span>
                {reveal && option.correct && <Check className="h-4 w-4 shrink-0 text-emerald-400" />}
                {reveal && isPicked && !option.correct && (
                  <X className="h-4 w-4 shrink-0 text-destructive" />
                )}
              </button>
            )
          })}
        </div>

        {picked !== null && (
          <div className="mt-3 rounded-lg bg-background/70 px-3 py-2">
            <p className="text-[11px] leading-relaxed text-foreground/60">{current.explain}</p>
            <button
              type="button"
              onClick={next}
              className="mt-2 w-full rounded-lg bg-sky-400 px-3 py-2 text-xs font-medium text-white transition-opacity hover:opacity-90"
            >
              {isLast ? "看结果" : "下一题"}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
