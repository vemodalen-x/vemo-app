import AnalysisWorker from './analysis.worker?worker';
import type {FramePixels,PhotoFeatures} from './features';

export function createAnalyzer() {
  let worker: Worker | undefined;
  let task: {id:number; done:(features:PhotoFeatures|null)=>void; timer:ReturnType<typeof setTimeout>}|null=null;
  let version=0;
  let closed=false;
  const finish=(features:PhotoFeatures|null)=>{
    const job=task;
    task=null;
    if(job){clearTimeout(job.timer);job.done(features);}
  };
  function availableWorker() {
    if(worker||closed)return worker;
    try{
      worker=new AnalysisWorker();
      worker.onmessage=(event:MessageEvent<{id:number;features:PhotoFeatures|null}>)=>{
        if(task&&event.data.id===task.id)finish(event.data.features);
      };
      const fail=()=>{worker?.terminate();worker=undefined;finish(null);};
      worker.onerror=fail;
      worker.onmessageerror=fail;
    }catch{return undefined;}
    return worker;
  }
  return {
    get busy(){return !!task;},
    analyze(frame:FramePixels):Promise<PhotoFeatures|null>{
      const active=availableWorker();
      if(!active||task)return Promise.resolve(null);
      return new Promise(done=>{
        const id=++version;
        const timer=setTimeout(()=>{active.terminate();worker=undefined;finish(null);},2500);
        task={id,done,timer};
        try{active.postMessage({id,frame},[frame.data.buffer]);}catch{finish(null);}
      });
    },
    close(){closed=true;worker?.terminate();worker=undefined;finish(null);},
  };
}

export function createSampler() {
  const canvas=document.createElement('canvas');
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  return {
    read(source:CanvasImageSource,width:number,height:number,edge=192):FramePixels|null{
      if(!ctx||!width||!height)return null;
      const scale=Math.min(1,edge/Math.max(width,height));
      const w=Math.max(1,Math.round(width*scale)),h=Math.max(1,Math.round(height*scale));
      if(canvas.width!==w)canvas.width=w;
      if(canvas.height!==h)canvas.height=h;
      try{ctx.drawImage(source,0,0,w,h);return {width:w,height:h,data:ctx.getImageData(0,0,w,h).data};}catch{return null;}
    },
    close(){canvas.width=1;canvas.height=1;},
  };
}
