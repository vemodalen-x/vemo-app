'use client';

import {useEffect,useId,useRef,useState,type CSSProperties} from 'react';
import {Aperture,BookOpen,Focus,Link2,Lightbulb,Palette,Sparkles} from 'lucide-react';
import type {CloudNotes} from '../domain/cloud-notes';
import {cloudLimit} from '../domain/cloud-notes';
import {requestVision} from './api-client';
import {readCloudNote,saveCloudNote} from './copilot/index';
import type {InspirationPhoto} from './luts/inspiration';
import {localStudy,studyUpload} from './luts/photo-study-local';
import {sha256} from './luts/inspiration-store';
import {rightsPages,type EditorialStudy,type StudyMark,type StudySetup} from './inspiration-studies-data';

export type StudyCompositionTarget = {image:string; title:string; example?:EditorialStudy; personal?:InspirationPhoto};
type Props = {
  target:StudyCompositionTarget;
  cloudAllowed:boolean;
  cloudEnabled:boolean;
  onPhotoNotes?:(hash:string,notes:CloudNotes)=>void;
  onTrace:(src:string,name:string)=>Promise<boolean>;
  onCompose?:(target:StudyCompositionTarget,signal:AbortSignal)=>Promise<boolean>;
};

const markNames = {box:'主体范围',line:'构图线',light:'推测光向'};
const round = (value:number) => Math.round(value*100);

function MarkedPhoto({target,marks,show}: {target:StudyCompositionTarget; marks:StudyMark[]; show:boolean}) {
  const arrow=useId();
  return <figure className="study-photo">
    <div className="study-photo-art">
      <img src={target.image} alt={target.title} decoding="async"/>
      {show&&<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" className="study-marks">
        <defs><marker id={arrow} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="#ffc371"/></marker></defs>
        <path className="study-thirds" d="M33.333 0v100m33.334-100v100M0 33.333h100M0 66.667h100" vectorEffect="non-scaling-stroke"/>
        {marks.map(({kind,label,points:[x1,y1,x2,y2]})=>kind==='box'
          ? <rect key={label} className="study-box" x={x1*100} y={y1*100} width={(x2-x1)*100} height={(y2-y1)*100} vectorEffect="non-scaling-stroke"/>
          : <line key={label} className={'study-'+kind} x1={x1*100} y1={y1*100} x2={x2*100} y2={y2*100} markerEnd={kind==='light'?'url(#'+arrow+')':undefined} vectorEffect="non-scaling-stroke"/>)}
      </svg>}
    </div>
    {show&&<figcaption><span className="study-key study-key-thirds">三分线</span>{marks.map(mark=>
      <span key={mark.label} className={'study-key study-key-'+mark.kind}>{mark.label} <small>{markNames[mark.kind]}</small></span>)}</figcaption>}
  </figure>;
}

function StudyPalette({value}: {value:Awaited<ReturnType<typeof localStudy>>['palette']}) {
  let from=0;
  const slices=[...value.colors,...(value.other?[{hex:'#688096',share:value.other}]:[])].map(color=>{
    const start=from;
    from+=color.share;
    return color.hex+' '+start+'% '+from+'%';
  });
  if(!slices.length)return null;
  return <section className="study-palette">
    <h4><Palette size={17}/>画面色板</h4>
    <div className="study-palette-body">
      <div className="study-wheel" aria-hidden="true" style={{'--study-colors':'conic-gradient('+slices.join(',')+')'} as CSSProperties}/>
      <ul aria-label="按画面像素取样的颜色占比">
        {value.colors.map(color=><li key={color.hex}><i style={{background:color.hex}}/><span>{color.hex.toUpperCase()}</span><b>{color.share}%</b></li>)}
        {!!value.other&&<li><i style={{background:'#688096'}}/><span>其他色阶</span><b>{value.other}%</b></li>}
      </ul>
    </div>
    <p>对缩略图的可见像素取样，百分比为近似覆盖面积。</p>
  </section>;
}

