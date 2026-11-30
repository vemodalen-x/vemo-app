import {parseCloudNotes} from './features';

export async function requestCloudNotes(image:string,candidates:string[],signal:AbortSignal){
  const response=await fetch('/api/copilot/vision',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({image,candidates,consent:true}),signal});
  const payload=await response.json().catch(()=>null) as {notes?:unknown;error?:string}|null;
  const notes=parseCloudNotes(payload?.notes);
  if(!response.ok||!notes)throw new Error(payload?.error??'没有收到可用的云端结果。');
  return notes;
}
