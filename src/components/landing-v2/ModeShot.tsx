/**
 * 四种练法各自的一小块界面（不是插画）。
 *
 * 复用同一个深色「窗口」语言，让下面这四块看起来是同一个产品的四屏，
 * 而不是四张风格各异的宣传图。纯静态，服务端组件。
 *
 * 2026-11 更新：产品把「三种玩法」收敛成了**四种练法**
 * （听写 / 拼图 / 学习 / 口语，见 lib/practice-mode.ts），原来的
 * `typing`、`speech` 两种小样跟着改名 —— 名字对着 PRACTICE_MODES 来，
 * 落地页文案再改也不至于和产品里的模式名对不上。
 */
import { APP_WINDOW_DEMO, DEMO_POOL_ORDER } from "@/components/landing-v2/demo-sentence"

type ModeKind = "puzzle" | "learning" | "dictation" | "speaking"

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

/** 学习模式小样里精讲的那个词块（取自同一份演示句，避免两处对不上）。 */
const LEARNING_FOCUS = APP_WINDOW_DEMO.tokens[3]

export function ModeShot({ kind }: { kind: ModeKind }) {
  if (kind === "puzzle") {
    const { placed, pending, picks } = puzzleTokens()
    return (
      <div className="shotbox">
        <div className="t">DRAG &amp; DROP · 拼图模式</div>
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

  if (kind === "learning") {
    // 学习模式卖的是「先看懂」：中文题干 + 一个词块的音标/词性/释义 + 句子结构声明
    return (
      <div className="shotbox">
        <div className="t">{APP_WINDOW_DEMO.cn}</div>
        <div className="wordcard">
          <b>{LEARNING_FOCUS}</b>
          <span className="ipa">/ət ði ˈɒfɪs/</span>
          <span className="pos">短语 · 在公司（地点状语）</span>
        </div>
        <div className="dep">主语 I · 谓语 left · 宾语 my keys · 一般过去时</div>
      </div>
    )
  }

  if (kind === "dictation") {
    // 听写卖的是「只靠耳朵」：波形 + 播放键，输入框里只有半截已经敲出来的句子
    const bars = [38, 62, 88, 54, 76, 96, 58, 42, 70, 84, 46, 30]
    return (
      <div className="shotbox">
        <div className="t">DICTATION · 只听声音</div>
        <div className="s audio-line">
          <span className="play" aria-hidden>
            ▶
          </span>
          <span className="wave sm">
            {bars.map((h, i) => (
              <i key={i} className={i < 7 ? "on" : undefined} style={{ height: `${h}%` }} />
            ))}
          </span>
          <span className="dur">0:04</span>
        </div>
        <div className="type-line">
          I left my keys at the offi
          <span className="caret" />
        </div>
      </div>
    )
  }

  // speaking：用一排高低不同的竖条当波形，亮色的表示"已识别/达标"的部分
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
      <div className="s">发音 good · 语调 natural</div>
      <div className="wave">
        {bars.map((b, i) => (
          <i key={i} className={b.on ? "on" : undefined} style={{ height: `${b.h}%` }} />
        ))}
      </div>
    </div>
  )
}
