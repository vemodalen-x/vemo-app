import { generationPresets, type GenerationPreset } from '../domain/generation-settings';
import { finishOperation, logOperation, type CloudEnv, type Operation } from './cloud-budget';
import { apiReply, readLimited } from './io';
import { piksoRequest } from './pikso';

const MAX_PROVIDER_BYTES = 16 * 1024 * 1024;
const PIKSO_TIMEOUT_MS = 180_000;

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

export async function runImageEdit(env: CloudEnv, key: string, op: Operation, selected: GenerationPreset, requestedSize: string, body: FormData) {
  const preset = generationPresets[selected];
  const started = Date.now();
  const fail = async (status: number, code: string, error: string) => {
    await finishOperation(env, op, undefined, error).catch(() => {});
    logOperation(op.requestId, selected, code, started);
    return apiReply({ error, code, requestId: op.requestId }, status);
  };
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

    if (op.tracked) {
      await finishOperation(env, op, { bytes: Uint8Array.from(atob(encoded), character => character.charCodeAt(0)), mime, requestedSize, model: preset.model });
      logOperation(op.requestId, selected, 'succeeded', started);
      return apiReply({ id: op.id, state: 'succeeded', model: preset.model, requestedSize, error: null });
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
