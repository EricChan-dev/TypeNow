"use client"

import { useEffect, useState, type CSSProperties } from "react"
import { createPortal } from "react-dom"
import { useRouter } from "next/navigation"
import {
  BookOpen,
  Check,
  Headphones,
  Keyboard,
  Mic,
  Puzzle,
  X,
  type LucideIcon,
} from "lucide-react"
import { PRACTICE_MODES, PRACTICE_MODE_LABELS, type PracticeMode } from "@/lib/practice-mode"

/**
 * 「选择练习模式」弹窗 —— 进入学习之前先选模式。
 *
 * 触发点在课程详情页（CourseDetailClient.startLesson）：点课节不再直接跳
 * `/home/learn/...`，而是先弹这个弹窗；「开始练习」才带 `&mode=` 跳转，
 * 「取消」/ESC/点遮罩关闭并留在详情页。
 *
 * 五种皮肤（2026-10 提案落地，见 design/mode-select-styles/ 的可交互稿）：
 *   gallery 画廊焦点式（大图 + 清单主从联动）/ sheet 暖色猫咪抽屉（底部上滑）
 *   neon 霓虹练习舱（暗色 + 数字键快选）/ mini 极简清单（零图片）
 *   bento Bento 拼贴（大小格子 + 模式色厚阴影）。
 * 弹窗顶部悬浮「风格」切换舱，点一下整窗换肤，选择记入 localStorage
 * （typenow:msm-skin），下次打开保持上次风格。
 *
 * 为什么 portal 到 body：详情页外层有多层定位容器，fixed 若落在带
 * transform 的祖先里遮罩就盖不满视口（ModeSwitcher 的确认弹窗踩过同一坑）；
 * 弹窗配色全部写死、不读主题变量，挂 body 没有变量作用域问题。
 *
 * 图片资产：五张模式图 public/mode-cards/<mode>.jpg（猫主角 B 套，渐变兜底）；
 * sheet 皮肤横幅 public/mode-cards/cat-banner.png、neon 皮肤底图
 * public/mode-cards/neon-bay.png（glm-image 生成）。
 */

/** 每个模式的角标文案（占位文案，产品可随时改）。 */
const MODE_TAGS: Record<PracticeMode, string> = {
  dictation: "新手推荐",
  puzzle: "趣味闯关",
  learning: "打牢基础",
  speaking: "开口神器",
  fingering: "输入强化",
}

/** 每个模式的一句描述。 */
const MODE_DESCS: Record<PracticeMode, string> = {
  dictation: "全键盘听写，在敲击中捕捉语音细节",
  puzzle: "点词块拼句子，直观掌握语法结构",
  learning: "逐句精讲词汇与语法，先学后练",
  speaking: "跟读句子练发音，AI 实时纠错",
  fingering: "键位指法跟打，练速度与准确率",
}

/** 模式图标（sheet/neon/mini/bento 皮肤的色块图标）。 */
const MODE_ICONS: Record<PracticeMode, LucideIcon> = {
  dictation: Headphones,
  puzzle: Puzzle,
  learning: BookOpen,
  speaking: Mic,
  fingering: Keyboard,
}

/** neon 皮肤的每个模式主题色（霓虹光晕），bento 走 CSS 的 --<mode> 类。 */
const MODE_ACCENTS: Record<PracticeMode, string> = {
  dictation: "#00f0ff",
  puzzle: "#ffd166",
  learning: "#7ef0a5",
  speaking: "#8b5cf6",
  fingering: "#ff6b8a",
}

/* ── 皮肤注册表 ── */

const SKINS = ["gallery", "sheet", "neon", "mini", "bento"] as const
type Skin = (typeof SKINS)[number]

const SKIN_LABELS: Record<Skin, string> = {
  gallery: "画廊",
  sheet: "抽屉",
  neon: "霓虹",
  mini: "极简",
  bento: "拼贴",
}

/** 皮肤选择持久化：下次打开保持上次的风格。 */
const SKIN_STORAGE_KEY = "typenow:msm-skin"

function readStoredSkin(): Skin {
  try {
    const v = typeof window === "undefined" ? null : window.localStorage.getItem(SKIN_STORAGE_KEY)
    return SKINS.includes(v as Skin) ? (v as Skin) : "gallery"
  } catch {
    return "gallery"
  }
}

