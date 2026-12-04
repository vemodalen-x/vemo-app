import {readRectangle,type CropBox} from './cloud-composition';

export const referenceImageLimit=100_000;
export const shotLabels={
  'close-up':'特写','half-body':'半身','three-quarter':'四分之三身','full-body':'全身','environment':'环境构图',
} as const;
export type ReferenceFraming={
  shot:keyof typeof shotLabels;
  fit:'crop'|'original'|'unavailable';
  reason:string;
  portrait?:{head:CropBox;torso:CropBox;anchorX?:number};
};

export function readReferenceFraming(input:unknown):ReferenceFraming|undefined {
  if(!input||typeof input!=='object')return;
  const {shot,fit,reason,portrait}=input as Record<string,unknown>;
  if(typeof shot!=='string'||!Object.hasOwn(shotLabels,shot)
    ||(fit!=='crop'&&fit!=='original'&&fit!=='unavailable')||typeof reason!=='string'||!reason.trim())return;
  const result:ReferenceFraming={shot:shot as ReferenceFraming['shot'],fit,reason:reason.trim().slice(0,155)};
  if(shot==='half-body'&&fit==='crop'&&portrait&&typeof portrait==='object'){
    const fields=portrait as Record<string,unknown>;
    const head=readRectangle(fields.head),torso=readRectangle(fields.torso),anchorX=fields.anchorX;
    if(head&&torso)result.portrait={head,torso,...(typeof anchorX==='number'&&anchorX>=.25&&anchorX<=.75?{anchorX}:{})};
  }
  return result;
}
