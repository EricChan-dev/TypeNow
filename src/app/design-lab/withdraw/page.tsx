import { LabShell, type LabVersion } from "../_shared/shell"
import { W1, W2, W3 } from "./variants"
import "./withdraw-lab.css"

export const metadata = { title: "提现页改版 · 设计稿" }

const VERSIONS: LabVersion[] = [
  {
    id: "w1",
    name: "W1 余额优先",
    tag: "风险最小",
    desc: "余额卡打头，金额输入 + 快捷金额，底部固定确认按钮。信息顺序与现有页面最接近，历史记录直接铺开，用户不用重新学。",
    node: <W1 />,
  },
  {
    id: "w2",
    name: "W2 三步向导",
    tag: "新手友好",
    desc: "填金额 → 核对账户 → 已提交。把「点下去会发生什么」提前讲清楚，适合第一次提现、也适合被驳回过的用户。",
    node: <W2 />,
  },
  {
    id: "w3",
    name: "W3 键盘式",
    tag: "单手最快",
    desc: "金额居中放大，自带数字键盘，余额和账户常驻在视线内。类支付宝/微信的手感，手机上少一次键盘弹起收起。",
    node: <W3 />,
  },
]

export default function WithdrawLabPage() {
  return (
    <LabShell
      title="提现页改版"
      lead="三个方向：余额优先 / 三步向导 / 键盘式。切「手机 390」看真机断点。"
      versions={VERSIONS}
    />
  )
}
