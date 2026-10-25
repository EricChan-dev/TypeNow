import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { getSession } from "@/app/actions/auth"
import { upsertReviewQueue } from "@/lib/review-queue"

export async function POST(request: Request) {
  const session = await getSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  let body: { sentenceId?: string; forceReset?: boolean }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 })
  }

  const { sentenceId, forceReset } = body
  if (!sentenceId) return NextResponse.json({ error: "sentenceId required" }, { status: 400 })

  const result = await upsertReviewQueue(db, {
    userId: session.userId,
    sentenceId,
    forceReset,
  })

  if (result.reset) {
    return NextResponse.json({ success: true, alreadyQueued: true, reset: true })
  }
  if (!result.inserted) {
    return NextResponse.json({ success: true, alreadyQueued: true })
  }

  return NextResponse.json({ success: true })
}
