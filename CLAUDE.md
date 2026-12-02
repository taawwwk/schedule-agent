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
- [x] 3단계: iCloud 연결(CalDAV) (코드 작성 완료, 기기 확인 대기. 실제 iCloud 서버 응답으로는 검증하지 못했다)
- [x] 4단계: 외부 일정 수정·삭제·생성의 원본 반영 (코드 작성 완료, 기기 확인 대기. 실제 캘린더에 쓰는 동작은 한 번도 실행해 보지 못했다)
- [x] 5단계: LLM 클라이언트(공통 형식 + 어댑터), 설정 화면, 동의 화면 (코드 작성 완료, 기기 확인 대기. 실제 LLM API는 한 번도 호출해 보지 못했다)
- [ ] 6단계: 전체 대화창(자연어 입력 → 구조화 → 승인 카드 → 생성), 평가 세트와 실행 스크립트
- [ ] 7~9단계: SPEC 참고

2~5단계는 사용자가 Mac에서 빌드해 기기에서 확인할 예정이다. 그 결과를 듣기 전에는 이 단계들이 실제로 동작한다고 가정하지 않는다.

## 확정된 기술 스택
- Expo(React Native) + TypeScript, expo-router. iOS 빌드는 사용자의 Mac 또는 EAS Build. 번들 ID는 `com.twkim.scheduleagent`.
- 로컬 DB: expo-sqlite + Drizzle ORM. 검증: zod. 다국어: i18next.
- 구글: expo-auth-session으로 로그인 화면만 띄우고, 토큰 교환·갱신과 Calendar API는 fetch로 직접 호출한다.
- 캘린더 뷰는 외부 라이브러리 없이 직접 만든 월 달력이다(`src/components/month-grid.tsx`).
- iCloud: CalDAV 클라이언트를 직접 구현했다(fetch + fast-xml-parser). iCalendar 해석과 반복 일정 펼치기는 ical.js. Apple ID와 앱 암호로 로그인한다.
- LLM: 앱 공통 형식 + 어댑터(Anthropic Messages API, OpenAI 호환 Chat Completions). SDK 없이 fetch로 직접 호출한다. Anthropic 공식 TypeScript SDK는 React Native를 지원하지 않는다. 기본 모델은 `claude-opus-5-5`이고 사용자가 설정에서 바꾼다.

## 구조와 규칙
- `src/core/`: 순수 TypeScript. React Native, Expo, DB 드라이버를 import하지 않는다. (평가 스크립트가 Node에서 불러 쓴다.)
  - `calendar-provider.ts`: 캘린더 제공자 공통 인터페이스. `agenda.ts`: 목록·캘린더 뷰의 날짜 계산.
- `src/db/`: Drizzle 스키마, 마이그레이션 번들, 리포지토리 구현, 화면용 훅(`hooks.ts`).
- `src/providers/calendar/<제공자>/`: CalendarProvider 구현체. 사용자에게 화면을 띄우는 파일(`connect-*.ts`)만 Expo에 의존하고, 나머지는 순수 TypeScript로 두어 Node에서 테스트한다.
- `src/sync/`: 순수 TypeScript.
  - `event-editor.ts`: 앱에서 일정을 만들고 고치고 지우는 지점. 로컬 캐시를 먼저 바꾸고 변경을 대기 큐(`pending_changes`)에 넣는다.
  - `sync-engine.ts`: 캘린더마다 대기 큐를 원본에 반영한 뒤 원본을 가져온다. `sync-controller.ts`: 실행과 진행 상태, 사용자 알림.
- `src/core/llm/`: LLM 공통 형식(`types.ts`: 메시지, 도구 정의, 도구 호출, 오류)과 연결 설정(`settings.ts`). `src/core/consent.ts`: AI 처리 동의.
- `src/providers/llm/`: 제공사별 어댑터와 `create-llm-client.ts`(설정에 맞는 클라이언트를 고르는 유일한 곳). 순수 TypeScript.
- `src/llm/llm-service.ts`: LLM 사용의 관문. 설정·동의·API 키를 다룬다. 순수 TypeScript.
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
- CalDAV(iCloud)는 반복 일정을 규칙째로 주므로 앱이 기간 안의 회차를 펼친다. 외부 ID는 자원 주소(href)이고, 회차는 `<href>#<원래 회차 시각>`이다. 동기화 토큰으로 ctag를 쓰며, ctag가 같으면 건너뛰고 다르면 기간 전체를 다시 받는다(바뀐 일정만 골라 받지는 않는다).

