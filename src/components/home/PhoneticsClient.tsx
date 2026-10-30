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
 *
 * 2026-11 改版（用户反馈「和站内其它页 UI 不搭」）：整页换掉 Tailwind 工具类，
 * 改挂 src/app/home/phonetics/phonetics.css 里的 .ph-* 语义类——容器 1400、
 * 白卡 + 12px 圆角、主色 #3b82f6、正文 13–14px，与我的课程/课程广场同一套尺度。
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
      <div className="ph-page">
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
    )
  }

  /* ── 练习 ── */
  if (mode === "practice") {
    return (
      <div className="ph-page">
        <PhoneticsPractice
          accent={accent}
          focusIpa={activeIpa}
          onAnswer={handleAnswer}
          onBack={() => setMode(activeIpa ? "detail" : "list")}
          onOpenPhoneme={openDetail}
        />
      </div>
    )
  }

  /* ── 前置说明 ── */
  if (mode === "intro") {
    return (
      <div className="ph-page">
        <PhoneticsIntro
          onStart={() => {
            setActiveIpa(null)
            setMode("list")
          }}
        />
      </div>
    )
  }

  /* ── 列表（六种视图） ── */
  const viewProps = { onOpen: openDetail, onSpeak: speak }
  const activeTab = TABS.find((t) => t.key === tab)!

  return (
    <div className="ph-page">
      <header className="ph-head">
        <div className="ph-head-main">
          <h1 className="ph-title">
            <AudioLines size={22} strokeWidth={2} />
            趣学音标
            <small className="ph-title-count">
              {TOTAL} 个国际音标 · {VOWEL_TOTAL} 元音 + {CONSONANT_TOTAL} 辅音
            </small>
          </h1>
          <p className="ph-sub">
            按国内教材 48 音标体系（人教版口径）。英式 44、美式带儿化音是另外两套口径，别混着学。
          </p>
        </div>
        <div className="ph-actions">
          <button type="button" className="ph-btn" onClick={() => setMode("intro")}>
            <HelpCircle size={15} />
            学习说明
          </button>
          <button
            type="button"
            className="ph-btn ph-btn-primary"
            onClick={() => {
              setActiveIpa(null)
              setMode("practice")
            }}
          >
            <Target size={15} />
            开始练习
          </button>
        </div>
      </header>

      <div className="ph-stats">
        <div className="ph-stat">
          <span>已学音标</span>
          <b>
            {summary.touched}
            <em>/{TOTAL}</em>
          </b>
        </div>
        <div className="ph-stat is-ok">
          <span>已掌握</span>
          <b>{summary.mastered}</b>
        </div>
        <div className="ph-stat">
          <span>练习题数</span>
          <b>{summary.drills}</b>
        </div>
        <div className="ph-stat is-accent">
          <span>正确率</span>
          <b>
            {summary.drills > 0 ? summary.accuracy : "—"}
            {summary.drills > 0 && <em>%</em>}
          </b>
        </div>
      </div>

      <div className="ph-progress" role="progressbar" aria-valuenow={summary.mastered} aria-valuemin={0} aria-valuemax={TOTAL} aria-label="音标掌握进度">
        <i style={{ width: `${Math.round((summary.mastered / TOTAL) * 100)}%` }} />
      </div>

      {summary.touched === 0 && summary.drills === 0 ? (
        <p className="ph-empty-note">
          还没开始。建议第一次先花 3 分钟点「学习说明」——音标不是靠看表格学会的。
        </p>
      ) : (
        <p className="ph-empty-note">
          <button type="button" className="ph-reset" onClick={handleReset}>
            <RotateCcw size={13} />
            清空学习记录
          </button>
        </p>
      )}

      <nav className="ph-tabs" aria-label="音标视图">
        {TABS.map((t) => {
          const Icon = t.icon
          return (
            <button
              key={t.key}
              type="button"
              className={`ph-tab${tab === t.key ? " on" : ""}`}
              aria-pressed={tab === t.key}
              onClick={() => setTab(t.key)}
            >
              <Icon size={15} />
              {t.label}
            </button>
          )
        })}
      </nav>
      <p className="ph-hint">{activeTab.hint}</p>

      {tab === "classic" && <ClassicView {...viewProps} />}
      {tab === "icon" && <IconView {...viewProps} />}
      {tab === "classify" && <ClassifyView {...viewProps} />}
      {tab === "word" && <WordView {...viewProps} />}
      {tab === "mouth" && <MouthView {...viewProps} />}
      {tab === "stage" && (
        <StageView onOpen={openDetail} masteryOfIpa={(ipa) => masteryOf(progress[ipa])} />
      )}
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
    <div>
      <p className="ph-section-hint">
        一天一组，每组 15–20 分钟。前三天是元音（决定听起来像不像），后三天是辅音（决定清不清楚）。
        不用按顺序死磕，但别一天学完 48 个 —— 那不是学习，是游览。
      </p>
      {groups.map((group) => (
        <section key={group.stage} className="ph-section">
          <div className="ph-section-head">
            <h3>{STAGE_LABELS[group.stage as 1 | 2 | 3 | 4 | 5 | 6]}</h3>
            <b>{group.ipas.length} 个</b>
          </div>
          <div className="ph-grid">
            {group.ipas.map((ipa) => {
              const entry = entryOf(ipa)
              const mastery = masteryOfIpa(ipa)
              return (
                <button
                  key={ipa}
                  type="button"
                  className="ph-cell"
                  style={{ position: "relative" }}
                  onClick={() => onOpen(ipa)}
                >
                  <b>{ipa}</b>
                  <span>{entry?.phoneme.name}</span>
                  {mastery > 0 && (
                    <i className={`ph-dot${mastery >= 60 ? " is-ok" : ""}`} aria-hidden />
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
