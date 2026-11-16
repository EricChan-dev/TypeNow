/**
 * 登录页左侧的四个扁平几何小人。
 *
 * 为什么是自己画的 SVG：参考站的插画是对方的位图资源，不能搬。这里用纯几何
 * 图形重画同一套「圆顶 / 圆角矩形 + 一对会看人的眼睛」的形态，配色也按参考站
 * 的暖橙 / 靛蓝 / 近黑 / 明黄四色。
 *
 * 视线跟随：
 * - 瞳孔的位移完全由 CSS 变量 `--login-look-x/y` 驱动（由 LoginMotionShell
 *   在 requestAnimationFrame 里写入，范围 ±5px），本组件里没有事件监听、没有
 *   state、也不触发 React 重渲染。
 * - 触摸设备、`prefers-reduced-motion: reduce`、以及还没收到指针事件时，变量
 *   不存在，瞳孔回落到 `0px`（正前方）。见 login.css 的
 *   `.login-mascot__pupil` 与对应媒体查询。
 */
export function LoginMascots() {
  return (
    <div className="login-ref__mascots" aria-hidden="true">
      <svg viewBox="0 0 520 452" role="presentation" focusable="false">
        {/* 靛蓝：最高的圆角矩形，压在最后面 */}
        <g className="login-mascot login-mascot--indigo">
          <rect x="112" y="48" width="118" height="400" rx="26" fill="#6366f1" />
          <ellipse cx="148" cy="170" rx="13" ry="15" fill="#ffffff" />
          <ellipse cx="194" cy="170" rx="13" ry="15" fill="#ffffff" />
          <g className="login-mascot__pupil">
            <circle cx="148" cy="172" r="6.5" fill="#111827" />
            <circle cx="194" cy="172" r="6.5" fill="#111827" />
          </g>
        </g>

        {/* 近黑：窄长条，站在黄色小人后面 */}
        <g className="login-mascot login-mascot--dark">
          <rect x="222" y="140" width="84" height="308" rx="8" fill="#26262b" />
          <ellipse cx="249" cy="212" rx="10" ry="12" fill="#ffffff" />
          <ellipse cx="281" cy="212" rx="10" ry="12" fill="#ffffff" />
          <g className="login-mascot__pupil">
            <circle cx="249" cy="214" r="5" fill="#111827" />
            <circle cx="281" cy="214" r="5" fill="#111827" />
          </g>
        </g>

        {/* 暖橙：最宽最矮的圆顶，压在最前面靠左 */}
        <g className="login-mascot login-mascot--orange">
          <path d="M16 448 V332 A94 94 0 0 1 204 332 V448 Z" fill="#f9885c" />
          <g className="login-mascot__pupil">
            <circle cx="82" cy="336" r="8" fill="#1f2937" />
            <circle cx="140" cy="336" r="8" fill="#1f2937" />
          </g>
        </g>

        {/* 明黄：圆顶 + 一条横线嘴 */}
        <g className="login-mascot login-mascot--yellow">
          <path d="M300 448 V318 A82 82 0 0 1 464 318 V448 Z" fill="#f2c94c" />
          <rect x="352" y="372" width="80" height="7" rx="3.5" fill="#1f2937" />
          <g className="login-mascot__pupil">
            <circle cx="350" cy="330" r="9" fill="#1f2937" />
            <circle cx="410" cy="330" r="9" fill="#1f2937" />
          </g>
        </g>
      </svg>
    </div>
  )
}
