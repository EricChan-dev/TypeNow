"use client"

/*
 * 视频跟练页的播放设置面板 —— 一比一复刻 typlingo `VideoSettingsPanel`
 *
 * 四个 tab：字幕 / 播放 / 中译英 / 外观，控件形态照抄（分段选择 + 开关行），
 * 类名全部沿用移植过来的 `.vs-*` 样式。与 typlingo 的差异：
 *   · 存储 key 换成我们自己的 `tn_video_practice_settings`（同域下不与对方互覆盖）
 *   · 主题跟我们的练习页一致（只有浅色一套），但面板本身仍提供 dark/light 两档，
 *     因为面板浮动在深色播放器上，深色更协调
 */

import { useEffect, useMemo, useRef } from "react"

export interface VideoPracticeSettings {
  captions: "both" | "en" | "zh" | "off"
  captionStyle: "auto" | "compact" | "teaching"
  subtitleScale: number
  subtitleBg: "solid" | "translucent" | "none"
  captionPlacement: "auto" | "overlay" | "below"
  rate: number
  watchPauseEachLine: boolean
  pauseOnWordClick: boolean
  watchFinish: "stop" | "next" | "practice"
  playCount: number
  typeBeforePlay: boolean
  practiceChinese: "show" | "after" | "hide"
  afterCorrect: "analysis" | "next"
  replayAfterCorrect: boolean
  instantWordCheck: boolean
  inputStyle: "underline" | "box"
  correctDisplayMode: "concise" | "rich"
  keyboardSoundEnabled: boolean
  keyboardSoundId: string
  theme: "dark" | "light"
  greenScreenSafe: boolean
}

export const VIDEO_SETTINGS_STORAGE_KEY = "tn_video_practice_settings"

export const DEFAULT_VIDEO_SETTINGS: VideoPracticeSettings = {
  captions: "both",
  captionStyle: "auto",
  subtitleScale: 1,
  subtitleBg: "solid",
  captionPlacement: "auto",
  rate: 1,
  watchPauseEachLine: false,
  pauseOnWordClick: true,
  watchFinish: "stop",
  playCount: 1,
  typeBeforePlay: false,
  practiceChinese: "show",
  afterCorrect: "analysis",
  replayAfterCorrect: true,
  instantWordCheck: false,
  inputStyle: "underline",
  correctDisplayMode: "concise",
  keyboardSoundEnabled: true,
  keyboardSoundId: "sound1",
  theme: "dark",
  greenScreenSafe: false,
}

const CAPTIONS: Array<{ id: VideoPracticeSettings["captions"]; label: string }> = [
  { id: "both", label: "中英双语" },
  { id: "en", label: "仅英文" },
  { id: "zh", label: "仅中文" },
  { id: "off", label: "关闭" },
]
const CAPTION_STYLES: Array<{ id: VideoPracticeSettings["captionStyle"]; label: string }> = [
  { id: "auto", label: "自动" },
  { id: "compact", label: "紧凑" },
  { id: "teaching", label: "教学" },
]
const SUBTITLE_SCALES: Array<{ id: number; label: string }> = [
  { id: 0.85, label: "小" },
  { id: 1, label: "中" },
  { id: 1.2, label: "大" },
  { id: 1.4, label: "特大" },
]
const SUBTITLE_BGS: Array<{ id: VideoPracticeSettings["subtitleBg"]; label: string }> = [
  { id: "solid", label: "实底" },
  { id: "translucent", label: "半透明" },
  { id: "none", label: "无底描边" },
]
const PLACEMENTS: Array<{ id: VideoPracticeSettings["captionPlacement"]; label: string }> = [
  { id: "auto", label: "自动" },
  { id: "overlay", label: "叠在画面上" },
  { id: "below", label: "画面下方" },
]
const RATES = [0.5, 0.75, 1, 1.25, 1.5, 2]
const WATCH_FINISH: Array<{ id: VideoPracticeSettings["watchFinish"]; label: string }> = [
  { id: "stop", label: "停下" },
  { id: "next", label: "下一片段" },
  { id: "practice", label: "开始中译英" },
]
const PLAY_COUNTS = [1, 2, 3]
const PRACTICE_CHINESE: Array<{ id: VideoPracticeSettings["practiceChinese"]; label: string }> = [
  { id: "show", label: "先显示" },
  { id: "after", label: "听完再显示" },
  { id: "hide", label: "不显示" },
]
const AFTER_CORRECT: Array<{ id: VideoPracticeSettings["afterCorrect"]; label: string }> = [
  { id: "analysis", label: "停下看解析" },
  { id: "next", label: "自动下一句" },
]
const INPUT_STYLES: Array<{ id: VideoPracticeSettings["inputStyle"]; label: string }> = [
  { id: "underline", label: "横线" },
  { id: "box", label: "方框" },
]
const CORRECT_DISPLAY: Array<{ id: VideoPracticeSettings["correctDisplayMode"]; label: string }> = [
  { id: "concise", label: "简洁" },
  { id: "rich", label: "丰富" },
]
const KEY_SOUNDS = [
  { id: "sound1", label: "嘀嗒" },
  { id: "sound2", label: "青轴" },
  { id: "sound3", label: "轻音" },
  { id: "sound4", label: "清脆" },
]
const THEMES = [
  { id: "dark" as const, label: "深色" },
  { id: "light" as const, label: "浅色" },
]

