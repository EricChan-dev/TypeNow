"use client"

import { useEffect, useState } from "react"
import { createPortal } from "react-dom"

import { useModifierKeyLabel } from "@/lib/use-platform"

/**
 * 练习页「常见问题」弹窗（2026-11 用户要求：页面上加一个问号，列出常见问题）。
 *
 * 为什么要有它：手机/平板上的问题大量是**设备侧**的（输入法、实体键盘、全屏、
 * 声音、自动播放策略），用户不知道去哪改，反馈里一句话描述不清，客服还得来回问。
 * 把这些整理成页内 FAQ，用户自己就能解决大半。
 *
 * 内容原则（写文案时守住）：
 *   · 只写**我们确实这么做**的事实（快捷键、自动播放、断点续传、免费时长），
 *     不确定的宁可不写 —— FAQ 写错比没有更糟；
 *   · 设备相关的问题写清「在哪改」，但**不假装知道每台设备的路径**
 *     （MIUI 各版本菜单不同，所以给的是「搜索关键字」而不是硬编码路径）；
 *   · 文字尽量短：一屏能扫完，别写成说明书。
 *
 * 交互与其它练习页弹窗同一套：portal 到 `.practice-shell`（主题变量在那层）、
 * Esc / 点遮罩关闭、打开时锁滚动。
 */

interface FaqItem {
  q: string
  a: string
}

interface FaqGroup {
  title: string
  items: FaqItem[]
}

function faqGroups(mod: string): readonly FaqGroup[] {
  return [
    {
      title: "输入与键盘",
      items: [
        {
          q: "连了实体键盘，屏幕上还弹出软键盘",
          a: "这是安卓/MIUI 的系统行为，不是网页能控制的。小米平板：打开系统「设置」，搜索「使用屏幕键盘」，关掉这个开关（它管的就是「连接实体键盘时是否显示虚拟键盘」）。其它安卓设备在「输入法」设置里找类似项。",
        },
        {
          q: "按空格没有跳到下一个单词",
          a: "先看当前是不是中文输入法 —— 中文状态下空格常被当成「组词分隔」，不会传给网页。把键盘切到英文即可；也可以直接点词格右边的「提交」。",
        },
        {
          q: "词格里莫名多出一个空格，一直判错",
          a: "部分输入法会自动补一个尾随空格。我们已经在输入时自动清掉所有空白字符；如果还遇到，请点右上角「反馈」把句子发给我们。",
        },
        {
          q: "为什么有些词是填好的，不用敲",
          a: "人名和包含数字的词（日期、价格）默认直接填好 —— 判分的重点是拼写，而不是从语音里分辨一串数字。可以在 设置 → 标点与人名 里关掉。",
        },
        {
          q: "手机上一定要横屏吗",
          a: "不强制。横屏时打字区域更宽、能一屏看完一句；竖屏同样可以练，已经去掉了「建议横屏」的提示弹层。",
        },
      ],
    },
    {
      title: "练习与进度",
      items: [
        {
          q: "中途退出，下次进来会从头开始吗",
          a: "不会。句子练习页按「第几句」、视频跟练按「第几秒」记住位置，下次进入同一课时会接着上次的地方继续。",
        },
        {
          q: "一句练完了，怎么重练这一句",
          a: "视频课：点右栏句子列表里的任意一句，或拖动进度条；句子课：用底栏的「上一句」。",
        },
        {
          q: "怎么看答案？看完怎么收起来",
          a: "按 ↑（或点「显示答案」）。答案会盖在画面上；再按一次 ↑ 或点「隐藏答案」就收起来，输入框里的内容不会被清掉。",
        },
        {
          q: "每句都要手动点下一句吗",
          a: "不需要。视频课答对一句会自动接着播下一句；句子课可以在 设置 → 自动下一句 里打开同样的行为。",
        },
        {
          q: "每天能练多久",
          a: "免费账户每天 30 分钟（全站课程都能练），会员不限时。剩余时长显示在顶栏进度条下方。",
        },
      ],
    },
    {
      title: "视频与音频",
      items: [
        {
          q: "视频没有声音",
          a: "先看控制条上的 🔊 与音量滑杆是否被关掉；另外浏览器要求「先有用户操作」才允许放声音，进页面后点一下画面或按空格即可。",
        },
        {
          q: "视频一直是黑的 / 卡住不动",
          a: "进入页面时会自动加载首帧，正常情况下不是黑屏。仍然全黑的话多半是网络：视频走 CDN，弱网下首帧会慢。刷新页面或换个网络再试。",
        },
        {
          q: "全屏之后怎么退出",
          a: "桌面按 Esc，或点顶栏的全屏开关；手机/平板全屏后右上角有一个「✕」，点它即可退出。",
        },
        {
          q: "视频课顶栏的「⌨」去哪了",
          a: `触屏设备默认隐藏 —— 那里列的是物理键盘快捷键。给平板/手机接上实体键盘后，按一下 Command / Ctrl（很多 PC 键盘的 Win 键等同其一），它就会自动出现。快捷键：空格 播放 / 暂停、Enter 提交、↑ 显示答案、${mod}P 再听一遍、←/→ 上/下一句。`,
        },
      ],
    },
    {
      title: "账号与反馈",
      items: [
        {
          q: "想反馈问题，怎么看练到了哪一句",
          a: "点顶栏的「反馈」，弹窗会**自动带上**当前课程、课时、模式和正在练的句子 —— 不用自己描述位置。",
        },
        {
          q: "数据是不是实时保存的",
          a: "作答记录、进度、错题都在提交时即时写入，换设备登录同一账号可以接着练。",
        },
      ],
    },
  ]
}

