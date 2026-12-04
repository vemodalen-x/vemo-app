import {adjustRecommendation} from './recommend';
import { gradePixels } from '../pixels';
import { loadLookBank } from './bank';
import { resolveRecommendations, type RecommendationRequest } from './resolve-recommendations';

export type RecommendationTask = RecommendationRequest & { preview?: ImageData };
export type RecommendationReply = { result: ReturnType<typeof resolveRecommendations>; previews: Record<string, Blob> | null };

async function gradePreviews(preview: ImageData, options: RecommendationReply['result']['options']) {
  if (typeof OffscreenCanvas !== 'function') return null;
  const canvas = new OffscreenCanvas(preview.width, preview.height);
  const context = canvas.getContext('2d');
  if (!context) return null;
  try {
    const previews: Record<string, Blob> = {};
    for (const option of options) {
      const pixels = new ImageData(new Uint8ClampedArray(preview.data), preview.width, preview.height);
      gradePixels(pixels.data, option.look, adjustRecommendation(option));
      context.putImageData(pixels, 0, 0);
      previews[option.look.id] = await canvas.convertToBlob({ type: 'image/jpeg', quality: .87 });
    }
    return previews;
  } catch { return null; }
  finally { canvas.width = 1; canvas.height = 1; }
}

self.addEventListener('message', async (event: MessageEvent<RecommendationTask>) => {
  const bankReady = await loadLookBank();
  if (!bankReady) { self.postMessage(null); return; }
  const result = resolveRecommendations(event.data, bankReady);
  const previews = event.data.preview ? await gradePreviews(event.data.preview, result.options) : null;
  self.postMessage({ result, previews } satisfies RecommendationReply);
});
