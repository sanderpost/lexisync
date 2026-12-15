/**
 * P2-12: turn a task-store result into the dashboard JSON or the /api/v1 JSON.
 */
import { NextResponse } from 'next/server';
import { apiError, apiOk } from '@/lib/api';
import type { TaskFailure, TaskOk } from '@/lib/task-store';

export function sessionResult(result: TaskOk<unknown> | TaskFailure) {
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json(result.body, { status: result.status });
}

export function v1Result(result: TaskOk<unknown> | TaskFailure) {
  if (!result.ok) return apiError(result.code, result.error, result.status);
  return apiOk(result.body, { status: result.status });
}
