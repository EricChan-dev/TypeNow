/**
 * 练习页的课时级偏好。
 *
 * 键名不是内部实现细节，是可观测行为：一旦发布就不要再改名，
 * 改名等于把用户的既有偏好全部作废。
 *
 * 全部读写都包 try/catch：隐私模式 / 存储配额满时 localStorage 会直接抛异常，
 * 而「读不到偏好」不应该让整个练习页崩掉 —— 回落到默认值即可。
 */


/** 中文提示是否显示。默认 **true**。 */
export function showChineseKey(lessonId: string): string {
  return `lesson_${lessonId}_showChinese`
}

export function loadShowChinese(lessonId: string): boolean {
  try {
    const raw = window.localStorage.getItem(showChineseKey(lessonId))
    // 只在键**存在**时覆盖默认值；不存在就保持 true。
    // `raw === "1"` 而不是 `!== "0"`：脏数据（"abc"）应当落回默认显示。
    if (raw !== null) return raw === "1"
  } catch {
    /* 存储不可用 */
  }
  return true
}

export function saveShowChinese(lessonId: string, value: boolean): void {
  try {
    window.localStorage.setItem(showChineseKey(lessonId), value ? "1" : "0")
  } catch {
    /* ignore */
  }
}

/**
 * 答对后自动跳到下一句。默认 **关**。
 *
 * 读取端按 `==='on'` 判断（不是 `'1'`），所以写入时也必须写 `'on'`/`'off'`，
 * 写成 `'1'`/`'0'` 会读不回来。
 */
export const AUTO_NEXT_KEY = "auto_next"

export function loadAutoNext(): boolean {
  try {
    return window.localStorage.getItem(AUTO_NEXT_KEY) === "on"
  } catch {
    return false
  }
}

export function saveAutoNext(value: boolean): void {
  try {
    window.localStorage.setItem(AUTO_NEXT_KEY, value ? "on" : "off")
  } catch {
    /* ignore */
  }
}

/**
 * 「标点 + 人名」提示总开关。默认 **开**。
 *
 * 一个开关管两件事，因为它们回答的是同一个问题：「这个格子该不该让我敲」。
 *   · 输入框之间按原句显示逗号/句号等标点（用户从不需要敲标点，但需要看见
 *     句子结构，否则一串光秃秃的词读不出语气）；
 *   · 人名（`PROPN_PERSON` / `人名`，无词性时用「句中大写」兜底）直接填好并
 *     只读 —— 从语音里猜不出 Kim / Kym、Jeremy / Jeremi 的拼法。
 *
 * 默认开而不是关：这是「正确性」类默认值，不是风格偏好。关掉只是回到
 * 「一排输入框、什么提示都没有」的旧形态。
 *
 * 写法沿用 `auto_next` 的 `'on'`/`'off'`：读不到（含首次访问）即视为开。
 */
export const SLOT_HINT_KEY = "slot_hint"

export function loadSlotHint(): boolean {
  try {
    return window.localStorage.getItem(SLOT_HINT_KEY) !== "off"
  } catch {
    return true
  }
}

export function saveSlotHint(value: boolean): void {
  try {
    window.localStorage.setItem(SLOT_HINT_KEY, value ? "on" : "off")
  } catch {
    /* ignore */
  }
}

/**
 * 答对后原音重播次数。
 *
 * 默认 **1**，合法取值范围 **[1,3]**：设置写几就念几次，越界或脏值回落到默认。
 */
export const SUCCESS_PLAY_KEY = "success_play_count"
export const DEFAULT_SUCCESS_PLAY = 1
/** 合法区间上界。 */
export const MAX_SUCCESS_PLAY = 3

export function loadSuccessPlayCount(): number {
  try {
    const raw = window.localStorage.getItem(SUCCESS_PLAY_KEY)
    const n = Number.parseInt(raw ?? "", 10)
    // 越界是**重置为 1**，不是夹到边界（写 9 会回到 1 而不是 3）。
    if (!Number.isFinite(n) || n < 0 || n > MAX_SUCCESS_PLAY) return DEFAULT_SUCCESS_PLAY
    return n
  } catch {
    return DEFAULT_SUCCESS_PLAY
  }
}

