# Schedule Agent

LLM 에이전트 기반 개인 스케줄러. 요구사항 원문은 [docs/SPEC.md](docs/SPEC.md)에 있고, 그 문서가 기준이다.
Expo 관련 주의사항은 @AGENTS.md 를 따른다.

## 진행 방식
- SPEC의 "구현 순서"를 한 단계씩 진행한다. 단계가 끝나면 실행 가능한 상태로 두고, **다음 단계로 가기 전에 사용자 확인을 받는다.**
- 응답과 코드 주석, 화면 문자열은 한국어로 쓴다.

## 진행 상황
- [x] 1단계: 앱 뼈대, 로컬 DB, 할 일 추가/수정/삭제, 목록 뷰, 완료 체크 (기기 실행 확인은 사용자 몫)
- [ ] 2단계: 구글 계정 연결(여러 개), 일정 가져오기, 캘린더 뷰
- [ ] 3~9단계: SPEC 참고

## 확정된 기술 스택
- Expo(React Native) + TypeScript, expo-router. 개발은 Windows, iOS 빌드는 사용자의 Mac 또는 EAS Build.
- 로컬 DB: expo-sqlite + Drizzle ORM. 검증: zod. 다국어: i18next.
- 예정: 구글은 expo-auth-session(PKCE) + REST 직접 호출, iCloud는 CalDAV 직접 구현 + ical.js,
  LLM은 앱 공통 형식 + 어댑터(Anthropic, OpenAI 호환, 중계 서버 자리).

## 구조와 규칙
- `src/core/`: 순수 TypeScript. React Native, Expo, DB 드라이버를 import하지 않는다. (평가 스크립트가 Node에서 불러 쓴다.)
- `src/db/`: Drizzle 스키마, 마이그레이션 번들, 리포지토리 구현. 화면은 `client.ts`의 리포지토리와 `hooks.ts`만 쓴다.
- `src/entitlements/`: 기능 사용 가능 여부를 묻는 단일 지점. 새 기능은 `Feature`에 추가하고 `canUse()`를 거친다.
- `src/i18n/locales/ko.json`: 화면 문자열은 모두 여기에 둔다. 코드에 직접 쓰지 않는다.
- `src/platform/` (예정): 보안 저장소, 로컬 알림, 생체인증 래퍼. 화면과 로직에서 플랫폼 API를 직접 부르지 않는다.
- `src/providers/` (예정): `calendar/`(CalendarProvider 인터페이스와 구현체), `llm/`(LlmClient와 어댑터).

## DB 스키마를 바꿀 때
1. `src/db/schema.ts` 수정
2. `npm run db:generate` (drizzle-kit이 `drizzle/`에 SQL을 만들고, `scripts/bundle-migrations.mjs`가 `src/db/migrations.generated.ts`로 묶는다)
3. 이미 만든 마이그레이션 파일은 고치지 않는다. 항상 새 마이그레이션을 추가한다.

## 명령
```bash
npm run typecheck   # tsc --noEmit
npm run lint        # expo lint
npm test            # vitest (리포지토리는 better-sqlite3 메모리 DB로 실제 마이그레이션을 적용해 검증)
npx expo start      # 개발 서버
```
작업을 끝냈다고 말하기 전에 typecheck, lint, test를 모두 실행한다.

## 사용자 확인이 필요한 미결 사항
- 데이터 모델 보완안(sync_token, etag, 반복 일정 필드, 오프라인 변경 큐, 승인 카드 상태, 대화 요약, 동의 기록)은 제안만 한 상태다. 해당 단계에서 확인받고 추가한다.
- web_search에 쓸 검색 API는 8단계에서 정한다.
