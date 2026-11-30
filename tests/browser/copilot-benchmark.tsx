'use client';
import {useEffect,useRef,useState} from 'react';
import {CameraPreview} from '@/app/camera-preview';
import {baseRecipes,defaults} from '@/app/film';
import refs from '@/app/copilot/default-index.json';
import {buildThemes,type ReferenceEntry} from '@/app/copilot/recommend';
const reference=refs as ReferenceEntry[];
const p95=(values:number[])=>values.length?[...values].sort((a,b)=>a-b)[Math.ceil(values.length*.95)-1]:null;
type HeapSample=(Performance & {memory?:{usedJSHeapSize:number}});

export default function Bench(){
  const container=useRef<HTMLDivElement>(null);
  const [ready,setReady]=useState(false);
  const [report,setReport]=useState('等待相机测试');
  const [captureStatus,setCaptureStatus]=useState('');
  useEffect(()=>{
    const original=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    let interval:ReturnType<typeof setInterval>|undefined;
    navigator.mediaDevices.getUserMedia=async()=>{
      const source=document.createElement('canvas');source.width=960;source.height=540;
      const ctx=source.getContext('2d')!;
      let frame=0;
      const stream=source.captureStream(30);
      const image=new Image();image.src='/alpine-source.jpg';
      const paint=()=>{
        ctx.fillStyle='#54919a';ctx.fillRect(0,0,960,540);
        if(image.complete&&image.naturalWidth){
          ctx.filter=Math.floor(frame/900)%2?'brightness(.76) hue-rotate(17deg)':'none';
          ctx.drawImage(image,-8+Math.sin(frame/35)*3,-5,976,550);
          ctx.filter='none';
        }
        ctx.fillStyle='#ffd37c';ctx.fillRect(300+(frame%90),398,90,22);frame++;
      };
      paint();interval=setInterval(paint,33);
      return stream;
    };
    setReady(true);
    return()=>{navigator.mediaDevices.getUserMedia=original;clearInterval(interval);};
  },[]);
  function benchmark(){
    if(!container.current)return;
    const stage=container.current;
    const toggle=Array.from(stage.querySelectorAll('button')).find(button=>button.textContent==='打开构图辅助');
    const video=stage.querySelector('video');
    if(!toggle||!video?.srcObject){setReport('请先开启实时相机');return;}
    setReport('运行中，先采样 20 秒预览基线…');
    let paints=0,long=0,last=performance.now();
    const baseline:number[]=[], assisted:number[]=[], main:number[]=[], heap:number[]=[];
    const oldPut=CanvasRenderingContext2D.prototype.putImageData;
    const oldDraw=WebGL2RenderingContext.prototype.drawArrays;
    const count=(canvas:HTMLCanvasElement)=>{if(canvas.closest('.camera-filtered'))paints++;};
    CanvasRenderingContext2D.prototype.putImageData=new Proxy(oldPut,{apply(target,context,args){count(context.canvas);return Reflect.apply(target,context,args);}});
    WebGL2RenderingContext.prototype.drawArrays=function(...args:Parameters<typeof oldDraw>){if(this.canvas instanceof HTMLCanvasElement)count(this.canvas);return Reflect.apply(oldDraw,this,args);};
    const observer=new PerformanceObserver(list=>{long+=list.getEntries().length;});
    try{observer.observe({entryTypes:['longtask']});}catch{}
    const start=last;
    let enabled=false;
    const timer=setInterval(()=>{
      const now=performance.now(),elapsed=(now-start)/1000;
      const fps=paints*1000/Math.max(1,now-last);paints=0;last=now;
      const elapsedAI=elapsed-20;
      if(!enabled&&elapsed>=20){toggle.click();enabled=true;long=0;}
      if(enabled){
        if(elapsedAI>3)assisted.push(fps);
        const value=(performance as HeapSample).memory?.usedJSHeapSize;
        if(value)heap.push(value/1048576);
        if(Math.floor(elapsedAI)%4===0){
          const input=stage.querySelector<HTMLInputElement>('.camera-adjust input');
          const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')?.set;
          if(input&&setter){
            const time=performance.now();
            setter.call(input,String(45+Math.floor(elapsedAI)%40));input.dispatchEvent(new Event('input',{bubbles:true}));
            requestAnimationFrame(()=>main.push(performance.now()-time));
          }
        }
      }else baseline.push(fps);
      const average=(a:number[])=>a.length?a.reduce((sum,n)=>sum+n,0)/a.length:0;
      if(Math.floor(elapsed)%6===0||elapsedAI>=900)setReport(JSON.stringify({phase:elapsedAI>=900?'完成':enabled?'15 分钟 Copilot 稳定性测量':'基线',
        baselineSeconds:Math.min(20,+elapsed.toFixed(1)),assistedSeconds:Math.max(0,+elapsedAI.toFixed(1)),
        baselinePreviewFps:+average(baseline.slice(2)).toFixed(2),assistedPreviewFps:+average(assisted).toFixed(2),
        mainNextFrameP95:main.length?+(p95(main)??0).toFixed(2):null,interactionSamples:main.length,longTasks:long,
        heapMeanStartMB:heap.length?+average(heap.slice(10,130)).toFixed(2):null,
        heapMeanRecentMB:heap.length?+average(heap.slice(-120)).toFixed(2):null,
        heapPeakMB:heap.length?+Math.max(...heap).toFixed(2):null,
        visible:!document.hidden,recommendations:stage.querySelectorAll('.camera-copilot .copilot-plan-list button').length},null,2));
      if(elapsedAI>=900){clearInterval(timer);observer.disconnect();CanvasRenderingContext2D.prototype.putImageData=oldPut;WebGL2RenderingContext.prototype.drawArrays=oldDraw;}
    },1000);
  }
  return <main><p>工程验收 · 刻意使用模拟视频源 · 20 秒基线 + 15 分钟 Copilot</p><button onClick={benchmark}>开始 15 分钟测量</button>
    <pre aria-label="测量记录">{report}</pre><p>{captureStatus}</p><div ref={container}>{ready&&<CameraPreview initial={{recipe:baseRecipes[0],adjustment:defaults}} choices={baseRecipes}
      copilot={{entries:reference,themes:buildThemes(reference),preference:{},selection:{strategy:'balanced'},onSelection:()=>{}}}
      onCapture={file=>setCaptureStatus('相机测试 JPEG · '+file.size+' 字节')}/>}</div></main>;
}