export function saveSuccessPlayCount(value: number): void {
  try {
    window.localStorage.setItem(SUCCESS_PLAY_KEY, String(value))
  } catch {
    /* ignore */
  }
}

/**
 * 输入框个性化（字体 / 字号 / 样式）。
 *
 * 三个键的容错口径：`size` 钳制到 [16, 40]，
 * `style` 非 `'box'` 一律归 `'underline'`，
 * 因为字号直接进宽度测量公式，脏值会让输入框宽度算成 NaN。
 */
export type DictationInputStyle = "underline" | "box"
export type DictationInputFont = "default" | "monospace" | "rounded" | "system"

export interface DictationInputSettings {
  font: DictationInputFont
  size: number
  inputStyle: DictationInputStyle
  /**
   * 设置面板（4 tab 复刻版）选中的字体族**字符串**。
   *
   * 那份面板有 8 款字体，比这里的 4 个具名字体多，所以不硬塞进 `font` 枚举，
   * 而是单独记一个覆盖值：`applyPersonalization` 优先用它。
   * 用户回到个性化弹窗点任一具名字体时，调用方会把它清空（override 让位）。
   */
  fontFamilyOverride?: string | null
}

export const DEFAULT_DICTATION_INPUT_SETTINGS: DictationInputSettings = {
  font: "default",
  size: 24,
  inputStyle: "underline",
}

/** 字体族映射。 */
export const DICTATION_FONT_OPTIONS: Record<DictationInputFont, string> = {
  default: "var(--font-tech)",
  monospace: "'Outfit', sans-serif",
  rounded: "'Arial Rounded MT Bold', 'Quicksand', sans-serif",
  system: "'Playfair Display', serif",
}

/**
 * 卡片显示用的短标签。
 */
export const DICTATION_FONT_LABELS: Record<DictationInputFont, string> = {
  default: "默认字体",
  monospace: "现代无衬线",
  rounded: "圆体",
  system: "古典优雅",
}

/**
 * 个性化模态框按钮上的长标签。
 * 与卡片标签**不同** —— `rounded` 在按钮上是「圆体字体」、在卡片上是「圆体」。
 */
export const DICTATION_FONT_MODAL_LABELS: Record<DictationInputFont, string> = {
  default: "默认字体",
  monospace: "现代无衬线",
  rounded: "圆体字体",
  system: "古典优雅",
}

const INPUT_FONT_KEY = "dictation_input_font"
const INPUT_FONT_OVERRIDE_KEY = "dictation_input_font_override"
const INPUT_SIZE_KEY = "dictation_input_size"
const INPUT_STYLE_KEY = "dictation_input_style"

function isInputFont(v: string): v is DictationInputFont {
  return v in DICTATION_FONT_OPTIONS
}

export function loadDictationInputSettings(): DictationInputSettings {
  const fallback = DEFAULT_DICTATION_INPUT_SETTINGS
  try {
    const fontRaw = window.localStorage.getItem(INPUT_FONT_KEY)
    const font = fontRaw && isInputFont(fontRaw) ? fontRaw : fallback.font

    const sizeRaw = Number.parseInt(window.localStorage.getItem(INPUT_SIZE_KEY) ?? "", 10)
    const size = Number.isFinite(sizeRaw) ? Math.min(40, Math.max(16, sizeRaw)) : fallback.size

    const styleRaw = window.localStorage.getItem(INPUT_STYLE_KEY)
    const inputStyle: DictationInputStyle = styleRaw === "box" ? "box" : "underline"

    const override = window.localStorage.getItem(INPUT_FONT_OVERRIDE_KEY)

    return { font, size, inputStyle, fontFamilyOverride: override || null }
  } catch {
    return { ...fallback }
  }
}

