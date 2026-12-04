export const compositionModel='gpt-5.2-sol';
export const compositionFallbackModel='gpt-5.2';
export const compositionSchema=1;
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

export function mayTryCompositionAlias(status:number,body:string){
  if(![400,404,422,503].includes(status))return false;
  return /model_not_found|model[_ -]?not[_ -]?supported|unknown model|unsupported model|no available (?:channel|provider)|model[^.\n]{0,90}(?:does not exist|not available|not found)|无可用渠道|模型不存在|不支持的模型/i.test(body);
}
