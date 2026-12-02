'use client';

import {lazy,Suspense,useCallback,useEffect, useRef, useState} from 'react';
import {Camera, ImagePlus, RefreshCw} from 'lucide-react';
import {defaults, type Adjust, type Recipe} from './film';
import {canvasOf} from './pixels';
import {createGradePreview} from './grade-preview';
import {photoFileTypes} from './photo-file';
import './camera-preview.css';
import type {Plan,Preference,ReferenceEntry,Theme} from './copilot/recommend';
import type {CaptureSettings} from './copilot/index';
import {CopilotBoundary} from './copilot/Boundary';
const CameraGuide=lazy(()=>import('./copilot/CameraGuide'));

type CameraCopilot={entries:ReferenceEntry[];themes:Theme[];preference:Preference;selection:CaptureSettings;onSelection:(selection:CaptureSettings)=>void};

export type CameraLook = {recipe: Recipe; adjustment: Adjust};
type CameraStatus = 'idle' | 'starting' | 'live';
type Facing = 'environment' | 'user';

function cameraMessage(error: unknown) {
  if (error instanceof DOMException) {
    switch (error.name) {
      case 'NotAllowedError': return '相机访问被拒绝。可在浏览器网站设置中允许相机，再重试。';
      case 'NotFoundError': return '没有找到可用相机。可以用系统相机拍照或从相册选图。';
      case 'NotReadableError': return '相机可能被其他应用占用。关闭占用相机的应用后重试。';
    }
  }
  return '相机暂时无法打开，请重试或用系统相机拍照。';
}

