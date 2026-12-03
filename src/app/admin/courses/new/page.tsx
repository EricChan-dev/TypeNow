"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import {
  App,
  Form,
  Input,
  Select,
  Switch,
  Button,
  Upload,
  Image,
  Card,
  Row,
  Col,
} from "antd"
import { InboxOutlined, ArrowLeftOutlined } from "@ant-design/icons"
import { COURSE_CATEGORIES } from "@/types/course"
import { VERSION_OPTIONS, EDITION_KEYS, editionLabel } from "@/lib/textbook-taxonomy"
import type { UploadFile } from "antd"

const { TextArea } = Input
const { Dragger } = Upload

interface CourseNewValues {
  title: string
  description?: string
  coverUrl?: string
  categoryKey?: string
  subCategoryKey?: string
  textbookVersion?: string
  editionTag?: string
  contentType?: "text" | "video"
  sourceName?: string
  isPublished?: boolean
}

export default function CourseNew() {
  const router = useRouter()
  const { message } = App.useApp()
  const [form] = Form.useForm<CourseNewValues>()
  const [loading, setLoading] = useState(false)
  const [coverUrl, setCoverUrl] = useState<string | null>(null)
  const [uploading, setUploading] = useState(false)
  const [categoryKey, setCategoryKey] = useState<string | null>(null)

  const mainCategories = COURSE_CATEGORIES.filter((c) => c.key !== "all")
  const subCategories = mainCategories.find((c) => c.key === categoryKey)?.subCategories ?? []

  async function handleImageUpload(file: File) {
    if (file.size > 1 * 1024 * 1024) {
      message.error("图片不能超过 1MB")
      return false
    }
    setUploading(true)
    try {
      const fd = new FormData()
      fd.append("file", file)
      const res = await fetch("/api/admin/upload/image", { method: "POST", body: fd })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error)
      setCoverUrl(json.url)
      form.setFieldValue("coverUrl", json.url)
      message.success("封面上传成功")
    } catch (err) {
      message.error(err instanceof Error ? err.message : "上传失败")
    } finally {
      setUploading(false)
    }
    return false
  }

  async function handleSubmit(values: CourseNewValues) {
    setLoading(true)
    try {
      const res = await fetch("/api/admin/courses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: values.title.trim(),
          description: values.description?.trim() || null,
          coverUrl: coverUrl || values.coverUrl || null,
          categoryKey: values.categoryKey || null,
          subCategoryKey: values.subCategoryKey || null,
          textbookVersion: values.textbookVersion || null,
          editionTag: values.editionTag || null,
          contentType: values.contentType || "text",
          sourceName: values.sourceName?.trim() || "官方",
          isPublished: values.isPublished ? 1 : 0,
        }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error)
      message.success("课程创建成功")
      router.push(`/admin/courses/${json.data.id}`)
    } catch (err) {
      message.error(err instanceof Error ? err.message : "创建失败")
    } finally {
      setLoading(false)
    }
  }

  return (
    <div style={{ padding: 24, maxWidth: 820 }}>
      <Button
        icon={<ArrowLeftOutlined />}
        type="link"
        onClick={() => router.push("/admin/courses")}
        style={{ marginBottom: 16, paddingLeft: 0 }}
      >
        返回课程列表
      </Button>

      <Card title="新建课程">
        <Form
          form={form}
          layout="vertical"
          onFinish={handleSubmit}
          initialValues={{ sourceName: "官方", contentType: "text", isPublished: false }}
        >
          <Form.Item
            name="title"
            label="课程标题"
            rules={[{ required: true, message: "请输入课程标题" }]}
          >
            <Input placeholder="请输入课程标题" />
          </Form.Item>

          <Form.Item
            name="description"
            label="课程简介"
            rules={[{ required: true, message: "请输入课程简介" }]}
          >
            <TextArea rows={3} placeholder="请输入课程简介" />
          </Form.Item>

          <Form.Item label="封面图片（建议 16:9，最大 1MB）" required>
            <Row gutter={16}>
              <Col flex="auto">
                <Dragger
                  accept="image/jpeg,image/png,image/webp,image/gif"
                  beforeUpload={handleImageUpload}
                  fileList={[] as UploadFile[]}
                  showUploadList={false}
                  disabled={uploading}
                >
                  <p className="ant-upload-drag-icon">
                    <InboxOutlined />
                  </p>
                  <p className="ant-upload-text">点击或拖拽上传封面图片</p>
                  <p className="ant-upload-hint">JPEG / PNG / WebP / GIF，最大 1MB</p>
                </Dragger>
              </Col>
              {coverUrl && (
                <Col>
                  <Image
                    src={coverUrl}
                    width={160}
                    height={90}
                    style={{ objectFit: "cover", borderRadius: 4 }}
                    preview={false}
                    alt="封面预览"
                  />
                </Col>
              )}
            </Row>
          </Form.Item>
          <Form.Item
            name="coverUrl"
            rules={[{ required: true, message: "请上传封面图片" }]}
            style={{ display: "none" }}
          >
            <Input />
          </Form.Item>

          <Row gutter={16}>
            <Col xs={24} sm={12}>
              <Form.Item
                name="categoryKey"
                label="主分类"
                rules={[{ required: true, message: "请选择主分类" }]}
              >
                <Select
                  placeholder="选择主分类"
                  allowClear
                  options={mainCategories.map((c) => ({ label: c.label, value: c.key }))}
                  onChange={(v) => {
                    setCategoryKey(v ?? null)
                    form.setFieldValue("subCategoryKey", undefined)
                  }}
                />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12}>
              <Form.Item name="subCategoryKey" label="子分类">
                <Select
                  placeholder="选择子分类"
                  allowClear
                  disabled={!categoryKey || subCategories.length === 0}
                  options={subCategories.map((c) => ({ label: c.label, value: c.key }))}
                />
              </Form.Item>
            </Col>
          </Row>

          <Row gutter={16}>
            <Col xs={24} sm={8}>
              <Form.Item name="contentType" label="课型">
                <Select
                  options={[
                    { label: "文本句子课（text）", value: "text" },
                    { label: "视频跟练课（video）", value: "video" },
                  ]}
                />
              </Form.Item>
            </Col>
            <Col xs={24} sm={8}>
              <Form.Item name="textbookVersion" label="教材版本">
                <Select
                  allowClear
                  showSearch
                  optionFilterProp="label"
                  placeholder="选择教材版本（可选）"
                  options={VERSION_OPTIONS.map((v) => ({ label: v.label, value: v.key }))}
                />
              </Form.Item>
            </Col>
            <Col xs={24} sm={8}>
              <Form.Item name="editionTag" label="年份标签">
                <Select
                  allowClear
                  placeholder="选择年份标签（可选）"
                  options={EDITION_KEYS.map((k) => ({ label: editionLabel(k), value: k }))}
                />
              </Form.Item>
            </Col>
          </Row>

          <Row gutter={16}>
            <Col xs={24} sm={12}>
              <Form.Item name="sourceName" label="来源名称">
                <Input placeholder="官方" />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12}>
              <Form.Item name="isPublished" label="发布状态" valuePropName="checked">
                <Switch checkedChildren="立即启用" unCheckedChildren="暂不启用" />
              </Form.Item>
            </Col>
          </Row>

          <Form.Item>
            <Button type="primary" htmlType="submit" loading={loading} size="large">
              创建课程
            </Button>
          </Form.Item>
        </Form>
      </Card>
    </div>
  )
}
