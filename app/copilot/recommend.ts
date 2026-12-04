import {recipes} from '../film';
import {editorialLimit,readCropBox,type CropHint} from '../../domain/cloud-composition';
import {shotLabels} from '../../domain/inspiration-framing';
import {halfBodyCrop} from './portrait-framing';
import {isFramingCompatible,referenceCrop,stillReferenceCrop,targetForReference,type Anchor} from './framing';
import type {CloudNotes,CropBox,PhotoFeatures} from './features';
import {preferenceBonus, rankReferences, referenceForCrop, suitableReferences, type RankedReference} from './reference-ranking';
export {rankReferences} from './reference-ranking';

export type Strategy='personal'|'balanced'|'explore';
export type ReferenceEntry={id:string;hash:string;name:string;thumbnail:string;preview?:string;boardId:string;boardName:string;sourceUrl?:string;author?:string;license?:'CC0 1.0'|'CC BY-SA 4.0';features:PhotoFeatures;cloud?:CloudNotes};
export type Theme={id:string;name:string;kind:'光色'|'构图'|'题材';members:string[]};
export type ThemeEdit={name?:string;include?:string[];exclude?:string[]};
export type Preference=Record<string,number>;
export type Plan={id:string;kind:string;ratio:string;aspect:number;box:CropBox;retention:number;fit:number;advice:string;lookId:string;filterReason:string;reference?:ReferenceEntry;referenceReason?:string;alternatives?:ReferenceEntry[]};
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

function tone(source:PhotoFeatures,match:RankedReference|undefined,preference:Preference,strategy:Strategy){
  const color=source.color;
  const target=match&&!match.incompatibleLight?match.entry.features.color:color;
  const dark=color.mean<.36;
  const soft=target.contrast<.16;
  const preferred=dark?'blue-afterglow':target.mean>.64?'ivory-day':target.warmth>.065?'amber-grain'
    :source.semantic.includes('绿色区域')?'leaflight':soft?'cream-editorial':'noon-in-color';
  const score=(id:string,base:number)=>({id,score:base+(strategy==='personal'?.145:strategy==='balanced'?.055:0)*preferenceBonus(preference,'look:'+id)});
  const details:Record<string,string>={
    'blue-afterglow':'保留暗部层次，让冷蓝和原有光源分开',
    'ivory-day':'维持明亮中间调与柔和的高光过渡',
    'amber-grain':'借鉴暖亮部，让画面更暖而不过黄',
    'leaflight':'沿用已有绿意，保留受光和阴影的层次',
    'cream-editorial':'让明暗过渡柔和，维持克制的饱和度',
    'noon-in-color':'保留中性色和原有明暗关系',
    'neutral':'优先保留原图光线、色彩和暗部细节',
    'nordic':'弱化暖色，保留较为清冷的中间调',
    'warm':'给高光增加温和暖意，保留已有反差',
  };
  const alternatives=[score(preferred,.88),score('neutral',.77)];
  if(!dark&&!match?.incompatibleLight){
    if(target.warmth>.025)alternatives.push(score('warm',strategy==='explore'?.93:.76));
    if(target.warmth<.015)alternatives.push(score('nordic',strategy==='explore'?.93:.76));
  }
  const choice=alternatives.sort((a,b)=>b.score-a.score).find(item=>recipes.some(look=>look.id===item.id));
  const lookId=choice?.id??'neutral';
  return {lookId,filterReason:match?.incompatibleLight?'参考的明暗跨度较大，影调按当前光线推荐':details[lookId]};
}

