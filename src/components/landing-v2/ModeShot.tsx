/**
 * 三种玩法各自的一小块界面（不是插画）。
 *
 * 复用同一个深色「窗口」语言，让下面这三行看起来是同一个产品的三屏，
 * 而不是三张风格各异的宣传图。纯静态，服务端组件。
 */
import { APP_WINDOW_DEMO, DEMO_POOL_ORDER } from "@/components/landing-v2/demo-sentence"

type ModeKind = "puzzle" | "typing" | "speech"

/**
 * 拼图小样也复用首屏那句演示（同一个句子、同一套切分）。
 * 早先这里把词块又手写了一遍 —— 一旦和首屏那句不同步，就会出现
 * 「首屏多一个 the、小样没有」这种前后矛盾。现在只有 APP_WINDOW_DEMO 一个事实源。
 */
function puzzleTokens() {
  const placed = APP_WINDOW_DEMO.tokens.slice(0, APP_WINDOW_DEMO.placed)
  const pending = APP_WINDOW_DEMO.tokens.slice(APP_WINDOW_DEMO.placed)
  // 展示用的待选顺序与首屏共用同一份（空槽按下标对应答案，待选才需要打乱）
  return { placed, pending, picks: DEMO_POOL_ORDER }
}

export function ModeShot({ kind }: { kind: ModeKind }) {
  if (kind === "puzzle") {
    const { placed, pending, picks } = puzzleTokens()
    return (
      <div className="shotbox">
        <div className="t">DRAG &amp; DROP</div>
        <div className="s">{APP_WINDOW_DEMO.cn}</div>
        <div className="word-row">
          {placed.map((token) => (
            <span className="word on" key={`m-placed-${token}`}>
              {token}
            </span>
          ))}
          {pending.map((token) => (
            <span className="slot" key={`m-slot-${token}`} style={{ width: 44 }} />
          ))}
        </div>
        <div className="word-row" style={{ marginTop: 8 }}>
          {picks.map((token) => (
            <span className="word" key={`m-pick-${token}`}>
              {token}
            </span>
          ))}
        </div>
      </div>
    )
  }

  if (kind === "typing") {
    return (
      <div className="shotbox">
        <div className="t">BLIND TYPING · 42 WPM</div>
        <div className="s">
          I left my keys at the office
          <span className="caret" style={{ background: "var(--lv2-emerald)" }} />
        </div>
        <div className="keys">
          {["I", "L", "E", "F", "T", "M", "Y", "K", "E", "Y", "S"].map((k, i) => (
            <span key={`${k}-${i}`} className={i === 1 ? "key act" : "key"}>
              {k}
            </span>
          ))}
        </div>
      </div>
    )
  }

  // speech：用一排高低不同的竖条当波形，亮色的表示"已识别/达标"的部分
  const bars = [
    { h: 30, on: false },
    { h: 55, on: true },
    { h: 80, on: true },
    { h: 64, on: true },
    { h: 92, on: true },
    { h: 48, on: true },
    { h: 70, on: true },
    { h: 38, on: false },
    { h: 58, on: true },
    { h: 86, on: true },
    { h: 44, on: false },
    { h: 26, on: false },
  ]
  return (
    <div className="shotbox">
      <div className="t">SPEECH SCORE · 92</div>
      <div className="s">发音 good · 时态 correct</div>
      <div className="wave">
        {bars.map((b, i) => (
          <i key={i} className={b.on ? "on" : undefined} style={{ height: `${b.h}%` }} />
        ))}
      </div>
    </div>
  )
}
