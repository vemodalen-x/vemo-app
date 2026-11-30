import {recipes} from '../film';
import type {CloudNotes,CropBox,PhotoFeatures} from './features';

export type Strategy='personal'|'balanced'|'explore';
export type ReferenceEntry={id:string;hash:string;name:string;thumbnail:string;preview?:string;boardId:string;boardName:string;sourceUrl?:string;features:PhotoFeatures;cloud?:CloudNotes};
export type Theme={id:string;name:string;kind:'光色'|'构图'|'题材';members:string[]};
export type ThemeEdit={name?:string;include?:string[];exclude?:string[]};
export type Preference=Record<string,number>;
export type Plan={id:string;kind:string;ratio:string;aspect:number;box:CropBox;retention:number;fit:number;advice:string;lookId:string;filterReason:string;reference?:ReferenceEntry};
const clip=(n:number,lo=0,hi=1)=>Math.min(hi,Math.max(lo,n));
const tagsDistance=(a:string[],b:string[])=>{
  const unique=new Set([...a,...b]);
  return unique.size?1-a.filter(token=>b.includes(token)).length/unique.size:.5;
};
const dims=(box:CropBox)=>[box.x+box.w/2,box.y+box.h/2,box.w,box.h];
const meanDifference=(a:number[],b:number[])=>a.reduce((sum,n,i)=>sum+Math.abs(n-b[i]),0)/Math.max(1,a.length);
const named=(tags:string[])=>tags.filter(x=>x!=='中性'&&x!=='平衡亮度'&&x!=='中等反差');

function colorDistance(a:PhotoFeatures,b:PhotoFeatures){
  const x=a.color,y=b.color;
  return .35*clip(Math.abs(x.warmth-y.warmth)*3)+.23*Math.abs(x.mean-y.mean)
    +.20*clip(Math.abs(x.contrast-y.contrast)*3)+.12*clip(Math.abs(x.saturation-y.saturation)*3)
    +.10*meanDifference(x.histogram,y.histogram)*6;
}
function compositionDistance(a:PhotoFeatures,b:PhotoFeatures){
  return .58*meanDifference(dims(a.composition.focus),dims(b.composition.focus))*2
    +.21*Math.abs(a.composition.symmetry-b.composition.symmetry)+.21*tagsDistance(a.composition.tags,b.composition.tags);
}

export function buildThemes(entries:ReferenceEntry[],edits:Record<string,ThemeEdit>={}){
  const unique=[...new Map(entries.map(entry=>[entry.hash,entry])).values()].sort((a,b)=>a.hash.localeCompare(b.hash));
  const groups:Theme[]=[];
  for(const kind of ['光色','构图','题材'] as const){
    const seeds:{photo:ReferenceEntry;theme:Theme}[]=[];
    for(const photo of unique){
      if(kind==='题材'&&!photo.cloud)continue;
      const distance=kind==='光色'?colorDistance:compositionDistance;
      const nearest=seeds.reduce<{item:typeof seeds[number];distance:number}|null>((best,item)=>{
        const separation=kind==='题材'?tagsDistance(photo.cloud?.tags??[],item.photo.cloud?.tags??[])
          :distance(photo.features,item.photo.features);
        return !best||separation<best.distance?{item,distance:separation}:best;
      },null);
      if(nearest&&nearest.distance<(kind==='光色'?.16:kind==='构图'?.26:.72))nearest.item.theme.members.push(photo.id);
      else {
        const title=kind==='光色'?[...named(photo.features.style),...photo.cloud?.tags??[]].slice(0,2).join(' · ')
          :kind==='构图'?photo.features.composition.tags.filter(tag=>tag!=='重心平稳').slice(0,2).join(' · ')
          :photo.cloud?.tags.slice(0,2).join(' · ')||photo.cloud?.subject.slice(0,28);
        const theme:Theme={id:(kind==='光色'?'light:':kind==='构图'?'frame:':'subject:')+photo.hash.slice(0,24),kind,name:title||'自然光影',members:[photo.id]};
        seeds.push({photo,theme});groups.push(theme);
      }
    }
  }
  const ids=new Set(entries.map(photo=>photo.id));
  return groups.map(theme=>{
    const edit=edits[theme.id];
    return {...theme,name:edit?.name||theme.name,members:[...new Set([...theme.members,...edit?.include??[]])]
      .filter(id=>ids.has(id)&&!edit?.exclude?.includes(id))};
  }).filter(theme=>theme.members.length);
}

