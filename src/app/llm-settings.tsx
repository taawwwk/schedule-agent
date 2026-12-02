import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, StyleSheet, Switch, TextInput, View } from 'react-native';

import { ConsentPoints } from '@/components/consent-notice';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import {
  LLM_PROVIDER_DEFAULTS,
  LLM_PROVIDERS,
  LLM_ROUTES,
  llmSettingsSchema,
  type LlmProvider,
  type LlmSettings,
} from '@/core/llm/settings';
import { useLlmConsent, useLlmSettings } from '@/hooks/use-llm';
import { useTheme } from '@/hooks/use-theme';
import { requiresApiKey, type LlmConnectionTestResult } from '@/llm/llm-service';
import { llmService } from '@/services';

type Notice =
  | { kind: 'saved' }
  | { kind: 'invalid' }
  | { kind: 'saveError' }
  | { kind: 'test'; result: LlmConnectionTestResult };

/** AI 비서 설정: 동의, 제공사, 주소, 모델, API 키, 연결 테스트. */
export default function LlmSettingsScreen() {
  const { loaded, settings } = useLlmSettings();
  // 저장된 설정을 읽은 뒤에 폼을 만든다. 폼의 초깃값이 저장된 값이어야 하기 때문이다.
  if (!loaded) return null;
  return <LlmSettingsForm saved={settings} />;
}

function LlmSettingsForm({ saved }: { saved: LlmSettings }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const consent = useLlmConsent();

  const [form, setForm] = useState(saved);
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [hasKey, setHasKey] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);

  // 키 자체는 화면에 불러오지 않는다. 저장되어 있는지만 확인한다.
  useEffect(() => {
    let cancelled = false;
    llmService.hasApiKey(form.provider).then((value) => {
      if (!cancelled) setHasKey(value);
    });
    return () => {
      cancelled = true;
    };
  }, [form.provider]);

  const edit = (patch: Partial<LlmSettings>) => {
    setForm({ ...form, ...patch });
    setNotice(null);
  };

  const selectProvider = (provider: LlmProvider) => {
    if (provider === form.provider) return;
    // 저장해 둔 제공사로 돌아오면 저장된 주소와 모델을, 아니면 그 제공사의 기본값을 채운다.
    const defaults = provider === saved.provider ? saved : LLM_PROVIDER_DEFAULTS[provider];
    edit({ provider, endpoint: defaults.endpoint, model: defaults.model });
    setApiKeyInput('');
  };

  /** 폼을 검증해 저장한다. 저장했으면 true. */
  const save = async (): Promise<boolean> => {
    const parsed = llmSettingsSchema.safeParse(form);
    if (!parsed.success) {
      setNotice({ kind: 'invalid' });
      return false;
    }
    try {
      await llmService.saveSettings(parsed.data);
      if (apiKeyInput.trim()) {
        await llmService.setApiKey(parsed.data.provider, apiKeyInput);
        setApiKeyInput('');
        setHasKey(true);
      }
      setForm(parsed.data);
      return true;
    } catch {
      setNotice({ kind: 'saveError' });
      return false;
    }
  };

  const onSave = async () => {
    setBusy(true);
    if (await save()) setNotice({ kind: 'saved' });
    setBusy(false);
  };

  const onTest = async () => {
    setBusy(true);
    setNotice(null);
    // 화면에 보이는 값으로 시험하도록 먼저 저장한다.
    if (await save()) setNotice({ kind: 'test', result: await llmService.testConnection() });
    setBusy(false);
  };

  const removeKey = async () => {
    await llmService.setApiKey(form.provider, '');
    setHasKey(false);
    setNotice(null);
  };

  const inputStyle = [styles.input, { color: theme.text, backgroundColor: theme.backgroundElement }];
  const canTest = consent.status === 'granted' && !busy;

  return (
    <ScrollView
      style={{ backgroundColor: theme.background }}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled">
      <View style={styles.field}>
        <View style={styles.row}>
          <ThemedText type="smallBold">{t('llm.consent')}</ThemedText>
          <Switch
            accessibilityLabel={t('llm.consent')}
            value={consent.status === 'granted'}
            onValueChange={(granted) => void llmService.setConsent(granted)}
            trackColor={{ true: theme.tint }}
          />
        </View>
        <ConsentPoints />
      </View>

      <View style={styles.field}>
        <ThemedText type="smallBold" themeColor="textSecondary">
          {t('llm.provider')}
        </ThemedText>
        <View style={[styles.segments, { backgroundColor: theme.backgroundElement }]}>
          {LLM_PROVIDERS.map((provider) => {
            const selected = provider === form.provider;
            return (
              <Pressable
                key={provider}
                accessibilityRole="radio"
                accessibilityState={{ selected }}
                onPress={() => selectProvider(provider)}
                style={[styles.segment, selected && { backgroundColor: theme.tint }]}>
                <ThemedText type="smallBold" style={selected && { color: theme.onTint }}>
                  {t(`llm.providers.${provider}`)}
                </ThemedText>
              </Pressable>
            );
          })}
        </View>
        <ThemedText type="small" themeColor="textSecondary">
          {t(`llm.providerHints.${form.provider}`)}
        </ThemedText>
      </View>

      <View style={styles.field}>
        <ThemedText type="smallBold" themeColor="textSecondary">
          {t('llm.endpoint')}
        </ThemedText>
        <TextInput
          value={form.endpoint}
          onChangeText={(endpoint) => edit({ endpoint })}
          placeholder={t(`llm.endpointPlaceholders.${form.provider}`)}
          placeholderTextColor={theme.textSecondary}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          style={inputStyle}
        />
      </View>

      <View style={styles.field}>
        <ThemedText type="smallBold" themeColor="textSecondary">
          {t('llm.model')}
        </ThemedText>
        <TextInput
          value={form.model}
          onChangeText={(model) => edit({ model })}
          placeholder={t('llm.modelPlaceholder')}
          placeholderTextColor={theme.textSecondary}
          autoCapitalize="none"
          autoCorrect={false}
          style={inputStyle}
        />
      </View>

      <View style={styles.field}>
        <View style={styles.row}>
          <ThemedText type="smallBold" themeColor="textSecondary">
            {t('llm.apiKey')}
          </ThemedText>
          {hasKey && (
            <Pressable accessibilityRole="button" hitSlop={8} onPress={() => void removeKey()}>
              <ThemedText type="smallBold" themeColor="danger">
                {t('llm.removeApiKey')}
              </ThemedText>
            </Pressable>
          )}
        </View>
        <TextInput
          value={apiKeyInput}
          onChangeText={(text) => {
            setApiKeyInput(text);
            setNotice(null);
          }}
          placeholder={t(hasKey ? 'llm.apiKeySavedPlaceholder' : 'llm.apiKeyPlaceholder')}
          placeholderTextColor={theme.textSecondary}
          autoCapitalize="none"
          autoCorrect={false}
          secureTextEntry
          textContentType="none"
          style={inputStyle}
        />
        <ThemedText type="small" themeColor="textSecondary">
          {t(requiresApiKey(form.provider) ? 'llm.apiKeyNote' : 'llm.apiKeyOptionalNote')}
        </ThemedText>
      </View>

      <View style={styles.field}>
        <ThemedText type="smallBold" themeColor="textSecondary">
          {t('llm.route')}
        </ThemedText>
        {LLM_ROUTES.map((route) => {
          const selected = route === form.route;
          // 중계 서버 경유는 아직 구현하지 않아 고를 수 없다.
          const available = route === 'direct';
          return (
            <Pressable
              key={route}
              accessibilityRole="radio"
              accessibilityState={{ selected, disabled: !available }}
              disabled={!available}
              onPress={() => edit({ route })}
              style={[
                styles.routeRow,
                { backgroundColor: selected ? theme.backgroundSelected : theme.backgroundElement },
                !available && styles.unavailable,
              ]}>
              <View style={styles.routeText}>
                <ThemedText type="small">{t(`llm.routes.${route}`)}</ThemedText>
                <ThemedText type="small" themeColor="textSecondary">
                  {t(`llm.routeHints.${route}`)}
                </ThemedText>
              </View>
              {selected && (
                <ThemedText type="smallBold" themeColor="tint">
                  ✓
                </ThemedText>
              )}
            </Pressable>
          );
        })}
      </View>

      {notice !== null && <NoticeText notice={notice} />}

      <Pressable
        accessibilityRole="button"
        disabled={busy}
        onPress={() => void onSave()}
        style={[styles.button, { backgroundColor: theme.tint, opacity: busy ? 0.5 : 1 }]}>
        <ThemedText type="smallBold" style={{ color: theme.onTint }}>
          {t('common.save')}
        </ThemedText>
      </Pressable>

      <View style={styles.field}>
        <Pressable
          accessibilityRole="button"
          disabled={!canTest}
          onPress={() => void onTest()}
          style={[
            styles.button,
            { backgroundColor: theme.backgroundElement, opacity: canTest ? 1 : 0.5 },
          ]}>
          <ThemedText type="smallBold" themeColor="tint">
            {t(busy ? 'llm.testing' : 'llm.test')}
          </ThemedText>
        </Pressable>
        <ThemedText type="small" themeColor="textSecondary">
          {t(consent.status === 'granted' ? 'llm.testNote' : 'llm.testNeedsConsent')}
        </ThemedText>
      </View>
    </ScrollView>
  );
}

