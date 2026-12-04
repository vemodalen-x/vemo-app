import { apiPaths } from '../domain/api-contract';
import { clearExpiredOperations, cloudReady, getGenerationJob, type CloudEnv } from './cloud-budget';
import { images } from './images';
import { vision } from './vision';

export type ApiEnv = CloudEnv & {
  LUMA_COPILOT_CLOUD?: string;
  LUMA_COMPOSITION_MODEL?: string;
  LUMA_PUBLIC_ORIGIN?: string;
};

export function routeApi(request: Request, env: ApiEnv, context?: Pick<ExecutionContext, 'waitUntil'>) {
  const { pathname } = new URL(request.url);
  if (pathname.startsWith(apiPaths.generationJobs + '/')) {
    const [id, file, extra] = pathname.slice(apiPaths.generationJobs.length + 1).split('/');
    if (!extra && (!file || file === 'result')) return getGenerationJob(request, env, id, !!file);
  }
  switch (pathname) {
    case apiPaths.status:
      return images(request, env, env.LUMA_PUBLIC_ORIGIN);
    case apiPaths.generate:
      if (request.headers.get('Origin') === (env.LUMA_PUBLIC_ORIGIN ?? new URL(request.url).origin) && context && Math.random() < .1) {
        context.waitUntil(clearExpiredOperations(env).catch(() => {}));
      }
      return images(request, env, env.LUMA_PUBLIC_ORIGIN);
    case apiPaths.copilotVision:
    case apiPaths.copilotConfig:
      return vision(request, env.PIKSO_API_KEY, env.LUMA_COPILOT_CLOUD !== '0' && cloudReady(env), env.LUMA_PUBLIC_ORIGIN, env, env.LUMA_COMPOSITION_MODEL);
    default:
      return undefined;
  }
}