function bonus(preference:Preference,key:string){return clip(Math.log1p(preference[key]??0)/4,0,.6);}

export function rankReferences(source:PhotoFeatures,entries:ReferenceEntry[],strategy:Strategy,preference:Preference,thermal?:CloudNotes){
  const preferenceWeight=strategy==='personal'?.32:strategy==='balanced'?.14:0;
  return entries.map(entry=>{
    const a=entry.features;
    const semantic=thermal&&entry.cloud?tagsDistance([...thermal.tags,thermal.scene],[...entry.cloud.tags,entry.cloud.scene])*.22:0;
    const relevance=1-.37*compositionDistance(source,a)-.32*colorDistance(source,a)
      -.12*tagsDistance(source.style,a.style)-.07*tagsDistance(source.semantic,a.semantic)-semantic;
    const taste=bonus(preference,'reference:'+entry.id)+.25*a.style.reduce((sum,tag)=>sum+bonus(preference,'style:'+tag),0);
    const distance=colorDistance(source,a);
    return {entry,score:relevance+preferenceWeight*taste+(strategy==='explore'?.17*clip((distance-.07)*3,0,1):0)};
  }).sort((a,b)=>b.score-a.score||a.entry.id.localeCompare(b.entry.id));
}

function visibleFocus(box:CropBox,focus:CropBox){
  const w=Math.max(0,Math.min(box.x+box.w,focus.x+focus.w)-Math.max(box.x,focus.x));
  const h=Math.max(0,Math.min(box.y+box.h,focus.y+focus.h)-Math.max(box.y,focus.y));
  return clip(w*h/Math.max(.0001,focus.w*focus.h));
}

export function validCrop(box:CropBox){
  return [box.x,box.y,box.w,box.h].every(Number.isFinite)&&box.x>=0&&box.y>=0&&box.w>0&&box.h>0&&box.x+box.w<=1.00001&&box.y+box.h<=1.00001;
}

function placeCrop(source:PhotoFeatures,aspect:number,anchor:[number,number]):CropBox{
  const fit=aspect/source.aspect;
  const w=Math.min(1,fit),h=Math.min(1,1/fit);
  const [cx,cy]=dims(source.composition.focus);
  const {focus,confidence}=source.composition;
  const position=(center:number,origin:number,size:number,extent:number,at:number)=>{
    const low=Math.max(0,origin+extent-size),high=Math.min(1-size,origin);
    return confidence>.13&&low<=high?clip(center-at*size,low,high):clip(center-at*size,0,1-size);
  };
  return {x:position(cx,focus.x,w,focus.w,anchor[0]),y:position(cy,focus.y,h,focus.h,anchor[1]),w,h};
}

function tone(source:PhotoFeatures,ref:ReferenceEntry|undefined,preference:Preference,strategy:Strategy){
  const c=source.color,r=ref?.features.color??c;
  const preferred=c.mean<.36?'blue-afterglow':r.mean>.64?'ivory-day':r.warmth>.05?'amber-grain':source.semantic.includes('绿色区域')?'leaflight':'noon-in-color';
  const pool=[preferred,'neutral','nordic','warm','mono',c.mean<.40?'neon-diary':'cream-editorial'];
  const variants=pool.map((id,i)=>({id,score:.78-i*.09+(strategy==='explore'&&i===3?.30:0)
    +(strategy==='personal'?.38:.17)*bonus(preference,'look:'+id)})).sort((a,b)=>b.score-a.score);
  const chosen=variants.find(x=>recipes.some(recipe=>recipe.id===x.id))?.id??'neutral';
  return {lookId:chosen,filterReason:c.mean<.36?'保住暗部质感和点光源层次':r.warmth>.05?'沿用参考的暖亮部，克制整体偏黄':r.mean>.64?'保持明亮中间调和柔和过渡':'保留中性色和原有明暗关系'};
}