function NoticeText({ notice }: { notice: Notice }) {
  const { t } = useTranslation();

  if (notice.kind === 'saved') return <ThemedText type="small">{t('llm.saved')}</ThemedText>;
  if (notice.kind !== 'test') {
    return (
      <ThemedText type="small" themeColor="danger">
        {t(notice.kind === 'invalid' ? 'llm.invalid' : 'item.saveError')}
      </ThemedText>
    );
  }

  const { result } = notice;
  if (result.ok) {
    return <ThemedText type="small">{t('llm.testOk', { model: result.model })}</ThemedText>;
  }
  return (
    <View style={styles.field}>
      <ThemedText type="small" themeColor="danger">
        {t(`llm.testErrors.${result.reason}`)}
      </ThemedText>
      {/* 서버가 준 설명을 그대로 보여준다. 원인을 찾는 데 필요하다. */}
      <ThemedText type="small" themeColor="textSecondary">
        {result.message}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: Spacing.three,
    gap: Spacing.four,
  },
  field: {
    gap: Spacing.two,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 32,
  },
  input: {
    fontSize: 16,
    paddingHorizontal: Spacing.three,
    paddingVertical: 12,
    borderRadius: Spacing.two,
  },
  segments: {
    flexDirection: 'row',
    borderRadius: Spacing.two,
    padding: Spacing.half,
  },
  segment: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: Spacing.two,
    borderRadius: 6,
  },
  routeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    borderRadius: Spacing.two,
  },
  routeText: {
    flex: 1,
  },
  unavailable: {
    opacity: 0.5,
  },
  button: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 48,
    borderRadius: Spacing.two,
  },
});