export function PracticeFaqButton({ className }: { className?: string }) {
  const [open, setOpen] = useState(false)
  /** 主修饰键按平台显示：Mac/iPad 是 ⌘，其余是 Ctrl。 */
  const mod = useModifierKeyLabel()
  const groups = faqGroups(mod)

  // Esc 关闭 + 打开期间锁滚动（与退出弹窗同一套口径）
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation()
        setOpen(false)
        return
      }
      // 弹窗打开时不让练习页的全局快捷键在背后生效（空格开始、Enter 提交…）
      const el = e.target as HTMLElement | null
      if (el?.closest(".pfaq-dialog")) return
      e.stopPropagation()
    }
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = "hidden"
    document.addEventListener("keydown", onKey, true)
    return () => {
      document.body.style.overflow = prevOverflow
      document.removeEventListener("keydown", onKey, true)
    }
  }, [open])

  return (
    <>
      <button
        type="button"
        className={className ?? "header-icon-btn"}
        title="常见问题"
        aria-label="常见问题"
        onClick={() => setOpen(true)}
      >
        <span aria-hidden="true" className="pfaq-q-mark">
          ?
        </span>
        {/* 2026-11-19 用户要求：常见问题 / 全屏 / 设置 三项统一成「图标 + 文字」的
            文字按钮；窄屏与沉浸模式由 CSS 只留图标（见 practice-ui-tuning.css
            的 `header-icon-btn-label` 规则）。 */}
        <span className="header-icon-btn-label">常见问题</span>
      </button>

      {open && typeof document !== "undefined"
        ? createPortal(
            <div
              className="pfaq-overlay"
              role="dialog"
              aria-modal="true"
              aria-label="常见问题"
              onClick={(e) => {
                if (e.target === e.currentTarget) setOpen(false)
              }}
            >
              <div className="pfaq-dialog">
                <div className="pfaq-head">
                  <span className="pfaq-title">常见问题</span>
                  <button type="button" className="pfaq-close" onClick={() => setOpen(false)}>
                    关闭
                  </button>
                </div>

                <div className="pfaq-body custom-scrollbar">
                  {groups.map((group) => (
                    <section className="pfaq-group" key={group.title}>
                      <h4 className="pfaq-group-title">{group.title}</h4>
                      {group.items.map((item) => (
                        <div className="pfaq-item" key={item.q}>
                          <p className="pfaq-q">{item.q}</p>
                          <p className="pfaq-a">{item.a}</p>
                        </div>
                      ))}
                    </section>
                  ))}
                </div>

                <div className="pfaq-foot">
                  没找到答案？点顶栏的「反馈」告诉我们，会自动带上你正在练的内容。
                </div>
              </div>
            </div>,
            (document.querySelector(".practice-shell") as HTMLElement | null) ?? document.body,
          )
        : null}
    </>
  )
}
