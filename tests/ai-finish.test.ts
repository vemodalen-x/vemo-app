import assert from 'node:assert/strict';
import {test} from 'node:test';
import {editingPrompt,isFinish,isFinishRevision} from '../domain/ai-finish';
import {recipes} from '../domain/film';
import {reviewFinish,type EditFrame} from '../domain/finish-review';

test('night finishing gives the original and LUT different roles and compiles distinct revision briefs',()=>{
  const night=recipes.find(look=>look.id==='neon-diary')!;
  const a={strength:65,exposure:.2,temp:8};
  const expressive=editingPrompt(night,a,'expressive','separation');
  assert.match(expressive,/only edit target/);
  assert.match(expressive,/depart from the LUT/);
  assert.match(expressive,/recognizably nocturnal/);
  assert.match(expressive,/two distinct existing regions/);
  assert.match(expressive,/do not apply them twice/);
  const natural=editingPrompt(night,a,'natural','fidelity');
  assert.match(natural,/correct competing patches/i);
  assert.match(natural,/reducing any risky stylization/);
  assert.equal(isFinish('raw prompt'),false);
  assert.equal(isFinishRevision('raw prompt'),false);
});

function frame(color:(x:number,y:number)=>[number,number,number]):EditFrame {
  const width=24,height=16;
  const pixels=new Uint8ClampedArray(width*height*4);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    pixels.set([...color(x,y),255],(y*width+x)*4);
  }
  return {width,height,pixels};
}

test('review sends tiny changes to separation and major framing or clipping changes to fidelity',()=>{
  const source=frame(x=>x<12?[70,65,60]:[140,135,128]);
  const lut=frame(x=>x<12?[73,66,60]:[150,144,130]);
  const edited=frame(x=>x<12?[56,72,86]:[164,148,118]);
  assert.equal(reviewFinish(source,lut,lut).revision,'separation');
  assert.equal(reviewFinish(source,lut,edited).kind,'visible');
  assert.equal(reviewFinish(source,lut,edited,true).revision,'fidelity');
  const clipped=frame(x=>x<12?[0,0,0]:[255,255,255]);
  assert.equal(reviewFinish(source,lut,clipped).revision,'fidelity');
  const reversed=frame(x=>x<12?[164,148,118]:[56,72,86]);
  assert.equal(reviewFinish(source,lut,reversed).revision,'fidelity');
});

test('every upgraded study has a concrete region-specific prompt and downloadable WebP',async()=>{
  const {readFile}=await import('node:fs/promises');
  const {default:revision}=await import('../app/studies/finish-revisions.json');
  for(const [id,record] of Object.entries(revision)){
    assert.ok(record.notes.length>=3&&record.prompt.includes('original')||record.prompt.includes('exact'));
    const asset=await readFile('public/study-assets/'+id.replace('-','/')+'/ImageGen-v2.webp');
    assert.equal(asset.subarray(8,12).toString(),'WEBP');
  }
});
