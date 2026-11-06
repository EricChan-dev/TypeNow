"use client"

/**
 * 首页改版提案 · 预览页
 *
 * 五个版本并排评审：切换版本、切设备宽度（真机断点用 container query 生效）、
 * 切深浅色。这里只是设计稿的壳，不接真实接口 —— 版式定下来之后，选中的那一版
 * 再按 `HomeClient` 的真实数据流改写。
 */

import { useEffect, useState } from "react"
import {
  BookMarked,
  BookOpen,
  BookText,
  CircleUserRound,
  Home,
  Moon,
  Sun,
} from "lucide-react"
import { V1, V2, V3, V4, V5 } from "./versions"
import "./lab.css"
import "./versions.css"

const VERSIONS = [
  {
    id: "v1",
    name: "V1 · 焦点版",
    tag: "推荐",
    desc: "渐变主卡定焦点，数据与日历退到右侧边栏。层级最清楚。",
    node: <V1 />,
  },
  {
    id: "v2",
    name: "V2 · 时间轴版",
    tag: "手机优先",
    desc: "单列 720px，序号 + 竖线把今天要做的事串成一条流程。",
    node: <V2 />,
  },
  {
    id: "v3",
    name: "V3 · 工作台版",
    tag: "数据多",
    desc: "四个大数字置顶，分段控件把内容切成今日 / 数据 / 课程三屏。",
    node: <V3 />,
  },
  {
    id: "v4",
    name: "V4 · 拼贴版",
    tag: "信息密度高",
    desc: "12 列栅格大小卡混排，一屏看到最多内容，桌面端最饱满。",
    node: <V4 />,
  },
  {
    id: "v5",
    name: "V5 · 极简版",
    tag: "老用户",
    desc: "去掉边框与阴影，只留分隔线，噪音最低、信息密度最高。",
    node: <V5 />,
  },
] as const

type DeviceId = "desk" | "pad" | "phone"

const DEVICES: Array<{ id: DeviceId; label: string; note: string }> = [
  { id: "desk", label: "桌面 1180", note: "1180px" },
  { id: "pad", label: "平板 834", note: "834px" },
  { id: "phone", label: "手机 390", note: "390px" },
]

/** 手机底部 5-tab，与站内 MobileTabBar 完全同款（首页 / 课程 / 复习 / 单词本 / 我的） */
const PHONE_TABS = [
  { key: "home", label: "首页", icon: Home },
  { key: "courses", label: "课程", icon: BookOpen },
  { key: "review", label: "复习", icon: BookMarked, badge: 6 },
  { key: "wordbook", label: "单词本", icon: BookText },
  { key: "me", label: "我的", icon: CircleUserRound },
] as const

export default function DesignLabHomePage() {
  const [version, setVersion] = useState<string>("v1")
  const [device, setDevice] = useState<DeviceId>("desk")
  const [dark, setDark] = useState(false)

  // 深浅色：直接挂到 <html data-site-theme>，与站内 ThemeSwitch 用同一套机制，
  // 这样预览出来的深色就是 /home 真深色（令牌与覆盖规则都是现成的）。
  useEffect(() => {
    const el = document.documentElement
    if (dark) el.setAttribute("data-site-theme", "dark")
    else el.removeAttribute("data-site-theme")
    return () => el.removeAttribute("data-site-theme")
  }, [dark])

  // 允许用 ?v=v3 直接分享某一版。
  // 放进微任务里再 setState：直接在 effect 体里同步 setState 会触发
  // react-hooks/set-state-in-effect，而这里读 URL 属于「挂载后才知道的外部状态」，
  // 只能延后提交，不能写进 useState 初值（会和服务端首帧不一致导致 hydration 报错）。
  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get("v")
    if (!q || !VERSIONS.some((v) => v.id === q)) return
    void Promise.resolve().then(() => setVersion(q))
  }, [])

  const current = VERSIONS.find((v) => v.id === version) ?? VERSIONS[0]
  const frameClass =
    device === "phone" ? " is-phone" : device === "pad" ? " is-pad" : ""

  return (
    <div className="lab-root">
      <header className="lab-head">
        <div>
          <h1>首页改版提案 · 五个版式</h1>
          <p>
            五版功能完全相同（继续练习、签到、学习数据、千小时、趋势、错题、词汇、课程、日历、客服/设置），
            差别只在排布与交互；邀请码统一改成顶部一个「邀请码」入口，点开才是弹窗，不再占首页版面。
            色板沿用当前主题（主蓝 #2563eb / 深蓝 #1e40af / 签到紫 #7c3aed）。
          </p>
        </div>
        <div className="lab-head-tools">
          <div className="lab-seg">
            {DEVICES.map((d) => (
              <button
                key={d.id}
                type="button"
                className={device === d.id ? "is-on" : ""}
                onClick={() => setDevice(d.id)}
                title={d.note}
              >
                {d.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="dl-ico-btn"
            onClick={() => setDark((v) => !v)}
            title="切换深浅色"
          >
            {dark ? <Sun /> : <Moon />}
            <em>{dark ? "深色" : "浅色"}</em>
          </button>
        </div>
      </header>

      <div className="lab-tabs">
        {VERSIONS.map((v) => (
          <button
            key={v.id}
            type="button"
            className={`lab-tab${version === v.id ? " is-on" : ""}`}
            onClick={() => setVersion(v.id)}
          >
            <b>
              {v.name}
              <em>{v.tag}</em>
            </b>
            <span>{v.desc}</span>
          </button>
        ))}
      </div>

      <div className="lab-stage">
        <div className={`lab-frame${frameClass}`}>
          {device === "phone" ? (
            <div className="lab-phone-status">
              <i>
                <b>9:41</b>
              </i>
              <i>
                5G
                <span className="lab-phone-dots">
                  <span />
                  <span />
                  <span />
                  <span />
                </span>
              </i>
            </div>
          ) : (
            <div className="lab-bar">
              <i />
              <i />
              <i />
              <span>typenow.cn/home · {current.name}</span>
            </div>
          )}
          <div className="dl-app">{current.node}</div>
          {device === "phone" ? (
            <div className="lab-phone-bar">
              {PHONE_TABS.map((t, i) => {
                const Icon = t.icon
                const badge = "badge" in t ? t.badge : 0
                return (
                  <button
                    key={t.key}
                    type="button"
                    className={`lab-phone-item${i === 0 ? " is-on" : ""}`}
                  >
                    <Icon />
                    {t.label}
                    {badge ? <em className="lab-phone-badge">{badge}</em> : null}
                  </button>
                )
              })}
            </div>
          ) : null}
        </div>
        {device === "phone" ? (
          <p className="lab-phone-note">
            手机版是「固定屏幕 + 框内滚动」：底部 5-tab 常驻，内容区留了 84px
            安全区，所以最后一屏不会被 tab 压住。课程卡改成横向 snap 滑动，
            点右上角「邀请码」，弹窗在手机上是从底部升起的抽屉。
          </p>
        ) : null}
      </div>
    </div>
  )
}
