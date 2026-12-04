import { PuzzleDemo } from "@/components/landing-v2/PuzzleDemo"
import { DictationHeroDemo } from "@/components/landing-v2/DictationHeroDemo"
import { SITE_HOST } from "@/lib/site"
import { CatHeadIcon } from "@/components/common/CatBrandMarks"

/**
 * 首屏右侧「免登录即刻试敲一句」App 互动窗口。
 *
 * 2026-12 升级：
 * - 默认进入「🎧 听写试敲」模式（支持播放原声、键盘直接敲词格、以及手机友好的点词快填），
 *   同时保留「🧩 词块拼图」（<PuzzleDemo />）作为第二标签随时切换；
 * - 侧栏升级为纯矢量 BrandLogo，顶栏加入小咪伴学胶囊提示。
 */
export function AppWindow() {
  return (
    <div className="window">
      <div className="win-bar">
        <i className="r" />
        <i className="y" />
        <i className="g" />
        <span className="url">{SITE_HOST}/home/learn</span>
        <span className="win-mimi-pill inline-flex items-center gap-1">
          <CatHeadIcon size={13} className="shrink-0" />
          小咪伴学 · 直接在下方试敲一句
        </span>
      </div>

      <div className="win-body">
        <aside className="sb">
          <div className="brand">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/icon.png" alt="" aria-hidden />
            喵学未来
          </div>
          <a className="on">🎯 今日练习</a>
          <a>📚 同步课本</a>
          <a>🎬 视频跟练</a>
          <a>🔁 错题复习</a>
          <a>📖 单词本</a>
          <div className="grp">STATS</div>
          <a>📈 学习报告</a>
          <a>⚙️ 个性设置</a>
        </aside>

        <div className="main-area">
          <DictationHeroDemo puzzleSlot={<PuzzleDemo />} />

          <div className="bottom-row">
            <div className="mini">
              <b>12</b>
              <span>连续正确</span>
              <div className="bar">
                <i style={{ width: "68%" }} />
              </div>
            </div>
            <div className="mini">
              <b>42</b>
              <span>WPM 打字速度</span>
              <div className="bar">
                <i style={{ width: "78%", background: "var(--lv2-emerald)" }} />
              </div>
            </div>
            <div className="mini">
              <b>7</b>
              <span>待复习句子</span>
              <div className="bar">
                <i style={{ width: "35%", background: "var(--lv2-amber)" }} />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
