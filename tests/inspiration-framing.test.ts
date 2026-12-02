import assert from 'node:assert/strict';
import {test} from 'node:test';
import {performance} from 'node:perf_hooks';
import defaults from '../app/copilot/default-index.json';
import type {PhotoFeatures} from '../app/copilot/features';
import {closestFramingReferences,framingCue,isFramingCompatible,mirrorFramingFeatures,referenceCrop,targetForReference} from '../app/copilot/framing';
import {recommendPlans,validCrop,type ReferenceEntry} from '../app/copilot/recommend';

const catalog=defaults as ReferenceEntry[];
const sample=catalog[0].features;

function photo(patch:Partial<PhotoFeatures['composition']>={}):PhotoFeatures{
  return {...sample,aspect:1.5,composition:{...sample.composition,confidence:.6,
    horizontal:-1,focus:{x:.35,y:.37,w:.2,h:.26},space:[.35,.45,.37,.37],...patch}};
}

function entry(id:string,features=photo(),boardId=id,hash=id):ReferenceEntry{
  return {...catalog[0],id,hash,boardId,features};
}

test('a manual reference anchor changes the suggested direction and uses mirrored screen coordinates',()=>{
  const source=photo();
  const reference=entry('left');
  const left=targetForReference(reference,{x:.26,y:.5})!;
  const right=targetForReference(reference,{x:.74,y:.5})!;
  assert.equal(framingCue(source,left).code,'left');
  assert.equal(framingCue(source,right).code,'right');
  const offCenter=photo({focus:{x:.16,y:.4,w:.2,h:.2}});
  assert.equal(framingCue(offCenter,left).code,'aligned');
  const mirrored=mirrorFramingFeatures(offCenter);
  assert.equal(framingCue(mirrored,left).code,'left');
  assert.equal(closestFramingReferences(mirrored,[entry('near-left',offCenter),entry('near-right',mirrored)],'balanced',{})[0].entry.id,'near-right');
  assert.equal(targetForReference(reference,{x:NaN,y:.5})?.manual,false);
});

test('horizontal guidance requires a detected line and low confidence abstains before giving a direction',()=>{
  const reference=entry('horizon',photo({horizontal:.65,focus:{x:.08,y:.32,w:.8,h:.22}}));
  const target=targetForReference(reference)!;
  assert.equal(target.kind,'line');
  assert.equal(framingCue(photo(),target).code,'line-missing');
  assert.equal(framingCue(photo({horizontal:.48}),target).code,'line-down');
  const near=photo({horizontal:.56});
  assert.equal(framingCue(near,target).code,'line-down');
  assert.equal(framingCue(near,target,true).code,'aligned');
  assert.equal(framingCue(photo({confidence:.01,horizontal:.47}),target).code,'unclear');
  assert.equal(targetForReference(entry('flat',photo({confidence:.01}))),null);
});

test('retrieval uses framing across light changes, rejects poor geometry and diversifies alternatives',()=>{
  const current=photo();
  const night={...current,color:{...current.color,mean:.16}};
  const portrait={...current,aspect:.58};
  const backup=entry('fallback',current,'default-1');
  const choices=[entry('night',night),entry('same-file',night,'other','night'),
    entry('same-board',night,'night'),backup,entry('wrong-ratio',portrait),entry('other')];
  const ranked=closestFramingReferences(current,choices,'balanced',{});
  assert.equal(ranked[0].entry.id,'night');
  assert.equal(ranked.length,3);
  assert.ok(ranked.some(item=>item.entry.id===backup.id));
  assert.equal(new Set(ranked.map(item=>item.entry.hash)).size,3);
  assert.equal(new Set(ranked.map(item=>item.entry.boardId)).size,3);
  assert.ok(!ranked.some(item=>item.entry.id==='wrong-ratio'));
  assert.deepEqual(closestFramingReferences(photo({confidence:.01}),choices,'balanced',{}),[]);
});

test('locked reference crops preserve aspect and the full measured focus region or fall back',()=>{
  const source=photo();
  const reference=entry('right');
  const anchor={x:.64,y:.50};
  const target=targetForReference(reference,anchor)!;
  const crop=referenceCrop(source,target)!;
  const f=source.composition.focus;
  assert.ok(validCrop(crop)&&crop.w===crop.h);
  assert.ok(crop.x<f.x&&crop.y<f.y&&crop.x+crop.w>f.x+f.w&&crop.y+crop.h>f.y+f.h);
  assert.ok(Math.abs((f.x+f.w/2-crop.x)/crop.w-anchor.x)<Math.abs(f.x+f.w/2-anchor.x));
  const plans=recommendPlans(source,[reference],'balanced',{},undefined,true,anchor);
  assert.equal(plans[0].id,'reference-layout');
  assert.equal(plans[0].reference?.id,reference.id);
  const portrait=entry('portrait',{...photo({focus:{x:.54,y:.37,w:.2,h:.26}}),aspect:.55});
  assert.equal(isFramingCompatible(source,portrait,targetForReference(portrait)!),false);
  assert.ok(recommendPlans(source,[portrait],'balanced',{},undefined,true).every(plan=>plan.id!=='reference-layout'));
  assert.equal(referenceCrop(photo({confidence:.05}),target),null);
});

test('framing search reports warm desktop Node cost for the bounded 100-reference candidate pool',()=>{
  const entries=Array.from({length:100},(_,index)=>entry('index-'+index,catalog[index%catalog.length].features));
  const timings=Array.from({length:220},(_,index)=>{
    const start=performance.now();
    closestFramingReferences(catalog[index%catalog.length].features,entries,'balanced',{});
    return performance.now()-start;
  }).slice(20).sort((a,b)=>a-b);
  console.log('Framing score · 100 photos · n=200 · P95='+timings[189].toFixed(3)+' ms');
  assert.ok(timings[189]<500);
});
