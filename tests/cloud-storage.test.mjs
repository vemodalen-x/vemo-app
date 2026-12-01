import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { Miniflare } from 'miniflare';

// The driver consumes the built backend and uses real local Worker storage bindings.
const modulePath = process.env.LUMA_CLOUD_TEST_BUNDLE;
if (!modulePath) throw new Error('Set LUMA_CLOUD_TEST_BUNDLE to a compiled worker/cloud-budget.ts');
const { clearExpiredOperations, finishOperation, getGenerationJob, reserveOperation } = await import(pathToFileURL(modulePath));
const sql = await readFile(new URL('../drizzle/0000_cloud_operations.sql', import.meta.url), 'utf8');

test('D1 serializes concurrent reservations and R2 restores authenticated results', async () => {
  const runtime = new Miniflare({
    modules: true,
    script: 'export default {fetch() { return new Response("storage test") }}',
    d1Databases: ['DB'],
    r2Buckets: ['BUCKET'],
    cf: false,
  });
  try {
    const DB = await runtime.getD1Database('DB');
    const BUCKET = await runtime.getR2Bucket('BUCKET');
    await DB.batch(sql.split('--> statement-breakpoint').filter(text => text.trim()).map(text => DB.prepare(text.trim())));
    const env = { DB, BUCKET, PIKSO_API_KEY: 'local-test', LUMA_CLOUD_DAILY_UNITS:'7',
      LUMA_CLOUD_VISITOR_UNITS:'7', LUMA_CLOUD_CONCURRENCY:'4' };
    const request = new Request('https://studio.example.test/api/generate', { method:'POST', headers:{'CF-Connecting-IP':'192.0.2.5'} });
    const job = { id:crypto.randomUUID(), token:crypto.randomUUID() };
    const same = await Promise.all(Array.from({length:6},() => reserveOperation(env,request,'high',job)));
    const accepted = same.filter(result => !(result instanceof Response));
    assert.equal(accepted.length,1);
    assert.deepEqual(same.filter(result => result instanceof Response).map(result => result.status),Array(5).fill(409));
    const other = await Promise.all(Array.from({length:10},() => reserveOperation(env,request,'standard')));
    assert.equal(other.filter(result => !(result instanceof Response)).length,3);
    assert.ok(other.filter(result => result instanceof Response).every(response=>response.status===429));
    const resultBytes = Uint8Array.of(255,216,255,217);
    await finishOperation(env,accepted[0],{bytes:resultBytes,mime:'image/jpeg',model:'fixture',requestedSize:'32x32'});
    const jobPath = 'https://studio.example.test/api/v1/generation-jobs/'+job.id;
    const authorized = new Request(jobPath,{headers:{'X-Luma-Job-Token':job.token}});
    const unknown = await getGenerationJob(new Request(jobPath),env,job.id,false);
    assert.equal(unknown.status,404);
    const status = await getGenerationJob(authorized,env,job.id,false);
    assert.equal((await status.json()).state,'succeeded');
    const image = await getGenerationJob(authorized,env,job.id,true);
    assert.deepEqual(new Uint8Array(await image.arrayBuffer()),resultBytes);
    // One remaining daily unit can be used after the last job releases concurrency.
    const final = await reserveOperation(env,request,'vision');
    assert.ok(!(final instanceof Response));
    const held = await reserveOperation(env,request,'standard');
    assert.equal(held.status,429);
    assert.equal((await held.json()).code,'daily_quota');
    await DB.prepare('UPDATE cloud_operation SET expires_at=? WHERE id=?').bind(Date.now()-1,job.id).run();
    assert.equal((await getGenerationJob(authorized,env,job.id,true)).status,410);
    await clearExpiredOperations(env);
    assert.equal(await BUCKET.get('edit-results/'+job.id),null);
    const spent = await DB.prepare('SELECT SUM(units) AS units FROM cloud_operation').first();
    assert.equal(spent.units,7);
  } finally {
    await runtime.dispose();
  }
});
