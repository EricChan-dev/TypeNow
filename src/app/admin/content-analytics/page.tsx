"use client"

import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import {
  Alert,
  Button,
  Card,
  Checkbox,
  Col,
  Row,
  Segmented,
  Space,
  Spin,
  Statistic,
  Table,
  Tabs,
  Tag,
  Typography,
} from "antd"
import { CloseOutlined, ReloadOutlined } from "@ant-design/icons"
import { fillDailyCounts, naturalDateRange } from "@/lib/admin-content-analytics"
import { useAdminFetch } from "@/lib/admin-fetch"
import EChart from "@/components/admin/EChart"

const { Title, Paragraph, Text } = Typography

type Course = {
  id: string | null
  title: string | null
  deletedAt: string | null
  people: number
  count: number
  openPeople: number | null
}

type OpenCourseRow = {
  id: string
  title?: string | null
  people: number
}

type Module = {
  module: string
  views: number
  people: number
  missing: number
}

type Detail = {
  from: string
  to: string
  daily: Array<{ date: string; people: number }> | null
  lessons: Array<{ id: string | null; title: string | null; people: number; count: number }> | null
}

type Portrait = {
  trend: Array<{ date: string; newUsers: number; oldUsers: number }> | null
  frequency: number[] | null
  members: number | null
  partners: number | null
  total: number | null
  sources: Array<{ channel: string; count: number }> | null
}

function TrendChart({ title, rows }: { title: string; rows: Array<{ date: string; value: number }> }) {
  return (
    <div style={{ marginTop: 12, marginBottom: 16 }}>
      <Title level={5} style={{ marginTop: 0, marginBottom: 8 }}>
        {title}
      </Title>
      <EChart
        empty={rows.length === 0}
        height={260}
        option={{
          tooltip: { trigger: "axis" },
          grid: {
            left: 16,
            right: 20,
            top: 24,
            bottom: 24,
            outerBoundsMode: "same",
            outerBoundsContain: "axisLabel",
          },
          xAxis: { type: "category", data: rows.map((r) => r.date) },
          yAxis: { type: "value", minInterval: 1 },
          series: [
            {
              type: "line",
              smooth: true,
              data: rows.map((r) => r.value),
              areaStyle: { opacity: 0.08 },
            },
          ],
        }}
      />
    </div>
  )
}

function Section<T>({
  url,
  children,
}: {
  url: string
  children: (data: T) => React.ReactNode
}) {
  const { data, error, loading } = useAdminFetch<T>(url)
  if (loading && !data) {
    return (
      <div style={{ display: "flex", justifyContent: "center", padding: 48 }}>
        <Spin />
      </div>
    )
  }
  if (error) {
    return <Alert type="error" message="加载失败" description={error} showIcon />
  }
  return data ? children(data) : null
}

