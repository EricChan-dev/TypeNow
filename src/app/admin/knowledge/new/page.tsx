"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { Card, Typography, message } from "antd"
import { ArrowLeftOutlined } from "@ant-design/icons"
import Link from "next/link"
import {
  KnowledgeLessonForm,
  type KnowledgeLessonFormValues,
} from "@/components/admin/KnowledgeLessonForm"

const { Title } = Typography

export default function KnowledgeLessonNewPage() {
  const router = useRouter()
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
      router.push("/admin/knowledge")
    } catch {
      message.error("创建失败")
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div>
      <div style={{ marginBottom: 16 }}>
        <Link href="/admin/knowledge" style={{ fontSize: 13 }}>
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
          onCancel={() => router.push("/admin/knowledge")}
        />
      </Card>
    </div>
  )
}
