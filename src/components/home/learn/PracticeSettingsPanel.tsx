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
  CHINESE_FONT_SIZE_RANGE,
  CORRECT_DISPLAY_OPTIONS,
  COURSE_IMAGE_SCALE_AUTO,
  COURSE_IMAGE_SCALE_RANGE,
  ERROR_SOUND_OPTIONS,
  FONT_OPTIONS,
  FONT_SIZE_RANGE,
  INPUT_STYLE_OPTIONS,
  KEYBOARD_SOUND_OPTIONS,
  QUESTION_SOUND_OPTIONS,
  SPEECH_RATES,
  SUCCESS_SOUND_OPTIONS,
  THEME_OPTIONS,
  fontOption,
  isAutoCourseImageScale,
  isDarkTheme,
  themeLabel,
  type PracticeSettings,
} from "@/lib/practice-settings"
import {
  playErrorSound,
  playKeyboardSound,
  playQuestionSound,
  playRecordStartSound,
  playSuccessSound,
  unlockAudio,
} from "@/lib/practice-sound"

type TabId = "appearance" | "audio" | "practice" | "shortcut"

interface TabDef {
  id: TabId
  icon: string
  title: string
  subtitle: string
  heading: string
  desc: string
}

/** tab 定义。icon / 标题 / 副标题 / 区块标题逐字抄自原站。 */
const TABS: TabDef[] = [
  { id: "appearance", icon: "◐", title: "外观", subtitle: "字体与主题", heading: "外观", desc: "调整练习界面的阅读体验。" },
  { id: "audio", icon: "◖", title: "音频", subtitle: "声音与音量", heading: "音频", desc: "" },
  { id: "practice", icon: "◇", title: "练习", subtitle: "答题反馈", heading: "练习", desc: "控制答题反馈和课程练习方式。" },
  { id: "shortcut", icon: "⌘", title: "快捷键", subtitle: "快速操作", heading: "快捷键", desc: "按自己的节奏控制练习。" },
]

export interface ShortcutRowView {
  id: string
  label: string
  parts: string[]
}

