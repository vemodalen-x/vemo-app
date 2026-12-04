'use client';

import {useEffect,useRef,useState,type CSSProperties} from 'react';
import type {Adjust,Recipe} from '../film';
import {neutralDarkroom,type Darkroom} from '../../domain/darkroom';
import type {PhotoExportRequest} from '../grade-export.worker';
import PreviewWorker from '../grade-export.worker?worker';

type Props = {
  source?:HTMLCanvasElement|null; recipe:Recipe; adjustment:Adjust; darkroom:Darkroom;
  className:string; label:string; style?:CSSProperties; edge?:number; bankReady?:boolean|null;
};

export default function DarkroomPreview({source,recipe,adjustment,darkroom,className,label,style,edge=900,bankReady}:Props){
  const worker=useRef<Worker|null>(null);
  const task=useRef<((value:Blob|null)=>void)|null>(null);
  const latest=useRef<(()=>void)|null>(null);
  const working=useRef(false);
  const [result,setResult]=useState<{src:HTMLCanvasElement;url:string}>();
  useEffect(()=>{
    if(typeof OffscreenCanvas==='function'&&typeof createImageBitmap==='function'){
      try {
        const w=new PreviewWorker();
        worker.current=w;
        w.onmessage=e=>task.current?.(e.data instanceof Blob?e.data:null);
        const fallback=()=>{
          w.terminate();
          if(worker.current===w)worker.current=null;
          task.current?.(null);
        };
        w.onerror=fallback;
        w.onmessageerror=fallback;
      }catch{/* Older browsers use the local canvas fallback. */}
    }
    return()=>{latest.current=null;worker.current?.terminate();worker.current=null;task.current?.(null);};
  },[]);
  useEffect(()=>()=>{if(result)URL.revokeObjectURL(result.url);},[result]);

  useEffect(()=>{
    if(!source||(recipe.lutIndex!==undefined&&bankReady===null))return;
    let alive=true;
    const max=window.matchMedia('(max-width: 760px)').matches?Math.min(edge,720):edge;
    const currentSource=source;
    function paint(){
      working.current=true;
      void (async()=>{
        let blob:Blob|null=null;
        const active=worker.current;
        if(active){
          let bitmap:ImageBitmap|undefined;
          try{
            const scale=Math.min(1,max/Math.max(currentSource.width,currentSource.height));
            bitmap=scale===1?await createImageBitmap(currentSource):await createImageBitmap(currentSource,
              {resizeWidth:Math.max(1,Math.round(currentSource.width*scale)),resizeHeight:Math.max(1,Math.round(currentSource.height*scale)),resizeQuality:'high'});
            if(!alive||active!==worker.current)return;
            const request:PhotoExportRequest={bitmap,recipe,adjustment,quality:.91,darkroom,previewEdge:max};
            blob=await new Promise<Blob|null>(resolve=>{
              const timer=setTimeout(()=>{active.terminate();if(worker.current===active)worker.current=null;complete(null);},6000);
              function complete(value:Blob|null){clearTimeout(timer);task.current=null;resolve(value);}
              task.current=complete;
              try{active.postMessage(request,[request.bitmap]);}catch{complete(null);}
            });
          }catch{/* Continue to the canvas fallback if bitmap transfer is unavailable. */}
          finally{bitmap?.close();}
        }
        if(!alive)return;
        if(!blob){
          const {renderDarkroom}=await import('./render');
          if(!alive)return;
          const rendered=renderDarkroom(currentSource,currentSource.width,currentSource.height,document.createElement('canvas'),
            document.createElement('canvas'),recipe,adjustment,darkroom,Math.min(max,660));
          blob=await new Promise(resolve=>rendered.toBlob(resolve,'image/jpeg',.91));
        }
        if(alive&&blob)setResult({src:currentSource,url:URL.createObjectURL(blob)});
      })().catch(()=>{}).finally(()=>{
        working.current=false;
        const next=latest.current;latest.current=null;next?.();
      });
    }
    const timer=setTimeout(()=>{
      if(working.current)latest.current=paint;
      else paint();
    },95);
    return()=>{alive=false;clearTimeout(timer);if(latest.current===paint)latest.current=null;};
  },[source,recipe,adjustment,darkroom,edge,bankReady]);

  return result&&result.src===source?<img alt={label} src={result.url} className={'preview-canvas '+className} style={style}/>:null;
}

export function DarkroomFramePreview({source,darkroom,className,label}:{
  source:HTMLCanvasElement;darkroom:Darkroom;className:string;label:string;
}){
  const canvas=useRef<HTMLCanvasElement>(null);
  const {rotate,stretch,ratio}=darkroom;
  useEffect(()=>{
    let current=true;
    void import('./render').then(({drawDarkroomFrame})=>{
      if(current&&canvas.current)drawDarkroomFrame(source,source.width,source.height,canvas.current,{...neutralDarkroom,rotate,stretch,ratio},1280);
    }).catch(()=>{});
    return()=>{current=false;};
  },[source,rotate,stretch,ratio]);
  return <canvas ref={canvas} className={className} role="img" aria-label={label}/>;
}
