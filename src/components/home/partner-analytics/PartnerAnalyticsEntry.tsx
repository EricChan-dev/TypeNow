"use client"

import { useCallback, useState } from "react"
import Link from "next/link"
import dynamic from "next/dynamic"
import { ChartNoAxesCombined } from "lucide-react"

const PartnerAnalyticsDialog = dynamic(() => import("./PartnerAnalyticsDialog").then((module) => module.PartnerAnalyticsDialog), { ssr: false })

export function PartnerAnalyticsEntry() {
  const [open, setOpen] = useState(false)
  const close = useCallback(() => setOpen(false), [])
  return (
    <>
      <Link href="/home/partner/analytics" className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-brand/30 bg-brand/10 px-4 py-2 text-sm font-medium text-brand hover:bg-brand/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        onClick={(event) => {
          if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
          if (window.matchMedia("(min-width: 1024px)").matches) {
            event.preventDefault()
            setOpen(true)
          }
        }}>
        <ChartNoAxesCombined aria-hidden="true" className="h-4 w-4" />数据分析
      </Link>
      {open && <PartnerAnalyticsDialog onClose={close} />}
    </>
  )
}
