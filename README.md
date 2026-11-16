# Schedule Agent

LLM 비서가 일정과 할 일을 정리·조언·조율해주는 개인 스케줄러입니다.
요구사항은 [docs/SPEC.md](docs/SPEC.md), 개발 규칙과 진행 상황은 [CLAUDE.md](CLAUDE.md)를 보세요.

## 실행

```bash
npm install
npx expo start
```

- **아이폰(Expo Go):** App Store에서 Expo Go를 설치하고, 터미널에 나온 QR 코드를 카메라로 찍습니다. PC와 아이폰이 같은 Wi-Fi에 있어야 합니다.
- **Mac(시뮬레이터 또는 개발 빌드):** 프로젝트를 Mac으로 가져와 `npx expo run:ios`를 실행합니다.

## 점검

```bash
npm run typecheck
npm run lint
npm test
```
