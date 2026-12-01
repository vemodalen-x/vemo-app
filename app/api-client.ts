import {
  apiPaths, type ApiError, type CopilotConfig, type GenerationInput,
  type GenerationResult, type GenerationStatus, type VisionInput, type VisionResult,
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

export async function generateImage(input: GenerationInput) {
  const body = new FormData();
  body.set('original', input.original, 'original.jpg');
  body.set('reference', input.reference, 'reference.jpg');
  body.set('recipe', input.recipe);
  body.set('adjust', JSON.stringify(input.adjust));
  body.set('preset', input.preset);
  body.set('width', String(input.width));
  body.set('height', String(input.height));
  const result = await requestJson<GenerationResult>(apiPaths.generate, { method: 'POST', body });
  if (typeof result.image !== 'string' || !result.image) throw new Error('生成服务没有返回可显示的成片。');
  return result;
}

export async function requestVision(input: VisionInput, signal: AbortSignal) {
  const result = await requestJson<VisionResult>(apiPaths.copilotVision, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
    signal,
  });
  const notes = parseCloudNotes(result.notes);
  if (!notes) throw new Error('没有收到可用的云端结果。');
  return notes;
}
