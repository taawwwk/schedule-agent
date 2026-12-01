import {
  AuthExpiredError,
  SyncTokenExpiredError,
  type CalendarProvider,
  type SyncWindow,
} from '../core/calendar-provider';
import type { Account, Calendar } from '../core/models';
import type { AccountRepository, CalendarRepository, ItemRepository } from '../core/repositories';

/**
 * 외부 캘린더 → 로컬 캐시 동기화. 순수 TypeScript라 Node 테스트에서도 돌아간다.
 * 일정의 원본은 외부 캘린더이므로, 가져온 값으로 캐시를 덮어쓴다.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

/** 가져오는 기간: 석 달 전부터 1년 뒤까지. */
export const SYNC_PAST_DAYS = 92;
export const SYNC_FUTURE_DAYS = 366;

/**
 * 전체 동기화를 다시 하는 주기. 증분 동기화는 처음에 정한 기간 안에서만 변경을 알려주므로,
 * 기간이 오늘을 따라 움직이도록 주기적으로 전체를 다시 가져온다.
 */
export const FULL_SYNC_INTERVAL_MS = 7 * DAY_MS;

export function syncWindow(now: Date): SyncWindow {
  return {
    from: new Date(now.getTime() - SYNC_PAST_DAYS * DAY_MS),
    to: new Date(now.getTime() + SYNC_FUTURE_DAYS * DAY_MS),
  };
}

export type AccountSyncResult =
  | { accountId: string; ok: true }
  /** auth: 계정을 다시 연결해야 한다. other: 네트워크 등 일시적일 수 있는 오류. */
  | { accountId: string; ok: false; reason: 'auth' | 'other'; message: string };

export interface SyncDeps {
  accounts: AccountRepository;
  calendars: CalendarRepository;
  items: ItemRepository;
  providerFor: (account: Account) => CalendarProvider;
  now: () => Date;
}

async function syncCalendar(deps: SyncDeps, provider: CalendarProvider, calendar: Calendar) {
  const now = deps.now();
  const fullSyncDue =
    calendar.fullSyncedAt === null ||
    now.getTime() - calendar.fullSyncedAt.getTime() >= FULL_SYNC_INTERVAL_MS;

  if (calendar.syncToken && !fullSyncDue) {
    try {
      const changes = await provider.fetchEventChanges(calendar.externalId, calendar.syncToken);
      await deps.items.applyCalendarEventChanges(
        calendar.id,
        changes.upserted,
        changes.deletedExternalIds,
      );
      await deps.calendars.setSyncState(calendar.id, { syncToken: changes.nextSyncToken });
      return;
    } catch (error) {
      if (!(error instanceof SyncTokenExpiredError)) throw error;
      // 토큰이 만료되었으면 아래에서 전체를 다시 가져온다.
    }
  }

  const all = await provider.fetchAllEvents(calendar.externalId, syncWindow(now));
  await deps.items.replaceCalendarEvents(calendar.id, all.upserted);
  await deps.calendars.setSyncState(calendar.id, {
    syncToken: all.nextSyncToken,
    fullSyncedAt: now,
  });
}

export async function syncAccount(deps: SyncDeps, account: Account): Promise<AccountSyncResult> {
  try {
    const provider = deps.providerFor(account);
    const calendars = await deps.calendars.reconcile(account.id, await provider.listCalendars());

    // 표시를 끈 캘린더는 가져오지 않는다. 다시 켜면 그때 동기화한다.
    for (const calendar of calendars.filter((c) => c.visible)) {
      await syncCalendar(deps, provider, calendar);
    }

    await deps.accounts.markSynced(account.id, deps.now());
    return { accountId: account.id, ok: true };
  } catch (error) {
    return {
      accountId: account.id,
      ok: false,
      reason: error instanceof AuthExpiredError ? 'auth' : 'other',
      message: error instanceof Error ? error.message : String(error),
    };
  }
}

/** 연결된 모든 계정을 동기화한다. 한 계정이 실패해도 나머지는 계속한다. */
export async function syncAllAccounts(deps: SyncDeps): Promise<AccountSyncResult[]> {
  const accounts = await deps.accounts.list();
  return Promise.all(accounts.map((account) => syncAccount(deps, account)));
}
