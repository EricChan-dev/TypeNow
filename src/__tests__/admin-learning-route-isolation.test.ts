import { beforeEach, describe, expect, it, vi } from 'vitest'

const mock = vi.hoisted(() => ({ results: [] as Array<unknown>, requireAdmin: vi.fn() }))
vi.mock('@/lib/admin-auth', () => ({ requireAdmin: mock.requireAdmin }))
vi.mock('@/lib/db', () => ({ db: { select: () => {
  const result = mock.results.shift()
  const query: Record<string, unknown> = {}
  for (const method of ['from', 'where', 'leftJoin', 'groupBy', 'orderBy', 'limit']) query[method] = () => query
  query.then = (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) => result instanceof Error ? Promise.reject(result).then(resolve, reject) : Promise.resolve(result).then(resolve, reject)
  return query
} } }))
import { GET } from '../app/api/admin/users/[id]/learning/route'

beforeEach(() => { mock.results = []; mock.requireAdmin.mockResolvedValue({ userId: 'admin' }) })
const request = () => GET(new Request('http://localhost/api/admin/users/u/learning?year=2024'), { params: Promise.resolve({ id: 'u' }) })

describe('用户学习概况局部故障', () => {
  it('不存在的用户返回 404，不执行统计查询', async () => {
    mock.results = [[]]
    const response = await request()
    expect(response.status).toBe(404)
    expect(mock.results).toEqual([])
  })
  it('年度查询失败不丢失累计指标及课程', async () => {
    mock.results = [[{id:'u'}], [{practiceCount:4,sentenceCount:2,learningDays:1,lastPracticedAt:null}], new Error('daily failure'), [{id:'c',title:'课程',deletedAt:null,count:4,lastPracticedAt:null}]]
    const response = await request()
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ stats:{practiceCount:4,courseCount:1},daily:null,courses:[{id:'c',count:4}] })
  })
  it('累计查询失败时仍显示热力图和课程列表', async () => {
    mock.results = [[{id:'u'}], new Error('totals failure'), [{date:'2024-01-01',count:2}], [{id:'c',title:'课程',deletedAt:null,count:2,lastPracticedAt:null}]]
    const response = await request()
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({stats:null,courseCount:1,daily:[{date:'2024-01-01',count:2}],courses:[{id:'c'}]})
  })
  it('课程查询失败不伪装为零，不隐藏热力图', async () => {
    mock.results = [[{id:'u'}], [{practiceCount:2,sentenceCount:1,learningDays:1,lastPracticedAt:null}], [{date:'2024-01-01',count:2}], new Error('course failure')]
    const response = await request()
    expect(await response.json()).toMatchObject({stats:{practiceCount:2,courseCount:null},daily:[{date:'2024-01-01',count:2}],courses:null})
  })
})
