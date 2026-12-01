import { apiReply } from './io';

export type CloudEnv = {
  DB?: D1Database;
  BUCKET?: R2Bucket;
  PIKSO_API_KEY?: string;
  LUMA_CLOUD_ENABLED?: string;
  LUMA_CLOUD_DAILY_UNITS?: string;
  LUMA_CLOUD_VISITOR_UNITS?: string;
  LUMA_CLOUD_CONCURRENCY?: string;
  LUMA_CLOUD_QUEUE_LIMIT?: string;
  LUMA_GENERATION_QUEUE?: Queue<{ id: string }>;
};

export const jobIdPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
export const jobTokenHeader = 'X-Luma-Job-Token';
export const jobLifetimeMs = 60 * 60 * 1000;
export const editInputKey = (id: string) => 'edit-inputs/' + id;
const dayMs = 86_400_000;
const encoder = new TextEncoder();
const objectKey = (id: string) => 'edit-results/' + id;

export type JobIdentity = { id: string; token: string };
export type Operation = { id: string; tracked: boolean; requestId: string };
type Row = {
  id: string; state: 'staging' | 'queued' | 'running' | 'succeeded' | 'failed' | 'expired';
  lease_until: number; expires_at: number;
  model: string | null; requested_size: string | null; failure: string | null;
};

export function cloudReady(env: CloudEnv) {
  return env.LUMA_CLOUD_ENABLED !== '0' && !!env.PIKSO_API_KEY && !!env.DB;
}

export function cap(value: string | undefined, fallback: number, upper: number) {
  if (!value?.trim()) return fallback;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? Math.min(parsed, upper) : fallback;
}

const hex = (bytes: ArrayBuffer) => [...new Uint8Array(bytes)].map(value => value.toString(16).padStart(2, '0')).join('');
const hash = async (text: string) => hex(await crypto.subtle.digest('SHA-256', encoder.encode(text)));

