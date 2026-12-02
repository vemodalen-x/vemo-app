import { apiPaths, type GenerationStatus } from '../domain/api-contract';
import { adaptiveRecipe, recipes, editingPrompt, type Adjust } from '../domain/film';
import { isFinish, isFinishRevision } from '../domain/ai-finish';
import { generationPresets, generationSize, isGenerationPreset, maxGenerationInputBytes } from '../domain/generation-settings';
import { cloudReady, getJobIdentity, jobTokenHeader, reserveOperation, unavailable, type CloudEnv } from './cloud-budget';
import { apiReply, BodyLimitError, jpegSize, readLimited } from './io';
import { runImageEdit } from './image-provider';
import { enqueueImageEdit } from './generation-queue';

const MAX_BODY_BYTES = 2 * maxGenerationInputBytes + 64 * 1024;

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

export async function images(request: Request, env: CloudEnv, origin = new URL(request.url).origin) {
  if (new URL(request.url).pathname === apiPaths.status) {
    if (request.method !== 'GET') return apiReply({ error: '请求方法不支持。', code: 'method_not_allowed' }, 405);
    return apiReply({ ready: cloudReady(env) && !!env.BUCKET, requiresSignIn: false,
      ...(env.LUMA_GENERATION_QUEUE ? { delivery: 'queue' } : {}) } satisfies GenerationStatus);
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
  const finish = form.get('finish') ?? 'expressive';
  const revision = form.get('revision');
  if (!isFinish(finish) || (revision !== null && !isFinishRevision(revision))) {
    return apiReply({ error: '请选择有效的 AI 润色方向。', code: 'invalid_finish' }, 400);
  }
  if (!recipe || !original || !reference || !validAdjustment(adjustment) || !isGenerationPreset(selected)) {
    return apiReply({ error: '请重新选择 JPEG 照片、影调和成片规格。', code: 'invalid_input' }, 400);
  }

  const queued = !!job && !!env.LUMA_GENERATION_QUEUE;
  const op = await reserveOperation(env, request, selected, job ?? undefined, queued);
  if (op instanceof Response) return op;
  const preset = generationPresets[selected];
  const requestedSize = generationSize(Number(form.get('width')), Number(form.get('height')), selected);
  const body = new FormData();
  body.set('model', preset.model);
  body.set('n', '1');
  body.set('size', requestedSize);
  body.set('output_format', 'jpeg');
  body.set('quality', preset.quality);
  if (selected === 'high') body.set('output_compression', '92');
  body.set('prompt', editingPrompt(recipe, adjustment, finish, revision ?? undefined));
  body.append('image[]', original, 'original.jpg');
  body.append('image[]', reference, 'reference.jpg');

  return queued ? enqueueImageEdit(env, op, selected, requestedSize, body)
    : runImageEdit(env, key, op, selected, requestedSize, body);
}
