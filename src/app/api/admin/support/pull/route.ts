import { NextResponse } from "next/server"
import { requireAdmin } from "@/lib/admin-auth"
import { getWecomKfConfig, listKfAccounts, pullKfMessages } from "@/lib/wecom-kf"

const MAX_PULL_PAGES = 5

export async function POST(request: Request) {
  const auth = await requireAdmin()
  if (auth instanceof NextResponse) return auth

  const cfg = getWecomKfConfig()
  if (!cfg) {
    return NextResponse.json({ error: "企业微信客服未配置（缺 WECOM_* 环境变量）" }, { status: 503 })
  }

  const body = (await request.json().catch(() => null)) as { openKfid?: string } | null
  let kfids: string[] = []
  const requested = (body?.openKfid ?? "").trim()
  if (requested) {
    kfids = [requested]
  } else if (cfg.openKfid) {
    kfids = [cfg.openKfid]
  } else {
    try {
      kfids = (await listKfAccounts()).map((a) => a.open_kfid)
    } catch (err) {
      return NextResponse.json(
        { error: err instanceof Error ? err.message : "获取客服账号列表失败" },
        { status: 502 },
      )
    }
  }

  if (kfids.length === 0) {
    return NextResponse.json({ error: "没有可用的客服账号（open_kfid）" }, { status: 400 })
  }

  const results: Array<{ openKfid: string; saved?: number; hasMore?: boolean; pages?: number; error?: string }> = []
  for (const openKfid of kfids) {
    try {
      let saved = 0
      let hasMore = false
      let pages = 0
      for (let page = 0; page < MAX_PULL_PAGES; page += 1) {
        const r = await pullKfMessages(openKfid)
        saved += r.saved
        hasMore = r.hasMore
        pages += 1
        if (!r.hasMore) break
      }
      results.push({ openKfid, saved, hasMore, pages })
    } catch (err) {
      console.error("[admin/support] 手动拉取失败", openKfid, err)
      results.push({ openKfid, error: err instanceof Error ? err.message : "拉取失败" })
    }
  }

  return NextResponse.json({ data: results })
}
