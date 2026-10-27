/**
 * 短信投递查询里的纯逻辑部分。
 *
 * 从 `lib/aliyun-sms` 与 `/api/admin/sms` 里抽出来，是为了能**不起 SDK、不连库**
 * 地测：日期口径（上海时区 → yyyyMMdd）、天边界（yyyyMMdd → UTC 区间）、以及
 * 阿里云回执里那个「只有一条时是对象、多条时是数组」的形状归一。
 *
 * 这三处都曾经或差点把人带偏：
 *   · `sendDate` 传 yyyy-MM-dd 不报错，只返回 totalCount=0，看着像「这天没发过」；
 *   · 库里的 created_at 是 UTC，而人要查的是上海时区的「今天」；
 *   · 单条回执是对象，直接 iterate 会抛 `object is not iterable`。
 */

export interface SmsDeliveryDetail {
  phoneNum: string
  /** 阿里云受理的发送时间 */
  sendDate: string | null
  /** 1=等待回执 2=发送失败 3=发送成功 */
  sendStatus: number
  /** 运营商回执时间；sendStatus=1 时为空，这本身就是「没送到」的证据 */
  receiveDate: string | null
  errCode: string | null
  templateCode: string | null
  content: string | null
}

export type SmsDeliveryQueryResult =
  | { ok: true; total: number; items: SmsDeliveryDetail[] }
  | { ok: false; error: string }

/** 上海时区的今天，格式 yyyyMMdd（后台默认查的就是这一天）。 */
export function todayShanghai(now: Date = new Date()): string {
  // en-CA 输出 yyyy-MM-dd，去掉分隔符即 yyyyMMdd
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai" })
    .format(now)
    .replace(/-/g, "")
}

/**
 * yyyyMMdd → 当天 [00:00, 24:00) 的 UTC 边界（库里时间按 UTC 存）。
 * 格式不对返回 null，交给调用方回 400，不要静默查成「空结果」。
 */
export function dayRange(yyyymmdd: string): { start: Date; end: Date } | null {
  if (!/^\d{8}$/.test(yyyymmdd)) return null
  const iso = `${yyyymmdd.slice(0, 4)}-${yyyymmdd.slice(4, 6)}-${yyyymmdd.slice(6, 8)}`
  const start = new Date(`${iso}T00:00:00+08:00`)
  if (Number.isNaN(start.getTime())) return null
  // 回推校验：20260231 这种会被 Date 滚到下个月，必须判掉
  if (todayShanghai(start) !== yyyymmdd) return null
  return { start, end: new Date(start.getTime() + 24 * 60 * 60 * 1000) }
}

/**
 * 归一阿里云的 `smsSendDetailDTO`：单条时是对象、多条时是数组。
 * 任何其它形状（undefined/null）都当空列表，不让它把请求炸掉。
 */
export function normalizeDeliveryRows(
  raw: unknown,
  fallbackPhone = ""
): SmsDeliveryDetail[] {
  const list: Record<string, unknown>[] = Array.isArray(raw)
    ? (raw as Record<string, unknown>[])
    : raw && typeof raw === "object"
      ? [raw as Record<string, unknown>]
      : []

  return list.map((d) => ({
    phoneNum: String(d.phoneNum ?? fallbackPhone),
    sendDate: (d.sendDate as string | undefined) ?? null,
    sendStatus: Number(d.sendStatus ?? 0),
    receiveDate: (d.receiveDate as string | undefined) || null,
    errCode: (d.errCode as string | undefined) || null,
    templateCode: (d.templateCode as string | undefined) ?? null,
    content: (d.content as string | undefined) ?? null,
  }))
}

/**
 * 结论判定：这批回执里有多少条「我们和阿里云都受理了、但运营商没回执」。
 * 这是后台页面直接展示给运营的那句话的依据（不是让管理员自己数）。
 */
export function countAwaitingReceipt(items: SmsDeliveryDetail[]): number {
  return items.filter((i) => i.sendStatus === 1 && !i.receiveDate).length
}