function PositionDiagram({setup}: {setup:StudySetup}) {
  const camera=useId();
  const light=useId();
  const source=setup.light;
  const lights=source==='两侧招牌'?[['34,24','84,40'],['166,24','116,40']]
    :source==='画面左侧'?[['34,24','84,40']]:source==='主体后方'?[['100,3','100,26']]:[];
  const overhead=setup.view==='高机位俯拍';
  return <figure className="study-position">
    <svg viewBox="0 0 200 96" aria-hidden="true">
      <defs>
        <marker id={camera} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto"><path d="M0 0L10 5L0 10z" fill="#a9c3ff"/></marker>
        <marker id={light} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto"><path d="M0 0L10 5L0 10z" fill="#ffc371"/></marker>
      </defs>
      {lights.map(([start,end])=><polyline key={start} points={start+' '+end} fill="none" stroke="#ffc371" strokeWidth="2" markerEnd={'url(#'+light+')'}/>)}
      <circle cx="100" cy="42" r="12" fill="#263753" stroke="#aec8fa" strokeWidth="1.5"/>
      <path d={overhead?'M150 58L115 45':'M100 73V58'} fill="none" stroke="#a9c3ff" strokeWidth="2" strokeDasharray="3 3" markerEnd={'url(#'+camera+')'}/>
      <rect x={overhead?150:88} y={overhead?55:75} width="24" height="14" rx="3" fill="#a9c3ff"/>
      <circle cx={overhead?162:100} cy={overhead?62:82} r="3.5" fill="#263753"/>
    </svg>
    <figcaption><b>机位与来光示意</b><span>{setup.view}{source?' · '+source:''}</span><small>蓝色为取景方向{source?'，琥珀色为画面推测光向':''}。</small></figcaption>
  </figure>;
}

