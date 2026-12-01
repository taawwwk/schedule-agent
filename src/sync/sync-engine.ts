import {
  AuthExpiredError,
  EventConflictError,
  EventGoneError,
  RemoteWriteRejectedError,
  SyncTokenExpiredError,
  type CalendarProvider,
  type SyncWindow,
} from '../core/calendar-provider';
import type { Account, Calendar, PendingChange } from '../core/models';
import type {
  AccountRepository,
  CalendarRepository,
  ItemRepository,
  PendingChangeRepository,
} from '../core/repositories';

/**
 * 외부 캘린더와 로컬 캐시의 동기화. 순수 TypeScript라 Node 테스트에서도 돌아간다.
 *
 * 캘린더마다 두 단계를 거친다.
 * 1. 반영: 앱에서 한 변경(대기 큐)을 원본 캘린더에 보낸다.
 * 2. 가져오기: 원본의 내용으로 캐시를 덮어쓴다. 일정의 원본은 외부 캘린더다.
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

/**
 * 앱에서 한 변경을 원본에 반영하지 못하고 버린 경우 사용자에게 알릴 내용.
 * - conflict: 그 사이 다른 곳에서 일정이 바뀌었다. 원본의 최신 값을 따른다.
 * - gone: 고치려던 일정이 원본에서 이미 지워졌다.
 * - rejected: 서버가 변경을 거부했다(권한 없음 등).
 */
export interface SyncNotice {
  kind: 'conflict' | 'gone' | 'rejected';
  changeKind: PendingChange['kind'];
  title: string;
}

export interface SyncDeps {
  accounts: AccountRepository;
  calendars: CalendarRepository;
  items: ItemRepository;
  pending: PendingChangeRepository;
  providerFor: (account: Account) => CalendarProvider;
  now: () => Date;
  onNotice?: (notice: SyncNotice) => void;
}

async function sendChange(
  deps: SyncDeps,
  provider: CalendarProvider,
  calendar: Calendar,
  change: PendingChange,
): Promise<void> {
  const target = {
    externalId: change.externalId ?? '',
    recurringEventId: change.recurringEventId,
    etag: change.baseEtag,
  };

  /** 회차 하나를 바꿔 반복 일정 전체의 버전이 달라졌으면, 다른 회차와 대기 중인 변경에도 알린다. */
  const propagateSeriesEtag = async (seriesEtag: string | null | undefined) => {
    if (seriesEtag === undefined || !change.recurringEventId) return;
    await deps.items.setSeriesEtag(calendar.id, change.recurringEventId, seriesEtag);
    await deps.pending.rebaseSeries(calendar.id, change.recurringEventId, seriesEtag);
  };

  if (change.kind === 'delete') {
    const result = await provider.deleteEvent(calendar.externalId, target);
    await propagateSeriesEtag(result.seriesEtag);
    return;
  }

  if (!change.draft || !change.itemId) throw new RemoteWriteRejectedError('change has no content');
  const written =
    change.kind === 'create'
      ? await provider.createEvent(calendar.externalId, change.draft, change.id)
      : await provider.updateEvent(calendar.externalId, target, change.draft);

  await propagateSeriesEtag(written.seriesEtag);
  await deps.items.markEventSynced(change.itemId, written);
}

/**
 * 캘린더의 대기 중인 변경을 만든 순서대로 원본에 반영한다.
 *
 * - 성공하면 큐에서 지운다.
 * - 충돌, 이미 사라짐, 거부는 다시 시도해도 소용없으므로 변경을 버리고 사용자에게 알린다.
 *   화면에 먼저 반영해 둔 내용을 되돌리기 위해 그 캘린더를 전체 다시 가져오게 한다.
 * - 그 밖의 오류(네트워크, 서버 장애, 로그인 만료)는 변경을 남겨 두고 오류를 던진다.
 *   이때는 가져오기도 하지 않는다. 가져오면 화면에 먼저 반영해 둔 내용이 옛 값으로 덮인다.
 */
async function pushCalendarChanges(
  deps: SyncDeps,
  provider: CalendarProvider,
  calendar: Calendar,
): Promise<{ dropped: boolean }> {
  let dropped = false;

  // 하나를 반영하면 뒤따르는 변경의 기준 버전이 바뀔 수 있어서, 매번 큐의 맨 앞을 다시 읽는다.
  for (;;) {
    const [change] = await deps.pending.listByCalendar(calendar.id);
    if (!change) break;

    try {
      await sendChange(deps, provider, calendar, change);
    } catch (error) {
      const kind =
        error instanceof EventConflictError
          ? 'conflict'
          : error instanceof EventGoneError
            ? 'gone'
            : error instanceof RemoteWriteRejectedError
              ? 'rejected'
              : null;

      if (kind === null) {
        await deps.pending.recordFailure(
          change.id,
          error instanceof Error ? error.message : String(error),
        );
        throw error;
      }

      // 알릴 필요가 없는 경우: 지우려던 일정이 이미 없다(결과가 같다). 만들려던 일정이 이미 있다
      // (앞선 시도가 실제로는 성공했던 것이고, 아래 전체 가져오기로 그 일정이 들어온다).
      const silent =
        (kind === 'gone' && change.kind === 'delete') ||
        (kind === 'conflict' && change.kind === 'create');
      if (!silent) {
        deps.onNotice?.({ kind, changeKind: change.kind, title: change.title });
      }
      // 원본에 만들지 못한 새 일정은 가져오기로 되돌릴 수 없으니 여기서 지운다.
      if (change.kind === 'create' && change.itemId) await deps.items.delete(change.itemId);
      dropped = true;
    }

    await deps.pending.delete(change.id);
  }

  return { dropped };
}

async function pullCalendar(
  deps: SyncDeps,
  provider: CalendarProvider,
  calendar: Calendar,
  forceFull: boolean,
) {
  const now = deps.now();
  const fullSyncDue =
    forceFull ||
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

    for (const calendar of calendars) {
      const { dropped } = await pushCalendarChanges(deps, provider, calendar);
      // 표시를 끈 캘린더는 가져오지 않는다. 다시 켜면 그때 동기화한다.
      if (calendar.visible) await pullCalendar(deps, provider, calendar, dropped);
      // 숨긴 캘린더는 다시 켤 때 전체를 가져와 되돌리도록 토큰을 지워 둔다.
      else if (dropped) await deps.calendars.setSyncState(calendar.id, { syncToken: null });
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
