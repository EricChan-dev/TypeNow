"use client"

import { useState } from 'react'
import Link from 'next/link'
import { Alert, Card, Descriptions, Select, Spin, Table, Typography } from 'antd'
import { useAdminFetch } from '@/lib/admin-fetch'
import { calendarCells } from '@/lib/admin-learning-stats'
import { toShanghaiDateStr } from '@/lib/practice-stats'
import { formatAdminTime } from '@/lib/admin-time'

type Course = { id: string | null; title: string | null; deletedAt: string | null; count: number; lastPracticedAt: string | null }
type Learning = { year: number; courseCount: number | null; stats: { practiceCount: number; sentenceCount: number; learningDays: number; lastPracticedAt: string | null } | null; daily: Array<{date:string;count:number}> | null; courses: Course[] | null }

export function UserLearningOverview({ userId }: { userId: string }) {
  const currentYear = Number(toShanghaiDateStr(new Date()).slice(0, 4))
  const [year, setYear] = useState(currentYear)
  const { data, error, loading } = useAdminFetch<Learning>(`/api/admin/users/${encodeURIComponent(userId)}/learning?year=${year}`)
  const days = data?.daily ? calendarCells(year, data.daily) : []
  return <Card title="学习概况" style={{ marginBottom: 16 }} extra={<Select aria-label="选择年份" value={year} onChange={setYear} options={Array.from({length: currentYear - 1999}, (_, i) => ({value:currentYear-i,label:`${currentYear-i} 年`}))} />}>
    {loading ? <Spin /> : error ? <Alert type="error" showIcon message="学习概况加载失败" description={error} /> : data && <>
      {data.stats === null && <Alert type="error" showIcon message="累计练习统计加载失败" />}
      <Descriptions size="small" column={{ xs: 1, sm: 2, lg: 4 }}>
        <Descriptions.Item label="学习天数">{data.stats?.learningDays ?? '—'}</Descriptions.Item>
        <Descriptions.Item label="学习课程数">{data.courseCount ?? '加载失败'}</Descriptions.Item>
        <Descriptions.Item label="练习次数">{data.stats?.practiceCount ?? '—'}</Descriptions.Item>
        <Descriptions.Item label="练过的不同句子">{data.stats?.sentenceCount ?? '—'}</Descriptions.Item>
        <Descriptions.Item label="最近练习">{data.stats ? formatAdminTime(data.stats.lastPracticedAt) : '—'}</Descriptions.Item>
      </Descriptions>
      <Typography.Paragraph type="secondary">累计数据，包含复习和重复练习；课程数仅包括能关联到课程的记录。日期按北京时间统计。</Typography.Paragraph>
      <Typography.Title level={5}>练习热力图 · {year}</Typography.Title>
      <Typography.Paragraph type="secondary">每格为北京时间当天的练习记录次数，按周一至周日排列；用户端热力图可能使用金币等其他口径，数值不一定一致。</Typography.Paragraph>
      {data.daily === null ? <Alert type="error" showIcon message="热力图加载失败" /> : <div style={{ display: 'grid', gridAutoFlow: 'column', gridTemplateRows: 'repeat(7, 12px)', gridAutoColumns: 12, gap: 3, overflowX: 'auto', paddingBottom: 12 }}>
        {days.map((day, index) => day === null ? <div key={`pad-${index}`} aria-hidden="true" /> : <div key={day.date} title={`${day.date}：${day.count} 次练习`} aria-label={`${day.date}：${day.count} 次练习`} style={{borderRadius:2, background: day.count === 0 ? '#ebedf0' : day.count <= 10 ? '#9be9a8' : day.count <= 50 ? '#40c463' : '#216e39'}} />)}
      </div>}
      <Typography.Title level={5}>学习课程</Typography.Title>
      {data.courses === null ? <Alert type="error" showIcon message="学习课程加载失败" /> : <Table<Course> size="small" scroll={{ x: "max-content" }} rowKey={row => row.id ?? 'unattributed'} dataSource={data.courses} pagination={{pageSize: 10}} locale={{emptyText:'暂无练习记录'}} columns={[
        {title:'课程', render: (_, row) => row.id ? <Link href={`/admin/courses/${row.id}`}>{row.title}{row.deletedAt ? '（已删除）' : ''}</Link> : '无法归因的课程'},
        {title:'练习次数',dataIndex:'count'}, {title:'最近练习',dataIndex:'lastPracticedAt',render:formatAdminTime},
      ]} />}
    </>}
  </Card>
}
