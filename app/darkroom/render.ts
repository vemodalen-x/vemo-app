import type {Adjust, Recipe} from '../film';
import {darkroomFrame,type Darkroom} from '../../domain/darkroom';
import {gradePixels} from '../pixels';
import {filmColors,filmTexture,localColor,retouch,runColor,sceneColors,soften} from './pixels';

type Surface = HTMLCanvasElement | OffscreenCanvas;
type Drawing = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
function context(surface:Surface,width:number,height:number):Drawing {
  surface.width=width;surface.height=height;
  const ctx=surface.getContext('2d',{willReadFrequently:true}) as Drawing|null;
  if(!ctx)throw new Error('无法创建照片编辑画布。');
  ctx.imageSmoothingQuality='high';
  return ctx;
}

export function drawDarkroomFrame(source:CanvasImageSource,sw:number,sh:number,destination:Surface,settings:Darkroom,previewEdge?:number) {
  const frame=darkroomFrame(sw,sh,settings,previewEdge);
  const ctx=context(destination,frame.width,frame.height);
  const angle=settings.rotate*Math.PI/180;
  const cosine=Math.abs(Math.cos(angle)),sine=Math.abs(Math.sin(angle));
  const stretch=1+settings.stretch/100;
  const zoom=Math.max(1,(frame.cropWidth*cosine+frame.cropHeight*sine)/(sw*stretch),
    (frame.cropWidth*sine+frame.cropHeight*cosine)/sh);
  ctx.fillStyle='#151615';
  ctx.fillRect(0,0,frame.width,frame.height);
  ctx.translate(frame.width/2,frame.height/2);
  ctx.scale(frame.width/frame.cropWidth,frame.height/frame.cropHeight);
  ctx.rotate(angle);
  ctx.scale(zoom*stretch,zoom);
  ctx.drawImage(source,-sw/2,-sh/2,sw,sh);
  ctx.resetTransform();
  return destination;
}

export function renderDarkroom<T extends Surface>(source:CanvasImageSource,sw:number,sh:number,input:T,target:T,
  recipe:Recipe,adjustment:Adjust,s:Darkroom,previewEdge=Infinity):T {
  // Limit draft resolution independently of the output size selected by the user.
  const scale=Math.min(1,previewEdge/Math.max(sw,sh));
  const w=Math.max(1,Math.round(sw*scale)), h=Math.max(1,Math.round(sh*scale));
  let ctx=context(input,w,h);
  ctx.drawImage(source,0,0,w,h);
  let pixels=ctx.getImageData(0,0,w,h);
  soften(pixels.data,w,h,s,'noise');
  runColor(pixels.data,sceneColors(s));
  let working=input;
  if(s.rotate||s.stretch||s.ratio!=='original'){
    ctx.putImageData(pixels,0,0);
    drawDarkroomFrame(input,w,h,target,{...s,edge:0});
    working=target;
    ctx=target.getContext('2d') as Drawing;
    pixels=ctx.getImageData(0,0,target.width,target.height);
  }
  retouch(pixels.data,working.width,working.height,s);
  localColor(pixels.data,working.width,working.height,s);
  gradePixels(pixels.data,recipe,adjustment);
  runColor(pixels.data,filmColors(s));
  filmTexture(pixels.data,working.width,working.height,s);
  ctx.putImageData(pixels,0,0);

  const size=darkroomFrame(working.width,working.height,{...s,ratio:'original'});
  const sized=size.width!==working.width||size.height!==working.height;
  if(sized){
    const resized=working===input?target:input;
    ctx=context(resized,size.width,size.height);
    ctx.drawImage(working,0,0,size.width,size.height);
    working=resized;
  }
  if(s.sharpen){
    if(sized)pixels=ctx.getImageData(0,0,working.width,working.height);
    soften(pixels.data,working.width,working.height,s,'sharp');
    ctx.putImageData(pixels,0,0);
  }
  return working;
}
