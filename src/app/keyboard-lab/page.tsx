import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { KeyboardLab } from "./KeyboardLab"
// 预览页画的都是练习页在用的那块键盘（`.pk-*`），所以只要一份样式。
// 原来那块 `.fg-*` 键盘（fingering-practice.css）已经不在练习页出现，
// 这里也就不必再引 —— 引了反而会让"哪套是线上真实键盘"变得含糊。
import "../home/learn/practice-keyboard.css"
import "./keyboard-lab.css"

/**
 * 练习页键盘风格预览（开发态专用）。
 *
 * 为什么是 dev-only：这是一张**设计对照表**，不是产品功能。它会同时渲染好几块
 * 键盘（每块都带 hand.svg），挂在线上既没有入口也没有价值，还会被当成"未完成
 * 页面"被搜索引擎抓到。要在生产环境给同事看，把下面的 `notFound()` 去掉即可。
 *
 * 用 `notFound()` 而不是 `redirect()`：404 不会让指向这里的链接看起来"能点但跳走"。
 */

export const metadata: Metadata = {
  title: "键盘风格预览（开发态）",
  robots: { index: false, follow: false },
}

export default function KeyboardLabPage() {
  if (process.env.NODE_ENV === "production") notFound()
  return <KeyboardLab />
}
