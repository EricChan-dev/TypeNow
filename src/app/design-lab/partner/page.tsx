"use client"

/**
 * 合伙人招募改版 · 设计稿预览（编辑杂志风）
 *
 * 三个方向共用同一份内容（见 ./variants.tsx 顶部的常量），只换排布：
 *   P1 长信   —— 单栏 760px，像一封说明信
 *   P2 双栏   —— 左窄栏常驻标题与报价，右侧内容流
 *   P3 数据册 —— 顶部四个事实数字，下方两列分栏
 */

import { LabShell, type LabVersion } from "../_shared/shell"
import { P1, P2, P3, P4 } from "./variants"
import "../_shared/editorial.css"
import "./partner.css"

const VERSIONS: readonly LabVersion[] = [
  {
    id: "p1",
    name: "P1 · 长信",
    tag: "推荐",
    desc: "单栏 760px，像一封把事情讲清楚的说明信；报价块嵌在权益一节里，先讲明白再谈钱。",
    node: <P1 />,
  },
  {
    id: "p2",
    name: "P2 · 双栏",
    tag: "转化最短",
    desc: "左侧常驻标题与报价，滚动时始终可见；右侧按 11 节展开内容，适合从广告直接进来的人。",
    node: <P2 />,
  },
  {
    id: "p3",
    name: "P3 · 数据册",
    tag: "事实前置",
    desc: "顶部四个数字（60% / 90 天 / 当日结算 / ¥699）先给事实，下方两列分栏阅读，密度最高。",
    node: <P3 />,
  },
  {
    id: "p4",
    name: "P4 · 大刊",
    tag: "杂志感最强",
    desc: "大色块分段（纸 / 墨黑 / 朱红）、超大标题与通栏四数字，像一本刊物的内页；信息与前三版完全一致。",
    node: <P4 />,
  },
]

export default function DesignLabPartnerPage() {
  return (
    <LabShell
      title="合伙人招募 · 改版设计稿"
      lead="编辑杂志风：纸感底、墨色字、一抹朱红，细线分区。比例、窗口期、结算口径、推广规则、FAQ 与免费申请通道全部保留，只有大标题与引导语改成了更克制的说法。"
      versions={VERSIONS}
    />
  )
}
