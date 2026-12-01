import assert from 'node:assert/strict';
import { test } from 'node:test';
import { apiPaths } from '../domain/api-contract';
import api from '../worker/api-entry';
import { routeApi } from '../worker/api';

const publicOrigin = 'https://studio.example.test';
const backendOrigin = 'https://backend.example.test';

test('standalone and embedded entry points share the capability contract without making provider calls', async () => {
  for (const [path, expected] of [
    [apiPaths.status, { ready: false, requiresSignIn: false }],
    [apiPaths.copilotConfig, { cloud: false, model: null }],
  ] as const) {
    const request = new Request(publicOrigin + path);
    for (const response of [await api.fetch(request, {}), await routeApi(request, {})]) {
      assert.ok(response);
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('cache-control'), 'private, no-store');
      assert.deepEqual(await response.json(), expected);
    }
  }
  const request = new Request(publicOrigin + '/studies');
  assert.equal(routeApi(request, {}), undefined);
  assert.equal((await api.fetch(request, {})).status, 404);
});

test('write routes keep their origin policy when forwarded to a separate backend', async () => {
  for (const path of [apiPaths.generate, apiPaths.copilotVision]) {
    const submit = new Request(backendOrigin + path, { method: 'POST', headers: { Origin: publicOrigin } });
    assert.equal((await api.fetch(submit, {})).status, 403);
    assert.equal((await api.fetch(submit, { LUMA_PUBLIC_ORIGIN: publicOrigin })).status, 503);
  }
});
