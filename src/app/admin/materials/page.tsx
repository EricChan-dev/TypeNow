"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import {
  App,
  Upload,
  Button,
  Select,
  Table,
  Tag,
  Steps,
  Card,
  Space,
  Typography,
  Row,
  Col,
  Spin,
} from "antd"
import {
  InboxOutlined,
  SendOutlined,
  SaveOutlined,
  ArrowLeftOutlined,
  DeleteOutlined,
} from "@ant-design/icons"
import type { UploadFile } from "antd"
import { useAdminMobile } from "@/lib/hooks/useAdminMobile"

const { Dragger } = Upload
const { Title, Text } = Typography

interface CourseOption {
  id: string
  title: string
}

interface LessonOption {
  id: string
  title: string
  sortOrder: number
}

interface SentencePreview {
  _rowId: string
  english: string
  chinese: string
  difficulty: number
  words: Array<{
    english: string
    chinese: string
    phonetic: string | { uk: string; us: string } | null
    pos: string
  }>
  chunks: Array<{ order: number; text: string; chinese: string }>
}

export default function MaterialsPage() {
  const { message } = App.useApp()
  const isMobile = useAdminMobile()

  const [step, setStep] = useState(0)
  const [courseId, setCourseId] = useState<string>("")
  const [lessonId, setLessonId] = useState<string>("")
  const [courses, setCourses] = useState<CourseOption[]>([])
  const [coursesLoading, setCoursesLoading] = useState(false)
  const [lessons, setLessons] = useState<LessonOption[]>([])
  const [lessonsLoading, setLessonsLoading] = useState(false)

  const [fileList, setFileList] = useState<UploadFile[]>([])
  const [importId, setImportId] = useState<string | null>(null)
  const [sentences, setSentences] = useState<SentencePreview[]>([])
  const [selectedRowKeys, setSelectedRowKeys] = useState<React.Key[]>([])
  const [loading, setLoading] = useState(false)

  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const fetchCourses = useCallback(async (keyword = "") => {
    setCoursesLoading(true)
    try {
      const qs = new URLSearchParams({ pageSize: "200" })
      if (keyword.trim()) qs.set("q", keyword.trim())
      const res = await fetch(`/api/admin/courses?${qs.toString()}`)
      if (!res.ok) return
      const json = (await res.json()) as { data?: CourseOption[] }
      setCourses(json.data ?? [])
    } catch {
      // 静默容错
    } finally {
      setCoursesLoading(false)
    }
  }, [])

  useEffect(() => {
    void fetchCourses()
    return () => {
      if (searchTimer.current) clearTimeout(searchTimer.current)
    }
  }, [fetchCourses])

  const handleSearchCourses = useCallback(
    (kw: string) => {
      if (searchTimer.current) clearTimeout(searchTimer.current)
      searchTimer.current = setTimeout(() => {
        void fetchCourses(kw)
      }, 300)
    },
    [fetchCourses],
  )

  useEffect(() => {
    if (!courseId) {
      setLessons([])
      setLessonId("")
      return
    }
    let cancelled = false
    setLessonsLoading(true)
    fetch(`/api/admin/lessons?courseId=${encodeURIComponent(courseId)}&pageSize=100`)
      .then((r) => (r.ok ? r.json() : null))
      .then((json: { data?: LessonOption[] } | null) => {
        if (!cancelled) {
          setLessons(json?.data ?? [])
        }
      })
      .catch(() => {
        if (!cancelled) setLessons([])
      })
      .finally(() => {
        if (!cancelled) setLessonsLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [courseId])

  async function handleUpload() {
    const file = fileList[0]?.originFileObj
    if (!file) {
      message.error("请选择文件")
      return
    }

    setLoading(true)
    try {
      const form = new FormData()
      form.append("file", file)
      if (lessonId) form.append("lessonId", lessonId)

      const res = await fetch("/api/admin/materials/upload", { method: "POST", body: form })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error)

      setImportId(json.data.id)
      setStep(1)
      message.success("文件上传成功")
    } catch (err) {
      message.error(err instanceof Error ? err.message : "上传失败")
    } finally {
      setLoading(false)
    }
  }

  async function handleAnalyze() {
    if (!importId) return
    setLoading(true)
    try {
      const res = await fetch("/api/admin/materials/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ importId }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error)

      const rawList = Array.isArray(json.data) ? json.data : []
      const rows: SentencePreview[] = rawList.map(
        (item: Omit<SentencePreview, "_rowId">, idx: number) => ({
          ...item,
          _rowId: `preview_${idx}`,
        }),
      )
      setSentences(rows)
      setSelectedRowKeys(rows.map((r) => r._rowId))
      setStep(2)
      message.success(`AI 解析完成，共 ${rows.length} 条句子`)
    } catch (err) {
      message.error(err instanceof Error ? err.message : "AI 分析失败")
    } finally {
      setLoading(false)
    }
  }

  function removePreviewRow(rowId: string) {
    setSentences((prev) => prev.filter((s) => s._rowId !== rowId))
    setSelectedRowKeys((prev) => prev.filter((k) => k !== rowId))
  }

  async function handleSave() {
    const selectedSet = new Set(selectedRowKeys)
    const toSave = sentences
      .filter((s) => selectedSet.has(s._rowId))
      .map(({ _rowId: _unused, ...rest }) => rest)

    if (toSave.length === 0) {
      message.warning("请至少勾选一条要保存的句子")
      return
    }

    setLoading(true)
    try {
      const res = await fetch("/api/admin/materials/save", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lessonId: lessonId || undefined, sentences: toSave }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error)

      message.success(`已保存 ${json.data.savedCount} 条句子`)
      setStep(0)
      setFileList([])
      setImportId(null)
      setSentences([])
      setSelectedRowKeys([])
    } catch (err) {
      message.error(err instanceof Error ? err.message : "保存失败")
    } finally {
      setLoading(false)
    }
  }

  const columns = [
    { dataIndex: "english", title: "英文", ellipsis: true, width: "30%" },
    { dataIndex: "chinese", title: "中文", ellipsis: true, width: "25%" },
    {
      dataIndex: "difficulty",
      title: "难度",
      width: 70,
      render: (d: number) => (
        <Tag color={d === 1 ? "green" : d === 2 ? "gold" : "red"}>
          {d === 1 ? "简单" : d === 2 ? "中等" : "较难"}
        </Tag>
      ),
    },
    {
      dataIndex: "chunks",
      title: "断句数",
      width: 80,
      render: (chunks: SentencePreview["chunks"]) => chunks?.length ?? 0,
    },
    {
      dataIndex: "words",
      title: "词汇数",
      width: 80,
      render: (words: SentencePreview["words"]) => words?.length ?? 0,
    },
    {
      title: "操作",
      width: 80,
      fixed: isMobile ? undefined : ("right" as const),
      render: (_: unknown, record: SentencePreview) => (
        <Button
          size="small"
          type="text"
          danger
          icon={<DeleteOutlined />}
          onClick={() => removePreviewRow(record._rowId)}
        >
          移除
        </Button>
      ),
    },
  ]

  return (
    <div style={{ padding: 24 }}>
      <Title level={3}>教材导入</Title>

      <Steps
        current={step}
        style={{ marginBottom: 32 }}
        items={[
          { title: "上传文件" },
          { title: "AI 解析" },
          { title: "确认保存" },
        ]}
      />

      {step === 0 && (
        <Card>
          <Space direction="vertical" style={{ width: "100%" }} size="large">
            <div>
              <Text strong>关联课程与课时（可选，留空则导入全库公共句池）</Text>
              <Row gutter={[12, 12]} style={{ marginTop: 8 }}>
                <Col xs={24} md={12}>
                  <Select
                    showSearch
                    allowClear
                    style={{ width: "100%" }}
                    placeholder="第一步：选择课程（可输入标题搜索）"
                    value={courseId || undefined}
                    filterOption={(input, option) =>
                      String(option?.label ?? "")
                        .toLowerCase()
                        .includes(input.toLowerCase())
                    }
                    onSearch={handleSearchCourses}
                    notFoundContent={coursesLoading ? <Spin size="small" /> : "无匹配课程"}
                    onChange={(v) => {
                      setCourseId(v ?? "")
                      setLessonId("")
                    }}
                    options={courses.map((c) => ({
                      value: c.id,
                      label: c.title || "(无标题课程)",
                    }))}
                  />
                </Col>
                <Col xs={24} md={12}>
                  <Select
                    showSearch
                    allowClear
                    style={{ width: "100%" }}
                    placeholder={courseId ? "第二步：选择目标课时" : "请先选择左侧课程"}
                    disabled={!courseId}
                    loading={lessonsLoading}
                    value={lessonId || undefined}
                    optionFilterProp="label"
                    onChange={(v) => setLessonId(v ?? "")}
                    options={lessons.map((l) => ({
                      value: l.id,
                      label: `${(l.sortOrder ?? 0) + 1}. ${l.title || "(无标题课时)"}`,
                    }))}
                  />
                </Col>
              </Row>
            </div>
            <Dragger
              fileList={fileList}
              beforeUpload={() => false}
              onChange={({ fileList: fl }) => setFileList(fl.slice(-1))}
              accept=".pdf,.docx,.doc,.txt"
              maxCount={1}
            >
              <p className="ant-upload-drag-icon">
                <InboxOutlined />
              </p>
              <p className="ant-upload-text">点击或拖拽上传 PDF / Word / TXT 文件</p>
              <p className="ant-upload-hint">支持 .pdf、.docx、.doc、.txt，单个文件最大 10MB</p>
            </Dragger>
            <Button
              type="primary"
              icon={<SendOutlined />}
              onClick={handleUpload}
              loading={loading}
              disabled={fileList.length === 0}
            >
              上传文件
            </Button>
          </Space>
        </Card>
      )}

      {step === 1 && (
        <Card>
          <Space direction="vertical" size="large">
            <Text>
              文件「{fileList[0]?.name ?? ""}」已上传，点击下方按钮开始 AI 解析句子（可能需要 30–60 秒）
            </Text>
            <Space>
              <Button
                icon={<ArrowLeftOutlined />}
                disabled={loading}
                onClick={() => {
                  setStep(0)
                  setImportId(null)
                }}
              >
                重新选择文件
              </Button>
              <Button type="primary" onClick={handleAnalyze} loading={loading}>
                开始 AI 解析
              </Button>
            </Space>
          </Space>
        </Card>
      )}

      {step === 2 && (
        <Card
          title={`预览句子（已选 ${selectedRowKeys.length} / 共 ${sentences.length} 条）`}
          extra={
            <Space>
              <Button
                icon={<ArrowLeftOutlined />}
                disabled={loading}
                onClick={() => setStep(1)}
              >
                上一步
              </Button>
              <Button
                type="primary"
                icon={<SaveOutlined />}
                onClick={handleSave}
                loading={loading}
                disabled={selectedRowKeys.length === 0}
              >
                确认保存（{selectedRowKeys.length} 条）
              </Button>
            </Space>
          }
        >
          <Table<SentencePreview>
            dataSource={sentences}
            columns={columns}
            rowKey="_rowId"
            rowSelection={{
              selectedRowKeys,
              onChange: (keys) => setSelectedRowKeys(keys),
            }}
            pagination={{ pageSize: 20 }}
            size="small"
            expandable={{
              expandedRowRender: (record) => (
                <div style={{ padding: "8px 0" }}>
                  <Text strong>断句预览：</Text>
                  <Space wrap style={{ marginTop: 8 }}>
                    {record.chunks?.map((c) => (
                      <Tag key={c.order} color="blue">
                        {c.order}. {c.text}（{c.chinese}）
                      </Tag>
                    ))}
                  </Space>
                </div>
              ),
            }}
            scroll={{ x: "max-content" }}
          />
        </Card>
      )}
    </div>
  )
}
