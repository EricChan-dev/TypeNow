import { NextResponse } from "next/server"
import { requireAdmin } from "@/lib/admin-auth"
import { getWecomKfConfig, listKfAccounts, pullKfMessages } from "@/lib/wecom-kf"

/**
 * 手动拉取一次新消息。
 *
 * 正常情况下消息由回调触发拉取（/api/wecom/kf/callback 的 after() 钩子），
 * 这个接口是给三种场景兜底的：
 *   1. 回调还没配好、想先验证 open_kfid 与 token 是否可用；
 *   2. 回调偶发丢失（企业微信重试耗尽）；
 *   3. 运营在后台按「刷新」，不想等下一次用户发消息。
 *
 * 拉取本身幂等（msgid 去重 + cursor），多点几次不会产生重复消息。
 */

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
    // 没配默认客服账号时，现问企业微信要全部账号，逐个拉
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

  const results: Array<{ openKfid: string; saved?: number; hasMore?: boolean; error?: string }> = []
  for (const openKfid of kfids) {
    try {
      const r = await pullKfMessages(openKfid)
      results.push({ openKfid, saved: r.saved, hasMore: r.hasMore })
    } catch (err) {
      console.error("[admin/support] 手动拉取失败", openKfid, err)
      results.push({ openKfid, error: err instanceof Error ? err.message : "拉取失败" })
    }
  }

  return NextResponse.json({ data: results })
}