export function InspirationStudy({target,cloudAllowed,cloudEnabled,onTrace,onPhotoNotes,onCompose}:Props) {
  const {example,personal}=target;
  const [local,setLocal]=useState<Awaited<ReturnType<typeof localStudy>>>();
  const [localError,setLocalError]=useState(false);
  const [notes,setNotes]=useState<CloudNotes>();
  const [annotated,setAnnotated]=useState(true);
  const [allow,setAllow]=useState(false);
  const [status,setStatus]=useState('');
  const [busy,setBusy]=useState(false);
  const [tracing,setTracing]=useState(false);
  const [composing,setComposing]=useState(false);
  const composeJob=useRef<AbortController|null>(null);
  const job=useRef<AbortController|null>(null);
  const hash=useRef<string|null>(null);
  useEffect(()=>{
    let live=true;
    void localStudy(target.image).then(value=>{if(live)setLocal(value);},()=>{if(live)setLocalError(true);});
    if(personal)void (async()=>{
      const key=personal.contentHash??await sha256(new TextEncoder().encode(personal.thumbnail));
      if(!live)return;
      hash.current=key;
      const cached=await readCloudNote(key);
      if(live&&cached?.study)setNotes(cached);
    })().catch(()=>{});
    return()=>{live=false;job.current?.abort();composeJob.current?.abort();};
  },[target.image,personal]);

  async function analyze() {
    if(!personal||!allow||!cloudAllowed||job.current)return;
    const controller = new AbortController();
    job.current=controller;
    setAllow(false);
    setBusy(true);
    setStatus('');
    try{
      const requestImage=await studyUpload(target.image);
      if(controller.signal.aborted)return;
      if(requestImage.length>cloudLimit)throw new Error('分析用缩略图过大，请缩小图片后重试。');
      const incoming=await requestVision({image:requestImage,purpose:'study',consent:true},controller.signal);
      if(!incoming.study)throw new Error('尚未收到完整的摄影解析，请重试。');
      if(controller.signal.aborted)return;
      setNotes(incoming);
      const key=hash.current??personal.contentHash??await sha256(new TextEncoder().encode(personal.thumbnail));
      await saveCloudNote(key,incoming);
      if(!controller.signal.aborted)onPhotoNotes?.(key,incoming);
    }catch(error){if(!controller.signal.aborted)setStatus(error instanceof Error?error.message:'AI 解析失败，请重试。');}
    finally {
      if(job.current===controller)job.current=null;
      if(!controller.signal.aborted)setBusy(false);
    }
  }

  const feature=local?.features;
  const marks=example?.marks??(feature&&feature.composition.horizontal>=0 ? [{
    kind:'line',label:'本机检测横线',points:[.05,feature.composition.horizontal,.95,feature.composition.horizontal],
  }] satisfies StudyMark[] : []);
  const study=notes?.study;
  const facts=example ? [
    ['构图标注',example.composition],['机位与视角',example.camera],
    ['光线分析',example.lighting],['影调与配色',example.color],
  ] : study&&notes ? [
    ['构图标注',notes.composition],['机位与视角',study.camera],
    ['光线分析',notes.lighting],['影调与配色',study.color],
  ] : [];
  const takeaway=example?.takeaway??study?.takeaway;
  const exercise=example?.exercise??study?.exercise;
  const headingId=useId();

  return <section className="inspiration-study" aria-labelledby={headingId}>
    <div className="study-heading">
      <div>
        <h3 id={headingId}>{target.title}</h3>
        {example&&<p>{[example.author,example.date,example.credit].filter(Boolean).join(' · ')}</p>}
        {notes&&<p>{notes.scene} · {notes.subject}</p>}
      </div>
      <button type="button" className="secondary" aria-pressed={annotated} onClick={()=>setAnnotated(!annotated)}><Focus size={16}/>构图标注</button>
    </div>
    <div className="study-spread">
      <div className="study-visual">
        <MarkedPhoto target={target} marks={marks} show={annotated}/>
        {local&&<StudyPalette value={local.palette}/>}
        {localError&&<p className="study-muted" role="status">图片色板暂时无法读取。</p>}
      </div>
      <div className="study-reading">
        {takeaway&&<div className="study-takeaway"><h4><BookOpen size={17}/>{example?'值得学什么':'AI 解析'}</h4><p>{takeaway}</p></div>}
        {facts.length>0&&<dl className="study-facts">{facts.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>}
        {example?.setup&&<PositionDiagram setup={example.setup}/>}
        {exercise&&<div className="study-practice"><h4><Lightbulb size={17}/>下次可以这样拍</h4><p>{exercise}</p></div>}
        {personal&&<>
          <div className="study-local-notes">
            <h4><Aperture size={17}/>本机观察</h4>
            {feature&&<>
              <p>{[...feature.composition.tags,...feature.style].join(' · ')}</p>
              {feature.composition.horizontal>=0&&<p>检测到约在画面高度 {round(feature.composition.horizontal)}% 的横向边缘。</p>}
            </>}
            {!feature&&!localError&&<p role="status">正在读取画面像素…</p>}
          </div>
          {!notes&&<div className="study-cloud">
            {!allow&&<button type="button" className="primary" disabled={busy||!cloudAllowed} onClick={()=>setAllow(true)}><Sparkles size={17}/>{busy?'正在解析这张照片…':'AI 解析这张照片'}</button>}
            {allow&&<div className="study-consent">
              <p>确认后，仅将这张照片最长边 512 像素的 JPEG 缩略图发送给 Piksoart。解析结果保存在此浏览器。</p>
              <div className="inspiration-controls">
                <button type="button" className="primary" disabled={!cloudAllowed} onClick={()=>void analyze()}>确认并解析</button>
                <button type="button" onClick={()=>setAllow(false)}>取消</button>
              </div>
            </div>}
            {!cloudAllowed&&<p className="study-muted">{cloudEnabled?'云端服务暂不可用，本机色板和构图标注仍可使用。':'Copilot 的云端分析已关闭。'}</p>}
            {busy&&<p className="study-muted" role="status">你可以继续浏览。离开此照片会停止等待结果。</p>}
            {status&&<p className="inspiration-error" role="alert">{status}</p>}
          </div>}
          {notes&&<p className="study-muted">机位和来光方向是依据画面线索的推测。</p>}
        </>}
        {example&&<p className="study-credit"><Link2 size={15}/><a href={example.source} target="_blank" rel="noreferrer">作品原页</a><span>·</span><a href={rightsPages[example.rights]} target="_blank" rel="noreferrer">{example.rights}</a><span>· 按比例缩放</span></p>}
      </div>
    </div>
    {(example||onCompose)&&<div className="study-actions">{example&&<button className="primary" type="button" disabled={tracing} onClick={async()=>{
      setTracing(true);setStatus('');
      try{if(!await onTrace(target.image,target.title))setStatus('无法使用这张图追色，请重试。');}
      finally{setTracing(false);}
    }}>{tracing?'正在读取参考图…':'用这张作品追色'}</button>}
      {onCompose&&<button className="secondary" type="button" disabled={composing} onClick={async()=>{
        const controller=new AbortController();composeJob.current=controller;setComposing(true);setStatus('');
        try{if(!await onCompose(target,controller.signal)&&!controller.signal.aborted)setStatus('无法读取这张构图参考，请重试。');}
        finally{if(!controller.signal.aborted)setComposing(false);}
      }}>{composing?'正在读取参考图…':'用这张参考构图'}</button>}
      {status&&<p className="inspiration-error" role="alert">{status}</p>}</div>}
  </section>;
}
