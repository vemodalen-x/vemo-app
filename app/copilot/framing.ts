import type {CropBox, PhotoFeatures} from './features';
import {preferenceBonus} from './reference-ranking';
import type {Preference, ReferenceEntry, Strategy} from './recommend';

export type Anchor = {x:number;y:number};
export type FramingTarget = {anchor:Anchor;horizontal?:number;area?:number;kind:'anchor'|'line';manual:boolean};
export type FramingCue = {code:string;text:string;aligned:boolean};

const center=(box:CropBox):Anchor=>({x:box.x+box.w/2,y:box.y+box.h/2});
const clamp=(n:number,min=0,max=1)=>Math.min(max,Math.max(min,n));
export const isDefaultReference=(entry:ReferenceEntry)=>entry.boardId.startsWith('default-');
export const isRealReference=(entry:ReferenceEntry)=>entry.boardId.startsWith('default-real-');
export const isCompositionReference=(entry:ReferenceEntry)=>isRealReference(entry)||!isDefaultReference(entry);

function hasHorizontal(f:PhotoFeatures['composition']) {
  return f.horizontal>=0&&(f.horizontalSupport===undefined||f.horizontalSupport>=.75);
}

function layoutGap(a:number[]|undefined,b:number[]|undefined){
  if(a?.length!==9||b?.length!==9)return 0;
  return a.reduce((total,n,index)=>total+Math.abs(n-b[index]),0)/2;
}

export function targetForReference(entry:ReferenceEntry, manual?:Anchor):FramingTarget|null {
  const f=entry.features.composition;
  if(manual&&[manual.x,manual.y].every(n=>Number.isFinite(n)&&n>=.12&&n<=.88)){
    return {anchor:manual,kind:'anchor',manual:true};
  }
  if(hasHorizontal(f)&&f.horizontal>=.23&&f.horizontal<=.77&&(f.focus.w>=.64||(f.horizontalSupport??0)>=.875)){
    return {anchor:{x:.5,y:f.horizontal},horizontal:f.horizontal,kind:'line',manual:false};
  }
  if(f.confidence<.17||f.focus.w*f.focus.h>.44)return null;
  return {anchor:center(f.focus),area:f.focus.w*f.focus.h,kind:'anchor',manual:false};
}

function ratioGap(source:PhotoFeatures, entry:ReferenceEntry){
  return Math.abs(Math.log(source.aspect/entry.features.aspect));
}

export function rankFramingReferences(source:PhotoFeatures, entries:ReferenceEntry[], strategy:Strategy, preference:Preference){
  const current=source.composition;
  const p=center(current.focus);
  return entries.flatMap(entry=>{
    const target=targetForReference(entry);
    const gap=ratioGap(source,entry);
    if(!target||gap>.56)return [];
    const line=target.kind==='line';
    const other=entry.features.composition;
    const hasMeasuredLayout=!!current.edgeLayout&&!!other.edgeLayout;
    if(line&&!hasHorizontal(current))return [];
    if(!line&&(current.confidence<.16||(hasMeasuredLayout&&current.focus.w*current.focus.h>.44)))return [];
    // A distinct, dominant line is a much more useful explanation than loose focus similarity.
    if(!line&&(current.horizontalSupport??0)>=.875&&(current.verticality??.5)<.36)return [];
    const position=line?Math.abs(current.horizontal-target.anchor.y):Math.abs(p.x-target.anchor.x)+.8*Math.abs(p.y-target.anchor.y);
    const area=current.focus.w*current.focus.h;
    const scale=target.area===undefined?0:Math.min(1,Math.abs(Math.log(Math.max(.012,area)/Math.max(.012,target.area)))/1.6);
    const symmetry=Math.abs(current.symmetry-entry.features.composition.symmetry);
    const distribution=layoutGap(current.edgeLayout,other.edgeLayout);
    const orientation=Math.abs((current.verticality??.5)-(other.verticality??.5));
    const symmetryGap=Math.abs(current.symmetry-other.symmetry);
    if(hasMeasuredLayout&&!line&&(distribution>.20||orientation>.14||symmetryGap>.24))return [];
    const fit=line?1-.85*position-.12*gap-.15*distribution
      :1-.57*position-.23*scale-.12*gap-.08*symmetry-.32*distribution-.24*orientation;
    if(fit<(hasMeasuredLayout?(line?.75:.84):.66)||(!line&&area>.56))return [];
    const taste=!isDefaultReference(entry)&&strategy!=='explore'?
      preferenceBonus(preference,'reference:'+entry.id)*(strategy==='personal'?.08:.035):0;
    const explore=strategy==='explore'&&position>.085&&position<.29?.035:0;
    return [{entry,target,fit,score:fit+taste+explore}];
  }).sort((a,b)=>b.score-a.score||a.entry.id.localeCompare(b.entry.id));
}

export function closestFramingReferences(source:PhotoFeatures, entries:ReferenceEntry[], strategy:Strategy, preference:Preference){
  const ranked=rankFramingReferences(source,entries,strategy,preference);
  const best=ranked[0];
  if(!best)return [];
  const personal=ranked.find(item=>!isDefaultReference(item.entry)&&item.fit>=best.fit-.08);
  const primary=strategy!=='explore'&&personal?personal:best;
  const matches=[primary];
  for(const item of ranked){
    if(item.fit<primary.fit-.12||matches.some(previous=>previous.entry.boardId===item.entry.boardId
      ||previous.entry.hash===item.entry.hash))continue;
    matches.push(item);
    if(matches.length===3)break;
  }
  return matches;
}

