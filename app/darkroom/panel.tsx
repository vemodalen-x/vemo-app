'use client';

import {useEffect,useRef,useState,type MouseEvent} from 'react';
import {Aperture,Check,Download,Film,RotateCcw} from 'lucide-react';
import {cropRatios,darkroomActive,darkroomFrame,filmStocks,hasLocal,hasRetouch,neutralDarkroom,outputEdges,paperLooks,sampleDarkroom,type Darkroom} from '../../domain/darkroom';
import {drawDarkroomFrame} from './render';

const steps = [
  ['noise','去噪','先清理细碎噪点，保留高反差边缘。'],
  ['light','整体亮度','先整理曝光、亮部和暗部，再进入胶片调色。'],
  ['balance','白平衡','用色温调整冷暖，用色偏抵消偏绿或偏洋红。'],
  ['retouch','画面元素','先裁切与拉正，再选中小范围，做局部修整。'],
  ['local','局部调整','点选画面区域，只调整附近的亮度和颜色。'],
  ['film','整体色彩','在当前滤镜上叠加胶片特性、相纸与质感。'],
  ['size','尺寸调整','按长边限制导出尺寸，保留裁切后的比例。'],
  ['sharp','输出锐化','尺寸处理后再锐化。细节越少的画面，越应该从低强度试起。'],
  ['save','保存','下载完整处理后的 JPG，或导出可复用的全局色彩 LUT。'],
] as const;

type Step = (typeof steps)[number][0];
type NumberField = {[K in keyof Darkroom]:Darkroom[K] extends number?K:never}[keyof Darkroom];
type SliderRule = [NumberField,string,number,number,number?,string?];
const fields:Partial<Record<Step,SliderRule[]>>={
  noise:[['denoise','去噪强度',0,100,1,'%']],
  light:[['exposure','场景曝光',-1.5,1.5,.05,' EV'],['shadows','暗部',-60,60],['highlights','亮部',-60,60],['contrast','场景对比',-35,35]],
  balance:[['temperature','场景色温',-60,60],['tint','绿 ↔ 洋红',-50,50]],
  retouch:[['rotate','水平校正',-12,12,.1,'°'],['stretch','横向校正',-20,20,1,'%'],['warp','液化 · 收缩 / 膨胀',-40,40],['clone','取样填充 / 瑕疵去除',0,100,1,'%'],['smooth','局部磨皮',0,100,1,'%']],
  local:[['brightness','局部曝光',-1,1,.05,' EV'],['localTemp','局部色温',-60,60],['localSat','局部饱和度',-50,50]],
  film:[['density','胶片强度',0,100,1,'%'],['saturation','全局饱和度',-50,50],['grain','胶片颗粒',0,100,1,'%'],['halation','高光光晕',0,100,1,'%']],
  sharp:[['sharpen','输出锐化',0,100,1,'%']],
};

function enabled(step:Step,s:Darkroom){
  switch(step){
    case 'noise':return !!s.denoise;
    case 'light':return !!(s.exposure||s.shadows||s.highlights||s.contrast);
    case 'balance':return !!(s.temperature||s.tint);
    case 'retouch':return !!(s.rotate||s.stretch||s.ratio!=='original'||hasRetouch(s));
    case 'local':return hasLocal(s);
    case 'film':return s.stock!=='none'||s.paper!=='none'||!!(s.saturation||s.grain||s.halation);
    case 'size':return !!s.edge;
    case 'sharp':return !!s.sharpen;
    default:return false;
  }
}

function Range({rule,value,change}: {rule:SliderRule;value:number;change:(n:number)=>void}){
  const [,title,min,max,step=1,unit='']=rule;
  return <label className="darkroom-range"><span>{title}<output>{value}{unit}</output></span>
    <input aria-label={title} type="range" min={min} max={max} step={step} value={value} onChange={e=>change(Number(e.target.value))}/>
  </label>;
}

function RegionPicker({source,s,onChange,retouch}:{source:HTMLCanvasElement;s:Darkroom;onChange:(patch:Partial<Darkroom>,group?:string)=>void;retouch:boolean}){
  const canvas=useRef<HTMLCanvasElement>(null);
  const [sample,setSample]=useState(false);
  const [coordinates,setCoordinates]=useState(false);
  const {rotate,ratio,stretch}=s;
  useEffect(()=>{
    if(canvas.current)drawDarkroomFrame(source,source.width,source.height,canvas.current,{...neutralDarkroom,rotate,ratio,stretch},260);
  },[source,rotate,ratio,stretch]);
  const frame=darkroomFrame(source.width,source.height,s,260);
  const short=Math.min(frame.width,frame.height);
  const drawSample=retouch&&(sample||s.clone>0);
  const place=(event:MouseEvent<HTMLButtonElement>)=>{
    if(event.detail===0){setCoordinates(true);return;}
    const rect=event.currentTarget.getBoundingClientRect();
    const x=Math.max(0,Math.min(1,(event.clientX-rect.left)/rect.width));
    const y=Math.max(0,Math.min(1,(event.clientY-rect.top)/rect.height));
    onChange(sample?{sampleX:x,sampleY:y}:{x,y});
    if(sample)setSample(false);
  };
  return <div className="darkroom-picker">
    <div className="darkroom-picker-controls">
      <button type="button" className="secondary" aria-pressed={!sample} onClick={()=>setSample(false)}>调整区</button>
      {retouch&&<button type="button" className="secondary" aria-pressed={sample} onClick={()=>setSample(true)}>取样点</button>}
    </div>
    <button className="darkroom-map" type="button" aria-label={sample?'在预览上选择取样点':'在预览上选择调整区域'} onClick={place}
      style={{aspectRatio:frame.width/frame.height,width:frame.width}}>
      <canvas ref={canvas} aria-hidden="true"/>
      <i className="darkroom-zone" style={{left:s.x*100+'%',top:s.y*100+'%',width:short/frame.width*s.radius+'%',height:short/frame.height*s.radius+'%'}}/>
      {drawSample&&<i className="darkroom-sample-marker" style={{left:s.sampleX*100+'%',top:s.sampleY*100+'%'}}/>}
    </button>
    <Range rule={['radius','调整区大小',8,65,1,'%']} value={s.radius} change={radius=>onChange({radius},'radius')}/>
    <details open={coordinates} onToggle={e=>setCoordinates(e.currentTarget.open)}>
      <summary>精确定位</summary>
      <Range rule={['x',sample?'取样横向位置':'调整区横向位置',0,100,1,'%']} value={Math.round((sample?s.sampleX:s.x)*100)} change={n=>onChange(sample?{sampleX:n/100}:{x:n/100},sample?'sampleX':'x')}/>
      <Range rule={['y',sample?'取样纵向位置':'调整区纵向位置',0,100,1,'%']} value={Math.round((sample?s.sampleY:s.y)*100)} change={n=>onChange(sample?{sampleY:n/100}:{y:n/100},sample?'sampleY':'y')}/>
    </details>
  </div>;
}

