import Link from "next/link"
import type { Metadata } from "next"
import { BRAND } from "@/lib/brand"

/**
 * 全局 404。
 *
 * 之前没有这个文件：`notFound()`（知识库频道/课节共 5 处会调）落到 Next 默认页
 * —— 一句英文的 "This page could not be found"，白底黑字，跟全站暗色主题完全断层，
 * 用户会以为站点挂了。
 *
 * 注意两个约束：
 *   1. 不放 `"use client"`：这里没有任何交互，保持服务端渲染，才能被 App Router
 *      在任意路由段当作兜底。
 *   2. 不写具体是哪个页面不存在 —— App Router 拿不到原始 URL 的语义，
 *      编一个「你要找的课程不见了」在别的路径上就是错的。
 */
export const metadata: Metadata = {
  title: `页面不存在 - ${BRAND.nameZh}`,
}

export default function NotFound() {
  return (
    <div className="flex min-h-[70vh] flex-col items-center justify-center gap-5 px-6 text-center">
      <div className="relative flex flex-col items-center">
        <p className="text-6xl font-black tracking-tight text-foreground/12 select-none">404</p>
        {/* 品牌小咪背影插画（服务端渲染零 JS 开销） */}
        <img
          src="/mimi/mimi-awake-back.webp"
          alt=""
          aria-hidden="true"
          className="-mt-4 h-24 w-auto select-none drop-shadow-sm"
        />
      </div>
      <div className="flex flex-col gap-2">
        <h1 className="text-lg font-bold text-foreground">这页被小咪藏起来了</h1>
        <p className="max-w-sm text-sm leading-relaxed text-muted-foreground">
          链接可能已经失效，或者地址输错了。回到首页接着练就行，你的进度不会丢。
        </p>
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-center gap-3">
        <Link
          href="/home"
          className="rounded-xl bg-brand px-6 py-2.5 text-sm font-semibold text-white transition-opacity hover:opacity-90"
        >
          回到我的课程
        </Link>
        <Link
          href="/"
          className="rounded-xl border border-border px-6 py-2.5 text-sm font-semibold text-muted-foreground transition-colors hover:text-foreground"
        >
          访问首页
        </Link>
      </div>
    </div>
  )
}
