"use client"

/**
 * 改版设计稿的预览外壳（会员中心 / 合伙人招募共用）。
 *
 * 只做三件事：切方案、切设备宽度、给方案套一个带 container-type 的画布。
 * 画布用 container query 而不是媒体查询 —— 这样「手机 390」按钮能把真实手机断点
 * 跑出来，而不是只把桌面版挤窄（首页改版时就吃过这个亏）。
 *
 * 这里不是产品代码：数据全部写死在方案组件里，不接任何接口。
 */

import { useEffect, useState, type ReactNode } from "react"
import "./shell.css"

export type DeviceId = "desk" | "pad" | "phone"

export interface LabVersion {
  id: string
  name: string
  tag?: string
  desc: string
  node: ReactNode
}

const DEVICES: Array<{ id: DeviceId; label: string; note: string }> = [
  { id: "desk", label: "桌面", note: "1180+" },
  { id: "pad", label: "平板", note: "834" },
  { id: "phone", label: "手机", note: "390" },
]

export function LabShell({
  title,
  lead,
  versions,
}: {
  title: string
  lead: string
  versions: readonly LabVersion[]
}) {
  const [versionId, setVersionId] = useState(versions[0].id)
  const [device, setDevice] = useState<DeviceId>("desk")
  const [dark, setDark] = useState(false)
  const active = versions.find((v) => v.id === versionId) ?? versions[0]

  // 支持 ?v=p11 深链，方便把某一版单独发出去评审（挂载后再同步，避免水合不一致）
  useEffect(() => {
    const wanted = new URLSearchParams(window.location.search).get("v")
    if (wanted && versions.some((v) => v.id === wanted)) setVersionId(wanted)
  }, [versions])

  return (
    <div className={`lsh${dark ? " lsh--dark" : ""}`}>
      <button type="button" className="lsh-theme" onClick={() => setDark((value) => !value)} aria-pressed={dark}>
        {dark ? "浅色主题" : "深色主题"}
      </button>
      <header className="lsh-bar">
        <div className="lsh-id">
          <b>{title}</b>
          <span>{lead}</span>
        </div>

        <div className="lsh-tabs" role="tablist" aria-label="设计方案">
          {versions.map((v) => (
            <button
              key={v.id}
              type="button"
              role="tab"
              aria-selected={v.id === active.id}
              className="lsh-tab"
              onClick={() => setVersionId(v.id)}
            >
              <em>{v.name}</em>
              {v.tag ? <i>{v.tag}</i> : null}
            </button>
          ))}
        </div>

        <div className="lsh-devices" role="group" aria-label="预览宽度">
          {DEVICES.map((d) => (
            <button
              key={d.id}
              type="button"
              aria-pressed={device === d.id}
              className="lsh-dev"
              onClick={() => setDevice(d.id)}
            >
              {d.label}
              <small>{d.note}</small>
            </button>
          ))}
        </div>
      </header>

      <p className="lsh-note">{active.desc}</p>

      <div className={`lsh-stage lsh-stage--${device}`}>
        <div className="lsh-frame" data-device={device}>
          {active.node}
        </div>
      </div>
    </div>
  )
}
