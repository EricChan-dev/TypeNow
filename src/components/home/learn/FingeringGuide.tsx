"use client"

import { KEYBOARD_ROWS, keySpec } from "@/lib/fingering"

/**
 * 受控的指法提示：只展示键盘与手部姿势，不监听键盘、不计分、不推进句子。
 * 输入行为由学习/听写外壳各自负责，避免一个 window listener 抢走全局快捷键。
 */
export function FingeringGuide({
  nextChar,
  errorKey,
}: {
  nextChar?: string | null
  errorKey?: string | null
}) {
  const next = nextChar ?? ""
  const error = errorKey ?? ""
  const nextSpec = next ? keySpec(next) : null
  const errorSpec = error ? keySpec(error) : null
  const activeKey = nextSpec?.key?.toUpperCase() ?? ""
  const errorKeyName = errorSpec?.key?.toUpperCase() ?? ""
  return (
    <div className="fingering-guide" aria-label={next ? `下一键 ${next}` : "指法提示"}>
      <div className="fingering-guide-caption">指法提示{next ? ` · 下一键 ${next}` : ""}</div>
      <div className="fingering-guide-stage">
        <img className="fingering-guide-hands" src="/fingering/hand.svg" alt="" aria-hidden="true" />
        <div className="fingering-guide-keyboard" aria-hidden="true">
          {KEYBOARD_ROWS.map((row, ri) => (
            <div className="fingering-guide-row" key={ri}>
              {row.map((cap, ci) => {
                const key = cap.key?.toUpperCase() ?? ""
                return (
                  <span
                    className={`fingering-guide-key${key === activeKey ? " active" : ""}${key === errorKeyName ? " error" : ""}`}
                    style={{ width: `${cap.w}px` }}
                    key={ci}
                  >
                    {cap.label?.toUpperCase() ?? ""}
                  </span>
                )
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
