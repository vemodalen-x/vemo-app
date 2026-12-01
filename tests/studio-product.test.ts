import assert from 'node:assert/strict';
import { test } from 'node:test';
import { moveHistory, remember, sameGrade, emptyHistory, gradeOf, readProjectBackup } from '../app/project-store';
import { baseRecipes, defaults } from '../domain/film';
import { jpegSize, readLimited, BodyLimitError } from '../worker/io';
import { rankFromInspiration, type InspirationBoard } from '../app/luts/inspiration';
import { profilePixels } from '../app/luts/recommend';

test('editing coalesces a continuous slider action and preserves undo and redo', () => {
  const original = gradeOf(baseRecipes[0], defaults);
  const edited = gradeOf(baseRecipes[0], { ...defaults, strength: 20 });
  const adjusted = gradeOf(baseRecipes[0], { ...defaults, strength: 25 });
  const history = remember(remember(emptyHistory, original, false), edited, true);
  const undone = moveHistory(history, adjusted, 'undo');
  assert.ok(undone && sameGrade(undone.grade, original));
  const redone = moveHistory(undone.history, original, 'redo');
  assert.ok(redone && sameGrade(redone.grade, adjusted));
  assert.equal(remember(undone.history, original, false).future.length, 0);
});

test('project backup restores a portable source and valid edits under a fresh ID', async () => {
  const grade = gradeOf(baseRecipes[0], { ...defaults, strength: 21 });
  const backup = new File([JSON.stringify({
    version: 1, image: 'data:image/jpeg;base64,/9j/AA==',
    project: { id: 'other-device', sceneId: 's6', title: '夜间编辑', sourceName: 'photo.jpg', grade,
      history: { past: [grade, { ...grade, recipeId: 'absent' }], future: [] }, snapshots: [{name: '备选', grade}] },
  })], 'backup.json');
  const {project, source} = await readProjectBackup(backup);
  assert.notEqual(project.id, 'other-device');
  assert.equal(project.title, '夜间编辑');
  assert.equal(project.sceneId, 's6');
  assert.equal(project.history.past.length, 1);
  assert.equal(project.snapshots[0].name, '备选');
  assert.equal(source.type, 'image/jpeg');
});

test('JPEG parser reads actual frame dimensions and rejects invalid segment headers', () => {
  const jpeg = Uint8Array.of(255,216, 255,192,0,8,8, 1,44, 2,88, 1, 255,217);
  assert.deepEqual(jpegSize(jpeg), { width:600, height:300 });
  assert.equal(jpegSize(jpeg.slice(0, 9)), null);
  assert.equal(jpegSize(Uint8Array.of(255,216,255,218,0,8,0,0)), null);
});

test('stream limits are applied even without Content-Length', async () => {
  const body = new ReadableStream({start(controller) {controller.enqueue(new Uint8Array(16));controller.close();}});
  await assert.rejects(readLimited(new Response(body), 10), BodyLimitError);
});

test('only known scenes claim subject matching and user pins stay explicit', () => {
  const input = {width:12,data:new Uint8ClampedArray(12*12*4)};
  for(let i=0;i<input.data.length;i+=4)input.data.set([125,123,121,255],i);
  const profile = profilePixels(input);
  const board: InspirationBoard={id:'default-s1',name:'日间自然',scene:profile,photos:[{id:'pic-1',name:'光色',thumbnail:'',profile}]};
  assert.equal(rankFromInspiration(input,[board],null,'s1').match?.kind,'same-scene');
  assert.equal(rankFromInspiration(input,[board],null).match?.kind,'light');
  assert.equal(rankFromInspiration(input,[board],board.id,'s1').match?.kind,'manual');
});
