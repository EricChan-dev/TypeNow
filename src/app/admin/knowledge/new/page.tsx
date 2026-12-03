"use client"

import { Suspense, useState } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { App, Card, Spin, Typography } from "antd"
import { ArrowLeftOutlined } from "@ant-design/icons"
import Link from "next/link"
import {
  KnowledgeLessonForm,
  type KnowledgeLessonFormValues,
} from "@/components/admin/KnowledgeLessonForm"

const { Title } = Typography

function resolveSafeReturnTo(raw: string | null): string {
  if (raw && raw.startsWith("/admin/knowledge")) return raw
  return "/admin/knowledge"
}

function KnowledgeLessonNewContent() {
  const { message } = App.useApp()
  const router = useRouter()
  const searchParams = useSearchParams()
  const backHref = resolveSafeReturnTo(searchParams.get("returnTo"))
  const [submitting, setSubmitting] = useState(false)

  async function handleSubmit(values: KnowledgeLessonFormValues) {
    setSubmitting(true)
    try {
      const res = await fetch("/api/admin/knowledge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...values,
          content: JSON.parse(values.content),
        }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) {
        message.error(json?.message ?? json?.error ?? "创建失败")
        return
      }
      message.success("已创建")
      router.push(backHref)
    } catch {
      message.error("创建失败")
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div>
      <div style={{ marginBottom: 16 }}>
        <Link href={backHref} style={{ fontSize: 13 }}>
          <ArrowLeftOutlined /> 返回知识库列表
        </Link>
      </div>
      <Title level={4} style={{ marginTop: 0 }}>
        新建知识库文章
      </Title>
      <Card>
        <KnowledgeLessonForm
          submitting={submitting}
          submitLabel="创建"
          onSubmit={handleSubmit}
          onCancel={() => router.push(backHref)}
        />
      </Card>
    </div>
  )
}

export default function KnowledgeLessonNewPage() {
  return (
    <Suspense
      fallback={
        <div style={{ display: "grid", placeItems: "center", padding: 64 }}>
          <Spin />
        </div>
      }
    >
      <KnowledgeLessonNewContent />
    </Suspense>
  )
}
