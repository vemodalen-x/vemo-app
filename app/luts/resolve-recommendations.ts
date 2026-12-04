import {autoTone} from './auto-tone';
import { rankFromInspiration, type InspirationBoard } from './inspiration';
import { fallbackOptions, profilePixels, rankPixelData, type RecommendationPixels } from './recommend';

export type RecommendationRequest = {
  source: RecommendationPixels;
  reference: RecommendationPixels | null;
  boards: InspirationBoard[] | null;
  pinned: string | null;
  sceneId?: string;
};

export function resolveRecommendations(request: RecommendationRequest, bankReady: boolean) {
  const { source, reference, boards, pinned } = request;
  if (bankReady && boards && !reference) return rankFromInspiration(source, boards, pinned, request.sceneId);
  const balance=bankReady?null:autoTone(profilePixels(source),source.data);
  const result=bankReady?rankPixelData(source,reference):{options:fallbackOptions.map(item=>({...item,balance:balance??undefined})),close:false};
  return { ...result, match: null, adaptive: false };
}
