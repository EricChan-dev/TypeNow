"use client"

/**
 * 提现页改版 · 三个方案（喵学未来现有视觉体系）
 *
 * 共用同一份演示数据，只改信息顺序、输入方式与「确认前后的心理负担」：
 *   W1 余额优先 —— 最接近现有习惯，改动风险最小
 *   W2 三步向导 —— 把「会发生什么」拆成三步，适合第一次提现的人
 *   W3 键盘式   —— 单手操作，金额区居中，类支付宝/微信
 *
 * 这是设计稿，不接任何接口；交互（快捷金额、键盘、步骤）都是真的能点。
 */

import { useMemo, useState } from "react"

/* ── 演示数据（与线上同一套口径）─────────────────────────────────────── */

const BALANCE_FEN = 28370
const TOTAL_FEN = 63320
const WITHDRAWN_FEN = 34950
const MIN_FEN = 1000
const MAX_FEN = 500000

const ACCOUNT = { provider: "支付宝" as const, masked: "152****1907", realName: "陈应帅" }

interface Record {
  id: string
  amountFen: number
  status: "paid" | "processing" | "failed"
  when: string
  note?: string
}

const RECORDS: Record[] = [
  { id: "r1", amountFen: 3000, status: "processing", when: "11/18 16:57", note: "审核通过，出款中" },
  { id: "r2", amountFen: 5000, status: "paid", when: "11/12 10:03", note: "支付宝即时到账" },
  { id: "r3", amountFen: 2000, status: "failed", when: "11/08 09:31", note: "账户实名不一致，已退回余额" },
]

function yuan(fen: number): string {
  return (fen / 100).toFixed(2)
}

function parseAmount(raw: string): number {
  const n = Number(raw)
  if (!Number.isFinite(n) || n <= 0) return 0
  return Math.round(n * 100)
}

/* ── 共用小件 ─────────────────────────────────────────────────────────── */

function AccountRow({ compact = false }: { compact?: boolean }) {
  return (
    <div className={`wdv-acct${compact ? " wdv-acct--compact" : ""}`}>
      <span className="wdv-acct-dot" aria-hidden />
      <div className="wdv-acct-main">
        <b>{ACCOUNT.provider}</b>
        <span>
          {ACCOUNT.masked} · 实名 {ACCOUNT.realName}
        </span>
      </div>
      <button type="button" className="wdv-acct-edit">
        更换
      </button>
    </div>
  )
}

function StatusPill({ status }: { status: Record["status"] }) {
  const map = {
    paid: { label: "已到账", cls: "is-paid" },
    processing: { label: "出款中", cls: "is-doing" },
    failed: { label: "已失败", cls: "is-fail" },
  } as const
  const it = map[status]
  return <span className={`wdv-pill ${it.cls}`}>{it.label}</span>
}

function Records({ dense = false }: { dense?: boolean }) {
  return (
    <ul className={`wdv-recs${dense ? " wdv-recs--dense" : ""}`}>
      {RECORDS.map((r) => (
        <li key={r.id} className="wdv-rec">
          <div className="wdv-rec-l">
            <b>¥{yuan(r.amountFen)}</b>
            <span>
              {r.when}
              {r.note ? ` · ${r.note}` : ""}
            </span>
          </div>
          <StatusPill status={r.status} />
        </li>
      ))}
    </ul>
  )
}

/* ── W1 · 余额优先 ────────────────────────────────────────────────────── */

