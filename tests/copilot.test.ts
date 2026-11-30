import assert from 'node:assert/strict';
import {test} from 'node:test';
import {performance} from 'node:perf_hooks';
import defaults from '../app/copilot/default-index.json';
import {analyzePixels,parseCloudNotes,sceneChange} from '../app/copilot/features';
import {buildThemes,rankReferences,recommendPlans,validCrop,type ReferenceEntry} from '../app/copilot/recommend';
import {vision} from '../worker/vision';
import {rankFromInspiration,type InspirationBoard} from '../app/luts/inspiration';
import {profilePixels} from '../app/luts/recommend';
import {suitableReferences} from '../app/copilot/reference-ranking';

const references=defaults as ReferenceEntry[];
const feature=references[0].features;

test('three independent local crops for each of the sixteen curated examples',()=>{
  for(const reference of references){
    const plans=recommendPlans(reference.features,references,'balanced',{});
    assert.equal(plans.length,3,reference.name);
    assert.equal(new Set(plans.map(plan=>plan.id)).size,3);
    for(const plan of plans){
      assert.ok(validCrop(plan.box));
      assert.ok(Math.abs(plan.box.w/plan.box.h*reference.features.aspect-plan.aspect)<1e-6);
      assert.ok(plan.retention>=.82&&plan.fit>0);
      assert.ok(plan.lookId&&plan.reference?.id);
    }
  }
});

test('crop bounds hold across atypical ratios and subjects at the edge',()=>{
  for(const aspect of [.1,.25,.5,.67,.75,1,1.33,1.5,1.78,2,3,12]){
    for(const x of [0,.42,.8]){
      const source={...feature,aspect,composition:{...feature.composition,confidence:.53,focus:{x,y:.03,w:.18,h:.65}}};
      for(const plan of recommendPlans(source,[],'balanced',{})){
        assert.ok(validCrop(plan.box));
        assert.ok(plan.retention>=.94);
        assert.equal(plan.reference,undefined);
      }
    }
  }
  assert.equal(validCrop({x:0,y:0,w:NaN,h:1}),false);
  assert.equal(validCrop({x:.8,y:0,w:.4,h:1}),false);
});

test('theme membership permits overlap, deduplication and persisted overrides',()=>{
  const initial=buildThemes([...references,references[0]]);
  assert.ok(initial.some(theme=>theme.kind==='光色'&&theme.members.includes(references[0].id)));
  assert.ok(initial.some(theme=>theme.kind==='构图'&&theme.members.includes(references[0].id)));
  const target=initial.find(theme=>theme.members.length>1)!;
  assert.ok(target);
  const removed=target.members[0];
  const updated=buildThemes(references,{[target.id]:{name:'旅拍灵感',exclude:[removed]}}).find(theme=>theme.id===target.id);
  assert.equal(updated?.name,'旅拍灵感');
  assert.ok(!updated?.members.includes(removed));
});

test('personal learning changes rank while exploration retains the same catalog',()=>{
  const balanced=rankReferences(feature,references,'balanced',{});
  const option=balanced[1].entry;
  const personalized=rankReferences(feature,references,'personal',{['reference:'+option.id]:24});
  assert.ok(personalized.findIndex(result=>result.entry.id===option.id)<1);
  const explore=rankReferences(feature,references,'explore',{});
  assert.equal(explore.length,balanced.length);
});

test('automatic references reject a night and daylight mismatch, even with strong preference',()=>{
  const daylight={...feature,color:{...feature.color,mean:.66,histogram:[0,0,.01,.03,.01,.02,.08,.13,.27,.21,.16,.08]}};
  const night={...feature,color:{...feature.color,mean:.22,histogram:[.2,.22,.18,.13,.15,.08,.02,.01,.01,0,0,0]}};
  const own={...references[0],id:'own-night',hash:'own-night',boardId:'personal',features:night};
  const backup={...references[1],features:daylight};
  const ranked=rankReferences(daylight,[own,backup],'personal',{'reference:own-night':24});
  assert.equal(ranked[0].entry.id,backup.id);
  assert.equal(ranked.find(item=>item.entry.id===own.id)?.incompatibleLight,true);
  assert.deepEqual(suitableReferences(ranked,false).map(x=>x.entry.id),[backup.id]);
  assert.ok(recommendPlans(daylight,[own,backup],'personal',{}).every(item=>item.reference?.id===backup.id));
  assert.ok(recommendPlans(daylight,[own],'balanced',{}).every(item=>item.reference===undefined));
  const locked=recommendPlans(daylight,[own],'balanced',{},undefined,true);
  assert.ok(locked.length>0&&locked.every(item=>item.reference?.id===own.id&&item.filterReason.includes('按当前光线')));
  const compatible={...own,features:daylight};
  assert.ok(recommendPlans(daylight,[compatible,backup],'balanced',{}).every(item=>item.reference?.id===own.id));
});

