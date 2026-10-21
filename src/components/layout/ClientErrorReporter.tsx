"use client"

import { useEffect } from "react"
import { installGlobalErrorReporting } from "@/lib/client-error-reporter"

/** 根布局挂载的全局错误上报（见 src/lib/client-error-reporter.ts）。 */
export function ClientErrorReporter() {
  useEffect(() => {
    installGlobalErrorReporting()
  }, [])
  return null
}
