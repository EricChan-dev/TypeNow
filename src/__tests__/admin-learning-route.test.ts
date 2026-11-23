import { describe, it, expect, vi } from 'vitest'
vi.mock('@/lib/admin-auth', () => ({ requireAdmin: vi.fn() }))
vi.mock('@/lib/db', () => ({ db: null }))
import { requireAdmin } from '@/lib/admin-auth'
import { GET } from '../app/api/admin/users/[id]/learning/route'

describe('用户学习概况接口', () => {
  it('未授权时不访问用户学习数据', async () => {
    vi.mocked(requireAdmin).mockResolvedValueOnce(Response.json({error:'unauthorized'}, {status:401}) as never)
    const response = await GET(new Request('http://localhost/api/admin/users/u/learning'), {params:Promise.resolve({id:'u'})})
    expect(response.status).toBe(401)
  })
})
