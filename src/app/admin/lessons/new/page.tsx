"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { Create, useForm } from "@refinedev/antd"
import { Form, Input, InputNumber, Select, Spin } from "antd"

interface CourseOption {
  id: string
  title: string | null
}

export default function LessonCreate() {
  const { formProps, saveButtonProps, form } = useForm()
  const [courses, setCourses] = useState<CourseOption[]>([])
  const [searching, setSearching] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const fetchCourses = useCallback(async (keyword = "") => {
    setSearching(true)
    try {
      const qs = new URLSearchParams({ pageSize: "200" })
      if (keyword.trim()) qs.set("q", keyword.trim())
      const res = await fetch(`/api/admin/courses?${qs.toString()}`)
      if (!res.ok) return
      const json = (await res.json()) as { data?: CourseOption[] }
      setCourses(json.data ?? [])
    } catch {
      // 忽略网络瞬断
    } finally {
      setSearching(false)
    }
  }, [])

  useEffect(() => {
    void fetchCourses()
    return () => {
      if (timer.current) clearTimeout(timer.current)
    }
  }, [fetchCourses])

  const handleSearch = useCallback(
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
        <Form.Item
          name="courseId"
          label="所属课程"
          rules={[{ required: true, message: "请选择所属课程" }]}
        >
          <Select
            showSearch
            placeholder="输入标题搜索并选择所属课程"
            filterOption={(input, option) =>
              String(option?.label ?? "")
                .toLowerCase()
                .includes(input.toLowerCase())
            }
            onSearch={handleSearch}
            notFoundContent={searching ? <Spin size="small" /> : "无匹配课程"}
            options={courses.map((c) => ({
              value: c.id,
              label: c.title || "(无标题课程)",
            }))}
          />
        </Form.Item>
        <Form.Item
          name="title"
          label="课时名称"
          rules={[{ required: true, message: "请输入课时名称" }]}
        >
          <Input placeholder="请输入课时名称" />
        </Form.Item>
        <Form.Item name="titleZh" label="中文副标题（可选）">
          <Input placeholder="视频课英文剧集对应的中文名，普通文本课可留空" />
        </Form.Item>
        <Form.Item name="summary" label="简介">
          <Input.TextArea rows={2} />
        </Form.Item>
        <Form.Item name="sortOrder" label="排序" initialValue={0}>
          <InputNumber min={0} />
        </Form.Item>
      </Form>
    </Create>
  )
}
