import { apiPaths } from '../domain/api-contract';
import { images } from './images';
import { vision } from './vision';

export type ApiEnv = {
  PIKSO_API_KEY?: string;
  LUMA_COPILOT_CLOUD?: string;
  LUMA_PUBLIC_ORIGIN?: string;
};

export function routeApi(request: Request, env: ApiEnv) {
  const { pathname } = new URL(request.url);
  switch (pathname) {
    case apiPaths.status:
    case apiPaths.generate:
      return images(request, env.PIKSO_API_KEY, env.LUMA_PUBLIC_ORIGIN);
    case apiPaths.copilotVision:
    case apiPaths.copilotConfig:
      return vision(request, env.PIKSO_API_KEY, env.LUMA_COPILOT_CLOUD !== '0', env.LUMA_PUBLIC_ORIGIN);
    default:
      return undefined;
  }
}
