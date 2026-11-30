'use client';
import {useEffect,useMemo,useRef,useState} from 'react';
import {rankReferences,type Preference,type ReferenceEntry,type Strategy,type Theme} from './recommend';
import {editTheme,loadThemeEdits,recordFeedback,saveCloudNote,type CaptureSettings} from './index';
import {readImage} from '../photo-file';
import {canvasOf} from '../pixels';
import {requestCloudNotes} from './cloud-client';
import type {CloudNotes} from './features';
import './copilot.css';

export default function LibraryPanel({entries,themes,working,preference,capture,onCapture,onNotes,onFeedback,onThemeChange,cloudAllowed}: {
  entries:ReferenceEntry[];themes:Theme[];working:boolean;preference:Preference;capture:CaptureSettings;
  onCapture:(value:CaptureSettings)=>void;onNotes:(entry:ReferenceEntry,notes:CloudNotes)=>void;onFeedback:()=>void;onThemeChange:()=>void;cloudAllowed:boolean;
}){
  const [edits,setEdits]=useState<Awaited<ReturnType<typeof loadThemeEdits>>>({});
  const [selected,setSelected]=useState('');
  const [photoId,setPhotoId]=useState('');
  const [rename,setRename]=useState('');
  const [adding,setAdding]=useState('');
  const [query,setQuery]=useState(false);
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState('');
  const job=useRef<AbortController|null>(null);
  useEffect(()=>{let active=true;void loadThemeEdits().then(value=>{if(active)setEdits(value)});return()=>{active=false;job.current?.abort();};},[]);
  const theme=themes.find(item=>item.id===selected)??themes[0];
  const visible=useMemo(()=>theme?entries.filter(item=>theme.members.includes(item.id)):[],[entries,theme]);
  const photo=visible.find(entry=>entry.id===photoId)??visible[0];
  const listed=useMemo(()=>query&&photo?rankReferences(photo.features,entries.filter(item=>item.id!==photo.id),capture.strategy,preference,photo.cloud).slice(0,6).map(result=>result.entry):visible,[query,photo,entries,capture.strategy,preference,visible]);
  const source=photo?.preview??photo?.thumbnail;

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
  function applyReference(){
    if(!photo||!theme)return;
    onCapture({...capture,theme:theme.id,reference:photo.id});
    void recordFeedback('reference',photo.id,photo.features.style).then(onFeedback);
    setNotice('已设为下次取景的参考。');
  }
  if(!theme)return <p className="copilot-status" role="status">{working?'正在索引参考图。你可以先拍照或继续调色。':'暂无可用参考。请在「我的灵感」中添加图片。'}</p>;
  return <section className="copilot-body" aria-label="审美主题">
    <div className="copilot-theme-bar">
      <label>主题<select value={theme.id} onChange={event=>{setSelected(event.target.value);setPhotoId('');setQuery(false);setRename('');}}>{themes.map(item=><option key={item.id} value={item.id}>{item.kind} · {item.name} · {item.members.length} 张</option>)}</select></label>
      <label>推荐策略<select value={capture.strategy} onChange={event=>onCapture({...capture,strategy:event.target.value as Strategy})}><option value="personal">个人风格</option><option value="balanced">平衡推荐</option><option value="explore">审美探索</option></select></label>
    </div>
    {photo&&source&&<div className="copilot-library-preview"><img src={source} alt={photo.name}/><div className="copilot-detail">
      <p><strong>{photo.name}</strong> · {photo.boardName}</p>
      <p>{photo.features.composition.tags.slice(0,3).join(' · ')} · {photo.features.style.join(' · ')}</p>
      <div className="copilot-palette" aria-label="参考色板">{photo.features.color.palette.map(color=><i key={color} style={{background:color}}/>)}</div>
      {photo.cloud&&<p>{photo.cloud.scene} · {photo.cloud.subject} · {photo.cloud.lighting} · {photo.cloud.style}</p>}
      <div className="dual">
        <button className="primary" type="button" onClick={applyReference}>{capture.reference===photo.id?'已设为外拍参考':'设为外拍参考'}</button>
        <button className="secondary" type="button" disabled={!!preference['favorite:'+photo.id]} onClick={()=>void recordFeedback('favorite',photo.id,photo.features.style).then(onFeedback)}>{preference['favorite:'+photo.id]?'已收藏':'收藏作品'}</button>
        <button className="secondary" type="button" aria-pressed={query} onClick={()=>setQuery(!query)}>{query?'返回主题':'找相似作品'}</button>
      </div>
    </div></div>}
    <div className="copilot-reference-grid" aria-label={query?'相似作品':'主题照片'}>
      {listed.map(entry=><button className="secondary" type="button" key={entry.id} title={entry.name} aria-pressed={entry.id===photo?.id} onClick={()=>{setPhotoId(entry.id);if(query){setSelected(themes.find(item=>item.members.includes(entry.id))?.id??theme.id);setQuery(false);}}}><img src={entry.thumbnail} alt={entry.name} loading="lazy" decoding="async"/></button>)}
    </div>
    {query&&listed.length===0&&<p className="copilot-status">添加更多灵感图后可检索相似作品。</p>}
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
