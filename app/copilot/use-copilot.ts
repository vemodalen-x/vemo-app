'use client';
import {useCallback,useEffect,useMemo,useState} from 'react';
import type {InspirationBoard} from '../luts/inspiration';
import {defaultFlags,readFlags,saveFlags,type CopilotFlags} from './flags';
import type {CloudNotes} from './features';
import type {CaptureSettings} from './index';
import type {Preference,ReferenceEntry,Theme,ThemeEdit} from './recommend';

const initialCapture:CaptureSettings={strategy:'balanced'};

export function useCopilot(boards:InspirationBoard[]|null,engaged:boolean,camera:boolean){
  const [flags,setFlags]=useState<CopilotFlags>(defaultFlags);
  const [preference,setPreference]=useState<Preference>({});
  const [capture,setCapture]=useState<CaptureSettings>(initialCapture);
  const [initialReferences,setInitial]=useState<ReferenceEntry[]>([]);
  const [personal,setPersonal]=useState<ReferenceEntry[]>([]);
  const [working,setWorking]=useState(false);
  const [edits,setEdits]=useState<Record<string,ThemeEdit>>({});
  const [themes,setThemes]=useState<Theme[]>([]);
  const [cloudReady,setCloudReady]=useState<boolean|null>(null);
  useEffect(()=>setFlags(readFlags()),[]);
  const available=flags.library||flags.capture||flags.composition;
  const relevant=available&&(engaged||Boolean(boards?.length));
  useEffect(()=>{
    if(!relevant)return;
    let active=true;
    void Promise.all([import('./default-index.json'),import('./index')]).then(async ([refs,store])=>{
      const defaults=refs.default as ReferenceEntry[];
      const [settings,values,overrides]=await Promise.all([store.loadCaptureSettings(),store.loadPreference(),store.loadThemeEdits()]);
      if(!active)return;
      setInitial(defaults);setCapture(settings);setPreference(values);setEdits(overrides);
      const indexed=await Promise.all(defaults.map(async entry=>({...entry,cloud:await store.readCloudNote(entry.hash)})));
      if(active)setInitial(previous=>previous.map((entry,index)=>entry.cloud?entry:indexed[index]??entry));
    }).catch(()=>{});
    return()=>{active=false;};
  },[relevant]);
  useEffect(()=>{
    if(!available||!boards||camera)return;
    if(!boards.length){setPersonal([]);setWorking(false);return;}
    const abort=new AbortController();
    setWorking(true);
    const idle=setTimeout(()=>{
      void import('./index').then(store=>store.indexReferences(boards,abort.signal)).then(entries=>{
        if(!abort.signal.aborted)setPersonal(entries);
      }).catch(()=>{}).finally(()=>{if(!abort.signal.aborted)setWorking(false);});
    },180);
    return()=>{clearTimeout(idle);abort.abort();};
  },[boards,available,camera]);
  useEffect(()=>{
    if(!engaged||camera||!flags.cloud||cloudReady!==null)return;
    const abort=new AbortController();
    void fetch('/api/copilot/config',{signal:abort.signal}).then(async response=>{
      const data=await response.json() as {cloud?:boolean};if(!abort.signal.aborted)setCloudReady(response.ok&&data.cloud===true);
    }).catch(()=>{if(!abort.signal.aborted)setCloudReady(false);});
    return()=>abort.abort();
  },[engaged,camera,flags.cloud,cloudReady]);
  const own=useMemo(()=>{
    const boardIds=new Set((boards??[]).map(board=>board.id));
    return personal.filter(entry=>boardIds.has(entry.boardId));
  },[boards,personal]);
  const libraryReferences=own.length?own:initialReferences;
  const references=useMemo(()=>{
    const personalHashes=new Set(own.map(entry=>entry.hash));
    return [...own,...initialReferences.filter(entry=>!personalHashes.has(entry.hash))];
  },[own,initialReferences]);
  useEffect(()=>{
    if(!relevant||!libraryReferences.length){setThemes([]);return;}
    if(camera)return;
    const abort=new AbortController();
    void import('./theme-client').then(engine=>engine.analyzeThemes(libraryReferences,edits,abort.signal)).then(values=>{
      if(!abort.signal.aborted)setThemes(values);
    }).catch(()=>{});
    return()=>abort.abort();
  },[relevant,libraryReferences,edits,camera]);
  const availableThemes=useMemo(()=>{
    if(themes.length&&!own.length&&!capture.theme?.startsWith('board:'))return themes;
    const fallback=new Map<string,Theme>();
    for(const entry of themes.length?initialReferences:references){
      const id='board:'+entry.boardId;
      const theme=fallback.get(id)??{id,name:entry.boardName,kind:'光色',members:[]};
      theme.members.push(entry.id);fallback.set(id,theme);
    }
    return [...themes,...fallback.values()];
  },[references,themes,own.length,initialReferences,capture.theme]);
  const updateFlags=(value:CopilotFlags)=>{setFlags(value);saveFlags(value);};
  const chooseCapture=useCallback((value:CaptureSettings)=>{setCapture(value);void import('./index').then(store=>store.saveCaptureSettings(value)).catch(()=>{});},[]);
  const refreshFeedback=useCallback(()=>{void import('./index').then(store=>store.loadPreference()).then(setPreference).catch(()=>{});},[]);
  const refreshThemes=useCallback(()=>{void import('./index').then(store=>store.loadThemeEdits()).then(setEdits).catch(()=>{});},[]);
  const applyNotes=(entry:ReferenceEntry,cloud:CloudNotes)=>{
    const update=(list:ReferenceEntry[])=>list.map(item=>item.id===entry.id?{...item,cloud}:item);
    setPersonal(update);setInitial(update);
  };
  return {flags,updateFlags,capture,chooseCapture,preference,references,libraryReferences,themes,availableThemes,working,refreshFeedback,refreshThemes,applyNotes,cloudAllowed:flags.cloud&&cloudReady===true};
}
