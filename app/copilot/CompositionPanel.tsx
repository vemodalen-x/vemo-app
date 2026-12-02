'use client';
import {useEffect,useMemo,useRef,useState,type CSSProperties} from 'react';
import {recipes} from '../film';
import {canvasOf} from '../pixels';
import {sha256} from '../luts/inspiration-store';
import {analysisSchema,cloudModel,type CloudNotes,type PhotoFeatures} from './features';
import {createAnalyzer,createSampler} from './local-client';
import {readCloudNote,recordFeedback,saveCloudNote} from './index';
import {recommendPlans,type Plan,type Preference,type ReferenceEntry,type Strategy} from './recommend';
import {requestCloudNotes} from './cloud-client';
import {isCompositionReference,isDefaultReference,rankFramingReferences,type Anchor} from './framing';
import {cropPhoto} from './crop';
import './copilot.css';

export default function CompositionPanel({source,preview,original,name,references,lockedReference,lockedAnchor,preference,strategy,cloudAllowed,onUse,onDownload}: {
  source:HTMLCanvasElement;preview:string;original:File|string;name:string;references:ReferenceEntry[];lockedReference?:string;lockedAnchor?:Anchor;preference:Preference;
  strategy:Strategy;cloudAllowed:boolean;onUse:(file:File,plan:Plan)=>void;onDownload:(file:File)=>void;
}){
  const [features,setFeatures]=useState<PhotoFeatures|null>(null);
  const [cloud,setCloud]=useState<CloudNotes|null>(null);
  const [selection,setSelection]=useState<string|null>(null);
  const [busy,setBusy]=useState<'crop'|'cloud'|null>(null);
  const [status,setStatus]=useState('正在准备本地构图…');
  const job=useRef<AbortController|null>(null);
  const alive=useRef(true);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;job.current?.abort();};},[]);
  useEffect(()=>{
    let current=true;
    const analyzer=createAnalyzer(),sampler=createSampler();
    const frame=sampler.read(source,source.width,source.height,224);
    if(frame)void analyzer.analyze(frame).then(value=>{
      if(!current)return;
      setFeatures(value);setStatus(value?'':'本地分析暂不可用，仍可直接调色和导出。');
    });else setStatus('这张照片暂时无法分析。');
    return()=>{current=false;analyzer.close();sampler.close();};
  },[source]);
  const plans=useMemo(()=>{
    if(!features)return [];
    const fixed=references.find(entry=>entry.id===lockedReference);
    const eligible=fixed?[fixed]:rankFramingReferences(features,references.filter(isCompositionReference),strategy,preference).slice(0,12).map(match=>match.entry);
    return recommendPlans(features,eligible,strategy,preference,cloud??undefined,!!fixed,lockedAnchor);
  },[features,references,lockedReference,lockedAnchor,strategy,preference,cloud]);
  const chosen=plans.find(plan=>plan.id===selection)??plans[0];

  async function review(){
    if(busy||job.current||!plans.length)return;
    const controller=new AbortController();job.current=controller;setBusy('cloud');setStatus('');
    try{
      const canvas=canvasOf(source,source.width,source.height,640);
      const image=canvas.toDataURL('image/jpeg',.82);
      canvas.width=1;canvas.height=1;
      // Crop-ranking context varies, so only reuse responses for the same candidate set.
      const ids=plans.map(plan=>plan.id).sort();
      const hash=await sha256(new TextEncoder().encode([image,...ids,analysisSchema,cloudModel].join('\n')));
      if(controller.signal.aborted)return;
      const notes=await readCloudNote(hash)??await requestCloudNotes(image,ids,controller.signal);
      if(controller.signal.aborted)return;
      setCloud(notes);void saveCloudNote(hash,notes);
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
      {chosen.reference&&<div className="copilot-evidence"><img src={chosen.reference.thumbnail} alt="灵感参考"/><div><strong>{chosen.reference.boardName}</strong><p>{chosen.reference.name}{chosen.referenceReason?' · '+chosen.referenceReason:''}</p>{chosen.reference.sourceUrl&&<a href={chosen.reference.sourceUrl} target="_blank" rel="noreferrer">作品来源</a>}</div></div>}
      <div className="dual"><button className="primary" type="button" disabled={busy==='crop'} onClick={()=>void apply(true)}>{busy==='crop'?'正在裁剪…':'用此构图继续调色'}</button><button className="secondary" type="button" disabled={busy==='crop'} onClick={()=>void apply(false)}>下载裁剪 JPG</button></div>
      {cloudAllowed&&<details className="copilot-cloud"><summary>用 Piksoart 复核构图</summary><p>主动确认后发送当前照片的缩小副本，用于理解主体、光线和构图。此操作可跳过。</p><button className="secondary" type="button" disabled={!!busy} onClick={()=>void review()}>{busy==='cloud'?'复核中…':'同意并复核这张照片'}</button>
        {cloud&&<div className="copilot-detail"><p>{cloud.scene} · {cloud.subject}</p><p>{cloud.lighting} · {cloud.style}</p><p>{cloud.composition}</p></div>}
      </details>}
    </>}
    {status&&<p className="copilot-status" role="status">{status}</p>}
  </section>;
}
