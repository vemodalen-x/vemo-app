'use client';
import {lazy,Suspense,useState,useEffect,useRef,useCallback,type ChangeEvent,type ReactNode} from 'react';
import {Aperture,PanelsTopLeft,Layers3,CircleHelp,Upload,Maximize,Minimize,Columns2,SlidersHorizontal,Check,Sparkles,Download,RotateCcw,Activity,X,ChevronsLeftRight,Film,Camera,ImagePlus,FolderOpen,Focus,Scan,ChevronRight,Undo2,Redo2} from 'lucide-react';
import {Gallery} from './gallery';
import {exampleAsset,lookExample,LookGallery,LookStudy,type LookExample} from './look-gallery';
import {lookDescription} from './luts/look-copy';
import {realExamples} from './luts/examples';
import {CameraPreview,type CameraLook} from './camera-preview';
import {authoredLooks,baseRecipes,socialRecipes,recipes,defaults,editingPrompt,type Recipe,type Adjust} from './film';
import {canvasOf,currentCube,grade,inspect} from './pixels';
import {PhotoGrade} from './photo-grade';
import {encodeJpeg,renderGradedJpeg} from './grade-export';
import {loadLookBank} from './luts/bank';
import {adjustRecommendation,fallbackOptions,readRecommendationPixels,type Recommendation} from './luts/recommend';
import {resolveRecommendations,type RecommendationRequest} from './luts/resolve-recommendations';
import RecommendationWorker from './luts/recommendation.worker?worker';
import type {RecommendationReply,RecommendationTask} from './luts/recommendation.worker';
import type {InspirationMatch,InspirationBoard} from './luts/inspiration';
import {checkPhotoFile,photoFileTypes,readImage} from './photo-file';
import defaultInspiration from './luts/inspiration-defaults.json';
import {listBoards} from './luts/inspiration-store';
import {RecommendationNotes} from './luts/recommendation-notes';
import {sampleToneIndex,ToneLibrary,type ToneSelection} from './tone-library';
import {isToneId} from './luts/tones';
import {useCopilot} from './copilot/use-copilot';
import {getGenerationStatus} from './api-client';
import {awaitGeneration,downloadGeneration,forgetGeneration,GenerationError,loadGeneration,rememberGeneration,submitGeneration,type SavedGeneration} from './generation-session';
import {ProjectPanel} from './project-panel';
import {finishOptions,type Finish,type FinishRevision} from '../domain/ai-finish';
import {darkroomActive,darkroomFrame,neutralDarkroom,readDarkroom,type Darkroom} from '../domain/darkroom';
import './darkroom/darkroom.css';
import type {FinishReview} from '../domain/finish-review';
import type {GenerationJob} from '../domain/api-contract';
import {gradeOf,listProjects,readProjectImage,recipeOf,type Project,type ProjectGrade} from './project-store';
import {useStudioProject} from './use-studio-project';
import {CopilotBoundary} from './copilot/Boundary';
import type {Plan,ReferenceEntry} from './copilot/recommend';
import type {StudyCompositionTarget} from './inspiration-study';
import {isDefaultReference} from './copilot/framing';
import './copilot/copilot.css';
import {defaultGenerationPreset,generationPresets,generationSize,maxGenerationInputBytes,type GenerationPreset} from './generation-settings';
type DemoSelection={look:Recipe;sample:LookExample};
const DarkroomPanel=lazy(()=>import('./darkroom/panel'));
const DarkroomPreview=lazy(()=>import('./darkroom/preview'));
const DarkroomFramePreview=lazy(()=>import('./darkroom/preview').then(module=>({default:module.DarkroomFramePreview})));
const CompositionPanel=lazy(()=>import('./copilot/CompositionPanel'));
const LibraryPanel=lazy(()=>import('./copilot/LibraryPanel'));
const InspirationLibrary=lazy(()=>import('./inspiration-library').then(module=>({default:module.InspirationLibrary})));
type Photo={original:File|string;canvas:HTMLCanvasElement;small:HTMLCanvasElement;file:string;width:number;height:number;sample:boolean;sourceOnly:boolean;sceneId?:string;demo?:DemoSelection};
type Dialog='help'|'generation'|'inspiration'|'look-study'|'camera'|'composition'|'copilot-settings'|'capture-reference'|'projects'|null;
type Pair='original-lut'|'original-ai'|'lut-ai';
type ReferencePhoto={canvas:HTMLCanvasElement;thumbnail:string;name:string};
type AIResult={url:string;finish?:Finish;revision?:FinishRevision;width:number;height:number;requestedSize?:string;modelLabel?:string};
const familyFilters = [
  {id:'all',name:'全部收录'},
  {id:'real',name:'实拍样片'},
  {id:'social',name:'社媒灵感'},
  {id:'professional',name:'专业影调'},
  ...authoredLooks.filter(look=>look.featured).map(look=>({id:look.family!,name:look.familyName!})),
  {id:'control',name:'校准'},
  {id:'classic',name:'基础滤镜'},
];
const picture='alpine-source.jpg';
const featuredExamples=['neon-diary','cream-editorial','noon-in-color','mono'];
function saveBlob(blob:Blob,name:string){const u=URL.createObjectURL(blob),a=document.createElement('a');a.href=u;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),60000);}
async function generationJpeg(canvas:HTMLCanvasElement){
 const blob=await encodeJpeg(canvas,.93);
 return blob.size<=maxGenerationInputBytes?blob:encodeJpeg(canvas,.84);
}
function Modal({name,close,children,wide=false}:{name:string;close:()=>void;children:ReactNode;wide?:boolean}){
 const ref=useRef<HTMLDialogElement>(null);
 useEffect(()=>{const el=ref.current;el?.showModal();return()=>el?.close()},[]);
 return <dialog ref={ref} className={wide?"wide-modal":undefined} aria-label={name} onCancel={close} onClick={e=>{if(e.target===e.currentTarget){const rect=e.currentTarget.getBoundingClientRect();if(e.clientX<rect.left||e.clientX>rect.right||e.clientY<rect.top||e.clientY>rect.bottom)close();}}}><div className="modal-head"><h2>{name}</h2><button className="icon-btn" onClick={close} aria-label="关闭"><X/></button></div>{children}</dialog>;
}
function Slider({label,value,min,max,step=1,formatted,change}:{label:string;value:number;min:number;max:number;step?:number;formatted:string;change:(value:number)=>void}){
 return <label className="slider"><span>{label}<output>{formatted}</output></span><input type="range" aria-label={label} min={min} max={max} step={step} value={value} onChange={e=>change(+e.target.value)} style={{'--progress':(value-min)/(max-min)*100+'%'} as React.CSSProperties}/></label>;
}
export default function Studio(){
 const [tab,setTab]=useState<'studio'|'library'|'samples'>('studio'),[photo,setPhoto]=useState<Photo|null>(null),[baseUrl,setBaseUrl]=useState('/'+picture),[recipe,setRecipe]=useState<Recipe>(baseRecipes[0]),[ranked,setRanked]=useState<{options:Recommendation[];close:boolean}>({options:fallbackOptions,close:false});
 const [bankReady,setBankReady]=useState<boolean|null>(null);
 const [ranking,setRanking]=useState(false);
 const [lookupReady,setLookupReady]=useState(false);
 const [reference,setReference]=useState<ReferencePhoto|null>(null),[readingReference,setReadingReference]=useState(false);
 const [personal,setPersonal]=useState<InspirationBoard[]|null>(null);
 const [studyReference,setStudyReference]=useState<ReferenceEntry|null>(null);
 const [mode,setMode]=useState<'auto'|'source'>('auto'),[pinned,setPinned]=useState<string|null>(null);
 const [match,setMatch]=useState<InspirationMatch|null>(null),[adaptive,setAdaptive]=useState(false);
 const [pair,setPair]=useState<Pair>('original-lut');
 const [recommendationThumbs,setRecommendationThumbs]=useState<Record<string,string>>({});
 useEffect(()=>()=>{for(const url of Object.values(recommendationThumbs))if(url.startsWith('blob:'))URL.revokeObjectURL(url);},[recommendationThumbs]);
 const [libraryFamily,setLibraryFamily]=useState('all');
 const [libraryTone,setLibraryTone]=useState<ToneSelection|null>(null);
 const [studyLook,setStudyLook]=useState<Recipe|null>(null);
 const [studyFullscreen,setStudyFullscreen]=useState(false);
 const [studySample,setStudySample]=useState<LookExample|null>(null);
 const [studioOpened,setStudioOpened]=useState(false);
 const manualLook=useRef(false);
 const initialStudioLoad=useRef(false);
 const initialDemo=useRef<DemoSelection|undefined>(undefined);
 const referenceInput=useRef<HTMLInputElement>(null),referenceRevision=useRef(0);
 const [analysis,setAnalysis]=useState<ReturnType<typeof inspect>|null>(null),[adj,setAdj]=useState<Adjust>(defaults),[compare,setCompare]=useState(false),[split,setSplit]=useState(50),[wide,setWide]=useState(false),[drag,setDrag]=useState(false);
 const [darkroom,setDarkroom]=useState<Darkroom>(neutralDarkroom);
 const [darkroomOpen,setDarkroomOpen]=useState(false);
 const darkroomApplied=darkroomActive(darkroom);
 const framed=darkroomApplied&&(darkroom.ratio!=='original'||!!darkroom.rotate||!!darkroom.stretch);
 const frame=photo&&darkroomApplied?darkroomFrame(photo.canvas.width,photo.canvas.height,darkroom):undefined;
 const appliedLabel=darkroomApplied?'暗房成片':'LUT 应用图';
 const [dialog,setDialog]=useState<Dialog>(null),[busy,setBusy]=useState(false),[ready,setReady]=useState<boolean|null>(null),[output,setOutput]=useState<AIResult|null>(null),[notice,setNotice]=useState(''),[jobError,setJobError]=useState(''),[loading,setLoading]=useState(false);
 const [shotPlan,setShotPlan]=useState<Plan|null>(null);
 const [shotAccepted,setShotAccepted]=useState(false);
 useEffect(()=>{
   if(new URLSearchParams(window.location.search).get('view')==='inspiration')setDialog('inspiration');
 },[]);
 const copilot=useCopilot(personal,dialog==='inspiration'||dialog==='composition'||dialog==='camera',dialog==='camera');
 const [exporting,setExporting]=useState(false);
 const exportLock=useRef(false);
 const [backgroundGeneration,setBackgroundGeneration]=useState(false);
 const [generationPreset,setGenerationPreset]=useState<GenerationPreset>(defaultGenerationPreset);
 const [finish,setFinish]=useState<Finish>('expressive');
 const [finishReview,setFinishReview]=useState<{url:string;value:FinishReview}|null>(null);
 const assessment=finishReview?.url===output?.url?finishReview?.value:undefined;
 useEffect(()=>{
   if(dialog!=='generation'||!photo||!output||darkroomApplied)return;
   let current=true;
   void import('./finish-review-client').then(module=>module.reviewRenderedFinish(photo.small,output.url,recipe,adj))
     .then(value=>{if(current)setFinishReview({url:output.url,value});}).catch(()=>{});
   return()=>{current=false;};
 },[dialog,photo,output,recipe,adj,darkroomApplied]);
 const input=useRef<HTMLInputElement>(null),version=useRef(0),jobLock=useRef(false),gradeVersion=useRef(0),dragDepth=useRef(0),timer=useRef<ReturnType<typeof setTimeout>|null>(null);
 const selected=recipe.id,preset=!darkroomApplied&&!!photo?.sample&&selected==='warm'&&adj.strength===75&&adj.temp===0&&adj.exposure===0;
 const say=useCallback((message:string)=>{setNotice(message);if(timer.current)clearTimeout(timer.current);timer.current=setTimeout(()=>setNotice(''),4600);},[]);
 const projects = useStudioProject(say);
 const {activate:activateProject, setGrade:setProjectGrade, undoRedo}=projects;
 const gradeRef=useRef({recipe,adjustment:adj,darkroom});
 gradeRef.current={recipe,adjustment:adj,darkroom};
 useEffect(()=>()=>{if(timer.current)clearTimeout(timer.current)},[]);
 useEffect(()=>()=>{if(baseUrl.startsWith('blob:'))URL.revokeObjectURL(baseUrl)},[baseUrl]);
 const load=useCallback(async(file?:File,startOriginal=false,demo?:DemoSelection,cameraLook?:CameraLook,plan?:Plan,stored?:Project,importing=false,sceneId?:string)=>{
  const v=++version.current;gradeVersion.current++;setLoading(true);
  let url=demo?exampleAsset(demo.look.id,'original',demo.sample):'/'+picture;
  try{
   if(file){checkPhotoFile(file);url=URL.createObjectURL(file);}
   const img=await readImage(url);if(v!==version.current)return;
   const previewEdge=window.matchMedia('(max-width: 760px)').matches?840:1280;
   const canvas=canvasOf(img,img.naturalWidth,img.naturalHeight,3072);
   const small=canvasOf(canvas,canvas.width,canvas.height,previewEdge);
   const m=inspect(small);
   const originalPreview=file?await encodeJpeg(small):null;
   if(v!==version.current)return;
   manualLook.current=!!cameraLook;
   if(cameraLook){setRecipe(cameraLook.recipe);setAdj(cameraLook.adjustment);}
   const grade=cameraLook??{recipe:baseRecipes[0],adjustment:defaults};
   const nextDarkroom=readDarkroom(stored?.grade.darkroom)??neutralDarkroom;
   gradeRef.current={...grade,darkroom:nextDarkroom};
   setDarkroom(nextDarkroom);
   if(stored)setDarkroomOpen(darkroomActive(nextDarkroom));
   activateProject(file,gradeOf(grade.recipe,grade.adjustment,nextDarkroom),stored,importing,sceneId);
   setBaseUrl(originalPreview?URL.createObjectURL(originalPreview):url);
   setPhoto({original:file??url,canvas,small,width:img.naturalWidth,height:img.naturalHeight,file:file?.name??(demo?demo.look.id+'.webp':'ALPINE_001.JPG'),sample:!file&&!demo,sourceOnly:startOriginal,sceneId:!file&&!demo?'s1':stored?.sceneId??sceneId,demo});
   setShotPlan(plan??null);setShotAccepted(false);
   setAnalysis(m);setCompare(false);setSplit(50);setOutput(null);setJobError('');
   if(file||demo){
     setStudioOpened(true);
     setTab('studio');
     location.hash='studio';
     window.scrollTo(0,0);
   }

  }catch(e){if(v===version.current)say((e as Error).message);}
  finally{if(file&&url.startsWith('blob:'))URL.revokeObjectURL(url);if(v===version.current)setLoading(false);}
 },[say,activateProject]);
 useEffect(()=>{
   const sync=()=>{
     const hash=location.hash;
     const pro=hash==='#library/pro'||hash.startsWith('#library/pro/');
     const real=hash==='#library/real';
     const next=hash.startsWith('#samples')?'samples':hash==='#library'||pro||real?'library':'studio';
     setTab(next);
     if(next==='studio')setStudioOpened(true);
     if(pro){
       const id=hash.slice('#library/pro/'.length);
       setLibraryTone(isToneId(id)?id:'overview');
     }else if(hash==='#library'||real){
       setLibraryTone(null);
       if(real)setLibraryFamily('real');
       else setLibraryFamily(value=>value==='real'?'all':value);
     }
   };
   sync();
   window.addEventListener('hashchange',sync);
   return()=>window.removeEventListener('hashchange',sync);
 },[]);
 const selectTone=(tone:ToneSelection|null)=>{
   setLibraryTone(tone);
   location.hash=tone===null?(libraryFamily==='real'?'library/real':'library'):tone==='overview'?'library/pro':'library/pro/'+tone;
 };
 const go=(target:'studio'|'library'|'samples')=>{
   if(target!==tab)window.scrollTo(0,0);
   if(target==='studio')setStudioOpened(true);
   setTab(target);
   if(target==='library')selectTone(libraryTone);
   else location.hash=target;
 };
 const tryScene=async(path:string,name:string)=>{try{const r=await fetch(path);if(!r.ok)throw Error();const blob=await r.blob();await load(new File([blob],name,{type:'image/jpeg'}),true,undefined,undefined,undefined,undefined,false,/^S[1-8](?=-)/.exec(name)?.[0].toLowerCase());}catch{say('样片暂时无法读取，请重试。')}};
 useEffect(()=>{
   if(tab==='samples'||bankReady!==null)return;
   let active=true;
   loadLookBank().then(value=>{if(active)setBankReady(value)});
   return ()=>{active=false};
 },[tab,bankReady]);
 useEffect(()=>{
   if(!studioOpened)return;
   if(!initialStudioLoad.current){
     initialStudioLoad.current=true;
     if (!photo) {
       const initial=version.current;
       void (async ()=>{
         try {
           const [last]=await listProjects();
           if(version.current!==initial)return;
           if(last){
             const file=await readProjectImage(last);
             if(version.current!==initial)return;
             const recipe=recipeOf(last.grade);
             if(file&&recipe){await load(file,false,undefined,{recipe,adjustment:last.grade.adjustment},undefined,last);return;}
           }
         } catch { /* The built-in sample still works in browsers that disable storage. */ }
         if(version.current===initial)await load();
       })();
     }
   }
 },[studioOpened,load,photo]);
 useEffect(()=>{
   if(studioOpened)listBoards().then(setPersonal).catch(()=>setPersonal([]));
 },[studioOpened]);
 useEffect(()=>{
   if(dialog!=='generation'||ready!==null)return;
   const controller=new AbortController();
   getGenerationStatus(controller.signal)
     .then(value=>{if(!controller.signal.aborted)setReady(value.ready===true);})
     .catch(()=>{if(!controller.signal.aborted)setReady(false);});
   return ()=>controller.abort();
 },[dialog,ready]);
 useEffect(()=>{
   if(!photo || !studioOpened || bankReady===null || personal===null)return;
   const boards=[...personal,...defaultInspiration];
   const request: RecommendationRequest = {
     source: readRecommendationPixels(photo.small),
     reference: reference ? readRecommendationPixels(reference.canvas) : null,
     boards: mode==='auto' ? boards.map(board=>({...board,photos:board.photos.map(photo=>({...photo,thumbnail:'',preview:undefined}))})) : null,
     pinned,
     sceneId:photo.sceneId,
   };
   let worker: Worker | undefined;
   let active=true;

   const edge=window.matchMedia('(max-width: 760px)').matches?144:208;
   const apply = (result: ReturnType<typeof resolveRecommendations>, previews?: Record<string,Blob>|null) => {
     if(!active)return;
     const images:Record<string,string>={};
     if(previews){
       for(const [id,blob] of Object.entries(previews))images[id]=URL.createObjectURL(blob);
     }else{
       const mini=canvasOf(photo.small,photo.small.width,photo.small.height,edge);
       const target=document.createElement('canvas');
       for(const option of result.options){
         grade(mini,target,option.look,adjustRecommendation(option));
         images[option.look.id]=target.toDataURL('image/jpeg',.87);
       }
     }
     const match=result.match;
     const displayBoard=match&&boards.find(board=>board.id===match.board.id);
     setMatch(match&&displayBoard?{...match,board:displayBoard,photos:match.photos.flatMap(photo=>{
       const original=displayBoard.photos.find(item=>item.id===photo.id);
       return original?[original]:[];
     })}:null);
     setAdaptive(result.adaptive);
     setRanked(result);setRecommendationThumbs(images);setRanking(false);setLookupReady(true);
     const demo=photo.demo!==initialDemo.current?photo.demo:undefined;
     initialDemo.current=photo.demo;
     if(manualLook.current)return;
     const top=result.options[0];
     gradeVersion.current++;
     const nextRecipe=demo?.look??top.look;
     const nextAdjustment=demo?{...defaults,strength:demo.sample.strength}
       :photo.sourceOnly&&!reference&&!pinned?{...defaults,strength:0}:adjustRecommendation(top);
     gradeRef.current={recipe:nextRecipe,adjustment:nextAdjustment,darkroom:gradeRef.current.darkroom};
     setRecipe(nextRecipe);setAdj(nextAdjustment);
     setProjectGrade(nextRecipe,nextAdjustment,undefined,false,gradeRef.current.darkroom);
     setOutput(null);setJobError('');
   };

   setRanking(true);
   if(bankReady){
     try{
       worker=new RecommendationWorker();
       worker.onmessage=(event:MessageEvent<RecommendationReply|null>)=>{
         worker?.terminate();
         if(event.data)apply(event.data.result,event.data.previews);
         else apply(resolveRecommendations(request,false));
       };
       worker.onerror=()=>{
         worker?.terminate();
         if(active)apply(resolveRecommendations(request,false));
       };
       const preview=typeof OffscreenCanvas==='function'?readRecommendationPixels(photo.small,edge):undefined;
       const task:RecommendationTask={...request,preview};
       worker.postMessage(task);
     }catch{
       worker?.terminate();
       apply(resolveRecommendations(request,false));
     }
   }else{
     apply(resolveRecommendations(request,false));
   }
   return ()=>{active=false;worker?.terminate()};
 },[photo,reference,bankReady,personal,mode,pinned,studioOpened,setProjectGrade]);
 useEffect(()=>{if(!wide)return;const handler=(e:KeyboardEvent)=>{if(e.key==='Escape')setWide(false)};window.addEventListener('keydown',handler);const old=document.body.style.overflow;document.body.style.overflow='hidden';return()=>{window.removeEventListener('keydown',handler);document.body.style.overflow=old}},[wide]);
 const applyGrade=useCallback((nextRecipe:Recipe,adjustment:Adjust,rememberChange=true,group?:string,nextDarkroom=gradeRef.current.darkroom)=>{
   manualLook.current=true;gradeVersion.current++;
   gradeRef.current={recipe:nextRecipe,adjustment,darkroom:nextDarkroom};
   setRecipe(nextRecipe);setAdj(adjustment);setDarkroom(nextDarkroom);setOutput(null);setJobError('');
   if(rememberChange)setProjectGrade(nextRecipe,adjustment,group,true,nextDarkroom);
 },[setProjectGrade]);
 const historyStep=useCallback((direction:'undo'|'redo')=>{
   const state=undoRedo(direction);
   const nextRecipe=state&&recipeOf(state);
   if(state&&nextRecipe)applyGrade(nextRecipe,state.adjustment,false,undefined,state.darkroom??neutralDarkroom);
 },[undoRedo,applyGrade]);
 useEffect(()=>{
   if(tab!=='studio'||dialog)return;
   const keys=(event:KeyboardEvent)=>{
     const target=event.target as HTMLElement|null;
     if(target?.closest('input,textarea,[contenteditable]')||!(event.metaKey||event.ctrlKey)||event.altKey||event.key.toLowerCase()!=='z')return;
     event.preventDefault();
     historyStep(event.shiftKey?'redo':'undo');
   };
   window.addEventListener('keydown',keys);
   return()=>window.removeEventListener('keydown',keys);
 },[tab,dialog,historyStep]);
 const change=(patch:Partial<Adjust>)=>{
   const {recipe,adjustment}=gradeRef.current;
   const keys=Object.keys(patch);
   applyGrade(recipe,{...adjustment,...patch},true,keys.length===1?keys[0]:undefined);
 };
 const changeDarkroom=(patch:Partial<Darkroom>,group?:string)=>{
   const current=gradeRef.current;
   applyGrade(current.recipe,current.adjustment,true,group&&'darkroom:'+group,{...current.darkroom,...patch});
 };
 const pick=(r:Recipe,strength=defaults.strength)=>{
   applyGrade(r,{...defaults,strength});
   go('studio');
   if(window.matchMedia('(max-width: 800px)').matches)window.scrollTo(0,0);
 };
 const exportPhoto=async()=>{
   if(!photo||exportLock.current)return;
   exportLock.current=true;
   setExporting(true);
   try{
     const blob=await renderGradedJpeg(photo.canvas,recipe,adj,.94,undefined,darkroom);
     saveBlob(blob,'Luma-'+photo.file.replace(/\.[^.]+$/,'')+'-'+recipe.en.replaceAll(' ','-')+'.jpg');
     say(darkroomApplied?'暗房成片已导出':'滤镜照片已导出');
     if(copilot.flags.library)void import('./copilot/index').then(store=>store.recordFeedback('export',recipe.id)).then(copilot.refreshFeedback).catch(()=>{});
   }catch{say('导出失败，请重试。');}
   finally{exportLock.current=false;setExporting(false);}
 };
 const inputChanged=(e:ChangeEvent<HTMLInputElement>)=>{const f=e.target.files?.[0];e.target.value='';if(f)load(f);};
 const useReferenceImage=async(src:File|string,name:string,fromLibrary=false)=>{
   const revision=++referenceRevision.current;
   setReadingReference(true);
   let objectUrl='';
   try{
     if(typeof src!=='string'){
       checkPhotoFile(src);
       objectUrl=URL.createObjectURL(src);
     }
     const image=await readImage(typeof src==='string'?src:objectUrl);
     if(revision!==referenceRevision.current)return false;
     const canvas=canvasOf(image,image.naturalWidth,image.naturalHeight,320);
     manualLook.current=false;
     setReference({canvas,thumbnail:canvas.toDataURL('image/jpeg',.82),name});
     if(fromLibrary){
       setMode('auto');setPinned(null);setDialog(null);go('studio');say('已选择这张作品作为追色参考');
     }
     return true;
   }catch(error){
     if(revision===referenceRevision.current&&!fromLibrary)say((error as Error).message);
     return false;
   }finally{
     if(objectUrl)URL.revokeObjectURL(objectUrl);
     if(revision===referenceRevision.current)setReadingReference(false);
   }
 };
 const useStudyComposition=async(target:StudyCompositionTarget,signal:AbortSignal)=>{
   try{
     const [image,{analyzePixels}]=await Promise.all([readImage(target.image),import('./copilot/features')]);
     if(signal.aborted)return false;
     const canvas=canvasOf(image,image.naturalWidth,image.naturalHeight,160);
     try{
       const data=canvas.getContext('2d')!.getImageData(0,0,canvas.width,canvas.height).data;
       const features=analyzePixels({width:canvas.width,height:canvas.height,data});
       features.aspect=image.naturalWidth/image.naturalHeight;
       const id='study:'+(target.personal?.contentHash??target.personal?.id??target.example?.id??target.image);
       setStudyReference({id,hash:id,name:target.title,features,thumbnail:target.personal?.thumbnail??target.image,
         preview:target.image,boardId:target.personal?'personal-study':'default-real-study',
         boardName:target.personal?'我的灵感':'场景案例',sourceUrl:target.example?.source});
       setDialog('composition');
       return true;
     }finally{canvas.width=1;canvas.height=1;}
   }catch{return false;}
 };
 const changeReference=(event:ChangeEvent<HTMLInputElement>)=>{
   const file=event.target.files?.[0];
   event.target.value='';
   if(file)void useReferenceImage(file,file.name);
 };
 const removeReference=()=>{
   referenceRevision.current++;
   setReadingReference(false);
   setReference(null);
 };
 const exportLook=()=>{
   const text=currentCube(recipe,adj,darkroomApplied?darkroom:undefined);
   saveBlob(new Blob([text],{type:'text/plain;charset=utf-8'}),recipe.name+'-'+adj.strength+'.cube');
   say(darkroomApplied?'已导出暗房全局色彩 LUT':'已导出 33³ sRGB LUT');
 };
 const visibleLibrary=(bankReady?recipes:[...socialRecipes,...baseRecipes]).filter(look=>{
   if(libraryFamily==='all')return true;
   if(libraryFamily==='real')return Object.hasOwn(realExamples,look.id);
   if(libraryFamily==='social')return look.collection==='social';
   if(libraryFamily==='professional')return look.collection==='professional';
   if(libraryFamily==='classic')return look.lutIndex===undefined&&!look.collection;
   return look.family===libraryFamily;
 });
 if(libraryFamily==='all'){
   const order=(look:Recipe)=>{const rank=featuredExamples.indexOf(look.id);return rank===-1?featuredExamples.length:rank};
   visibleLibrary.sort((a,b)=>order(a)-order(b));
 }
 const showStudy=(look:Recipe,fullscreen=false,sample=lookExample(look.id))=>{
   setStudyLook(look);setStudySample(sample);setStudyFullscreen(fullscreen);setDialog('look-study');
 };
 const useExample=(look:Recipe,example:LookExample,strength:number)=>{
   const sample={...example,strength};
   setDialog(null);
   void load(undefined,false,{look,sample});
 };
 const chooseBoard=(id:string)=>{
   manualLook.current=false;
   removeReference();
   setPinned(id);setMode('auto');setDialog(null);go('studio');
 };
 const automatic=()=>{
   manualLook.current=false;
   removeReference();
   setPinned(null);setMode('auto');
 };
 const sourceOnly=()=>{
   manualLook.current=false;
   removeReference();
   setPinned(null);setMode('source');
 };
 const openAI=()=>{if(ready===false)setReady(null);setJobError('');setPair(output?'lut-ai':'original-lut');setDialog('generation');};
 const projectKey=projects.project?.id??(typeof photo?.original==='string'?'built-in:'+photo.original:'unsaved');
 const fingerprint=JSON.stringify(gradeOf(recipe,adj,darkroom));
 const placeResult=useCallback(async(job:SavedGeneration,result:GenerationJob,rev:number,signal?:AbortSignal)=>{
   if(result.state!=='succeeded')throw new Error(result.error??'这次成片未完成，可以重新生成。');
   if(rev!==gradeVersion.current||signal?.aborted)return;
   const url=URL.createObjectURL(await downloadGeneration(job,signal));
   try {
     const image=await readImage(url);
     if(rev!==gradeVersion.current||signal?.aborted){URL.revokeObjectURL(url);return;}
     setOutput({url,finish:job.finish,revision:job.revision,width:image.naturalWidth,height:image.naturalHeight,requestedSize:result.requestedSize??undefined,modelLabel:result.model??undefined});
     setPair('lut-ai');
   } catch (error) {URL.revokeObjectURL(url);throw error;}
 },[]);
 useEffect(()=>()=>{if(output?.url.startsWith('blob:'))URL.revokeObjectURL(output.url);},[output]);
 useEffect(()=>{
   if(dialog!=='generation'||!photo||jobLock.current||output)return;
   const saved=loadGeneration(projectKey,fingerprint);
   if(!saved)return;
   const controller=new AbortController();
   const rev=gradeVersion.current;
   setBusy(true);
   void awaitGeneration(saved,controller.signal).then(result=>placeResult(saved,result,rev,controller.signal)).catch(error=>{
     if(controller.signal.aborted||rev!==gradeVersion.current)return;
     if(error instanceof GenerationError&&[404,410].includes(error.status))forgetGeneration(projectKey,saved.id);
     setJobError(error instanceof Error?error.message:'这次成片暂时无法恢复。');
   }).finally(()=>{if(!controller.signal.aborted)setBusy(false);});
   return()=>{controller.abort();if(!jobLock.current)setBusy(false);};
 },[dialog,photo,projectKey,fingerprint,placeResult]);
 const generate=async(revision?:FinishRevision)=>{
  if(!photo||!ready||jobLock.current||busy)return;
  jobLock.current=true;setBusy(true);setJobError('');setBackgroundGeneration(false);
  const rev=gradeVersion.current;
  const settings=generationPresets[generationPreset];
  let job:SavedGeneration|undefined;
  try{
    const src=canvasOf(photo.canvas,photo.canvas.width,photo.canvas.height,settings.inputEdge);
    let original=src;
    if(darkroomApplied){
      const {drawDarkroomFrame}=await import('./darkroom/render');
      original=drawDarkroomFrame(src,src.width,src.height,document.createElement('canvas'),darkroom) as HTMLCanvasElement;
    }
    const [originalJpeg,referenceJpeg]=await Promise.all([
      generationJpeg(original),renderGradedJpeg(src,recipe,adj,.93,maxGenerationInputBytes,darkroom),
    ]);
    if(rev!==gradeVersion.current)return;
    job=rememberGeneration(projectKey,fingerprint,finish,revision);
    const input={original:originalJpeg,reference:referenceJpeg,recipe:recipe.id,
      adjust:adj,preset:generationPreset,finish,revision,width:frame?.width??photo.width,height:frame?.height??photo.height};
    const result=await submitGeneration(input,job);
    if(result.state==='queued'){
      setBackgroundGeneration(true);
      say('任务已进入后台队列，可以离开页面。');
      const controller=new AbortController();
      const limit=setTimeout(()=>controller.abort(),215_000);
      try { await placeResult(job,await awaitGeneration(job,controller.signal),rev,controller.signal); }
      catch (error) {
        if (controller.signal.aborted) throw new Error('任务仍在后台处理，可稍后恢复成片。');
        throw error;
      } finally { clearTimeout(limit);setBackgroundGeneration(false); }
    }else await placeResult(job,result,rev);
  }catch(e){
    if(job&&e instanceof GenerationError&&e.status<500&&e.status!==409)forgetGeneration(projectKey,job.id);
    if(rev===gradeVersion.current)setJobError(e instanceof TypeError
      ?'连接中断。可通过「恢复上次成片」查看此次任务。':(e as Error).message||'生成失败，请重试。');
  }finally{setBusy(false);jobLock.current=false;}
 };
 const recoverGeneration=async()=>{
   const saved=loadGeneration(projectKey,fingerprint);
   if(!saved||busy||jobLock.current)return;
   const rev=gradeVersion.current;
   jobLock.current=true;setBusy(true);setJobError('');
   const abort=new AbortController();
   const timer=setTimeout(()=>abort.abort(),215_000);
   try{await placeResult(saved,await awaitGeneration(saved,abort.signal),rev,abort.signal);}
   catch(e){
     if(e instanceof GenerationError&&[404,410].includes(e.status))forgetGeneration(projectKey,saved.id);
     if(rev===gradeVersion.current)setJobError(e instanceof Error?e.message:'暂时无法恢复此次成片。');
   }finally{clearTimeout(timer);jobLock.current=false;setBusy(false);}
 };
 const showAISample=async()=>{
   const rev=gradeVersion.current;
   try{
     const url='/alpine-edited.jpg';
     const image=await readImage(url);
     if(rev!==gradeVersion.current||jobLock.current)return;
     setOutput({url,width:image.naturalWidth,height:image.naturalHeight});setPair('lut-ai');
   }catch{say('样片加载失败，请重试。');}
 };
 const actualSize=output&&`${output.width} × ${output.height}`;
 const resizedOutput=output?.requestedSize&&output.requestedSize!==`${output.width}x${output.height}`;
 const plannedSize=photo?generationSize(photo.width,photo.height,generationPreset).replace('x',' × '):'';
 const label=photo?.demo?.sample.title??(photo?.sample!==false?'Alpine Reverie':photo.file.replace(/\.[^.]+$/,''));
 const filterCard=(option:Recommendation,idx:number)=>{
   const r=option.look;
   return <button key={r.id} className={'filter-card '+(selected===r.id?'active':'')} aria-pressed={selected===r.id}
     onClick={()=>{applyGrade(r,adjustRecommendation(option));go('studio');if(window.matchMedia('(max-width: 800px)').matches)window.scrollTo(0,0);}} title={r.source?[r.source,...(r.aliases??[])].join(' · '):undefined}>
     <div className="thumb">
       <img src={recommendationThumbs[r.id]||'/'+picture} alt="" loading="eager"/>
       {selected===r.id&&<span className="checked"><Check size={12} strokeWidth={3}/></span>}
       {idx===0&&<span className="best"><Sparkles size={11}/>首选</span>}
     </div>
     <div className="filter-caption">
       <b>{r.name}</b><em>{r.en}</em>
       <small className="look-family-caption">{option.detail} · {option.strength}%</small>
     </div>
   </button>;
 };
 const compareBtn=<button className={'compare-btn '+(compare?'on':'')} aria-pressed={compare} onClick={()=>setCompare(!compare)}><Columns2 size={15}/>前后对比</button>;
 return <>
  <header className="top"><div className="top-inner"><a className="brand" href="#studio" onClick={()=>go('studio')} aria-label="Luma Studio 工作台"><img src="/favicon.svg" alt=""/><strong>Luma<span>Studio</span></strong></a>
  <nav aria-label="主导航"><button aria-current={tab==='studio'?'page':undefined} className={tab==='studio'?'nav-active':''} onClick={()=>go('studio')}><PanelsTopLeft/>工作台</button><button aria-current={tab==='library'?'page':undefined} className={tab==='library'?'nav-active':''} onClick={()=>go('library')}><Layers3/>滤镜库</button><button aria-current={tab==='samples'?'page':undefined} className={tab==='samples'?'nav-active':''} onClick={()=>go('samples')}><Film/>场景样片</button><a href="/studies"><Columns2/>风格对照</a></nav><button className="help" aria-label="使用指南" onClick={()=>setDialog('help')}><CircleHelp size={17}/><span>使用指南</span></button></div></header>
  <main id="studio" className={tab==='library'?'look-library-page':undefined}><div className="page-heading"><div><h1>{tab==='studio'?'影调工作台':tab==='samples'?'场景样片':'滤镜库'}<em>{tab==='studio'?'Film Lab':tab==='samples'?'Field Notes':'Film Library'}</em></h1><p>{tab==='studio'?'根据画面的光线与色彩，找到适合这张照片的影调。':tab==='samples'?'八张 AI 创作样片。打开照片，观察光线、颜色与影调配方。':'同一张照片，左边是原图，右边是调色后。点开可全屏比较。'}</p></div>{tab==='samples'?<a className="upload" href="/samples/Luma_Scene_Studies.zip" download><Download size={17}/>下载整套样片</a>:<div className="page-photo-actions"><button className="upload" onClick={()=>input.current?.click()} disabled={loading}><Upload size={17}/>{loading?'读取中…':'上传照片'}</button>{tab==='studio'&&<button className="secondary open-camera" onClick={()=>setDialog('camera')} disabled={loading}><Camera size={17}/>相机取景</button>}</div>}<input ref={input} hidden type="file" accept={photoFileTypes} onChange={inputChanged}/></div>
  {tab==='studio'&&<div className="studio-project-bar"><button className="secondary" onClick={()=>{void projects.flush();setDialog('projects');}}><FolderOpen size={16}/>本机项目</button>
    {projects.project&&<div><strong>{projects.project.title}</strong><small role="status">{projects.saveState==='saved'?'已保存到此设备':projects.saveState==='saving'?'正在保存…':'无法自动保存，请检查浏览器存储空间'}</small></div>}
  </div>}
  {tab==='studio'?<div className="workspace">
  <section className={'viewer '+(wide?'expanded ':'')+(drag?'dragging':'')} aria-label="照片预览" onDragOver={e=>e.preventDefault()} onDragEnter={e=>{e.preventDefault();dragDepth.current++;setDrag(true)}} onDragLeave={()=>{if(--dragDepth.current<=0)setDrag(false)}} onDrop={e=>{e.preventDefault();dragDepth.current=0;setDrag(false);const f=e.dataTransfer.files[0];if(f)load(f)}}>
  <div className={'photo-stage'+(frame?' darkroom-stage':'')} style={photo?{'--photo-ratio':frame?frame.width/frame.height:photo.width/photo.height} as React.CSSProperties:undefined}>
    {framed&&photo?<Suspense fallback={<img className="original-photo" src={baseUrl} alt="原图"/>}><DarkroomFramePreview source={photo.small} darkroom={darkroom} className="original-photo" label="原图 · 同画幅"/></Suspense>
      :<img className="original-photo" src={baseUrl} alt={photo?.demo?.sample.title??(photo?.sample===false?'上传的原始照片':'金色晨光照亮山峰，山下的针叶林倒映在湖面上')}/>}
    {darkroomApplied?<Suspense fallback={null}><DarkroomPreview source={wide?photo?.canvas:photo?.small} recipe={recipe} adjustment={adj} darkroom={darkroom} className="graded-photo" label="胶片暗房预览"
      style={{clipPath:compare?'inset(0 0 0 '+split+'%)':undefined}} edge={wide?1380:980} bankReady={bankReady}/></Suspense>
    :<PhotoGrade source={wide?photo?.canvas:photo?.small} recipe={recipe} adjustment={adj} className="graded-photo"
      label="当前影调预览" style={{clipPath:compare?'inset(0 0 0 '+split+'%)':undefined}} edge={wide?1920:1280} bankReady={bankReady}/>}

  <div className="frame-shade"/><div className="viewer-label"><span className="status-dot"/>{compare?'前后对比':darkroomApplied?'胶片暗房预览':'影调预览'}</div><button className="expand-btn" aria-label={wide?'退出大图':'放大预览'} onClick={()=>setWide(!wide)}>{wide?<Minimize/>:<Maximize/>}</button>
  {compare?<><div className="split-line" style={{left:split+'%'}}><i><ChevronsLeftRight size={17}/></i></div><input className="wipe" type="range" min="0" max="100" value={split} aria-label="拖动对比原图与滤镜" onChange={e=>setSplit(+e.target.value)}/><div className="compare-labels"><b>原图</b><b>{darkroomApplied?appliedLabel:recipe.name}</b></div></>:<div className="photo-caption"><div><i/>{photo?.demo?'滤镜样片':photo?.sample===false?'当前照片':'演示样片'}</div><strong>{label}</strong></div>}
  {drag&&<div className="drop-cover"><Upload/>松开以导入照片</div>}</div>
  <div className="viewer-shortcuts"><a href="#adjustments" onClick={e=>{e.preventDefault();document.getElementById('adjustments')?.scrollIntoView({block:'start'})}}><SlidersHorizontal size={16}/>调色</a><a href="#recommended-looks" onClick={e=>{e.preventDefault();document.getElementById('recommended-looks')?.scrollIntoView({block:'start'})}}><Layers3 size={16}/>推荐滤镜</a></div>
  <div className="viewer-foot"><div className="file-meta"><Focus size={17}/><span>{photo?.file||'ALPINE_001.JPG'}</span><i/> <span>{frame?.width??photo?.width??1536} × {frame?.height??photo?.height??820}</span></div>{compareBtn}</div></section>
  <aside className="panel" id="adjustments"><div className="panel-head"><h2><SlidersHorizontal size={19}/>调色面板</h2><div className="studio-history">
  {projects.project&&<><button className="icon-btn" aria-label="撤销调色" title="撤销调色" disabled={!projects.project.history.past.length} onClick={()=>historyStep('undo')}><Undo2 size={16}/></button><button className="icon-btn" aria-label="重做调色" title="重做调色" disabled={!projects.project.history.future.length} onClick={()=>historyStep('redo')}><Redo2 size={16}/></button></>}
  <button className="icon-btn" title="重置调节" aria-label="重置调节" onClick={()=>{if(darkroomOpen){changeDarkroom(neutralDarkroom);say('已重置暗房调整');}else{change(defaults);say('已恢复当前配方的默认参数');}}}><RotateCcw size={16}/></button></div></div>
  <div className="darkroom-mode" aria-label="调色模式">
    <button type="button" aria-pressed={!darkroomOpen} onClick={()=>setDarkroomOpen(false)}><SlidersHorizontal size={16}/>快捷调色</button>
    <button type="button" aria-pressed={darkroomOpen} onClick={()=>setDarkroomOpen(true)}><Film size={16}/>胶片暗房{darkroomApplied&&<Check size={13} aria-label="已调整"/>}</button>
  </div>
  {darkroomOpen?<Suspense fallback={<p role="status">正在打开胶片暗房…</p>}>
    <DarkroomPanel value={darkroom} source={photo?.canvas} lookName={recipe.name} onChange={changeDarkroom}
      onReset={()=>changeDarkroom(neutralDarkroom)} onExport={exportPhoto} onCube={exportLook}
      onProjects={()=>{void projects.flush();setDialog('projects');}} onAI={openAI} exporting={exporting}/>
  </Suspense>:<div className="panel-content"><div className="recipe-box"><div className="recipe-label"><Film size={14}/>{recipe.familyName??"当前影调"}</div><h3>{recipe.name}</h3><em>{recipe.en}</em><div className="film-mark" aria-hidden="true"><Aperture strokeWidth={.9}/></div></div>
  <div className="sliders"><Slider label="滤镜强度" value={adj.strength} min={0} max={100} formatted={adj.strength+'%'} change={v=>change({strength:v})}/><Slider label="曝光补偿" value={adj.exposure} min={-1} max={1} step={.1} formatted={(adj.exposure>0?'+':'')+adj.exposure.toFixed(1)+' EV'} change={v=>change({exposure:v})}/><Slider label="色温偏移" value={adj.temp} min={-100} max={100} formatted={(adj.temp>0?'+':'')+adj.temp} change={v=>change({temp:v})}/></div>
  <p className="recipe-description">{lookDescription(recipe)}{lookExample(recipe.id)&&<button className="recipe-example-link" onClick={()=>showStudy(recipe)}>查看配套样片</button>}</p>
  <div className="analysis"><div className="analysis-title"><h3><Activity size={16}/>画面分析</h3><span>RGB</span></div><svg className="histogram" aria-label="原图的红绿蓝亮度直方图" viewBox="0 0 252 64" preserveAspectRatio="none"><g stroke="#393b36" strokeWidth=".6">{[42,84,126,168,210].map(x=><path key={x} d={'M'+x+' 0V64'}/>)}{[21,42,63].map(y=><path key={y} d={'M0 '+y+'H252'}/>)}</g>{analysis?.curves.map((d,i)=><path key={i} d={d} fill={['#db9258','#72a78c','#769ba9'][i]} fillOpacity=".27" stroke={['#d6a074','#76a48c','#7f9da8'][i]} strokeOpacity=".85" strokeWidth="1.1"/>)}</svg>
  <div className="analysis-info"><div className="tags">{analysis?.tags.slice(0,2).map(t=><span key={t}>{t}</span>)}</div><div className="swatches" aria-label="主要色彩">{analysis?.palette.map(c=><i key={c} style={{background:c}} title={c}/>)}</div></div></div>
  <div className="actions">{copilot.flags.composition&&<button className="secondary" onClick={()=>{setStudyReference(null);setDialog('composition');}} disabled={!photo}><Focus size={17}/>AI 自动构图</button>}
  {shotPlan?.reference&&copilot.flags.capture&&<button className="secondary" onClick={()=>setDialog('capture-reference')}>拍摄照片与灵感对照</button>}
  <button className="primary" onClick={openAI} disabled={!photo}><Sparkles size={17}/>{darkroomApplied?'对比暗房 / AI':'对比 LUT / AI'}</button><button className="secondary" onClick={exportPhoto} disabled={!photo||exporting}><Download size={16}/>{exporting?'正在导出…':darkroomApplied?'导出暗房成片':'导出滤镜照片'}</button>{photo&&<button className="secondary" onClick={exportLook}><Download size={16}/>下载当前 33³ LUT</button>}</div></div>}</aside>
  <section className="rec-section" id="recommended-looks" aria-labelledby="recommendation-title">
    <div className="section-title"><h2 id="recommendation-title"><Layers3 size={19}/>推荐滤镜</h2>
      <button className="text-btn" onClick={()=>go('library')}>全部滤镜<ChevronRight size={15}/></button></div>
    <div className="inspiration-entry">
      <div className="inspiration-entry-head">
        <div className="inspiration-identity"><FolderOpen size={20}/><div>
          <strong>{reference?'单图追色':pinned?'指定灵感组':mode==='source'?'按原图推荐':'灵感库追色'}</strong>
          <p>{reference?reference.name:match?match.board.name:adaptive?'未找到合适参考，已生成新影调':mode==='source'?'从原图光线和颜色推荐':'自动检索和当前照片相近的参考'}</p>
        </div></div>
        <button type="button" className="reference-upload" onClick={()=>setDialog('inspiration')}><FolderOpen size={16}/>灵感库</button>
      </div>
      <div className="inspiration-controls" aria-label="推荐方式">
        <button type="button" aria-pressed={mode==='auto'&&!reference&&!pinned} onClick={automatic}>自动追色</button>
        <button type="button" aria-pressed={mode==='source'&&!reference} onClick={sourceOnly}>按原图</button>
        <button type="button" aria-pressed={!!reference} disabled={!bankReady||readingReference} onClick={()=>referenceInput.current?.click()}><ImagePlus size={15}/>{readingReference?'读取中…':reference?'更换单图':'添加单图'}</button>
        {(reference||pinned)&&<button type="button" onClick={automatic}>返回自动</button>}
        <input ref={referenceInput} hidden type="file" accept={photoFileTypes} onChange={changeReference}/>
      </div>
      {(reference||match)&&<div className="inspiration-evidence" aria-live="polite">
        <div className="inspiration-evidence-photos">
          {reference?<img src={reference.thumbnail} alt="单图参考"/>:match?.photos.map(photo=><img key={photo.id} src={photo.thumbnail} alt={photo.name} title={photo.name}/>)}
        </div>
        <div><strong>{reference?'单图 · 光色参考':match?.kind==='manual'?'已指定灵感':match?.kind==='same-scene'?'同题材参考':'光色参考'}</strong>
          <p>{reference?'依据参考图色彩重排':match?.photos.map(photo=>match.board.scene?photo.name:photo.name.replace(/\.[^.]+$/,'')).join(' · ')}</p>
          {match&&!reference&&<p>{match.board.scene?'默认灵感 · ':'我的灵感 · '}{match.reason}</p>}
        </div>
        {!reference&&match?.board.sourceUrl&&<a href={match.board.sourceUrl} target="_blank" rel="noreferrer">来源</a>}
      </div>}
    </div>
    {bankReady===false&&<p className="ranking-note" role="status">LUT 库暂未加载，当前显示基础滤镜。</p>}
    {ranked.close&&bankReady&&<p className="ranking-note" role="status">前两个滤镜的得分接近，可以点选比较效果。</p>}
    {ranking&&<p className="ranking-note" role="status">正在分析照片并匹配滤镜…</p>}
    <div className="filter-grid" aria-busy={ranking}>{lookupReady&&ranked.options.map(filterCard)}</div>
    <RecommendationNotes/>
  </section></div>:tab==='samples'?<Gallery onTry={tryScene}/>:<section aria-label="滤镜库">
    <div className="library-mode-row">
      <div className="inspiration-controls segmented" aria-label="滤镜库模式">
        <button type="button" aria-pressed={libraryTone===null} onClick={()=>selectTone(null)}>按风格</button>
        <button type="button" aria-pressed={libraryTone!==null} onClick={()=>selectTone('overview')}><SlidersHorizontal size={15}/>专业模式</button>
      </div>
    </div>
    {libraryTone!==null ? (
      bankReady===null ? <p className="tone-load-status" role="status">正在载入滤镜库…</p>
        : bankReady===false ? <p className="tone-load-status" role="status">滤镜数据暂未载入。请刷新页面，或切换至按风格浏览基础滤镜。</p>
        : <ToneLibrary looks={recipes} selection={libraryTone} selected={selected} onSelect={selectTone} onOpen={showStudy}/>
    ) : <>
    <div className="look-toolbar" aria-label="按风格筛选">
      {(bankReady?familyFilters:familyFilters.filter(group=>['all','real','classic','social'].includes(group.id))).map(group=>
        <button key={group.id} type="button" aria-pressed={libraryFamily===group.id} onClick={()=>{
          setLibraryFamily(group.id);
          if(group.id==='real')location.hash='library/real';
          else if(location.hash==='#library/real')location.hash='library';
        }}>{group.name}</button>
      )}
      <span>{visibleLibrary.length} 款</span>
    </div>
    <LookGallery looks={visibleLibrary} selected={selected} onOpen={showStudy} samples={libraryFamily==='real'?realExamples:undefined}/>
    </>}
  </section>}
  </main>
  {dialog==='projects'&&<Modal name="本机项目" close={()=>setDialog(null)}>
    <ProjectPanel current={projects.project} open={(record,file,importing)=>{
      const nextRecipe=recipeOf(record.grade);
      if(!nextRecipe){say('项目使用的滤镜无法加载。');return;}
      setDialog(null);
      void load(file,false,undefined,{recipe:nextRecipe,adjustment:record.grade.adjustment},undefined,record,importing);
    }} snapshot={projects.snapshot} rename={projects.rename} apply={(grade:ProjectGrade)=>{
      const nextRecipe=recipeOf(grade);
      if(nextRecipe){applyGrade(nextRecipe,grade.adjustment,true,undefined,grade.darkroom??neutralDarkroom);setDialog(null);say('已应用保存的版本');}
    }} download={saveBlob}/>
  </Modal>}
  {dialog==='help'&&<Modal name="使用指南" close={()=>setDialog(null)}><div className="guide"><h3><Upload/>导入照片</h3><p>点击「上传照片」，或将一张 JPG、PNG、WebP 照片拖到预览区。单张上限 25 MB。HEIC 能否导入取决于浏览器，无法打开时请转为 JPG。</p><h3><SlidersHorizontal/>确定影调</h3><p>自动追色先查找个人灵感组，空库时使用默认样片。找不到合适参考时会根据原图生成新配方。也可以上传单张参考图，或切换为按原图推荐。</p><h3><Sparkles/>生成或导出</h3><p>本地滤镜可直接导出 JPG，最长边为 3072 像素。AI 光影会保留画面构图，按选定影调调整光线。确认生成后会把原图和 LUT 应用图发送至 Pikso。</p></div><div className="dual"><button className="primary" onClick={()=>setDialog(null)}>返回工作台</button><button className="secondary" onClick={()=>setDialog('copilot-settings')}>Copilot 设置</button></div></Modal>}
  {dialog==='camera'&&<Modal name="相机取景" close={()=>setDialog(null)} wide>
    <CameraPreview initial={{recipe,adjustment:adj}} choices={bankReady?recipes:[...baseRecipes,...socialRecipes]}
      copilot={copilot.flags.capture?{entries:copilot.references,themes:copilot.availableThemes,preference:copilot.preference,selection:copilot.capture,onSelection:copilot.chooseCapture}:undefined}
      onCapture={(file,look,plan)=>{setDialog(null);void load(file,false,undefined,look,plan);}}/>
  </Modal>}
  {dialog==='look-study'&&studyLook&&studySample&&<LookStudy key={studyLook.id} look={studyLook} sample={studySample} canApply={!!photo} close={()=>setDialog(null)} startFullscreen={studyFullscreen}
      tone={tab==='library'&&libraryTone!==null?sampleToneIndex[studyLook.id]:undefined}
      onApply={strength=>{pick(studyLook,strength);setDialog(null);}}
      onUseExample={strength=>useExample(studyLook,studySample,strength)}/>}
  {dialog==='inspiration'&&<Modal name="灵感库" close={()=>setDialog(null)} wide>
    <CopilotBoundary><Suspense fallback={<p role="status">正在打开灵感库…</p>}><InspirationLibrary personal={personal??[]} defaults={defaultInspiration}
      cloudAllowed={copilot.cloudAllowed} cloudEnabled={copilot.flags.cloud}
      onTrace={(src,name)=>useReferenceImage(src,name,true)}
      onCompose={photo&&copilot.flags.composition?useStudyComposition:undefined}
      onPhotoNotes={(hash,notes)=>{
        const entry=copilot.references.find(item=>item.hash===hash);
        if(entry)copilot.applyNotes(entry,notes);
      }}
      intelligence={copilot.flags.library?<CopilotBoundary><Suspense fallback={<p role="status">正在打开审美主题…</p>}><LibraryPanel entries={copilot.references} themes={copilot.availableThemes} working={copilot.working}
        preference={copilot.preference} capture={copilot.capture} onCapture={copilot.chooseCapture} onShoot={copilot.flags.capture?value=>{copilot.chooseCapture(value);setDialog('camera');}:undefined}
        onCompose={photo&&copilot.flags.composition?value=>{setStudyReference(null);copilot.chooseCapture(value);setDialog('composition');}:undefined} onNotes={copilot.applyNotes}
        onFeedback={copilot.refreshFeedback} onThemeChange={copilot.refreshThemes} cloudAllowed={copilot.cloudAllowed}/></Suspense></CopilotBoundary>:undefined}
      onSave={board=>{setPersonal(previous=>[...(previous??[]).filter(item=>item.id!==board.id),board]);automatic();}}
      onDelete={id=>{setPersonal(previous=>(previous??[]).filter(item=>item.id!==id));if(pinned===id)setPinned(null);}}
      onSelect={chooseBoard}/></Suspense></CopilotBoundary>
  </Modal>}
  {dialog==='composition'&&photo&&copilot.flags.composition&&<Modal name="AI 自动构图" close={()=>setDialog(null)} wide>
    <CopilotBoundary><Suspense fallback={<p role="status">正在打开构图工具…</p>}><CompositionPanel source={photo.small} preview={baseUrl} original={photo.original}
      name={photo.file} references={studyReference?[studyReference,...copilot.references]:copilot.references} themeMembers={copilot.availableThemes.find(theme=>theme.id===copilot.capture.theme)?.members} lockedReference={studyReference?.id??copilot.capture.reference} lockedAnchor={studyReference?undefined:copilot.capture.anchor} strategy={copilot.capture.strategy} preference={copilot.preference} cloudAllowed={copilot.cloudAllowed} configuredModel={copilot.compositionModel}
      onDownload={file=>{saveBlob(file,file.name);say('裁剪照片已导出');copilot.refreshFeedback();}}
      onUse={(file,plan)=>{setDialog(null);const suggested=recipes.find(item=>item.id===plan.lookId&&(bankReady||item.lutIndex===undefined));
        void load(file,false,undefined,{recipe:suggested??recipe,adjustment:defaults},plan);copilot.refreshFeedback();}}/></Suspense></CopilotBoundary>
  </Modal>}
  {dialog==='capture-reference'&&shotPlan?.reference&&<Modal name="拍摄照片与灵感对照" close={()=>setDialog(null)} wide>
    <section className="copilot-body"><div className="copilot-capture-pair"><figure><img src={baseUrl} alt="拍摄照片"/><figcaption>当前照片</figcaption></figure>
      <figure><img src={shotPlan.reference.preview??shotPlan.reference.thumbnail} alt="灵感作品"/><figcaption>{shotPlan.reference.name}</figcaption></figure></div>
      <p>{shotPlan.referenceReason??'拍摄参考'} · {shotPlan.reference.boardName}</p>
      <div className="inspiration-controls">
        {[shotPlan.reference,...shotPlan.alternatives??[]].filter(entry=>copilot.references.some(item=>item.id===entry.id)).map((entry,index)=><button key={entry.id} type="button" onClick={()=>{
          copilot.chooseCapture({...copilot.capture,theme:'board:'+entry.boardId,reference:entry.id,
            anchor:copilot.capture.reference===entry.id?copilot.capture.anchor:undefined});
          setDialog('camera');
        }}>{index===0?'用这张参考再拍':'试试 '+entry.boardName}</button>)}
      </div>
      <button className="primary" type="button" disabled={shotAccepted} onClick={()=>{
        const plan=shotPlan;setShotAccepted(true);void import('./copilot/index').then(async store=>{
          if(plan.reference&&!isDefaultReference(plan.reference)){
            await store.recordFeedback('crop',plan.kind);
            await store.recordFeedback('reference',plan.reference.id);
          }
          copilot.refreshFeedback();
        }).catch(()=>{});
      }}>{shotAccepted?'已记下这次采纳':'采纳这组构图'}</button></section>
  </Modal>}
  {dialog==='copilot-settings'&&<Modal name="Copilot 设置" close={()=>setDialog(null)}><div className="copilot-settings">
    {([['composition','静态自动构图'],['library','审美主题与偏好学习'],['capture','实时取景辅助'],['cloud','Piksoart 云端复核']] as const).map(([id,label])=>
      <label key={id}><input type="checkbox" checked={copilot.flags[id]} onChange={event=>copilot.updateFlags({...copilot.flags,[id]:event.target.checked})}/>{label}</label>)}
    </div></Modal>}
  {dialog==='generation'&&<Modal name={darkroomApplied?'暗房与 AI 成片':'LUT 与 AI 成片'} close={()=>setDialog(null)} wide><div className="generation">
    <p className="modal-sub">{recipe.name} · {adj.strength}% · {photo?.file}</p>
    <div className="inspiration-controls" aria-label="对比方式">
      <button type="button" aria-pressed={pair==='original-lut'} onClick={()=>setPair('original-lut')}>{darkroomApplied?'原图 / 暗房':'原图 / LUT'}</button>
      <button type="button" aria-pressed={pair==='original-ai'} disabled={!output} onClick={()=>setPair('original-ai')}>原图 / AI</button>
      <button type="button" aria-pressed={pair==='lut-ai'} disabled={!output} onClick={()=>setPair('lut-ai')}>{darkroomApplied?'暗房 / AI':'LUT / AI'}</button>
    </div>
    <div className="generation-pair">
      {pair!=='lut-ai'&&<figure>{framed&&photo?<div className="generation-preview"><Suspense fallback={null}><DarkroomFramePreview source={photo.small} darkroom={darkroom} className="generation-graded" label="原图 · 同画幅"/></Suspense></div>:<img src={baseUrl} alt="原图"/>}<figcaption>原图</figcaption></figure>}
      {pair!=='original-ai'&&<figure><div className="generation-preview">{darkroomApplied
      ?<Suspense fallback={null}><DarkroomPreview source={photo?.small} recipe={recipe} adjustment={adj} darkroom={darkroom} className="generation-graded" label={appliedLabel} bankReady={bankReady}/></Suspense>
      :<PhotoGrade source={photo?.small} recipe={recipe} adjustment={adj} className="generation-graded" label={appliedLabel} bankReady={bankReady}/>}</div><figcaption>{appliedLabel}</figcaption></figure>}
      {pair!=='original-lut'&&output&&<figure><img src={output.url} alt="AI 成片"/><figcaption>{output.modelLabel?(output.finish?finishOptions[output.finish].label+' · ':'')+'请求 '+output.modelLabel:'AI 样片'} · {actualSize} px</figcaption></figure>}
    </div>
    {output&&assessment&&<section className="finish-review" aria-label="成片观察">
      <strong>{assessment.kind==='subtle'?'这次精修变化偏轻':assessment.kind==='inspect'?'建议放大检查结构和极端明暗':'成片与原图、LUT 有可见变化'}</strong>
      <p>{assessment.kind==='subtle'?'可试一次局部光影加强，重点拉开受光区域与背景。':assessment.kind==='inspect'?'留意边缘位置、暗部和亮部是否符合预期。':'切换到「LUT / AI」，观察主体的光影、背景层次和表面质感。'}</p>
      <details><summary>查看本机差异测量</summary><p>平均色差 ΔE76 · 对原图 {assessment.originalDifference.toFixed(1)} · 对 LUT {assessment.lutDifference.toFixed(1)}。色差反映变化幅度，审美和人物一致性请以对照图为准。</p></details>
    </section>}
    <div className="dual"><button className="secondary" onClick={exportPhoto} disabled={exporting}><Download size={16}/>{exporting?'正在导出…':'下载 '+appliedLabel}</button>
      <button className="secondary" onClick={exportLook}><Download size={16}/>下载 33³ LUT</button>
      {output&&<button className="secondary" onClick={async()=>{try{const r=await fetch(output.url);if(!r.ok)throw Error();const image=await r.blob();const extension=image.type==='image/png'?'png':image.type==='image/webp'?'webp':'jpg';saveBlob(image,'Luma-AI-'+recipe.id+'-'+output.width+'x'+output.height+'.'+extension);say('AI 成片已导出')}catch{say('下载失败，请重试。')}}}><Download size={16}/>下载 AI 成片</button>}
    </div>
    {resizedOutput&&<p className="service-info">Pikso 返回 {actualSize} px，目标尺寸为 {output.requestedSize?.replace('x',' × ')} px。</p>}
    {!output&&preset&&<button className="text-btn" disabled={busy} onClick={showAISample}>查看这套配方的 AI 样片</button>}
    {ready===null?<p role="status">正在检查 AI 生成服务…</p>:ready?<>
      <fieldset className="generation-quality" disabled={busy}>
        <legend>AI 精修方向</legend>
        <div className="generation-options">{(Object.keys(finishOptions) as Finish[]).map(id=>(
          <label key={id} className="generation-option">
            <input type="radio" name="generation-finish" value={id} checked={finish===id} onChange={()=>{setFinish(id);setJobError('');}}/>
            <span><strong>{finishOptions[id].label}</strong><small>{finishOptions[id].description}</small></span>
          </label>
        ))}</div>
      </fieldset>
      <fieldset className="generation-quality" disabled={busy}>
        <legend>AI 成片规格</legend>
        <div className="generation-options">
          {(Object.keys(generationPresets) as GenerationPreset[]).map(id=>{
            const option=generationPresets[id];
            return <label key={id} className="generation-option">
              <input type="radio" name="generation-preset" value={id} checked={generationPreset===id} onChange={()=>{setGenerationPreset(id);setJobError('');}}/>
              <span><strong>{option.label}</strong><small>{option.modelLabel}</small></span>
            </label>;
          })}
        </div>
        <p className="generation-dimensions">目标尺寸 {plannedSize} px，实际尺寸以 Pikso 返回为准。</p>
      </fieldset>
      <p>确认后，同画幅原图和{appliedLabel}将发送至 Pikso。本次生成由工作台的 Pikso 账户结算。</p>
      <button className="primary" disabled={busy||!photo} onClick={()=>void generate()}><Sparkles className={busy?'working-icon':undefined} size={16}/>{busy?'正在生成光影…':output?'按当前设置重新生成':'确认并生成 AI 成片'}</button>
      {output?.modelLabel&&assessment?.revision&&<button type="button" className="secondary finish-retry" disabled={busy}
        onClick={()=>void generate(assessment.revision)}>{assessment.revision==='separation'?'再生成一次 · 强化局部层次':'再生成一次 · 优先保护细节'}</button>}
      {!busy&&jobError&&loadGeneration(projectKey,fingerprint)&&<button className="secondary" type="button" onClick={recoverGeneration}>恢复上次成片</button>}
      {busy&&<p role="status" className="generation-progress">{backgroundGeneration?'已提交后台队列。离开页面后，可回到当前项目恢复成片。':'正在处理或恢复成片。完成的成片可在一小时内恢复。'}</p>}
    </>:<p className="service-info">AI 生成暂不可用。你仍可预览和下载{appliedLabel}。</p>}
    <details><summary>查看当前光影指令</summary><p className="prompt">{editingPrompt(recipe,adj,finish)}</p></details>
    {output?.revision&&output.finish&&<details><summary>查看这张成片的迭代指令</summary><p className="prompt">{editingPrompt(recipe,adj,output.finish,output.revision)}</p></details>}
    {jobError&&<p role="alert" className="error">{jobError}</p>}
  </div></Modal>}
  {notice&&<div className="toast" role="status">{notice}<button aria-label="关闭提示" onClick={()=>setNotice('')}><X size={14}/></button></div>}
 </>;
}
