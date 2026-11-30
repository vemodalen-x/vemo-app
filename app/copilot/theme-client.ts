import ThemeWorker from './themes.worker?worker';
import type {ReferenceEntry,Theme,ThemeEdit} from './recommend';

export function analyzeThemes(entries:ReferenceEntry[],edits:Record<string,ThemeEdit>,signal:AbortSignal):Promise<Theme[]> {
  try{
    const worker=new ThemeWorker();
    return new Promise(resolve=>{
      const finish=(value:Theme[])=>{clearTimeout(timer);signal.removeEventListener('abort',abort);worker.terminate();resolve(value);};
      const abort=()=>finish([]);
      const timer=setTimeout(abort,5000);
      signal.addEventListener('abort',abort,{once:true});
      worker.onmessage=event=>finish(Array.isArray(event.data)?event.data:[]);
      worker.onerror=abort;
      worker.onmessageerror=abort;
      try{worker.postMessage({entries:entries.map(entry=>({...entry,thumbnail:'',preview:undefined})),edits});}catch{abort();}
    });
  }catch{return Promise.resolve([]);}
}
