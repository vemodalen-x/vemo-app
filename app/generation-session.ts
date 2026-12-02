import type { Finish, FinishRevision } from '../domain/ai-finish';
import { apiPaths, type GenerationInput, type GenerationJob, type GenerationJobKey } from '../domain/api-contract';

export type SavedGeneration = GenerationJobKey & { grade: string; createdAt: number; finish?: Finish; revision?: FinishRevision };
const tokenHeader = 'X-Luma-Job-Token';
const storageKey = (project: string) => 'luma-generation:' + project;
const hour = 60 * 60 * 1000;

export class GenerationError extends Error {
  constructor(message: string, readonly status: number, readonly code?: string) {
    super(message);
  }
}

export function rememberGeneration(project: string, grade: string, finish: Finish, revision?: FinishRevision) {
  const value: SavedGeneration = { id: crypto.randomUUID(), token: crypto.randomUUID(), grade, createdAt: Date.now(), finish, revision };
  try { localStorage.setItem(storageKey(project), JSON.stringify(value)); } catch { /* This request can still work within the tab. */ }
  return value;
}

export function loadGeneration(project: string, grade: string): SavedGeneration | null {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey(project)) ?? 'null') as SavedGeneration | null;
    if (saved && saved.grade === grade && Date.now() - saved.createdAt < hour) return saved;
  } catch { /* Recovery is optional. */ }
  return null;
}

export function forgetGeneration(project: string, id: string) {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey(project)) ?? 'null') as SavedGeneration | null;
    if (saved?.id === id) localStorage.removeItem(storageKey(project));
  } catch { /* Recovery is optional. */ }
}

async function readJob(response: Response) {
  const data = await response.json().catch(() => null) as (Partial<GenerationJob> & {code?: string}) | null;
  if (!response.ok) throw new GenerationError(data?.error ?? '暂时无法连接成片服务。', response.status, data?.code);
  if (!data || !data.state || !['queued', 'running', 'succeeded', 'failed'].includes(data.state)) {
    throw new GenerationError('生成服务返回了未知状态。', 502);
  }
  return data as GenerationJob;
}

const jobPath = (job: GenerationJobKey) => apiPaths.generationJobs + '/' + job.id;
const auth = (job: GenerationJobKey) => ({ [tokenHeader]: job.token });

export async function submitGeneration(input: GenerationInput, job: GenerationJobKey) {
  const form = new FormData();
  form.set('original', input.original, 'original.jpg');
  form.set('reference', input.reference, 'reference.jpg');
  form.set('recipe', input.recipe);
  form.set('adjust', JSON.stringify(input.adjust));
  form.set('preset', input.preset);
  if (input.finish) form.set('finish', input.finish);
  if (input.revision) form.set('revision', input.revision);
  form.set('width', String(input.width));
  form.set('height', String(input.height));
  return readJob(await fetch(apiPaths.generate, { method: 'POST', headers: { ...auth(job), 'Idempotency-Key': job.id }, body: form }));
}

export async function readGeneration(job: GenerationJobKey, signal?: AbortSignal) {
  return readJob(await fetch(jobPath(job), { headers: auth(job), signal }));
}

export async function downloadGeneration(job: GenerationJobKey, signal?: AbortSignal) {
  const response = await fetch(jobPath(job) + '/result', { headers: auth(job), signal });
  if (!response.ok) throw new GenerationError('找不到可恢复的成片。', response.status);
  return response.blob();
}

export async function awaitGeneration(job: SavedGeneration, signal: AbortSignal) {
  for (;;) {
    const result = await readGeneration(job, signal);
    if (result.state !== 'running' && result.state !== 'queued') return result;
    await new Promise<void>((resolve, reject) => {
      const cancel = () => {clearTimeout(timer);reject(signal.reason);};
      const timer = setTimeout(() => {signal.removeEventListener('abort', cancel);resolve();}, 5000);
      if (signal.aborted) cancel();
      else signal.addEventListener('abort', cancel, { once: true });
    });
  }
}