export function saveDictationInputSettings(s: DictationInputSettings): void {
  try {
    window.localStorage.setItem(INPUT_FONT_KEY, s.font)
    window.localStorage.setItem(INPUT_SIZE_KEY, String(s.size))
    window.localStorage.setItem(INPUT_STYLE_KEY, s.inputStyle)
    if (s.fontFamilyOverride) {
      window.localStorage.setItem(INPUT_FONT_OVERRIDE_KEY, s.fontFamilyOverride)
    } else {
      window.localStorage.removeItem(INPUT_FONT_OVERRIDE_KEY)
    }
  } catch {
    /* ignore */
  }
}

/**
 * 把个性化设置写到壳元素上。
 *
 * 写 `.practice-shell` 元素而不是 `document.documentElement`。原因见 dictation-measure.ts 的 configureMeasureHost —— 我们的抽取 CSS
 * 全部收敛在 `.practice-shell` 作用域下，变量写在 :root 虽然能靠继承生效，
 * 但 `input-style-underline` 这个**类**必须落在壳内部元素上，两者放一起更好维护。
 */
export function applyPersonalization(el: HTMLElement, s: DictationInputSettings): void {
  el.style.setProperty(
    "--dictation-input-font-family",
    s.fontFamilyOverride || DICTATION_FONT_OPTIONS[s.font],
  )
  el.style.setProperty("--dictation-input-font-size", `${s.size / 10}rem`)
 // 答案回顾屏的字号跟随输入字号一起缩放，除数为默认字号 24
  el.style.setProperty("--dictation-review-font-scale", String(s.size / 24))
  // 同一值的副本：答案浮层要在它之上再乘「答案字号」，CSS 变量不能自引用，只能另存一份。
  el.style.setProperty("--review-base-scale", String(s.size / 24))
  // 注意：类名要落在**壳内部的容器**上（调用方传 cyber-interface），
  // 因为抽取后的选择器是 `.practice-shell .input-style-underline …`
  el.classList.toggle("input-style-underline", s.inputStyle === "underline")
}

/**
 * ── 「更多设置」里的开关 ────────────────────────────────────────────────────
 *
 * 下面这批键的读写口径：
 * **默认都是「开」**，只有显式写入 `'off'` 才关。所以判定统一写成
 * `!== 'off'`，而不是 `=== 'on'` —— 用后者的话，用户从没进过设置页时
 * 会得到「关」，而默认应当是「开」。
 */
/** 学习/听写是否显示指法提示。按课时保存，默认开启。 */
export function fingeringEnabledKey(lessonId: string): string {
  return `lesson_${lessonId}_fingering_enabled`
}

/**
 * 读取指法提示开关。
 *
 * `fallback` 是**没有存过值**时用的默认：PC 传 true（保持老行为），
 * 触屏设备传 false。理由见 DictationPractice 里指法键盘那段注释 ——
 * 平板上用户敲的是系统软键盘，画一个 777px 宽的假键盘 + 双手姿势
 * 既对不上手下的键，又吃掉半屏高度。
 * 只要用户亲自拨过那个开关（'on'/'off'），一律以存下来的为准。
 */
export function loadFingeringEnabled(lessonId: string, fallback = true): boolean {
  try {
    const raw = window.localStorage.getItem(fingeringEnabledKey(lessonId))
    if (raw === "off") return false
    if (raw === "on") return true
    return fallback
  } catch {
    return fallback
  }
}

export function saveFingeringEnabled(lessonId: string, value: boolean): void {
  try {
    window.localStorage.setItem(fingeringEnabledKey(lessonId), value ? "on" : "off")
  } catch {
    /* ignore */
  }
}

function loadOnByDefault(key: string): boolean {
  try {
    return window.localStorage.getItem(key) !== "off"
  } catch {
    return true
  }
}

function saveOnOff(key: string, value: boolean): void {
  try {
    window.localStorage.setItem(key, value ? "on" : "off")
  } catch {
    /* ignore */
  }
}

/** 答案回顾屏是否显示音标。挂 `hide-phonetics` 类到 `.practice-shell` 上。 */
export const SHOW_PHONETICS_KEY = "show_phonetics"
export function loadShowPhonetics(): boolean {
  return loadOnByDefault(SHOW_PHONETICS_KEY)
}
export function saveShowPhonetics(v: boolean): void {
  saveOnOff(SHOW_PHONETICS_KEY, v)
}