/* ── 皮肤共用的 props ── */

interface SkinProps {
  selected: PracticeMode
  onSelect: (m: PracticeMode) => void
  onClose: () => void
  onStart: (m: PracticeMode) => void
}

/** gallery 画廊焦点式：左侧大图看当前模式细节，右侧清单快切换。 */
function GallerySkin({ selected, onSelect, onClose, onStart }: SkinProps) {
  return (
    <div className="msm-dialog msm--gallery" role="dialog" aria-modal="true" aria-label="选择练习模式">
      <div className="msm-head">
        <div className="msm-title">选择练习模式</div>
        <button type="button" className="msm-close" aria-label="关闭" onClick={onClose}>
          <X size={18} />
        </button>
      </div>
      <div className="msm-g-body">
        <div className="msm-g-hero">
          <span key={selected} className={`msm-card-bg msm-card-bg--${selected}`} />
          <span className="msm-g-hero-mask" />
          <span className="msm-g-hero-tag">{MODE_TAGS[selected]}</span>
          <div className="msm-g-hero-cap">
            <b>{PRACTICE_MODE_LABELS[selected]}</b>
            <span>{MODE_DESCS[selected]}</span>
          </div>
        </div>
        <div className="msm-g-list">
          {PRACTICE_MODES.map((m) => (
            <button
              key={m}
              type="button"
              data-mode={m}
              aria-pressed={selected === m}
              className={`msm-g-row${selected === m ? " on" : ""}`}
              onClick={() => onSelect(m)}
            >
              <span className={`msm-g-thumb msm-card-bg msm-card-bg--${m}`} />
              <span className="msm-g-info">
                <b>
                  {PRACTICE_MODE_LABELS[m]}
                  <i>{MODE_TAGS[m]}</i>
                </b>
                <span>{MODE_DESCS[m]}</span>
              </span>
              <span className="msm-g-dot" />
            </button>
          ))}
        </div>
      </div>
      <div className="msm-g-foot">
        <button type="button" className="msm-g-cancel" onClick={onClose}>
          取消
        </button>
        <button type="button" className="msm-g-start" onClick={() => onStart(selected)}>
          开始练习 →
        </button>
      </div>
    </div>
  )
}

/** sheet 暖色猫咪抽屉：底部上滑、奶油底、珊瑚橙 CTA、猫横幅。 */
function SheetSkin({ selected, onSelect, onClose, onStart }: SkinProps) {
  return (
    <div className="msm-dialog msm--sheet" role="dialog" aria-modal="true" aria-label="选择练习模式">
      <div className="msm-s-grip" />
      <div className="msm-s-banner">
        <img src="/mode-cards/cat-banner.png" alt="" />
        <button type="button" className="msm-close msm-s-close" aria-label="关闭" onClick={onClose}>
          <X size={16} />
        </button>
        <div className="msm-s-cap">
          <div className="msm-title">选择练习模式</div>
          <p>选一个模式开始这一课</p>
        </div>
      </div>
      <div className="msm-s-list">
        {PRACTICE_MODES.map((m) => {
          const Icon = MODE_ICONS[m]
          return (
            <button
              key={m}
              type="button"
              data-mode={m}
              aria-pressed={selected === m}
              className={`msm-s-row${selected === m ? " on" : ""}`}
              onClick={() => onSelect(m)}
            >
              <span className={`msm-s-ico msm-s-ico--${m}`}>
                <Icon size={20} strokeWidth={1.9} />
              </span>
              <span className="msm-s-info">
                <b>
                  {PRACTICE_MODE_LABELS[m]}
                  <i>{MODE_TAGS[m]}</i>
                </b>
                <span>{MODE_DESCS[m]}</span>
              </span>
              <span className="msm-s-pick" />
            </button>
          )
        })}
      </div>
      <div className="msm-s-foot">
        <button type="button" className="msm-s-start" onClick={() => onStart(selected)}>
          开始练习 →
        </button>
        <button type="button" className="msm-s-cancel" onClick={onClose}>
          取消
        </button>
      </div>
    </div>
  )
}