## 일정 쓰기 규칙
- 화면은 일정을 직접 원본에 쓰지 않는다. `services.ts`의 `createEvent`/`updateEvent`/`deleteEvent`를 부르면 로컬에 바로 반영되고, 원본 반영은 동기화가 한다. 오프라인이어도 성공한다.
- 한 일정에 대기 중인 변경은 하나만 둔다(나중 변경을 앞의 것에 합친다).
- 수정·삭제는 앱이 마지막으로 본 버전(`etag`)을 조건으로 보낸다. 그 사이 원본이 바뀌었으면 충돌이며, **원본을 우선**한다: 변경을 버리고, 그 캘린더를 전체 다시 가져와 화면을 되돌리고, 사용자에게 알린다.
- 반영 실패는 세 가지로 나눈다. 충돌·이미 삭제됨·서버 거부는 변경을 버리고 알린다. 그 밖(네트워크, 5xx, 429, 로그인 만료)은 변경을 남기고 다음 동기화에 다시 시도하며, 이때 그 캘린더는 가져오기도 건너뛴다(화면에 먼저 반영한 내용이 옛 값으로 덮이지 않게).
- 새 일정은 변경 ID를 키로 보내 다시 시도해도 중복 생성되지 않게 한다(구글: 일정 ID, CalDAV: 파일 이름과 UID).
- 반복 일정은 한 회차만 고치거나 지울 수 있다. 반복 전체 수정과 반복 일정 만들기는 없다.
- CalDAV는 자원 전체를 다시 쓰므로, 서버에서 받은 원문을 바탕으로 필요한 속성만 바꾼다(`ical-write.ts`). 한 회차를 고치면 같은 반복 일정의 다른 회차도 버전이 바뀐다(`seriesEtag`).
- 읽기 전용 캘린더(`readOnly`)의 일정은 고칠 수 없고, 새 일정의 캘린더 목록에도 나오지 않는다.

## LLM 규칙
- LLM을 부르는 코드는 반드시 `services.ts`의 `llmService.getClient()`로 클라이언트를 얻는다. 사용자가 AI 처리에 동의하지 않았거나 키가 없으면 `LlmUnavailableError`가 난다. 어댑터를 직접 만들어 쓰지 않는다.
- API 키는 기기 보안 저장소에만 둔다(`llm.api-key.<제공사>`). DB, 로그, 코드, 빌드에 넣지 않는다. 화면에도 다시 불러오지 않고 저장 여부만 보여준다.
- 연결 설정(제공사, 주소, 모델, 경로)과 동의 기록은 `settings` 테이블에 JSON으로 둔다.
- 고지문(`ko.json`의 `consent.*`)에서 전송 데이터의 범위나 보내는 곳이 달라지면 `LLM_CONSENT_VERSION`을 올린다. 그러면 사용자에게 다시 묻는다.
- 공통 형식의 `providerState`는 어댑터가 응답 원문을 보관하는 자리다. 한 번의 응답 생성(도구 호출을 주고받는 동안) 안에서만 그대로 되돌려 보내고, DB에는 저장하지 않는다.
- Claude의 추론 블록은 그것이 만들어진 대화에 묶여 있다. 그래서 **한 번의 응답 생성 동안에는 시스템 지시, 도구 목록, 앞선 메시지를 바꾸지 않고 뒤에 덧붙이기만 한다.** 시스템 지시에 넣는 현재 시각도 그 동안에는 고정한다. 새 사용자 차례를 시작할 때는 저장해 둔 글만으로 대화를 다시 만들어도 된다(추론 블록을 싣지 않으므로).
- Claude Opus 5.5 등 최신 모델의 제약: 특정 도구를 강제로 부르게 할 수 없다(`tool_choice`는 자동만). 추론을 끌 수 없다. `temperature` 같은 샘플링 매개변수는 보내면 오류다. 응답 형식은 `strict` 도구 정의와 앱의 스키마 검증으로 보장한다.
- 응답의 `stopReason`을 먼저 확인한다. `refusal`이면 내용이 비어 있을 수 있고, `max_tokens`이면 도구 인자가 잘렸을 수 있으니 도구를 실행하지 않는다.
- Claude API의 요청 형식을 바꿀 때는 기억에 의존하지 말고 `claude-api` 스킬의 문서를 확인한다.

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
- 일정 쓰기에서 아직 없는 것: 반복 일정 전체 수정, 반복 일정 만들기, 일정을 다른 캘린더로 옮기기, 일정의 시간대 지정(새 일정은 구글에는 기기 시간대로, iCloud에는 UTC로 기록된다).
- 온라인 복귀를 감지해 바로 동기화하지는 않는다. 앱 실행, 앱을 다시 앞으로 가져올 때, 당겨서 새로고침, 일정 변경 직후에 동기화한다.
- LLM에서 아직 없는 것: 응답 스트리밍(지금은 응답이 다 만들어진 뒤 한 번에 받는다. React Native에서는 `expo/fetch`가 필요하다), 중계 서버 경유(설정 항목만 있고 고를 수 없다), 프롬프트 캐싱.
- iOS는 암호화되지 않은 http 주소로의 연결을 기본적으로 막는다. 자체 호스팅 모델 서버를 http로 쓸 때 기기에서 연결되는지 확인이 필요하다.
- 데이터 모델 보완안 중 남은 것(참석자 여부, 승인 카드 상태, 대화 요약)은 해당 단계에서 사용자 확인을 받고 추가한다. 앱 내부 설정을 담는 보조 테이블(`settings` 등)은 만들고 나서 알린다.
- web_search에 쓸 검색 API는 8단계에서 정한다.
