export const filmStocks = {
  none: {name:'关闭',description:'仅使用当前滤镜和手动调整。'},
  color: {name:'日光负片',description:'柔和的亮部过渡、暖肤和低饱和绿。'},
  cinema: {name:'电影负片',description:'灰蓝暗部与暖色高光，保留夜景灯色。'},
  slide: {name:'透明反转',description:'更扎实的黑位和清透饱和的中间调。'},
  silver: {name:'银盐黑白',description:'用明暗分离主体和背景，保留银灰层次。'},
} as const;
export const paperLooks = {none:'关闭', matte:'哑面纸', pearl:'半光面纸', gloss:'光面纸'} as const;
export const cropRatios = {original:0, '4:5':4/5, '1:1':1, '3:2':3/2, '4:3':4/3, '16:9':16/9, '2.39:1':2.39} as const;
export const outputEdges = [0,3072,2048,1600,1080] as const;

const scalarLimits = {
  denoise:[0,100], exposure:[-1.5,1.5], shadows:[-60,60], highlights:[-60,60], contrast:[-35,35],
  temperature:[-60,60], tint:[-50,50], rotate:[-12,12], stretch:[-20,20],
  x:[0,1], y:[0,1], radius:[8,65], warp:[-40,40], smooth:[0,100], clone:[0,100],
  sampleX:[0,1], sampleY:[0,1], brightness:[-1,1], localTemp:[-60,60], localSat:[-50,50],
  density:[0,100], saturation:[-50,50], grain:[0,100], halation:[0,100], sharpen:[0,100],
} as const;

type Scalars = {[K in keyof typeof scalarLimits]: number};
export type Darkroom = Scalars & {
  stock:keyof typeof filmStocks;
  paper:keyof typeof paperLooks;
  ratio:keyof typeof cropRatios;
  edge:(typeof outputEdges)[number];
};

export const neutralDarkroom: Darkroom = {
  denoise:0, exposure:0, shadows:0, highlights:0, contrast:0, temperature:0, tint:0,
  rotate:0, stretch:0, x:.5, y:.5, radius:32, warp:0, smooth:0, clone:0, sampleX:.68, sampleY:.5,
  brightness:0, localTemp:0, localSat:0, density:70, saturation:0, grain:0, halation:0, sharpen:0,
  stock:'none', paper:'none', ratio:'original', edge:0,
};

export const sampleDarkroom: Partial<Darkroom> = {
  stock:'color',paper:'matte',grain:34,halation:38,density:72,highlights:-17,shadows:12,
};
const own = <T extends object>(dictionary:T,key:unknown): key is keyof T=>typeof key==='string'&&Object.hasOwn(dictionary,key);

export function readDarkroom(value:unknown):Darkroom|undefined {
  if(!value||typeof value!=='object')return;
  const raw=value as Record<string,unknown>;
  const settings={...neutralDarkroom};
  for(const key of Object.keys(scalarLimits) as (keyof Scalars)[]){
    const n=raw[key], [min,max]=scalarLimits[key];
    if(typeof n==='number'&&Number.isFinite(n))settings[key]=Math.min(max,Math.max(min,n));
  }
  if(own(filmStocks,raw.stock))settings.stock=raw.stock;
  if(own(paperLooks,raw.paper))settings.paper=raw.paper;
  if(own(cropRatios,raw.ratio))settings.ratio=raw.ratio;
  if(outputEdges.includes(raw.edge as Darkroom['edge']))settings.edge=raw.edge as Darkroom['edge'];
  return settings;
}

export const hasLocal = (s:Darkroom)=>!!(s.brightness||s.localTemp||s.localSat);
export const hasRetouch = (s:Darkroom)=>!!(s.warp||s.smooth||s.clone);
export function darkroomActive(s:Darkroom|undefined):s is Darkroom {
  return !!s && (hasLocal(s)||hasRetouch(s)||s.stock!=='none'||s.paper!=='none'||s.ratio!=='original'
    ||!!(s.edge||s.denoise||s.exposure||s.shadows||s.highlights||s.contrast||s.temperature||s.tint
      ||s.rotate||s.stretch||s.saturation||s.grain||s.halation||s.sharpen));
}

export function darkroomFrame(width:number,height:number,s:Darkroom,previewEdge=Infinity) {
  const ratio=cropRatios[s.ratio];
  const cropWidth=ratio?Math.min(width,height*ratio):width;
  const cropHeight=ratio?Math.min(height,width/ratio):height;
  const finalScale=Math.min(1,(s.edge||Infinity)/Math.max(cropWidth,cropHeight));
  const renderScale=Math.min(finalScale,previewEdge/Math.max(cropWidth,cropHeight));
  return {cropWidth,cropHeight,width:Math.max(1,Math.round(cropWidth*renderScale)),height:Math.max(1,Math.round(cropHeight*renderScale))};
}
