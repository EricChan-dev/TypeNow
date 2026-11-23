"use client"
import { useState } from 'react'
import Link from 'next/link'
import { Alert, Card, Checkbox, Segmented, Space, Spin, Table, Tabs, Typography } from 'antd'
import { fillDailyCounts, naturalDateRange } from '@/lib/admin-content-analytics'
import { useAdminFetch } from '@/lib/admin-fetch'
import EChart from '@/components/admin/EChart'

type Course = { id:string|null; title:string|null; deletedAt:string|null; people:number; count:number; openPeople:number|null }
type Module = { module:string; views:number; people:number; missing:number }
type Detail = { from:string; to:string; daily:Array<{date:string;people:number}> | null; lessons:Array<{id:string|null;title:string|null;people:number;count:number}> | null }
function TrendChart({ title, rows }: {title:string; rows:Array<{date:string;value:number}>}) {
  return <><Typography.Title level={5}>{title}</Typography.Title><EChart empty={rows.length === 0} option={{tooltip:{trigger:'axis'},grid:{left:50,right:20,top:20,bottom:45},xAxis:{type:'category',data:rows.map(r=>r.date)},yAxis:{type:'value',minInterval:1},series:[{type:'line',data:rows.map(r=>r.value)}]}} /></>
}
function CourseDetail({ course, query }: {course:Course;query:string}) {
  return <Section<Detail> url={`/api/admin/content-analytics?section=course&${query}&courseId=${encodeURIComponent(course.id!)}`}>{d=><Card size="small" title={`${course.title} · 课程详情`}>{d.daily === null ? <Alert type="error" message="课程趋势加载失败" /> : <TrendChart title="课程趋势 · 每日实练人数" rows={fillDailyCounts(d.daily.map(r=>({date:r.date,count:r.people})),d.from,d.to).map(r=>({date:r.date,value:r.count}))}/>}<Typography.Title level={5}>课时排行</Typography.Title>{d.lessons === null ? <Alert type="error" message="课时排行加载失败" /> : <Table scroll={{ x: "max-content" }} rowKey={r=>r.id ?? 'unknown'} dataSource={d.lessons} columns={[{title:'课时',render:(_,r)=>r.id?<Link href={`/admin/courses/${course.id}/lessons/${r.id}`}>{r.title}</Link>:'无法归因'},{title:'实练人数',dataIndex:'people'},{title:'练习次数',dataIndex:'count'}]}/>}</Card>}</Section>
}
type Portrait = { trend:Array<{date:string;newUsers:number;oldUsers:number}> | null; frequency:number[] | null; members:number | null; partners:number | null; total:number | null; sources:Array<{channel:string;count:number}> | null }
function Section<T>({ url, children }: {url:string; children:(data:T)=>React.ReactNode}) {
  const {data,error,loading} = useAdminFetch<T>(url)
  if (loading) return <Spin />
  if (error) return <Alert type="error" message="加载失败" description={error} showIcon />
  return data ? children(data) : null
}
export default function ContentAnalytics() {
  const [range,setRange] = useState(() => naturalDateRange(30))
  const [preset,setPreset] = useState('30')
  const [includeReview,setIncludeReview] = useState(true)
  const [selectedCourse,setSelectedCourse] = useState<Course | null>(null)
  const [selectedModule,setSelectedModule] = useState('视频跟练')
  const query = `from=${encodeURIComponent(range.from)}&to=${encodeURIComponent(range.to)}`
  return <div><Typography.Title level={3}>内容分析</Typography.Title>
    <Space wrap style={{marginBottom:16}}><Segmented value={preset} options={[{label:'近 7 天',value:'7'},{label:'近 30 天',value:'30'},{label:'自定义',value:'custom'}]} onChange={value => {const p=String(value);setPreset(p);if(p!=='custom')setRange(naturalDateRange(Number(p)))}} />
      {preset === 'custom' && <><input aria-label="开始日期" type="date" value={range.from} max={range.to} onChange={e=>setRange({...range,from:e.target.value})}/><input aria-label="结束日期" type="date" value={range.to} min={range.from} onChange={e=>setRange({...range,to:e.target.value})}/></>}
      <span>北京时间自然日 · 排除已知内部账号</span></Space>
    <Tabs items={[
      {key:'course',label:'课程热度',children:<Card extra={<Checkbox checked={includeReview} onChange={e=>setIncludeReview(e.target.checked)}>包含复习</Checkbox>} title="课程实练排行"><Typography.Paragraph type="secondary">按实际练习记录统计；重复练习计入次数，无法关联课程的记录单列。打开人数来自客户端埋点，可能漏报，且此排行不包含没有练习记录的课程。</Typography.Paragraph><Section<{rows:Course[] | null;opens:Array<{id:string;people:number}> | null;openError:boolean}> url={`/api/admin/content-analytics?section=course&${query}&includeReview=${includeReview ? 1 : 0}`}>{d=><>{d.openError && <Alert type="warning" showIcon message="课程打开人数加载失败" />}{d.rows === null ? <Alert type="error" showIcon message="课程练习排行加载失败" /> : <><Table scroll={{ x: "max-content" }} rowKey={r=>r.id ?? 'unknown'} dataSource={d.rows} columns={[{title:'课程',render:(_,r:Course)=>r.id?<a onClick={()=>setSelectedCourse(r)}>{r.title}{r.deletedAt?'（已删除）':''}</a>:'无法归因'},{title:'实练人数',dataIndex:'people'},{title:'练习次数',dataIndex:'count'},{title:'打开人数（埋点）',dataIndex:'openPeople',render:(v:number|null)=>v ?? '—'}]} />{selectedCourse && <CourseDetail course={selectedCourse} query={`${query}&includeReview=${includeReview ? 1 : 0}`}/>}</>}{d.opens && <><Typography.Title level={5}>课程打开人数（埋点）</Typography.Title><Typography.Paragraph type="secondary">包括有打开但无练习的课程；缺失埋点不代表没有打开。</Typography.Paragraph><Table scroll={{ x: "max-content" }} rowKey="id" dataSource={d.opens} columns={[{title:'课程',render:(_,r)=><Link href={`/admin/courses/${encodeURIComponent(r.id)}`}>{d.rows?.find(c=>c.id===r.id)?.title ?? r.id}</Link>},{title:'打开人数（估计）',dataIndex:'people'}]} /></>}</>}</Section></Card>},
      {key:'module',label:'模块热度',children:<Card title="模块页面访问"><Typography.Paragraph type="secondary">仅表示页面访问，不代表功能使用或使用时长；访客优先按访客标识去重，缺失时回退账号或会话，可能存在重复与漏报。匿名访问无法识别是否属于内部账号，因此保留；没有埋点不等于没有访问。其他包含登录、定价等未单独分类的全站页面。</Typography.Paragraph><Section<{from:string;to:string;rows:Module[] | null;trend:Array<{module:string;date:string;views:number}> | null}> url={`/api/admin/content-analytics?section=module&${query}`}>{d=><>{d.trend === null ? <Alert type="error" message="模块趋势加载失败" /> : d.trend.length === 0 ? <Alert type="info" message="暂无页面访问埋点；这不代表没有访问" /> : (() => { const options = Array.from(new Set(d.trend.map(r=>r.module))); const active = options.includes(selectedModule) ? selectedModule : options[0]; return <><Segmented value={active} options={options} onChange={v=>setSelectedModule(String(v))}/><TrendChart title={`模块访问趋势 · ${active}页面浏览次数`} rows={fillDailyCounts(d.trend!.filter(r=>r.module===active).map(r=>({date:r.date,count:r.views})),d.from,d.to).map(r=>({date:r.date,value:r.count}))}/></> })()}{d.rows === null ? <Alert type="error" message="模块排行加载失败" /> : <Table scroll={{ x: "max-content" }} rowKey="module" dataSource={d.rows} columns={[{title:'模块',dataIndex:'module'},{title:'访问人数（估计）',dataIndex:'people'},{title:'页面浏览次数',dataIndex:'views'},{title:'缺少标识的事件',dataIndex:'missing'}]} />}</>}</Section></Card>},
      {key:'users',label:'用户画像',children:<Card title="学习行为画像"><Typography.Paragraph type="secondary">练习活跃来自数据库。新用户指统计区间内注册的用户，老用户指区间之前注册的用户；会员与合伙人可以重叠，身份与注册来源为当前用户快照。</Typography.Paragraph><Section<Portrait> url={`/api/admin/content-analytics?section=users&${query}`}>{d=><>
        {d.total === null ? <Alert type="error" message="身份分布加载失败" /> : <Typography.Paragraph>用户总数 {d.total} · 有效会员 {d.members} · 合伙人 {d.partners}</Typography.Paragraph>}
        <Typography.Title level={5}>活跃天数分布</Typography.Title>{d.frequency === null ? <Alert type="error" message="活跃天数加载失败" /> : <Typography.Paragraph>1 天：{d.frequency[0]} · 2–3 天：{d.frequency[1]} · 4–6 天：{d.frequency[2]} · 7 天以上：{d.frequency[3]}</Typography.Paragraph>}
        <Typography.Title level={5}>注册来源</Typography.Title>{d.sources === null ? <Alert type="error" message="注册来源加载失败" /> : <Table scroll={{ x: "max-content" }} rowKey="channel" dataSource={d.sources} pagination={false} columns={[{title:'来源',dataIndex:'channel'},{title:'人数',dataIndex:'count'}]}/>}
        {d.trend === null ? <Alert type="error" message="学习活跃趋势加载失败" /> : <><TrendChart title="每日学习活跃人数" rows={fillDailyCounts(d.trend.map(r=>({date:r.date,count:r.newUsers+r.oldUsers})),range.from,range.to).map(r=>({date:r.date,value:r.count}))}/><Typography.Title level={5}>每日新老用户学习活跃</Typography.Title><Table scroll={{ x: "max-content" }} rowKey="date" dataSource={d.trend} columns={[{title:'日期',dataIndex:'date'},{title:'新用户',dataIndex:'newUsers'},{title:'老用户',dataIndex:'oldUsers'}]}/></>}
      </>}</Section></Card>},
    ]}/></div>
}
