"use client"

/**
 * 练习设置面板 —— 一比一复刻 typlingo 的 `PracticeSettingsPanel`。
 *
 * 结构（与原站一致）：
 *   overlay › backdrop + modal
 *     modal › header（kicker / 标题 / 副标题 / 关闭）
 *           › layout（左侧 212px tab 列 + 右侧滚动内容区）
 *
 * 四个 tab 的内容逐项对齐原站：外观 / 音频 / 练习 / 快捷键。
 * TypeNow 自己独有的设置在「更多设置」里（由 `onOpenMoreSettings` 打开），
 * 本面板不放第 5 个 tab —— 这是和用户确认过的口径。
 *
 * 面板本身是**受控纯组件**：只读 `settings`、只通过 `onChange` 抛 patch。
 * 把「改了设置要顺带做什么」（写 localStorage、切主题、同步 TTS）留在调用方，
 * 这样面板可测、也不会和练习页的状态机缠在一起。
 */

import { useCallback, useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"

import {
  ACCENT_COLOR_OPTIONS,
  ANSWER_BLUR_RANGE,
  ANSWER_REVEAL_SCALE_RANGE,
  CHINESE_FONT_SIZE_RANGE,
  CONFETTI_STYLE_OPTIONS,
  CUSTOM_COLOR_PRESETS,
  ERROR_SOUND_OPTIONS,
  FONT_OPTIONS,
  FONT_SIZE_RANGE,
  INPUT_STYLE_OPTIONS,
  KEYBOARD_SOUND_OPTIONS,
  LISTENING_CHAPTER_END_OPTIONS,
  QUESTION_SOUND_OPTIONS,
  REVIEW_SPEAKING_KEY_OPTIONS,
  SPEECH_RATES,
  SUCCESS_SOUND_OPTIONS,
  SYNTAX_BRIGHTNESS_RANGE,
  SYNTAX_COLOR_SCHEME_OPTIONS,
  SYNTAX_FONT_SIZE_RANGE,
  VIDEO_AFTER_CORRECT_OPTIONS,
  VIDEO_AUTO_REVEAL_OPTIONS,
  VIDEO_LAYOUT_OPTIONS,
  VIDEO_PAUSE_AFTER_OPTIONS,
  VIDEO_REPEATS,
  VIDEO_SHARE_OPTIONS,
  VIDEO_SPEEDS,
  VISUALIZER_STYLE_OPTIONS,
  customColorWarnings,
  fontOption,
  videoAfterCorrectLabel,
  videoAutoRevealLabel,
  videoLayoutLabel,
  videoPauseAfterLabel,
  type PracticeSettings,
  type VideoLayoutId,
} from "@/lib/practice-settings"
import { type ThemeStyle } from "@/lib/practice-prefs"
import { fireSuccessBurst } from "@/lib/confetti"
import { useIsMacPlatform } from "@/lib/use-platform"
import {
  playErrorSound,
  playKeyboardSound,
  playQuestionSound,
  playRecordStartSound,
  playSuccessSound,
  unlockAudio,
} from "@/lib/practice-sound"

type TabId = "voice" | "listening" | "appearance" | "audio" | "practice" | "shortcut" | "playback" | "answer" | "video"

interface TabDef {
  id: TabId
  icon: string
  title: string
  subtitle: string
  heading: string
  desc: string
}

/**
 * 显示风格只留两档，来源是 `practice_theme`（见 practice-prefs 的 ThemeStyle）。
 *
 * 原站是四档（浅色标准 / 浅色纯白 / 深色标准 / 深色纯黑），TypeNow 的练习页 CSS
 * 只有 `data-theme="light"` 一套浅色覆盖，另外三档没有任何规则 —— 选了也不生效。
 * 2026-11 用户决定：只保留真正生效的两档。
 */
const THEME_STYLE_CHOICES: Array<{ id: ThemeStyle; label: string }> = [
  { id: "light", label: "浅色模式" },
  { id: "dark", label: "深色模式" },
]

/**
 * 纠错方式（2026-11-24 用户要求）：
 *   · 整句 = 一直以来的手感，敲完整句按回车才统一判，错的一起标红；
 *   · 逐词 = 每按一次空格就判当前这个词，打错当场标红，不必等整句。
 * 存的仍是 `instantWordCheck`（boolean），默认 false 即「整句」，
 * 所以老用户的存档读出来行为不变。
 */
const CORRECTION_MODE_CHOICES: Array<{ id: "sentence" | "word"; label: string }> = [
  { id: "sentence", label: "整句提交后纠错" },
  { id: "word", label: "逐词即时纠错" },
]

const THEME_SWATCHES: Record<ThemeStyle, string> = {
  light: "linear-gradient(160deg, #eff6ff, #ffffff)",
  dark: "linear-gradient(160deg, #0f1419, #0a0d12)",
}

/** tab 定义。个性化置顶，方便用户一打开面板就调整主题、键盘与字体。 */
const TABS: TabDef[] = [
  { id: "appearance", icon: "◐", title: "个性化", subtitle: "主题与布局", heading: "个性化", desc: "" },
  { id: "voice", icon: "◖", title: "发音", subtitle: "音色与语速", heading: "发音", desc: "" },
  { id: "audio", icon: "♫", title: "音效", subtitle: "声音反馈", heading: "音效", desc: "" },
  { id: "practice", icon: "◇", title: "答题", subtitle: "输入与反馈", heading: "答题", desc: "" },
  { id: "listening", icon: "▷", title: "听力", subtitle: "朗读与重复", heading: "听力", desc: "" },
  { id: "shortcut", icon: "⌨", title: "快捷键", subtitle: "按键操作", heading: "快捷键", desc: "" },
]

/**
 * 视频跟练页的 tab 顺序。
 *
 * 不复用句子页那四个：视频页没有字体/音标/拆句这些项，却有播放节奏、判分口径、
 * 画面布局三类它独有的设置。复用同一个面板外壳（样式、开关、卡片都一致），
 * 只按 `surface` 换 tab 与内容，避免又长出一套视频专用皮肤。
 */
const VIDEO_TABS: TabDef[] = [
  { id: "appearance", icon: "◐", title: "个性化", subtitle: "主题与字体", heading: "个性化", desc: "调整明暗主题、主题强调色、字体字号与输入框样式。" },
  { id: "playback", icon: "▶", title: "播放", subtitle: "速度与节奏", heading: "播放", desc: "控制视频速度、重复遍数和翻句节奏。" },
  { id: "audio", icon: "♫", title: "音效", subtitle: "声音反馈", heading: "音效", desc: "配置打字键盘音、答对与答错提示音。" },
  { id: "answer", icon: "◇", title: "答题", subtitle: "判分与特效", heading: "答题", desc: "控制提交方式、判分口径、提示与答对礼花。" },
  { id: "video", icon: "▣", title: "视频", subtitle: "布局与画面", heading: "视频", desc: "调整画面位置、字幕遮罩与界面显示。" },
  { id: "shortcut", icon: "⌨", title: "快捷键", subtitle: "快速操作", heading: "快捷键", desc: "查看、自定义和重置快捷键。" },
]

export interface ShortcutRowView {
  id: string
  label: string
  parts: string[]
}

export interface PracticeSettingsPanelProps {
  open: boolean
  /**
   * 面板皮肤：句子练习页（默认）或视频跟练页。
   *
   * 两页共用同一份 `PracticeSettings`、同一套卡片/开关样式，只有 tab 与内容不同。
   * 传 "video" 时第一页是「播放」，视频相关字段全部落在 `video*` 前缀上，
   * 句子页不会看到也不受影响。
   */
  surface?: "sentence" | "video"
  settings: PracticeSettings
  onChange: (patch: Partial<PracticeSettings>) => void
  /**
   * 练习页当前明暗（唯一来源：`practice_theme`）。
   *
   * 历史上这里是 `isDarkTheme(settings.theme)` —— 面板读 `tn_practice_settings.theme`
   * （四档、缺省浅色），壳读 `practice_theme`（两档、缺省深色），于是默认进练习页
   * 是黑的、打开面板却是浅色的。2026-11 用户拍板只留两档、只留一个来源，
   * 面板改为直接接收壳的明暗，自己不再推断。
   */
  themeStyle: ThemeStyle
  /** 切换练习页明暗。由调用方写回 `practice_theme` 并同步壳的 `data-theme`。 */
  onThemeStyleChange: (next: ThemeStyle) => void
  onClose: () => void
  onShowChineseChange?: (next: boolean) => void
  /** 句图大小档位（练习页「课程图片」卡）。 */
  sentenceImageScale?: string
  sentenceImageScaleOptions?: Array<{ id: string; label: string }>
  onSentenceImageScaleChange?: (id: string) => void
  /** 快捷键 tab 里的只读行。 */
  shortcutRows?: ShortcutRowView[]
  onEditShortcuts?: () => void
  onResetShortcuts?: () => void
  /** 当前练习模式是否支持拆句重组（不支持时这张卡不渲染）。 */
  showSegmentPractice?: boolean
  /**
   * 发音偏好的真实音色。面板本身不认识 TTS 来源（有道 / 系统），只渲染传进来的
   * 列表：`youdao:<name>`、`browser:`（系统默认）、`browser:<name>`。
   * 传空数组时这一卡不渲染。
   */
  sentenceAudio?: {
    count: number; setCount: (count: number) => void
    volume: number; setVolume: (volume: number) => void
    reviewCount: number; setReviewCount: (count: number) => void
    preview: () => void
    prefillNames: boolean; toggleNames: () => void
  }
  voiceValue?: string
  voiceOptions?: Array<{ id: string; label: string }>
  onVoiceChange?: (id: string) => void
  /**
   * 键盘风格（练习页键盘的皮肤）。2026-11 用户反馈「设置里怎么没有键盘样式了」：
   * 合并面板后它被塞进「更多设置」的二级下拉，等于找不到 —— 这里提到「外观」tab
   * 一级，选项文案与配色取自 `PKB_SKIN_LIST`（与 `/keyboard-lab` 共用一份），
   * 不传就不渲染这一卡。
   */
  skin?: string
  skinOptions?: ReadonlyArray<{ id: string; label: string; hint?: string; image?: string }>
  onSkinChange?: (id: string) => void
}

/* ── 小控件 ──────────────────────────────────────────────────────────────── */

function SettingCard({
  label,
  value,
  children,
  note,
}: {
  label: string
  value?: string
  children: React.ReactNode
  note?: string
}) {
  return (
    <div className="psx-card">
      <div className="psx-card-header">
        <span>{label}</span>
        {value ? <b>{value}</b> : null}
      </div>
      {children}
      {note ? <p className="psx-card-note">{note}</p> : null}
    </div>
  )
}

function ChoiceGroup<T extends string>({
  options,
  value,
  columns,
  variant,
  onSelect,
  renderPrefix,
}: {
  options: Array<{ id: T; label: string }>
  value: T
  columns: 2 | 3 | 4 | 5 | "font"
  variant?: string
  onSelect: (id: T) => void
  renderPrefix?: (id: T) => React.ReactNode
}) {
  return (
    <div className={`psx-choices psx-choices--${columns}`}>
      {options.map((opt) => (
        <button
          key={opt.id}
          type="button"
          className={`psx-choice${value === opt.id ? " psx-choice--active" : ""}`}
          onClick={() => onSelect(opt.id)}
          aria-pressed={value === opt.id}
          data-variant={variant}
        >
          {renderPrefix?.(opt.id)}
          {opt.label}
        </button>
      ))}
    </div>
  )
}

function Toggle({ on, onToggle, label }: { on: boolean; onToggle: () => void; label: string }) {
  return (
    <button
      type="button"
      className="psx-toggle"
      data-on={on}
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={onToggle}
    />
  )
}

function SwitchRow({
  label,
  on,
  onToggle,
}: {
  label: React.ReactNode
  on: boolean
  onToggle: () => void
}) {
  return (
    <div className="psx-switch-row">
      <span>{label}</span>
      <Toggle on={on} onToggle={onToggle} label={typeof label === "string" ? label : "开关"} />
    </div>
  )
}

function Slider({
  min,
  max,
  step,
  value,
  onChange,
  ariaLabel,
}: {
  min: number
  max: number
  step: number
  value: number
  onChange: (v: number) => void
  ariaLabel: string
}) {
  const pct = `${((value - min) / (max - min)) * 100}%`
  return (
    <input
      type="range"
      className="psx-range"
      min={min}
      max={max}
      step={step}
      value={value}
      aria-label={ariaLabel}
      style={{ ["--range-progress" as string]: pct }}
      onChange={(e) => onChange(Number(e.target.value))}
    />
  )
}

/* ── 分组布局（个性化页） ────────────────────────────────────────────────────
 * 一组相关设置 = 一张卡：标题 + 一句说明 + 吸顶的实时预览 + 若干字段。
 * 预览吸顶（sticky）：组内设置项较多时，往下滚着调也能一直看到效果。 */

function Group({
  title,
  desc,
  preview,
  children,
}: {
  title: string
  desc?: string
  preview?: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <section className="psx-group">
      <header className="psx-group-head">
        <h4>{title}</h4>
        {desc ? <p>{desc}</p> : null}
      </header>
      {preview ? (
        <div className="psx-group-preview" aria-label={`${title}预览`}>
          <span className="psx-group-preview-tag">实时预览</span>
          {preview}
        </div>
      ) : null}
      <div className="psx-group-body">{children}</div>
    </section>
  )
}

function Field({
  label,
  value,
  hint,
  inline,
  children,
}: {
  label: string
  value?: React.ReactNode
  hint?: React.ReactNode
  inline?: boolean
  children: React.ReactNode
}) {
  return (
    <div className={`psx-field${inline ? " psx-field--inline" : ""}`}>
      <div className="psx-field-head">
        <span>{label}</span>
        {value ? <b>{value}</b> : null}
      </div>
      <div className="psx-field-control">{children}</div>
      {hint ? <p className="psx-field-hint">{hint}</p> : null}
    </div>
  )
}

/** 颜色一行：预设色点 + 自由取色。空串 = 跟随主题。 */
function ColorPicker({ label, value, onPick }: { label: string; value: string; onPick: (hex: string) => void }) {
  return (
    <div className="psx-color-swatches">
      {CUSTOM_COLOR_PRESETS.map((hex) => (
        <button
          key={hex || "default"}
          type="button"
          className={`psx-color-dot${!hex ? " psx-color-dot--default" : ""}${value === hex ? " psx-color-dot--active" : ""}`}
          style={hex ? ({ "--dot": hex } as React.CSSProperties) : undefined}
          title={hex || "跟随主题"}
          aria-label={`${label}：${hex || "跟随主题"}`}
          aria-pressed={value === hex}
          onClick={() => onPick(hex)}
        />
      ))}
      <input
        type="color"
        className="psx-color-picker"
        value={value || "#38bdf8"}
        aria-label={`自定义${label}`}
        onChange={(e) => onPick(e.target.value)}
      />
    </div>
  )
}

function VolumeRow({ value, onChange, onPreview, label }: { value: number; onChange: (v: number) => void; onPreview: () => void; label: string }) {
  return (
    <div className="psx-audio-volume">
      <span>音量</span>
      <Slider min={0} max={1} step={0.05} value={value} onChange={onChange} ariaLabel={`${label}音量`} />
      <b>{Math.round(value * 100)}%</b>
      <button type="button" className="psx-preview-btn" onClick={onPreview}>
        试听
      </button>
    </div>
  )
}

/* ── 主组件 ──────────────────────────────────────────────────────────────── */

export default function PracticeSettingsPanel({
  open,
  surface = "sentence",
  settings,
  onChange,
  themeStyle,
  onThemeStyleChange,
  onClose,
  onShowChineseChange,
  sentenceImageScale,
  sentenceImageScaleOptions,
  onSentenceImageScaleChange,
  shortcutRows,
  onEditShortcuts,
  onResetShortcuts,
  showSegmentPractice = true,
  sentenceAudio,
  voiceValue,
  voiceOptions,
  onVoiceChange,
  skin,
  skinOptions,
  onSkinChange,
}: PracticeSettingsPanelProps) {
  const tabs = surface === "video" ? VIDEO_TABS : TABS
  /** 键名文案：Mac 说 Control / Option / Command，其它平台说 Ctrl / Alt / Win。 */
  const isMac = useIsMacPlatform()
  const firstTab: TabId = surface === "video" ? "playback" : "appearance"
  const [tab, setTab] = useState<TabId>(firstTab)
  const modalRef = useRef<HTMLDivElement | null>(null)
  const dark = themeStyle === "dark"

  /**
   * 每次打开都回到第一个 tab —— 和原站一致，避免停在上次看的那页。
   *
   * 用「渲染期比对上一次的 open」而不是 useEffect：effect 里同步 setState 会
   * 触发级联渲染（react-hooks/set-state-in-effect），而这里本质上就是「props 变了
   * 顺带调一下 state」，React 官方推荐在渲染期做。
   */
  const [prevOpen, setPrevOpen] = useState(open)
  if (open !== prevOpen) {
    setPrevOpen(open)
    // 回第一个 tab。视频页的第一个 tab 是「播放」，不能写死 appearance ——
    // 否则视频页打开面板时 tab 高亮是对的、内容却是句子页的「外观」。
    if (open) setTab(firstTab)
  }

  /** ESC 关闭 + 打开期间锁页面滚动。 */
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation()
        onClose()
      }
    }
    window.addEventListener("keydown", onKey, true)
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = "hidden"
    return () => {
      window.removeEventListener("keydown", onKey, true)
      document.body.style.overflow = prevOverflow
    }
  }, [open, onClose])

  /** 任何一次点击都顺便解锁音频上下文（面板里的「试听」要靠它）。 */
  const withAudio = useCallback((fn: () => void) => {
    void unlockAudio().then(fn)
  }, [])

  if (!open) return null

  const activeTab = tabs.find((t) => t.id === tab) ?? tabs[0]
  const font = fontOption(settings.fontFamily)

  // 挂到 document.body：练习页的 `.learning-container` 带 `animation: … forwards`，
  // computed transform 非 none 会让 `position: fixed` 改以它为 containing block，
  // 遮罩盖不满屏（练习页里另几处弹窗踩过同一个坑）。
  return createPortal(
    <div className="psx-overlay" role="presentation">
      <div className="psx-backdrop" onClick={onClose} aria-hidden="true" />
      <div
        className={`psx-modal${dark ? " psx-modal--dark" : ""}`}
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-label="练习设置"
      >
        <div className="psx-header">
          <h2 className="psx-title">练习设置</h2>
          <p className="psx-subtitle">调整后立即生效</p>
          <button type="button" className="psx-close" onClick={onClose} aria-label="关闭">
            ×
          </button>
        </div>

        <div className="psx-layout">
          <nav className="psx-tabs" aria-label="设置分类">
            {tabs.map((t) => (
              <button
                key={t.id}
                type="button"
                className={`psx-tab${tab === t.id ? " psx-tab--active" : ""}`}
                onClick={() => setTab(t.id)}
                aria-current={tab === t.id}
              >
                <span className="psx-tab-icon" aria-hidden="true">
                  {t.icon}
                </span>
                <span className="psx-tab-text">
                  <strong>{t.title}</strong>
                  <small>{t.subtitle}</small>
                </span>
              </button>
            ))}
          </nav>

          <div key={tab} className="psx-content">
            <div className="psx-section-heading">
              <h3>{activeTab.heading}</h3>
              {activeTab.desc ? <p>{activeTab.desc}</p> : null}
            </div>

            {tab === "appearance" ? (
              <>
                {/* ① 主题与配色 */}
                <Group
                  title="主题与配色"
                  desc="练习页明暗模式、品牌强调色与自定义颜色。"
                  preview={
                    <div
                      className="psx-page-preview"
                      style={{
                        background: settings.customBgColor || (dark ? "#0f172a" : "#ffffff"),
                        color: settings.customTextColor || (dark ? "#e2e8f0" : "#1e293b"),
                      }}
                    >
                      <div className="psx-page-preview-bar">
                        <i
                          style={{
                            width: "62%",
                            background:
                              ACCENT_COLOR_OPTIONS.find((o) => o.id === settings.accentColor)?.swatch ??
                              "#2563eb",
                          }}
                        />
                      </div>
                      <div className="psx-page-preview-top">
                        <span>日常口语 · 第 1 课</span>
                        <span style={{ opacity: 0.68 }}>3 / 12</span>
                      </div>
                      <div className="psx-page-preview-center">
                        <span className="psx-page-preview-zh">你好，世界！</span>
                        <span
                          className="psx-page-preview-word"
                          style={{ color: settings.customAnswerColor || settings.customTextColor || undefined }}
                        >
                          Hello, world!
                        </span>
                      </div>
                      <div className="psx-page-preview-foot">
                        <span>音频 · 词典 · 收藏</span>
                        <span
                          className="psx-page-preview-main"
                          style={{
                            background:
                              ACCENT_COLOR_OPTIONS.find((o) => o.id === settings.accentColor)?.swatch ??
                              "#2563eb",
                          }}
                        >
                          下一题 →
                        </span>
                      </div>
                    </div>
                  }
                >
                  <div className="psx-field-grid">
                    <Field label="显示风格">
                      <ChoiceGroup
                        options={THEME_STYLE_CHOICES}
                        value={themeStyle}
                        columns={2}
                        onSelect={onThemeStyleChange}
                        renderPrefix={(id) => (
                          <span
                            className="psx-theme-swatch"
                            aria-hidden="true"
                            style={{ ["--swatch" as string]: THEME_SWATCHES[id] }}
                          />
                        )}
                      />
                    </Field>
                    <Field label="直播绿幕模式" hint="OBS 抠绿幕时将绿/青替换为蓝/橙。">
                      <SwitchRow
                        label="开启绿幕安全配色"
                        on={settings.greenScreenSafe}
                        onToggle={() => onChange({ greenScreenSafe: !settings.greenScreenSafe })}
                      />
                    </Field>
                  </div>
                  <Field label="主题色" value={ACCENT_COLOR_OPTIONS.find((o) => o.id === settings.accentColor)?.label}>
                    <ChoiceGroup
                      options={ACCENT_COLOR_OPTIONS.map((o) => ({ id: o.id, label: o.label }))}
                      value={settings.accentColor}
                      columns={5}
                      onSelect={(id) => onChange({ accentColor: id })}
                      renderPrefix={(id) => (
                        <span
                          className="psx-theme-swatch"
                          aria-hidden="true"
                          style={{ ["--swatch" as string]: ACCENT_COLOR_OPTIONS.find((o) => o.id === id)?.swatch ?? "#2563eb" }}
                        />
                      )}
                    />
                  </Field>
                  <Field label="答题输入颜色" value={settings.customAnswerColor ? undefined : "跟随主题"} inline>
                    <ColorPicker label="答题输入颜色" value={settings.customAnswerColor} onPick={(hex) => onChange({ customAnswerColor: hex })} />
                  </Field>
                  <Field label="页面字体颜色" value={settings.customTextColor ? undefined : "跟随主题"} inline>
                    <ColorPicker label="页面字体颜色" value={settings.customTextColor} onPick={(hex) => onChange({ customTextColor: hex })} />
                  </Field>
                  <Field label="页面背景颜色" value={settings.customBgColor ? undefined : "跟随主题"} inline>
                    <ColorPicker label="页面背景颜色" value={settings.customBgColor} onPick={(hex) => onChange({ customBgColor: hex })} />
                  </Field>
                  {customColorWarnings(settings, dark ? "dark" : "light").map((msg) => (
                    <p key={msg} className="psx-card-note psx-card-warning" role="alert">
                      ⚠️ {msg}
                    </p>
                  ))}
                  {settings.greenScreenSafe ? (
                    <p className="psx-card-note psx-card-warning">已开启直播绿幕模式：请避免选择绿色 / 青色，否则直播抠像时会被抠成透明。</p>
                  ) : null}
                  {settings.accentColor !== "default" || settings.customAnswerColor || settings.customTextColor || settings.customBgColor || settings.answerRevealColor ? (
                    <div className="psx-group-actions">
                      <button
                        type="button"
                        className="psx-ghost-btn"
                        onClick={() =>
                          onChange({
                            accentColor: "default",
                            customAnswerColor: "",
                            customTextColor: "",
                            customBgColor: "",
                            answerRevealColor: "",
                          })
                        }
                      >
                        恢复默认配色
                      </button>
                    </div>
                  ) : null}
                </Group>

                {/* ② 界面布局（仅句子练习页生效） */}
                {surface !== "video" ? (
                <Group title="界面布局" desc="键盘外观、课程配图与底部工具栏密度。">
                  {skinOptions && skinOptions.length > 0 ? (
                    <Field
                      label="键盘风格"
                      value={skinOptions.find((o) => o.id === skin)?.label ?? "默认"}
                      hint="打开「键盘指法」时展示所选键盘外观。"
                    >
                      <div className="psx-choices psx-choices--4 psx-kbd-grid">
                        {skinOptions.map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            className={`psx-choice psx-kbd-choice${skin === opt.id ? " psx-choice--active" : ""}`}
                            title={opt.hint}
                            onClick={() => onSkinChange?.(opt.id)}
                            aria-pressed={skin === opt.id}
                            data-skin={opt.id}
                          >
                            {opt.image ? (
                              <span className="psx-kbd-thumb psx-kbd-thumb--img" data-skin={opt.id} aria-hidden="true">
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img className="psx-kbd-thumb-img" src={opt.image} alt="" loading="lazy" />
                              </span>
                            ) : (
                              <span className="psx-kbd-thumb" data-skin={opt.id} aria-hidden="true">
                                <i /><i /><i /><i /><i /><i /><i /><i />
                              </span>
                            )}
                            <span className="psx-kbd-label">{opt.label}</span>
                          </button>
                        ))}
                      </div>
                    </Field>
                  ) : null}
                  <div className="psx-field-grid">
                    <Field label="课程图片" value={settings.showCourseImage ? sentenceImageScaleOptions?.find((o) => o.id === sentenceImageScale)?.label : "已隐藏"}>
                      <SwitchRow
                        label="显示练习配图"
                        on={settings.showCourseImage}
                        onToggle={() => onChange({ showCourseImage: !settings.showCourseImage })}
                      />
                      {settings.showCourseImage && sentenceImageScaleOptions?.length ? (
                        <div className="psx-choices psx-choices--4" style={{ marginTop: "0.35rem" }}>
                          {sentenceImageScaleOptions.map((o) => (
                            <button
                              key={o.id}
                              type="button"
                              className={`psx-choice${o.id === sentenceImageScale ? " psx-choice--active" : ""}`}
                              onClick={() => onSentenceImageScaleChange?.(o.id)}
                            >
                              {o.label}
                            </button>
                          ))}
                        </div>
                      ) : null}
                    </Field>
                    <Field label="底部工具栏样式" value={settings.toolbarDensity === "compact" ? "紧凑" : "常规"}>
                      <ChoiceGroup
                        options={[{ id: "normal" as const, label: "常规" }, { id: "compact" as const, label: "紧凑" }]}
                        value={settings.toolbarDensity}
                        columns={2}
                        onSelect={(id) => onChange({ toolbarDensity: id })}
                      />
                    </Field>
                  </div>
                </Group>
                ) : null}

                {/* ③ 答题文字：字体 / 输入框样式 / 英文字号 / 中文题目字号 */}
                <Group
                  title="答题文字"
                  desc="中文题目与英文输入词格的字体、样式和字号。"
                  preview={
                    <div className="psx-pv-question">
                      <div
                        className="psx-pv-zh"
                        style={{
                          fontSize: `${Math.max(0.95, settings.chineseFontSize * 0.68)}rem`,
                          color: settings.customTextColor || undefined,
                        }}
                      >
                        你好吗？
                      </div>
                      <div className="psx-pv-slots">
                        {["How", "are", "yo"].map((w, i) => (
                          <span
                            key={w}
                            className={`psx-pv-slot psx-pv-slot--${settings.inputStyle}${i === 2 ? " psx-pv-slot--active" : ""}`}
                            style={{
                              fontFamily: font.family,
                              fontWeight: font.weight,
                              fontSize: `${Math.max(1.05, settings.fontSize * 0.56)}rem`,
                              color: settings.customAnswerColor || settings.customTextColor || undefined,
                            }}
                          >
                            {w}
                          </span>
                        ))}
                      </div>
                    </div>
                  }
                >
                  <Field label="字体" value={font.label}>
                    <div className="psx-choices psx-choices--font">
                      {FONT_OPTIONS.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          className={`psx-choice${settings.fontFamily === opt.id ? " psx-choice--active" : ""}`}
                          style={{ fontFamily: opt.family, fontWeight: opt.weight }}
                          onClick={() => onChange({ fontFamily: opt.id })}
                          aria-pressed={settings.fontFamily === opt.id}
                        >
                          <span className="psx-font-sample" aria-hidden="true" style={{ fontFamily: opt.family, fontWeight: opt.weight }}>
                            {opt.sample}
                          </span>
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </Field>
                  <Field label="输入框样式" value={settings.inputStyle === "underline" ? "横线" : "方框"} inline>
                    <ChoiceGroup
                      options={INPUT_STYLE_OPTIONS}
                      value={settings.inputStyle}
                      columns={2}
                      onSelect={(id) => onChange({ inputStyle: id })}
                    />
                  </Field>
                  <div className="psx-field-grid">
                    <Field label="英文字号" value={`${Math.round((settings.fontSize / 3) * 100)}%`}>
                      <Slider
                        min={FONT_SIZE_RANGE.min}
                        max={FONT_SIZE_RANGE.max}
                        step={FONT_SIZE_RANGE.step}
                        value={settings.fontSize}
                        onChange={(v) => onChange({ fontSize: v })}
                        ariaLabel="英文字号"
                      />
                    </Field>
                    <Field label="中文题目字号" value={`${Math.round((settings.chineseFontSize / 2) * 100)}%`}>
                      <Slider
                        min={CHINESE_FONT_SIZE_RANGE.min}
                        max={CHINESE_FONT_SIZE_RANGE.max}
                        step={CHINESE_FONT_SIZE_RANGE.step}
                        value={settings.chineseFontSize}
                        onChange={(v) => onChange({ chineseFontSize: v })}
                        ariaLabel="中文题目字号"
                      />
                    </Field>
                  </div>
                </Group>

                {/* ④ 显示答案与语法（仅句子练习页生效） */}
                {surface !== "video" ? (
                <Group
                  title="显示答案与语法"
                  desc="查看答案展开层、复习页及上方语法词性标签。"
                  preview={
                    <div className={`psx-pv-answer${dark ? " is-dark" : ""}`}>
                      <div className="psx-pv-answer-words">
                        {[
                          { w: "How", pos: "副词", c: "#8b5cf6" },
                          { w: "are", pos: "动词", c: "#f97316" },
                          { w: "you?", pos: "代词", c: "#0284c7" },
                        ].map((t) => (
                          <span key={t.w} className="psx-pv-answer-token">
                            <span
                              className="psx-pv-pos"
                              style={{
                                background: t.c,
                                fontSize: `${0.78 * settings.syntaxFontScale}rem`,
                                filter: `brightness(${settings.syntaxBrightness}) saturate(${SYNTAX_COLOR_SCHEME_OPTIONS.find((o) => o.id === settings.syntaxColorScheme)?.saturate ?? 1})`,
                              }}
                            >
                              {t.pos}
                            </span>
                            <span
                              className="psx-pv-answer-word"
                              style={{
                                fontSize: `${1.42 * settings.answerRevealScale}rem`,
                                color: settings.answerRevealColor || undefined,
                              }}
                            >
                              {t.w}
                            </span>
                          </span>
                        ))}
                      </div>
                      <div className="psx-pv-answer-hidden">
                        <span>隐藏答案模糊：</span>
                        <b style={{ filter: `blur(${settings.answerBlur * 0.55}px)` }}>Fine, thank you.</b>
                      </div>
                    </div>
                  }
                >
                  <div className="psx-field-grid">
                    <Field label="答案字号" value={`${Math.round(settings.answerRevealScale * 100)}%`}>
                      <Slider
                        min={ANSWER_REVEAL_SCALE_RANGE.min}
                        max={ANSWER_REVEAL_SCALE_RANGE.max}
                        step={ANSWER_REVEAL_SCALE_RANGE.step}
                        value={settings.answerRevealScale}
                        onChange={(v) => onChange({ answerRevealScale: v })}
                        ariaLabel="答案字号"
                      />
                    </Field>
                    <Field label="语法词性字号" value={`${Math.round(settings.syntaxFontScale * 100)}%`}>
                      <Slider
                        min={SYNTAX_FONT_SIZE_RANGE.min}
                        max={SYNTAX_FONT_SIZE_RANGE.max}
                        step={SYNTAX_FONT_SIZE_RANGE.step}
                        value={settings.syntaxFontScale}
                        onChange={(v) => onChange({ syntaxFontScale: v })}
                        ariaLabel="语法词性字号"
                      />
                    </Field>
                  </div>
                  <div className="psx-field-grid">
                    <Field label="语法词性颜色">
                      <ChoiceGroup
                        options={SYNTAX_COLOR_SCHEME_OPTIONS.map((o) => ({ id: o.id, label: o.label }))}
                        value={settings.syntaxColorScheme}
                        columns={3}
                        onSelect={(id) => onChange({ syntaxColorScheme: id })}
                      />
                    </Field>
                    <Field label="答案文字颜色" value={settings.answerRevealColor ? undefined : "跟随主题"}>
                      <ColorPicker
                        label="答案文字颜色"
                        value={settings.answerRevealColor}
                        onPick={(hex) => onChange({ answerRevealColor: hex })}
                      />
                    </Field>
                  </div>
                  <div className="psx-field-grid">
                    <Field label="语法词性色彩亮度" value={`${Math.round(settings.syntaxBrightness * 100)}%`}>
                      <Slider
                        min={SYNTAX_BRIGHTNESS_RANGE.min}
                        max={SYNTAX_BRIGHTNESS_RANGE.max}
                        step={SYNTAX_BRIGHTNESS_RANGE.step}
                        value={settings.syntaxBrightness}
                        onChange={(v) => onChange({ syntaxBrightness: v })}
                        ariaLabel="语法词性色彩亮度"
                      />
                    </Field>
                    <Field
                      label="隐藏答案模糊程度"
                      value={settings.answerBlur <= 5 ? "轻微" : settings.answerBlur <= 10 ? "适中" : "很模糊"}
                    >
                      <Slider
                        min={ANSWER_BLUR_RANGE.min}
                        max={ANSWER_BLUR_RANGE.max}
                        step={ANSWER_BLUR_RANGE.step}
                        value={settings.answerBlur}
                        onChange={(v) => onChange({ answerBlur: v })}
                        ariaLabel="隐藏答案模糊程度"
                      />
                    </Field>
                  </div>
                </Group>
                ) : null}
              </>
            ) : null}

            {tab === "voice" ? (
              <>
                <SettingCard
                  label="发音偏好"
                  value={
                    voiceOptions?.find((o) => o.id === voiceValue)?.label?.replace(/^(有道|系统) · /, "") ??
                    // 老配置里选过系统语音：四个有道音色都不匹配，显示实际来源，
                    // 否则卡片值区会是空白，看起来像设置丢了。
                    (voiceValue?.startsWith("browser:") ? "系统语音（旧配置）" : undefined)
                  }
                >
                  {voiceOptions && voiceOptions.length > 0 && onVoiceChange ? (
                    <ChoiceGroup
                      options={voiceOptions}
                      value={voiceValue ?? ""}
                      columns={2}
                      onSelect={onVoiceChange}
                    />
                  ) : null}
                </SettingCard>

                <SettingCard label="朗读语速" value={`${settings.speechRate}x`}>
                  <ChoiceGroup
                    options={SPEECH_RATES.map((r) => ({ id: String(r), label: `${r}x` }))}
                    value={String(settings.speechRate)}
                    columns={4}
                    onSelect={(id) => onChange({ speechRate: Number(id) })}
                  />
                </SettingCard>

                {sentenceAudio && <SettingCard label="发音人音量">
                  <VolumeRow label="朗读" value={sentenceAudio.volume} onChange={sentenceAudio.setVolume} onPreview={sentenceAudio.preview} />
                </SettingCard>}

                <SettingCard label="口语评测" note="录音增强仅优化麦克风采集，不改变评分标准。">
                  <div className="psx-switch-stack">
                    <SwitchRow
                      label="评测后自动播放原音"
                      on={settings.speakingAutoPlay}
                      onToggle={() => onChange({ speakingAutoPlay: !settings.speakingAutoPlay })}
                    />
                    <SwitchRow
                      label="录音增强（降噪与自动增益）"
                      on={settings.recordingEnhance}
                      onToggle={() => onChange({ recordingEnhance: !settings.recordingEnhance })}
                    />
                  </div>
                </SettingCard>
              </>
            ) : null}

            {tab === "listening" && sentenceAudio && <>
              <SettingCard label="切题后自动朗读" note="手动档不自动出声，仍可随时点击朗读。">
                <ChoiceGroup value={String(sentenceAudio.count)} columns={4} options={[0, 1, 2, 3, 4, 5].map(n => ({ id: String(n), label: n ? `${n} 次` : "手动" }))} onSelect={id => sentenceAudio.setCount(Number(id))} />
              </SettingCard>
              <SettingCard label="答题正确后朗读">
                <ChoiceGroup value={String(sentenceAudio.reviewCount)} columns={4} options={[0, 1, 2, 3].map(n => ({ id: String(n), label: n ? `${n} 次` : "关闭" }))} onSelect={id => sentenceAudio.setReviewCount(Number(id))} />
              </SettingCard>
              <SettingCard label="一句读完后" note="仅在「学习模式」生效（听写、拼图需要作答，不会自动跳题）；只切换题目，不会把听过的句子记为答对。">
                <SwitchRow
                  label="自动切到下一题"
                  on={settings.listeningAutoNext}
                  onToggle={() => onChange({ listeningAutoNext: !settings.listeningAutoNext })}
                />
              </SettingCard>
              <SettingCard
                label="一章读完后"
                value={LISTENING_CHAPTER_END_OPTIONS.find((o) => o.id === settings.listeningChapterEnd)?.label}
              >
                <ChoiceGroup
                  value={settings.listeningChapterEnd}
                  columns={3}
                  options={LISTENING_CHAPTER_END_OPTIONS}
                  onSelect={(id) => onChange({ listeningChapterEnd: id })}
                />
              </SettingCard>
            </>}
            {tab === "audio" ? (
              <>
                <SettingCard label="键盘音效" value={KEYBOARD_SOUND_OPTIONS.find((o) => o.id === settings.keyboardSoundId)?.label}>
                  <div className="psx-switch-row" style={{ marginBottom: "0.55rem" }}>
                    <span>打字时播放</span>
                    <Toggle
                      on={settings.keyboardSoundEnabled}
                      onToggle={() => onChange({ keyboardSoundEnabled: !settings.keyboardSoundEnabled })}
                      label="键盘音效开关"
                    />
                  </div>
                  <ChoiceGroup
                    options={KEYBOARD_SOUND_OPTIONS}
                    value={settings.keyboardSoundId}
                    columns={2}
                    onSelect={(id) => {
                      onChange({ keyboardSoundId: id })
                      withAudio(() => playKeyboardSound(id, settings.keyboardSoundVolume, true))
                    }}
                  />
                  <VolumeRow
                    label="键盘音效"
                    value={settings.keyboardSoundVolume}
                    onChange={(v) => onChange({ keyboardSoundVolume: v })}
                    onPreview={() => withAudio(() => playKeyboardSound(settings.keyboardSoundId, settings.keyboardSoundVolume, true))}
                  />
                </SettingCard>

                <SettingCard label="答对音效" value={SUCCESS_SOUND_OPTIONS.find((o) => o.id === settings.successSoundId)?.label}>
                  <div className="psx-switch-row" style={{ marginBottom: "0.55rem" }}>
                    <span>答对时播放</span>
                    <Toggle
                      on={settings.successSoundEnabled}
                      onToggle={() => onChange({ successSoundEnabled: !settings.successSoundEnabled })}
                      label="答对音效开关"
                    />
                  </div>
                  <ChoiceGroup
                    options={SUCCESS_SOUND_OPTIONS}
                    value={settings.successSoundId}
                    columns={2}
                    onSelect={(id) => {
                      onChange({ successSoundId: id })
                      withAudio(() => playSuccessSound(id, settings.successSoundVolume, true, { preview: true }))
                    }}
                  />
                  <VolumeRow
                    label="答对音效"
                    value={settings.successSoundVolume}
                    onChange={(v) => onChange({ successSoundVolume: v })}
                    onPreview={() =>
                      withAudio(() =>
                        playSuccessSound(settings.successSoundId, settings.successSoundVolume, true, { preview: true }),
                      )
                    }
                  />
                </SettingCard>

                <SettingCard label="答错音效" value={ERROR_SOUND_OPTIONS.find((o) => o.id === settings.errorSoundId)?.label}>
                  <div className="psx-switch-row" style={{ marginBottom: "0.55rem" }}>
                    <span>答错时播放</span>
                    <Toggle
                      on={settings.errorSoundEnabled}
                      onToggle={() => onChange({ errorSoundEnabled: !settings.errorSoundEnabled })}
                      label="答错音效开关"
                    />
                  </div>
                  <ChoiceGroup
                    options={ERROR_SOUND_OPTIONS}
                    value={settings.errorSoundId}
                    columns={2}
                    onSelect={(id) => {
                      onChange({ errorSoundId: id })
                      withAudio(() => playErrorSound(id, settings.errorSoundVolume, true, { preview: true }))
                    }}
                  />
                  <VolumeRow
                    label="答错音效"
                    value={settings.errorSoundVolume}
                    onChange={(v) => onChange({ errorSoundVolume: v })}
                    onPreview={() =>
                      withAudio(() => playErrorSound(settings.errorSoundId, settings.errorSoundVolume, true, { preview: true }))
                    }
                  />
                </SettingCard>

                <SettingCard label="进入下一题音效" value={QUESTION_SOUND_OPTIONS.find((o) => o.id === settings.questionSoundId)?.label}>
                  <div className="psx-switch-row" style={{ marginBottom: "0.55rem" }}>
                    <span>切题时播放</span>
                    <Toggle
                      on={settings.questionSoundEnabled}
                      onToggle={() => onChange({ questionSoundEnabled: !settings.questionSoundEnabled })}
                      label="进入下一题音效开关"
                    />
                  </div>
                  <ChoiceGroup
                    options={QUESTION_SOUND_OPTIONS}
                    value={settings.questionSoundId}
                    columns={2}
                    onSelect={(id) => {
                      onChange({ questionSoundId: id })
                      withAudio(() => playQuestionSound(id, settings.questionSoundVolume, true, { preview: true }))
                    }}
                  />
                  <VolumeRow
                    label="进入下一题音效"
                    value={settings.questionSoundVolume}
                    onChange={(v) => onChange({ questionSoundVolume: v })}
                    onPreview={() =>
                      withAudio(() =>
                        playQuestionSound(settings.questionSoundId, settings.questionSoundVolume, true, { preview: true }),
                      )
                    }
                  />
                </SettingCard>

                <SettingCard label="录音与评测提示音" value={`${Math.round(settings.recordStartSoundVolume * 100)}%`}>
                  <div className="psx-switch-stack" style={{ marginBottom: "0.55rem" }}>
                    <SwitchRow
                      label="开始录音时播放提示音"
                      on={settings.recordStartSoundEnabled}
                      onToggle={() => onChange({ recordStartSoundEnabled: !settings.recordStartSoundEnabled })}
                    />
                    <SwitchRow
                      label="口语评测结束播放提示音"
                      on={settings.speakingEndSoundEnabled}
                      onToggle={() => onChange({ speakingEndSoundEnabled: !settings.speakingEndSoundEnabled })}
                    />
                  </div>
                  <VolumeRow
                    label="录音提示音"
                    value={settings.recordStartSoundVolume}
                    onChange={(v) => onChange({ recordStartSoundVolume: v })}
                    onPreview={() =>
                      withAudio(() =>
                        playRecordStartSound(settings.recordStartSoundVolume, true, { preview: true }),
                      )
                    }
                  />
                </SettingCard>
              </>
            ) : null}

            {tab === "practice" ? (
              <>
                <SettingCard label="显示中文">
                  <SwitchRow
                    label="显示中文提示"
                    on={settings.showChinese}
                    onToggle={() => onShowChineseChange?.(!settings.showChinese)}
                  />
                </SettingCard>
                {sentenceAudio && <SettingCard label="标点与人名" note="更改后当前句会重新开始。">
                  <SwitchRow label="忽略人名（预填）" on={sentenceAudio.prefillNames} onToggle={sentenceAudio.toggleNames} />
                </SettingCard>}
                <SettingCard
                  label="纠错方式"
                  value={settings.instantWordCheck ? "逐词即时纠错" : "整句提交后纠错"}
                  note="整句：敲完整句按回车才判，错的一起标红。逐词：每按一次空格就判一个词，打错当场标红。视频跟练页同一口径。"
                >
                  <ChoiceGroup
                    options={CORRECTION_MODE_CHOICES}
                    value={settings.instantWordCheck ? "word" : "sentence"}
                    columns={2}
                    onSelect={(id) => onChange({ instantWordCheck: id === "word" })}
                  />
                </SettingCard>

                <SettingCard label="答题流程"
                   value={settings.puzzleAutoAdvance ? "答对后自动下一题" : "手动进入下一题"}>
                   <SwitchRow
                     label="答对后自动进入下一题"
                     on={settings.puzzleAutoAdvance}
                     onToggle={() => onChange({ puzzleAutoAdvance: !settings.puzzleAutoAdvance })}
                   />
                  {/* 五条开关各自只有一行文字，靠卡片级 gap 撑不开，堆在一起像一段
                      文字墙（用户 2026-11 反馈「上下太紧凑」）。容器统一给纵向间距。 */}
                  <div className="psx-switch-stack">
                    <SwitchRow label="显示音标" on={settings.showPhonetics} onToggle={() => onChange({ showPhonetics: !settings.showPhonetics })} />
                    <SwitchRow label="输入框音标" on={settings.slotPhonetics} onToggle={() => onChange({ slotPhonetics: !settings.slotPhonetics })} />
                    <SwitchRow label="下一句预览" on={settings.nextPreview} onToggle={() => onChange({ nextPreview: !settings.nextPreview })} />
                    <SwitchRow label="声音频谱（朗读时的声波动画）" on={settings.audioVisualizer} onToggle={() => onChange({ audioVisualizer: !settings.audioVisualizer })} />
                    <SwitchRow label="答对后显示「跟读评分」入口" on={settings.showAfterSpeaking} onToggle={() => onChange({ showAfterSpeaking: !settings.showAfterSpeaking })} />
                  </div>
                </SettingCard>
                <SettingCard
                   label="自动显示答案"
                   value={videoAutoRevealLabel(settings.autoRevealAfter)}
                   note="同一句连续答错达到设定次数后自动显示答案；从不表示只由你手动查看。"
                 >
                   <ChoiceGroup
                     options={VIDEO_AUTO_REVEAL_OPTIONS.map((v) => ({ id: String(v), label: v === 0 ? "从不" : `连错 ${v} 次` }))}
                     value={String(settings.autoRevealAfter)}
                     columns={5}
                     onSelect={(id) => onChange({ autoRevealAfter: Number(id) })}
                   />
                 </SettingCard>
                 <SettingCard label="平板输入" note="用 iPad / 平板练习时选择：连了蓝牙键盘选「外接键盘」，只用屏幕打字选「屏幕键盘」，不确定就选「自动」。">
                   <ChoiceGroup
                     options={[{ id: "auto", label: "自动" }, { id: "soft", label: "屏幕键盘" }, { id: "hardware", label: "外接键盘" }]}
                     value={settings.practiceInputMode}
                     columns={3}
                     onSelect={(id) => onChange({ practiceInputMode: id as PracticeSettings["practiceInputMode"] })}
                   />
                   <SwitchRow
                     label="不主动弹出系统虚拟键盘"
                     on={settings.suppressSystemKeyboard}
                     onToggle={() => onChange({ suppressSystemKeyboard: !settings.suppressSystemKeyboard })}
                   />
                   <p className="psx-card-note">连着蓝牙键盘时建议打开：屏幕上就不会再弹出键盘挡住题目。手指点输入框时系统仍可能弹出。</p>
                 </SettingCard>
                 <SettingCard label="平板与外接键盘">
                    <div className="psx-switch-stack">
                      <SwitchRow label="平板手写输入" on={settings.tabletHandwritingEnabled} onToggle={() => onChange({ tabletHandwritingEnabled: !settings.tabletHandwritingEnabled })} />
                      <p className="psx-card-note">想用手指或笔在屏幕上写字母时打开（由系统输入法执行手写，需先在平板设置里开启手写键盘）。</p>
                      <SwitchRow label="外接键盘英文输入" on={settings.externalKeyboardEnglishOnly} onToggle={() => onChange({ externalKeyboardEnglishOnly: !settings.externalKeyboardEnglishOnly })} />
                      <p className="psx-card-note">防止蓝牙键盘误打出中文：只抑制主动弹出软键盘，并阻止最终中文输入。若仍出现拼音，请在键盘上切到英文。</p>
                    </div>
                  </SettingCard>
                  <SettingCard label="听写辅助">
                  <SwitchRow
                    label="空格下显示音标"
                    on={settings.showBlankPhonetic}
                    onToggle={() => onChange({ showBlankPhonetic: !settings.showBlankPhonetic })}
                  />
                </SettingCard>

                {showSegmentPractice ? (
                  <SettingCard label="课程练习">
                    <SwitchRow
                      label="拆句重组"
                      on={settings.segmentPracticeEnabled}
                      onToggle={() => onChange({ segmentPracticeEnabled: !settings.segmentPracticeEnabled })}
                    />
                  </SettingCard>
                ) : null}

                <SettingCard label="沉浸模式">
                  <SwitchRow
                    label="精简导航，保留朗读、答案和切题按钮"
                    on={settings.immersiveMode}
                    onToggle={() => onChange({ immersiveMode: !settings.immersiveMode })}
                  />
                </SettingCard>

                <Group title="答题反馈与声纹" desc="答对单句、完成整课时的庆祝动画（点击样式可立即预览），以及朗读 / 录音时的声纹样式。">
                  <Field label="答对特效" hint="点击下方样式可立即预览效果；设备较卡时可关闭。">
                    <SwitchRow
                      label="答对烟花（单句答对特效）"
                      on={settings.confetti}
                      onToggle={() => onChange({ confetti: !settings.confetti })}
                    />
                    {settings.confetti ? (
                      <div style={{ marginTop: "0.4rem" }}>
                        <ChoiceGroup
                          options={CONFETTI_STYLE_OPTIONS.map((o) => ({ id: o.id, label: `${o.icon} ${o.label}` }))}
                          value={settings.confettiStyle}
                          columns={4}
                          onSelect={(id) => {
                            onChange({ confettiStyle: id })
                            fireSuccessBurst(id)
                          }}
                        />
                      </div>
                    ) : null}
                  </Field>
                  <Field label="课程完成特效">
                    <SwitchRow
                      label="练完整课时放烟花"
                      on={settings.completionConfetti}
                      onToggle={() => onChange({ completionConfetti: !settings.completionConfetti })}
                    />
                  </Field>
                  <div className="psx-field-grid">
                    <Field
                      label="朗读声纹"
                      value={
                        <span className="psx-wave-preview" data-style={settings.speakVisualizerStyle} aria-hidden="true">
                          <i style={{ height: 10 }} /><i style={{ height: 22 }} /><i style={{ height: 15 }} /><i style={{ height: 24 }} /><i style={{ height: 12 }} /><i style={{ height: 19 }} />
                        </span>
                      }
                    >
                      <ChoiceGroup
                        options={VISUALIZER_STYLE_OPTIONS}
                        value={settings.speakVisualizerStyle}
                        columns={3}
                        onSelect={(id) => onChange({ speakVisualizerStyle: id })}
                      />
                    </Field>
                    <Field
                      label="录音声纹"
                      value={
                        <span className="psx-wave-preview" data-style={settings.recordVisualizerStyle} aria-hidden="true">
                          <i style={{ height: 10 }} /><i style={{ height: 22 }} /><i style={{ height: 15 }} /><i style={{ height: 24 }} /><i style={{ height: 12 }} /><i style={{ height: 19 }} />
                        </span>
                      }
                    >
                      <ChoiceGroup
                        options={VISUALIZER_STYLE_OPTIONS}
                        value={settings.recordVisualizerStyle}
                        columns={3}
                        onSelect={(id) => onChange({ recordVisualizerStyle: id })}
                      />
                    </Field>
                  </div>
                </Group>
              </>
            ) : null}

            {tab === "playback" ? (
              <>
                <SettingCard label="倍速" value={`${settings.videoRate}x`}>
                  <ChoiceGroup
                    options={VIDEO_SPEEDS.map((v) => ({ id: String(v), label: `${v}x` }))}
                    value={String(settings.videoRate)}
                    columns={4}
                    onSelect={(id) => onChange({ videoRate: Number(id) })}
                  />
                </SettingCard>

                <SettingCard
                  label="每句播放遍数"
                  value={settings.videoRepeat === 1 ? "不重复" : `${settings.videoRepeat} 遍`}
                >
                  <ChoiceGroup
                    options={VIDEO_REPEATS.map((v) => ({
                      id: String(v),
                      label: v === 1 ? "1 遍" : `${v} 遍`,
                    }))}
                    value={String(settings.videoRepeat)}
                    columns={3}
                    onSelect={(id) => onChange({ videoRepeat: Number(id) })}
                  />
                </SettingCard>

                <SettingCard
                  label="句间停顿"
                  value={videoPauseAfterLabel(settings.videoPauseAfter)}
                  note="上一句结束到下一句开始之间的静默时长。它是句前的空白，和下面「答对停留」不是一回事。"
                >
                  <ChoiceGroup
                    options={VIDEO_PAUSE_AFTER_OPTIONS.map((v) => ({
                      id: String(v),
                      label: v === 0 ? "不停" : `${v}s`,
                    }))}
                    value={String(settings.videoPauseAfter)}
                    columns={4}
                    onSelect={(id) => onChange({ videoPauseAfter: Number(id) })}
                  />
                </SettingCard>

                <SettingCard
                  label="答对停留"
                  value={videoAfterCorrectLabel(settings.videoAfterCorrect)}
                  note="答对后停在结果上多久再翻句。选「手动翻句」时不会自动前进，等你按 → 或点下一句。"
                >
                  <ChoiceGroup
                    options={[
                      { id: "0", label: "手动翻句" },
                      ...VIDEO_AFTER_CORRECT_OPTIONS.map((v) => ({ id: String(v), label: `${v}s` })),
                    ]}
                    value={String(settings.videoAfterCorrect)}
                    columns={4}
                    onSelect={(id) => onChange({ videoAfterCorrect: Number(id) })}
                  />
                </SettingCard>
              </>
            ) : null}

            {tab === "answer" ? (
              <>
                <SettingCard
                  label="纠错方式"
                  value={settings.instantWordCheck ? "逐词即时纠错" : "整句提交后纠错"}
                >
                  <ChoiceGroup
                    options={CORRECTION_MODE_CHOICES}
                    value={settings.instantWordCheck ? "word" : "sentence"}
                    columns={2}
                    onSelect={(id) => onChange({ instantWordCheck: id === "word" })}
                  />
                </SettingCard>

                <SettingCard
                  label="自动显示答案"
                  value={videoAutoRevealLabel(settings.videoAutoRevealAfter)}
                  note="同一句连续答错到设定次数后，自动展开答案，不用再自己按 ↑。"
                >
                  <ChoiceGroup
                    options={VIDEO_AUTO_REVEAL_OPTIONS.map((v) => ({
                      id: String(v),
                      label: v === 0 ? "从不" : `连错 ${v} 次`,
                    }))}
                    value={String(settings.videoAutoRevealAfter)}
                    columns={5}
                    onSelect={(id) => onChange({ videoAutoRevealAfter: Number(id) })}
                  />
                </SettingCard>

                <SettingCard
                  label="空格行为"
                  value={settings.videoSpaceSubmits ? "空格提交整句" : "空格跳格"}
                  note="只影响整句提交模式。逐词纠错下，空格永远只判当前这一个词。"
                >
                  <ChoiceGroup
                    options={[
                      { id: "jump", label: "空格跳格 + Enter 提交" },
                      { id: "submit", label: "空格直接提交整句" },
                    ]}
                    value={settings.videoSpaceSubmits ? "submit" : "jump"}
                    columns={2}
                    onSelect={(id) => onChange({ videoSpaceSubmits: id === "submit" })}
                  />
                </SettingCard>

                <SettingCard label="判分严格度">
                  <div className="psx-switch-stack">
                    <SwitchRow
                      label="忽略大小写"
                      on={settings.videoIgnoreCase}
                      onToggle={() => onChange({ videoIgnoreCase: !settings.videoIgnoreCase })}
                    />
                    <SwitchRow
                      label="撇号可省（don't = dont）"
                      on={settings.videoApostropheOptional}
                      onToggle={() =>
                        onChange({ videoApostropheOptional: !settings.videoApostropheOptional })
                      }
                    />
                    <SwitchRow
                      label="忽略首尾标点"
                      on={settings.videoIgnorePunctuation}
                      onToggle={() =>
                        onChange({ videoIgnorePunctuation: !settings.videoIgnorePunctuation })
                      }
                    />
                    <SwitchRow
                      label="连字符容错（well-known = wellknown）"
                      on={settings.videoHyphenTolerant}
                      onToggle={() => onChange({ videoHyphenTolerant: !settings.videoHyphenTolerant })}
                    />
                  </div>
                </SettingCard>

                <SettingCard label="答对与完课特效" note="点击下方样式可立即预览礼花效果；设备较卡时可关闭。">
                  <div className="psx-switch-stack">
                    <SwitchRow
                      label="答对烟花（单句答对特效）"
                      on={settings.confetti}
                      onToggle={() => onChange({ confetti: !settings.confetti })}
                    />
                    {settings.confetti ? (
                      <div style={{ marginTop: "0.35rem" }}>
                        <ChoiceGroup
                          options={CONFETTI_STYLE_OPTIONS.map((o) => ({ id: o.id, label: `${o.icon} ${o.label}` }))}
                          value={settings.confettiStyle}
                          columns={4}
                          onSelect={(id) => {
                            onChange({ confettiStyle: id })
                            fireSuccessBurst(id)
                          }}
                        />
                      </div>
                    ) : null}
                    <SwitchRow
                      label="练完整课时放烟花"
                      on={settings.completionConfetti}
                      onToggle={() => onChange({ completionConfetti: !settings.completionConfetti })}
                    />
                  </div>
                </SettingCard>
              </>
            ) : null}

            {tab === "video" ? (
              <>
                <SettingCard
                  label="视频布局"
                  value={videoLayoutLabel(settings.videoLayout)}
                  note="左右分栏在电脑宽屏与 iPad 横屏生效；手机竖屏自动切换为上下紧凑布局，避免画面过小。"
                >
                  <div className="psx-video-layout-grid" role="radiogroup" aria-label="视频布局">
                    {VIDEO_LAYOUT_OPTIONS.map((opt) => {
                      const active = settings.videoLayout === opt.id
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          className={`psx-video-layout-card${active ? " is-active" : ""}`}
                          onClick={() => onChange({ videoLayout: opt.id as VideoLayoutId })}
                        >
                          <span className={`psx-vl-preview is-${opt.id}`} aria-hidden="true">
                            <span className="psx-vl-video" />
                            <span className="psx-vl-drill" />
                          </span>
                          <span className="psx-vl-name">{opt.label}</span>
                        </button>
                      )
                    })}
                  </div>
                </SettingCard>

                {settings.videoLayout !== "center" ? (
                  <SettingCard
                    label="画面占比"
                    value={`${settings.videoShare}%`}
                    note="画面占窗口宽度的比例，其余宽度留给逐句输入区。"
                  >
                    <ChoiceGroup
                      options={VIDEO_SHARE_OPTIONS.map((v) => ({ id: String(v), label: `${v}%` }))}
                      value={String(settings.videoShare)}
                      columns={4}
                      onSelect={(id) => onChange({ videoShare: Number(id) })}
                    />
                  </SettingCard>
                ) : null}

                <SettingCard
                  label="遮挡字幕"
                  value={settings.videoMaskEnabled ? "已开启" : "关闭"}
                  note="很多片源自带硬字幕，叠在我们的字幕上会糊成两层。开启后在画面上盖一条遮罩挡住它，位置和高度可调。"
                >
                  <SwitchRow
                    label="开启遮罩"
                    on={settings.videoMaskEnabled}
                    onToggle={() => onChange({ videoMaskEnabled: !settings.videoMaskEnabled })}
                  />
                </SettingCard>

                {settings.videoMaskEnabled ? (
                  <>
                    <SettingCard label="遮罩垂直位置" value={`${settings.videoMaskTop}%`}>
                      <Slider
                        min={40}
                        max={95}
                        step={1}
                        value={settings.videoMaskTop}
                        onChange={(v) => onChange({ videoMaskTop: v })}
                        ariaLabel="遮罩垂直位置"
                      />
                      <div className="psx-range-labels">
                        <span>靠上</span>
                        <span>靠下</span>
                      </div>
                    </SettingCard>

                    <SettingCard label="遮罩高度" value={`${settings.videoMaskHeight}%`}>
                      <Slider
                        min={4}
                        max={30}
                        step={1}
                        value={settings.videoMaskHeight}
                        onChange={(v) => onChange({ videoMaskHeight: v })}
                        ariaLabel="遮罩高度"
                      />
                      <div className="psx-range-labels">
                        <span>窄</span>
                        <span>高</span>
                      </div>
                    </SettingCard>
                  </>
                ) : null}

                <SettingCard label="界面显示">
                  <div className="psx-switch-stack">
                    <SwitchRow
                      label="播放时间"
                      on={settings.videoHudTime}
                      onToggle={() => onChange({ videoHudTime: !settings.videoHudTime })}
                    />
                    <SwitchRow
                      label="学习时长"
                      on={settings.videoHudStudy}
                      onToggle={() => onChange({ videoHudStudy: !settings.videoHudStudy })}
                    />
                    <SwitchRow
                      label="连击数"
                      on={settings.videoHudCombo}
                      onToggle={() => onChange({ videoHudCombo: !settings.videoHudCombo })}
                    />
                    <SwitchRow
                      label="句序计数"
                      on={settings.videoHudCounter}
                      onToggle={() => onChange({ videoHudCounter: !settings.videoHudCounter })}
                    />
                  </div>
                </SettingCard>
              </>
            ) : null}

            {tab === "shortcut" ? (
              <>
                {surface !== "video" ? (
                  <SettingCard
                    label="答案页口语评估与下一句"
                    value={settings.reviewSpeakingKey === "space" ? "空格评估 / Enter 下一句" : "Enter 评估 / 空格下一句"}
                    note="答对后在答案回顾页生效：口语评估与下一句使用 Enter / 空格互换（默认 Enter 口语评估、空格下一句）。"
                  >
                    <ChoiceGroup
                      options={REVIEW_SPEAKING_KEY_OPTIONS}
                      value={settings.reviewSpeakingKey}
                      columns={2}
                      onSelect={(id) => onChange({ reviewSpeakingKey: id })}
                    />
                  </SettingCard>
                ) : null}

                <SettingCard label="当前快捷键">
                  <div className="psx-shortcuts">
                    {(shortcutRows ?? []).map((row) => (
                      <div key={row.id} className="psx-shortcut-row">
                        <div>
                          <div className="psx-shortcut-label">{row.label}</div>
                        </div>
                        <div className="psx-shortcut-capture" data-capturing="false">
                          {row.parts.length ? row.parts.join(" + ") : "未设置"}
                        </div>
                      </div>
                    ))}
                  </div>
                  {!shortcutRows?.length ? <p className="psx-card-note">当前没有可自定义的快捷键。</p> : null}
                </SettingCard>

                {/*
                  视频页的快捷键是固定的（videoShortcutRows 只读），没有编辑器可开。
                  之前这张卡片照样渲染，两个按钮的 onClick 是 undefined —— 点了没反应，
                  像是坏了。改为「没有回调就不渲染这张卡」：以后别的页面接编辑器也不用再改。
                */}
                {onEditShortcuts || onResetShortcuts ? (
                  <SettingCard label="编辑">
                    {onEditShortcuts ? (
                      <>
                        <div className="psx-switch-row">
                          <span>按下新快捷键…</span>
                          <button type="button" className="psx-preview-btn" onClick={onEditShortcuts}>
                            打开编辑器
                          </button>
                        </div>
                        <p className="psx-card-note">
                          {isMac
                            ? "支持单个按键（方向键、数字键、点按 Control / Option / Command / Fn），也可搭配修饰键。"
                            : "支持单个按键（方向键、数字键、点按 Ctrl / Alt / Win / Fn），也可搭配修饰键。"}
                          点按修饰键会在松开时触发。英文字母、撇号、连字符、退格 / Delete，以及 Esc / Tab
                          单按留给练习。Enter 和空格只用于答案页的口语评测、继续下一题，两项可以对调。
                        </p>
                      </>
                    ) : null}
                    <div className="psx-footer-actions">
                      {onResetShortcuts ? (
                        <button type="button" className="psx-text-btn" onClick={onResetShortcuts}>
                          恢复默认
                        </button>
                      ) : null}
                      <button type="button" className="psx-text-btn" onClick={onClose}>
                        关闭
                      </button>
                    </div>
                  </SettingCard>
                ) : null}
              </>
            ) : null}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}
