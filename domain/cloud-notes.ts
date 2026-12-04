import {readCloudCrop,readFramingDecision,type CloudCrop,type FramingDecision} from './cloud-composition';

import {readReferenceFraming,type ReferenceFraming} from "./inspiration-framing";

export const analysisSchema = 1;
export const cloudModel = 'gpt-5.6-sol';
export const cloudLimit = 300_000;

export type PhotoStudy = {
  takeaway: string;
  camera: string;
  color: string;
  exercise: string;
};

export type CloudNotes = {
  scene: string;
  subject: string;
  lighting: string;
  style: string;
  composition: string;
  tags: string[];
  preferred: string[];
  study?: PhotoStudy;
  crop?: CloudCrop;
  framing?: FramingDecision;
  referenceFraming?: ReferenceFraming;
};
export function parseCloudNotes(value: unknown): CloudNotes | null {
  if(!value||typeof value!=='object')return null;
  const raw=value as Record<string,unknown>;
  const fields=['scene','subject','lighting','style','composition'] as const;
  if(!fields.every(name=>typeof raw[name]==='string'&&raw[name].trim().length>0))return null;
  const words=(rows:unknown,limit:number)=>Array.isArray(rows)?[...new Set(rows.filter((x):x is string=>typeof x==='string').map(x=>x.trim().slice(0,36)).filter(Boolean))].slice(0,limit):[];
  const studyFields = ['takeaway','camera','color','exercise'] as const;
  const draft = raw.study as Record<string, unknown> | undefined;
  const study = draft && studyFields.every(name=>typeof draft[name]==='string' && (draft[name] as string).trim())
    ? Object.fromEntries(studyFields.map(name=>[name,(draft[name] as string).trim().slice(0,220)])) as PhotoStudy
    : undefined;
  const crop=readCloudCrop(raw.crop);
  const framing=readFramingDecision(raw.framing);
  const referenceFraming=readReferenceFraming(raw.referenceFraming);
  return {...Object.fromEntries(fields.map(name=>[name,(raw[name] as string).trim().slice(0,155)])),
    tags:words(raw.tags,8),preferred:words(raw.preferred,3),...(study ? {study} : {}),...(crop?{crop}:{}),...(framing?{framing}:{}),...(referenceFraming?{referenceFraming}:{})} as CloudNotes;
}
