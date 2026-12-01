# Schedule Agent

LLM 비서가 일정과 할 일을 정리·조언·조율해주는 개인 스케줄러입니다.
요구사항은 [docs/SPEC.md](docs/SPEC.md), 개발 규칙과 진행 상황은 [CLAUDE.md](CLAUDE.md)를 보세요.

## 실행

```bash
npm install
npx expo start
```

터미널에 나온 QR 코드를 아이폰 카메라로 찍습니다. PC와 아이폰이 같은 Wi-Fi에 있어야 합니다.

구글 캘린더 연결에는 구글 OAuth 클라이언트와 개발 빌드가 필요합니다. [docs/SETUP.md](docs/SETUP.md)를 보세요.

## 점검

```bash
npm run typecheck
npm run lint
npm test
```