export interface PracticeSettingsPanelProps {
  open: boolean
  settings: PracticeSettings
  onChange: (patch: Partial<PracticeSettings>) => void
  onClose: () => void
  /** 打开 TypeNow 专属的「更多设置」弹窗。 */
  onOpenMoreSettings?: () => void
  /** 「更多设置」上显示的独有项数量，只为文案更具体。 */
  moreSettingsCount?: number
  /** 快捷键 tab 里的只读行。 */
  shortcutRows?: ShortcutRowView[]
  onEditShortcuts?: () => void
  onResetShortcuts?: () => void
  /** 当前练习模式是否支持拆句重组（不支持时这张卡不渲染）。 */
  showSegmentPractice?: boolean
  /**
   * 发音偏好的真实音色。面板本身不认识 TTS 来源（有道 / 系统），只渲染传进来的
   * 列表：`youdao:<name>`、`browser:`（系统默认）、`browser:<name>`。
   * 传空数组时这一卡只显示「进入题目自动播放」。
   */
  voiceValue?: string
  voiceOptions?: Array<{ id: string; label: string }>
  onVoiceChange?: (id: string) => void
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
  settings,
  onChange,
  onClose,
  onOpenMoreSettings,
  moreSettingsCount,
  shortcutRows,
  onEditShortcuts,
  onResetShortcuts,
  showSegmentPractice = true,
  voiceValue,
  voiceOptions,
  onVoiceChange,
}: PracticeSettingsPanelProps) {
  const [tab, setTab] = useState<TabId>("appearance")
  const modalRef = useRef<HTMLDivElement | null>(null)
  const dark = isDarkTheme(settings.theme)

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
    if (open) setTab("appearance")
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

  const activeTab = TABS.find((t) => t.id === tab) ?? TABS[0]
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
          <p className="psx-kicker">PRACTICE CONTROL / 01</p>
          <h2 className="psx-title">练习设置</h2>
          <p className="psx-subtitle">为下一轮练习校准你的工作台</p>
          <button type="button" className="psx-close" onClick={onClose} aria-label="关闭">
            ×
          </button>
        </div>

        <div className="psx-layout">
          <nav className="psx-tabs" aria-label="设置分类">
            {TABS.map((t) => (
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

          <div className="psx-content">
            <div className="psx-section-heading">
              <h3>{activeTab.heading}</h3>
              {activeTab.desc ? <p>{activeTab.desc}</p> : null}
            </div>

            {tab === "appearance" ? (
              <>
                <SettingCard label="显示风格" value={themeLabel(settings.theme)}>
                  <ChoiceGroup
                    options={THEME_OPTIONS}
                    value={settings.theme}
                    columns={4}
                    onSelect={(id) => onChange({ theme: id })}
                    renderPrefix={(id) => {
                      const opt = THEME_OPTIONS.find((o) => o.id === id)
                      return (
                        <span
                          className="psx-theme-swatch"
                          aria-hidden="true"
                          style={{ ["--swatch" as string]: opt?.swatch ?? "#cbd5e1" }}
                        />
                      )
                    }}
                  />
                </SettingCard>

                <SettingCard label="绿幕直播">
                  <SwitchRow
                    label="绿幕直播模式（页面不显示绿色 / 青色，抠像时内容不会被抠掉）"
                    on={settings.greenScreenSafe}
                    onToggle={() => onChange({ greenScreenSafe: !settings.greenScreenSafe })}
                  />
                </SettingCard>

                <SettingCard label="输入框字体" value={font.label}>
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
                </SettingCard>

                <SettingCard label="输入样式" value={settings.inputStyle === "underline" ? "横线" : "方框"}>
                  <ChoiceGroup
                    options={INPUT_STYLE_OPTIONS}
                    value={settings.inputStyle}
                    columns={2}
                    onSelect={(id) => onChange({ inputStyle: id })}
                  />
                </SettingCard>

                <SettingCard
                  label="练习页布局"
                  value={settings.compactLayout === "auto" ? "自动" : settings.compactLayout === "compact" ? "手机布局" : "宽屏布局"}
                  note="自动：手机和展开的折叠屏用手机布局（底部横条 + 提交按钮），平板和电脑用宽屏布局。"
                >
                  <ChoiceGroup
                    options={[
                      { id: "auto" as const, label: "自动" },
                      { id: "compact" as const, label: "手机布局" },
                      { id: "wide" as const, label: "宽屏布局" },
                    ]}
                    value={settings.compactLayout}
                    columns={3}
                    onSelect={(id) => onChange({ compactLayout: id })}
                  />
                </SettingCard>

                <SettingCard label="字号大小" value={`${settings.fontSize.toFixed(1)}rem`}>
                  <Slider
                    min={FONT_SIZE_RANGE.min}
                    max={FONT_SIZE_RANGE.max}
                    step={FONT_SIZE_RANGE.step}
                    value={settings.fontSize}
                    onChange={(v) => onChange({ fontSize: v })}
                    ariaLabel="字号大小"
                  />
                  <div className="psx-range-labels">
                    <span>小</span>
                    <span>大</span>
                  </div>
                </SettingCard>

                <SettingCard label="中文题目字号" value={`${settings.chineseFontSize.toFixed(2)}rem`}>
                  <Slider
                    min={CHINESE_FONT_SIZE_RANGE.min}
                    max={CHINESE_FONT_SIZE_RANGE.max}
                    step={CHINESE_FONT_SIZE_RANGE.step}
                    value={settings.chineseFontSize}
                    onChange={(v) => onChange({ chineseFontSize: v })}
                    ariaLabel="中文题目字号"
                  />
                  <div className="psx-range-labels">
                    <span>小</span>
                    <span>大</span>
                  </div>
                </SettingCard>

                <SettingCard
                  label="课程图片"
                  value={isAutoCourseImageScale(settings.courseImageScale) ? "自适应" : `${settings.courseImageScale}%`}
                >
                  <SwitchRow
                    label="显示课程图片"
                    on={settings.showCourseImage}
                    onToggle={() => onChange({ showCourseImage: !settings.showCourseImage })}
                  />
                  <div style={{ marginTop: "0.7rem" }}>
                    <input
                      type="range"
                      className="psx-range"
                      min={COURSE_IMAGE_SCALE_RANGE.min}
                      max={COURSE_IMAGE_SCALE_RANGE.max}
                      step={COURSE_IMAGE_SCALE_RANGE.step}
                      value={settings.courseImageScale}
                      aria-label="课程图片大小"
                      style={{
                        ["--range-progress" as string]: `${
                          ((settings.courseImageScale - COURSE_IMAGE_SCALE_RANGE.min) /
                            (COURSE_IMAGE_SCALE_RANGE.max - COURSE_IMAGE_SCALE_RANGE.min)) *
                          100
                        }%`,
                      }}
                      onChange={(e) => onChange({ courseImageScale: Number(e.target.value) })}
                    />
                    <div className="psx-range-labels">
                      <span>小</span>
                      <span>自适应</span>
                      <span>大</span>
                    </div>
                    {!isAutoCourseImageScale(settings.courseImageScale) ? (
                      <div className="psx-footer-actions">
                        <button
                          type="button"
                          className="psx-text-btn"
                          onClick={() => onChange({ courseImageScale: COURSE_IMAGE_SCALE_AUTO })}
                        >
                          恢复自适应
                        </button>
                      </div>
                    ) : null}
                  </div>
                </SettingCard>

                <div className="psx-preview">
                  <div className="psx-preview-meta">
                    {font.label} · {settings.fontSize.toFixed(1)}rem
                  </div>
                  <div
                    className="psx-preview-text"
                    style={{
                      ["--psx-preview-family" as string]: font.family,
                      ["--psx-preview-size" as string]: `${settings.fontSize}rem`,
                      ["--psx-preview-weight" as string]: String(font.weight),
                    }}
                  >
                    Hello, world
                  </div>
                </div>

                {onOpenMoreSettings ? (
                  <div className="psx-footer-actions">
                    <button type="button" className="psx-text-btn" onClick={onOpenMoreSettings}>
                      更多设置{typeof moreSettingsCount === "number" ? `（${moreSettingsCount} 项）` : ""}
                    </button>
                  </div>
                ) : null}
              </>
            ) : null}

            {tab === "audio" ? (
              <>
                <SettingCard
                  label="发音偏好"
                  value={
                    voiceOptions?.find((o) => o.id === voiceValue)?.label?.replace(/^(有道|系统) · /, "") ??
                    undefined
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
                  <div style={{ marginTop: "0.7rem" }}>
                    <SwitchRow
                      label="进入题目自动播放"
                      on={settings.autoPlayAudioEnabled}
                      onToggle={() => onChange({ autoPlayAudioEnabled: !settings.autoPlayAudioEnabled })}
                    />
                  </div>
                </SettingCard>

                <SettingCard label="朗读语速" value={`${settings.speechRate}x`}>
                  <ChoiceGroup
                    options={SPEECH_RATES.map((r) => ({ id: String(r), label: `${r}x` }))}
                    value={String(settings.speechRate)}
                    columns={5}
                    onSelect={(id) => onChange({ speechRate: Number(id) })}
                  />
                </SettingCard>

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

                <SettingCard label="录音提示音" value={`${Math.round(settings.recordStartSoundVolume * 100)}%`}>
                  <SwitchRow
                    label="开始录音时播放提示音"
                    on={settings.recordStartSoundEnabled}
                    onToggle={() => onChange({ recordStartSoundEnabled: !settings.recordStartSoundEnabled })}
                  />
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
                <SettingCard
                  label="答对显示"
                  value={settings.correctDisplayMode === "concise" ? "简洁模式" : "丰富模式"}
                >
                  <ChoiceGroup
                    options={CORRECT_DISPLAY_OPTIONS}
                    value={settings.correctDisplayMode}
                    columns={2}
                    onSelect={(id) => onChange({ correctDisplayMode: id })}
                  />
                </SettingCard>

                <SettingCard
                  label="拼图答对后自动下一题"
                  note="关闭后停在解析页，用快捷键「继续下一题」（默认 Enter）或点「下一题」再继续。听写模式不受影响。"
                >
                  <SwitchRow
                    label="拼图答对后自动进入下一题"
                    on={settings.puzzleAutoAdvance}
                    onToggle={() => onChange({ puzzleAutoAdvance: !settings.puzzleAutoAdvance })}
                  />
                </SettingCard>

                <SettingCard label="听写辅助">
                  <SwitchRow
                    label="空格下显示音标"
                    on={settings.showBlankPhonetic}
                    onToggle={() => onChange({ showBlankPhonetic: !settings.showBlankPhonetic })}
                  />
                  <div style={{ marginTop: "0.6rem" }}>
                    <SwitchRow
                      label="逐词即时校验（输错立刻标红，不用等按确认）"
                      on={settings.instantWordCheck}
                      onToggle={() => onChange({ instantWordCheck: !settings.instantWordCheck })}
                    />
                  </div>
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
                    label="开启沉浸模式（隐藏顶部横栏、标题、退出、计时、进度条与反馈）"
                    on={settings.immersiveMode}
                    onToggle={() => onChange({ immersiveMode: !settings.immersiveMode })}
                  />
                  {settings.immersiveMode ? (
                    <div style={{ marginTop: "0.65rem", display: "grid", gap: "0.55rem" }}>
                      <SwitchRow
                        label="隐藏底部播放/答案/收藏栏"
                        on={settings.immersiveHideFooter}
                        onToggle={() => onChange({ immersiveHideFooter: !settings.immersiveHideFooter })}
                      />
                      <SwitchRow
                        label="隐藏拆句按钮"
                        on={settings.immersiveHideSegment}
                        onToggle={() => onChange({ immersiveHideSegment: !settings.immersiveHideSegment })}
                      />
                      <SwitchRow
                        label="隐藏练习模式切换按钮"
                        on={settings.immersiveHideModeSwitch}
                        onToggle={() => onChange({ immersiveHideModeSwitch: !settings.immersiveHideModeSwitch })}
                      />
                    </div>
                  ) : null}
                </SettingCard>
              </>
            ) : null}

            {tab === "shortcut" ? (
              <>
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

                <SettingCard label="编辑">
                  <div className="psx-switch-row">
                    <span>按下新快捷键…</span>
                    <button type="button" className="psx-preview-btn" onClick={onEditShortcuts}>
                      打开编辑器
                    </button>
                  </div>
                  <p className="psx-card-note">
                    支持单个按键（方向键、数字键、点按 Control / Option / Command / Fn），也可搭配修饰键。
                    点按修饰键会在松开时触发。英文字母、撇号、连字符、退格 / Delete，以及 Esc / Tab
                    单按留给练习。Enter 和空格只用于答案页的口语评测、继续下一题，两项可以对调。
                  </p>
                  <div className="psx-footer-actions">
                    <button type="button" className="psx-text-btn" onClick={onResetShortcuts}>
                      恢复默认
                    </button>
                    <button type="button" className="psx-text-btn" onClick={onClose}>
                      关闭
                    </button>
                  </div>
                </SettingCard>
              </>
            ) : null}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}
