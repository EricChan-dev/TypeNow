"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { Create, useForm } from "@refinedev/antd"
import { Col, Form, Input, InputNumber, Row, Select, Spin } from "antd"

interface CourseOption {
  id: string
  title: string | null
}

interface LessonOption {
  id: string
  title: string | null
  sortOrder: number
}

export default function SentenceCreate() {
  const { formProps, saveButtonProps, form } = useForm()
  const [selectedCourseId, setSelectedCourseId] = useState<string>("")
  const [courses, setCourses] = useState<CourseOption[]>([])
  const [searchingCourses, setSearchingCourses] = useState(false)
  const [lessons, setLessons] = useState<LessonOption[]>([])
  const [loadingLessons, setLoadingLessons] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const fetchCourses = useCallback(async (keyword = "") => {
    setSearchingCourses(true)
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
      setSearchingCourses(false)
    }
  }, [])

  useEffect(() => {
    void fetchCourses()
    return () => {
      if (timer.current) clearTimeout(timer.current)
    }
  }, [fetchCourses])

  useEffect(() => {
    if (!selectedCourseId) {
      setLessons([])
      form.setFieldValue("lessonId", undefined)
      return
    }
    let cancelled = false
    setLoadingLessons(true)
    fetch(`/api/admin/lessons?courseId=${encodeURIComponent(selectedCourseId)}&pageSize=100`)
      .then((r) => (r.ok ? r.json() : null))
      .then((json: { data?: LessonOption[] } | null) => {
        if (!cancelled) setLessons(json?.data ?? [])
      })
      .catch(() => {
        if (!cancelled) setLessons([])
      })
      .finally(() => {
        if (!cancelled) setLoadingLessons(false)
      })
    return () => {
      cancelled = true
    }
  }, [selectedCourseId, form])

  const handleSearchCourses = useCallback(
    (kw: string) => {
      if (timer.current) clearTimeout(timer.current)
      timer.current = setTimeout(() => {
        void fetchCourses(kw)
      }, 300)
    },
    [fetchCourses],
  )

  return (
    <Create saveButtonProps={saveButtonProps}>
      <Form {...formProps} form={form} layout="vertical">
        <Row gutter={16}>
          <Col xs={24} md={12}>
            <Form.Item label="所属课程（可选，留空则进入公共句池）">
              <Select
                showSearch
                allowClear
                placeholder="输入课程标题搜索"
                value={selectedCourseId || undefined}
                filterOption={(input, option) =>
                  String(option?.label ?? "")
                    .toLowerCase()
                    .includes(input.toLowerCase())
                }
                onSearch={handleSearchCourses}
                notFoundContent={searchingCourses ? <Spin size="small" /> : "无匹配课程"}
                onChange={(v) => {
                  setSelectedCourseId(v ?? "")
                  form.setFieldValue("lessonId", undefined)
                }}
                options={courses.map((c) => ({
                  value: c.id,
                  label: c.title || "(无标题课程)",
                }))}
              />
            </Form.Item>
          </Col>
          <Col xs={24} md={12}>
            <Form.Item name="lessonId" label="所属课时（可选）">
              <Select
                showSearch
                allowClear
                placeholder={selectedCourseId ? "选择目标课时" : "请先选择左侧课程"}
                disabled={!selectedCourseId}
                loading={loadingLessons}
                optionFilterProp="label"
                options={lessons.map((l) => ({
                  value: l.id,
                  label: `${(l.sortOrder ?? 0) + 1}. ${l.title || "(无标题课时)"}`,
                }))}
              />
            </Form.Item>
          </Col>
        </Row>

        <Form.Item
          name="english"
          label="英文"
          rules={[{ required: true, message: "请输入英文句子" }]}
        >
          <Input.TextArea rows={2} placeholder="请输入英文句子" />
        </Form.Item>
        <Form.Item
          name="chinese"
          label="中文"
          rules={[{ required: true, message: "请输入中文释义" }]}
        >
          <Input.TextArea rows={2} placeholder="请输入中文翻译" />
        </Form.Item>

        <Row gutter={16}>
          <Col xs={24} sm={6}>
            <Form.Item name="category" label="分类（可选）">
              <Select
                allowClear
                placeholder="不限"
                options={[
                  { label: "日常对话", value: "daily" },
                  { label: "出行旅游", value: "travel" },
                  { label: "职场英语", value: "workplace" },
                  { label: "社交媒体", value: "social" },
                  { label: "影视台词", value: "movies" },
                  { label: "考试必备", value: "exam" },
                ]}
              />
            </Form.Item>
          </Col>
          <Col xs={24} sm={6}>
            <Form.Item name="difficulty" label="难度" initialValue={1}>
              <Select
                options={[
                  { label: "简单", value: 1 },
                  { label: "中等", value: 2 },
                  { label: "较难", value: 3 },
                ]}
              />
            </Form.Item>
          </Col>
          <Col xs={24} sm={6}>
            <Form.Item name="sortOrder" label="课内序号" initialValue={0}>
              <InputNumber min={0} style={{ width: "100%" }} />
            </Form.Item>
          </Col>
          <Col xs={24} sm={6}>
            <Form.Item name="wordsCount" label="词数（留空自动统计）">
              <InputNumber min={1} style={{ width: "100%" }} />
            </Form.Item>
          </Col>
        </Row>
      </Form>
    </Create>
  )
}