export function recommendPlans(source:PhotoFeatures,entries:ReferenceEntry[],strategy:Strategy,preference:Preference,cloud?:CloudNotes):Plan[]{
  const references=rankReferences(source,entries,strategy,preference,cloud).map(item=>item.entry);
  const original=source.aspect;
  const [cx,cy]=dims(source.composition.focus);
  const align:[number,number]=[cx<.5?1/3:2/3,cy<.5?1/3:2/3];
  const widest=original>=1?[[16/9,'16:9'],[3/2,'3:2'],[4/3,'4:3'],[1,'1:1']] as const
    :[[4/5,'4:5'],[3/4,'3:4'],[2/3,'2:3'],[1,'1:1']] as const;
  const candidates=[{id:'context',kind:'环境叙事',ratio:'原始比例',aspect:original,anchor:[.5,.5] as [number,number],advice:'保留环境关系，观察画面四边是否有抢眼的杂物。'},
    ...widest.map(([aspect,ratio],index)=>({id:'frame-'+ratio,kind:index%2===0?'三分重心':'方向留白',ratio,aspect,anchor:index%2===0?align:[1-align[0],.5] as [number,number],
      advice:index%2===0?'把视觉重心移近一条三分线，检查主体边缘。':'沿主体的视线或运动方向多留一点空间。'})),
    ...[.90,1.10,.79,1.23].map((scale,i)=>({id:'gentle-'+i,kind:i%2===0?'边缘减法':'保留边缘',ratio:'自定义',aspect:original*scale,
      anchor:i%2===0?align:[.5,.5] as [number,number],advice:'稍微收紧一个方向，在取景框边缘留出安全余量。'}))];
  const filtered=candidates.flatMap(candidate=>{
    const box=placeCrop(source,candidate.aspect,candidate.anchor);
    const retention=visibleFocus(box,source.composition.focus);
    if(!validCrop(box)||retention<(source.composition.confidence>.23?.94:.82))return [];
    const fit=.47*retention+.14*(box.w*box.h)+.15*(candidate.id.startsWith('frame')?1:.4)
      +.1*(source.composition.symmetry>.65&&candidate.id==='context'?1:.6)
      +(strategy==='personal'?.13:.05)*bonus(preference,'crop:'+candidate.kind);
    return [{...candidate,box,retention,fit}];
  });
  const selected:typeof filtered=[];
  const ranked=filtered.sort((a,b)=>b.fit-a.fit);
  const addDiverse=(distance:number)=>{
    for(const item of ranked){
      if(selected.length>=3)break;
      if(selected.some(old=>old.id===item.id||Math.abs(Math.log(old.aspect/item.aspect))<distance))continue;
      selected.push(item);
    }
  };
  if(ranked[0])selected.push(ranked[0]);
  addDiverse(.155);addDiverse(.07);addDiverse(.035);
  return selected.map((item,i)=>{
    const reference=references[i]??references[0];
    const advice=source.composition.confidence<.12?'视觉重心不够明确，先检查主体与画面四边的关系。':item.advice;
    return {...item,advice,reference,...tone(source,reference,preference,strategy)};
  }).sort((a,b)=>{
    const weight=(id:string)=>{const i=cloud?.preferred.indexOf(id)??-1;return i<0?0:(3-i)*.028;};
    return b.fit+weight(b.id)-a.fit-weight(a.id);
  });
}

export function framingAdvice(features:PhotoFeatures){
  const info=features.composition;
  if(info.confidence<.12)return '保持手机稳定，留意主体与画面四边。';
  if(Math.min(...info.space)<.075)return '视觉重心靠近边缘，稍微放宽取景。';
  if(info.horizontal>=0)return '画面有清晰的横向线条，可对照辅助线检查水平。';
  if(info.symmetry>.69)return '两侧结构接近，可试着让中轴对齐画面中央。';
  return '可把视觉重心移近三分线，给主体方向留一点空间。';
}
