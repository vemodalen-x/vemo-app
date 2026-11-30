'use client';

import {useEffect,useMemo,useRef,useState,type RefObject} from 'react';
import {createPortal} from 'react-dom';
import {recipes} from '../film';
import {sceneChange,type PhotoFeatures} from './features';
import {createAnalyzer,createSampler} from './local-client';
import {framingAdvice,recommendPlans,type Plan,type Preference,type ReferenceEntry,type Strategy,type Theme} from './recommend';
import type {CaptureSettings} from './index';
import './copilot.css';

type Props={
  video:RefObject<HTMLVideoElement|null>; screen:RefObject<HTMLDivElement|null>; active:boolean; paused:boolean; mirrored:boolean;
  entries:ReferenceEntry[]; themes:Theme[]; preference:Preference; selection:CaptureSettings;
  onSelection:(value:CaptureSettings)=>void; onGuide:(plan:Plan|undefined)=>void; onLook:(id:string)=>void;
};

export default function CameraGuide({video,screen,active,paused,mirrored,entries,themes,preference,selection,onSelection,onGuide,onLook}:Props){
  const [features,setFeatures]=useState<PhotoFeatures|null>(null);
  const [selectedPlan,setSelectedPlan]=useState<string|null>(null);
  const [limited,setLimited]=useState(false);
  const [guides,setGuides]=useState(true);
  const [locked,setLocked]=useState(!!selection.reference);
  const suspended=useRef(paused);
  useEffect(()=>{suspended.current=paused;},[paused]);
  useEffect(()=>{
    if(!active)return;
    const sampler=createSampler(), analyzer=createAnalyzer();
    let timer:ReturnType<typeof setTimeout>;
    let closed=false;
    let interval=850,edge=176;
    let previous:PhotoFeatures|null=null, published:PhotoFeatures|null=null;
    let stable=0, slow=0, empty=0;
    let lastVideoTime=-1;
    let total=0,dropped=0;
    async function tick(){
      const camera=video.current;
      if(closed)return;
      if(document.hidden||suspended.current||!camera?.videoWidth||camera.readyState<2||camera.currentTime===lastVideoTime){
        timer=setTimeout(tick,interval);return;
      }
      if(typeof camera.getVideoPlaybackQuality==='function'){
        const sample=camera.getVideoPlaybackQuality();
        if(sample.totalVideoFrames-total>8){
          const ratio=(sample.droppedVideoFrames-dropped)/(sample.totalVideoFrames-total);
          if(ratio>.12)slow++;else slow=Math.max(0,slow-1);
        }
        total=sample.totalVideoFrames;dropped=sample.droppedVideoFrames;
      }
      const start=performance.now();
      const pixels=sampler.read(camera,camera.videoWidth,camera.videoHeight,edge);
      lastVideoTime=camera.currentTime;
      if(performance.now()-start>8)slow++;
      if(slow>=3){interval=2000;edge=160;setLimited(true);}
      if(slow>=7){setLimited(true);return;}
      if(pixels){
        const result=await analyzer.analyze(pixels);
        if(closed)return;
        if(result&&!suspended.current&&!document.hidden){
          empty=0;
          stable=previous&&sceneChange(previous,result)<.042?stable+1:0;
          previous=result;
          if(stable>=1&&(!published||sceneChange(published,result)>.064)){
            published=result;setFeatures(result);setSelectedPlan(null);
          }
        }else if(!result&&++empty>=3){setLimited(true);return;}
      }
      timer=setTimeout(tick,interval);
    }
    timer=setTimeout(tick,350);
    const visibility=()=>{if(document.hidden){previous=null;stable=0;}};
    document.addEventListener('visibilitychange',visibility);
    return()=>{closed=true;clearTimeout(timer);document.removeEventListener('visibilitychange',visibility);analyzer.close();sampler.close();};
  },[active,video]);
  const scoped=useMemo(()=>{
    const theme=themes.find(item=>item.id===selection.theme);
    const available=theme?entries.filter(item=>theme.members.includes(item.id))
      :selection.theme?.startsWith('board:')?entries.filter(item=>'board:'+item.boardId===selection.theme):entries;
    const fixed=locked?entries.find(item=>item.id===selection.reference):undefined;
    return fixed?[fixed]:available;
  },[themes,entries,selection,locked]);
  const plans=useMemo(()=>features?recommendPlans(features,scoped,selection.strategy,preference):[],[features,scoped,selection.strategy,preference]);
  const current=plans.find(item=>item.id===selectedPlan)??plans[0];
  const ref=current?.reference??scoped.find(item=>item.id===selection.reference);
  useEffect(()=>{onGuide(active?current:undefined);return()=>onGuide(undefined);},[active,current,onGuide]);
  const box=current?.box;
  return <section className="camera-copilot" aria-label="取景构图建议">
    {guides&&active&&screen.current&&createPortal(<div className="camera-guides" aria-hidden="true">
      <div className="thirds-grid"/>
      {box&&box.w*box.h<.98&&<span className="camera-guide-box" style={{left:(mirrored?1-box.x-box.w:box.x)*100+'%',top:box.y*100+'%',width:box.w*100+'%',height:box.h*100+'%'}}/>}
    </div>,screen.current)}
    <div className="copilot-theme-bar"><label>灵感主题<select value={selection.theme??''} onChange={event=>{setLocked(false);onSelection({...selection,theme:event.target.value||undefined,reference:undefined});}}>
      <option value="">全部参考</option>{themes.map(theme=><option key={theme.id} value={theme.id}>{theme.name}</option>)}</select></label>
      <label>推荐策略<select value={selection.strategy} onChange={event=>onSelection({...selection,strategy:event.target.value as Strategy})}>
        <option value="personal">个人风格</option><option value="balanced">平衡推荐</option><option value="explore">审美探索</option></select></label></div>
    <div className="inspiration-controls"><button type="button" aria-pressed={guides} onClick={()=>setGuides(!guides)}>构图辅助线</button>
      {ref&&<button type="button" aria-pressed={locked} onClick={()=>{setLocked(!locked);onSelection({...selection,reference:locked?undefined:ref.id});}}>{locked?'解锁参考':'锁定参考'}</button>}</div>
    <p className="copilot-live-tip">{limited?'构图分析已减速或暂停。取景与拍照可继续。':features?framingAdvice(features):'取景稳定后会给出构图建议。'}</p>
    {!!plans.length&&<div className="copilot-plan-list" role="group" aria-label="取景构图">
      {plans.map(item=><button type="button" className="secondary" aria-pressed={current.id===item.id} key={item.id} onClick={()=>setSelectedPlan(item.id)}><strong>{item.kind}</strong><span>{item.ratio}</span></button>)}
    </div>}
    {ref&&<div className="copilot-evidence"><img src={ref.thumbnail} alt="外拍灵感参考"/><div><strong>{ref.boardName}</strong><p>{ref.name} · 借鉴{ref.features.composition.tags[0]}和{ref.features.style[0]}</p></div></div>}
    {current&&<><p className="copilot-live-tip">{current.advice}<br/>推荐影调 · {current.filterReason}</p><button className="secondary" type="button" onClick={()=>onLook(current.lookId)}>试用 {recipes.find(look=>look.id===current.lookId)?.name??'建议滤镜'}</button></>}
  </section>;
}
