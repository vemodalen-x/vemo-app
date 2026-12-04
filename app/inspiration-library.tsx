'use client';

import {useRef,useState,type ChangeEvent,type FormEvent,type ReactNode} from 'react';
import {BookOpen, ChevronLeft, FolderOpen, ImagePlus, Link2, Plus, Trash2} from 'lucide-react';
import type {CloudNotes} from '../domain/cloud-notes';
import type {InspirationBoard,InspirationPhoto} from './luts/inspiration';
import {deleteBoard, prepareInspiration, saveBoard} from './luts/inspiration-store';
import {photoFileTypes} from './photo-file';
import {studyScenes} from './inspiration-studies-data';
import {InspirationStudy,type StudyCompositionTarget} from './inspiration-study';
import './inspiration-study.css';

type Props = {
  personal: InspirationBoard[];
  intelligence?: ReactNode;
  defaults: InspirationBoard[];
  onSave: (board: InspirationBoard) => void;
  onDelete: (id: string) => void;
  onSelect: (id: string) => void;
  onTrace: (src:string,name:string) => Promise<boolean>;
  onCompose?:(target:StudyCompositionTarget,signal:AbortSignal)=>Promise<boolean>;
  cloudAllowed: boolean;
  cloudEnabled: boolean;
  onPhotoNotes:(hash:string,notes:CloudNotes)=>void;
};