/**
 * 输入框下方逐词音标。**默认关**（键 `slot_phonetics`，写 `'1'`/`'0'`）。
 *
 * 与上面的 `show_phonetics` 是两件事：那个控制答案/复习屏里的音标，
 * 这个控制听写、学习、口语三种模式**输入区下方**的逐词音标。线上只有约
 * 四分之一的词条带音标，所以默认关，缺音标的词直接留白。
 */
export const SLOT_PHONETICS_KEY = "slot_phonetics"
export function loadSlotPhonetics(): boolean {
  try {
    return window.localStorage.getItem(SLOT_PHONETICS_KEY) === "1"
  } catch {
    return false
  }
}
export function saveSlotPhonetics(v: boolean): void {
  try {
    window.localStorage.setItem(SLOT_PHONETICS_KEY, v ? "1" : "0")
  } catch {
    /* ignore */
  }
}

/** 复习界面底部是否显示「即将练习 N/M」预览。 */
export const NEXT_PREVIEW_KEY = "next_sentence_preview"
export function loadNextPreview(): boolean {
  return loadOnByDefault(NEXT_PREVIEW_KEY)
}
export function saveNextPreview(v: boolean): void {
  saveOnOff(NEXT_PREVIEW_KEY, v)
}

/**
 * 答对是否放烟花。默认开。
 *
 * 不用 canvas-confetti（约 6 秒的粒子），改用 `sfx.ts` 的
 * 合成音 + CSS 动画 —— 这是**唯一**需要替换外部资源的设置项，
 * 因为音频文件缺失、用现有合成音。
 */
export const CONFETTI_KEY = "confetti_effect"
export function loadConfetti(): boolean {
  return loadOnByDefault(CONFETTI_KEY)
}
export function saveConfetti(v: boolean): void {
  saveOnOff(CONFETTI_KEY, v)
}

/** 播放语音时是否显示频谱动画。 */
export const AUDIO_VISUALIZER_KEY = "audio_visualizer"
export function loadAudioVisualizer(): boolean {
  return loadOnByDefault(AUDIO_VISUALIZER_KEY)
}
export function saveAudioVisualizer(v: boolean): void {
  saveOnOff(AUDIO_VISUALIZER_KEY, v)
}

/** 按住 ⌘/Ctrl 时是否从顶部滑出快捷键提示条。 */
export const SHORTCUT_OVERLAY_KEY = "practice_shortcut_overlay"
export function loadShortcutOverlay(): boolean {
  return loadOnByDefault(SHORTCUT_OVERLAY_KEY)
}
export function saveShortcutOverlay(v: boolean): void {
  saveOnOff(SHORTCUT_OVERLAY_KEY, v)
}

/**
 * 句子配图。**默认开**，只有显式关过（写入 `'off'`）才不加载。
 *
 * 2026-10 改成默认开：配图是给「练习中看画面」用的，默认关等于做了没人看见。
 * 只有少数精选句带图（见 lib/sentence-images），没图的句子仍然整块不渲染，
 * 所以默认开对绝大多数句子零影响。
 */
export const SENTENCE_IMAGE_KEY = "sentence_image_enabled"
export function loadSentenceImage(): boolean {
  try {
    return window.localStorage.getItem(SENTENCE_IMAGE_KEY) !== "off"
  } catch {
    return true
  }
}
export function saveSentenceImage(v: boolean): void {
  saveOnOff(SENTENCE_IMAGE_KEY, v)
}

/**
 * 用户是否**显式**设置过「显示配图」。
 *
 * `loadSentenceImage()` 对「没设置过」返回默认 true，分不出「用户想要」和
 * 「从来没人动过」。课程热度分档（`lib/course-image-tier`，2026-12-02）需要
 * 这个区分：冷门课默认关图，但用户拨过开关就以用户为准 —— 所以键存在与否
 * 本身要能被读到。存储不可用时按「没设置过」处理。
 */
export function hasSentenceImagePref(): boolean {
  try {
    return window.localStorage.getItem(SENTENCE_IMAGE_KEY) !== null
  } catch {
    return false
  }
}

