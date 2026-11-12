/** Validate persisted transfer identity and money before any provider I/O. */
export function validPersistedTransferPlan(
  amount: number,
  bills: ReadonlyArray<{ seq: number; amount: number; outBillNo: string }>,
): boolean {
  if (!Number.isSafeInteger(amount) || amount <= 0 || bills.length === 0) return false
  const sequences = new Set<number>()
  const references = new Set<string>()
  let total = 0
  for (const bill of bills) {
    if (!Number.isSafeInteger(bill.seq) || bill.seq < 1 || bill.seq > bills.length || sequences.has(bill.seq)) return false
    if (!/^[a-zA-Z0-9]{1,32}$/.test(bill.outBillNo) || references.has(bill.outBillNo)) return false
    if (!Number.isSafeInteger(bill.amount) || bill.amount <= 0) return false
    sequences.add(bill.seq)
    references.add(bill.outBillNo)
    total += bill.amount
    if (!Number.isSafeInteger(total)) return false
  }
  return total === amount
}
