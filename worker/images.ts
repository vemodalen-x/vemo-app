import { apiPaths, type GenerationStatus } from '../domain/api-contract';
import { adaptiveRecipe, recipes, editingPrompt, type Adjust } from '../domain/film';
import { generationPresets, generationSize, isGenerationPreset, maxGenerationInputBytes } from '../domain/generation-settings';
import { cloudReady, finishOperation, getJobIdentity, jobTokenHeader, logOperation, reserveOperation, unavailable, type CloudEnv } from './cloud-budget';
import { apiReply, BodyLimitError, jpegSize, readLimited } from './io';
import { piksoRequest } from './pikso';

const MAX_BODY_BYTES = 2 * maxGenerationInputBytes + 64 * 1024;
const MAX_PROVIDER_BYTES = 16 * 1024 * 1024;
const PIKSO_TIMEOUT_MS = 180_000;

async function photo(value: FormDataEntryValue | null) {
  if (!(value instanceof File) || value.type !== 'image/jpeg' || value.size < 4 || value.size > maxGenerationInputBytes) return null;
  const dimensions = jpegSize(new Uint8Array(await value.slice(0, 128 * 1024).arrayBuffer()));
  return dimensions && dimensions.width * dimensions.height <= 12_000_000 ? value : null;
}

function validAdjustment(value: Adjust | null): value is Adjust {
  return !!value
    && Number.isFinite(value.strength) && value.strength >= 0 && value.strength <= 100
    && Number.isFinite(value.temp) && Math.abs(value.temp) <= 100
    && Number.isFinite(value.exposure) && Math.abs(value.exposure) <= 1;
}

function imageMime(encoded: string) {
  if (encoded.startsWith('/9j/')) return 'image/jpeg';
  if (encoded.startsWith('iVBORw0KGgo')) return 'image/png';
  if (encoded.startsWith('UklGR')) return 'image/webp';
  return null;
}

function providerError(status: number, preset: 'high' | 'standard') {
  if (status === 401 || status === 403) return 'Pikso 账户授权失败，请联系工作台管理员。';
  if (status === 402) return 'Pikso 账户可用额度不足，请联系工作台管理员。';
  if (status === 429) return '生成服务繁忙或已达到使用额度，请稍后重试。';
  if (preset === 'high' && [400, 404, 422].includes(status)) return 'Pikso 未接受这次高清请求。可选「标准预览」后再生成。';
  if (status === 400 || status === 422) return 'Pikso 无法处理这张照片，请更换照片后重试。';
  return 'Pikso 暂时无法完成生成，请稍后重试。';
}

export async function images(request: Request, env: CloudEnv, origin = new URL(request.url).origin) {
  if (new URL(request.url).pathname === apiPaths.status) {
    if (request.method !== 'GET') return apiReply({ error: '请求方法不支持。', code: 'method_not_allowed' }, 405);
    return apiReply({ ready: cloudReady(env) && !!env.BUCKET, requiresSignIn: false } satisfies GenerationStatus);
  }
  if (request.method !== 'POST') return apiReply({ error: '请从工作台提交生成请求。', code: 'method_not_allowed' }, 405);
  if (request.headers.get('Origin') !== origin) return apiReply({ error: '请从工作台提交生成请求。', code: 'origin_mismatch' }, 403);
  const key = env.PIKSO_API_KEY;
  if (!key || !cloudReady(env)) return unavailable();

  const jobId = request.headers.get('Idempotency-Key');
  const tracked = jobId !== null || request.headers.has(jobTokenHeader);
  const job = tracked ? getJobIdentity(request, jobId ?? '') : null;
  if (tracked && !job) return apiReply({ error: '生成任务标识无效。', code: 'invalid_job' }, 400);

  const contentType = request.headers.get('content-type');
  if (!contentType?.startsWith('multipart/form-data')) return apiReply({ error: '无效的图像格式。', code: 'invalid_media' }, 415);
  let form: FormData;
  let adjustment: Adjust | null;
  try {
    const bytes = await readLimited(request, MAX_BODY_BYTES);
    form = await new Response(bytes, { headers: { 'content-type': contentType } }).formData();
    adjustment = JSON.parse(String(form.get('adjust'))) as Adjust | null;
  } catch (error) {
    if (error instanceof BodyLimitError) return apiReply({ error: '照片过大。', code: 'body_too_large' }, 413);
    return apiReply({ error: '无法读取请求中的照片或参数。', code: 'invalid_input' }, 400);
  }

  const [original, reference] = await Promise.all([photo(form.get('original')), photo(form.get('reference'))]);
  const recipeId = form.get('recipe');
  const recipe = recipeId === adaptiveRecipe.id ? adaptiveRecipe : recipes.find(item => item.id === recipeId);
  const selected = form.get('preset') ?? 'standard';
  if (!recipe || !original || !reference || !validAdjustment(adjustment) || !isGenerationPreset(selected)) {
    return apiReply({ error: '请重新选择 JPEG 照片、影调和成片规格。', code: 'invalid_input' }, 400);
  }

  const op = await reserveOperation(env, request, selected, job ?? undefined);
  if (op instanceof Response) return op;
  const started = Date.now();
  const fail = async (status: number, code: string, error: string) => {
    await finishOperation(env, op, undefined, error).catch(() => {});
    logOperation(op.requestId, selected, code, started);
    return apiReply({ error, code, requestId: op.requestId }, status);
  };
  const preset = generationPresets[selected];
  const requestedSize = generationSize(Number(form.get('width')), Number(form.get('height')), selected);
  const body = new FormData();
  body.set('model', preset.model);
  body.set('n', '1');
  body.set('size', requestedSize);
  body.set('output_format', 'jpeg');
  body.set('quality', preset.quality);
  if (selected === 'high') body.set('output_compression', '92');
  body.set('prompt', editingPrompt(recipe, adjustment));
  body.append('image[]', original, 'original.jpg');
  body.append('image[]', reference, 'reference.jpg');

  const abort = new AbortController();
  const timeout = setTimeout(() => abort.abort(), PIKSO_TIMEOUT_MS);
  try {
    const response = await piksoRequest(key, '/images/edits', body, abort.signal);
    if (!response.ok) {
      await response.body?.cancel();
      return fail(502, 'provider_rejected', providerError(response.status, selected));
    }
    const bytes = await readLimited(response, MAX_PROVIDER_BYTES);
    const payload = JSON.parse(new TextDecoder().decode(bytes)) as { data?: { b64_json?: string }[] };
    const encoded = payload.data?.[0]?.b64_json;
    const mime = typeof encoded === 'string' ? imageMime(encoded) : null;
    if (!mime || !encoded) return fail(502, 'provider_invalid_result', 'Pikso 没有返回可显示的成片。');

    if (job) {
      await finishOperation(env, op, { bytes: Uint8Array.from(atob(encoded), character => character.charCodeAt(0)), mime, requestedSize, model: preset.model });
      logOperation(op.requestId, selected, 'succeeded', started);
      return apiReply({ id: job.id, state: 'succeeded', model: preset.model, requestedSize, error: null });
    }
    await finishOperation(env, op);
    logOperation(op.requestId, selected, 'succeeded', started);
    return apiReply({ image: 'data:' + mime + ';base64,' + encoded, model: preset.model, requestedSize });
  } catch {
    return abort.signal.aborted
      ? fail(504, 'provider_timeout', 'Pikso 生成超时，请稍后重试。')
      : fail(502, 'provider_failure', 'Pikso 连接中断或成片暂时无法保存，请稍后重试。');
  } finally {
    clearTimeout(timeout);
  }
}
