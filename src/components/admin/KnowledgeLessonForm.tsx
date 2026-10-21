"use client"

/**
 * 知识库文章编辑表单（新建与编辑共用）。
 *
 * 关键决定：正文用 JSON 文本框 + 提交前本地跑 validateKnowledgeContent，
 * 而不是做结构化编辑器。理由：知识库内容主要由 AI 批量生成、人工只做
 * 「看一眼改两处」的轻编辑，做一套章节编辑器成本远大于收益；而校验器
 * 与服务端**同一份**，所以本地能过、服务端必然也能过，不会出现
 * 「前端放行、后端 422」的来回。
 */
import { useMemo, useState } from "react"
import { Form, Input, InputNumber, Select, Button, Card, Alert, Space, Typography } from "antd"
import { DB_CHANNELS } from "@/lib/knowledge-channels"
import { validateKnowledgeContent } from "@/lib/knowledge-content"

const { TextArea } = Input
const { Text } = Typography

export interface KnowledgeLessonFormValues {
  channelKey: string
  slug: string
  title: string
  summary?: string
  tags?: string
  minutes: number
  sortOrder: number
  status: "draft" | "published"
  content: string
}

export interface KnowledgeLessonInitial {
  channelKey: string
  slug: string
  title: string
  summary: string | null
  tags: string[] | null
  minutes: number
  sortOrder: number
  status: "draft" | "published"
  content: string
}

const CONTENT_PLACEHOLDER = `[
  {
    "heading": "小标题",
    "paragraphs": ["中文讲解第一段", "第二段"],
    "example": { "en": "English example.", "zh": "例句翻译。" },
    "tip": "小贴士（可省略）"
  }
]`

export function KnowledgeLessonForm({
  initial,
  submitting,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  initial?: KnowledgeLessonInitial
  submitting: boolean
  submitLabel: string
  onSubmit: (values: KnowledgeLessonFormValues) => void | Promise<void>
  onCancel: () => void
}) {
  const [form] = Form.useForm<KnowledgeLessonFormValues>()
  const [contentError, setContentError] = useState<string | null>(null)

  const channelOptions = useMemo(
    () => DB_CHANNELS.map((c) => ({ label: `${c.name}（${c.key}）`, value: c.key })),
    []
  )

  const initialValues: KnowledgeLessonFormValues = {
    channelKey: initial?.channelKey ?? DB_CHANNELS[0]?.key ?? "grammar",
    slug: initial?.slug ?? "",
    title: initial?.title ?? "",
    summary: initial?.summary ?? "",
    tags: initial?.tags?.join(", ") ?? "",
    minutes: initial?.minutes ?? 5,
    sortOrder: initial?.sortOrder ?? 0,
    status: initial?.status ?? "draft",
    content: initial?.content ?? CONTENT_PLACEHOLDER,
  }

  async function handleFinish(values: KnowledgeLessonFormValues) {
    // 正文是 JSON 文本：先 parse 再校验，两步的错误都要挡住提交
    let parsedRaw: unknown
    try {
      parsedRaw = JSON.parse(values.content)
    } catch (err) {
      setContentError(`正文不是合法 JSON：${err instanceof Error ? err.message : "解析失败"}`)
      return
    }
    const parsed = validateKnowledgeContent(parsedRaw)
    if (!parsed.ok) {
      setContentError(parsed.error)
      return
    }
    setContentError(null)
    await onSubmit(values)
  }

  return (
    <Form
      form={form}
      layout="vertical"
      initialValues={initialValues}
      onFinish={handleFinish}
      disabled={submitting}
    >
      <Card size="small" title="基本信息" style={{ marginBottom: 16 }}>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
          <Form.Item
            name="channelKey"
            label="频道"
            rules={[{ required: true, message: "请选择频道" }]}
            extra="音标与 16 时态沿用既有页面，不在知识库文章表里维护"
          >
            <Select options={channelOptions} />
          </Form.Item>
          <Form.Item
            name="slug"
            label="slug"
            rules={[
              { required: true, message: "请填写 slug" },
              { pattern: /^[a-z0-9-]+$/, message: "只能用小写字母、数字、连字符" },
            ]}
            extra="频道内唯一，构成公开地址 /home/knowledge/<频道>/<slug>，定下后尽量别改"
          >
            <Input placeholder="present-perfect-basics" />
          </Form.Item>
        </div>

        <Form.Item name="title" label="标题" rules={[{ required: true, message: "请填写标题" }]}>
          <Input maxLength={255} showCount />
        </Form.Item>

        <Form.Item name="summary" label="摘要" extra="频道页列表上的一句话简介，可留空">
          <TextArea rows={2} maxLength={500} showCount />
        </Form.Item>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 120px 120px 160px", gap: 16 }}>
          <Form.Item name="tags" label="标签" extra="逗号分隔，最多 12 个">
            <Input placeholder="现在完成时, 助动词" />
          </Form.Item>
          <Form.Item name="minutes" label="阅读分钟" rules={[{ required: true }]}>
            <InputNumber min={1} max={120} style={{ width: "100%" }} />
          </Form.Item>
          <Form.Item name="sortOrder" label="排序" extra="越小越前">
            <InputNumber style={{ width: "100%" }} />
          </Form.Item>
          <Form.Item name="status" label="状态" rules={[{ required: true }]}>
            <Select
              options={[
                { label: "草稿（不对外）", value: "draft" },
                { label: "已发布", value: "published" },
              ]}
            />
          </Form.Item>
        </div>
      </Card>

      <Card
        size="small"
        title="正文（JSON）"
        extra={
          <Text type="secondary" style={{ fontSize: 12 }}>
            每节至少要有 paragraphs / example / tip 之一
          </Text>
        }
      >
        {contentError && (
          <Alert type="error" showIcon message={contentError} style={{ marginBottom: 12 }} />
        )}
        <Form.Item
          name="content"
          rules={[{ required: true, message: "请填写正文" }]}
          style={{ marginBottom: 0 }}
        >
          <TextArea rows={18} style={{ fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", fontSize: 12 }} />
        </Form.Item>
      </Card>

      <Space style={{ marginTop: 16 }}>
        <Button type="primary" htmlType="submit" loading={submitting}>
          {submitLabel}
        </Button>
        <Button onClick={onCancel} disabled={submitting}>
          取消
        </Button>
      </Space>
    </Form>
  )
}
