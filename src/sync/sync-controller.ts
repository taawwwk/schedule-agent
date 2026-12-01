import { syncAllAccounts, type AccountSyncResult, type SyncDeps } from './sync-engine';

export interface SyncState {
  syncing: boolean;
  /** 계정별 마지막 동기화 결과. */
  results: Readonly<Record<string, AccountSyncResult>>;
}

/**
 * 동기화 실행과 진행 상태를 한곳에서 관리한다.
 * 화면은 subscribe/getState로 상태를 읽는다(useSyncExternalStore와 맞는 형태).
 */
export function createSyncController(deps: SyncDeps) {
  let state: SyncState = { syncing: false, results: {} };
  const listeners = new Set<() => void>();
  let running: Promise<void> | null = null;
  let rerunRequested = false;

  const setState = (next: SyncState) => {
    state = next;
    listeners.forEach((listener) => listener());
  };

  const run = async (): Promise<void> => {
    setState({ ...state, syncing: true });
    try {
      do {
        rerunRequested = false;
        const results = await syncAllAccounts(deps);
        setState({
          syncing: true,
          results: Object.fromEntries(results.map((result) => [result.accountId, result])),
        });
      } while (rerunRequested);
    } finally {
      running = null;
      setState({ ...state, syncing: false });
    }
  };

  return {
    getState: () => state,

    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    /**
     * 모든 계정을 동기화한다. 이미 진행 중이면 끝난 뒤 한 번 더 돌도록 예약하고
     * 같은 Promise를 돌려준다(진행 중에 계정이 추가된 경우를 놓치지 않기 위해).
     */
    syncNow(): Promise<void> {
      if (running) {
        rerunRequested = true;
        return running;
      }
      running = run();
      return running;
    },

    /** 연결을 해제한 계정의 결과를 지운다. */
    forget(accountId: string) {
      const { [accountId]: _removed, ...rest } = state.results;
      setState({ ...state, results: rest });
    },
  };
}

export type SyncController = ReturnType<typeof createSyncController>;
