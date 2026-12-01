import { routeApi, type ApiEnv } from './api';

export default {
  fetch(request: Request, env: ApiEnv, ctx?: ExecutionContext) {
    return routeApi(request, env, ctx) ?? Response.json(
      { error: '接口不存在。' },
      { status: 404, headers: { 'Cache-Control': 'private, no-store' } },
    );
  },
};