async function actorKey(key: string, day: string, request: Request) {
  const signing = await crypto.subtle.importKey('raw', encoder.encode(key),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', signing, encoder.encode(day + '|' + (request.headers.get('CF-Connecting-IP') ?? 'shared'))));
}

function retryAfterDay(now: number) {
  return String(Math.ceil((dayMs - now % dayMs) / 1000));
}

export function getJobIdentity(request: Request, id: string): JobIdentity | null {
  const token = request.headers.get(jobTokenHeader) ?? '';
  if (!jobIdPattern.test(id) || !jobIdPattern.test(token)) return null;
  return { id, token };
}

export function unavailable() {
  return apiReply({ error: '云端服务暂不可用，仍可使用本地调色与构图。', code: 'cloud_unavailable' }, 503);
}

export function logOperation(requestId: string, type: string, state: string, startedAt: number) {
  console.log(JSON.stringify({ requestId, operation: type, state, durationMs: Date.now() - startedAt }));
}

export async function reserveOperation(env: CloudEnv, request: Request, kind: 'standard' | 'high' | 'vision', job?: JobIdentity, queue = false): Promise<Operation | Response> {
  if (!cloudReady(env) || !env.DB || !env.PIKSO_API_KEY) return unavailable();
  if ((job && !env.BUCKET) || (queue && (!job || !env.LUMA_GENERATION_QUEUE))) return unavailable();
  const id = job?.id ?? crypto.randomUUID();
  const requestId = crypto.randomUUID();
  const now = Date.now();
  const day = new Date(now).toISOString().slice(0, 10);
  const units = kind === 'high' ? 3 : 1;
  const active = queue ? cap(env.LUMA_CLOUD_QUEUE_LIMIT, 16, 80) : cap(env.LUMA_CLOUD_CONCURRENCY, 4, 50);
  const capacity = queue ? "state IN ('staging', 'queued') AND expires_at > ?" : "state = 'running' AND lease_until > ?";
  const daily = cap(env.LUMA_CLOUD_DAILY_UNITS, 80, 5000);
  const visitor = cap(env.LUMA_CLOUD_VISITOR_UNITS, 12, 500);
  try {
    const tokenHash = job ? await hash(job.token) : '';
    const actor = await actorKey(env.PIKSO_API_KEY, day, request);
    const claim = await env.DB.prepare(`
      INSERT INTO cloud_operation (id, token_hash, day, actor, kind, units, state, started_at, lease_until, expires_at)
      SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
      WHERE (SELECT COALESCE(SUM(units), 0) FROM cloud_operation WHERE day = ?) + ? <= ?
        AND (SELECT COALESCE(SUM(units), 0) FROM cloud_operation WHERE day = ? AND actor = ?) + ? <= ?
        AND (SELECT COUNT(*) FROM cloud_operation WHERE ${capacity}) < ?
      ON CONFLICT(id) DO NOTHING
    `).bind(id, tokenHash, day, actor, kind, units, queue ? 'staging' : 'running', now, now + (queue ? 30_000 : kind === 'vision' ? 25_000 : 205_000),
      now + jobLifetimeMs, day, units, daily, day, actor, units, visitor, now, active).run();
    if (claim.meta.changes) return { id, tracked: !!job, requestId };
    if (job && await env.DB.prepare('SELECT id FROM cloud_operation WHERE id = ? AND token_hash = ?').bind(id, tokenHash).first()) {
      return apiReply({ error: '此任务已登记，请查看处理状态。', code: 'job_exists', requestId }, 409);
    }
    const totals = await env.DB.prepare(`SELECT COALESCE(SUM(units), 0) AS total,
      COALESCE(SUM(CASE WHEN actor = ? THEN units ELSE 0 END), 0) AS visitor
      FROM cloud_operation WHERE day = ?`).bind(actor, day).first<{total: number; visitor: number}>();
    const exhausted = totals && (totals.total + units > daily || totals.visitor + units > visitor);
    return apiReply({ error: exhausted ? '今天的云端试用额度已用完。' : '云端同时处理中，请稍后再试。', code: exhausted ? 'daily_quota' : 'cloud_busy', requestId },
      429, { 'Retry-After': exhausted ? retryAfterDay(now) : '15' });
  } catch {
    logOperation(requestId, kind, 'quota_store_unavailable', now);
    return unavailable();
  }
}

export async function finishOperation(env: CloudEnv, op: Operation, result?: { bytes: Uint8Array<ArrayBuffer>; mime: string; model: string; requestedSize: string }, failure?: string) {
  if (!env.DB) return;
  if (op.tracked && result) {
    if (!env.BUCKET) throw new Error('Missing result bucket');
    await env.BUCKET.put(objectKey(op.id), result.bytes, { httpMetadata: { contentType: result.mime } });
  }
  await env.DB.prepare("UPDATE cloud_operation SET state=?, model=?, requested_size=?, failure=? WHERE id=? AND state='running'")
    .bind(failure ? 'failed' : 'succeeded', result?.model ?? null, result?.requestedSize ?? null, failure ?? null, op.id).run();
}

export async function clearExpiredOperations(env: CloudEnv, now = Date.now()) {
  if (!env.DB) return;
  if (env.BUCKET) {
    const { results: oldMedia } = await env.DB.prepare("SELECT id FROM cloud_operation WHERE state='succeeded' AND token_hash!='' AND expires_at < ? LIMIT 32")
      .bind(now).all<{id: string}>();
    if (oldMedia.length) {
      await env.BUCKET.delete(oldMedia.map(row => objectKey(row.id)));
      await env.DB.batch(oldMedia.map(row => env.DB!.prepare("UPDATE cloud_operation SET state='expired' WHERE id=?").bind(row.id)));
    }
  }
  // Keep current-day rows for accounting even when their media is no longer serveable.
  const cutoff = new Date(now).toISOString().slice(0, 10);
  const { results } = await env.DB.prepare('SELECT id, token_hash FROM cloud_operation WHERE expires_at < ? AND day < ? LIMIT 32')
    .bind(now, cutoff).all<{id: string; token_hash: string}>();
  if (env.BUCKET) {
    const objects = results.filter(row => row.token_hash).flatMap(row => [objectKey(row.id), editInputKey(row.id)]);
    if (objects.length) await env.BUCKET.delete(objects);
  }
  if (results.length) {
    await env.DB.batch(results.map(row => env.DB!.prepare('DELETE FROM cloud_operation WHERE id = ? AND expires_at < ?').bind(row.id, now)));
  }
}

export async function getGenerationJob(request: Request, env: CloudEnv, id: string, file: boolean) {
  if (request.method !== 'GET') return apiReply({ error: '请求方法不支持。', code: 'method_not_allowed' }, 405);
  const job = getJobIdentity(request, id);
  if (!job || !env.DB) return apiReply({ error: '找不到这次生成。', code: 'job_not_found' }, 404);
  try {
    const row = await env.DB.prepare('SELECT id,state,lease_until,expires_at,model,requested_size,failure FROM cloud_operation WHERE id = ? AND token_hash = ?')
      .bind(id, await hash(job.token)).first<Row>();
    if (!row) return apiReply({ error: '找不到这次生成。', code: 'job_not_found' }, 404);
    if (row.state === 'expired' || row.expires_at <= Date.now()) return apiReply({ error: '成片恢复期限已过。', code: 'job_expired' }, 410);
    const timedOut = row.state === 'running' && row.lease_until <= Date.now();
    const lostUpload = row.state === 'staging' && row.lease_until <= Date.now();
    if (!file) {
      const state = timedOut || lostUpload ? 'failed' : row.state === 'staging' ? 'queued' : row.state;
      return apiReply({ id, state, model: row.model, requestedSize: row.requested_size,
        error: lostUpload ? '上传未完成，可以重新提交。' : timedOut ? '处理连接已结束，可以重新生成。' : row.failure });
    }
    if (row.state !== 'succeeded' || !env.BUCKET) return apiReply({ error: '暂没有可下载成片。', code: 'result_unavailable' }, 404);
    const image = await env.BUCKET.get(objectKey(id));
    if (!image) return apiReply({ error: '找不到成片。', code: 'result_unavailable' }, 404);
    return new Response(image.body, { headers: {
      'Content-Type': image.httpMetadata?.contentType ?? 'application/octet-stream',
      'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
    } });
  } catch {
    return unavailable();
  }
}
