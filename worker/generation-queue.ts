import { generationPresets, isGenerationPreset, type GenerationPreset } from '../domain/generation-settings';
import { cap, clearExpiredOperations, cloudReady, editInputKey, finishOperation, jobIdPattern, logOperation, type CloudEnv, type Operation } from './cloud-budget';
import { runImageEdit } from './image-provider';
import { apiReply } from './io';

const redispatchMs = 180_000;

export async function enqueueImageEdit(env: CloudEnv, op: Operation, preset: GenerationPreset, requestedSize: string, form: FormData) {
  const started = Date.now();
  const { BUCKET, DB, LUMA_GENERATION_QUEUE: queue } = env;
  if (!BUCKET || !DB || !queue) return apiReply({ error: '后台队列暂不可用。', code: 'queue_unavailable' }, 503);
  const body = new Response(form);
  try {
    await BUCKET.put(editInputKey(op.id), await body.arrayBuffer(), {
      httpMetadata: { contentType: body.headers.get('Content-Type') ?? undefined },
      customMetadata: { preset, requestedSize, requestId: op.requestId },
    });
    const staged = await DB.prepare("UPDATE cloud_operation SET state='queued', lease_until=? WHERE id=? AND state='staging'")
      .bind(Date.now() + redispatchMs, op.id).run();
    if (!staged.meta.changes) throw new Error('Staging lease lost');
  } catch {
    await DB.prepare("UPDATE cloud_operation SET state='failed', failure=? WHERE id=? AND state='staging'")
      .bind('上传没有保存成功，请重新提交。', op.id).run().catch(() => {});
    await BUCKET.delete(editInputKey(op.id)).catch(() => {});
    logOperation(op.requestId, preset, 'queue_staging_failed', started);
    return apiReply({ error: '上传没有保存成功，请重新提交。', code: 'queue_staging_failed', requestId: op.requestId }, 503);
  }
  try {
    await queue.send({ id: op.id });
  } catch {
    // Inputs and the queued row are durable. The scheduled dispatcher retries.
    await DB.prepare("UPDATE cloud_operation SET lease_until=? WHERE id=? AND state='queued'")
      .bind(Date.now(), op.id).run().catch(() => {});
    logOperation(op.requestId, preset, 'queue_dispatch_deferred', started);
  }
  return apiReply({ id: op.id, state: 'queued', model: generationPresets[preset].model, requestedSize, error: null }, 202);
}

async function fetchInput(bucket: R2Bucket, id: string) {
  const file = await bucket.get(editInputKey(id));
  if (!file) return null;
  const { preset, requestedSize, requestId } = file.customMetadata ?? {};
  const contentType = file.httpMetadata?.contentType;
  if (!isGenerationPreset(preset) || !requestedSize || !requestId || !contentType) return null;
  const form = await new Response(file.body, { headers: { 'Content-Type': contentType } }).formData();
  return { preset, requestedSize, requestId, form };
}

async function consume(id: string, env: CloudEnv) {
  const { DB, BUCKET, PIKSO_API_KEY: key } = env;
  if (!DB || !BUCKET || !key || !cloudReady(env)) throw new Error('Queue bindings unavailable');
  const current = await DB.prepare('SELECT state, expires_at FROM cloud_operation WHERE id=?')
    .bind(id).first<{ state: string; expires_at: number }>();
  if (current?.state !== 'queued' || current.expires_at <= Date.now()) return 'done';
  const input = await fetchInput(BUCKET, id);
  if (!input) {
    await DB.prepare("UPDATE cloud_operation SET state='failed',failure=? WHERE id=? AND state='queued'")
      .bind('找不到任务原图，请重新提交。', id).run();
    return 'done';
  }
  const now = Date.now();
  const leaseUntil = now + 205_000;
  if (current.expires_at <= leaseUntil) {
    const expired = await DB.prepare("UPDATE cloud_operation SET state='failed', failure=? WHERE id=? AND state='queued'")
      .bind('任务等待时间过长，请重新提交。', id).run();
    if (expired.meta.changes) await BUCKET.delete(editInputKey(id)).catch(() => {});
    return 'done';
  }
  const claimed = await DB.prepare(`UPDATE cloud_operation SET state='running',lease_until=?
    WHERE id=? AND state='queued' AND expires_at>?
      AND (SELECT COUNT(*) FROM cloud_operation WHERE state='running' AND lease_until>?) < ?`)
    .bind(leaseUntil, id, leaseUntil, now, cap(env.LUMA_CLOUD_CONCURRENCY, 4, 50)).run();
  if (!claimed.meta.changes) return 'retry';
  const op = { id, tracked: true, requestId: input.requestId };
  try {
    await runImageEdit(env, key, op, input.preset, input.requestedSize, input.form);
  } catch {
    await finishOperation(env, op, undefined, '处理状态未确认，请查看已有结果。').catch(() => {});
  } finally {
    // After the claim there is no automated second attempt to the paid provider.
    await BUCKET.delete(editInputKey(id)).catch(() => {});
  }
  return 'done';
}

export async function processGenerationQueue(batch: MessageBatch<{ id: string }>, env: CloudEnv) {
  for (const message of batch.messages) {
    const id = message.body?.id;
    if (typeof id !== 'string' || !jobIdPattern.test(id)) { message.ack(); continue; }
    try {
      if (await consume(id, env) === 'retry') message.retry({ delaySeconds: 10 });
      else message.ack();
    } catch {
      message.retry({ delaySeconds: 15 });
    }
  }
}

export async function maintainGenerationQueue(env: CloudEnv) {
  const { DB, BUCKET, LUMA_GENERATION_QUEUE: queue } = env;
  if (!DB || !BUCKET || !queue) return;
  const now = Date.now();
  const expired = await DB.prepare(`SELECT id FROM cloud_operation
    WHERE (state='staging' AND lease_until<?) OR (state IN ('queued','running','failed') AND expires_at<?)
    LIMIT 32`).bind(now, now).all<{ id: string }>();
  if (expired.results.length) {
    await BUCKET.delete(expired.results.map(({ id }) => editInputKey(id)));
    await DB.batch(expired.results.map(({ id }) => DB.prepare(
      "UPDATE cloud_operation SET state='expired' WHERE id=? AND state IN ('staging','queued','running','failed')",
    ).bind(id)));
  }
  await clearExpiredOperations(env, now);
  if (!cloudReady(env)) return;
  const waiting = await DB.prepare("SELECT id FROM cloud_operation WHERE state='queued' AND lease_until<=? AND expires_at>? ORDER BY lease_until LIMIT 12")
    .bind(now, now).all<{ id: string }>();
  for (const { id } of waiting.results) {
    const reserved = await DB.prepare("UPDATE cloud_operation SET lease_until=? WHERE id=? AND state='queued' AND lease_until<=?")
      .bind(now + redispatchMs, id, now).run();
    if (reserved.meta.changes) {
      try { await queue.send({ id }); }
      catch { await DB.prepare("UPDATE cloud_operation SET lease_until=? WHERE id=? AND state='queued'").bind(now + 60_000, id).run(); }
    }
  }
}
