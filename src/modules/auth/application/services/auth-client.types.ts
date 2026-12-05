import type { IClientInfo } from '@/core/index.js';

export interface AuthClientContext extends IClientInfo {
  deviceId?: string;
}
