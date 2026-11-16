import { getLocales } from 'expo-localization';
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';

import ko from './locales/ko.json';

/**
 * 화면 문자열은 코드에 직접 쓰지 않고 locales/*.json에 둔다.
 * 언어를 추가하려면 JSON 파일을 만들고 아래 resources에 등록한다.
 */
export const DEFAULT_LANGUAGE = 'ko';

const resources = {
  ko: { translation: ko },
} as const;

declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: 'translation';
    resources: (typeof resources)[typeof DEFAULT_LANGUAGE];
  }
}

const deviceLanguage = getLocales()[0]?.languageCode ?? DEFAULT_LANGUAGE;

// i18next 기본 인스턴스의 메서드를 쓰는 것이 맞다.
// eslint-disable-next-line import/no-named-as-default-member
i18n.use(initReactI18next).init({
  resources,
  lng: deviceLanguage in resources ? deviceLanguage : DEFAULT_LANGUAGE,
  fallbackLng: DEFAULT_LANGUAGE,
  interpolation: { escapeValue: false },
});

export default i18n;
