import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { getCurrentUser } from "@/lib/auth/user"
import { PhoneticsClient } from "@/components/home/PhoneticsClient"
import { BRAND } from "@/lib/brand"
// 本页样式（手写，全部挂在 .ph-page 下）。全局 CSS 在 App Router 里可以从路由文件导入，
// 打包后会进这个路由自己的 CSS chunk，不会漏到别的页面去。
import "./phonetics.css"

/**
 * 趣学音标 —— 与侧边栏 ② 课程组的入口同名（`src/components/home/nav-groups.ts`）。
 *
 * 「趣学音标」是产品名、「音标」是学科名：导航点进来标题必须对得上，
 * 所以路由保持 `/home/phonetics` 不动，只改展示层文案（老书签不会失效）。
 */
export const metadata: Metadata = {
  title: `趣学音标 - ${BRAND.nameZh}`,
}

export default async function PhoneticsPage() {
  const user = await getCurrentUser()
  if (!user) redirect("/login")

  return <PhoneticsClient />
}
