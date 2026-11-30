export const analysisSchema = 1;
export const localModel = 'saliency-grid-v1';
export const cloudModel = 'gpt-5.6-sol';
export const cloudLimit = 300_000;

export type CropBox = {x: number; y: number; w: number; h: number};
export type FramePixels = {width: number; height: number; data: Uint8ClampedArray};
export type CloudNotes = {
  scene: string;
  subject: string;
  lighting: string;
  style: string;
  composition: string;
  tags: string[];
  preferred: string[];
};
export type PhotoFeatures = {
  aspect: number;
  composition: {
    focus: CropBox; confidence: number; horizontal: number; symmetry: number;
    space: [number,number,number,number]; tags: string[];
  };
  color: {palette: string[]; histogram: number[]; mean: number; contrast: number; warmth: number; saturation: number};
  style: string[];
  semantic: string[];
  sceneSignature: number[];
};
const clamp = (x: number, lo=0, hi=1) => Math.max(lo, Math.min(hi,x));
const bins = 8;

function weightedQuantile(values: Float32Array, proportion: number) {
  let threshold = values.reduce((sum,n)=>sum+n,0) * proportion;
  return values.findIndex(n=>(threshold-=n)<=0);
}

export function analyzePixels({width,height,data}: FramePixels): PhotoFeatures {
  const count=width*height;
  if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||width>320||height>320||data.length!==count*4) {
    throw new Error('无效的分析尺寸。');
  }
  const luminance=new Float32Array(count);
  const histogram=new Array<number>(12).fill(0);
  const palette=new Uint32Array(512);
  const signature=new Float32Array(bins*bins);
  const samples=new Uint32Array(bins*bins);
  let total=0, squares=0, temperature=0, saturation=0, green=0, cool=0, bright=0;
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const i=y*width+x, p=i*4, r=data[p],g=data[p+1],b=data[p+2];
    const l=luminance[i]=(.2126*r+.7152*g+.0722*b)/255;
    total+=l;squares+=l*l;temperature+=(r-b)/255;
    saturation+=(Math.max(r,g,b)-Math.min(r,g,b))/255;
    if(g>r+7&&g>b+9)green++;
    if(b>r+13&&l>.26&&y<height*.55)cool++;
    if(l>.78)bright++;
    histogram[Math.min(11,Math.floor(l*12))]++;
    palette[(r>>5)*64+(g>>5)*8+(b>>5)]++;
    const cell=Math.floor(y*bins/height)*bins+Math.floor(x*bins/width);
    signature[cell]+=l;samples[cell]++;
  }
  const rows=new Float32Array(height), columns=new Float32Array(width);
  const rowEdges=new Float32Array(height);
  let edges=0, horizontalEdges=0, mirroredGap=0, weightedX=0, weightedY=0;
  for(let y=1;y<height;y++)for(let x=1;x<width;x++){
    const i=y*width+x;
    const dx=Math.abs(luminance[i]-luminance[i-1]);
    const dy=Math.abs(luminance[i]-luminance[i-width]);
    const intensity=Math.max(0,dx+dy-.055);
    const center=1-.45*Math.hypot(x/width-.5,y/height-.5);
    const weight=intensity*intensity*center;
    rows[y]+=weight;columns[x]+=weight;rowEdges[y]+=dy;
    edges+=weight;horizontalEdges+=dy;
    weightedX+=x/width*weight;weightedY+=y/height*weight;
    mirroredGap+=Math.abs(luminance[i]-luminance[y*width+(width-1-x)]);
  }
  const mass=edges>1e-5;
  const x=mass?weightedX/edges:.5, y=mass?weightedY/edges:.5;
  const left=mass?clamp(weightedQuantile(columns,.15)/width):.2;
  const top=mass?clamp(weightedQuantile(rows,.15)/height):.2;
  const right=mass?clamp((weightedQuantile(columns,.85)+1)/width):.8;
  const bottom=mass?clamp((weightedQuantile(rows,.85)+1)/height):.8;
  const confidence=clamp(edges/count*56)*(1-.6*Math.max(right-left,bottom-top));
  const symmetry=clamp(1-mirroredGap/count*4);
  const strongest=rowEdges.reduce((best,n,i)=>n>rowEdges[best]?i:best,0);
  const horizontal=horizontalEdges>0&&strongest/height>.18&&strongest/height<.82&&rowEdges[strongest]>horizontalEdges/height*2.8
    ? strongest/height : -1;
  const mean=total/count, contrast=Math.sqrt(Math.max(0,squares/count-mean*mean)), warmth=temperature/count;
  const colorPalette=Array.from(palette.keys()).sort((a,b)=>palette[b]-palette[a]).slice(0,5)
    .filter(key=>palette[key]>0).map(key=>'#'+[key>>6,(key>>3)&7,key&7].map(n=>(n*32+16).toString(16).padStart(2,'0')).join(''));
  const space:[number,number,number,number]=[left,1-right,top,1-bottom];
  const tags=[Math.abs(x-.5)<.12?'居中重心':'偏侧重心', y>.60?'重心偏下':y<.40?'重心偏上':'重心平稳'];
  if(symmetry>.64)tags.push('近似对称');
  if(horizontal>=0)tags.push('横向线条');
  if(Math.max(...space)>.26)tags.push('留白明显');
  const style=[mean<.36?'低调':mean>.64?'高调':'平衡亮度', contrast>.24?'强明暗':contrast<.15?'柔光层次':'中等反差',
    warmth>.05?'暖色':warmth<-.048?'冷色':'中性'];
  // These are visual cues. Object and scene names are added only by an opt-in provider analysis.
  const semantic=[green/count>.15?'绿色区域':'',cool/count>.15?'上部冷色':'',bright/count>.18?'大面积亮部':''].filter(Boolean);
  return {aspect:width/height,composition:{focus:{x:left,y:top,w:right-left,h:bottom-top},confidence,horizontal,symmetry,space,tags},
    color:{palette:colorPalette,histogram:histogram.map(n=>n/count),mean,contrast,warmth,saturation:saturation/count},
    style,semantic,sceneSignature:Array.from(signature,(n,i)=>n/Math.max(1,samples[i]))};
}

export function sceneChange(a: PhotoFeatures,b: PhotoFeatures) {
  return a.sceneSignature.reduce((sum,n,i)=>sum+Math.abs(n-b.sceneSignature[i]),0)/a.sceneSignature.length;
}

export function parseCloudNotes(value: unknown): CloudNotes | null {
  if(!value||typeof value!=='object')return null;
  const raw=value as Record<string,unknown>;
  const fields=['scene','subject','lighting','style','composition'] as const;
  if(!fields.every(name=>typeof raw[name]==='string'&&raw[name].trim().length>0))return null;
  const words=(rows:unknown,limit:number)=>Array.isArray(rows)?[...new Set(rows.filter((x):x is string=>typeof x==='string').map(x=>x.trim().slice(0,36)).filter(Boolean))].slice(0,limit):[];
  return {...Object.fromEntries(fields.map(name=>[name,(raw[name] as string).trim().slice(0,155)])),
    tags:words(raw.tags,8),preferred:words(raw.preferred,3)} as CloudNotes;
}
