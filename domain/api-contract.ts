import type { CropHint } from './cloud-composition';
import type { analysisSchema, CloudNotes } from './cloud-notes';
import type { Adjust } from './film';
import type { Finish, FinishRevision } from './ai-finish';
import type { GenerationPreset } from './generation-settings';

export const apiPaths = {
  status: '/api/status',
  generate: '/api/generate',
  generationJobs: '/api/v1/generation-jobs',
  copilotConfig: '/api/copilot/config',
  copilotVision: '/api/copilot/vision',
} as const;

export type ApiError = { error: string };
export type GenerationStatus = { ready: boolean; requiresSignIn: false; delivery?: 'queue' };
export type CopilotConfig = { cloud: boolean; model: string | null; compositionModel?: string };

export type GenerationInput = {
  original: Blob;
  reference: Blob;
  recipe: string;
  adjust: Adjust;
  preset: GenerationPreset;
  finish?: Finish;
  revision?: FinishRevision;
  width: number;
  height: number;
};

export type GenerationResult = { image: string; model: string; requestedSize: string };
export type VisionInput = { image: string; candidates?: string[]; purpose?: 'study'|'composition'; cropHints?:CropHint[]; editorialHints?:CropHint[]; editorialSheet?:string; reference?:{image:string;aspect:number}; aspect?:number; consent: true };
export type VisionResult = { schema: typeof analysisSchema; model: string; notes: CloudNotes };

export type GenerationJobKey = { id: string; token: string };
export type GenerationJob = {
  id: string;
  state: 'queued' | 'running' | 'succeeded' | 'failed';
  model: string | null;
  requestedSize: string | null;
  error: string | null;
};
