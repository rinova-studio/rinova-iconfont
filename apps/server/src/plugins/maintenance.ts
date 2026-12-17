import type { FastifyInstance } from 'fastify';
import { AppError } from '../errors.js';

const MAINTENANCE_ERROR_CODE = 'SITE_RESTORING';

let maintenanceMode = false;

export function isMaintenanceMode(): boolean {
  return maintenanceMode;
}

export function setMaintenanceMode(active: boolean): void {
  maintenanceMode = active;
}

export function registerMaintenanceGuard(app: FastifyInstance): void {
  app.addHook('onRequest', async (request) => {
    if (!maintenanceMode) {
      return;
    }
    const pathname = request.url.split('?')[0] ?? '';
    if (!pathname.startsWith('/api/') || pathname === '/api/health') {
      return;
    }
    throw new AppError(
      503,
      MAINTENANCE_ERROR_CODE,
      '站点正在恢复备份，请稍后刷新重试',
    );
  });
}