const TABS = [
  { id: "caption", label: "字幕" },
  { id: "play", label: "播放" },
  { id: "practice", label: "中译英" },
  { id: "look", label: "外观" },
] as const

type TabId = (typeof TABS)[number]["id"]

function pick<T>(options: Array<{ id: T }>, value: unknown, fallback: T): T {
  return options.some((option) => option.id === value) ? (value as T) : fallback
}

export function normalizeVideoSettings(raw: unknown): VideoPracticeSettings {
  const base = DEFAULT_VIDEO_SETTINGS
  if (!raw || typeof raw !== "object") return { ...base }
  const input = raw as Partial<VideoPracticeSettings> & { showSubtitles?: boolean }
  const merged = { ...base, ...input }
  // 老版本存的是 showSubtitles 布尔，迁移成 captions 枚举
  if (!("captions" in input) && input.showSubtitles === false) merged.captions = "off"
  return {
    ...merged,
    captions: pick(CAPTIONS, merged.captions, base.captions),
    captionStyle: pick(CAPTION_STYLES, merged.captionStyle, base.captionStyle),
    subtitleScale: pick(SUBTITLE_SCALES, merged.subtitleScale, base.subtitleScale),
    subtitleBg: pick(SUBTITLE_BGS, merged.subtitleBg, base.subtitleBg),
    captionPlacement: pick(PLACEMENTS, merged.captionPlacement, base.captionPlacement),
    rate: RATES.includes(merged.rate) ? merged.rate : base.rate,
    playCount: PLAY_COUNTS.includes(merged.playCount) ? merged.playCount : base.playCount,
    watchFinish: pick(WATCH_FINISH, merged.watchFinish, base.watchFinish),
    practiceChinese: pick(PRACTICE_CHINESE, merged.practiceChinese, base.practiceChinese),
    afterCorrect: pick(AFTER_CORRECT, merged.afterCorrect, base.afterCorrect),
    inputStyle: pick(INPUT_STYLES, merged.inputStyle, base.inputStyle),
    correctDisplayMode: pick(CORRECT_DISPLAY, merged.correctDisplayMode, base.correctDisplayMode),
    keyboardSoundId: KEY_SOUNDS.some((o) => o.id === merged.keyboardSoundId)
      ? merged.keyboardSoundId
      : base.keyboardSoundId,
    theme: merged.theme === "light" ? "light" : "dark",
    watchPauseEachLine: !!merged.watchPauseEachLine,
    pauseOnWordClick: merged.pauseOnWordClick !== false,
    typeBeforePlay: !!merged.typeBeforePlay,
    replayAfterCorrect: merged.replayAfterCorrect !== false,
    instantWordCheck: !!merged.instantWordCheck,
    keyboardSoundEnabled: merged.keyboardSoundEnabled !== false,
    greenScreenSafe: !!merged.greenScreenSafe,
  }
}

export function loadVideoSettings(): VideoPracticeSettings {
  if (typeof localStorage === "undefined") return { ...DEFAULT_VIDEO_SETTINGS }
  try {
    return normalizeVideoSettings(JSON.parse(localStorage.getItem(VIDEO_SETTINGS_STORAGE_KEY) ?? "{}"))
  } catch {
    return { ...DEFAULT_VIDEO_SETTINGS }
  }
}

/* ── 外部 store ────────────────────────────────────────────────────────────
 * 设置只在浏览器里可读（localStorage），首帧又必须和 SSR 一致，
 * 所以走 useSyncExternalStore：模块级快照保证引用稳定（否则 Object.is 每次
 * 都判不等，组件会无限重渲染），服务端快照恒返回默认值。
 */
let snapshot: VideoPracticeSettings | null = null
const listeners = new Set<() => void>()

export function getVideoSettingsSnapshot(): VideoPracticeSettings {
  if (!snapshot) snapshot = loadVideoSettings()
  return snapshot
}

export function getVideoSettingsServerSnapshot(): VideoPracticeSettings {
  return DEFAULT_VIDEO_SETTINGS
}