/** neon 霓虹练习舱：暗色舱位矩阵，每个模式一个主题色光晕，数字键快选。 */
function NeonSkin({ selected, onSelect, onClose, onStart }: SkinProps) {
  return (
    <div className="msm-dialog msm--neon" role="dialog" aria-modal="true" aria-label="选择练习模式">
      <div className="msm-n-head">
        <span className="msm-n-bg" />
        <span className="msm-n-veil" />
        <button type="button" className="msm-close msm-n-close" aria-label="关闭" onClick={onClose}>
          <X size={16} />
        </button>
        <div className="msm-n-cap">
          <div className="msm-title">选择练习模式</div>
          <p>按 1–5 快速切换 · Enter 开始</p>
        </div>
      </div>
      <div className="msm-n-bays">
        {PRACTICE_MODES.map((m, i) => {
          const Icon = MODE_ICONS[m]
          return (
            <button
              key={m}
              type="button"
              data-mode={m}
              aria-pressed={selected === m}
              className={`msm-n-bay${selected === m ? " on" : ""}`}
              style={{ "--msm-accent": MODE_ACCENTS[m] } as CSSProperties}
              onClick={() => onSelect(m)}
            >
              <span className="msm-n-key">{i + 1}</span>
              <span className="msm-n-ico">
                <Icon size={24} strokeWidth={1.8} />
              </span>
              <b>{PRACTICE_MODE_LABELS[m]}</b>
              <i>{MODE_TAGS[m]}</i>
              <span className="msm-n-desc">{MODE_DESCS[m]}</span>
              <span className="msm-n-chk">{selected === m ? <Check size={12} /> : null}</span>
            </button>
          )
        })}
      </div>
      <div className="msm-n-foot">
        <button type="button" className="msm-n-cancel" onClick={onClose}>
          取消
        </button>
        <button type="button" className="msm-n-start" onClick={() => onStart(selected)}>
          开始练习 →
        </button>
      </div>
    </div>
  )
}

/** mini 极简清单：零图片、色块图标 + 单选圈，最快开合。 */
function MiniSkin({ selected, onSelect, onClose, onStart }: SkinProps) {
  return (
    <div className="msm-dialog msm--mini" role="dialog" aria-modal="true" aria-label="选择练习模式">
      <div className="msm-head">
        <div className="msm-title">选择练习模式</div>
        <button type="button" className="msm-close" aria-label="关闭" onClick={onClose}>
          <X size={16} />
        </button>
      </div>
      <div className="msm-m-list">
        {PRACTICE_MODES.map((m) => {
          const Icon = MODE_ICONS[m]
          return (
            <button
              key={m}
              type="button"
              data-mode={m}
              aria-pressed={selected === m}
              className={`msm-m-row${selected === m ? " on" : ""}`}
              onClick={() => onSelect(m)}
            >
              <span className={`msm-m-ico msm-m-ico--${m}`}>
                <Icon size={18} strokeWidth={1.9} />
              </span>
              <span className="msm-m-info">
                <b>
                  {PRACTICE_MODE_LABELS[m]}
                  <i>{MODE_TAGS[m]}</i>
                </b>
                <span>{MODE_DESCS[m]}</span>
              </span>
              <span className="msm-m-radio">{selected === m ? <Check size={11} /> : null}</span>
            </button>
          )
        })}
      </div>
      <div className="msm-m-foot">
        <button type="button" className="msm-m-cancel" onClick={onClose}>
          取消
        </button>
        <button type="button" className="msm-m-start" onClick={() => onStart(selected)}>
          开始练习
        </button>
      </div>
    </div>
  )
}

/** bento Bento 拼贴：听写大格 + 四小格，贴纸角标 + 模式色偏移厚阴影。 */
function BentoSkin({ selected, onSelect, onClose, onStart }: SkinProps) {
  return (
    <div className="msm-dialog msm--bento" role="dialog" aria-modal="true" aria-label="选择练习模式">
      <div className="msm-head">
        <div className="msm-title">
          选择练习模式<em>5 种玩法</em>
        </div>
        <button type="button" className="msm-close" aria-label="关闭" onClick={onClose}>
          <X size={16} />
        </button>
      </div>
      <div className="msm-b-grid">
        {PRACTICE_MODES.map((m) => {
          const Icon = MODE_ICONS[m]
          const hero = m === "dictation"
          return (
            <button
              key={m}
              type="button"
              data-mode={m}
              aria-pressed={selected === m}
              className={`msm-b-tile msm-b-tile--${m}${hero ? " msm-b-tile--hero" : ""}${selected === m ? " on" : ""}`}
              onClick={() => onSelect(m)}
            >
              <span className="msm-b-sticker">{MODE_TAGS[m]}</span>
              <span className="msm-b-main">
                <span className="msm-b-ico">
                  <Icon size={hero ? 26 : 22} strokeWidth={1.9} />
                </span>
                <b>{PRACTICE_MODE_LABELS[m]}</b>
                <span className="msm-b-desc">{MODE_DESCS[m]}</span>
              </span>
              {hero && <span className={`msm-b-img msm-card-bg msm-card-bg--${m}`} />}
              <span className="msm-b-radio">{selected === m ? <Check size={11} /> : null}</span>
            </button>
          )
        })}
      </div>
      <div className="msm-b-foot">
        <button type="button" className="msm-b-cancel" onClick={onClose}>
          取消
        </button>
        <button type="button" className="msm-b-start" onClick={() => onStart(selected)}>
          开始练习 →
        </button>
      </div>
    </div>
  )
}

