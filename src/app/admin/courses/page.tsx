"use client"

import { useEffect, useMemo, useState } from "react"
import { useRouter } from "next/navigation"
import { List, CreateButton, useTable } from "@refinedev/antd"
import {
  Table,
  Space,
  Switch,
  Button,
  Avatar,
  Tag,
  Modal,
  Form,
  Input,
  Select,
  Row,
  Col,
  Image,
  Upload,
  App,
} from "antd"
import { EyeOutlined, EditOutlined, PictureOutlined, InboxOutlined } from "@ant-design/icons"
import { COURSE_CATEGORIES } from "@/types/course"
import { VERSION_OPTIONS, EDITION_KEYS, editionLabel } from "@/lib/textbook-taxonomy"
import type { UploadFile } from "antd"
import DeleteRestoreButton from "@/components/admin/DeleteRestoreButton"
import DeletedViewToggle from "@/components/admin/DeletedViewToggle"
import { withFilter } from "@/lib/admin-drilldown"
import { useAdminMobile } from "@/lib/hooks/useAdminMobile"

const { Dragger } = Upload

interface CourseRow {
  id: string
  title: string
  description: string | null
  coverUrl: string | null
  source: "official" | "user"
  sourceName: string
  contentType?: "text" | "video"
  categoryKey: string | null
  subCategoryKey: string | null
  textbookVersion: string | null
  editionTag: string | null
  isPublished: number
  learnerCount: number
  lessonCount?: number
  /** 软删除时间；非空表示在回收站里 */
  deletedAt: string | null
}

const mainCategories = COURSE_CATEGORIES.filter((c) => c.key !== "all")

function getCategoryLabel(key: string | null) {
  if (!key) return "-"
  for (const cat of mainCategories) {
    if (cat.key === key) return cat.label
    for (const sub of cat.subCategories) {
      if (sub.key === key) return sub.label
    }
  }
  return key
}

