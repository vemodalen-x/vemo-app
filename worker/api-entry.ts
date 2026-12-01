import { routeApi, type ApiEnv } from './api';
import { maintainGenerationQueue, processGenerationQueue } from './generation-queue';

export default {
  queue(batch: MessageBatch<{ id: string }>, env: ApiEnv) {
    return processGenerationQueue(batch, env);
  },
  scheduled(_event: ScheduledController, env: ApiEnv, ctx: ExecutionContext) {
    ctx.waitUntil(maintainGenerationQueue(env));
  },
  fetch(request: Request, env: ApiEnv, ctx?: ExecutionContext) {
    return routeApi(request, env, ctx) ?? Response.json(
      { error: '接口不存在。' },
      { status: 404, headers: { 'Cache-Control': 'private, no-store' } },
    );
  },
};