const SKIN_VIEWS: Record<Skin, typeof GallerySkin> = {
  gallery: GallerySkin,
  sheet: SheetSkin,
  neon: NeonSkin,
  mini: MiniSkin,
  bento: BentoSkin,
}

export function ModeSelectModal({
  courseId,
  lessonId,
  initialMode,
  onClose,
}: {
  courseId: string
  lessonId: string
  /** 打开时预选的模式：本课时上次用的（localStorage），没有则听写。 */
  initialMode: PracticeMode
  onClose: () => void
}) {
  const router = useRouter()
  const [selected, setSelected] = useState<PracticeMode>(initialMode)
  // 组件只在用户点击后挂载（父组件条件渲染），读 localStorage 无 SSR 问题。
  const [skin, setSkin] = useState<Skin>(readStoredSkin)

  useEffect(() => {
    try {
      window.localStorage.setItem(SKIN_STORAGE_KEY, skin)
    } catch {
      /* 隐私模式等场景写入失败可忽略，只影响下次打开不记忆 */
    }
  }, [skin])

  const start = (m: PracticeMode) => {
    onClose()
    router.push(`/home/learn/${courseId}?lesson=${lessonId}&mode=${m}`)
  }

  /**
   * ESC 关闭；neon 皮肤额外支持数字键 1-5 选模式、Enter 开始。
   * 组件只在用户点击后挂载，effect 里挂 document 监听没有 SSR 问题；
   * onClose 是父组件的 setState 包装，用事件回调触发而不是在 effect 体里
   * 调，绕开 set-state-in-effect。
   */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault()
        onClose()
        return
      }
      if (skin !== "neon") return
      const i = Number(e.key)
      if (i >= 1 && i <= PRACTICE_MODES.length) {
        setSelected(PRACTICE_MODES[i - 1])
        return
      }
      // 只在焦点不在任何控件上时才响应 Enter，避免和按钮原生回车重复触发。
      if (e.key === "Enter" && document.activeElement === document.body) {
        e.preventDefault()
        start(selected)
      }
    }
    document.addEventListener("keydown", onKey)
    return () => document.removeEventListener("keydown", onKey)
  }, [onClose, skin, selected, start])

  /** 弹窗期间锁背景滚动（练习壳的浮层同理，但那边靠遮罩自滚动吸收）。 */
  useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = "hidden"
    return () => {
      document.body.style.overflow = prev
    }
  }, [])

  const SkinView = SKIN_VIEWS[skin]

  return createPortal(
    <div
      className={`msm-overlay${skin === "sheet" ? " msm-overlay--sheet" : ""}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      {/* 风格切换舱：五种皮肤一键互切，悬浮在遮罩层顶部，不占弹窗内部布局 */}
      <div className="msm-skin-dock" role="toolbar" aria-label="弹窗风格切换">
        <span className="msm-skin-dock-label">风格</span>
        {SKINS.map((s) => (
          <button
            key={s}
            type="button"
            data-skin={s}
            aria-pressed={s === skin}
            title={SKIN_LABELS[s]}
            className={`msm-skin-dot${s === skin ? " on" : ""}`}
            onClick={() => setSkin(s)}
          >
            {SKIN_LABELS[s]}
          </button>
        ))}
      </div>

      <SkinView selected={selected} onSelect={setSelected} onClose={onClose} onStart={start} />
    </div>,
    document.body,
  )
}