test('confirmed topic terms boost close references without penalizing partial annotations',()=>{
  const a={...references[0],id:'a'};
  const b={...references[0],id:'b',cloud:{scene:'港湾落日蓝调',subject:'海岸小船',lighting:'低光',style:'电影感',composition:'居中',tags:['海岸','蓝调'],preferred:[]}};
  const source={...b.cloud,scene:'日落时的港湾蓝调',subject:'停在海岸的小船'};
  const ranked=rankReferences(feature,[a,b],'balanced',{},source);
  assert.equal(ranked[0].entry.id,'b');
  assert.ok(ranked[0].reasons.includes('题材标签有重合'));
  assert.equal(rankReferences(feature,[a,b],'balanced',{})[0].score,ranked[1].score);
});

test('crop plans choose distinct close references when the library has alternatives',()=>{
  const entries=Array.from({length:3},(_,i)=>({...references[0],id:'entry-'+i,hash:'hash-'+i,boardId:'board-'+i}));
  const plans=recommendPlans(feature,entries,'balanced',{});
  assert.equal(new Set(plans.map(item=>item.reference?.id)).size,3);
});

test('workbench falls back to default inspiration while preserving a pinned short list',()=>{
  const pixels=(values:[number,number,number])=>({width:16,data:Uint8ClampedArray.from({length:16*16*4},(_,i)=>i%4===3?255:values[i%4]+(i%32))});
  const source=pixels([160,170,182]);
  const bright=profilePixels(source);
  const night=profilePixels(pixels([0,0,1]));
  const own:InspirationBoard={id:'personal',name:'暗调',photos:[{id:'night',name:'夜景',thumbnail:'night',profile:night}]};
  const standard:InspirationBoard={id:'default-lab',name:'日间',scene:bright,photos:[{id:'light',name:'通透',thumbnail:'day',profile:bright}]};
  assert.equal(rankFromInspiration(source,[own,standard],null).match?.board.id,standard.id);
  assert.equal(rankFromInspiration(source,[own,standard],own.id).match?.board.id,own.id);
  assert.equal(rankFromInspiration(source,[own],null).adaptive,true);
});

test('uniform frames remain uncertain and motion signature reacts to geometric changes',()=>{
  const width=192,height=128;
  const uniform=analyzePixels({width,height,data:new Uint8ClampedArray(width*height*4).fill(92)});
  assert.equal(uniform.composition.confidence,0);
  assert.equal(sceneChange(uniform,uniform),0);
  const moved=analyzePixels({width,height,data:new Uint8ClampedArray(width*height*4).fill(170)});
  assert.ok(sceneChange(uniform,moved)>.25);
  assert.throws(()=>analyzePixels({width:321,height,data:new Uint8ClampedArray(0)}));
});

test('cloud contract rejects invalid schemas and requires explicit same-origin consent',async()=>{
  const origin='https://luma.test';
  assert.equal(parseCloudNotes({scene:'山'}),null);
  assert.deepEqual(parseCloudNotes({scene:'山地',subject:'山脊',lighting:'夕照',style:'柔暖',composition:'远近分层',tags:['暖光','暖光'],preferred:['context']})?.tags,['暖光']);
  const noOrigin=new Request(origin+'/api/copilot/vision',{method:'POST',body:'{}'});
  assert.equal((await vision(noOrigin,'test')).status,403);
  const noConsent=new Request(origin+'/api/copilot/vision',{method:'POST',headers:{Origin:origin},body:'{}'});
  assert.equal((await vision(noConsent,'test')).status,400);
  const disabled=new Request(origin+'/api/copilot/config');
  assert.match(await (await vision(disabled,'test',false)).text(),/"cloud":false/);
});

test('indexed reference search reports on real and extended corpus sizes',()=>{
  const larger=Array.from({length:256},(_,i)=>({...references[i%references.length],id:'bench-'+i}));
  for(const entries of [references,larger]){
    const timings:number[]=[];
    for(let index=0;index<220;index++){
      const start=performance.now();
      const ranked=rankReferences(references[index%references.length].features,entries,'balanced',{});
      if(index>=20)timings.push(performance.now()-start);
      assert.equal(ranked.length,entries.length);
    }
    timings.sort((a,b)=>a-b);
    console.log('Indexed retrieval · photos='+entries.length+' · n=200 · P95='+timings[189].toFixed(3)+' ms');
    assert.ok(timings[189]<500);
  }
});