export function W1() {
  const [amount, setAmount] = useState("")
  const fen = parseAmount(amount)
  const quick = [1000, 3000, 5000, 10000]
  const tooSmall = fen > 0 && fen < MIN_FEN
  const tooBig = fen > MAX_FEN
  const canSubmit = fen >= MIN_FEN && fen <= BALANCE_FEN && !tooBig

  return (
    <div className="wdv wdv--w1">
      <header className="wdv-head">
        <button type="button" className="wdv-back" aria-label="返回">
          ‹
        </button>
        <h1>提现</h1>
        <span className="wdv-head-note">0 手续费</span>
      </header>

      <section className="wdv-balance">
        <span className="wdv-balance-label">可提现余额</span>
        <strong className="wdv-balance-num">
          <i>¥</i>
          {yuan(BALANCE_FEN)}
        </strong>
        <div className="wdv-balance-meta">
          <div>
            <span>累计佣金</span>
            <b>¥{yuan(TOTAL_FEN)}</b>
          </div>
          <div>
            <span>已提现</span>
            <b>¥{yuan(WITHDRAWN_FEN)}</b>
          </div>
          <div>
            <span>到账</span>
            <b>当日即时</b>
          </div>
        </div>
      </section>

      <section className="wdv-card wdv-card--form">
        <div className="wdv-card-head">
          <h2>提现金额</h2>
          <button type="button" className="wdv-link" onClick={() => setAmount(yuan(BALANCE_FEN))}>
            全部提出
          </button>
        </div>

        <div className={`wdv-input${tooSmall || tooBig ? " is-error" : ""}`}>
          <span className="wdv-input-cur">¥</span>
          <input
            inputMode="decimal"
            placeholder="0.00"
            value={amount}
            onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))}
            aria-label="提现金额"
          />
        </div>

        <div className="wdv-quick">
          {quick.map((q) => (
            <button
              key={q}
              type="button"
              className={`wdv-chip${fen === q ? " is-on" : ""}`}
              onClick={() => setAmount(yuan(q))}
            >
              ¥{q / 100}
            </button>
          ))}
        </div>

        <p className="wdv-hint">
          {tooSmall
            ? `最低提现 ¥${MIN_FEN / 100}，还差 ¥${yuan(MIN_FEN - fen)}`
            : tooBig
              ? `单笔上限 ¥${MAX_FEN / 100}，超过请分两笔`
              : fen > BALANCE_FEN
                ? "超过可提现余额"
                : `最低 ¥${MIN_FEN / 100} · 单笔上限 ¥${MAX_FEN / 100} · 余额不足一笔时点「全部提出」`}
        </p>
      </section>

      <section className="wdv-card wdv-card--acct">
        <div className="wdv-card-head">
          <h2>到账账户</h2>
        </div>
        <AccountRow />
        <p className="wdv-hint wdv-hint--soft">
          姓名与支付宝实名必须一致，否则通道会拒付。提现属于劳务报酬，个税请自行申报。
        </p>
      </section>

      <section className="wdv-card wdv-card--list">
        <div className="wdv-card-head">
          <h2>提现记录</h2>
          <button type="button" className="wdv-link">
            全部
          </button>
        </div>
        <Records />
      </section>

      <div className="wdv-dock">
        <button type="button" className={`wdv-cta${canSubmit ? "" : " is-off"}`} disabled={!canSubmit}>
          {canSubmit ? `确认提现 ¥${yuan(fen)}` : "确认提现"}
        </button>
        <p className="wdv-dock-note">审核通过后即时转入支付宝，通常几秒到账</p>
      </div>
    </div>
  )
}

/* ── W2 · 三步向导 ────────────────────────────────────────────────────── */

