import { useEffect, useMemo, useState } from 'react';
import { validateConfig, type ShadowGateConfig } from '@shadowgate/sdk';
import { api } from './api.js';
import { useConsole, useEffectiveConfig } from './store.js';

/**
 * Editable copy of the active config. Validation uses the SDK's own schema, and publishing stores it in
 * the collector, from which every connected protected page re-initialises ShadowGate within ~2 s.
 */
export function useConfigDraft() {
  const { config, source } = useEffectiveConfig();
  const { override, sensors } = useConsole();
  const [draft, setDraft] = useState<ShadowGateConfig | null>(config);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'info' | 'danger'; text: string } | null>(null);
  const baseline = JSON.stringify(config);

  // Adopt the live config until the user starts editing
  const [touched, setTouched] = useState(false);
  useEffect(() => {
    if (!touched) setDraft(config);
  }, [baseline, touched]);

  const update = (fn: (c: ShadowGateConfig) => ShadowGateConfig) => {
    setTouched(true);
    setDraft((d) => (d ? fn(structuredClone(d)) : d));
  };

  const validation = useMemo(() => {
    if (!draft) return { ok: false, errors: ['No configuration loaded'] };
    const v = validateConfig(draft);
    return v.success
      ? { ok: true, errors: [] as string[] }
      : { ok: false, errors: v.error?.issues.map((i) => `${i.path.join('.') || 'config'}: ${i.message}`) ?? ['Invalid'] };
  }, [draft]);

  const publish = async () => {
    if (!draft || !validation.ok) return;
    setBusy(true);
    setMessage(null);
    try {
      const res = await api.publishConfig(draft);
      setTouched(false);
      setMessage({ tone: 'info', text: `Published as version ${res.version}. Connected pages apply it on their next heartbeat.` });
    } catch (err) {
      setMessage({ tone: 'danger', text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const revertToAppDefault = async () => {
    setBusy(true);
    try {
      await api.clearConfig();
      setTouched(false);
      setMessage({ tone: 'info', text: 'Override removed. Pages fall back to their built-in configuration.' });
    } catch (err) {
      setMessage({ tone: 'danger', text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const discard = () => {
    setTouched(false);
    setDraft(config);
    setMessage(null);
  };

  const applied = sensors.map((s) => ({
    sensor: s,
    state: s.configError
      ? ('error' as const)
      : !override?.config
        ? ('default' as const)
        : s.appliedConfigVersion === override.version
          ? ('applied' as const)
          : ('pending' as const),
  }));

  return {
    draft,
    update,
    dirty: touched && JSON.stringify(draft) !== baseline,
    validation,
    publish,
    revertToAppDefault,
    discard,
    busy,
    message,
    source,
    override,
    applied,
  };
}
