import { describe, expect, it } from 'vitest'
import { parseAnalyticsQuery, analyticsBucket, buildAnalyticsResponse } from '@/lib/partner-analytics'
const now = new Date('2026-11-19T16:00:00Z')
describe('partner analytics', () => {
  it('resolves inclusive Shanghai presets', () => {
    expect(parseAnalyticsQuery(new URLSearchParams('range=last7'), now).range).toMatchObject({from:'2026-11-14',to:'2026-11-20'})
    expect(parseAnalyticsQuery(new URLSearchParams('range=lastMonth'), now).range).toMatchObject({from:'2026-10-01',to:'2026-10-31'})
  })
  it.each(['range=custom&from=2026-02-30&to=2026-03-01','range=custom&from=2026-11-20&to=2026-11-19','range=custom&from=2024-01-01&to=2026-01-01','range=custom&from=2026-11-20&to=2026-11-21','range=nope','granularity=nope','type=nope'])('rejects %s', query => {
    expect(()=>parseAnalyticsQuery(new URLSearchParams(query),now)).toThrow()
  })
  it('uses Monday week boundaries and month starts',()=>{
    expect(analyticsBucket('2026-11-01','week')).toBe('2026-10-26')
    expect(analyticsBucket('2026-11-19','month')).toBe('2026-11-01')
  })
  it('fills buckets and keeps invitation conversion independent of type',()=>{
    const query=parseAnalyticsQuery(new URLSearchParams('range=custom&from=2026-11-18&to=2026-11-20&type=member_first'),now)
    const result=buildAnalyticsResponse(query,[{day:'2026-11-19',type:'member_first',incomeFen:'200',orderCount:1,clawedBackFen:'90'},{day:'2026-11-19',type:'partner_purchase',incomeFen:900,orderCount:2,clawedBackFen:0}],[{day:'2026-11-18',inviteCount:4,paidInviteCount:1}])
    expect(result.summary).toEqual({incomeFen:200,orderCount:1,clawedBackFen:90,inviteCount:4,paidInviteCount:1,conversionRate:0.25})
    expect(result.series).toHaveLength(3)
    expect(result.series[2].incomeFen).toBe(0)
  })
})
