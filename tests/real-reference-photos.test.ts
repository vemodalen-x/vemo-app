import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import photos from '../app/copilot/real-reference-index.json';
import {analyzePixels} from '../app/copilot/features';
import {closestFramingReferences,framingCue,rankFramingReferences,targetForReference} from '../app/copilot/framing';
import type {ReferenceEntry} from '../app/copilot/recommend';

const catalog=photos as ReferenceEntry[];
const get=(slug:string)=>catalog.find(entry=>entry.id==='photo-'+slug)!;

test('every externally sourced photo is present, licensed, attributed and matches the indexed bytes',()=>{
  assert.equal(catalog.length,16);
  for(const entry of catalog){
    const url=new URL(entry.sourceUrl!);
    assert.equal(url.hostname,'commons.wikimedia.org');
    assert.ok(url.pathname.startsWith('/wiki/File:')&&entry.author&&entry.license);
    const asset=readFileSync('public'+entry.thumbnail);
    assert.equal(createHash('sha256').update(asset).digest('hex'),entry.hash);
  }
});

test('the four open water and low-light scenes keep their usable horizontal guide',()=>{
  const labels=[['sea-vertical',.55],['sea-person',.47],['sea-montana',.55],['sea-mist',.49]] as const;
  for(const [id,y] of labels){
    const photo=get(id);
    const target=targetForReference(photo);
    assert.equal(target?.kind,'line',id);
    assert.ok(Math.abs(target.anchor.y-y)<.045,id);
    assert.equal(framingCue(photo.features,target).code,'aligned',id);
  }
  const source=get('sea-person');
  const matches=closestFramingReferences(source.features,catalog.filter(photo=>photo.hash!==source.hash),'balanced',{});
  assert.ok(matches.slice(0,2).some(result=>result.entry.id==='photo-sea-montana'));
});

test('hard negatives abstain from borrowing a line or unrelated geometry',()=>{
  const horizon=targetForReference(get('sea-mist'))!;
  for(const slug of ['city','dog-walk','flower','meadow','street-rain','coffee','sea-sunset']){
    assert.notEqual(targetForReference(get(slug))?.kind,'line',slug);
    assert.equal(framingCue(get(slug).features,horizon).code,'line-missing',slug);
  }
  const negatives=[['city','flower'],['city','dog-walk'],['bridge-air','dog-walk'],['dog','sea-coast'],['meadow','city']];
  for(const [query,reference] of negatives){
    assert.equal(rankFramingReferences(get(query).features,[get(reference)],'balanced',{}).length,0,query+' → '+reference);
  }
});

test('a continuous transition is detectable while alternating high contrast patches cannot masquerade as a horizon',()=>{
  function frame(alternating:boolean){
    const width=160,height=112;
    const data=new Uint8ClampedArray(width*height*4);
    for(let y=0;y<height;y++)for(let x=0;x<width;x++){
      const dark=(y<height/2)!==(alternating&&Math.floor(x/20)%2===0);
      data.set([dark?18:210,dark?18:210,dark?18:210,255],(y*width+x)*4);
    }
    return analyzePixels({width,height,data});
  }
  assert.ok(frame(false).composition.horizontalSupport!>=.875);
  assert.equal(frame(true).composition.horizontal,-1);
});
