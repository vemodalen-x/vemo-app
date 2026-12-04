'use client';
import {useCallback,useEffect,useMemo,useState} from 'react';
import {getCopilotConfig} from '../api-client';
import type {CopilotConfig} from '../../domain/api-contract';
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
  const [cloudConfig,setCloudConfig]=useState<CopilotConfig|null>(null);
  useEffect(()=>setFlags(readFlags()),[]);
  const available=flags.library||flags.capture||flags.composition;
  const relevant=available&&(engaged||Boolean(boards?.length));
  useEffect(()=>{
    if(!relevant)return;
    let active=true;
    void Promise.all([import('./real-reference-index.json'),import('./default-index.json'),import('./index')]).then(async ([real,legacy,store])=>{
      const defaults=[...(real.default as ReferenceEntry[]),...(legacy.default as ReferenceEntry[])];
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
    if(!engaged||camera||!flags.cloud||cloudConfig!==null)return;
    const abort=new AbortController();
    void getCopilotConfig(abort.signal).then(data=>{
      if(!abort.signal.aborted)setCloudConfig(data);
    }).catch(()=>{if(!abort.signal.aborted)setCloudConfig({cloud:false,model:null});});
    return()=>abort.abort();
  },[engaged,camera,flags.cloud,cloudConfig]);
  const own=useMemo(()=>{
    const boardIds=new Set((boards??[]).map(board=>board.id));
    return personal.filter(entry=>boardIds.has(entry.boardId));
  },[boards,personal]);
  const real=useMemo(()=>initialReferences.filter(entry=>entry.boardId.startsWith('default-real-')),[initialReferences]);
  const libraryReferences=own.length?own:real;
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
    const fallback=new Map<string,Theme>();
    for(const entry of themes.length?real:references){
      const id='board:'+entry.boardId;
      const theme:Theme=fallback.get(id)??{id,name:entry.name,kind:entry.author?'构图':'光色',members:[]};
      theme.members.push(entry.id);fallback.set(id,theme);
    }
    return [...themes,...fallback.values()];
  },[references,themes,real]);
  const updateFlags=(value:CopilotFlags)=>{setFlags(value);saveFlags(value);};
  const chooseCapture=useCallback((value:CaptureSettings)=>{setCapture(value);void import('./index').then(store=>store.saveCaptureSettings(value)).catch(()=>{});},[]);
  const refreshFeedback=useCallback(()=>{void import('./index').then(store=>store.loadPreference()).then(setPreference).catch(()=>{});},[]);
  const refreshThemes=useCallback(()=>{void import('./index').then(store=>store.loadThemeEdits()).then(setEdits).catch(()=>{});},[]);
  const applyNotes=(entry:ReferenceEntry,cloud:CloudNotes)=>{
    const update=(list:ReferenceEntry[])=>list.map(item=>item.id===entry.id?{...item,cloud}:item);
    setPersonal(update);setInitial(update);
  };
  return {flags,updateFlags,capture,chooseCapture,preference,references,libraryReferences,themes,availableThemes,working,refreshFeedback,refreshThemes,applyNotes,cloudAllowed:flags.cloud&&cloudConfig?.cloud===true,compositionModel:cloudConfig?.compositionModel};
}
