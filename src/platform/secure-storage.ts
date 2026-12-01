/**
 * 기기 보안 저장소 인터페이스. OAuth 토큰, 앱 암호, API 키처럼 민감한 값만 여기에 둔다.
 * 화면과 로직은 이 인터페이스만 쓰고, 플랫폼 구현(iOS 키체인, Android Keystore)은
 * secure-storage.device.ts에 격리한다.
 */
export interface SecureStorage {
  get(key: string): Promise<string | null>;
  /** key에는 영문자, 숫자, `.`, `-`, `_`만 쓸 수 있다. */
  set(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
}

/** 테스트용 메모리 구현. */
export function createMemorySecureStorage(): SecureStorage {
  const values = new Map<string, string>();
  return {
    async get(key) {
      return values.get(key) ?? null;
    },
    async set(key, value) {
      values.set(key, value);
    },
    async delete(key) {
      values.delete(key);
    },
  };
}
