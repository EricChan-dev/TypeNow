/**
 * 后台上传课程封面。
 *
 * 限额、魔数核对、内容寻址落盘的实现在 `lib/cover-upload`（孵化间的会员封面
 * 走同一份规则）。这里只做后台鉴权 —— 鉴权不能进公共模块，它是"谁"的问题，
 * 不是"这张图合不合法"的问题。
 */
import { NextResponse } from "next/server"
import { requireAdmin } from "@/lib/admin-auth"
import { handleCoverUpload } from "@/lib/cover-upload"

export async function POST(request: Request) {
  const auth = await requireAdmin()
  if (auth instanceof NextResponse) return auth

  return handleCoverUpload(request)
}