export function recommendPlans(source:PhotoFeatures,entries:ReferenceEntry[],strategy:Strategy,preference:Preference,cloud?:CloudNotes,locked=false,manual?:Anchor,still?:ReferenceEntry):Plan[]{
  const references=suitableReferences(rankReferences(source,entries,strategy,preference,cloud),locked);
  const original=source.aspect;
  const fixed=locked?entries[0]:undefined;
  const target=fixed&&targetForReference(fixed,manual);
  const layoutBox=(still&&stillReferenceCrop(source,still,manual))
    ||(fixed&&target&&isFramingCompatible(source,fixed,target)&&referenceCrop(source,target));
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
      +(strategy==='personal'?.13:.05)*preferenceBonus(preference,'crop:'+candidate.kind)*.6;
    return [{...candidate,box,retention,fit}];
  });
  const selected:typeof filtered=[];
  if(layoutBox){
    selected.push({id:'reference-layout',kind:'参考构图',ratio:still?'自定义':'原始比例',aspect:original*layoutBox.w/layoutBox.h,anchor:[.5,.5],
      advice:'按参考的画幅、重心和留白收边，保留当前画面的显著区域。',box:layoutBox,retention:1,fit:1});
  }
  const ranked=filtered.sort((a,b)=>b.fit-a.fit);
  const addDiverse=(distance:number)=>{
    for(const item of ranked){
      if(selected.length>=3)break;
      if(selected.some(old=>old.id===item.id||Math.abs(Math.log(old.aspect/item.aspect))<distance))continue;
      selected.push(item);
    }
  };
  if(!selected.length&&ranked[0])selected.push(ranked[0]);
  addDiverse(.155);addDiverse(.07);addDiverse(.035);
  const used:RankedReference[]=[];
  const hasPersonal=entries.some(entry=>!entry.boardId.startsWith('default-'));
  return selected.map(item=>{
    const match=referenceForCrop(references,source,item.box,item.aspect,used);
    if(match)used.push(match);
    const reference=item.id==='reference-layout'&&still?still:match?.entry;
    const fallback=hasPersonal&&reference?.boardId.startsWith('default-')&&!locked;
    const referenceReason=match?.incompatibleLight?'沿用锁定参考的构图，影调按现场光线选择'
      :match?[...(fallback?['默认灵感补位']:[]),...match.reasons.slice(0,2)].join(' · ')||undefined:undefined;
    const advice=source.composition.confidence<.12?'视觉重心不够明确，先检查主体与画面四边的关系。':item.advice;
    return {...item,advice,reference,referenceReason,...tone(source,match,preference,strategy)};
  }).sort((a,b)=>{
    if(a.id==='reference-layout')return -1;
    if(b.id==='reference-layout')return 1;
    const weight=(id:string)=>{const i=cloud?.preferred.indexOf(id)??-1;return i<0?0:(3-i)*.028;};
    return b.fit+weight(b.id)-a.fit-weight(a.id);
  });
}

function intersection(a:CropBox,b:CropBox){
  return Math.max(0,Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x))
    *Math.max(0,Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y));
}

function similarFrames(box:CropBox,other:CropBox){
  const overlap=intersection(box,other);
  const iou=overlap/(box.w*box.h+other.w*other.h-overlap);
  const edgeShift=Math.max(Math.abs(box.x-other.x),Math.abs(box.y-other.y),
    Math.abs(box.x+box.w-other.x-other.w),Math.abs(box.y+box.h-other.y-other.h));
  return iou>.945||(iou>.86&&edgeShift<.055);
}

function canReframe(source:PhotoFeatures,input:CropBox,protect:readonly {box:CropBox}[]=[]){
  const box=readCropBox(input);
  if(!box)return false;
  const area=box.w*box.h,aspect=source.aspect*box.w/box.h;
  if(area>.965||aspect<.48||aspect>2.45)return false;
  const {focus,confidence,horizontal,horizontalSupport}=source.composition;
  if(confidence>=.22?visibleFocus(box,focus)<.92:area<.66)return false;
  if((horizontalSupport??0)>=.875&&horizontal>=0
    &&(horizontal<box.y+.07*box.h||horizontal>box.y+.93*box.h))return false;
  return keepsRegions(box,protect);
}

function keepsRegions(box:CropBox,regions:readonly {box:CropBox}[]){
  return regions.every(({box:region})=>visibleFocus(box,region)>=.98);
}

const editorialLabels:Record<string,string>={
  'edit-left':'左缘减法','edit-right':'右缘减法','edit-top':'上缘减法','edit-bottom':'下缘减法',
  'edit-center':'收紧焦点','edit-room-left':'向左留空间','edit-room-right':'向右留空间',
};

export function editorialOptions(source:PhotoFeatures,plans:Plan[]):CropHint[]{
  const {focus,confidence}=source.composition;
  const cx=focus.x+focus.w/2,cy=focus.y+focus.h/2;
  // Edge trims protect the central concentration of detail. The model decides whether the removed content is expendable.
  const trim=(space:number)=>clip(space-.026,.075,confidence>=.22?.23:.14);
  const l=trim(focus.x),r=trim(1-focus.x-focus.w),t=trim(focus.y),b=trim(1-focus.y-focus.h);
  const size=Math.max(.82,Math.min(.95,Math.max(focus.w,focus.h)+.05));
  const offset=(point:number,anchor:number)=>clip(point-anchor*size,0,1-size);
  const placed=(x:number):CropBox=>({x:offset(cx,x),y:offset(cy,.5),w:size,h:size});
  const draft:CropHint[]=[
    {id:'edit-left',box:{x:l,y:0,w:1-l,h:1}},
    {id:'edit-right',box:{x:0,y:0,w:1-r,h:1}},
    {id:'edit-top',box:{x:0,y:t,w:1,h:1-t}},
    {id:'edit-bottom',box:{x:0,y:0,w:1,h:1-b}},
    {id:'edit-center',box:placed(.5)},
    {id:'edit-room-left',box:placed(.67)},
    {id:'edit-room-right',box:placed(.33)},
  ];
  const options:CropHint[]=[];
  for(const option of draft){
    if(options.length===editorialLimit)break;
    if(!canReframe(source,option.box)||[...plans,...options].some(plan=>similarFrames(option.box,plan.box)))continue;
    options.push(option);
  }
  return options;
}

