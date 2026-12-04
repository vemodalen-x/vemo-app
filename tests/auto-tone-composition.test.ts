import assert from 'node:assert/strict';
import {test} from 'node:test';
import {adjustRecommendation,profilePixels,rankAgainstTargets} from '../app/luts/recommend';
import {autoTone} from '../app/luts/auto-tone';
import {editorialOptions,withCloudCrop,recommendPlans} from '../app/copilot/recommend';
import type {PhotoFeatures} from '../app/copilot/features';
import {readCropBox} from '../domain/cloud-composition';
import {baseRecipes} from '../domain/film';
import {vision} from '../worker/vision';
import type {VisionResult} from '../domain/api-contract';

function pixels(width:number,height:number,shade:(x:number,y:number)=>number[]){
  const result=new Uint8ClampedArray(width*height*4);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++)result.set([...shade(x,y),255],(y*width+x)*4);
  return {data:result,width};
}

test('auto tone lifts a softly underexposed day scene but preserves bright backlight and deep night',()=>{
  const diffuse=pixels(32,24,(x,y)=>{const gray=63+x+y;return [gray+11,gray,gray-3];});
  const lowKey=pixels(32,24,x=>x<28?[23,32,35]:[226,182,114]);
  const backlight=pixels(32,24,x=>x<22?[67,68,69]:[254,254,253]);
  const lift=autoTone(profilePixels(diffuse),diffuse.data);
  assert.ok(lift.exposure>0&&lift.exposure<=.3);
  assert.ok(lift.temp<0);
  assert.deepEqual(autoTone(profilePixels(lowKey),lowKey.data),{exposure:0,temp:0});
  assert.equal(autoTone(profilePixels(backlight),backlight.data).exposure,0);
  const result=rankAgainstTargets(diffuse,[[]],baseRecipes.slice(0,2))[0];
  assert.equal(adjustRecommendation(result.options[0]).exposure,lift.exposure);
});

const source:PhotoFeatures={
  aspect:1.5, composition:{focus:{x:.32,y:.29,w:.30,h:.35},confidence:.67,horizontal:-1,symmetry:.5,space:[.2,.2,.2,.2],tags:[]},
  color:{palette:[],histogram:[],mean:.52,contrast:.25,warmth:0,saturation:.25},style:[],semantic:[],sceneSignature:[],
};
const notes={scene:'日间',subject:'人物',lighting:'自然光',style:'明快',composition:'偏左主体',tags:[],preferred:[]};
test('AI composition adds a validated distinctive frame and keeps local plans when the subject would be cropped',()=>{
  const base=recommendPlans(source,[],'balanced',{});
  const valid={box:{x:.16,y:.14,w:.79,h:.69},name:'向左留白',reason:'收紧两侧，保留人物与背景的关系'};
  const result=withCloudCrop(source,base,{...notes,crop:valid});
  assert.equal(result[0].id,'cloud-crop');
  assert.equal(result.length,3);
  const unsafe={...valid,box:{x:.51,y:.1,w:.49,h:.9}};
  assert.deepEqual(withCloudCrop(source,base,{...notes,crop:unsafe}),base);
  const duplicate={...valid,box:base[0].box};
  assert.deepEqual(withCloudCrop(source,base,{...notes,crop:duplicate}),base);
  assert.equal(readCropBox({x:.75,y:0,w:.7,h:1}),null);
});

function compositionRequest(origin:string,extras:Record<string,unknown>={}) {
  return new Request(origin+'/api/copilot/vision',{method:'POST',headers:{Origin:origin},body:JSON.stringify({
    image:'data:image/jpeg;base64,/9j/a',purpose:'composition',candidates:['context'],consent:true,...extras,
  })});
}

test('Pikso composition sends photographs to 6.2 Sol and exposes the returned model',async(t)=>{
  const seen:Array<{model:string;path:string;image:unknown}>=[];
  const crop={box:{x:.1,y:.1,w:.80,h:.80},name:'主体留空间',reason:'保留两侧的环境'};
  t.mock.method(globalThis,'fetch',async(url:unknown,init?:RequestInit)=>{
    const body=JSON.parse(String(init?.body));
    seen.push({model:body.model,path:new URL(String(url)).pathname,image:body.input[0].content[1]});
    return Response.json({model:'gpt-6.2-sol',output_text:JSON.stringify({...notes,crop,preferred:['context','forged']})});
  });
  const response=await vision(compositionRequest('https://studio.example.test'),'unit-test-provider-key');
  assert.equal(response.status,200);
  const result=await response.json() as VisionResult;
  assert.deepEqual(seen,[{model:'gpt-6.2-sol',path:'/v1/responses',image:{type:'input_image',detail:'high',image_url:'data:image/jpeg;base64,/9j/a'}}]);
  assert.equal(result.model,'gpt-6.2-sol');
  assert.deepEqual(result.notes.crop,crop);
  assert.deepEqual(result.notes.preferred,['context']);
});

