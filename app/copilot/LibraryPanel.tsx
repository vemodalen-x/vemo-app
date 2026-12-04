'use client';
import {useEffect,useMemo,useRef,useState} from 'react';
import {rankReferences,type Preference,type ReferenceEntry,type Strategy,type Theme} from './recommend';
import {editTheme,loadThemeEdits,recordFeedback,saveCloudNote,type CaptureSettings} from './index';
import {readImage} from '../photo-file';
import {canvasOf} from '../pixels';
import {requestCloudNotes} from './cloud-client';
import {isCompositionReference,isDefaultReference,rankFramingReferences,targetForReference,type Anchor} from './framing';
import type {CloudNotes} from './features';
import './copilot.css';

export default function LibraryPanel({entries,themes,working,preference,capture,onCapture,onShoot,onCompose,onNotes,onFeedback,onThemeChange,cloudAllowed}: {
  entries:ReferenceEntry[];themes:Theme[];working:boolean;preference:Preference;capture:CaptureSettings;
  onCapture:(value:CaptureSettings)=>void;onShoot?:(value:CaptureSettings)=>void;onCompose?:(value:CaptureSettings)=>void;onNotes:(entry:ReferenceEntry,notes:CloudNotes)=>void;onFeedback:()=>void;onThemeChange:()=>void;cloudAllowed:boolean;
}){
  const [edits,setEdits]=useState<Awaited<ReturnType<typeof loadThemeEdits>>>({});
  const [selected,setSelected]=useState('');
  const [photoId,setPhotoId]=useState('');
  const [rename,setRename]=useState('');
  const [adding,setAdding]=useState('');
  const [query,setQuery]=useState(false);
  const [marking,setMarking]=useState(false);
  const [marked,setMarked]=useState<{id:string;anchor:Anchor}>();
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState('');
  const job=useRef<AbortController|null>(null);
  useEffect(()=>{let active=true;void loadThemeEdits().then(value=>{if(active)setEdits(value)});return()=>{active=false;job.current?.abort();};},[]);
  const theme=themes.find(item=>item.id===selected)??themes[0];
  const visible=useMemo(()=>theme?entries.filter(item=>theme.members.includes(item.id)):[],[entries,theme]);
  const photo=visible.find(entry=>entry.id===photoId)??visible[0];
  const listed=useMemo(()=>{
    if(!query||!photo)return visible;
    const candidates=entries.filter(item=>item.hash!==photo.hash&&isCompositionReference(item));
    const ranked=theme?.kind==='构图'?rankFramingReferences(photo.features,candidates,capture.strategy,preference)
      :rankReferences(photo.features,candidates,capture.strategy,preference,photo.cloud);
    return ranked.slice(0,6).map(result=>result.entry);
  },[query,photo,entries,capture.strategy,preference,visible,theme?.kind]);
  const source=photo?.preview??photo?.thumbnail;
  const anchor=marked?.id===photo?.id?marked?.anchor:photo?.id===capture.reference?capture.anchor:undefined;
  const aim=photo&&targetForReference(photo,anchor);

  async function changeTheme(edit: {name?:string;include?:string[];exclude?:string[]}){
    if(!theme)return;
    try{setEdits(await editTheme(theme.id,{...edits[theme.id],...edit}));setRename('');setAdding('');onThemeChange();}
    catch{setNotice('无法保存主题调整，请检查浏览器存储。');}
  }
  async function review(){
    if(!photo||busy||job.current)return;
    const target=photo;
    const controller=new AbortController();job.current=controller;setBusy(true);setNotice('');
    try{
      let data=target.thumbnail;
      if(!data.startsWith('data:image/jpeg;')){
        const image=await readImage(data);
        const canvas=canvasOf(image,image.naturalWidth,image.naturalHeight,320);
        data=canvas.toDataURL('image/jpeg',.83);canvas.width=1;canvas.height=1;
      }
      if(controller.signal.aborted)return;
      const notes=target.cloud??await requestCloudNotes(data,[],controller.signal);
      if(!controller.signal.aborted){void saveCloudNote(target.hash,notes);onNotes(target,notes);}
    }catch(error){if(!controller.signal.aborted)setNotice(error instanceof Error?error.message:'云端复核暂时失败。');}
    finally{if(job.current===controller)job.current=null;if(!controller.signal.aborted)setBusy(false);}
  }
  function applyReference(action?:'shoot'|'compose'){
    if(!photo||!theme)return;
    const setting={...capture,theme:theme.id,reference:photo.id,anchor};
    if(action==='shoot'&&onShoot){onShoot(setting);return;}
    if(action==='compose'&&onCompose){onCompose(setting);return;}
    onCapture(setting);
    setNotice('构图参考已锁定。打开构图工具或取景时会沿用这张图。');
  }
  if(!theme)return <p className="copilot-status" role="status">{working?'正在索引参考图。你可以先拍照或继续调色。':'暂无可用参考。请在「我的灵感」中添加图片。'}</p>;
  return <section className="copilot-body" aria-label="审美主题">
    <div className="copilot-theme-bar">
      <label>主题<select value={theme.id} onChange={event=>{setSelected(event.target.value);setPhotoId('');setMarking(false);setQuery(false);setRename('');}}>{themes.map(item=><option key={item.id} value={item.id}>{item.kind} · {item.name} · {item.members.length} 张</option>)}</select></label>
      <label>推荐策略<select value={capture.strategy} onChange={event=>onCapture({...capture,strategy:event.target.value as Strategy})}><option value="personal">个人风格</option><option value="balanced">平衡推荐</option><option value="explore">审美探索</option></select></label>
    </div>
    {photo&&source&&<div className="copilot-library-preview">
      <div className="framing-library-image" style={{aspectRatio:photo.features.aspect,'--reference-aspect':photo.features.aspect} as React.CSSProperties}>
        <img src={source} alt={photo.name}/>
        {aim&&(aim.kind==='line'
          ?<span className="framing-target-line" aria-hidden="true" style={{top:aim.anchor.y*100+'%'}}/>
          :<span className="framing-target-dot" aria-hidden="true" style={{left:aim.anchor.x*100+'%',top:aim.anchor.y*100+'%'}}/>)}
        {marking&&<div className="framing-anchor-grid" aria-label="选择参考重心">
          {['上','中','下'].flatMap((row,y)=>['左','中','右'].map((column,x)=>{
            const next={x:[.26,.5,.74][x],y:[.26,.5,.74][y]};
            return <button key={row+column} type="button" aria-label={'参考重心 '+row+column} onClick={()=>{setMarked({id:photo.id,anchor:next});setMarking(false);}}>{row+column}</button>;
          }))}
        </div>}
      </div>
      <div className="copilot-detail">
      <p><strong>{photo.name}</strong> · {photo.boardName}</p>
      {photo.sourceUrl&&<p className="framing-photo-credit"><a href={photo.sourceUrl} target="_blank" rel="noreferrer">{photo.author?'作品来源 · '+photo.author:'作品来源'}</a>
        {photo.license&&<> · <a href={photo.license==='CC0 1.0'?'https://creativecommons.org/publicdomain/zero/1.0/':'https://creativecommons.org/licenses/by-sa/4.0/'} target="_blank" rel="noreferrer">{photo.license}</a> · 缩放</>}</p>}
      <p>{photo.features.composition.tags.slice(0,3).join(' · ')} · {photo.features.style.join(' · ')}</p>
      <div className="copilot-palette" aria-label="参考色板">{photo.features.color.palette.map(color=><i key={color} style={{background:color}}/>)}</div>
      <p>{aim?.manual?'构图目标采用你标记的重心。':aim?.kind==='line'?'可借用横线在画面中的位置。':aim?'可借用画面的重心和留白。':'选一个重心位置，即可为这张图建立取景目标。'}</p>
      {photo.cloud&&<p>{photo.cloud.scene} · {photo.cloud.subject} · {photo.cloud.lighting} · {photo.cloud.style}</p>}
      <div className="dual">
        {onShoot&&<button className="primary" type="button" onClick={()=>applyReference('shoot')}>按这张图取景</button>}
        {onCompose&&<button className="secondary" type="button" onClick={()=>applyReference('compose')}>用这张参考构图</button>}
        <button className="secondary" type="button" onClick={()=>applyReference()}>{capture.reference===photo.id?'保存参考设置':'设为外拍参考'}</button>
        <button className="secondary" type="button" aria-expanded={marking} onClick={()=>setMarking(!marking)}>{marking?'关闭标记':'标记参考重心'}</button>
        {aim?.manual&&<button className="secondary" type="button" onClick={()=>{
          setMarked(undefined);
          if(capture.reference===photo.id)onCapture({...capture,anchor:undefined});
        }}>恢复自动重心</button>}
        {!isDefaultReference(photo)&&<button className="secondary" type="button" disabled={!!preference['favorite:'+photo.id]} onClick={()=>void recordFeedback('favorite',photo.id,photo.features.style).then(onFeedback)}>{preference['favorite:'+photo.id]?'已收藏':'收藏作品'}</button>}
        <button className="secondary" type="button" aria-pressed={query} onClick={()=>setQuery(!query)}>{query?'返回主题':theme?.kind==='构图'?'找构图相似的作品':'找相似作品'}</button>
      </div>
    </div></div>}
    <div className="copilot-reference-grid" aria-label={query?'相似作品':'主题照片'}>
      {listed.map(entry=><button className="secondary" type="button" key={entry.id} title={entry.name} aria-pressed={entry.id===photo?.id} onClick={()=>{setPhotoId(entry.id);setMarking(false);if(query){setSelected(themes.find(item=>item.members.includes(entry.id))?.id??theme.id);setQuery(false);}}}><img src={entry.thumbnail} alt={entry.name} loading="lazy" decoding="async"/></button>)}
    </div>
    {query&&listed.length===0&&<p className="copilot-status">没有找到足够相似的作品。可切换主题或选择一张作品手动对照。</p>}
    <details className="copilot-cloud"><summary>编辑主题</summary>
      <div className="copilot-theme-bar"><label>新名称<input value={rename} placeholder={theme.name} maxLength={45} onChange={event=>setRename(event.target.value)}/></label>
        <button className="secondary" type="button" disabled={!rename.trim()} onClick={()=>void changeTheme({name:rename.trim()})}>保存名称</button></div>
      <div className="copilot-theme-bar"><label>添加作品<select value={adding} onChange={event=>setAdding(event.target.value)}><option value="">选择参考图</option>{entries.filter(entry=>!theme.members.includes(entry.id)).map(entry=><option key={entry.id} value={entry.id}>{entry.name}</option>)}</select></label>
        <button className="secondary" type="button" disabled={!adding} onClick={()=>void changeTheme({include:[...edits[theme.id]?.include??[],adding],exclude:edits[theme.id]?.exclude?.filter(id=>id!==adding)})}>添加到主题</button></div>
      {photo&&theme.members.length>1&&<button className="secondary" type="button" onClick={()=>void changeTheme({exclude:[...edits[theme.id]?.exclude??[],photo.id]})}>从此主题移除当前作品</button>}
    </details>
    {photo&&cloudAllowed&&!photo.cloud&&<details className="copilot-cloud"><summary>用 Piksoart 理解参考图</summary><p>确认后仅发送当前作品的缩略图。分析保存在当前浏览器。</p><button className="secondary" type="button" disabled={busy} onClick={()=>void review()}>{busy?'分析中…':'同意并分析当前参考'}</button></details>}
    {notice&&<p className="copilot-status" role="status">{notice}</p>}
  </section>;
}