/**
 * 句图大小（2026-11 用户：「句图稍微大一些，并加一个能调大小的设置项」）。
 *
 * 只影响整句阶段那张大图（`.full-sentence-image`），不影响拆句重组/口语用的
 * `.fragment-word-image` —— 那个槽位下面还有波形与评分卡，放大会把交互区挤出首屏。
 *
 * 为什么存**档位名**而不是像素/倍数：倍数直接进 CSS `calc()`，脏值（NaN、负数、
 * 用户手改 localStorage）会把宽度算成 0 或撑破视口。枚举外的值一律回落默认档。
 * 与 `sentence_image_enabled` 刻意分成两个键：关掉配图再打开，用户调过的大小还在。
 */
export type SentenceImageScaleKey = "small" | "standard" | "large" | "xlarge"

export const SENTENCE_IMAGE_SCALE_KEY = "sentence_image_scale"

/** 倍数只乘桌面端的 468px 上限，`86vw` / `42vh` 两个兜底不乘（见 practice-ui-tuning.css）。 */
export const SENTENCE_IMAGE_SCALE_VALUES: Record<SentenceImageScaleKey, number> = {
  small: 0.85,
  standard: 1,
  large: 1.18,
  xlarge: 1.36,
}

export const SENTENCE_IMAGE_SCALE_LABELS: Record<SentenceImageScaleKey, string> = {
  small: "小",
  standard: "标准",
  large: "大",
  xlarge: "特大",
}

export function loadSentenceImageScale(): SentenceImageScaleKey {
  try {
    const raw = window.localStorage.getItem(SENTENCE_IMAGE_SCALE_KEY)
    if (raw && raw in SENTENCE_IMAGE_SCALE_VALUES) return raw as SentenceImageScaleKey
  } catch {
    /* 存储不可用 */
  }
  return "standard"
}

export function saveSentenceImageScale(v: SentenceImageScaleKey): void {
  try {
    window.localStorage.setItem(SENTENCE_IMAGE_SCALE_KEY, v)
  } catch {
    /* ignore */
  }
}

/**
 * 「拆句重组」统一名称 —— 用户可见文案只从这里取，避免 toast / 卡片 /
 * 帮助文案各写各的又漂回去。
 *
 * 注意：名字里有「重组」，但实现是**顺序分步练**（先逐段打、再 3 段合并打、
 * 最后整句），没有排序动作；真正的排序玩法是「拼图」。见练习页顶栏开关 title。
 */
export const SPLIT_SENTENCE_LABEL = "拆句重组"

/**
 * 「拆句重组」总开关。
 *
 * 读取口径是
 * `localStorage.getItem('fragment_mode') === '1'` —— **默认关**，写入 `'1'`/`'0'`
 * （不是 on/off）。会员门控在练习页做（`freeTime !== null` 即免费用户），
 * 这里只负责存取；**键名保持不变**，改键会让老用户偏好丢失。
 */
export const FRAGMENT_MODE_KEY = "fragment_mode"
export function loadFragmentMode(): boolean {
  try {
    return window.localStorage.getItem(FRAGMENT_MODE_KEY) === "1"
  } catch {
    return false
  }
}
export function saveFragmentMode(v: boolean): void {
  try {
    window.localStorage.setItem(FRAGMENT_MODE_KEY, v ? "1" : "0")
  } catch {
    /* ignore */
  }
}

/**
 * 拆句重组里的单词配图。用 `!=='false'` 判真（默认**开**），
 * 写入的是 `String(bool)` 即 `'true'`/`'false'`。
 * 不能用 `saveOnOff` —— 键值语义是布尔字符串，不是 on/off。
 *
 * 仓库**没有** `GET /api/searchWord/image` 配图接口，所以这个开关目前只负责存取偏好，界面不渲染配图位。
 */
export const FRAGMENT_IMAGE_KEY = "fragment_image_enabled"
export function loadFragmentImage(): boolean {
  try {
    return window.localStorage.getItem(FRAGMENT_IMAGE_KEY) !== "false"
  } catch {
    return true
  }
}
export function saveFragmentImage(v: boolean): void {
  try {
    window.localStorage.setItem(FRAGMENT_IMAGE_KEY, String(v))
  } catch {
    /* ignore */
  }
}

