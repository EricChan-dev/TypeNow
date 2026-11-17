import { describe, it, expect, vi } from 'vitest'
vi.mock('@/lib/admin-auth', () => ({ requireAdmin: vi.fn() }))
vi.mock('@/lib/db', () => ({ db: null }))
import { requireAdmin } from '@/lib/admin-auth'
import { GET } from '../app/api/admin/content-analytics/route'

describe('内容分析接口', () => {
  it('拒绝未授权访问', async () => {
    vi.mocked(requireAdmin).mockResolvedValueOnce(Response.json({error:'unauthorized'}, {status:401}) as never)
    expect((await GET(new Request('http://localhost/api/admin/content-analytics?section=course'))).status).toBe(401)
  })
})
