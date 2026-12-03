"use client"

import { Suspense, useEffect, useState } from "react"
import { useRouter, useParams, useSearchParams } from "next/navigation"
import { App, Card, Typography, Spin, Alert } from "antd"
import { ArrowLeftOutlined } from "@ant-design/icons"
import Link from "next/link"
import {
  KnowledgeLessonForm,
  type KnowledgeLessonFormValues,
  type KnowledgeLessonInitial,
} from "@/components/admin/KnowledgeLessonForm"

const { Title, Text } = Typography

interface Row {
  id: string
  channelKey: string
  slug: string
  title: string
  summary: string | null
  tags: string[] | null
  minutes: number
  sortOrder: number
  status: "draft" | "published"
  model: string | null
  content: unknown
}

function resolveSafeReturnTo(raw: string | null): string {
  if (raw && raw.startsWith("/admin/knowledge")) return raw
  return "/admin/knowledge"
}

function KnowledgeLessonEditContent() {
  const { message } = App.useApp()
  const router = useRouter()
  const params = useParams<{ id: string }>()
  const searchParams = useSearchParams()
  const backHref = resolveSafeReturnTo(searchParams.get("returnTo"))

  const id = params?.id
  const [row, setRow] = useState<Row | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!id) return
    let cancelled = false
    fetch(`/api/admin/knowledge/${id}`)
      .then(async (res) => {
        const json = await res.json().catch(() => ({}))
        if (cancelled) return
        if (!res.ok) {
          setLoadError(json?.error ?? "加载失败")
          return
        }
        setRow(json.data as Row)
      })
      .catch(() => {
        if (!cancelled) setLoadError("加载失败")
      })
    return () => {
      cancelled = true
    }
  }, [id])

  async function handleSubmit(values: KnowledgeLessonFormValues) {
    setSubmitting(true)
    try {
      const res = await fetch(`/api/admin/knowledge/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...values,
          editSource: "form",
          content: JSON.parse(values.content),
        }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) {
        message.error(json?.message ?? json?.error ?? "保存失败")
        return
      }
      message.success("已保存")
      router.push(backHref)
    } catch {
      message.error("保存失败")
    } finally {
      setSubmitting(false)
    }
  }

  if (loadError) {
    return (
      <div>
        <Alert type="error" showIcon message={loadError} style={{ marginBottom: 16 }} />
        <Link href={backHref}>
          <ArrowLeftOutlined /> 返回知识库列表
        </Link>
      </div>
    )
  }

  if (!row) {
    return (
      <div style={{ display: "grid", placeItems: "center", padding: 64 }}>
        <Spin />
      </div>
    )
  }

  const initial: KnowledgeLessonInitial = {
    channelKey: row.channelKey,
    slug: row.slug,
    title: row.title,
    summary: row.summary,
    tags: row.tags,
    minutes: row.minutes,
    sortOrder: row.sortOrder,
    status: row.status,
    content: JSON.stringify(row.content, null, 2),
  }

  return (
    <div>
      <div style={{ marginBottom: 16 }}>
        <Link href={backHref} style={{ fontSize: 13 }}>
          <ArrowLeftOutlined /> 返回知识库列表
        </Link>
      </div>
      <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap" }}>
        <Title level={4} style={{ marginTop: 0 }}>
          编辑文章
        </Title>
        <Text type="secondary" style={{ fontSize: 12 }}>
          {row.model === "human" ? "人工维护" : `来源：${row.model ?? "-"}`} · 表单保存后 model 会记为 human
        </Text>
      </div>
      <Card>
        <KnowledgeLessonForm
          initial={initial}
          submitting={submitting}
          submitLabel="保存"
          onSubmit={handleSubmit}
          onCancel={() => router.push(backHref)}
        />
      </Card>
    </div>
  )
}

export default function KnowledgeLessonEditPage() {
  return (
    <Suspense
      fallback={
        <div style={{ display: "grid", placeItems: "center", padding: 64 }}>
          <Spin />
        </div>
      }
    >
      <KnowledgeLessonEditContent />
    </Suspense>
  )
}
