"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"
import { List, CreateButton, useTable, EditButton } from "@refinedev/antd"
import { Alert, Button, Input, Select, Space, Spin, Table, Tag, Typography } from "antd"
import { UnorderedListOutlined } from "@ant-design/icons"
import DeleteRestoreButton from "@/components/admin/DeleteRestoreButton"
import DeletedViewToggle from "@/components/admin/DeletedViewToggle"
import { formatAdminTime } from "@/lib/admin-time"
import { withFilter } from "@/lib/admin-drilldown"
import { useAdminMobile } from "@/lib/hooks/useAdminMobile"

const { Text } = Typography

interface LessonOption {
  id: string
  title: string | null
  courseId: string | null
}

interface SentenceRow {
  id: string
  chinese: string
  english: string
  difficulty: number
  category: string | null
  sortOrder: number
  createdAt: string
  deletedAt?: string | null
  lessonId?: string | null
  lessonTitle?: string | null
  courseId?: string | null
  courseTitle?: string | null
}

function getCourseDetailHref(courseId: string): string {
  return "/admin/courses/" + courseId
}

function getWorkbenchHref(courseId: string, lessonId: string): string {
  return "/admin/courses/" + courseId + "/lessons/" + lessonId
}

export default function SentencesList() {
  const isMobile = useAdminMobile()
  const { tableProps, tableQuery, filters, setFilters } = useTable({
    pagination: { pageSize: 20 },
    syncWithLocation: true,
  })

  const lessonId = useMemo(() => {
    const f = (filters ?? []).find((x) => "field" in x && String(x.field) === "lessonId")
    return f && "value" in f ? String(f.value ?? "") : ""
  }, [filters])

  const searchTerm = useMemo(() => {
    const f = (filters ?? []).find((x) => "field" in x && String(x.field) === "q")
    return f && "value" in f ? String(f.value ?? "") : ""
  }, [filters])

  const [searchInput, setSearchInput] = useState(searchTerm)
  useEffect(() => {
    setSearchInput(searchTerm)
  }, [searchTerm])

  const [options, setOptions] = useState<LessonOption[]>([])
  const [searching, setSearching] = useState(false)
  const seq = useRef(0)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current)
    },
    [],
  )

  useEffect(() => {
    if (!lessonId) return
    let cancelled = false
    const known = options.some((o) => o.id === lessonId)
    if (known) return
    fetch(`/api/admin/lessons/${lessonId}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((json: { data?: LessonOption } | null) => {
        const lesson = json?.data
        if (!cancelled && lesson?.id) {
          setOptions((prev) => (prev.some((o) => o.id === lesson.id) ? prev : [lesson, ...prev]))
        }
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lessonId])

  const searchLessons = useCallback((keyword: string) => {
    if (timer.current) clearTimeout(timer.current)
    if (!keyword.trim()) {
      setOptions([])
      return
    }
    timer.current = setTimeout(async () => {
      const mine = ++seq.current
      setSearching(true)
      try {
        const res = await fetch(
          `/api/admin/lessons?q=${encodeURIComponent(keyword.trim())}&pageSize=20`,
        )
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const json = (await res.json()) as { data: LessonOption[] }
        if (mine !== seq.current) return
        setOptions(json.data ?? [])
      } catch {
        if (mine === seq.current) setOptions([])
      } finally {
        if (mine === seq.current) setSearching(false)
      }
    }, 300)
  }, [])

  const setOne = (field: string, value: string) => {
    setFilters(withFilter(filters as never, field, value), "replace")
  }

  const error = tableQuery?.error as { message?: string } | null | undefined

  return (
    <List headerButtons={<CreateButton>新增句子</CreateButton>}>
      <Space style={{ marginBottom: 16 }} wrap>
        <DeletedViewToggle filters={filters as never} setFilters={setFilters as never} />
        <Select
          showSearch
          allowClear
          style={{ width: 340 }}
          placeholder="输入课时标题，先选课时"
          value={lessonId || undefined}
          filterOption={false}
          onSearch={searchLessons}
          notFoundContent={searching ? <Spin size="small" /> : null}
          onChange={(v) => setOne("lessonId", v ?? "")}
          options={options.map((o) => ({ value: o.id, label: o.title || "(无标题)" }))}
        />
        <Input.Search
          allowClear
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          placeholder={
            lessonId ? "在当前课时内搜索中英文" : "全库搜索中文（至少 2 个汉字）"
          }
          style={{ width: 320 }}
          onSearch={(value) => setOne("q", value.trim())}
        />
      </Space>

      {error?.message ? (
        <Alert
          style={{ marginBottom: 16 }}
          type="error"
          showIcon
          message="查询失败"
          description={error.message}
        />
      ) : null}

      {!lessonId ? (
        <Alert
          style={{ marginBottom: 16 }}
          type="info"
          showIcon
          message={searchTerm ? "全库搜索结果（不限课时）" : "当前显示「最近添加的句子」"}
          description={
            <Space direction="vertical" size={2}>
              <Text>
                句子的 <Text code>sort_order</Text> 是课内顺序，不是全局序号。
                <Text strong>按课内顺序浏览或搜索英文句子，请先在上方选择课时。</Text>
              </Text>
              <Text>
                不选课时仅可搜索<Text strong>纯中文</Text>关键词（走全文索引{" "}
                <Text code>ft_sentences_search</Text>，中文至少 2 个汉字）。
              </Text>
            </Space>
          }
        />
      ) : null}

      <Table
        {...tableProps}
        rowKey="id"
        scroll={{ x: "max-content" }}
        locale={{
          emptyText: lessonId
            ? "该课时下没有匹配的句子"
            : searchTerm
              ? "全库没有匹配的句子"
              : "暂无句子",
        }}
      >
        {lessonId ? (
          <Table.Column dataIndex="sortOrder" title="课内序号" width={90} />
        ) : (
          <Table.Column
            dataIndex="createdAt"
            title="添加时间"
            width={170}
            render={(v: string) => formatAdminTime(v)}
          />
        )}
        {!lessonId && (
          <Table.Column
            title="所属课程 / 课时"
            width={220}
            ellipsis
            render={(_, r: SentenceRow) => {
              if (!r.lessonId) return <Text type="secondary">公共句池</Text>
              return (
                <Space direction="vertical" size={0} style={{ maxWidth: 200 }}>
                  {r.courseId ? (
                    <Link href={getCourseDetailHref(r.courseId)} style={{ fontSize: 12 }}>
                      {r.courseTitle || "查看课程"}
                    </Link>
                  ) : (
                    <Text type="secondary" style={{ fontSize: 12 }}>
                      {r.courseTitle || "-"}
                    </Text>
                  )}
                  <Text type="secondary" ellipsis style={{ fontSize: 12 }}>
                    {r.lessonTitle || r.lessonId}
                  </Text>
                </Space>
              )
            }}
          />
        )}
        <Table.Column
          dataIndex="chinese"
          title="中文"
          ellipsis
          render={(v: string, r: SentenceRow) =>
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
        <Table.Column dataIndex="english" title="英文" ellipsis />
        <Table.Column
          dataIndex="difficulty"
          title="难度"
          width={80}
          render={(d: number) => (
            <Tag color={d === 1 ? "green" : d === 2 ? "gold" : "red"}>
              {d === 1 ? "简单" : d === 2 ? "中等" : "较难"}
            </Tag>
          )}
        />
        <Table.Column dataIndex="category" title="分类" width={100} />
        <Table.Column
          title="操作"
          width={210}
          fixed={isMobile ? undefined : "right"}
          render={(_, record: SentenceRow) => (
            <Space>
              {record.courseId && record.lessonId && (
                <Link href={getWorkbenchHref(record.courseId, record.lessonId)}>
                  <Button size="small" icon={<UnorderedListOutlined />}>
                    去工作台
                  </Button>
                </Link>
              )}
              <EditButton recordItemId={record.id} hideText size="small" />
              <DeleteRestoreButton
                basePath="/api/admin/sentences"
                id={record.id}
                isDeleted={record.deletedAt != null}
                onDone={() => tableQuery.refetch()}
              />
            </Space>
          )}
        />
      </Table>
    </List>
  )
}
