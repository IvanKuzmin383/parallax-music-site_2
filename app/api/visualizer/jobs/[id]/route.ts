import { NextResponse, type NextRequest } from "next/server"
import { cancelJob, getJob } from "../../../../../lib/visualizer-jobs"
import { jobResponse, type JobParams } from "../response"

export const runtime = "nodejs"

export async function GET(request: NextRequest, { params }: JobParams) {
  const { id } = await params
  return jobResponse(request, async owner => NextResponse.json(await getJob(owner, id)))
}

export async function DELETE(request: NextRequest, { params }: JobParams) {
  const { id } = await params
  return jobResponse(request, async owner => NextResponse.json(await cancelJob(owner, id)))
}
