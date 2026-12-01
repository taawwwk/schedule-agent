import { useSyncExternalStore } from 'react';

import { syncController } from '@/services';
import type { SyncState } from '@/sync/sync-controller';

/** 동기화 진행 상태와 계정별 마지막 결과. */
export function useSyncState(): SyncState {
  return useSyncExternalStore(syncController.subscribe, syncController.getState);
}
