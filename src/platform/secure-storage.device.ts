import * as SecureStore from 'expo-secure-store';

import type { SecureStorage } from './secure-storage';

// 기기를 한 번 잠금 해제한 뒤에는 앱이 뒤에서 동기화할 때도 읽을 수 있어야 한다.
const OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK,
};

/**
 * iOS 키체인 / Android Keystore에 저장하는 구현.
 *
 * TODO(iCloud 키체인 동기화): expo-secure-store에는 kSecAttrSynchronizable 옵션이 없어서
 * 지금은 이 기기에만 저장된다. 새 아이폰에서도 계정 연결이 유지되게 하려면
 * iOS용 구현을 작은 네이티브 모듈로 바꿔야 한다. 이 파일만 교체하면 된다.
 */
export const deviceSecureStorage: SecureStorage = {
  get: (key) => SecureStore.getItemAsync(key, OPTIONS),
  set: (key, value) => SecureStore.setItemAsync(key, value, OPTIONS),
  delete: (key) => SecureStore.deleteItemAsync(key, OPTIONS),
};
