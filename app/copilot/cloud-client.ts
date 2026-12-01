import { requestVision } from '../api-client';

export function requestCloudNotes(image: string, candidates: string[], signal: AbortSignal) {
  return requestVision({ image, candidates, consent: true }, signal);
}