export function mirrorFramingFeatures(source:PhotoFeatures):PhotoFeatures {
  const {focus,space,edgeLayout}=source.composition;
  return {...source,composition:{...source.composition,focus:{...focus,x:1-focus.x-focus.w},
    space:[space[1],space[0],space[2],space[3]],edgeLayout:edgeLayout?.map((_,i)=>edgeLayout[i+2-2*(i%3)])}};
}

export function framingCue(source:PhotoFeatures,target:FramingTarget,wasAligned=false):FramingCue {
  const f=source.composition;
  const make=(code:string,text:string,aligned=false)=>({code,text,aligned});
  const tolerance=wasAligned?.105:.077;
  if(target.kind==='line'){
    if(f.horizontalSupport===undefined&&f.confidence<.16)return make('unclear','当前横线依据不足。可用参考线自主对照。');
    if(!hasHorizontal(f))return make('line-missing','暂未识别出横线，请按参考线自主对照。');
    const gap=target.anchor.y-f.horizontal;
    return Math.abs(gap)<=tolerance
      ?make('aligned','横向线条已接近参考位置。',true)
      :make(gap>0?'line-down':'line-up',gap>0?'让画面中的横线往下，靠近参考线。':'让画面中的横线往上，靠近参考线。');
  }
  if(f.confidence<.16||f.focus.w*f.focus.h>.44)return make('unclear','当前重心不明确。可用目标点自主对照。');
  if(Math.min(...f.space)<.048&&f.focus.w*f.focus.h>.09){
    return make('edge','先给画面边缘多留一点空间。');
  }
  const p=center(f.focus);
  const dx=target.anchor.x-p.x, dy=target.anchor.y-p.y;
  if(Math.max(Math.abs(dx),Math.abs(dy))>tolerance){
    if(Math.abs(dx)>=Math.abs(dy))return make(dx>0?'right':'left',dx>0?'让画面中的重心向右，靠近目标点。':'让画面中的重心向左，靠近目标点。');
    return make(dy>0?'down':'up',dy>0?'让画面中的重心向下，靠近目标点。':'让画面中的重心向上，靠近目标点。');
  }
  if(target.area){
    const scale=Math.log(Math.max(.012,f.focus.w*f.focus.h)/Math.max(.012,target.area));
    if(Math.abs(scale)>(wasAligned?.63:.49))return make(scale>0?'wider':'tighter',scale>0?'试着放宽一点，保留和参考图近似的留白。':'可试着收紧取景，检查画面边缘是否完整。');
  }
  return make('aligned','重心位置已接近参考，可以按自己的节奏拍。',true);
}

export function isFramingCompatible(source:PhotoFeatures,entry:ReferenceEntry,target:FramingTarget){
  return target.manual||ratioGap(source,entry)<=.56;
}

// Draft a same-aspect crop. Geometry stays within the source and the complete visual region.
export function referenceCrop(source:PhotoFeatures,target:FramingTarget):CropBox|null{
  const f=source.composition;
  if(f.confidence<.17||f.focus.w*f.focus.h>.44||target.kind!=='anchor')return null;
  const p=center(f.focus);
  const measure=(x:number,y:number)=>Math.hypot(x-target.anchor.x,y-target.anchor.y);
  const original=measure(p.x,p.y);
  if(original<.045)return null;
  for(const size of [.91,.83,.75]){
    const x=clamp(p.x-target.anchor.x*size,0,1-size),y=clamp(p.y-target.anchor.y*size,0,1-size);
    if(x>Math.max(0,f.focus.x-.016)||y>Math.max(0,f.focus.y-.016)
      ||x+size<Math.min(1,f.focus.x+f.focus.w+.016)||y+size<Math.min(1,f.focus.y+f.focus.h+.016))continue;
    if(measure((p.x-x)/size,(p.y-y)/size)<original-.027)return {x,y,w:size,h:size};
  }
  return null;
}

export function stillReferenceCrop(source:PhotoFeatures,entry:ReferenceEntry,manual?:Anchor):CropBox|null{
  const target=targetForReference(entry,manual);
  const {focus,confidence}=source.composition;
  if(!target||target.kind!=='anchor'||confidence<.20||focus.w*focus.h>.49)return null;
  const ratio=entry.features.aspect/source.aspect;
  const height=Math.min(1,1/ratio,Math.max(
    Math.sqrt(focus.w*focus.h/((target.area??focus.w*focus.h/.76)*ratio)),
    focus.h+.036,(focus.w+.036)/ratio,
  ));
  const width=height*ratio;
  if(height<focus.h||width<focus.w||width*height<.42||width*height>.96)return null;
  const p=center(focus);
  const position=(at:number,extent:number,origin:number,size:number,anchor:number)=>{
    return clamp(at-anchor*size,Math.max(0,origin+extent-size),Math.min(1-size,origin));
  };
  const x=position(p.x,focus.w,focus.x,width,target.anchor.x);
  const y=position(p.y,focus.h,focus.y,height,target.anchor.y);
  const movement=Math.hypot((p.x-x)/width-target.anchor.x,(p.y-y)/height-target.anchor.y);
  return movement<=.19?{x,y,w:width,h:height}:null;
}

export function chooseStillReference(
  source:PhotoFeatures,entries:ReferenceEntry[],strategy:Strategy,preference:Preference,themeMembers?:readonly string[],
):ReferenceEntry|undefined{
  const theme=themeMembers?.length?new Set(themeMembers):undefined;
  const available=entries.filter(entry=>isCompositionReference(entry)&&(!theme||theme.has(entry.id)));
  const ranked=closestFramingReferences(source,available,strategy,preference);
  if(ranked.length)return ranked[0].entry;
  if(theme)return available.find(entry=>stillReferenceCrop(source,entry))??(available.length===1?available[0]:undefined);
}
