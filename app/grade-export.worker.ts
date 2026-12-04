import type {Adjust, Recipe} from './film';
import {loadLookBank} from './luts/bank';
import {gradePixels} from './pixels';
import type {Darkroom} from '../domain/darkroom';
import {renderDarkroom} from './darkroom/render';

export type PhotoExportRequest = {
  bitmap: ImageBitmap;
  recipe: Recipe;
  adjustment: Adjust;
  quality: number;
  maxBytes?: number;
  darkroom?: Darkroom;
  previewEdge?: number;
};

self.addEventListener('message', async (event: MessageEvent<PhotoExportRequest>) => {
  const {bitmap, recipe, adjustment, quality, maxBytes, darkroom, previewEdge} = event.data;
  try {
    if (recipe.lutIndex !== undefined && !await loadLookBank()) throw new Error('LUT bank is unavailable.');
    let surface = new OffscreenCanvas(1,1);
    if(darkroom){
      surface=renderDarkroom(bitmap,bitmap.width,bitmap.height,surface,new OffscreenCanvas(1,1),recipe,adjustment,darkroom,previewEdge);
    }else{
      surface.width=bitmap.width;surface.height=bitmap.height;
      const ctx=surface.getContext('2d',{willReadFrequently:true});
      if(!ctx)throw new Error('Canvas is unavailable.');
      ctx.drawImage(bitmap,0,0);
      const pixels=ctx.getImageData(0,0,surface.width,surface.height);
      gradePixels(pixels.data,recipe,adjustment);
      ctx.putImageData(pixels,0,0);
    }
    let blob = await surface.convertToBlob({type: 'image/jpeg', quality});
    if (maxBytes && blob.size > maxBytes) blob = await surface.convertToBlob({type: 'image/jpeg', quality: .84});
    self.postMessage(blob);
  } catch {
    self.postMessage(null);
  } finally {
    bitmap.close();
  }
});
