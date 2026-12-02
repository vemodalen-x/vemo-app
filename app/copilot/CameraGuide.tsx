'use client';

import {useEffect,useMemo,useRef,useState,type RefObject} from 'react';
import {createPortal} from 'react-dom';
import {recipes} from '../film';
import {sceneChange,type PhotoFeatures} from './features';
import {isFramingCompatible,closestFramingReferences,framingCue,isCompositionReference,isDefaultReference,isRealReference,mirrorFramingFeatures,targetForReference} from './framing';
import {createAnalyzer,createSampler} from './local-client';
import {recommendPlans,type Plan,type Preference,type ReferenceEntry,type Strategy,type Theme} from './recommend';
import type {CaptureSettings} from './index';
import './copilot.css';

type Props={
  video:RefObject<HTMLVideoElement|null>;screen:RefObject<HTMLDivElement|null>;active:boolean;paused:boolean;mirrored:boolean;
  practice?:ReferenceEntry;entries:ReferenceEntry[];themes:Theme[];preference:Preference;selection:CaptureSettings;
  onSelection:(value:CaptureSettings)=>void;onGuide:(plan:Plan|undefined)=>void;onLook:(id:string)=>void;
};

export default function CameraGuide({video,screen,active,paused,mirrored,practice,entries,themes,preference,selection,onSelection,onGuide,onLook}:Props){
  const [frame,setFrame]=useState<PhotoFeatures|null>(null);
  const [state,setState]=useState<'settling'|'moving'|'limited'|'ready'>('settling');
  const [guides,setGuides]=useState(true);
  const [autoId,setAutoId]=useState<string>();
  const held=useRef({key:'',aligned:false});
  const suspended=useRef(paused);
  useEffect(()=>{suspended.current=paused;},[paused]);
  useEffect(()=>{
    if(!active||practice)return;
    const sampler=createSampler(),analyzer=createAnalyzer();
    let timer:ReturnType<typeof setTimeout>;
    let closed=false;
    let interval=850,edge=176,stable=0,slow=0,empty=0;
    let previous:PhotoFeatures|null=null,lastTime=-1,total=0,dropped=0;
    setFrame(null);setState('settling');

    async function tick(){
      const camera=video.current;
      if(closed)return;
      if(document.hidden||suspended.current||!camera?.videoWidth||camera.readyState<2||camera.currentTime===lastTime){
        timer=setTimeout(tick,interval);return;
      }
      if(typeof camera.getVideoPlaybackQuality==='function'){
        const sample=camera.getVideoPlaybackQuality();
        if(sample.totalVideoFrames-total>8){
          const droppedRatio=(sample.droppedVideoFrames-dropped)/(sample.totalVideoFrames-total);
          if(droppedRatio>.12)slow++;else slow=Math.max(0,slow-1);
        }
        total=sample.totalVideoFrames;dropped=sample.droppedVideoFrames;
      }
      const started=performance.now();
      const pixels=sampler.read(camera,camera.videoWidth,camera.videoHeight,edge);
      lastTime=camera.currentTime;
      if(performance.now()-started>8)slow++;
      if(slow>=3){interval=2000;edge=160;}
      if(slow>=7){setFrame(null);setState('limited');return;}
      const result=pixels?await analyzer.analyze(pixels):null;
      if(closed)return;
      if(result&&!suspended.current&&!document.hidden){
        empty=0;
        const moving=previous&&sceneChange(previous,result)>=.042;
        stable=previous&&!moving?stable+1:0;
        previous=result;
        if(moving){setFrame(null);setState('moving');}
        else if(stable>=1){setFrame(result);setState('ready');}
      }else if(!result&&++empty>=3){setFrame(null);setState('limited');return;}
      timer=setTimeout(tick,interval);
    }
    timer=setTimeout(tick,350);
    function visibility(){
      if(document.hidden){previous=null;stable=0;setFrame(null);setState('settling');}
    }
    document.addEventListener('visibilitychange',visibility);
    return()=>{closed=true;clearTimeout(timer);document.removeEventListener('visibilitychange',visibility);analyzer.close();sampler.close();};
  },[active,video,mirrored,practice]);

  const fixed=selection.reference?entries.find(item=>item.id===selection.reference):undefined;
  const scoped=useMemo(()=>{
    const theme=themes.find(item=>item.id===selection.theme);
    const ids=theme&&new Set(theme.members);
    const group=ids?entries.filter(item=>ids.has(item.id))
      :selection.theme?.startsWith('board:')?entries.filter(item=>'board:'+item.boardId===selection.theme):entries;
    const defaults=entries.filter(isRealReference);
    return {group,defaults:defaults.length?defaults:entries.filter(isDefaultReference)};
  },[themes,entries,selection.theme]);
  const features=useMemo(()=>practice?.features??(frame&&mirrored?mirrorFramingFeatures(frame):frame),[practice,frame,mirrored]);
  const ranked=useMemo(()=>{
    if(!features)return [];
    const eligible=scoped.group.filter(item=>item.hash!==practice?.hash&&isCompositionReference(item)).slice(0,100);
    const matches=closestFramingReferences(features,eligible,selection.strategy,preference);
    return matches.length?matches:closestFramingReferences(features,scoped.defaults.filter(item=>item.hash!==practice?.hash),selection.strategy,preference);
  },[features,scoped,selection.strategy,preference,practice?.hash]);
  const automatic=ranked.find(item=>item.entry.id===autoId&&item.fit>=(ranked[0]?.fit??0)-.055)??ranked[0];
  useEffect(()=>{if(automatic)setAutoId(automatic.entry.id);},[automatic]);
  const reference=fixed??automatic?.entry;
  const target=fixed?targetForReference(fixed,selection.anchor):automatic?.target;
  const compatible=!!(features&&reference&&target&&isFramingCompatible(features,reference,target));
  const key=[reference?.id,target?.kind,target?.anchor.x,target?.anchor.y,target?.area,target?.manual].join(':');
  const cue=useMemo(()=>features&&target&&compatible?framingCue(features,target,held.current.key===key&&held.current.aligned):null,[features,key,compatible]);
  useEffect(()=>{held.current={key,aligned:cue?.aligned??false};},[key,cue?.aligned]);

  const current=useMemo(()=>{
    if(!features||!reference||!compatible||!cue||['unclear','line-missing'].includes(cue.code))return undefined;
    const plan=recommendPlans(features,[reference],selection.strategy,preference,undefined,true,selection.anchor)[0];
    if(!plan)return undefined;
    const alternatives=ranked.map(item=>item.entry).filter(item=>item.id!==reference.id&&item.boardId!==reference.boardId&&item.hash!==reference.hash).slice(0,2);
    return {...plan,advice:cue?.text??plan.advice,referenceReason:fixed?'使用已锁定的参考':'画幅与构图结构相近',alternatives};
  },[features,reference,compatible,selection.strategy,selection.anchor,preference,ranked,fixed,cue]);
  useEffect(()=>{onGuide(active&&!practice?current:undefined);return()=>onGuide(undefined);},[active,practice,current,onGuide]);

  const message=paused?'拍照完成后继续分析。'
    :!practice&&state==='limited'?'分析已暂停，仍可取景、拍照或按网格构图。'
    :!practice&&state==='moving'?'画面正在变化，稳定后恢复引导。'
    :!features?'稳定取景后会出现构图提示。'
    :reference&&target&&!compatible?'参考和现场的画幅差异较大，可对照示例里的留白。'
    :reference&&!target?'这张参考的重心不明确，可在灵感库标记参考重心。'
    :cue?.text??'没有找到足够相近的参考，可用网格观察画面比例。';

  return <section className="camera-copilot" aria-label={practice?'样片构图练习':'取景构图建议'}>
    {guides&&active&&screen.current&&createPortal(<div className="camera-guides" aria-hidden="true">
      <div className="thirds-grid"/>
      {target&&(compatible||(fixed&&!features&&state==='settling'))&&(
        target.kind==='line'
          ?<div className={'framing-target-line'+(cue?.aligned?' aligned':'')} style={{top:target.anchor.y*100+'%'}}/>
          :<span className={'framing-target-dot'+(cue?.aligned?' aligned':'')} style={{left:target.anchor.x*100+'%',top:target.anchor.y*100+'%'}}/>
      )}
    </div>,screen.current)}
    <div className="framing-instruction"><span className={cue?.aligned?'is-aligned':''}>{practice?'样片练习':fixed?'已锁定参考':reference?'结构匹配':'构图辅助'}</span>
      <p className="copilot-live-tip" role="status">{message}</p>
    </div>
    {reference&&<div className="copilot-evidence"><img src={reference.thumbnail} alt="取景参考"/><div><strong>{reference.name}</strong><p>{target?.kind==='line'?'借用横线在画面中的高度':target?.manual?'借用你标记的重心位置':target?'借用重心位置与留白':'作为目视参考'}</p>{reference.sourceUrl&&<a href={reference.sourceUrl} target="_blank" rel="noreferrer">{reference.author?'作品来源 · '+reference.author:'作品来源'}</a>}</div></div>}
    <div className="inspiration-controls">
      <button type="button" aria-pressed={guides} onClick={()=>setGuides(!guides)}>{guides?'隐藏辅助线':'显示辅助线'}</button>
      {reference&&<button type="button" aria-pressed={!!fixed} onClick={()=>onSelection({...selection,reference:fixed?undefined:reference.id,anchor:undefined})}>{fixed?'解除参考锁定':'锁定这张参考'}</button>}
    </div>
    <details className="copilot-cloud"><summary>参考与影调选项</summary>
      <div className="copilot-theme-bar"><label>灵感主题<select value={selection.theme??''} onChange={event=>onSelection({...selection,theme:event.target.value||undefined,reference:undefined,anchor:undefined})}>
        <option value="">全部参考</option>{themes.map(theme=><option key={theme.id} value={theme.id}>{theme.name}</option>)}</select></label>
        <label>推荐策略<select value={selection.strategy} onChange={event=>onSelection({...selection,strategy:event.target.value as Strategy})}>
          <option value="personal">个人风格</option><option value="balanced">平衡推荐</option><option value="explore">审美探索</option></select></label></div>
      {current&&!practice&&<button className="secondary" type="button" onClick={()=>onLook(current.lookId)}>试用 {recipes.find(look=>look.id===current.lookId)?.name??'建议滤镜'}</button>}
    </details>
  </section>;
}
