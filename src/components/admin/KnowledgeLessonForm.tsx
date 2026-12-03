"use client"

/**
 * 知识库文章编辑表单（新建与编辑共用）。
 */
import { useMemo, useState } from "react"
import {
  Form,
  Input,
  InputNumber,
  Select,
  Button,
  Card,
  Alert,
  Space,
  Typography,
  Row,
  Col,
  Collapse,
  Tag,
} from "antd"
import { EyeOutlined, FileAddOutlined } from "@ant-design/icons"
import { DB_CHANNELS } from "@/lib/knowledge-channels"
import { validateKnowledgeContent } from "@/lib/knowledge-content"

const { TextArea } = Input
const { Text, Paragraph } = Typography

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
  const [showPreview, setShowPreview] = useState<boolean>(Boolean(initial))

  const watchedContent = Form.useWatch("content", form)

  const channelOptions = useMemo(
    () => DB_CHANNELS.map((c) => ({ label: `${c.name}（${c.key}）`, value: c.key })),
    [],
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
    // 新建页不把示例假正文塞进表单初始值，避免误提交模板假数据
    content: initial?.content ?? "",
  }

  const previewState = useMemo(() => {
    const rawText = (watchedContent ?? "").trim()
    if (!rawText) {
      return { status: "empty" as const }
    }
    try {
      const parsedRaw = JSON.parse(rawText)
      const validated = validateKnowledgeContent(parsedRaw)
      if (!validated.ok) {
        return { status: "error" as const, message: validated.error }
      }
      return { status: "ok" as const, sections: validated.sections }
    } catch (err) {
      return {
        status: "error" as const,
        message: `JSON 语法错误：${err instanceof Error ? err.message : "解析失败"}`,
      }
    }
  }, [watchedContent])

  function handleFillTemplate() {
    form.setFieldValue("content", CONTENT_PLACEHOLDER)
    setContentError(null)
    setShowPreview(true)
  }

  async function handleFinish(values: KnowledgeLessonFormValues) {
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
      onValuesChange={(changed) => {
        if ("content" in changed && contentError) {
          setContentError(null)
        }
      }}
      disabled={submitting}
    >
      <Card size="small" title="基本信息" style={{ marginBottom: 16 }}>
        <Row gutter={16}>
          <Col xs={24} md={12}>
            <Form.Item
              name="channelKey"
              label="频道"
              rules={[{ required: true, message: "请选择频道" }]}
              extra="音标与 16 时态沿用既有页面，不在知识库文章表里维护"
            >
              <Select options={channelOptions} />
            </Form.Item>
          </Col>
          <Col xs={24} md={12}>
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
          </Col>
        </Row>

        <Form.Item
          name="title"
          label="标题"
          rules={[{ required: true, message: "请填写标题" }]}
        >
          <Input maxLength={255} showCount placeholder="请填写文章标题" />
        </Form.Item>

        <Form.Item name="summary" label="摘要" extra="频道页列表上的一句话简介，可留空">
          <TextArea rows={2} maxLength={500} showCount />
        </Form.Item>

        <Row gutter={16}>
          <Col xs={24} md={10}>
            <Form.Item name="tags" label="标签" extra="逗号分隔，最多 12 个">
              <Input placeholder="现在完成时, 助动词" />
            </Form.Item>
          </Col>
          <Col xs={12} sm={8} md={4}>
            <Form.Item
              name="minutes"
              label="阅读分钟"
              rules={[{ required: true, message: "请填写阅读分钟" }]}
            >
              <InputNumber min={1} max={120} style={{ width: "100%" }} />
            </Form.Item>
          </Col>
          <Col xs={12} sm={8} md={4}>
            <Form.Item name="sortOrder" label="排序" extra="越小越前">
              <InputNumber style={{ width: "100%" }} />
            </Form.Item>
          </Col>
          <Col xs={24} sm={8} md={6}>
            <Form.Item
              name="status"
              label="状态"
              rules={[{ required: true, message: "请选择状态" }]}
            >
              <Select
                options={[
                  { label: "草稿（不对外）", value: "draft" },
                  { label: "已发布", value: "published" },
                ]}
              />
            </Form.Item>
          </Col>
        </Row>
      </Card>

      <Card
        size="small"
        title="正文（JSON）"
        style={{ marginBottom: 16 }}
        extra={
          <Space wrap size={8}>
            <Text type="secondary" style={{ fontSize: 12 }}>
              每节至少要有 paragraphs / example / tip 之一
            </Text>
            <Button
              size="small"
              icon={<FileAddOutlined />}
              onClick={handleFillTemplate}
            >
              填入示例模板
            </Button>
            <Button
              size="small"
              icon={<EyeOutlined />}
              type={showPreview ? "primary" : "default"}
              ghost={showPreview}
              onClick={() => setShowPreview((prev) => !prev)}
            >
              实时结构预览
            </Button>
          </Space>
        }
      >
        {contentError && (
          <Alert type="error" showIcon message={contentError} style={{ marginBottom: 12 }} />
        )}
        <Form.Item
          name="content"
          rules={[{ required: true, message: "请填写正文 JSON" }]}
          style={{ marginBottom: 0 }}
        >
          <TextArea
            rows={16}
            placeholder={CONTENT_PLACEHOLDER}
            onChange={() => {
              if (contentError) setContentError(null)
            }}
            style={{
              fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
              fontSize: 12,
            }}
          />
        </Form.Item>
      </Card>

      {showPreview && (
        <Collapse
          defaultActiveKey={["preview"]}
          style={{ marginBottom: 16 }}
          items={[
            {
              key: "preview",
              label: (
                <Space>
                  <Text strong>实时结构预览</Text>
                  {previewState.status === "ok" && (
                    <Tag color="green">共 {previewState.sections.length} 小节 · 结构合法</Tag>
                  )}
                  {previewState.status === "error" && <Tag color="red">待修正</Tag>}
                </Space>
              ),
              children:
                previewState.status === "empty" ? (
                  <Text type="secondary">在上方输入 JSON 正文或点击「填入示例模板」即可实时预览</Text>
                ) : previewState.status === "error" ? (
                  <Alert type="warning" showIcon message={previewState.message} />
                ) : (
                  <Space direction="vertical" size={12} style={{ width: "100%" }}>
                    {previewState.sections.map((sec, idx) => (
                      <Card
                        key={idx}
                        size="small"
                        type="inner"
                        title={`${idx + 1}. ${sec.heading}`}
                      >
                        {sec.paragraphs?.map((p, pi) => (
                          <Paragraph key={pi} style={{ marginBottom: 8 }}>
                            {p}
                          </Paragraph>
                        ))}
                        {sec.example && (
                          <div
                            style={{
                              padding: "8px 12px",
                              background: "rgba(99, 102, 241, 0.06)",
                              borderRadius: 6,
                              marginBottom: sec.tip ? 8 : 0,
                            }}
                          >
                            <div style={{ fontWeight: 500 }}>{sec.example.en}</div>
                            <div style={{ fontSize: 12, color: "#64748b", marginTop: 2 }}>
                              {sec.example.zh}
                            </div>
                          </div>
                        )}
                        {sec.tip && (
                          <Alert type="info" showIcon message={`小贴士：${sec.tip}`} />
                        )}
                      </Card>
                    ))}
                  </Space>
                ),
            },
          ]}
        />
      )}

      <Space style={{ marginTop: 8 }}>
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