export function withCloudCrop(source:PhotoFeatures,plans:Plan[],notes:CloudNotes|undefined,reference?:ReferenceEntry):Plan[]{
  if(!notes||!plans.length)return plans;
  const locked=plans[0].id==='reference-layout';
  const base=plans.find(item=>item.id!=='reference-layout')??plans[0];
  const framing=notes.framing;
  const referenceFraming=reference?notes.referenceFraming:undefined;
  const withReference=(box:CropBox,reason:string,label:string):Plan[]=>{
    const themed:Plan={...base,id:'cloud-reference',kind:label,ratio:'自定义',aspect:source.aspect*box.w/box.h,
      box,retention:visibleFocus(box,source.composition.focus),advice:reason,reference,referenceReason:'景别和主体位置',alternatives:undefined};
    return [themed,...plans.filter(plan=>plan.id!=='reference-layout'&&!similarFrames(box,plan.box)).slice(0,2)];
  };
  if(referenceFraming?.fit==='original'){
    return withReference({x:0,y:0,w:1,h:1},referenceFraming.reason,'参考 · '+shotLabels[referenceFraming.shot]);
  }
  if(reference&&referenceFraming?.fit==='crop'&&referenceFraming.shot==='half-body'&&referenceFraming.portrait){
    const box=halfBodyCrop(source.aspect,reference.features.aspect,referenceFraming.portrait,framing?.protect??[]);
    if(box&&keepsRegions(box,framing?.protect??[])
      &&(source.composition.confidence<.22||visibleFocus(source.composition.focus,referenceFraming.portrait.torso)>=.28)){
      return withReference(box,referenceFraming.reason,'参考 · 半身');
    }
  }
  const withOriginal=(advice:string,kind:string)=>{
    const original:Plan={...base,id:'cloud-original',kind,ratio:'原始比例',aspect:source.aspect,
      retention:1,box:{x:0,y:0,w:1,h:1},advice,reference:undefined,referenceReason:undefined,alternatives:undefined};
    const alternatives=plans.filter(plan=>plan.id!=='reference-layout'&&plan.box.w*plan.box.h<.998);
    return locked?[plans[0],original,...alternatives.slice(0,1)]:[original,...alternatives.slice(0,2)];
  }
  if(framing?.decision==='keep')return withOriginal(framing.reason,'AI · 保留原幅');
  const option=framing?.option&&editorialOptions(source,plans).find(item=>item.id===framing.option);
  const choices=[
    ...(notes.crop?[notes.crop]:[]),
    ...(option?[{box:option.box,name:editorialLabels[option.id],reason:framing?.reason??'沿用已校验的收边方案。'}]:[]),
  ];
  const picked=choices.find(({box})=>canReframe(source,box,framing?.protect)&&!plans.some(plan=>similarFrames(box,plan.box)));
  if(!picked){
    if(!framing?.protect.length)return plans;
    const safe=plans.find(plan=>keepsRegions(plan.box,framing.protect));
    if(!safe){
      const labels=framing.protect.map(region=>region.label).join('、');
      return withOriginal('保留原幅，给'+labels+'留出完整空间。','保留原幅');
    }
    return locked||safe===plans[0]?plans:[safe,...plans.filter(plan=>plan.id!==safe.id)];
  }
  const {box,name,reason}=picked;
  if(referenceFraming?.fit==='crop'&&referenceFraming.shot!=='half-body'){
    return withReference(box,referenceFraming.reason,'参考 · '+shotLabels[referenceFraming.shot]);
  }
  const aspect=source.aspect*box.w/box.h,retention=visibleFocus(box,source.composition.focus);
  const plan:Plan={id:'cloud-crop',kind:'AI · '+name,ratio:'自定义',aspect,box,retention,
    fit:.47*retention+.14*box.w*box.h,advice:reason,lookId:base.lookId,filterReason:base.filterReason};
  return locked?[plans[0],plan,...plans.slice(1,2)]:[plan,...plans.slice(0,2)];
}

export function framingAdvice(features:PhotoFeatures){
  const info=features.composition;
  if(info.confidence<.12)return '保持手机稳定，留意主体与画面四边。';
  if(Math.min(...info.space)<.075)return '视觉重心靠近边缘，稍微放宽取景。';
  if(info.horizontal>=0)return '画面有清晰的横向线条，可对照辅助线检查水平。';
  if(info.symmetry>.69)return '两侧结构接近，可试着让中轴对齐画面中央。';
  return '可把视觉重心移近三分线，给主体方向留一点空间。';
}
