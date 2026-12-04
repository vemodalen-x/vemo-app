'use client';
import {useEffect,useMemo,useRef,useState,type CSSProperties} from 'react';
import {recipes} from '../film';
import {canvasOf} from '../pixels';
import {readImage} from '../photo-file';
import {readCopilot,saveCopilot,sha256} from '../luts/inspiration-store';
import {analyzePixels,cloudLimit,type PhotoFeatures} from './features';
import {compositionModel,compositionSchema} from '../../domain/cloud-composition';
import type {VisionInput,VisionResult} from '../../domain/api-contract';
import {referenceImageLimit,shotLabels} from '../../domain/inspiration-framing';
import {createAnalyzer,createSampler} from './local-client';
import {recordFeedback} from './index';
import {editorialOptions,recommendPlans,withCloudCrop,type Plan,type Preference,type ReferenceEntry,type Strategy} from './recommend';
import {requestVisionResult} from '../api-client';
import {chooseStillReference,isDefaultReference,type Anchor} from './framing';
import {cropPhoto} from './crop';
import {editorialSheet} from './editorial-sheet';
import './copilot.css';

export default function CompositionPanel({source,preview,original,name,references,themeMembers,lockedReference,lockedAnchor,preference,strategy,cloudAllowed,configuredModel=compositionModel,onUse,onDownload}: {
  source:HTMLCanvasElement;preview:string;original:File|string;name:string;references:ReferenceEntry[];themeMembers?:readonly string[];lockedReference?:string;lockedAnchor?:Anchor;preference:Preference;
  strategy:Strategy;cloudAllowed:boolean;configuredModel?:string;onUse:(file:File,plan:Plan)=>void;onDownload:(file:File)=>void;
}){
  const [features,setFeatures]=useState<PhotoFeatures|null>(null);
  const [cloudReview,setCloud]=useState<{result:VisionResult;key:string}|null>(null);
  const [pickedReference,setReferenceChoice]=useState<string>();
  const referenceChoice=pickedReference??lockedReference??'auto';
  const [selection,setSelection]=useState<string|null>(null);
  const [busy,setBusy]=useState<'crop'|'cloud'|null>(null);
  const [status,setStatus]=useState('正在准备本地构图…');
  const job=useRef<AbortController|null>(null);
  const alive=useRef(true);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;job.current?.abort();};},[]);
  useEffect(()=>{
    let current=true;
    setFeatures(null);setCloud(null);setSelection(null);setStatus('正在准备本地构图…');
    const analyzer=createAnalyzer(),sampler=createSampler();
    const frame=sampler.read(source,source.width,source.height,224);
    if(frame)void analyzer.analyze(frame).then(value=>{
      if(!current)return;
      let resolved=value;
      if(!resolved){
        const fresh=sampler.read(source,source.width,source.height,160);
        try{if(fresh)resolved=analyzePixels(fresh);}catch{/* Keep other editing tools available. */}
      }
      setFeatures(resolved?{...resolved,aspect:source.width/source.height}:null);setStatus(resolved?'':'本地分析暂不可用，仍可直接调色和导出。');
    });else setStatus('这张照片暂时无法分析。');
    return()=>{current=false;job.current?.abort();analyzer.close();sampler.close();};
  },[source]);
  const reference=useMemo(()=>{
    if(referenceChoice==='none')return;
    if(referenceChoice!=='auto')return references.find(entry=>entry.id===referenceChoice);
    if(features)return chooseStillReference(features,references,strategy,preference,themeMembers);
  },[referenceChoice,features,references,strategy,preference,themeMembers]);
  const anchor=reference?.id===lockedReference?lockedAnchor:undefined;
  const referenceKey=`${reference?.hash??''}:${anchor?.x??''}:${anchor?.y??''}`;
  const cloud=cloudReview?.key===referenceKey?cloudReview.result:null;

  const rules=useMemo(()=>{
    if(!features)return null;
    const eligible=reference?[reference]:[];
    const base=recommendPlans(features,eligible,strategy,preference,undefined,!!reference,anchor,reference);
    return {eligible,base,editorial:editorialOptions(features,base)};
  },[features,reference,strategy,preference,anchor]);
  const plans=useMemo(()=>{
    if(!features||!rules)return [];
    if(!cloud)return rules.base;
    const ranked=recommendPlans(features,rules.eligible,strategy,preference,cloud.notes,!!reference,anchor,reference);
    return withCloudCrop(features,ranked,cloud.notes,reference);
  },[features,rules,strategy,preference,cloud,reference,anchor]);
  const chosen=plans.find(plan=>plan.id===selection)??plans[0];

  function selectReference(value:string){
    if(busy==='crop')return;
    job.current?.abort();
    job.current=null;
    setBusy(null);setCloud(null);setSelection(null);setStatus('');
    setReferenceChoice(value);
  }

  async function review(){
    if(busy||job.current||!rules?.base.length)return;
    const controller=new AbortController();job.current=controller;setBusy('cloud');setStatus('');
    try{
      let inspiration:VisionInput['reference'];
      if(reference){
        try{
          const ref=await readImage(reference.preview??reference.thumbnail);
          if(controller.signal.aborted)return;
          const resized=canvasOf(ref,ref.naturalWidth,ref.naturalHeight,480);
          try{
            let jpeg=resized.toDataURL('image/jpeg',.80);
            if(jpeg.length>referenceImageLimit)jpeg=resized.toDataURL('image/jpeg',.62);
            const aspect=ref.naturalWidth/ref.naturalHeight;
            if(jpeg.length>referenceImageLimit||aspect<.25||aspect>4)throw new Error('invalid reference');
            inspiration={image:jpeg,aspect};
          }finally{resized.width=1;resized.height=1;}
        }catch{throw new Error('无法读取这张构图参考，请换一张图，或选择「不使用参考图」。');}
      }
      const canvas=canvasOf(source,source.width,source.height,640);
      let image:string,sheet:string|undefined;
      try{
        image=canvas.toDataURL('image/jpeg',.82);
        if(image.length>cloudLimit)image=canvas.toDataURL('image/jpeg',.68);
        if(image.length>cloudLimit){
          const smaller=canvasOf(source,source.width,source.height,480);
          try{image=smaller.toDataURL('image/jpeg',.65);}
          finally{smaller.width=1;smaller.height=1;}
        }
        sheet=editorialSheet(canvas,rules.editorial);
      }finally{canvas.width=1;canvas.height=1;}
      const candidates=rules.base.map(plan=>plan.id);
      const cropHints=rules.base.map(({id,box})=>({id,box}));
      const editorialHints=rules.editorial;
      const aspect=source.width/source.height;
      const hash=await sha256(new TextEncoder().encode(JSON.stringify([image,cropHints,editorialHints,aspect,inspiration,referenceKey,compositionSchema,configuredModel])));
      const cacheKey='composition:'+compositionSchema+':'+hash;
      if(controller.signal.aborted)return;
      const cached=await readCopilot<VisionResult>(cacheKey).catch(()=>undefined);
      const result=cached??await requestVisionResult({image,candidates,cropHints,editorialHints,editorialSheet:sheet,aspect,reference:inspiration,purpose:'composition',consent:true},controller.signal);
      if(controller.signal.aborted)return;
      setCloud({result,key:referenceKey});setSelection(null);
      if(!cached)void saveCopilot(cacheKey,result).catch(()=>{});
    }catch(error){if(!controller.signal.aborted)setStatus(error instanceof Error?error.message:'云端复核暂时不可用。');}
    finally{if(job.current===controller){job.current=null;if(alive.current)setBusy(null);}}
  }

  async function apply(use:boolean){
    if(!chosen||busy==='crop')return;
    job.current?.abort();job.current=null;
    setBusy('crop');setStatus('');
    try{
      const file=await cropPhoto(original,chosen.box,name);
      if(!alive.current)return;
      if(!chosen.reference||!isDefaultReference(chosen.reference)){
        void recordFeedback('crop',chosen.kind);
        if(chosen.reference)void recordFeedback('reference',chosen.reference.id);
      }
      if(use)onUse(file,chosen);else onDownload(file);
    }catch{if(alive.current)setStatus('无法导出这个裁剪尺寸。原始照片仍可在工作台使用。');}
    finally{if(alive.current)setBusy(null);}
  }

  const box=chosen?.box;
  return <section className="copilot-body" aria-label="构图方案">
    <div className="copilot-theme-bar">
      <label>构图参考<select value={referenceChoice} disabled={busy==='crop'} onChange={event=>selectReference(event.target.value)}>
        <option value="auto">从灵感库自动推荐</option>
        <option value="none">不使用参考图</option>
        {references.map(entry=><option key={entry.id} value={entry.id}>{entry.name} · {entry.boardName}</option>)}
      </select></label>
    </div>
    {reference&&<div className="copilot-evidence composition-reference"><img src={reference.thumbnail} alt="所用构图参考"/>
      <div><strong>{reference.name}</strong><p>{referenceChoice==='auto'?'自动推荐':'已选参考'} · {reference.boardName}</p></div>
    </div>}
    <div className="copilot-frame" style={{aspectRatio:`${source.width}/${source.height}`,'--copilot-ratio':source.width/source.height} as CSSProperties}>
      <img src={preview} alt="待裁剪原图"/>
      {box&&<span className="copilot-crop" style={{left:box.x*100+'%',top:box.y*100+'%',width:box.w*100+'%',height:box.h*100+'%'}}/>}
    </div>
    {!!plans.length&&<div className="copilot-plan-list" role="group" aria-label="切换构图方案">
      {plans.map(plan=><button type="button" key={plan.id} className="secondary" aria-pressed={chosen.id===plan.id} onClick={()=>setSelection(plan.id)}>
        <strong>{plan.kind}</strong><span>{plan.ratio==='自定义'?plan.aspect.toFixed(2)+':1':plan.ratio}</span>
      </button>)}
    </div>}
    {chosen&&<>
      <div className="copilot-detail"><p>{chosen.advice}</p><p>保留约 <strong>{Math.round(chosen.retention*100)}%</strong> 的显著区域 · {chosen.box.w*chosen.box.h>.84?'环境信息较多':'画面更聚焦'}。{features&&features.composition.confidence<.18?'请手动检查人物和画面边缘。':''}</p>
      <p>推荐影调 <strong>{recipes.find(look=>look.id===chosen.lookId)?.name??'自然通透'}</strong> · {chosen.filterReason}</p></div>
      <details className="copilot-cloud"><summary>查看裁剪参数</summary><p>x {chosen.box.x.toFixed(3)} · y {chosen.box.y.toFixed(3)} · w {chosen.box.w.toFixed(3)} · h {chosen.box.h.toFixed(3)} · 比例 {chosen.aspect.toFixed(3)}:1</p></details>
      {chosen.reference&&chosen.reference.id!==reference?.id&&<div className="copilot-evidence"><img src={chosen.reference.thumbnail} alt="灵感参考"/><div><strong>{chosen.reference.boardName}</strong><p>{chosen.reference.name}{chosen.referenceReason?' · '+chosen.referenceReason:''}</p>{chosen.reference.sourceUrl&&<a href={chosen.reference.sourceUrl} target="_blank" rel="noreferrer">作品来源</a>}</div></div>}
      <div className="dual"><button className="primary" type="button" disabled={busy==='crop'} onClick={()=>void apply(true)}>{busy==='crop'?'正在裁剪…':'用此构图继续调色'}</button><button className="secondary" type="button" disabled={busy==='crop'} onClick={()=>void apply(false)}>下载裁剪 JPG</button></div>
      {cloudAllowed&&<details className="copilot-cloud"><summary>Pikso 云端构图 · {configuredModel}</summary>
        <p>{reference?'确认后将当前照片、上方这张灵感图的缩略版和候选裁剪一起发送至 Pikso，分析景别与主体位置。':'确认后将当前照片副本和候选裁剪发送至 Pikso，分析如何收边或保留原幅。'}</p>
        <button className="secondary" type="button" disabled={!!busy} onClick={()=>void review()}>{busy==='cloud'?'正在分析构图…':cloud?'重新查看 AI 构图':'同意并生成 AI 构图'}</button>
        {cloud&&<div className="copilot-detail">
          <p><strong>{cloud.model}</strong> · {cloud.notes.scene} · {cloud.notes.subject}</p>
          <p>{cloud.notes.composition}</p><p>{cloud.notes.lighting}</p>
          {cloud.notes.referenceFraming&&<p><strong>参考景别 · {shotLabels[cloud.notes.referenceFraming.shot]}</strong> · {
            plans.some(plan=>plan.id==='cloud-reference')||cloud.notes.referenceFraming.fit==='unavailable'
              ?cloud.notes.referenceFraming.reason:'当前裁剪未通过参考景别校验，可继续比较本地方案。'}</p>}
          <p>{plans.some(plan=>plan.id==='cloud-reference')?'参考构图已加入上方方案。':plans.some(plan=>plan.id==='cloud-crop')?'新的 AI 裁剪已加入上方方案。':plans.some(plan=>plan.id==='cloud-original')?'原幅已加入方案，可与其他裁剪框比较。':'可继续比较本地裁剪方案。'}</p>
        </div>}
      </details>}
    </>}
    {status&&<p className="copilot-status" role="status">{status}</p>}
  </section>;
}
