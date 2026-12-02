import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';
import { MockAgent } from 'undici';
import { Miniflare } from 'miniflare';
import sharp from 'sharp';

const compiled = process.env.LUMA_QUEUE_TEST_BUNDLE;
if (!compiled) throw new Error('Set LUMA_QUEUE_TEST_BUNDLE to a compiled worker/api-entry.ts');
const script = await readFile(compiled, 'utf8');
const sql = await readFile(new URL('../drizzle/0000_cloud_operations.sql', import.meta.url), 'utf8');
const base = 'https://studio.example.test';

test('accepted edit finishes after HTTP response, withstands duplicate delivery and serves a private result', async () => {
  const jpeg = await sharp({ create: { width:48, height:32, channels:3, background:'#876b51' } }).jpeg().toBuffer();
  const transport = new MockAgent();
  transport.disableNetConnect();
  transport.get('https://service.pikso.art').intercept({ method:'POST', path:'/v1/images/edits' })
    .reply(200, { data:[{ b64_json:jpeg.toString('base64') }] }, { headers:{'content-type':'application/json'} }).delay(900);
  const runtime = new Miniflare({
    modules:true, script, d1Databases:['DB'], r2Buckets:['BUCKET'],
    compatibilityDate:'2026-05-15', cf:false, fetchMock:transport,
    bindings:{ PIKSO_API_KEY:'local-test', LUMA_CLOUD_DAILY_UNITS:'3' },
    queueProducers:{ LUMA_GENERATION_QUEUE:'luma-test' },
    queueConsumers:{ 'luma-test':{ maxBatchSize:1, maxBatchTimeout:1, maxRetries:1 } },
  });
  try {
    const DB = await runtime.getD1Database('DB');
    await DB.batch(sql.split('--> statement-breakpoint').filter(text=>text.trim()).map(text=>DB.prepare(text.trim())));
    assert.equal((await (await runtime.dispatchFetch(base+'/api/status')).json()).delivery,'queue');
    const job={id:randomUUID(),token:randomUUID()};
    const headers={ Origin:base, 'Idempotency-Key':job.id, 'X-Luma-Job-Token':job.token };
    const form=(finish='expressive')=>{
      const body=new FormData();
      for(const key of ['original','reference'])body.set(key,new Blob([jpeg],{type:'image/jpeg'}),key+'.jpg');
      body.set('recipe','noon-in-color');
      body.set('adjust','{"strength":60,"exposure":0,"temp":0}');
      body.set('width','48');
      body.set('height','32');
      body.set('finish',finish);
      body.set('revision','separation');
      return body;
    };
    const submit=async finish=>{
      const payload=new Response(form(finish));
      return runtime.dispatchFetch(base+'/api/generate',{method:'POST',
        headers:{...headers,'Content-Type':payload.headers.get('Content-Type')},body:await payload.arrayBuffer()});
    };
    const invalid=await submit('arbitrary prompt');
    assert.equal(invalid.status,400);
    assert.equal((await invalid.json()).code,'invalid_finish');
    const response=await submit();
    assert.equal(response.status,202,await response.clone().text());
    assert.equal((await response.json()).state,'queued');
    const duplicate=await submit();
    assert.equal(duplicate.status,409);
    const queue=await runtime.getQueueProducer('LUMA_GENERATION_QUEUE');
    await queue.send({id:job.id});
    // There is no open submission request or waiting browser connection at this point.
    const endpoint=base+'/api/v1/generation-jobs/'+job.id;
    let row;
    for(let i=0;i<50;i++){
      row=await DB.prepare('SELECT state,units FROM cloud_operation WHERE id=?').bind(job.id).first();
      if(row?.state==='succeeded'||row?.state==='failed')break;
      await delay(100);
    }
    assert.equal(row?.state,'succeeded');
    assert.equal(row.units,1);
    transport.assertNoPendingInterceptors();
    const image=await runtime.dispatchFetch(endpoint+'/result',{headers});
    assert.equal(image.status,200);
    assert.equal(image.headers.get('content-type'),'image/jpeg');
    assert.deepEqual(Buffer.from(await image.arrayBuffer()),jpeg);
    assert.equal((await runtime.dispatchFetch(endpoint+'/result')).status,404);
    const bucket=await runtime.getR2Bucket('BUCKET');
    for(let i=0;i<20&&await bucket.head('edit-inputs/'+job.id);i++)await delay(50);
    assert.equal(await bucket.head('edit-inputs/'+job.id),null);
    assert.equal((await (await runtime.dispatchFetch(endpoint,{headers})).json()).state,'succeeded');
  } finally {
    await runtime.dispose();
    await transport.close();
  }
});
