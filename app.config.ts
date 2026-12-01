import type { ConfigContext, ExpoConfig } from 'expo/config';

/**
 * app.json에 환경 변수로 정해지는 값을 더한다.
 * 구글 로그인이 끝나면 `com.googleusercontent.apps.<클라이언트 ID 앞부분>:/oauthredirect`로
 * 돌아오므로, 그 URL 스킴을 앱에 등록해야 한다(docs/SETUP.md 참고).
 */
export default ({ config }: ConfigContext): ExpoConfig => {
  const schemes = ['scheduleagent'];

  const googleIosClientId = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;
  if (googleIosClientId) {
    // src/providers/calendar/google/google-oauth.ts의 googleRedirectScheme과 같은 규칙이다.
    schemes.push(googleIosClientId.split('.').reverse().join('.'));
  }

  return {
    ...config,
    name: config.name ?? 'Schedule Agent',
    slug: config.slug ?? 'schedule-agent',
    scheme: schemes,
  };
};
