/**
 * 孵化间：会员上传课程封面。
 *
 * 与后台 `/api/admin/upload/image` 的区别只有鉴权：这里是"有孵化间权限的会员"，
 * 后台是管理员。限额（1MB）、格式白名单、魔数核对、内容寻址落盘全部复用
 * `lib/cover-upload` —— 两处若各写一份，迟早出现"后台能传、会员传不了"的分裂。
 *
 * 落盘路径 `/uploads/covers/<sha256>.<ext>`，同图多次上传自动去重。
 * 会员没上传时字段保持 NULL，上架后首页课卡走 `resolveCourseCover` 的渐变色卡
 * （也就是产品说的"默认封面"），不需要在这里生成占位图。
 */
import { NextResponse } from "next/server"
import { hasStudioAccess } from "@/lib/studio-auth"
import { handleCoverUpload } from "@/lib/cover-upload"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function POST(request: Request) {
  const access = await hasStudioAccess()
  if (!access) return NextResponse.json({ error: "无权限" }, { status: 403 })

  return handleCoverUpload(request)
}