export function W2() {
  const [step, setStep] = useState(0)
  const [amount, setAmount] = useState("")
  const fen = parseAmount(amount)
  const canNext = fen >= MIN_FEN && fen <= BALANCE_FEN

  const steps = ["填金额", "核对账户", "到账"]

  return (
    <div className="wdv wdv--w2">
      <header className="wdv-head">
        <button type="button" className="wdv-back" aria-label="返回">
          ‹
        </button>
        <h1>申请提现</h1>
      </header>

      <ol className="wdv-steps" aria-label="提现进度">
        {steps.map((label, i) => (
          <li
            key={label}
            className={`wdv-step${i === step ? " is-now" : ""}${i < step ? " is-done" : ""}`}
            aria-current={i === step ? "step" : undefined}
          >
            <span>{i < step ? "✓" : i + 1}</span>
            <em>{label}</em>
          </li>
        ))}
      </ol>

      {step === 0 && (
        <section className="wdv-card wdv-card--pad">
          <p className="wdv-lead">
            可提现 <b>¥{yuan(BALANCE_FEN)}</b>
          </p>
          <div className="wdv-input wdv-input--big">
            <span className="wdv-input-cur">¥</span>
            <input
              inputMode="decimal"
              placeholder="0.00"
              value={amount}
              onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))}
              aria-label="提现金额"
            />
          </div>
          <div className="wdv-quick">
            {[3000, 5000, 10000].map((q) => (
              <button
                key={q}
                type="button"
                className={`wdv-chip${fen === q ? " is-on" : ""}`}
                onClick={() => setAmount(yuan(q))}
              >
                ¥{q / 100}
              </button>
            ))}
            <button type="button" className="wdv-chip wdv-chip--all" onClick={() => setAmount(yuan(BALANCE_FEN))}>
              全部
            </button>
          </div>
          <button
            type="button"
            className={`wdv-cta wdv-cta--inline${canNext ? "" : " is-off"}`}
            disabled={!canNext}
            onClick={() => setStep(1)}
          >
            下一步
          </button>
        </section>
      )}

      {step === 1 && (
        <section className="wdv-card wdv-card--pad">
          <div className="wdv-summary">
            <span>提现金额</span>
            <b>¥{yuan(fen)}</b>
          </div>
          <div className="wdv-summary">
            <span>到账账户</span>
            <b>
              {ACCOUNT.provider} {ACCOUNT.masked}
            </b>
          </div>
          <div className="wdv-summary">
            <span>实名</span>
            <b>{ACCOUNT.realName}</b>
          </div>
          <div className="wdv-summary">
            <span>手续费</span>
            <b className="is-good">¥0.00</b>
          </div>
          <div className="wdv-summary">
            <span>预计到账</span>
            <b>审核通过后即时</b>
          </div>
          <p className="wdv-hint wdv-hint--soft">
            提交后平台审核，通过即发起转账；被驳回的金额会退回可提现余额。
          </p>
          <div className="wdv-row2">
            <button type="button" className="wdv-ghost" onClick={() => setStep(0)}>
              改金额
            </button>
            <button type="button" className="wdv-cta" onClick={() => setStep(2)}>
              确认提交
            </button>
          </div>
        </section>
      )}

      {step === 2 && (
        <section className="wdv-card wdv-card--pad wdv-done">
          <span className="wdv-done-ico" aria-hidden>
            ✓
          </span>
          <h2>已提交提现申请</h2>
          <p>
            ¥{yuan(fen)} 正在等待审核，通过后即时转入 {ACCOUNT.provider} {ACCOUNT.masked}。
          </p>
          <button type="button" className="wdv-ghost wdv-ghost--wide" onClick={() => setStep(0)}>
            再提一笔
          </button>
        </section>
      )}

      <section className="wdv-card wdv-card--list">
        <div className="wdv-card-head">
          <h2>最近记录</h2>
        </div>
        <Records dense />
      </section>
    </div>
  )
}

/* ── W3 · 键盘式 ──────────────────────────────────────────────────────── */

export function W3() {
  const [amount, setAmount] = useState("")
  const fen = parseAmount(amount)
  const canSubmit = fen >= MIN_FEN && fen <= BALANCE_FEN

  const keys = useMemo(() => ["1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "0", "⌫"], [])

  function press(k: string) {
    setAmount((prev) => {
      if (k === "⌫") return prev.slice(0, -1)
      if (k === "." && (prev.includes(".") || prev === "")) return prev === "" ? "0." : prev
      const next = prev + k
      if (/\.\d{3,}$/.test(next)) return prev
      if (Number(next) > BALANCE_FEN / 100) return prev
      return next
    })
  }

  return (
    <div className="wdv wdv--w3">
      <header className="wdv-head wdv-head--plain">
        <button type="button" className="wdv-back" aria-label="关闭">
          ×
        </button>
        <span className="wdv-head-balance">
          可提现 <b>¥{yuan(BALANCE_FEN)}</b>
        </span>
        <button type="button" className="wdv-link" onClick={() => setAmount(yuan(BALANCE_FEN))}>
          全部
        </button>
      </header>

      <section className="wdv-amount">
        <span className="wdv-amount-cur">¥</span>
        <span className={`wdv-amount-num${amount ? "" : " is-empty"}`}>{amount || "0.00"}</span>
        <span className="wdv-amount-caret" aria-hidden />
      </section>

      <AccountRow compact />

      <p className="wdv-hint wdv-hint--center">
        {fen > 0 && fen < MIN_FEN ? `最低提现 ¥${MIN_FEN / 100}` : "审核通过后即时到账，无手续费"}
      </p>

      <div className="wdv-keys" role="group" aria-label="数字键盘">
        {keys.map((k) => (
          <button
            key={k}
            type="button"
            className={`wdv-key${k === "⌫" ? " wdv-key--fn" : ""}`}
            onClick={() => press(k)}
            aria-label={k === "⌫" ? "删除" : k}
          >
            {k}
          </button>
        ))}
      </div>

      <div className="wdv-dock wdv-dock--flat">
        <button type="button" className={`wdv-cta${canSubmit ? "" : " is-off"}`} disabled={!canSubmit}>
          {canSubmit ? `提现 ¥${yuan(fen)}` : "输入提现金额"}
        </button>
      </div>
    </div>
  )
}