function CourseDetail({
  course,
  query,
  onClose,
}: {
  course: Course
  query: string
  onClose: () => void
}) {
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    containerRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" })
  }, [course.id])

  const lessonColumns = [
    {
      title: "课时",
      render: (_: unknown, r: { id: string | null; title: string | null }) =>
        r.id ? (
          <Link href={`/admin/courses/${course.id}/lessons/${r.id}`}>{r.title ?? r.id}</Link>
        ) : (
          <Text type="secondary">无法归因</Text>
        ),
    },
    { title: "实练人数", dataIndex: "people", align: "right" as const, width: 120 },
    { title: "练习次数", dataIndex: "count", align: "right" as const, width: 120 },
  ]

  return (
    <div ref={containerRef} style={{ marginTop: 16 }}>
      <Section<Detail>
        url={`/api/admin/content-analytics?section=course&${query}&courseId=${encodeURIComponent(course.id!)}`}
      >
        {(d) => (
          <Card
            size="small"
            title={`${course.title ?? course.id} · 课程详情`}
            extra={
              <Space size={8}>
                {course.id ? (
                  <Link href={`/admin/courses/${encodeURIComponent(course.id)}`}>查看课程配置</Link>
                ) : null}
                <Button size="small" icon={<CloseOutlined />} onClick={onClose}>
                  收起详情
                </Button>
              </Space>
            }
          >
            {d.daily === null ? (
              <Alert type="error" showIcon message="课程趋势加载失败" />
            ) : (
              <TrendChart
                title="课程趋势 · 每日实练人数"
                rows={fillDailyCounts(
                  d.daily.map((r) => ({ date: r.date, count: r.people })),
                  d.from,
                  d.to,
                ).map((r) => ({ date: r.date, value: r.count }))}
              />
            )}
            <Title level={5} style={{ marginTop: 16, marginBottom: 8 }}>
              课时排行
            </Title>
            {d.lessons === null ? (
              <Alert type="error" showIcon message="课时排行加载失败" />
            ) : (
              <Table
                size="small"
                scroll={{ x: "max-content" }}
                rowKey={(r) => r.id ?? "unknown"}
                dataSource={d.lessons}
                columns={lessonColumns}
              />
            )}
          </Card>
        )}
      </Section>
    </div>
  )
}

