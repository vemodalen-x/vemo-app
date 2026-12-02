import {readCopilot,saveCopilot,sha256,updateCopilot} from '../luts/inspiration-store';
import type {InspirationBoard} from '../luts/inspiration';
import {readImage} from '../photo-file';
import {analysisSchema,cloudModel,localModel,type CloudNotes,type PhotoFeatures} from './features';
import {createAnalyzer,createSampler} from './local-client';
import type {Anchor} from './framing';
import type {Preference,ReferenceEntry,ThemeEdit} from './recommend';

const editsKey='themes:v1';
const preferencesKey='preferences:v1';
const captureKey='capture:v1';
export type CaptureSettings={strategy:'personal'|'balanced'|'explore';theme?:string;reference?:string;anchor?:Anchor};
const key=(model:string,hash:string)=>`analysis:${analysisSchema}:${model}:${hash}`;

export async function indexReferences(boards:InspirationBoard[],signal:AbortSignal) {
  const sampler=createSampler(),analyzer=createAnalyzer();
  const entries:ReferenceEntry[]=[];
  const hashes=new Set<string>();
  const stop=()=>analyzer.close();
  signal.addEventListener('abort',stop,{once:true});
  try {
    for(const board of boards)for(const photo of board.photos){
      if(signal.aborted)return entries;
      try{
        const hash=photo.contentHash??await sha256(new TextEncoder().encode(photo.thumbnail));
        if(hashes.has(hash)||signal.aborted)continue;
        const id=key(localModel,hash);
        let features=await readCopilot<PhotoFeatures>(id).catch(()=>undefined);
        if(!features&&!signal.aborted){
          const image=await readImage(photo.thumbnail);
          const pixels=sampler.read(image,image.naturalWidth,image.naturalHeight);
          features=pixels&&!signal.aborted?await analyzer.analyze(pixels)??undefined:undefined;
          if(features)await saveCopilot(id,features).catch(()=>{});
        }
        if(!features||signal.aborted)continue;
        const cloud=await readCopilot<CloudNotes>(key(cloudModel,hash)).catch(()=>undefined);
        entries.push({id:hash,hash,name:photo.name,thumbnail:photo.thumbnail,preview:photo.preview,boardId:board.id,boardName:board.name,sourceUrl:board.sourceUrl,features,cloud});
        hashes.add(hash);
      }catch{ /* A missing reference cannot hold up other photos. */ }
    }
    return entries;
  }finally{signal.removeEventListener('abort',stop);analyzer.close();sampler.close();}
}

export const loadThemeEdits=():Promise<Record<string,ThemeEdit>>=>readCopilot<Record<string,ThemeEdit>>(editsKey).then(result=>result??{}).catch(()=>({}));
export const editTheme=(id:string,edit:ThemeEdit)=>updateCopilot<Record<string,ThemeEdit>>(editsKey,current=>({...current,[id]:edit}));
export const loadPreference=():Promise<Preference>=>readCopilot<Preference>(preferencesKey).then(result=>result??{}).catch(()=>({}));
export const loadCaptureSettings=()=>readCopilot<CaptureSettings>(captureKey).then(result=>result??{strategy:'balanced'} as CaptureSettings).catch(()=>({strategy:'balanced'} as CaptureSettings));
export const saveCaptureSettings=(settings:CaptureSettings)=>saveCopilot(captureKey,settings).catch(()=>{});
export const readCloudNote=(hash:string)=>readCopilot<CloudNotes>(key(cloudModel,hash)).catch(()=>undefined);
export const saveCloudNote=(hash:string,notes:CloudNotes)=>updateCopilot<CloudNotes>(key(cloudModel,hash),current=>
  current?.study&&!notes.study?current:notes).catch(()=>{});

const recent=new Map<string,number>();
export function recordFeedback(action:'favorite'|'reference'|'crop'|'export',key:string,tags:string[]=[]){
  const signature=action+':'+key;
  const now=Date.now();
  if(now-(recent.get(signature)??0)<5000)return Promise.resolve();
  if(recent.size>=160)recent.clear();
  recent.set(signature,now);
  const weight=action==='favorite'?3:action==='crop'?2:1;
  return updateCopilot<Preference>(preferencesKey,current=>{
    const result={...current};
    const id=action==='favorite'?'reference:'+key:action==='export'?'look:'+key:action+':'+key;
    if(action==='favorite'){if(result[signature])return result;result[signature]=1;}
    for(const field of [id,...tags.map(tag=>'style:'+tag)])result[field]=Math.min(24,(result[field]??0)+weight);
    return result;
  }).catch(()=>{});
}
