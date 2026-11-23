import { describe, expect, it } from 'vitest'
import { normalizePageModule, naturalDateRange, fillDailyCounts, optionalAnalytics } from '@/lib/admin-content-analytics'

describe('后台内容分析口径', () => {
  it('将动态页面归入同一模块', () => {
    expect(normalizePageModule('/home/animation/abc?lesson=123')).toBe('视频跟练')
    expect(normalizePageModule('/home/animation/def')).toBe('视频跟练')
    expect(normalizePageModule('/home/wordbook')).toBe('单词本')
    expect(normalizePageModule('/home/animation?lesson=abc')).toBe('视频跟练')
    expect(normalizePageModule('/home/animation/#player')).toBe('视频跟练')
    expect(normalizePageModule('/home/unknown')).toBe('其他')
  })
  it('客户端埋点查询失败不掩盖业务数据，且不伪装成零', async () => {
    expect(await optionalAnalytics(Promise.reject(new Error('offline')))).toEqual({ data: null, error: true })
    expect(await optionalAnalytics(Promise.resolve([]))).toEqual({ data: [], error: false })
  })
  it('按上海自然日生成近七天边界', () => {
    expect(naturalDateRange(7, new Date('2026-11-16T16:00:00Z'))).toEqual({ from: '2026-11-11', to: '2026-11-17' })
  })
  it('拒绝无效、倒序及超过上限的补零日期，避免无限循环', () => {
    expect(() => fillDailyCounts([], '2024-02-30', '2024-03-02')).toThrow()
    expect(() => fillDailyCounts([], '2024-02-02', '2024-02-01')).toThrow()
    expect(() => fillDailyCounts([], '2020-01-01', '2024-01-01')).toThrow()
    expect(() => naturalDateRange(0)).toThrow()
  })
  it('日期范围补零且重复日期累加', () => {
    expect(fillDailyCounts([{date:'2026-11-16',count:2},{date:'2026-11-16',count:3}], '2026-11-15', '2026-11-17')).toEqual([
      {date:'2026-11-15',count:0},{date:'2026-11-16',count:5},{date:'2026-11-17',count:0},
    ])
  })
})
