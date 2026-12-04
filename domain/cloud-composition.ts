export const compositionModel='gpt-6.2-sol';
export const compositionSchema=2;
export type CropBox={x:number;y:number;w:number;h:number};
export type CropHint={id:string;box:CropBox};
export type CloudCrop={box:CropBox;name:string;reason:string};

export function readCropBox(input:unknown):CropBox|null {
  if(!input||typeof input!=='object')return null;
  const value=input as Record<string,unknown>;
  const x=value.x,y=value.y,w=value.w,h=value.h;
  if(typeof x!=='number'||typeof y!=='number'||typeof w!=='number'||typeof h!=='number'||![x,y,w,h].every(Number.isFinite))return null;
  if(x<0||y<0||w<.25||h<.25||x+w>1.00001||y+h>1.00001||w*h<.42)return null;
  return {x,y,w:Math.min(w,1-x),h:Math.min(h,1-y)};
}

export function readCropHints(value:unknown,ids:string[]):CropHint[] {
  if(!Array.isArray(value))return [];
  return value.slice(0,4).flatMap(entry=>{
    if(!entry||typeof entry.id!=='string'||!ids.includes(entry.id))return [];
    const box=readCropBox(entry.box);
    return box?[{id:entry.id,box}]:[];
  });
}

export function readCloudCrop(input:unknown):CloudCrop|undefined {
  if(!input||typeof input!=='object')return;
  const v=input as Record<string,unknown>,box=readCropBox(v.box);
  if(!box||typeof v.name!=='string'||typeof v.reason!=='string'||!v.name.trim()||!v.reason.trim())return;
  return {box,name:v.name.trim().slice(0,26),reason:v.reason.trim().slice(0,155)};
}
