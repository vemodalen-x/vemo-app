const flagsKey='luma-copilot-flags:v1';
export const defaultFlags={composition:true,library:true,capture:true,cloud:true};
export type CopilotFlags=typeof defaultFlags;

export function readFlags():CopilotFlags {
  if(typeof window==='undefined')return defaultFlags;
  if(new URLSearchParams(location.search).get('copilot')==='0')return {composition:false,library:false,capture:false,cloud:false};
  try{
    const saved=JSON.parse(localStorage.getItem(flagsKey)??'null') as Partial<CopilotFlags>|null;
    return Object.fromEntries(Object.entries(defaultFlags).map(([key,value])=>[key,typeof saved?.[key as keyof CopilotFlags]==='boolean'?saved[key as keyof CopilotFlags]:value])) as CopilotFlags;
  }catch{return defaultFlags;}
}

export function saveFlags(flags:CopilotFlags){
  try{localStorage.setItem(flagsKey,JSON.stringify(flags));}catch{ /* Session can still use the selected modules. */ }
}
