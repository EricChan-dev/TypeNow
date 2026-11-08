/**
 * 口语对练（站内版）的壳。
 *
 * 和旧的 /ai-talk 独立 shell 的区别只有一条：现在它住在 /home 里，
 * 侧边栏和顶栏都在，用户说两句话不用离开整个应用。
 *
 * 这里仍然包一层 `.at-root` 并引入 at-* 样式：对话页的舞台、气泡、dock
 * 全部建立在这套令牌上，缺了它整页会散架。
 */
import "../../ai-talk/ai-talk.css"

export default function AiTalkHomeLayout({ children }: { children: React.ReactNode }) {
  return <div className="at-root">{children}</div>
}
