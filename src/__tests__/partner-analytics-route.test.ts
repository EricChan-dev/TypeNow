import {beforeEach,describe,expect,it,vi} from 'vitest'
const state=vi.hoisted(()=>({session:{userId:7} as {userId:number}|null,partner:true,missing:false,fail:false,queries:[] as unknown[],results:[] as unknown[][]}))
vi.mock('@/lib/auth/session',()=>({getSession:vi.fn(async()=>state.session)}))
vi.mock('@/lib/db',()=>({db:{select:()=>({from:()=>({where:()=>({limit:async()=>state.missing?[]:[{isPartner:state.partner}]})})}),execute:async(query:unknown)=>{state.queries.push(query);if(state.fail)throw new Error('secret database detail');return [state.results.shift()??[],[]]}}}))
import {GET} from '@/app/api/partner/analytics/route'
import { MySqlDialect } from 'drizzle-orm/mysql-core'
import type { SQL } from 'drizzle-orm'
const request=(query='')=>new Request(`http://localhost/api/partner/analytics?${query}`)
describe('partner analytics route',()=>{
 beforeEach(()=>{state.session={userId:7};state.partner=true;state.missing=false;state.fail=false;state.queries=[];state.results=[]})
 it('requires authentication',async()=>{state.session=null;expect((await GET(request())).status).toBe(401)})
 it.each([true,false])('rejects missing or nonpartner accounts (%s)',async missing=>{state.missing=missing;state.partner=false;expect((await GET(request())).status).toBe(403)})
 it('rejects invalid input before aggregate queries',async()=>{expect((await GET(request('range=custom'))).status).toBe(400);expect(state.queries).toHaveLength(0)})
 it('sanitizes database failure',async()=>{state.fail=true;const response=await GET(request());expect(response.status).toBe(500);expect(await response.text()).not.toContain('secret')})
 it('returns private aggregates and preserves invites under trade filter',async()=>{
 state.results=[[{day:'2026-01-01',type:'member_first',incomeFen:'200',orderCount:'1',clawedBackFen:'50'},{day:'2026-01-01',type:'partner_purchase',incomeFen:800,orderCount:1,clawedBackFen:0}],[{day:'2026-01-01',inviteCount:'4',paidInviteCount:'1'}]]
 const response=await GET(request('range=custom&from=2026-01-01&to=2026-01-02&type=member_first'))
 expect(response.headers.get('Cache-Control')).toBe('private, no-store')
 expect((await response.json()).summary).toEqual({incomeFen:200,orderCount:1,clawedBackFen:50,inviteCount:4,paidInviteCount:1,conversionRate:0.25})
 expect(state.queries).toHaveLength(2)
 const dialect = new MySqlDialect()
 const [trade,invite] = state.queries.map(query=>dialect.sqlToQuery(query as SQL))
 expect(trade.params).toEqual([7,'2026-01-01 00:00:00','2026-01-03 00:00:00'])
 expect(invite.params).toEqual([7,7,'2026-01-01 00:00:00','2026-01-03 00:00:00'])
 expect(trade.sql).toContain('c.partner_id = ?')
 expect(invite.sql).toContain('u.referred_by = ?')
 expect(invite.sql).toContain('pc.partner_id = ?')
 expect(trade.sql + invite.sql).not.toMatch(/withdrawal|payment_refunds|CONVERT_TZ|UPDATE|INSERT|DELETE/i)
 })
})
