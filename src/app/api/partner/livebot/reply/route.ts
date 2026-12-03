import { handleLivebotPost } from "@/lib/livebot/reply-handler"

export async function POST(request: Request) {
  return handleLivebotPost(request)
}