export default function CoursesList() {
  const router = useRouter()
  const { message: msg } = App.useApp()
  const isMobile = useAdminMobile()

  const { tableProps, tableQuery, filters, setFilters } = useTable({
    pagination: { pageSize: 20 },
    syncWithLocation: true,
  })

  const filterValue = (field: string) => {
    const hit = (filters ?? []).find((f) => "field" in f && String(f.field) === field)
    return hit && "value" in hit && hit.value != null ? String(hit.value) : ""
  }

  const currentQ = useMemo(() => filterValue("q"), [filters])
  const currentCategory = useMemo(() => filterValue("categoryKey"), [filters])
  const currentPublished = useMemo(() => filterValue("isPublished"), [filters])
  const currentSource = useMemo(() => filterValue("source"), [filters])

  const [searchInput, setSearchInput] = useState(currentQ)
  useEffect(() => {
    setSearchInput(currentQ)
  }, [currentQ])

  const [editModal, setEditModal] = useState<{ open: boolean; course?: CourseRow }>({ open: false })
  const [editForm] = Form.useForm()
  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [coverDataUrl, setCoverDataUrl] = useState<string | null>(null)
  const [categoryKey, setCategoryKey] = useState<string | null>(null)

  const subCategories = mainCategories.find((c) => c.key === categoryKey)?.subCategories ?? []

  async function togglePublish(id: string, checked: boolean) {
    try {
      const res = await fetch(`/api/admin/courses/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isPublished: checked ? 1 : 0 }),
      })
      if (!res.ok) throw new Error("操作失败")
      msg.success(checked ? "已启用" : "已禁用")
      tableQuery.refetch()
    } catch {
      msg.error("操作失败")
    }
  }

  function openEditModal(course: CourseRow) {
    setCategoryKey(course.categoryKey)
    setCoverDataUrl(null)
    editForm.setFieldsValue({
      title: course.title,
      description: course.description,
      sourceName: course.sourceName,
      categoryKey: course.categoryKey ?? undefined,
      subCategoryKey: course.subCategoryKey ?? undefined,
      textbookVersion: course.textbookVersion ?? undefined,
      editionTag: course.editionTag ?? undefined,
      contentType: course.contentType ?? "text",
    })
    setEditModal({ open: true, course })
  }

  async function handleImageUpload(file: File) {
    if (file.size > 1 * 1024 * 1024) {
      msg.error("图片不能超过 1MB")
      return false
    }
    setUploading(true)
    try {
      const fd = new FormData()
      fd.append("file", file)
      const res = await fetch("/api/admin/upload/image", { method: "POST", body: fd })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error)
      setCoverDataUrl(json.url)
      editForm.setFieldValue("coverUrl", json.url)
    } catch (err) {
      msg.error(err instanceof Error ? err.message : "上传失败")
    } finally {
      setUploading(false)
    }
    return false
  }

  async function handleEditSave(values: Record<string, string>) {
    if (!editModal.course) return
    setSaving(true)
    try {
      const res = await fetch(`/api/admin/courses/${editModal.course.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: values.title,
          description: values.description || null,
          coverUrl: coverDataUrl ?? editModal.course.coverUrl ?? null,
          categoryKey: values.categoryKey || null,
          subCategoryKey: values.subCategoryKey || null,
          textbookVersion: values.textbookVersion || null,
          editionTag: values.editionTag || null,
          contentType: values.contentType || "text",
          sourceName: values.sourceName || "官方",
        }),
      })
      if (!res.ok) throw new Error("保存失败")
      msg.success("保存成功")
      setEditModal({ open: false })
      tableQuery.refetch()
    } catch (err) {
      msg.error(err instanceof Error ? err.message : "保存失败")
    } finally {
      setSaving(false)
    }
  }

  return (
    <List headerButtons={<CreateButton>新增课程</CreateButton>}>
      <div style={{ marginBottom: 16, display: "flex", gap: 12, flexWrap: "wrap" }}>
        <DeletedViewToggle filters={filters as never} setFilters={setFilters as never} />
        <Select
          allowClear
          placeholder="主分类"
          style={{ width: 140 }}
          value={currentCategory || undefined}
          onChange={(v) =>
            setFilters(withFilter(filters as never, "categoryKey", v ?? ""), "replace")
          }
          options={mainCategories.map((c) => ({ label: c.label, value: c.key }))}
        />
        <Select
          allowClear
          placeholder="发布状态"
          style={{ width: 130 }}
          value={currentPublished || undefined}
          onChange={(v) =>
            setFilters(withFilter(filters as never, "isPublished", v ?? ""), "replace")
          }
          options={[
            { label: "已启用", value: "1" },
            { label: "未启用", value: "0" },
          ]}
        />
        <Select
          allowClear
          placeholder="课程来源"
          style={{ width: 130 }}
          value={currentSource || undefined}
          onChange={(v) =>
            setFilters(withFilter(filters as never, "source", v ?? ""), "replace")
          }
          options={[
            { label: "官方", value: "official" },
            { label: "用户投稿", value: "user" },
          ]}
        />
        <Input.Search
          allowClear
          placeholder="搜索课程标题 / 简介 / 来源"
          style={{ width: 280 }}
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          onSearch={(value) =>
            setFilters(withFilter(filters as never, "q", value.trim()), "replace")
          }
        />
      </div>

      <Table
        {...tableProps}
        rowKey="id"
        onRow={(record) => ({
          onClick: () => router.push(`/admin/courses/${String(record.id)}`),
          style: { cursor: "pointer" },
        })}
        scroll={{ x: "max-content" }}
      >
        <Table.Column
          dataIndex="coverUrl"
          title="封面"
          width={64}
          render={(url: string | null) =>
            url ? (
              <img
                src={url}
                alt="封面"
                style={{
                  width: 48,
                  height: 27,
                  objectFit: "cover",
                  borderRadius: 3,
                  display: "block",
                }}
              />
            ) : (
              <Avatar
                shape="square"
                size={48}
                icon={<PictureOutlined />}
                style={{ background: "#6366f1" }}
              />
            )
          }
        />
        <Table.Column
          dataIndex="title"
          title="标题"
          ellipsis
          render={(v: string, r: CourseRow) =>
            r.deletedAt ? (
              <Space size={6}>
                <Tag color="red">已删除</Tag>
                <span style={{ textDecoration: "line-through", opacity: 0.6 }}>{v}</span>
              </Space>
            ) : (
              v
            )
          }
        />
        <Table.Column dataIndex="sourceName" title="来源" width={90} />
        <Table.Column
          dataIndex="categoryKey"
          title="分类"
          width={120}
          render={(v: string | null, record: CourseRow) =>
            record.subCategoryKey ? getCategoryLabel(record.subCategoryKey) : getCategoryLabel(v)
          }
        />
        <Table.Column
          dataIndex="lessonCount"
          title="课时数"
          width={90}
          render={(v: number | undefined) => {
            const count = Number(v ?? 0)
            return count === 0 ? <Tag color="warning">0 课时</Tag> : `${count} 节`
          }}
        />
        <Table.Column
          dataIndex="isPublished"
          title="启用"
          width={80}
          render={(v: number, record: { id: string }) => (
            <span onClick={(e) => e.stopPropagation()}>
              <Switch
                checked={!!v}
                size="small"
                onChange={(checked) => togglePublish(record.id, checked)}
              />
            </span>
          )}
        />
        <Table.Column dataIndex="learnerCount" title="学习人数" width={90} />
        <Table.Column
          title="操作"
          width={180}
          fixed={isMobile ? undefined : "right"}
          render={(_: unknown, record: CourseRow) => (
            <Space onClick={(e) => e.stopPropagation()}>
              <Button
                size="small"
                icon={<EyeOutlined />}
                onClick={() => router.push(`/admin/courses/${record.id}`)}
              >
                详情
              </Button>
              <Button size="small" icon={<EditOutlined />} onClick={() => openEditModal(record)}>
                编辑
              </Button>
              <DeleteRestoreButton
                basePath="/api/admin/courses"
                id={record.id}
                isDeleted={record.deletedAt != null}
                hasChildren
                onDone={() => tableQuery.refetch()}
              />
            </Space>
          )}
        />
      </Table>

      <Modal
        title="编辑课程信息"
        open={editModal.open}
        onCancel={() => setEditModal({ open: false })}
        footer={null}
        width={640}
        destroyOnHidden
      >
        <Form
          form={editForm}
          layout="vertical"
          onFinish={handleEditSave}
          style={{ marginTop: 16 }}
        >
          <Form.Item
            name="title"
            label="课程标题"
            rules={[{ required: true, message: "请输入课程标题" }]}
          >
            <Input />
          </Form.Item>
          <Form.Item name="description" label="课程简介">
            <Input.TextArea rows={3} />
          </Form.Item>
          <Form.Item label="封面图片（最大 1MB）">
            <Row gutter={12}>
              <Col flex="auto">
                <Dragger
                  accept="image/*"
                  beforeUpload={handleImageUpload}
                  fileList={[] as UploadFile[]}
                  showUploadList={false}
                  disabled={uploading}
                >
                  <p className="ant-upload-drag-icon">
                    <InboxOutlined />
                  </p>
                  <p className="ant-upload-text">点击或拖拽上传新封面</p>
                </Dragger>
              </Col>
              {(coverDataUrl || editModal.course?.coverUrl) && (
                <Col>
                  <Image
                    src={coverDataUrl ?? editModal.course?.coverUrl ?? ""}
                    width={120}
                    height={67}
                    style={{ objectFit: "cover", borderRadius: 4 }}
                    preview={false}
                    alt="封面预览"
                  />
                </Col>
              )}
            </Row>
          </Form.Item>
          <Row gutter={16}>
            <Col xs={24} sm={12}>
              <Form.Item name="categoryKey" label="主分类">
                <Select
                  allowClear
                  placeholder="选择主分类"
                  options={mainCategories.map((c) => ({ label: c.label, value: c.key }))}
                  onChange={(v) => {
                    setCategoryKey(v ?? null)
                    editForm.setFieldValue("subCategoryKey", undefined)
                  }}
                />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12}>
              <Form.Item name="subCategoryKey" label="子分类">
                <Select
                  allowClear
                  placeholder="选择子分类"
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
                    { label: "文本句子课", value: "text" },
                    { label: "视频跟练课", value: "video" },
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
                  placeholder="可选"
                  options={VERSION_OPTIONS.map((v) => ({ label: v.label, value: v.key }))}
                />
              </Form.Item>
            </Col>
            <Col xs={24} sm={8}>
              <Form.Item name="editionTag" label="年份标签">
                <Select
                  allowClear
                  placeholder="可选"
                  options={EDITION_KEYS.map((k) => ({ label: editionLabel(k), value: k }))}
                />
              </Form.Item>
            </Col>
          </Row>
          <Form.Item name="sourceName" label="来源名称">
            <Input placeholder="官方" />
          </Form.Item>
          <Form.Item style={{ marginBottom: 0, textAlign: "right" }}>
            <Space>
              <Button onClick={() => setEditModal({ open: false })}>取消</Button>
              <Button type="primary" htmlType="submit" loading={saving}>
                保存
              </Button>
            </Space>
          </Form.Item>
        </Form>
      </Modal>
    </List>
  )
}