export default function ContentAnalytics() {
  const [range, setRange] = useState(() => naturalDateRange(30))
  const [preset, setPreset] = useState("30")
  const [includeReview, setIncludeReview] = useState(true)
  const [selectedCourse, setSelectedCourse] = useState<Course | null>(null)
  const [selectedModule, setSelectedModule] = useState("视频跟练")
  const [refreshNonce, setRefreshNonce] = useState(0)

  const query = `from=${encodeURIComponent(range.from)}&to=${encodeURIComponent(range.to)}`

  const courseColumns = [
    {
      title: "课程",
      render: (_: unknown, r: Course) =>
        r.id ? (
          <Space size={6}>
            <a onClick={() => setSelectedCourse(r)}>{r.title ?? r.id}</a>
            {r.deletedAt ? <Tag color="default">已删除</Tag> : null}
            {selectedCourse?.id === r.id ? <Tag color="blue">查看中</Tag> : null}
          </Space>
        ) : (
          <Text type="secondary">无法归因</Text>
        ),
    },
    {
      title: "实练人数",
      dataIndex: "people",
      align: "right" as const,
      width: 120,
      sorter: (a: Course, b: Course) => a.people - b.people,
    },
    {
      title: "练习次数",
      dataIndex: "count",
      align: "right" as const,
      width: 120,
      sorter: (a: Course, b: Course) => a.count - b.count,
    },
    {
      title: "打开人数（埋点）",
      dataIndex: "openPeople",
      align: "right" as const,
      width: 150,
      sorter: (a: Course, b: Course) => (a.openPeople ?? -1) - (b.openPeople ?? -1),
      render: (v: number | null) => v ?? "—",
    },
  ]

  const moduleColumns = [
    { title: "模块", dataIndex: "module" },
    {
      title: "访问人数（估计）",
      dataIndex: "people",
      align: "right" as const,
      sorter: (a: Module, b: Module) => a.people - b.people,
    },
    {
      title: "页面浏览次数",
      dataIndex: "views",
      align: "right" as const,
      sorter: (a: Module, b: Module) => a.views - b.views,
    },
    {
      title: "缺少标识的事件",
      dataIndex: "missing",
      align: "right" as const,
      sorter: (a: Module, b: Module) => a.missing - b.missing,
    },
  ]

  const sourceColumns = [
    { title: "来源", dataIndex: "channel" },
    {
      title: "人数",
      dataIndex: "count",
      align: "right" as const,
      sorter: (a: { count: number }, b: { count: number }) => a.count - b.count,
    },
  ]

  const activeDailyColumns = [
    { title: "日期", dataIndex: "date" },
    { title: "新用户", dataIndex: "newUsers", align: "right" as const },
    { title: "老用户", dataIndex: "oldUsers", align: "right" as const },
  ]

  return (
    <div>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: 12,
          marginBottom: 12,
        }}
      >
        <div>
          <Title level={3} style={{ margin: 0 }}>
            内容分析
          </Title>
          <Text type="secondary" style={{ fontSize: 13 }}>
            北京时间自然日 · 排除已知内部账号
          </Text>
        </div>
        <Space wrap align="center">
          <Segmented
            value={preset}
            options={[
              { label: "近 7 天", value: "7" },
              { label: "近 30 天", value: "30" },
              { label: "自定义", value: "custom" },
            ]}
            onChange={(value) => {
              const p = String(value)
              setPreset(p)
              if (p !== "custom") setRange(naturalDateRange(Number(p)))
            }}
          />
          {preset === "custom" ? (
            <Space size={6} align="center">
              <input
                aria-label="开始日期"
                type="date"
                className="admin-date-input"
                value={range.from}
                max={range.to}
                onChange={(e) => {
                  if (e.target.value) setRange({ ...range, from: e.target.value })
                }}
              />
              <span style={{ color: "#94A3B8", fontSize: 12 }}>至</span>
              <input
                aria-label="结束日期"
                type="date"
                className="admin-date-input"
                value={range.to}
                min={range.from}
                onChange={(e) => {
                  if (e.target.value) setRange({ ...range, to: e.target.value })
                }}
              />
            </Space>
          ) : null}
          <Button icon={<ReloadOutlined />} onClick={() => setRefreshNonce((n) => n + 1)}>
            刷新
          </Button>
        </Space>
      </div>

      <Tabs
        items={[
          {
            key: "course",
            label: "课程热度",
            children: (
              <Card
                extra={
                  <Checkbox
                    checked={includeReview}
                    onChange={(e) => setIncludeReview(e.target.checked)}
                  >
                    包含复习
                  </Checkbox>
                }
                title="课程实练排行"
              >
                <Paragraph type="secondary">
                  按实际练习记录统计；重复练习计入次数，无法关联课程的记录单列。打开人数来自客户端埋点，可能漏报，且此排行不包含没有练习记录的课程。
                </Paragraph>
                <Section<{
                  rows: Course[] | null
                  opens: OpenCourseRow[] | null
                  openError: boolean
                }>
                  key={`course-${refreshNonce}`}
                  url={`/api/admin/content-analytics?section=course&${query}&includeReview=${includeReview ? 1 : 0}`}
                >
                  {(d) => {
                    const openColumns = [
                      {
                        title: "课程",
                        render: (_: unknown, r: OpenCourseRow) => {
                          const displayTitle =
                            r.title || d.rows?.find((c) => c.id === r.id)?.title || r.id
                          return (
                            <Link href={`/admin/courses/${encodeURIComponent(r.id)}`}>
                              {displayTitle}
                            </Link>
                          )
                        },
                      },
                      {
                        title: "打开人数（估计）",
                        dataIndex: "people",
                        align: "right" as const,
                        width: 160,
                      },
                    ]

                    return (
                      <>
                        {d.openError ? (
                          <Alert
                            style={{ marginBottom: 12 }}
                            type="warning"
                            showIcon
                            message="课程打开人数加载失败"
                          />
                        ) : null}
                        {d.rows === null ? (
                          <Alert type="error" showIcon message="课程练习排行加载失败" />
                        ) : (
                          <>
                            <Table
                              size="small"
                              scroll={{ x: "max-content" }}
                              rowKey={(r) => r.id ?? "unknown"}
                              rowClassName={(r) =>
                                selectedCourse?.id && r.id === selectedCourse.id
                                  ? "ant-table-row-selected"
                                  : ""
                              }
                              dataSource={d.rows}
                              columns={courseColumns}
                            />
                            {selectedCourse ? (
                              <CourseDetail
                                course={selectedCourse}
                                query={`${query}&includeReview=${includeReview ? 1 : 0}`}
                                onClose={() => setSelectedCourse(null)}
                              />
                            ) : null}
                          </>
                        )}
                        {d.opens ? (
                          <div style={{ marginTop: 24 }}>
                            <Title level={5} style={{ marginBottom: 4 }}>
                              课程打开人数（埋点）
                            </Title>
                            <Paragraph type="secondary" style={{ marginBottom: 12 }}>
                              包括有打开但无练习的课程；缺失埋点不代表没有打开。
                            </Paragraph>
                            <Table
                              size="small"
                              scroll={{ x: "max-content" }}
                              rowKey="id"
                              dataSource={d.opens}
                              columns={openColumns}
                            />
                          </div>
                        ) : null}
                      </>
                    )
                  }}
                </Section>
              </Card>
            ),
          },
          {
            key: "module",
            label: "模块热度",
            children: (
              <Card title="模块页面访问">
                <Paragraph type="secondary">
                  仅表示页面访问，不代表功能使用或使用时长；访客优先按访客标识去重，缺失时回退账号或会话，可能存在重复与漏报。匿名访问无法识别是否属于内部账号，因此保留；没有埋点不等于没有访问。其他包含登录、定价等未单独分类的全站页面。
                </Paragraph>
                <Section<{
                  from: string
                  to: string
                  rows: Module[] | null
                  trend: Array<{ module: string; date: string; views: number }> | null
                }>
                  key={`module-${refreshNonce}`}
                  url={`/api/admin/content-analytics?section=module&${query}`}
                >
                  {(d) => (
                    <>
                      {d.trend === null ? (
                        <Alert
                          style={{ marginBottom: 12 }}
                          type="error"
                          showIcon
                          message="模块趋势加载失败"
                        />
                      ) : d.trend.length === 0 ? (
                        <Alert
                          style={{ marginBottom: 12 }}
                          type="info"
                          showIcon
                          message="暂无页面访问埋点；这不代表没有访问"
                        />
                      ) : (
                        (() => {
                          const options = Array.from(new Set(d.trend.map((r) => r.module)))
                          const active = options.includes(selectedModule)
                            ? selectedModule
                            : options[0]
                          return (
                            <>
                              <Segmented
                                value={active}
                                options={options}
                                onChange={(v) => setSelectedModule(String(v))}
                              />
                              <TrendChart
                                title={`模块访问趋势 · ${active}页面浏览次数`}
                                rows={fillDailyCounts(
                                  d.trend
                                    .filter((r) => r.module === active)
                                    .map((r) => ({ date: r.date, count: r.views })),
                                  d.from,
                                  d.to,
                                ).map((r) => ({ date: r.date, value: r.count }))}
                              />
                            </>
                          )
                        })()
                      )}
                      {d.rows === null ? (
                        <Alert type="error" showIcon message="模块排行加载失败" />
                      ) : (
                        <Table
                          size="small"
                          scroll={{ x: "max-content" }}
                          rowKey="module"
                          dataSource={d.rows}
                          pagination={false}
                          columns={moduleColumns}
                        />
                      )}
                    </>
                  )}
                </Section>
              </Card>
            ),
          },
          {
            key: "users",
            label: "用户画像",
            children: (
              <Card title="学习行为画像">
                <Paragraph type="secondary">
                  练习活跃来自数据库。新用户指统计区间内注册的用户，老用户指区间之前注册的用户；会员与合伙人可以重叠，身份与注册来源为当前用户快照。
                </Paragraph>
                <Section<Portrait>
                  key={`users-${refreshNonce}`}
                  url={`/api/admin/content-analytics?section=users&${query}`}
                >
                  {(d) => (
                    <>
                      <Title level={5} style={{ marginTop: 4, marginBottom: 12 }}>
                        身份分布快照
                      </Title>
                      {d.total === null ? (
                        <Alert
                          style={{ marginBottom: 16 }}
                          type="error"
                          showIcon
                          message="身份分布加载失败"
                        />
                      ) : (
                        <Row gutter={[16, 16]} style={{ marginBottom: 20 }}>
                          <Col xs={24} sm={8}>
                            <Card size="small">
                              <Statistic title="用户总数" value={d.total} suffix="人" />
                            </Card>
                          </Col>
                          <Col xs={12} sm={8}>
                            <Card size="small">
                              <Statistic
                                title="有效会员"
                                value={d.members ?? 0}
                                suffix="人"
                                valueStyle={{ color: "#1677ff" }}
                              />
                            </Card>
                          </Col>
                          <Col xs={12} sm={8}>
                            <Card size="small">
                              <Statistic
                                title="合伙人"
                                value={d.partners ?? 0}
                                suffix="人"
                                valueStyle={{ color: "#52c41a" }}
                              />
                            </Card>
                          </Col>
                        </Row>
                      )}

                      <Title level={5} style={{ marginTop: 8, marginBottom: 12 }}>
                        活跃天数分布（所选区间）
                      </Title>
                      {d.frequency === null ? (
                        <Alert
                          style={{ marginBottom: 16 }}
                          type="error"
                          showIcon
                          message="活跃天数加载失败"
                        />
                      ) : (
                        <Row gutter={[16, 16]} style={{ marginBottom: 20 }}>
                          <Col xs={12} sm={6}>
                            <Card size="small">
                              <Statistic title="活跃 1 天" value={d.frequency[0]} suffix="人" />
                            </Card>
                          </Col>
                          <Col xs={12} sm={6}>
                            <Card size="small">
                              <Statistic title="活跃 2–3 天" value={d.frequency[1]} suffix="人" />
                            </Card>
                          </Col>
                          <Col xs={12} sm={6}>
                            <Card size="small">
                              <Statistic title="活跃 4–6 天" value={d.frequency[2]} suffix="人" />
                            </Card>
                          </Col>
                          <Col xs={12} sm={6}>
                            <Card size="small">
                              <Statistic title="活跃 7 天以上" value={d.frequency[3]} suffix="人" />
                            </Card>
                          </Col>
                        </Row>
                      )}

                      <Row gutter={[16, 16]}>
                        <Col xs={24} lg={8}>
                          <Title level={5} style={{ marginTop: 8, marginBottom: 12 }}>
                            注册来源
                          </Title>
                          {d.sources === null ? (
                            <Alert type="error" showIcon message="注册来源加载失败" />
                          ) : (
                            <Table
                              size="small"
                              scroll={{ x: "max-content" }}
                              rowKey="channel"
                              dataSource={d.sources}
                              pagination={false}
                              columns={sourceColumns}
                            />
                          )}
                        </Col>
                        <Col xs={24} lg={16}>
                          {d.trend === null ? (
                            <Alert
                              style={{ marginTop: 8 }}
                              type="error"
                              showIcon
                              message="学习活跃趋势加载失败"
                            />
                          ) : (
                            <>
                              <TrendChart
                                title="每日学习活跃人数"
                                rows={fillDailyCounts(
                                  d.trend.map((r) => ({
                                    date: r.date,
                                    count: r.newUsers + r.oldUsers,
                                  })),
                                  range.from,
                                  range.to,
                                ).map((r) => ({ date: r.date, value: r.count }))}
                              />
                              <Title level={5} style={{ marginTop: 16, marginBottom: 8 }}>
                                每日新老用户学习活跃
                              </Title>
                              <Table
                                size="small"
                                scroll={{ x: "max-content" }}
                                rowKey="date"
                                dataSource={d.trend}
                                columns={activeDailyColumns}
                              />
                            </>
                          )}
                        </Col>
                      </Row>
                    </>
                  )}
                </Section>
              </Card>
            ),
          },
        ]}
      />
    </div>
  )
}
