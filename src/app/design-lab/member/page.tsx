"use client"

/**
 * 会员中心改版 · 设计稿预览（白卡 + 蓝紫渐变，沿用现网视觉语言）
 *
 * 三个方向共用同一份内容（见 ./variants.tsx 顶部的常量），只换排布：
 *   M1 定价台   —— 三卡并排，价格与 CTA 逐行对齐
 *   M2 分层行式 —— 每档一整行，身份 / 价格 / 权益三栏
 *   M3 极简单列 —— 760px 窄栏 + 编号分区，去掉卡片只留细线
 */

import { LabShell, type LabVersion } from "../_shared/shell"
import { M1, M2, M3 } from "./variants"
import "./member.css"

const VERSIONS: readonly LabVersion[] = [
  {
    id: "m1",
    name: "M1 · 定价台",
    tag: "推荐",
    desc: "三卡并排、价格与 CTA 逐行对齐，是最直接的比价版面；下方接对比表、承诺与订阅记录。",
    node: <M1 />,
  },
  {
    id: "m2",
    name: "M2 · 分层行式",
    tag: "长文案友好",
    desc: "每档会员占一整行：左边身份、中间价格与按钮、右边权益清单。窄屏自动叠成纵向，不会出现三卡挤成一条。",
    node: <M2 />,
  },
  {
    id: "m3",
    name: "M3 · 极简单列",
    tag: "信息密度高",
    desc: "760px 窄栏 + 编号分区，去掉卡片阴影与渐变，只留分隔线；对比表用细线表格而非卡片。",
    node: <M3 />,
  },
]

export default function DesignLabMemberPage() {
  return (
    <LabShell
      title="会员中心 · 改版设计稿"
      lead="白卡 + 蓝紫渐变，沿用产品现在的视觉语言。价格、权益、对比表、承诺、订阅记录全部保留，只有大标题与引导语改成了更克制的说法。"
      versions={VERSIONS}
    />
  )
}