test('composition model is configurable and upstream failure preserves local fallback',async(t)=>{
  let seen=0;
  t.mock.method(globalThis,'fetch',async(_url:unknown,init?:RequestInit)=>{
    seen++;
    assert.equal(JSON.parse(String(init?.body)).model,'gpt-5.6-sol');
    return Response.json({error:{code:'model_not_found'}},{status:404});
  });
  const origin='https://studio.example.test';
  const config=new Request(origin+'/api/copilot/config');
  const overridden=await vision(config,'unit-test-provider-key',true,origin,undefined,'gpt-5.6-sol');
  assert.deepEqual(await overridden.json(),{cloud:true,model:'gpt-5.6-sol',compositionModel:'gpt-5.6-sol'});
  const defaultConfig=await vision(config,'unit-test-provider-key');
  assert.deepEqual(await defaultConfig.json(),{cloud:true,model:'gpt-5.6-sol',compositionModel:'gpt-6.2-sol'});
  const response=await vision(compositionRequest(origin),'unit-test-provider-key',true,origin,undefined,'gpt-5.6-sol');
  assert.equal(response.status,502);
  assert.equal(seen,1);
});

test('editorial crops include a same-aspect choice and reject a trim that removes narrative context',()=>{
  const plans=recommendPlans(source,[],'balanced',{});
  const options=editorialOptions(source,plans);
  assert.ok(options.length>=3&&options.length<=6);
  assert.ok(options.some(item=>item.box.w===item.box.h));
  const left=options.find(item=>item.id==='edit-left');
  assert.ok(left);
  const framing={decision:'reframe' as const,option:left.id,reason:'收进左缘干扰，保留人和环境',protect:[]};
  const accepted=withCloudCrop(source,plans,{...notes,framing});
  assert.equal(accepted[0].id,'cloud-crop');
  assert.deepEqual(accepted[0].box,left.box);
  const protect=[{label:'边缘的第二个人',box:{x:.03,y:.25,w:.12,h:.3}}];
  assert.deepEqual(withCloudCrop(source,plans,{...notes,framing:{...framing,protect}}),plans);

  const invalidCustom={name:'去掉左侧',reason:'裁切过度',box:{x:.5,y:0,w:.5,h:1}};
  assert.deepEqual(withCloudCrop(source,plans,{...notes,framing,crop:invalidCustom})[0].box,left.box);
});

test('a decision to preserve the full frame is explicit and honors a locked reference',()=>{
  const plans=recommendPlans(source,[],'balanced',{});
  const framing={decision:'keep' as const,reason:'保留前景人物和远处街道的关系',protect:[]};
  const result=withCloudCrop(source,plans,{...notes,framing});
  assert.equal(result[0].id,'cloud-original');
  assert.deepEqual(result[0].box,{x:0,y:0,w:1,h:1});
  assert.equal(result[0].advice,framing.reason);
  const locked={...plans[0],id:'reference-layout'};
  assert.deepEqual(withCloudCrop(source,[locked,...plans.slice(1)],{...notes,framing}).map(plan=>plan.id).slice(0,2),
    ['reference-layout','cloud-original']);
});

test('Pikso receives one bounded contact sheet and framing choices are checked against submitted IDs',async(t)=>{
  const images:string[]=[];
  let option='edit-left';
  t.mock.method(globalThis,'fetch',async(_url:unknown,init?:RequestInit)=>{
    const body=JSON.parse(String(init?.body));
    const content=body.input[0].content;
    assert.match(content[0].text,/SECOND image is a labeled contact sheet/);
    images.push(...content.slice(1).map((item:{image_url:string})=>item.image_url));
    return Response.json({model:'gpt-6.2-sol',output_text:JSON.stringify({...notes,
      framing:{decision:'reframe',reason:'保留视线方向',option,
        protect:[{label:'人脸',box:{x:.4,y:.3,w:.12,h:.15}},{label:'超出边界',box:{x:.9,y:.9,w:.2,h:.2}}]},
    })});
  });
  const origin='https://studio.example.test';
  const original='data:image/jpeg;base64,/9j/a';
  const sheet='data:image/jpeg;base64,/9j/b';
  const extras={editorialSheet:sheet,editorialHints:[{id:'edit-left',box:{x:.18,y:0,w:.82,h:1}}]};
  const response=await vision(compositionRequest(origin,extras),'unit-test-provider-key');
  const result=await response.json() as VisionResult;
  assert.deepEqual(images,[original,sheet]);
  assert.equal(result.notes.framing?.option,'edit-left');
  assert.deepEqual(result.notes.framing?.protect.map(region=>region.label),['人脸']);
  option='edit-right';
  const second=await vision(compositionRequest(origin,extras),'unit-test-provider-key');
  assert.equal((await second.json() as VisionResult).notes.framing?.option,undefined);
});

test('when no rule crop can protect both narrative anchors the original stays available',()=>{
  const notesWithAnchors={...notes,framing:{decision:'reframe' as const,reason:'保留两个角色的呼应',protect:[
    {label:'左边的人',box:{x:.01,y:.03,w:.14,h:.22}},
    {label:'右边的动作',box:{x:.85,y:.74,w:.14,h:.23}},
  ]}};
  const plans=recommendPlans(source,[],'balanced',{}).filter(plan=>plan.box.w*plan.box.h<.998);
  const checked=withCloudCrop(source,plans,notesWithAnchors);
  assert.equal(checked[0].id,'cloud-original');
  assert.match(checked[0].advice,/左边的人、右边的动作/);
});
