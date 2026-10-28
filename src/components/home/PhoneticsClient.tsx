"use client"

/**
 * 趣学音标 —— 壳组件。
 *
 * 一个音标库，六种看法，一条闭环：
 *   速览（是什么）→ 图标（联想）→ 分类（在哪一格）→ 单词（长什么样）
 *   → 口型（嘴怎么动）→ 六天（按什么顺序学）→ 详情（全都在这一页）→ 练习（会不会）
 *
 * 为什么做成「一套数据、多视图」而不是六个页面：
 *   六个页面就变成了六份内容要各自维护，而家长的真实动作是「在这个音上
 *   来回看」——在口型图里看到 /θ/ 不认识，想立刻看它有哪些词、属于哪一类。
 *   同一屏换视角比跳页快，且不会丢掉「我刚才在看哪个音」。
 *
 * 进度只存 localStorage（src/lib/phonetics-progress.ts），不进数据库：
 *   音标练习的粒度是音素，塞进 practice_sessions（唯一键含 lesson_id）会产生
 *   孤儿行并污染「上次练到哪」的恢复逻辑。这条在 phonetics-completion-plan
 *   里写过，不要再改回去。
 */
import { useCallback, useState, useSyncExternalStore } from "react"
import { toast } from "sonner"
import {
  AudioLines,
  BookOpen,
  CalendarDays,
  HelpCircle,
  Layers,
  LayoutGrid,
  RotateCcw,
  Smile,
  Sparkles,
  Target,
} from "lucide-react"
import { cn } from "@/lib/utils"
import { globalSpeak } from "@/lib/hooks/useTTSSettings"
import { PHONEME_ENTRIES, entryOf } from "@/lib/phonetics-view"
import { STAGE_LABELS, groupDetailsByStage } from "@/lib/phonetics-detail"
import {
  getProgressSnapshot,
  getServerProgressSnapshot,
  masteryOf,
  recordAnswer,
  recordView,
  resetProgress,
  subscribeProgress,
  summarize,
} from "@/lib/phonetics-progress"
import { PhoneticsIntro } from "./phonetics/PhoneticsIntro"
import { ClassicView, ClassifyView, IconView, MouthView, WordView } from "./phonetics/PhonemeViews"
import { PhonemeDetailView } from "./phonetics/PhonemeDetailView"
import { PhoneticsPractice } from "./phonetics/PhoneticsPractice"

type Accent = "us" | "uk"
type Tab = "classic" | "icon" | "classify" | "word" | "mouth" | "stage"
type Mode = "list" | "detail" | "intro" | "practice"

const youdaoVoiceOf = (accent: Accent) => (accent === "us" ? "youyating" : "youxiaoying")

const TOTAL = PHONEME_ENTRIES.length
const VOWEL_TOTAL = PHONEME_ENTRIES.filter((e) => e.type !== "consonant").length
const CONSONANT_TOTAL = TOTAL - VOWEL_TOTAL
const ALL_IPAS = PHONEME_ENTRIES.map((e) => e.phoneme.ipa)

const TABS: { key: Tab; label: string; hint: string; icon: typeof LayoutGrid }[] = [
  { key: "classic", label: "速览", hint: "48 个音标一览，点开就能听", icon: LayoutGrid },
  { key: "icon", label: "图标", hint: "每个音配一个形象，先记住长相", icon: Sparkles },
  { key: "classify", label: "分类", hint: "元音看舌位，辅音看发音方式", icon: Layers },
  { key: "word", label: "单词", hint: "每个音都出现在哪些词里", icon: BookOpen },
  { key: "mouth", label: "口型", hint: "嘴唇、舌头、声带怎么配合", icon: Smile },
  { key: "stage", label: "六天", hint: "按天分组，一天一组不贪多", icon: CalendarDays },
]

