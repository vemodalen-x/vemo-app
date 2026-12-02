import assert from 'node:assert/strict';
import { statSync } from 'node:fs';
import { test } from 'node:test';
import { rightsPages, studyScenes } from '../app/inspiration-studies-data';
import { studyPalette } from '../app/luts/study-palette';
import { parseCloudNotes } from '../domain/cloud-notes';
import { vision } from '../worker/vision';

test('all eight curated scenes include attributed, local, annotated examples', () => {
  assert.equal(studyScenes.length, 8);
  const ids = new Set<string>();
  for (const scene of studyScenes) {
    assert.ok(scene.photos.length > 0);
    for (const photo of scene.photos) {
      assert.ok(!ids.has(photo.id));
      ids.add(photo.id);
      assert.ok(photo.author && photo.credit && photo.takeaway && photo.exercise && rightsPages[photo.rights]);
      assert.ok(statSync('public' + photo.image).size > 1000);
      assert.equal(new URL(photo.source).protocol, 'https:');
      for (const mark of photo.marks) {
        assert.ok(mark.points.every(number=>number>=0&&number<=1));
        if(mark.kind==='box')assert.ok(mark.points[0]<mark.points[2]&&mark.points[1]<mark.points[3]);
      }
    }
  }
  assert.equal(ids.size, 15);
});

test('palette percentages come from pixels and ignore transparent areas', () => {
  const white = [250, 250, 250, 255];
  const red = [170, 20, 15, 255];
  const transparent = [0, 255, 0, 0];
  const palette = studyPalette(Uint8ClampedArray.from([...white,...white,...white,...red,...transparent]));
  assert.deepEqual(palette, {colors:[{hex:'#fafafa',share:75},{hex:'#aa140f',share:25}],other:0});
  assert.deepEqual(studyPalette(Uint8ClampedArray.from(transparent)), {colors:[],other:0});
});

test('older vision responses parse and incomplete study objects stay absent', () => {
  const base={scene:'夜景', subject:'人群', lighting:'招牌', style:'冷色', composition:'纵深'};
  const study={takeaway:'看灯牌', camera:'平视', color:'冷暖对比', exercise:'先对高光测光'};
  assert.deepEqual(parseCloudNotes(base), {...base,tags:[],preferred:[]});
  assert.deepEqual(parseCloudNotes({...base,study})?.study, study);
  assert.equal(parseCloudNotes({...base,study:{...study,camera:'  '}})?.study, undefined);
});

test('study requests require explicit consent before calling the provider', async () => {
  const origin='https://studio.example.test';
  const request = new Request(origin+'/api/copilot/vision', {method:'POST',headers:{Origin:origin},body:JSON.stringify({
    image:'data:image/jpeg;base64,/9j/a',purpose:'study',consent:false,
  })});
  assert.equal((await vision(request,'unused-test-provider-key')).status,400);
});
