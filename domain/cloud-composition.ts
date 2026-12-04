export const compositionModel='gpt-6.2-sol';
export const compositionSchema=4;
export const editorialLimit=6;
export const editorialSheetLimit=120_000;
export type CropBox={x:number;y:number;w:number;h:number};
export type CropHint={id:string;box:CropBox};
export type CloudCrop={box:CropBox;name:string;reason:string};
export type FramingDecision={
  decision:'keep'|'reframe';
  reason:string;
  option?:string;
  protect:{label:string;box:CropBox}[];
};

export function readRectangle(input:unknown):CropBox|null {
  if(!input||typeof input!=='object')return null;
  const value=input as Record<string,unknown>;
  const {x,y,w,h}=value;
  if(typeof x!=='number'||typeof y!=='number'||typeof w!=='number'||typeof h!=='number'||![x,y,w,h].every(Number.isFinite))return null;
  if(x<0||y<0||w<=0||h<=0||x+w>1.00001||y+h>1.00001)return null;
  return {x,y,w:Math.min(w,1-x),h:Math.min(h,1-y)};
}

export function readCropBox(input:unknown):CropBox|null {
  const box=readRectangle(input);
  return box&&box.w>=.25&&box.h>=.25&&box.w*box.h>=.42?box:null;
}

export function readCropHints(value:unknown,ids:string[]):CropHint[] {
  if(!Array.isArray(value))return [];
  return value.slice(0,3).flatMap(entry=>{
    if(!entry||typeof entry.id!=='string'||!ids.includes(entry.id))return [];
    const box=readCropBox(entry.box);
    return box?[{id:entry.id,box}]:[];
  });
}

export function readEditorialHints(value:unknown):CropHint[] {
  if(!Array.isArray(value))return [];
  const hints=new Map<string,CropHint>();
  for(const item of value.slice(0,editorialLimit)){
    if(!item||typeof item.id!=='string'||!/^edit-(?:left|right|top|bottom|center|room-left|room-right)$/.test(item.id))continue;
    const box=readCropBox(item.box);
    if(box&&box.w*box.h<=.965&&!hints.has(item.id))hints.set(item.id,{id:item.id,box});
  }
  return [...hints.values()];
}

export function readCloudCrop(input:unknown):CloudCrop|undefined {
  if(!input||typeof input!=='object')return;
  const v=input as Record<string,unknown>,box=readCropBox(v.box);
  if(!box||typeof v.name!=='string'||typeof v.reason!=='string'||!v.name.trim()||!v.reason.trim())return;
  return {box,name:v.name.trim().slice(0,26),reason:v.reason.trim().slice(0,155)};
}

export function readFramingDecision(input:unknown):FramingDecision|undefined {
  if(!input||typeof input!=='object')return;
  const value=input as Record<string,unknown>;
  if((value.decision!=='keep'&&value.decision!=='reframe')||typeof value.reason!=='string'||!value.reason.trim())return;
  const option=value.decision==='reframe'&&typeof value.option==='string'?value.option.slice(0,30):undefined;
  const protect=Array.isArray(value.protect)?value.protect.slice(0,3).flatMap(item=>{
    if(!item||typeof item.label!=='string'||!item.label.trim())return [];
    const box=readRectangle(item.box);
    return box&&box.w>=.025&&box.h>=.025?[{label:item.label.trim().slice(0,32),box}]:[];
  }):[];
  return {decision:value.decision,reason:value.reason.trim().slice(0,155),protect,...(option?{option}:{})};
}