export function PhoneticsClient() {
  const [mode, setMode] = useState<Mode>("list")
  const [tab, setTab] = useState<Tab>("classic")
  const [accent, setAccent] = useState<Accent>("us")
  const [activeIpa, setActiveIpa] = useState<string | null>(null)
  // 进度在 localStorage 里，用 useSyncExternalStore 读：
  // 服务端与首帧都拿空快照，hydration 后再切到真实值，不会两边渲染不一致。
  const progress = useSyncExternalStore(
    subscribeProgress,
    getProgressSnapshot,
    getServerProgressSnapshot
  )

  const speak = useCallback(
    async (word: string) => {
      const ok = await globalSpeak(word, { youdaoVoice: youdaoVoiceOf(accent), count: 1 })
      if (!ok) toast("浏览器未允许自动播放，点击页面后重试")
    },
    [accent]
  )

  const openDetail = useCallback((ipa: string) => {
    setActiveIpa(ipa)
    setMode("detail")
    // 取最新快照而不是闭包里的 progress：连续点开两个音标时不会丢计数
    recordView(getProgressSnapshot(), ipa)
  }, [])

  const handleAnswer = useCallback((ipa: string, correct: boolean) => {
    recordAnswer(getProgressSnapshot(), ipa, correct)
  }, [])

  const handleReset = useCallback(() => {
    resetProgress()
    toast("已清空音标练习记录")
  }, [])

  const summary = summarize(progress, ALL_IPAS)
  const activeEntry = activeIpa ? entryOf(activeIpa) : null

  /* ── 详情 ── */
  if (mode === "detail" && activeEntry) {
    return (
      <div className="h-full overflow-y-auto scrollbar-none">
        <div className="w-full max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-16">
          <PhonemeDetailView
            entry={activeEntry}
            accent={accent}
            onAccentChange={setAccent}
            onSpeak={speak}
            onBack={() => setMode("list")}
            onPractice={(ipa) => {
              setActiveIpa(ipa)
              setMode("practice")
            }}
            mastery={masteryOf(progress[activeEntry.phoneme.ipa])}
          />
        </div>
      </div>
    )
  }

  /* ── 练习 ── */
  if (mode === "practice") {
    return (
      <div className="h-full overflow-y-auto scrollbar-none">
        <div className="w-full max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-16">
          <PhoneticsPractice
            accent={accent}
            focusIpa={activeIpa}
            onAnswer={handleAnswer}
            onBack={() => setMode(activeIpa ? "detail" : "list")}
            onOpenPhoneme={openDetail}
          />
        </div>
      </div>
    )
  }

  /* ── 前置说明 ── */
  if (mode === "intro") {
    return (
      <div className="h-full overflow-y-auto scrollbar-none">
        <div className="w-full max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-16">
          <PhoneticsIntro
            onStart={() => {
              setActiveIpa(null)
              setMode("list")
            }}
          />
        </div>
      </div>
    )
  }

  /* ── 列表（六种视图） ── */
  const viewProps = { onOpen: openDetail, onSpeak: speak }

  return (
    <div className="h-full overflow-y-auto scrollbar-none">
      <div className="w-full max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-16 space-y-5">
        {/* 头部 */}
        <div className="space-y-2">
          <div className="flex items-center gap-2.5">
            <AudioLines className="h-5 w-5 shrink-0 text-sky-400" />
            <h1 className="text-lg font-bold text-foreground/80">趣学音标</h1>
            <span className="text-xs text-foreground/40">
              {TOTAL} 个国际音标 · {VOWEL_TOTAL} 元音 + {CONSONANT_TOTAL} 辅音
            </span>
          </div>
          <p className="text-[11px] leading-relaxed text-foreground/35">
            按国内教材 48 音标体系（人教版口径）。英式 44、美式带儿化音是另外两套口径，别混着学。
          </p>
          <div className="flex flex-wrap gap-1.5 pt-0.5">
            <button
              type="button"
              onClick={() => setMode("intro")}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-[11px] text-foreground/70 transition-colors hover:border-sky-400/50 hover:text-foreground"
            >
              <HelpCircle className="h-3.5 w-3.5" />
              先看学习说明
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveIpa(null)
                setMode("practice")
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-sky-400 px-2.5 py-1.5 text-[11px] font-medium text-white transition-opacity hover:opacity-90"
            >
              <Target className="h-3.5 w-3.5" />
              开始练习
            </button>
          </div>
        </div>

        {/* 进度条 */}
        <div className="rounded-xl border border-border bg-card px-4 py-3">
          <div className="flex items-center gap-3 text-[11px]">
            <span className="text-foreground/45">
              已学 <span className="font-semibold text-foreground/80">{summary.touched}</span> / {TOTAL}
            </span>
            <span className="text-foreground/45">
              掌握 <span className="font-semibold text-emerald-400">{summary.mastered}</span>
            </span>
            <span className="text-foreground/45">
              练习 <span className="font-semibold text-foreground/80">{summary.drills}</span> 题
            </span>
            {summary.drills > 0 && (
              <span className="text-foreground/45">
                正确率 <span className="font-semibold text-sky-400">{summary.accuracy}%</span>
              </span>
            )}
            {(summary.touched > 0 || summary.drills > 0) && (
              <button
                type="button"
                onClick={handleReset}
                className="ml-auto inline-flex items-center gap-1 text-[10px] text-foreground/30 transition-colors hover:text-foreground/60"
              >
                <RotateCcw className="h-3 w-3" />
                清空
              </button>
            )}
          </div>
          <div className="mt-2 h-1 overflow-hidden rounded-full bg-border">
            <div
              className="h-full rounded-full bg-emerald-400 transition-all duration-500"
              style={{ width: `${Math.round((summary.mastered / TOTAL) * 100)}%` }}
            />
          </div>
          {summary.touched === 0 && summary.drills === 0 && (
            <p className="mt-2 text-[10px] leading-relaxed text-foreground/30">
              还没开始。建议第一次先花 3 分钟点「先看学习说明」——音标不是靠看表格学会的。
            </p>
          )}
        </div>

        {/* 视图切换 */}
        <div className="space-y-1.5">
          <div className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1 scrollbar-none">
            {TABS.map((t) => {
              const Icon = t.icon
              const active = tab === t.key
              return (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setTab(t.key)}
                  className={cn(
                    "inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] transition-colors",
                    active
                      ? "border-sky-400/50 bg-sky-400/10 text-sky-400"
                      : "border-border text-foreground/60 hover:text-foreground"
                  )}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {t.label}
                </button>
              )
            })}
          </div>
          <p className="text-[10px] text-foreground/30">{TABS.find((t) => t.key === tab)?.hint}</p>
        </div>

        {/* 当前视图 */}
        <div>
          {tab === "classic" && <ClassicView {...viewProps} />}
          {tab === "icon" && <IconView {...viewProps} />}
          {tab === "classify" && <ClassifyView {...viewProps} />}
          {tab === "word" && <WordView {...viewProps} />}
          {tab === "mouth" && <MouthView {...viewProps} />}
          {tab === "stage" && <StageView onOpen={openDetail} masteryOfIpa={(ipa) => masteryOf(progress[ipa])} />}
        </div>

        {/* 底部：外链视频 */}
        <div className="rounded-xl border border-border bg-card px-4 py-3">
          <div className="flex items-start gap-2">
            <span className="mt-0.5 text-[11px] text-foreground/45">视频</span>
            <div className="min-w-0 flex-1">
              <p className="text-[11px] leading-relaxed text-foreground/60">
                真人发音口型视频在爱荷华大学 Sounds of Speech（英文界面，免费）。它的页面不能直接定位到
                某一个音，进去后在音标表里找你正在学的那个。
              </p>
              <a
                href="https://soundsofspeech.uiowa.edu/main/english"
                target="_blank"
                rel="noopener noreferrer"
                className="mt-1.5 inline-block text-[11px] font-medium text-sky-400 hover:underline"
              >
                打开 Sounds of Speech →
              </a>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

/** 六天视图：按学习顺序分组，首页那张表是「按语音学分类」，这张是「按怎么学」 */
function StageView({
  onOpen,
  masteryOfIpa,
}: {
  onOpen: (ipa: string) => void
  masteryOfIpa: (ipa: string) => number
}) {
  const groups = groupDetailsByStage()
  return (
    <div className="space-y-4">
      <p className="text-[11px] leading-relaxed text-foreground/45">
        一天一组，每组 15–20 分钟。前三天是元音（决定听起来像不像），后三天是辅音（决定清不清楚）。
        不用按顺序死磕，但别一天学完 48 个 —— 那不是学习，是游览。
      </p>
      {groups.map((group) => (
        <section key={group.stage} className="space-y-2">
          <div className="flex items-baseline gap-2">
            <h2 className="text-sm font-medium text-foreground/70">
              {STAGE_LABELS[group.stage as 1 | 2 | 3 | 4 | 5 | 6]}
            </h2>
            <span className="text-[10px] text-foreground/30">{group.ipas.length} 个</span>
          </div>
          <div className="grid grid-cols-4 sm:grid-cols-6 gap-1.5">
            {group.ipas.map((ipa) => {
              const entry = entryOf(ipa)
              const mastery = masteryOfIpa(ipa)
              return (
                <button
                  key={ipa}
                  type="button"
                  onClick={() => onOpen(ipa)}
                  className="relative rounded-lg border border-border bg-card px-1.5 py-2 text-center transition-colors hover:border-sky-400/50 hover:bg-sky-400/5"
                >
                  <span className="block text-base font-semibold text-foreground">{ipa}</span>
                  <span className="mt-0.5 block truncate text-[10px] text-muted-foreground">
                    {entry?.phoneme.name}
                  </span>
                  {mastery > 0 && (
                    <span
                      className={cn(
                        "absolute right-1 top-1 h-1.5 w-1.5 rounded-full",
                        mastery >= 60 ? "bg-emerald-400" : "bg-amber-400"
                      )}
                    />
                  )}
                </button>
              )
            })}
          </div>
        </section>
      ))}
    </div>
  )
}