export function subscribeVideoSettings(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function writeVideoSettings(next: VideoPracticeSettings) {
  snapshot = next
  saveVideoSettings(next)
  for (const listener of listeners) listener()
}

export function saveVideoSettings(settings: VideoPracticeSettings) {
  try {
    localStorage.setItem(VIDEO_SETTINGS_STORAGE_KEY, JSON.stringify(settings))
  } catch {
    /* 隐私模式下写不了盘，不影响本次会话 */
  }
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="vs-field">
      <div className="vs-field__label">
        <span>{label}</span>
        {hint ? <small>{hint}</small> : null}
      </div>
      {children}
    </div>
  )
}

function Seg<T extends string | number>({
  value,
  options,
  onChange,
  dense,
}: {
  value: T
  options: Array<{ id: T; label: string }>
  onChange: (next: T) => void
  dense?: boolean
}) {
  return (
    <div className={dense ? "vs-seg vs-seg--dense" : "vs-seg"} role="group">
      {options.map((option) => (
        <button
          key={String(option.id)}
          type="button"
          className={value === option.id ? "vs-seg__opt vs-seg__opt--on" : "vs-seg__opt"}
          aria-pressed={value === option.id}
          onClick={() => onChange(option.id)}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}

function SwitchRow({
  label,
  hint,
  on,
  onToggle,
}: {
  label: string
  hint?: string
  on: boolean
  onToggle: () => void
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      className="vs-switch-row"
      onClick={onToggle}
    >
      <span className="vs-field__label">
        <span>{label}</span>
        {hint ? <small>{hint}</small> : null}
      </span>
      <span className={on ? "vs-switch vs-switch--on" : "vs-switch"}>
        <i />
      </span>
    </button>
  )
}

export function VideoSettingsPanel({
  open,
  tab,
  onTabChange,
  settings,
  onChange,
  onClose,
  onReset,
  dark,
}: {
  open: boolean
  tab: TabId
  onTabChange: (tab: TabId) => void
  settings: VideoPracticeSettings
  onChange: (patch: Partial<VideoPracticeSettings>) => void
  onClose: () => void
  onReset: () => void
  dark: boolean
}) {
  const panelRef = useRef<HTMLElement>(null)

  // Esc 关闭；点面板外面也关闭（typlingo 用 pointerdown 捕获阶段实现，
  // 这样点工具条上的齿轮不会「关了又立刻开」）
  useEffect(() => {
    if (!open) return
    function onPointerDown(event: PointerEvent) {
      const panel = panelRef.current
      if (!panel) return
      if (panel.contains(event.target as Node)) return
      if ((event.target as HTMLElement).closest?.("[data-vs-trigger]")) return
      onClose()
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose()
    }
    document.addEventListener("pointerdown", onPointerDown, true)
    window.addEventListener("keydown", onKeyDown)
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true)
      window.removeEventListener("keydown", onKeyDown)
    }
  }, [onClose, open])

  const previewFont = useMemo(() => `${0.82 * settings.subtitleScale}rem`, [settings.subtitleScale])

  if (!open) return null

  return (
    <section
      ref={panelRef}
      className={[
        "vs-pop",
        "vs-pop--down",
        dark ? "vs--dark" : "vs--light",
        settings.greenScreenSafe ? "vs--chroma-safe" : "",
      ]
        .filter(Boolean)
        .join(" ")}
      role="dialog"
      aria-label="播放设置"
      tabIndex={-1}
    >
      <header className="vs-head">
        <div className="vs-tabs" role="tablist">
          {TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              className={tab === item.id ? "vs-tab vs-tab--on" : "vs-tab"}
              onClick={() => onTabChange(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
        <button type="button" className="vs-icon" aria-label="关闭" onClick={onClose}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </header>

      <div className="vs-body">
        {tab === "caption" && (
          <>
            <div className="vs-preview" aria-hidden="true">
              <div
                className={`vs-preview__band vs-preview__band--${settings.subtitleBg}`}
                style={{ fontSize: previewFont }}
              >
                {settings.captions === "both" || settings.captions === "zh" ? (
                  <span className="vs-preview__zh">我被卡住了！</span>
                ) : null}
                {settings.captions === "both" || settings.captions === "en" ? (
                  <span className="vs-preview__en">I&apos;m stuck!</span>
                ) : null}
                {settings.captions === "off" ? (
                  <span className="vs-preview__off">字幕已关闭</span>
                ) : null}
              </div>
            </div>
            <Field label="显示">
              <Seg value={settings.captions} options={CAPTIONS} onChange={(captions) => onChange({ captions })} />
            </Field>
            <Field label="大小">
              <Seg
                value={settings.subtitleScale}
                options={SUBTITLE_SCALES}
                onChange={(subtitleScale) => onChange({ subtitleScale })}
              />
            </Field>
            <Field label="背景">
              <Seg value={settings.subtitleBg} options={SUBTITLE_BGS} onChange={(subtitleBg) => onChange({ subtitleBg })} />
            </Field>
            <Field label="样式" hint="观看时：紧凑只显示中英文，教学带词性和释义">
              <Seg
                value={settings.captionStyle}
                options={CAPTION_STYLES}
                onChange={(captionStyle) => onChange({ captionStyle })}
              />
            </Field>
            <Field label="位置" hint="自动：手机竖屏和 QQ / UC 等浏览器放在画面下方">
              <Seg
                value={settings.captionPlacement}
                options={PLACEMENTS}
                onChange={(captionPlacement) => onChange({ captionPlacement })}
              />
            </Field>
          </>
        )}

        {tab === "play" && (
          <>
            <Field label="倍速">
              <Seg
                value={settings.rate}
                dense
                options={RATES.map((rate) => ({ id: rate, label: `${rate}x` }))}
                onChange={(rate) => onChange({ rate })}
              />
            </Field>
            <Field label="看完片段后">
              <Seg value={settings.watchFinish} options={WATCH_FINISH} onChange={(watchFinish) => onChange({ watchFinish })} />
            </Field>
            <div className="vs-switches">
              <SwitchRow
                label="每句播完暂停"
                hint="观看模式，按空格继续"
                on={settings.watchPauseEachLine}
                onToggle={() => onChange({ watchPauseEachLine: !settings.watchPauseEachLine })}
              />
              <SwitchRow
                label="点单词时暂停"
                hint="查释义时不错过台词"
                on={settings.pauseOnWordClick}
                onToggle={() => onChange({ pauseOnWordClick: !settings.pauseOnWordClick })}
              />
            </div>
          </>
        )}

        {tab === "practice" && (
          <>
            <Field label="每句播放">
              <Seg
                value={settings.playCount}
                options={PLAY_COUNTS.map((count) => ({ id: count, label: `${count} 次` }))}
                onChange={(playCount) => onChange({ playCount })}
              />
            </Field>
            <Field label="中文提示">
              <Seg
                value={settings.practiceChinese}
                options={PRACTICE_CHINESE}
                onChange={(practiceChinese) => onChange({ practiceChinese })}
              />
            </Field>
            <Field label="答对后">
              <Seg value={settings.afterCorrect} options={AFTER_CORRECT} onChange={(afterCorrect) => onChange({ afterCorrect })} />
            </Field>
            <Field label="解析样式">
              <Seg
                value={settings.correctDisplayMode}
                options={CORRECT_DISPLAY}
                onChange={(correctDisplayMode) => onChange({ correctDisplayMode })}
              />
            </Field>
            <Field label="输入样式">
              <Seg value={settings.inputStyle} options={INPUT_STYLES} onChange={(inputStyle) => onChange({ inputStyle })} />
            </Field>
            <div className="vs-switches">
              <SwitchRow
                label="逐词即时校验"
                hint="敲错立刻标红；关闭则按回车确认后才显示对错"
                on={settings.instantWordCheck}
                onToggle={() => onChange({ instantWordCheck: !settings.instantWordCheck })}
              />
              <SwitchRow
                label="先敲后播"
                hint="不自动播放片段，敲对整句后再播放"
                on={settings.typeBeforePlay}
                onToggle={() => onChange({ typeBeforePlay: !settings.typeBeforePlay })}
              />
              <SwitchRow
                label="答对再播一遍"
                hint={
                  settings.typeBeforePlay
                    ? "先敲后播已开启，敲对后总会播放本句"
                    : "敲对整句后重播本句；关闭则直接进入下一步"
                }
                on={settings.replayAfterCorrect}
                onToggle={() => onChange({ replayAfterCorrect: !settings.replayAfterCorrect })}
              />
              <SwitchRow
                label="键盘音效"
                hint="打字时播放按键声"
                on={settings.keyboardSoundEnabled}
                onToggle={() => onChange({ keyboardSoundEnabled: !settings.keyboardSoundEnabled })}
              />
            </div>
            {settings.keyboardSoundEnabled && (
              <Field label="按键声音">
                <Seg value={settings.keyboardSoundId} options={KEY_SOUNDS} onChange={(keyboardSoundId) => onChange({ keyboardSoundId })} />
              </Field>
            )}
          </>
        )}

        {tab === "look" && (
          <>
            <Field label="主题">
              <Seg value={settings.theme} options={THEMES} onChange={(theme) => onChange({ theme })} />
            </Field>
            <SwitchRow
              label="绿幕直播"
              hint="页面不显示绿色 / 青色，直播绿幕抠像时内容不会被抠掉"
              on={settings.greenScreenSafe}
              onToggle={() => onChange({ greenScreenSafe: !settings.greenScreenSafe })}
            />
          </>
        )}
      </div>

      <footer className="vs-foot">
        <span>仅对影视课程生效</span>
        <button type="button" className="vs-link" onClick={onReset}>
          恢复默认
        </button>
      </footer>
    </section>
  )
}
