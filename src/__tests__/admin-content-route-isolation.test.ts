import { beforeEach, describe, expect, it, vi } from 'vitest'
const mock = vi.hoisted(() => ({ results: [] as unknown[], requireAdmin: vi.fn() }))
vi.mock('@/lib/admin-auth', () => ({ requireAdmin: mock.requireAdmin }))
vi.mock('@/lib/db', () => ({ db: { select: () => {
  const result = mock.results.shift()
  const query: Record<string, unknown> = {}
  for (const method of ['from', 'where', 'innerJoin', 'leftJoin', 'groupBy', 'orderBy']) query[method] = () => query
  query.then = (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) => result instanceof Error ? Promise.reject(result).then(resolve, reject) : Promise.resolve(result).then(resolve, reject)
  return query
} } }))
import { GET } from '../app/api/admin/content-analytics/route'
beforeEach(() => { mock.requireAdmin.mockResolvedValue({ userId:'admin' }); mock.results = [] })
describe('内容分析局部失败', () => {
  it('无效分析类型与不完整日期拒绝请求', async () => {
    for (const query of ['section=bad', 'section=course&from=', 'section=users&from=2024-03-01&to=2024-02-01']) {
      const response = await GET(new Request(`http://localhost/api/admin/content-analytics?${query}`))
      expect(response.status).toBe(400)
    }
  })
  it('拒绝不存在的日期及超过 366 天的范围', async () => {
    for (const dates of ['from=2024-02-30&to=2024-03-02', 'from=2023-01-01&to=2024-01-02']) {
      const response = await GET(new Request(`http://localhost/api/admin/content-analytics?section=course&${dates}`))
      expect(response.status).toBe(400)
    }
  })
  it('练习查询失败时保留课程打开事件指标', async () => {
    mock.results = [new Error('practice failure'), [{id:'c',people:3}]]
    const response = await GET(new Request('http://localhost/api/admin/content-analytics?section=course&from=2024-01-01&to=2024-01-07'))
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({practiceError:true,rows:null,opens:[{id:'c',people:3}]})
  })
  it('课程打开事件查询失败不丢失真实练习排行', async () => {
    mock.results = [[{id:'c',title:'课程',deletedAt:null,people:2,count:4}], new Error('opens failure')]
    const response = await GET(new Request('http://localhost/api/admin/content-analytics?section=course&from=2024-01-01&to=2024-01-07'))
    expect(await response.json()).toMatchObject({openError:true,rows:[{id:'c',people:2,count:4,openPeople:null}]})
  })
  it('模块趋势失败时仍能查看访问排行', async () => {
    mock.results = [[{module:'视频跟练',views:3,people:2,missing:0}], new Error('trend failure')]
    const response = await GET(new Request('http://localhost/api/admin/content-analytics?section=module&from=2024-01-01&to=2024-01-07'))
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({rows:[{module:'视频跟练',views:3}],trend:null})
  })
  it('课时排行失败时仍能查看课程趋势', async () => {
    mock.results = [[{date:'2024-01-01',people:2}], new Error('lesson failure')]
    const response = await GET(new Request('http://localhost/api/admin/content-analytics?section=course&courseId=c&from=2024-01-01&to=2024-01-07'))
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({daily:[{date:'2024-01-01',people:2}],lessons:null})
  })
  it('会员和合伙人可以重叠且过期会员不计入有效会员', async () => {
    mock.results = [[], [], [{member:1,expiry:null,partner:1,count:2},{member:1,expiry:new Date('2020-01-01'),partner:1,count:3},{member:0,expiry:null,partner:0,count:1}], []]
    const response = await GET(new Request('http://localhost/api/admin/content-analytics?section=users&from=2024-01-01&to=2024-01-07'))
    expect(await response.json()).toMatchObject({members:2,partners:5,total:6})
  })
  it('同一个未知注册来源的空串和 null 会合并', async () => {
    mock.results = [[], [], [], [{channel:null,count:2},{channel:'',count:3},{channel:'wechat',count:4}]]
    const response = await GET(new Request('http://localhost/api/admin/content-analytics?section=users&from=2024-01-01&to=2024-01-07'))
    const body = await response.json()
    expect(body.sources).toEqual([{channel:'未知',count:5},{channel:'wechat',count:4}])
  })
  it('注册来源查询失败时保留其他统计并报告失败', async () => {
    mock.results = [[{date:'2024-01-01',newUsers:1,oldUsers:2}], [{user:'u',days:2}], [{member:1,expiry:null,partner:1,count:3}], new Error('source failure')]
    const response = await GET(new Request('http://localhost/api/admin/content-analytics?section=users&from=2024-01-01&to=2024-01-07'))
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({trend:[{newUsers:1,oldUsers:2}], frequency:[0,1,0,0],members:3,partners:3,total:3,sources:null})
  })
})
