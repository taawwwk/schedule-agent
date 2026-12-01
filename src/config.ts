import { Platform } from 'react-native';

/**
 * 빌드에 들어가는 설정. 값은 .env.local의 EXPO_PUBLIC_* 변수에서 온다(docs/SETUP.md 참고).
 * 비밀 값(API 키, 토큰)은 여기에 두지 않는다. 그런 값은 사용자가 앱에서 입력하고
 * 기기 보안 저장소에만 저장한다.
 */

/**
 * 구글 OAuth 클라이언트 ID. 기기용(iOS/Android) 클라이언트는 비밀 값이 없고 플랫폼마다 따로 만든다.
 * 설정되지 않았으면 null.
 */
export function googleClientId(): string | null {
  const clientId = Platform.select({
    ios: process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID,
    android: process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID,
  });
  return clientId ? clientId : null;
}