export function CameraPreview({initial, choices, onCapture,copilot}: {
  initial: CameraLook;
  choices: Recipe[];
  onCapture: (file: File, look?: CameraLook, plan?:Plan) => void;
  copilot?: CameraCopilot;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const screen=useRef<HTMLDivElement>(null);
  const guide=useRef<Plan|undefined>(undefined);
  const updateGuide=useCallback((plan:Plan|undefined)=>{guide.current=plan;},[]);
  const [practiceId,setPracticeId]=useState('');
  const [practicing,setPracticing]=useState(false);
  const [guiding,setGuiding]=useState(()=>Boolean(copilot?.selection.reference));
  const preview = useRef<HTMLCanvasElement>(null);
  const fallback = useRef<HTMLCanvasElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const request = useRef(0);
  const capturePending = useRef(false);
  const [status, setStatus] = useState<CameraStatus>('idle');
  const [facing, setFacing] = useState<Facing>('environment');
  const [mirrored, setMirrored] = useState(false);
  const [look, setLook] = useState(initial);
  const [original, setOriginal] = useState(false);
  const [ratio, setRatio] = useState(4 / 3);
  const [error, setError] = useState('');
  const [capturing, setCapturing] = useState(false);
  const settings = useRef({look, original});
  useEffect(() => { settings.current = {look, original}; }, [look, original]);

  function releaseCamera() {
    request.current++;
    const active = stream.current;
    stream.current = null;
    active?.getTracks().forEach(track => track.stop());
    if (video.current) video.current.srcObject = null;
  }

  useEffect(() => {
    const suspend = () => {
      if (!document.hidden) return;
      releaseCamera();
      capturePending.current = false;
      setCapturing(false);
      setStatus('idle');
    };
    document.addEventListener('visibilitychange', suspend);
    return () => {
      document.removeEventListener('visibilitychange', suspend);
      releaseCamera();
    };
  }, []);

  async function start(next: Facing, switching = false) {
    if (!video.current || !navigator.mediaDevices?.getUserMedia) {
      setError('当前浏览器无法打开实时相机，可以用系统相机或相册继续。');
      return;
    }
    setPracticing(false);
    releaseCamera();
    const token = request.current;
    setStatus('starting');
    setError('');
    setFacing(next);
    try {
      const nextStream = await navigator.mediaDevices.getUserMedia({
        video: {facingMode: switching ? {exact: next} : {ideal: next}, width: {ideal: 1920}, height: {ideal: 1080}},
        audio: false,
      });
      if (token !== request.current || !video.current) {
        nextStream.getTracks().forEach(track => track.stop());
        return;
      }
      stream.current = nextStream;
      const track = nextStream.getVideoTracks()[0];
      const side = track?.getSettings().facingMode;
      setMirrored((side ?? next) === 'user');
      if (side === 'user' || side === 'environment') setFacing(side);
      track?.addEventListener('ended', () => {
        if (stream.current !== nextStream) return;
        releaseCamera();
        setStatus('idle');
        setError('相机已断开，可重新开启。');
      }, {once: true});
      video.current.srcObject = nextStream;
      await video.current.play();
      if (request.current === token) setStatus('live');
    } catch (reason) {
      if (token !== request.current) return;
      if (switching && reason instanceof DOMException && ['OverconstrainedError', 'NotFoundError'].includes(reason.name)) {
        await start(next === 'user' ? 'environment' : 'user');
        return;
      }
      releaseCamera();
      setStatus('idle');
      setError(cameraMessage(reason));
    }
  }

  useEffect(() => {
    if (status !== 'live') return;
    const camera = video.current;
    if (!preview.current || !fallback.current || !camera) return;
    const renderer = createGradePreview(preview.current, fallback.current);
    const videoFrames = typeof camera.requestVideoFrameCallback === 'function';
    let lastFrame = -Infinity;
    let lastVideoTime = -1;
    let frame = 0;
    let cpuEdge = 400;
    let interval = 31;
    const draw = (now: number) => {
      if (!settings.current.original && camera.videoWidth && camera.readyState >= 2 && now - lastFrame >= interval && camera.currentTime !== lastVideoTime) {
        const {recipe, adjustment} = settings.current.look;
        const started = performance.now();
        const path = renderer.draw(camera, camera.videoWidth, camera.videoHeight, recipe, adjustment,
          {edge: 720, cpuEdge, video: true});
        const elapsed = performance.now() - started;
        if (path === 'cpu' && elapsed > 19) cpuEdge = Math.max(240, Math.floor(cpuEdge * .82));
        interval = path === 'gpu' && elapsed < 19 ? 31 : 64;
        lastFrame = now;
        lastVideoTime = camera.currentTime;
      }
      frame = schedule();
    };
    const schedule = () => videoFrames ? camera.requestVideoFrameCallback(draw) : requestAnimationFrame(draw);
    frame = schedule();
    return () => {
      if (videoFrames) camera.cancelVideoFrameCallback(frame);
      else cancelAnimationFrame(frame);
      renderer.dispose();
    };
  }, [status]);

  async function takePhoto() {
    const camera = video.current;
    if (!camera?.videoWidth || camera.readyState < 2 || !stream.current || capturePending.current) return;
    capturePending.current = true;
    const capturedGuide=guiding?guide.current:undefined;
    const token = request.current;
    setCapturing(true);
    setError('');
    try {
      const canvas = canvasOf(camera, camera.videoWidth, camera.videoHeight, 3072);
      if (mirrored) {
        const ctx = canvas.getContext('2d')!;
        ctx.translate(canvas.width, 0);
        ctx.scale(-1, 1);
        ctx.drawImage(camera, 0, 0, canvas.width, canvas.height);
      }
      const jpeg = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('照片编码失败')), 'image/jpeg', .95);
      });
      if (request.current !== token) return;
      const captured = new File([jpeg], 'Luma-相机-' + Date.now() + '.jpg', {type: 'image/jpeg'});
      onCapture(captured, original ? {...look, adjustment: {...defaults, strength: 0}} : look, capturedGuide);
    } catch {
      if (token === request.current) setError('这张照片未能保存，请再拍一次。');
    } finally {
      if (token === request.current) {
        capturePending.current = false;
        setCapturing(false);
      }
    }
  }

  const looks = choices.some(item => item.id === initial.recipe.id) ? choices : [initial.recipe, ...choices];
  const samples=copilot?.entries.filter(entry=>entry.boardId.startsWith('default-real-'))??[];
  const sample=samples.find(entry=>entry.id===practiceId)??samples[0];
  const practice=practicing?sample:undefined;
  return <div className="camera-preview">
    <div ref={screen} className="camera-screen" style={{'--camera-ratio': practice?.features.aspect??ratio} as React.CSSProperties}>
      <video ref={video} className={(status==='live'&&original?'camera-original':'camera-input-video')+(mirrored?' camera-mirrored':'')} autoPlay playsInline muted
        aria-hidden={status!=='live'||!original} aria-label="相机原画面" onResize={event=>{
          const {videoWidth,videoHeight}=event.currentTarget;
          if(videoWidth&&videoHeight) setRatio(videoWidth/videoHeight);
        }}/>
      <div className={'camera-filtered'+(mirrored?' camera-mirrored':'')} hidden={status!=='live'||original}>
        <canvas ref={preview} className="preview-canvas" role="img" aria-label="相机实时滤镜预览" hidden/>
        <canvas ref={fallback} className="preview-canvas" role="img" aria-label="相机实时滤镜预览" hidden/>
      </div>
      {practice&&<img className="camera-practice-image" src={practice.preview??practice.thumbnail} alt={practice.name}/>}
      {status!=='live'&&!practice&&<div className="camera-start">
        <Camera size={32}/>
        <p>{status==='starting'?'等待相机连接…':'打开相机，实时查看滤镜效果'}</p>
        <button type="button" className="primary" disabled={status==='starting'} onClick={() => void start(facing)}>开启实时相机</button>
      </div>}
    </div>
    {practice&&<div className="practice-controls">
      <label>练习照片<select value={practice.id} onChange={event=>setPracticeId(event.target.value)}>{samples.map(entry=><option key={entry.id} value={entry.id}>{entry.name}</option>)}</select></label>
      <a href={practice.sourceUrl} target="_blank" rel="noreferrer">实拍来源 · {practice.author}</a>
      {practice.license==='CC BY-SA 4.0'&&<a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noreferrer">CC BY-SA 4.0 · 缩放</a>}
    </div>}
    {error&&<p className="camera-error" role="alert">{error}</p>}
    {status==='live'&&<>
      <div className="camera-adjust">
        <label>滤镜<select value={look.recipe.id} onChange={event => {
          const selected = looks.find(item => item.id===event.target.value);
          if (selected) {setLook(selected.id===initial.recipe.id ? initial : {recipe: selected, adjustment: defaults});setOriginal(false);}
        }}>{looks.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        <label>强度 <output>{look.adjustment.strength}%</output>
          <input type="range" min={0} max={100} value={look.adjustment.strength} disabled={original}
            onChange={event => setLook({...look, adjustment: {...look.adjustment, strength: +event.target.value}})}/>
        </label>
      </div>
      <div className="camera-controls">
        <button type="button" className="secondary" aria-pressed={original} onClick={() => setOriginal(value => !value)}>{original?'看滤镜':'看原图'}</button>
        <button type="button" className="camera-shutter" aria-label="拍照" disabled={capturing} onClick={() => void takePhoto()}><Camera size={25}/></button>
        <button type="button" className="secondary" disabled={capturing} onClick={() => void start(facing==='user'?'environment':'user', true)}><RefreshCw size={15}/>翻转</button>
      </div>
      <p className="camera-caption">拍下的是原图，可在工作台继续调整。相机预览在本机处理。</p>
    </>}
    {status==='idle'&&sample&&<button className="text-btn camera-fallback" type="button" onClick={()=>{setPracticing(!practicing);if(!practicing)setGuiding(true);}}>{practicing?'退出实拍练习':'用真实照片练习构图'}</button>}
    {copilot&&(status==='live'||practice)&&<>
      {status==='live'&&<button className="text-btn camera-fallback" type="button" aria-expanded={guiding} onClick={()=>setGuiding(!guiding)}>{guiding?'收起构图辅助':'打开构图辅助'}</button>}
      {(guiding||practice)&&<CopilotBoundary><Suspense fallback={null}><CameraGuide key={practice?.id??'live'} video={video} screen={screen} active={status==='live'||!!practice} paused={capturing} mirrored={mirrored} practice={practice}
        entries={copilot.entries} themes={copilot.themes} preference={copilot.preference} selection={copilot.selection}
        onSelection={copilot.onSelection} onGuide={updateGuide} onLook={id=>{
          const chosen=looks.find(item=>item.id===id);
          if(chosen){setLook({recipe:chosen,adjustment:defaults});setOriginal(false);}
        }}/></Suspense></CopilotBoundary>}
    </>}
    <button type="button" className="text-btn camera-fallback" onClick={() => fileInput.current?.click()}><ImagePlus size={16}/>系统相机或相册</button>
    <input ref={fileInput} type="file" hidden accept={photoFileTypes} capture="environment" onChange={event=>{
      const file=event.target.files?.[0];
      if (file) onCapture(file);
    }}/>
  </div>;
}
