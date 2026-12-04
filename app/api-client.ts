import {
  apiPaths, type ApiError, type CopilotConfig,
  type GenerationStatus, type VisionInput, type VisionResult,
} from '../domain/api-contract';
import { parseCloudNotes } from '../domain/cloud-notes';

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, init);
  const result = await response.json().catch(() => null) as T | ApiError | null;
  if (!response.ok || !result) {
    const error = result && typeof result === 'object' && 'error' in result && typeof result.error === 'string'
      ? result.error : undefined;
    throw new Error(error || '未收到可用的服务结果，请稍后重试。');
  }
  return result as T;
}

export function getGenerationStatus(signal?: AbortSignal) {
  return requestJson<GenerationStatus>(apiPaths.status, { signal });
}

export function getCopilotConfig(signal?: AbortSignal) {
  return requestJson<CopilotConfig>(apiPaths.copilotConfig, { signal });
}

export async function requestVisionResult(input: VisionInput, signal: AbortSignal) {
  const result = await requestJson<VisionResult>(apiPaths.copilotVision, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
    signal,
  });
  const notes = parseCloudNotes(result.notes);
  if (!notes) throw new Error('没有收到可用的云端结果。');
  return {...result,notes};
}

export async function requestVision(input:VisionInput,signal:AbortSignal){
  return (await requestVisionResult(input,signal)).notes;
}
