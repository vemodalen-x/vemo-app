import { reviewFinish } from '../domain/finish-review';
import type { Adjust,Recipe } from './film';
import { canvasOf,grade } from './pixels';
import { readImage } from './photo-file';

export async function reviewRenderedFinish(source:HTMLCanvasElement,url:string,recipe:Recipe,adjustment:Adjust){
  const result=await readImage(url);
  const input=canvasOf(source,source.width,source.height,144);
  const lut=document.createElement('canvas');
  const output=document.createElement('canvas');
  output.width=input.width;output.height=input.height;
  try{
    grade(input,lut,recipe,adjustment);
    output.getContext('2d')!.drawImage(result,0,0,output.width,output.height);
    const sample=(canvas:HTMLCanvasElement)=>({
      width:canvas.width,height:canvas.height,
      pixels:canvas.getContext('2d')!.getImageData(0,0,canvas.width,canvas.height).data,
    });
    const aspectChanged=Math.abs(Math.log((result.naturalWidth/result.naturalHeight)/(source.width/source.height)))>.055;
    return reviewFinish(sample(input),sample(lut),sample(output),aspectChanged);
  } finally {
    for(const canvas of [input,lut,output])canvas.width=1;
  }
}