export default function DarkroomPanel({value,source,onChange,onReset,onExport,onCube,onProjects,onAI,exporting,lookName}:{
  value:Darkroom;source?:HTMLCanvasElement;onChange:(patch:Partial<Darkroom>,group?:string)=>void;
  onReset:()=>void;onExport:()=>void;onCube:()=>void;onProjects:()=>void;onAI:()=>void;exporting:boolean;lookName:string;
}){
  const [step,setStep]=useState<Step>('film');
  const selected=steps.find(row=>row[0]===step)??steps[5];
  const frame=source&&darkroomFrame(source.width,source.height,value);
  return <div className="darkroom-panel" aria-label="胶片暗房调整链路">
    <div className="darkroom-intro"><div><h3><Aperture size={18}/>胶片暗房</h3><p>以当前滤镜「{lookName}」为底，按顺序处理照片。</p></div>
      <button type="button" className="secondary" onClick={()=>{onChange(sampleDarkroom);setStep('film');}}>试用胶片效果</button></div>
    <ol className="darkroom-steps" aria-label="处理顺序">{steps.map(([id,title],i)=><li key={id}>
      <button type="button" aria-current={step===id?'step':undefined} aria-pressed={step===id} aria-label={title+(enabled(id,value)?'，已调整':'')} onClick={()=>setStep(id)}>
        <span>{i+1}</span>{title}{enabled(id,value)&&<Check size={13} aria-hidden="true"/>}
      </button>
    </li>)}</ol>
    <section className="darkroom-section" aria-label={selected[1]}>
      <header><h4>{selected[1]}</h4><p>{selected[2]}</p></header>
      {step==='retouch'&&<label className="darkroom-select">裁切比例<select value={value.ratio} onChange={e=>onChange({ratio:e.target.value as Darkroom['ratio']})}>
        {Object.keys(cropRatios).map(item=><option key={item} value={item}>{item==='original'?'原始比例':item}</option>)}
      </select></label>}
      {step==='film'&&<>
        <div className="darkroom-film-options" aria-label="胶片类型">{Object.entries(filmStocks).map(([id,film])=><button type="button" key={id} aria-pressed={value.stock===id} onClick={()=>onChange({stock:id as Darkroom['stock']})}>{film.name}</button>)}</div>
        <p className="darkroom-stock-note" aria-live="polite">{filmStocks[value.stock].description}</p>
        <label className="darkroom-select">相纸<select value={value.paper} onChange={e=>onChange({paper:e.target.value as Darkroom['paper']})}>
          {Object.entries(paperLooks).map(([id,name])=><option key={id} value={id}>{name}</option>)}
        </select></label>
      </>}
      {(step==='retouch'||step==='local')&&source&&<RegionPicker key={step} source={source} s={value} onChange={onChange} retouch={step==='retouch'}/>}
      {fields[step]?.map(rule=><Range key={rule[0]} rule={rule} value={value[rule[0]]} change={n=>onChange({[rule[0]]:n},rule[0])}/>)}
      {step==='retouch'&&<p>取样填充适合去除小瑕疵。先点「调整区」选要覆盖的位置，再点「取样点」选附近纹理。</p>}
      {step==='size'&&<label className="darkroom-select">最长边<select value={value.edge} onChange={e=>onChange({edge:Number(e.target.value) as Darkroom['edge']})}>
        {outputEdges.map(edge=><option key={edge} value={edge}>{edge?edge+' px':'跟随工作台原图'}</option>)}
      </select></label>}
      {step==='save'&&<div className="darkroom-actions">
        <button type="button" className="primary" disabled={!source||exporting} onClick={onExport}><Download size={17}/>{exporting?'正在渲染…':'导出完整 JPG'}</button>
        <button type="button" className="secondary" onClick={onCube}><Film size={16}/>导出全局色彩 LUT</button>
        <button type="button" className="secondary" onClick={onAI} disabled={!source}>对比本地与 AI 成片</button>
        <button type="button" className="secondary" onClick={onProjects}>打开本机项目</button>
        <p>LUT 包含全局明暗、白平衡、胶片和相纸。颗粒、光晕、局部修整和裁切随 JPG 保存。</p>
      </div>}
    </section>
    <footer><span>{frame?frame.width+' × '+frame.height+' px':'上传照片以编辑'}</span>
      <button type="button" className="text-btn" disabled={!darkroomActive(value)} onClick={onReset}><RotateCcw size={15}/>重置暗房</button>
    </footer>
  </div>;
}
