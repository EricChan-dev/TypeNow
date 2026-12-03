"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import Link from "next/link"
import { List, CreateButton, useTable, EditButton } from "@refinedev/antd"
import { Button, Input, Select, Space, Spin, Table, Tag } from "antd"
import { UnorderedListOutlined } from "@ant-design/icons"
import DeleteRestoreButton from "@/components/admin/DeleteRestoreButton"
import DeletedViewToggle from "@/components/admin/DeletedViewToggle"
import { withFilter } from "@/lib/admin-drilldown"
import { useAdminMobile } from "@/lib/hooks/useAdminMobile"

interface CourseOption {
  id: string
  title: string | null
}

interface LessonRow {
  id: string
  courseId: string
  courseTitle?: string | null
  title: string
  summary?: string | null
  sortOrder: number
  deletedAt?: string | null
}

function buildCourseHref(courseId: string): string {
  return `/admin/courses/${courseId}`
}

function buildWorkbenchHref(courseId: string, lessonId: string): string {
  return `/admin/courses/${courseId}/lessons/${lessonId}`
}

export default function LessonsList() {
  const isMobile = useAdminMobile()
  const { tableProps, tableQuery, filters, setFilters } = useTable({
    pagination: { pageSize: 50 },
    syncWithLocation: true,
  })

  const courseId =
    (filters ?? [])
      .filter((f) => "field" in f && String(f.field) === "courseId")
      .map((f) => ("value" in f ? String(f.value) : ""))[0] || ""

  const [options, setOptions] = useState<CourseOption[]>([])
  const [searching, setSearching] = useState(false)
  const seq = useRef(0)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    // 预载最近 200 门课程，点开下拉即有候选，输入关键词则触发服务端搜索
    fetch("/api/admin/courses?pageSize=200")
      .then((r) => (r.ok ? r.json() : null))
      .then((json: { data?: CourseOption[] } | null) => {
        if (json?.data) setOptions(json.data)
      })
      .catch(() => {})

    return () => {
      if (timer.current) clearTimeout(timer.current)
    }
  }, [])

  const searchCourses = useCallback((keyword: string) => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(async () => {
      const mine = ++seq.current
      setSearching(true)
      try {
        const qs = new URLSearchParams({ pageSize: "200" })
        if (keyword.trim()) qs.set("q", keyword.trim())
        const res = await fetch(`/api/admin/courses?${qs.toString()}`)
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const json = (await res.json()) as { data: CourseOption[] }
        if (mine !== seq.current) return
        setOptions(json.data ?? [])
      } catch {
        if (mine === seq.current) setOptions([])
      } finally {
        if (mine === seq.current) setSearching(false)
      }
    }, 300)
  }, [])

  useEffect(() => {
    if (!courseId || options.some((o) => o.id === courseId)) return
    let cancelled = false
    fetch(`/api/admin/courses/${courseId}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((json: { data?: CourseOption } | null) => {
        const course = json?.data
        if (!cancelled && course?.id) {
          setOptions((prev) => (prev.some((o) => o.id === course.id) ? prev : [course, ...prev]))
        }
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [courseId])

  return (
    <List headerButtons={<CreateButton>新增课时</CreateButton>}>
      <Space style={{ marginBottom: 16 }} wrap>
        <DeletedViewToggle filters={filters as never} setFilters={setFilters as never} />
        <Select
          showSearch
          allowClear
          style={{ width: 320 }}
          placeholder="按课程筛选（输入课程标题）"
          value={courseId || undefined}
          filterOption={(input, option) =>
            String(option?.label ?? "")
              .toLowerCase()
              .includes(input.toLowerCase())
          }
          onSearch={searchCourses}
          notFoundContent={searching ? <Spin size="small" /> : null}
          onChange={(v) =>
            setFilters(withFilter(filters as never, "courseId", v ?? ""), "replace")
          }
          options={options.map((o) => ({ value: o.id, label: o.title || "(无标题)" }))}
        />
        <Input.Search
          allowClear
          placeholder="搜索课时名称 / 简介"
          style={{ width: 300 }}
          onSearch={(value) =>
            setFilters(withFilter(filters as never, "q", value.trim()), "replace")
          }
        />
      </Space>

      <Table {...tableProps} rowKey="id" scroll={{ x: "max-content" }}>
        <Table.Column
          dataIndex="title"
          title="课时名称"
          ellipsis
          render={(v: string, r: LessonRow) =>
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
        <Table.Column
          dataIndex="courseTitle"
          title="所属课程"
          width={220}
          ellipsis
          render={(v: string | null, r: LessonRow) =>
            r.courseId ? (
              <Link href={buildCourseHref(r.courseId)}>{v || r.courseId}</Link>
            ) : (
              v || "-"
            )
          }
        />
        <Table.Column dataIndex="sortOrder" title="排序" width={80} />
        <Table.Column dataIndex="summary" title="简介" ellipsis />
        <Table.Column
          title="操作"
          width={230}
          fixed={isMobile ? undefined : "right"}
          render={(_, record: LessonRow) => (
            <Space>
              {record.courseId && (
                <Link href={buildWorkbenchHref(record.courseId, record.id)}>
                  <Button size="small" icon={<UnorderedListOutlined />}>
                    句子工作台
                  </Button>
                </Link>
              )}
              <EditButton recordItemId={record.id} hideText size="small" />
              <DeleteRestoreButton
                basePath="/api/admin/lessons"
                id={record.id}
                isDeleted={record.deletedAt != null}
                hasChildren
                onDone={() => tableQuery.refetch()}
              />
            </Space>
          )}
        />
      </Table>
    </List>
  )
}