export function InspirationLibrary({personal,defaults,onSave,onDelete,onSelect,onTrace,onCompose,cloudAllowed,cloudEnabled,onPhotoNotes,intelligence}: Props) {
  const [view,setView] = useState<'cases'|'personal'|'default'|'themes'>('cases');
  const [sceneId,setSceneId] = useState(studyScenes[0].id);
  const [exampleId,setExampleId] = useState(studyScenes[0].photos[0].id);
  const [selectedPhoto,setSelectedPhoto] = useState<InspirationPhoto|null>(null);
  const scene = studyScenes.find(entry=>entry.id===sceneId) ?? studyScenes[0];
  const example = scene.photos.find(entry=>entry.id===exampleId) ?? scene.photos[0];
  const [editing,setEditing] = useState(false);
  const [id,setId] = useState('');
  const [name,setName] = useState('');
  const [source,setSource] = useState('');
  const [photos,setPhotos] = useState<InspirationPhoto[]>([]);
  const [pending,setPending] = useState(false);
  const [error,setError] = useState('');
  const [remove,setRemove] = useState('');
  const input = useRef<HTMLInputElement>(null);

  function edit(board?: InspirationBoard) {
    setId(board?.id ?? crypto.randomUUID());
    setName(board?.name ?? '');
    setSource(board?.sourceUrl ?? '');
    setPhotos(board?.photos ?? []);
    setError('');
    setEditing(true);
  }

  async function addFiles(inputs: File[]) {
    if (!inputs.length || pending) return;
    setPending(true);
    setError('');
    const next: InspirationPhoto[] = [];
    let skipped = 0;
    for (const file of inputs.slice(0,Math.max(0,30-photos.length))) {
      try { next.push(await prepareInspiration(file)); }
      catch { skipped++; }
    }
    setPhotos(current=>[...current,...next]);
    setError(skipped ? `${skipped} 张无法读取。请尝试 25 MB 内的 JPG、PNG 或 WebP。` :
      inputs.length > 30 - photos.length ? '每组最多 30 张，已导入剩余可用张数。' : '');
    setPending(false);
  }

  function addImages(event: ChangeEvent<HTMLInputElement>) {
    const inputs = Array.from(event.target.files ?? []);
    event.target.value = '';
    void addFiles(inputs);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    if (!name.trim() || !photos.length) { setError('请填写组名并添加至少一张参考照片。'); return; }
    let sourceUrl: string | undefined;
    if (source.trim()) {
      try {
        const url = new URL(source.trim());
        if (!['https:','http:'].includes(url.protocol)) throw Error();
        sourceUrl = url.href;
      } catch { setError('请填写有效的网页链接。');return; }
    }
    const board = {id,name:name.trim(),photos,sourceUrl};
    setPending(true);
    setError('');
    try {
      await saveBoard(board);
      onSave(board);
      setEditing(false);
    } catch { setError('灵感组无法保存，请检查浏览器存储空间。'); }
    finally { setPending(false); }
  }

  async function erase(id: string) {
    try { await deleteBoard(id);onDelete(id);setRemove('');setError(''); }
    catch { setError('删除失败，请重试。'); }
  }

  if(selectedPhoto)return <div className="inspiration-dialog">
    <div className="inspiration-controls"><button type="button" onClick={()=>setSelectedPhoto(null)}><ChevronLeft size={16}/>返回{editing?'编辑灵感组':'我的灵感'}</button></div>
    <InspirationStudy key={selectedPhoto.id} target={{image:selectedPhoto.preview??selectedPhoto.thumbnail,title:selectedPhoto.name,personal:selectedPhoto}}
      cloudAllowed={cloudAllowed} cloudEnabled={cloudEnabled} onTrace={onTrace} onCompose={onCompose} onPhotoNotes={onPhotoNotes}/>
  </div>;

  return <div className="inspiration-dialog">
    <div className="inspiration-controls study-top-controls" aria-label="灵感库分类">
      <button type="button" aria-pressed={view==='cases'} disabled={pending} onClick={()=>{setView('cases');setEditing(false);setError('');}}>场景案例</button>
      <button type="button" aria-pressed={view==='personal'} disabled={pending} onClick={()=>{setView('personal');setEditing(false);setError('');}}>我的灵感</button>
      <button type="button" aria-pressed={view==='default'} disabled={pending} onClick={()=>{setView('default');setEditing(false);setError('');}}>影调样片</button>
      {intelligence&&<button type="button" aria-pressed={view==='themes'} disabled={pending} onClick={()=>{setView('themes');setEditing(false);setError('');}}>审美主题</button>}
      {view==='personal'&&!editing&&<button type="button" onClick={()=>edit()}><Plus size={16}/>新建灵感组</button>}
    </div>
    {view==='cases' ? <>
      <div className="study-scene-chooser" aria-label="摄影场景">
        {studyScenes.map(item=><button key={item.id} type="button" aria-pressed={item.id===sceneId} onClick={()=>{setSceneId(item.id);setExampleId(item.photos[0].id);}}>{item.name}</button>)}
      </div>
      <div className="study-scene-summary"><BookOpen size={16}/><p>{scene.summary}</p></div>
      <div className="study-photo-chooser" aria-label={scene.name+'作品'}>{scene.photos.map(photo=><button key={photo.id} type="button" aria-pressed={example.id===photo.id} onClick={()=>setExampleId(photo.id)}>
        <img src={photo.image} alt="" loading="lazy" decoding="async"/><span><b>{photo.title}</b><small>{photo.author}</small></span>
      </button>)}</div>
      <InspirationStudy key={example.id} target={{image:example.image,title:example.title,example}}
        cloudAllowed={cloudAllowed} cloudEnabled={cloudEnabled} onTrace={onTrace} onCompose={onCompose}/>
    </> : view==='themes' ? intelligence : editing ? <form className="inspiration-form" onSubmit={submit} onPaste={event=>{
      const files=Array.from(event.clipboardData.files).filter(file=>file.type.startsWith('image/'));
      if(files.length){event.preventDefault();void addFiles(files);}
    }}>
      <p className="study-muted">可上传或粘贴图片。保存前也可以点开单张照片查看解析。</p>
      <label>组名<input value={name} maxLength={60} onChange={e=>setName(e.target.value)} placeholder="例如 暖窗人像" required/></label>
      <label>作品页或帖子链接（选填）<input type="url" value={source} maxLength={2048} onChange={e=>setSource(e.target.value)} placeholder="https://…"/></label>
      <div className="inspiration-controls"><button type="button" disabled={pending||photos.length>=30} onClick={()=>input.current?.click()}><ImagePlus size={16}/>添加参考照片</button><span>{photos.length} / 30 张</span></div>
      <input ref={input} hidden type="file" multiple accept={photoFileTypes} onChange={addImages}/>
      {photos.length>0&&<div className="inspiration-edit-grid">{photos.map(photo=><figure key={photo.id}>
        <button className="study-entry-photo" type="button" disabled={pending} aria-label={'查看解析 '+photo.name} onClick={()=>setSelectedPhoto(photo)}><img src={photo.thumbnail} alt="" loading="lazy"/>查看解析</button><button type="button" aria-label={'移除 '+photo.name} disabled={pending} onClick={()=>setPhotos(current=>current.filter(entry=>entry.id!==photo.id))}>移除</button>
      </figure>)}</div>}
      <div className="inspiration-controls">
        <button className="primary" type="submit" disabled={pending}>{pending?'处理中…':'保存灵感组'}</button>
        <button type="button" disabled={pending} onClick={()=>{setEditing(false);setError('');}}>取消</button>
      </div>
    </form> : <>
      {view==='personal'&&<p>上传自己拍的照片，或整理已收藏的作品。可附 Instagram 等作品原帖链接，并逐张选择 AI 解析。</p>}
      {!personal.length&&view==='personal'&&<div className="inspiration-empty"><FolderOpen size={24}/><p>这里还没有灵感组。新建后，会优先采用与你当前照片匹配的灵感。</p></div>}
      <div className="inspiration-boards">
        {(view==='personal'?personal:defaults).map(board=><article className="inspiration-board" key={board.id}>
          {view==='personal' ? <div className="inspiration-board-photos study-personal-photos" aria-label={board.name+'照片'}>{board.photos.map(photo=>
            <button className="study-entry-photo" key={photo.id} type="button" aria-label={'查看解析 '+photo.name} onClick={()=>setSelectedPhoto(photo)}>
              <img src={photo.thumbnail} loading="lazy" decoding="async" alt=""/><span>{photo.name}</span>
            </button>)}</div> : <div className="inspiration-board-photos">{board.photos.slice(0,3).map(photo=>
            <img key={photo.id} src={photo.thumbnail} loading="lazy" alt={photo.name}/>)}</div>}
          <div className="inspiration-board-title"><h3>{board.name}</h3><span>{board.photos.length} 张</span></div>
          <div className="inspiration-controls">
            <button type="button" onClick={()=>onSelect(board.id)}>用这组追色</button>
            {view==='personal'&&<button type="button" onClick={()=>edit(board)}>编辑</button>}
            {view==='personal'&&<button type="button" onClick={()=>setRemove(board.id)} aria-label={'删除 '+board.name}><Trash2 size={16}/></button>}
            {board.sourceUrl&&<a href={board.sourceUrl} target="_blank" rel="noreferrer"><Link2 size={15}/>来源</a>}
          </div>
          {remove===board.id&&<div className="inspiration-controls"><span>删除此组？</span><button type="button" onClick={()=>erase(board.id)}>确认删除</button><button type="button" onClick={()=>setRemove('')}>取消</button></div>}
        </article>)}
      </div>
    </>}
    {error&&<p className="inspiration-error" role="alert">{error}</p>}
  </div>;
}
