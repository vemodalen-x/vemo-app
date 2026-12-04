import type {Adjust, Recipe} from './film';
import {grade} from './pixels';
import {darkroomActive,type Darkroom} from '../domain/darkroom';
import ExportWorker from './grade-export.worker?worker';
import type {PhotoExportRequest} from './grade-export.worker';

export function encodeJpeg(canvas: HTMLCanvasElement, quality = .94) {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('图像导出失败。')), 'image/jpeg', quality);
  });
}

export async function renderGradedJpeg(source: HTMLCanvasElement, recipe: Recipe, adjustment: Adjust,
  quality = .94, maxBytes?: number, workflow?:Darkroom, previewEdge?:number) {
  const darkroom=darkroomActive(workflow)?workflow:undefined;
  if (typeof Worker === 'function' && typeof OffscreenCanvas === 'function' && typeof createImageBitmap === 'function') {
    let worker: Worker | undefined;
    let bitmap: ImageBitmap | undefined;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      worker = new ExportWorker();
      const active = worker;
      bitmap = await createImageBitmap(source);
      const request: PhotoExportRequest = {bitmap, recipe, adjustment, quality, maxBytes, darkroom, previewEdge};
      const result = await new Promise<Blob | null>(resolve => {
        active.onmessage = event => resolve(event.data instanceof Blob ? event.data : null);
        active.onerror = () => resolve(null);
        active.onmessageerror = () => resolve(null);
        timeout = setTimeout(() => resolve(null), 20_000);
        active.postMessage(request, [request.bitmap]);
      });
      if (result) return result;
    } catch {
      // Exposed bitmap APIs can still fail to transfer or encode on older browsers.
    } finally {
      clearTimeout(timeout);
      bitmap?.close();
      worker?.terminate();
    }
  }
  const target=document.createElement('canvas');
  let rendered=target;
  if(darkroom){
    const {renderDarkroom}=await import('./darkroom/render');
    rendered=renderDarkroom(source,source.width,source.height,document.createElement('canvas'),target,recipe,adjustment,darkroom,previewEdge);
  }else grade(source,target,recipe,adjustment);
  const blob = await encodeJpeg(rendered, quality);
  return maxBytes && blob.size > maxBytes ? encodeJpeg(rendered, .84) : blob;
}
