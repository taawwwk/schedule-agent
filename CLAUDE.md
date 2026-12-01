# Schedule Agent

LLM 에이전트 기반 개인 스케줄러. 요구사항 원문은 [docs/SPEC.md](docs/SPEC.md)에 있고, 그 문서가 기준이다.
Expo 관련 주의사항은 @AGENTS.md 를 따른다.

## 진행 방식
- SPEC의 "구현 순서"를 한 단계씩 진행한다. 단계가 끝나면 실행 가능한 상태로 두고, **다음 단계로 가기 전에 사용자 확인을 받는다.**
- 단계마다 브랜치를 만든다(`feat/stepN-...`). 커밋은 사용자가 요청할 때 한다.
- 응답과 코드 주석, 화면 문자열은 한국어로 쓴다.
- 개발은 Windows에서 하므로 iOS 앱을 직접 띄워 볼 수 없다. typecheck, lint, test, `npx expo export --platform ios`까지 확인하고, 기기 동작 확인은 사용자에게 맡긴다. 확인하지 못한 것은 그렇다고 말한다.

## 진행 상황
- [x] 1단계: 앱 뼈대, 로컬 DB, 할 일 추가/수정/삭제, 목록 뷰, 완료 체크 (사용자가 기기에서 확인함)
- [x] 2단계: 구글 계정 연결(여러 개), 일정 가져오기, 캘린더 뷰 (코드 작성 완료, 기기 확인 대기)
- [ ] 3단계: iCloud 연결(CalDAV)
- [ ] 4~9단계: SPEC 참고

## 확정된 기술 스택
- Expo(React Native) + TypeScript, expo-router. iOS 빌드는 사용자의 Mac 또는 EAS Build. 번들 ID는 `com.twkim.scheduleagent`.
- 로컬 DB: expo-sqlite + Drizzle ORM. 검증: zod. 다국어: i18next.
- 구글: expo-auth-session으로 로그인 화면만 띄우고, 토큰 교환·갱신과 Calendar API는 fetch로 직접 호출한다.
- 캘린더 뷰는 외부 라이브러리 없이 직접 만든 월 달력이다(`src/components/month-grid.tsx`).
- 예정: iCloud는 CalDAV 직접 구현 + ical.js, LLM은 앱 공통 형식 + 어댑터(Anthropic, OpenAI 호환, 중계 서버 자리).

## 구조와 규칙
- `src/core/`: 순수 TypeScript. React Native, Expo, DB 드라이버를 import하지 않는다. (평가 스크립트가 Node에서 불러 쓴다.)
  - `calendar-provider.ts`: 캘린더 제공자 공통 인터페이스. `agenda.ts`: 목록·캘린더 뷰의 날짜 계산.
- `src/db/`: Drizzle 스키마, 마이그레이션 번들, 리포지토리 구현, 화면용 훅(`hooks.ts`).
- `src/providers/calendar/<제공자>/`: CalendarProvider 구현체. 사용자에게 화면을 띄우는 파일(`connect-*.ts`)만 Expo에 의존하고, 나머지는 순수 TypeScript로 두어 Node에서 테스트한다.
- `src/sync/`: 외부 캘린더 → 로컬 캐시 동기화(`sync-engine.ts`)와 진행 상태(`sync-controller.ts`). 순수 TypeScript.
- `src/platform/`: 플랫폼 기능 래퍼. 인터페이스(`secure-storage.ts`)와 기기 구현(`*.device.ts`)을 나눈다. 화면과 로직에서 플랫폼 API를 직접 부르지 않는다.
- `src/services.ts`: 조립 지점. 화면은 여기서 내보내는 함수, `db/hooks.ts`, `db/client.ts`의 리포지토리만 쓴다.
- `src/entitlements/`: 기능 사용 가능 여부를 묻는 단일 지점. 새 기능은 `Feature`에 추가하고 `canUse()`를 거친다.
- `src/i18n/locales/ko.json`: 화면 문자열은 모두 여기에 둔다. 코드에 직접 쓰지 않는다.
- `src/config.ts`: 빌드에 들어가는 설정(`EXPO_PUBLIC_*`). 비밀 값은 두지 않는다.

## 데이터 규칙
- 일정(event)의 원본은 외부 캘린더다. 동기화는 원격에서 온 필드(제목, 시각, 종일 여부)만 덮어쓰고, 앱 전용 메타데이터(중요도, 상태, 메모)는 유지한다.
- 종일 일정의 `startAt`/`endAt`은 UTC 자정으로 저장하고 UTC 날짜로 해석한다(`endAt`은 마지막 날의 다음 날). 그 밖의 시각은 기기 로컬 시간대로 표시한다.
- 반복 일정은 제공자가 펼쳐 준 개별 회차를 각각 한 행으로 캐시한다(`recurringEventId`로 원본을 가리킨다).
- 동기화 기간은 석 달 전부터 1년 뒤까지다. 증분 동기화 토큰이 있어도 7일마다 전체를 다시 가져온다.

## DB 스키마를 바꿀 때
1. `src/db/schema.ts` 수정
2. `npm run db:generate` (drizzle-kit이 `drizzle/`에 SQL을 만들고, `scripts/bundle-migrations.mjs`가 `src/db/migrations.generated.ts`로 묶는다)
3. 이미 만든 마이그레이션 파일은 고치지 않는다. 항상 새 마이그레이션을 추가한다.

## 명령
```bash
npm run typecheck   # tsc --noEmit
npm run lint        # expo lint
npm test            # vitest (리포지토리와 동기화는 better-sqlite3 메모리 DB에 실제 마이그레이션을 적용해 검증)
npx expo start      # 개발 서버
```
작업을 끝냈다고 말하기 전에 typecheck, lint, test를 모두 실행한다.

## 미결 사항
- **iCloud 키체인 동기화가 아직 없다.** expo-secure-store에 `kSecAttrSynchronizable` 옵션이 없어서 자격 증명이 그 기기에만 저장된다. SPEC 요구사항이므로 iOS용 네이티브 모듈로 `src/platform/secure-storage.device.ts`를 교체해야 한다. Mac에서 빌드해 확인할 수 있을 때 진행한다.
- 안드로이드: 탭 아이콘(drawable)과 구글 OAuth 클라이언트(안드로이드 유형, 리디렉션 방식)가 아직 없다.
- 기본 캘린더 선택(`is_default`)과 읽기 전용 캘린더 구분은 4단계에서 다룬다.
- 데이터 모델 보완안 중 남은 것(etag, 참석자 여부, 오프라인 변경 큐, 승인 카드 상태, 대화 요약, 동의 기록)은 해당 단계에서 사용자 확인을 받고 추가한다.
- web_search에 쓸 검색 API는 8단계에서 정한다.
