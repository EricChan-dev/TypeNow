import { PuzzleDemo } from "@/components/landing-v2/PuzzleDemo"
import { SITE_HOST } from "@/lib/site"

/**
 * 首屏右侧那块「App 界面复刻」。
 *
 * 为什么不用截图：这是首屏唯一的视觉重心，也是这一版方案的全部说服力所在。
 * 截图在 Retina 上要靠 2x 图、深色界面压 JPG 会出色块、改一个文案就得重新出图；
 * 用 HTML 复刻则跟着设计令牌走，缩放不糊，改字就是改字符串。
 *
 * 代价（已接受）：这块界面要和真实 App 的布局保持同步 —— 以后改练习页的结构，
 * 这里要跟着改。
 *
 * ── 分工 ─────────────────────────────────────────────────────────────────
 * 这个文件是**服务端组件**，只负责"窗口外壳"：交通灯、侧边栏、打字行、三张数据卡。
 * 中间那块单词拼图是真正能玩的，切在 PuzzleDemo（客户端组件）里 ——
 * 交互状态不该把整个窗口（含侧边栏）都推成客户端组件。
 */
export function AppWindow() {
  return (
    <div className="window">
      {/* 浏览器窗口三要素：交通灯 + 地址栏。地址是真实路径（/home/learn），
          让"这就是产品"这件事一眼可信。 */}
      <div className="win-bar">
        <i className="r" />
        <i className="y" />
        <i className="g" />
        <span className="url">{SITE_HOST}/home/learn</span>
      </div>

      <div className="win-body">
        <aside className="sb">
          <div className="brand">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/icon.png" alt="" aria-hidden />
            码上英语
          </div>
          <a className="on">🎯 今日练习</a>
          <a>📚 课程</a>
          <a>🔁 复习队列</a>
          <a>📖 单词本</a>
          {/* 排行榜暂时从产品里隐藏了（见 RefSidebar 的说明），复刻界面也跟着不列 */}
          <div className="grp">STATS</div>
          <a>📈 学习报告</a>
          <a>⚙️ 设置</a>
        </aside>

        <div className="main-area">
          <div className="main-top">
            <span className="lvl">第 3 关 · 单词拼图</span>
            <span className="stat">accuracy 92% · streak 12</span>
          </div>

          {/* 可交互的拼图：点词块入槽 → 放满判对错 → 可重置。
              题库只有一道（APP_WINDOW_DEMO），演示足够了。 */}
          <PuzzleDemo />

          {/* 打字行：把"键盘打字模式"也塞进同一个界面，说明三种练法同屏。
              这一行是静态示意（不参与上面的拼图交互）。 */}
          <div className="type-line">
            <span className="ok">I left my keys at the office</span>
            <span className="caret" />
            <span className="hintk">ENTER 提交</span>
          </div>

          <div className="bottom-row">
            <div className="mini">
              <b>12</b>
              <span>连续正确</span>
              <div className="bar">
                <i style={{ width: "60%" }} />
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
