import { redirect } from "next/navigation"
import { getCurrentUser } from "@/lib/auth/user"
import { ReviewClient } from "@/components/home/ReviewClient"

interface ReviewSessionSearchParams {
  courseId?: string | string[]
  lessonId?: string | string[]
}

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value
}

export default async function ReviewSessionPage({
  searchParams,
}: {
  searchParams: Promise<ReviewSessionSearchParams>
}) {
  const user = await getCurrentUser()
  if (!user) redirect("/login")
  const params = await searchParams

  return (
    <ReviewClient
      courseId={firstParam(params.courseId)}
      lessonId={firstParam(params.lessonId)}
    />
  )
}