/** 底栏密度。仅 `'compact'` 紧凑，其余一律常规。 */
export type ToolbarDensity = "normal" | "compact"
export const TOOLBAR_DENSITY_KEY = "practice_toolbar_density"
export function loadToolbarDensity(): ToolbarDensity {
  try {
    return window.localStorage.getItem(TOOLBAR_DENSITY_KEY) === "compact" ? "compact" : "normal"
  } catch {
    return "normal"
  }
}
export function saveToolbarDensity(v: ToolbarDensity): void {
  try {
    window.localStorage.setItem(TOOLBAR_DENSITY_KEY, v)
  } catch {
    /* ignore */
  }
}

/**
 * 显示风格。只有深/浅两种，**练习页自己的偏好**（`practice_theme`，默认深色）。
 *
 * 历史上这里是四档（`dark` + 浅色标准/纯白/浅灰），后来一度改成完全跟随
 * 站点主题（`site_theme`）。2026-10-23 用户要求练习页默认暗黑、并单独给一个
 * 开关，于是又拆回来：练习页不再读写站点主题，避免「侧边栏切浅色、练习页跟着
 * 变白」。`app_theme`（更早的四档 key）仍然不迁移、不读取。
 */
export type ThemeStyle = "dark" | "light"

export const THEME_STYLE_LABELS: Record<ThemeStyle, string> = {
  dark: "深色模式",
  light: "浅色模式",
}

/**
 * 练习页自己的明暗偏好。键名 `practice_theme`，默认 **light**（对齐全站浅色默认）。
 *
 * 与站点主题 `site_theme` 仍保持独立存储，互不覆盖；需要深色的用户可在练习页设置
 * 里单独切换为深色模式。
 */
export const PRACTICE_THEME_KEY = "practice_theme"

export function loadThemeStyle(): ThemeStyle {
  try {
    return window.localStorage.getItem(PRACTICE_THEME_KEY) === "dark" ? "dark" : "light"
  } catch {
    return "light"
  }
}

export function saveThemeStyle(v: ThemeStyle): void {
  try {
    window.localStorage.setItem(PRACTICE_THEME_KEY, v)
  } catch {
    /* 隐私模式下写不进去，本次生效即可 */
  }
}

/**
 * 极简沉浸模式。键名 `cyber_immersive_mode`，存 `String(bool)`。
 *
 * 开启后在壳元素上挂 `immersive-mode` 类（顶栏只留「退出沉浸」入口）：
 * 隐藏顶栏等元素的 CSS 规则作用域在壳内选择器上，所以开关类也必须
 * 落在壳元素，而不是 `document.body` —— 理由同 applyPersonalization。
 */
export const IMMERSIVE_KEY = "cyber_immersive_mode"
export function loadImmersive(): boolean {
  try {
    return window.localStorage.getItem(IMMERSIVE_KEY) === "true"
  } catch {
    return false
  }
}
export function saveImmersive(v: boolean): void {
  try {
    window.localStorage.setItem(IMMERSIVE_KEY, String(v))
  } catch {
    /* ignore */
  }
}

/** 把沉浸模式写到壳元素上。 */
export function applyImmersive(el: HTMLElement, on: boolean): void {
  el.classList.toggle("immersive-mode", on)
}

/**
 * 句子自动播放次数（练习时英文语音播几遍）。键名 `tts_playback_count`，
 * `0` 显示为「手动」。
 */
export const LOOP_COUNT_KEY = "tts_playback_count"
export function loadLoopCount(): number {
  try {
    const n = Number.parseInt(window.localStorage.getItem(LOOP_COUNT_KEY) ?? "", 10)
    if (!Number.isFinite(n) || n < 0) return 1
    return Math.min(5, n)
  } catch {
    return 1
  }
}
export function saveLoopCount(v: number): void {
  try {
    window.localStorage.setItem(LOOP_COUNT_KEY, String(v))
  } catch {
    /* ignore */
  }
}
