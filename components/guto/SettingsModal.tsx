'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import {
  Activity,
  Bell,
  Building2,
  Download,
  Loader2,
  Moon,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Sun,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import { validateGutoStateSnapshot } from '@/lib/guto-engine';
import { getPhase2Copy } from '@/lib/guto-i18n';
import GoogleDrivePanel from './GoogleDrivePanel';
import FirestoreSyncCard from './FirestoreSyncCard';
import type {
  AppLanguage,
  FitnessObjective,
  GoalSettings,
  GutoState,
} from '@/lib/guto-types';

interface SettingsModalProps {
  open: boolean;
  state: GutoState;
  isEvaluatingProactive: boolean;
  onClose: () => void;
  onUpdateSettings: (next: GoalSettings) => void;
  onUpdateCalibration: (patch: {
    age?: number;
    weightKg?: number;
    heightCm?: number;
    limitations?: string;
    naoComoText?: string;
    eatsEverything?: boolean;
  }) => void;
  onResolveFoodRestriction: (
    idOrRawText: string,
    resolution: 'confirm' | 'remove',
    canonicalName?: string,
  ) => void;
  onTriggerProactiveCheck: () => Promise<void>;
  onImportState: (imported: GutoState) => void;
  onReplayActivation: () => void;
  onResetState: () => void;
}

const LANGUAGES: ReadonlyArray<{ id: AppLanguage; label: string; region: string }> = [
  { id: 'pt-BR', label: 'Português', region: 'BR' },
  { id: 'en-US', label: 'English', region: 'US' },
  { id: 'it-IT', label: 'Italiano', region: 'IT' },
];

export default function SettingsModal({
  open,
  state,
  isEvaluatingProactive,
  onClose,
  onUpdateSettings,
  onUpdateCalibration,
  onResolveFoodRestriction,
  onTriggerProactiveCheck,
  onImportState,
  onReplayActivation,
  onResetState,
}: SettingsModalProps) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [tab, setTab] = useState<'perfil' | 'app' | 'dados'>('perfil');
  const [importStatus, setImportStatus] = useState<string | null>(null);
  const [pushStatus, setPushStatus] = useState<string | null>(null);
  const [enablingPush, setEnablingPush] = useState(false);
  const [naoComoDraft, setNaoComoDraft] = useState<string>(
    state.activation.calibration.dietaryRestrictions ?? '',
  );
  const [limitationsDraft, setLimitationsDraft] = useState<string>(
    state.activation.calibration.limitations ?? '',
  );
  const [calibrationSavedMsg, setCalibrationSavedMsg] = useState<string | null>(null);

  if (!open) return null;

  const lang = state.settings.language;
  const p2 = getPhase2Copy(lang);

  const handleEnableWebPush = async () => {
    setEnablingPush(true);
    setPushStatus(null);
    try {
      if (typeof window === 'undefined' || !('serviceWorker' in navigator) || !('PushManager' in window)) {
        setPushStatus(
          lang === 'it-IT'
            ? 'Questo browser non supporta Web Push.'
            : lang === 'en-US'
              ? 'This browser does not support Web Push.'
              : 'Este navegador não suporta Web Push.',
        );
        return;
      }
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') {
        setPushStatus(
          lang === 'it-IT'
            ? 'Permesso notifiche non concesso.'
            : lang === 'en-US'
              ? 'Notification permission denied.'
              : 'Permissão de notificação não concedida.',
        );
        return;
      }
      const reg = await navigator.serviceWorker.register('/sw.js');
      const keyRes = await fetch(`/api/guto/push/subscribe?userId=${encodeURIComponent(state.access.userId)}`);
      const keyData = (await keyRes.json()) as { ok?: boolean; vapidPublicKey?: string };
      if (!keyData.ok || !keyData.vapidPublicKey) {
        setPushStatus(
          lang === 'it-IT'
            ? 'Chiave VAPID non disponibile.'
            : lang === 'en-US'
              ? 'VAPID key unavailable on server.'
              : 'Chave VAPID indisponível no servidor.',
        );
        return;
      }
      const base64 = keyData.vapidPublicKey.replace(/-/g, '+').replace(/_/g, '/');
      const padding = '='.repeat((4 - (base64.length % 4)) % 4);
      const raw = atob(base64 + padding);
      const appServerKey = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i += 1) appServerKey[i] = raw.charCodeAt(i);

      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: appServerKey,
      });
      const saveRes = await fetch('/api/guto/push/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: state.access.userId, subscription: sub.toJSON() }),
      });
      const saved = (await saveRes.json()) as { ok?: boolean; error?: string };
      setPushStatus(
        saved.ok
          ? lang === 'it-IT'
            ? 'Notifiche attivate.'
            : lang === 'en-US'
              ? 'Background push enabled.'
              : 'Notificações com app fechado ativadas.'
          : saved.error ?? 'Error',
      );
    } catch {
      setPushStatus(
        lang === 'it-IT'
          ? 'Impossibile attivare Web Push.'
          : lang === 'en-US'
            ? 'Could not enable Web Push in this browser.'
            : 'Não foi possível registrar o Web Push neste navegador.',
      );
    } finally {
      setEnablingPush(false);
    }
  };

  const { settings } = state;
  const { calibration } = state.activation;

  const updateField = <K extends keyof GoalSettings>(key: K, value: GoalSettings[K]) => {
    onUpdateSettings({ ...settings, [key]: value });
  };

  const handleExport = () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `guto-backup-${state.activeDate}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as unknown;
      const validated = validateGutoStateSnapshot(parsed);
      if (!validated) {
        setImportStatus(
          lang === 'it-IT'
            ? 'File JSON non compatibile.'
            : lang === 'en-US'
              ? 'Incompatible JSON file.'
              : 'Arquivo JSON incompatível.',
        );
        return;
      }
      onImportState(validated);
      setImportStatus(
        lang === 'it-IT'
          ? 'Backup ripristinato.'
          : lang === 'en-US'
            ? 'Backup restored.'
            : 'Backup restaurado.',
      );
    } catch {
      setImportStatus(
        lang === 'it-IT'
          ? 'Errore nella lettura del file.'
          : lang === 'en-US'
            ? 'Failed to read file.'
            : 'Erro ao ler arquivo.',
      );
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const modalTabs: ReadonlyArray<{ id: 'perfil' | 'app' | 'dados'; label: string }> = [
    { id: 'perfil', label: lang === 'it-IT' ? 'Profilo' : lang === 'en-US' ? 'Profile' : 'Perfil' },
    { id: 'app', label: lang === 'it-IT' ? 'App & IA' : lang === 'en-US' ? 'App & AI' : 'App & IA' },
    { id: 'dados', label: lang === 'it-IT' ? 'Dati' : lang === 'en-US' ? 'Data' : 'Dados' },
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={p2.settingsTitle}
      className="fixed inset-0 z-50 flex items-center justify-center p-3 bg-[#071426]/55 backdrop-blur-md"
    >
      <div className="guto-chamber w-full max-w-[400px] max-h-[86dvh] rounded-[28px] p-4 flex flex-col gap-3 overflow-hidden">
        {/* Header */}
        <div className="shrink-0 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/assets/aistudio/GUTO-logo-HD_317e43bc.png"
              alt="GUTO"
              className="h-5 w-auto object-contain"
            />
            <span className="text-[10.5px] font-extrabold uppercase tracking-[0.14em] text-cyan-700 dark:text-cyan-400">
              {p2.settingsTitle.toUpperCase()}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={p2.settingsCloseAria}
            className="guto-orb-btn w-8 h-8 rounded-full flex items-center justify-center text-slate-700 dark:text-slate-200 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 3 Crisp Tabs */}
        <div className="shrink-0 guto-card rounded-full p-1 grid grid-cols-3 gap-1">
          {modalTabs.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`rounded-full py-1.5 text-[10.5px] font-extrabold transition-all cursor-pointer ${
                tab === item.id ? 'guto-cyan-cta' : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* Tab Body */}
        <div className="flex-1 min-h-0 overflow-y-auto space-y-3 pr-0.5">
          {tab === 'perfil' && (
            <>
              <div className="guto-card rounded-[20px] p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-[0.12em] text-cyan-700 dark:text-cyan-400">
                    <Activity className="w-3.5 h-3.5" />
                    {lang === 'it-IT'
                      ? 'CALIBRAZIONE ATTIVA'
                      : lang === 'en-US'
                        ? 'ACTIVE CALIBRATION'
                        : 'CALIBRAGEM ATIVA'}
                  </span>
                  <button
                    type="button"
                    onClick={onReplayActivation}
                    className="text-[10.5px] font-bold text-cyan-700 dark:text-cyan-300 underline cursor-pointer"
                  >
                    {lang === 'it-IT'
                      ? 'Rivedi schermate 01–06'
                      : lang === 'en-US'
                        ? 'Review screens 01–06'
                        : 'Rever telas 01–06'}
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  <label className="rounded-xl bg-white/85 dark:bg-slate-900/60 py-1.5 px-2 text-center">
                    <span className="block text-[9px] text-slate-500 uppercase">
                      {lang === 'it-IT' ? 'Età' : lang === 'en-US' ? 'Age' : 'Idade'}
                    </span>
                    <input
                      type="number"
                      min={14}
                      max={95}
                      value={calibration.age}
                      onChange={(e) =>
                        onUpdateCalibration({ age: Math.max(14, Number(e.target.value) || calibration.age) })
                      }
                      className="w-full text-center font-mono text-xs font-extrabold text-[#0D2235] dark:text-white bg-transparent focus:outline-none"
                    />
                  </label>
                  <label className="rounded-xl bg-white/85 dark:bg-slate-900/60 py-1.5 px-2 text-center">
                    <span className="block text-[9px] text-slate-500 uppercase">
                      {lang === 'it-IT' ? 'Peso (kg)' : lang === 'en-US' ? 'Weight (kg)' : 'Peso (kg)'}
                    </span>
                    <input
                      type="number"
                      min={35}
                      max={250}
                      value={calibration.weightKg}
                      onChange={(e) =>
                        onUpdateCalibration({
                          weightKg: Math.max(35, Number(e.target.value) || calibration.weightKg),
                        })
                      }
                      className="w-full text-center font-mono text-xs font-extrabold text-[#0D2235] dark:text-white bg-transparent focus:outline-none"
                    />
                  </label>
                  <label className="rounded-xl bg-white/85 dark:bg-slate-900/60 py-1.5 px-2 text-center">
                    <span className="block text-[9px] text-slate-500 uppercase">
                      {lang === 'it-IT' ? 'Altezza (cm)' : lang === 'en-US' ? 'Height (cm)' : 'Altura (cm)'}
                    </span>
                    <input
                      type="number"
                      min={120}
                      max={230}
                      value={calibration.heightCm}
                      onChange={(e) =>
                        onUpdateCalibration({
                          heightCm: Math.max(120, Number(e.target.value) || calibration.heightCm),
                        })
                      }
                      className="w-full text-center font-mono text-xs font-extrabold text-[#0D2235] dark:text-white bg-transparent focus:outline-none"
                    />
                  </label>
                </div>

                {/* Limitações físicas e patologias declaradas */}
                <label className="block text-[10px] font-bold text-slate-500 pt-1">
                  {lang === 'it-IT'
                    ? 'Limitazioni fisiche / patologie dichiarate'
                    : lang === 'en-US'
                      ? 'Physical limitations / declared conditions'
                      : 'Limitações físicas / patologias declaradas'}
                  <input
                    type="text"
                    value={limitationsDraft}
                    onChange={(e) => setLimitationsDraft(e.target.value)}
                    placeholder={
                      lang === 'it-IT'
                        ? 'Es: dolore spalla destra, ernia L4-L5'
                        : lang === 'en-US'
                          ? 'Ex: right shoulder pain, L4-L5 disc'
                          : 'Ex: dor no ombro direito, hérnia lombar'
                    }
                    className="mt-1 w-full rounded-xl bg-white dark:bg-slate-900 border border-cyan-200 dark:border-slate-700 px-2.5 py-1.5 text-xs text-[#0D2235] dark:text-white"
                  />
                </label>

                {/* Campo único visível NÃO COMO */}
                <label className="block text-[10px] font-bold text-slate-500">
                  {lang === 'it-IT'
                    ? 'NON MANGIO (allergie, intolleranze, preferenze)'
                    : lang === 'en-US'
                      ? 'DO NOT EAT (allergies, intolerances, preferences)'
                      : 'NÃO COMO (alergias, intolerâncias, preferências)'}
                  <textarea
                    rows={2}
                    value={naoComoDraft}
                    onChange={(e) => setNaoComoDraft(e.target.value)}
                    placeholder={
                      lang === 'it-IT'
                        ? 'Es: allergia a gamberetti, lattosio, fegato'
                        : lang === 'en-US'
                          ? 'Ex: shrimp allergy, lactose, liver'
                          : 'Ex: alergia a amendoim, lactose, fígado, pepino'
                    }
                    className="mt-1 w-full rounded-xl bg-white dark:bg-slate-900 border border-cyan-200 dark:border-slate-700 px-2.5 py-1.5 text-xs text-[#0D2235] dark:text-white resize-none"
                  />
                </label>

                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onUpdateCalibration({
                        limitations: limitationsDraft.trim(),
                        naoComoText: naoComoDraft.trim(),
                        eatsEverything: naoComoDraft.trim().length === 0,
                      });
                      setCalibrationSavedMsg(
                        lang === 'it-IT'
                          ? 'Calibrazione aggiornata.'
                          : lang === 'en-US'
                            ? 'Calibration updated.'
                            : 'Calibragem atualizada e reavaliada.',
                      );
                    }}
                    className="guto-cyan-cta rounded-full px-3.5 py-1.5 text-[10.5px] font-extrabold cursor-pointer"
                  >
                    {lang === 'it-IT'
                      ? 'Salva calibrazione'
                      : lang === 'en-US'
                        ? 'Save calibration'
                        : 'Salvar calibragem'}
                  </button>
                  {calibrationSavedMsg && (
                    <span className="text-[10px] font-semibold text-cyan-700 dark:text-cyan-300 truncate">
                      {calibrationSavedMsg}
                    </span>
                  )}
                </div>

                {/* Pendências alimentares aguardando esclarecimento */}
                {(state.foodRestrictions ?? []).some((r) => r.status === 'pending_clarification') && (
                  <div className="rounded-xl bg-amber-50/90 dark:bg-amber-950/30 border border-amber-300/80 dark:border-amber-600/40 p-2 space-y-1.5">
                    <p className="text-[10px] font-extrabold uppercase tracking-[0.08em] text-amber-800 dark:text-amber-200">
                      {lang === 'it-IT'
                        ? 'Da chiarire prima di generare dieta'
                        : lang === 'en-US'
                          ? 'Needs clarification before diet generation'
                          : 'Pendente de esclarecimento alimentar'}
                    </p>
                    {(state.foodRestrictions ?? [])
                      .filter((r) => r.status === 'pending_clarification')
                      .map((item) => (
                        <div
                          key={item.id}
                          className="flex items-center justify-between gap-2 text-[11px] text-amber-900 dark:text-amber-100"
                        >
                          <span className="truncate">
                            &ldquo;{item.rawText}&rdquo;
                            {item.contradictionNote ? ` · ${item.contradictionNote}` : ''}
                          </span>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => onResolveFoodRestriction(item.id, 'confirm', item.normalizedTarget)}
                              className="rounded-full px-2 py-0.5 bg-amber-600 text-white text-[9.5px] font-bold cursor-pointer"
                            >
                              {lang === 'it-IT' ? 'Conferma' : lang === 'en-US' ? 'Confirm' : 'Confirmar'}
                            </button>
                            <button
                              type="button"
                              onClick={() => onResolveFoodRestriction(item.id, 'remove')}
                              className="rounded-full px-2 py-0.5 bg-white/80 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-[9.5px] font-bold cursor-pointer"
                            >
                              {lang === 'it-IT' ? 'Rimuovi' : lang === 'en-US' ? 'Remove' : 'Remover'}
                            </button>
                          </div>
                        </div>
                      ))}
                  </div>
                )}
              </div>

              <div className="guto-card rounded-[20px] p-3 space-y-2.5">
                <div className="grid grid-cols-2 gap-2">
                  <label className="text-[10.5px] font-bold text-slate-500">
                    {lang === 'it-IT' ? 'Il tuo nome' : lang === 'en-US' ? 'Your name' : 'Seu nome'}
                    <input
                      type="text"
                      maxLength={12}
                      value={settings.userName}
                      onChange={(e) => updateField('userName', e.target.value.slice(0, 12))}
                      className="mt-1 w-full rounded-xl bg-white dark:bg-slate-900 border border-cyan-200 dark:border-slate-700 px-2.5 py-1.5 text-xs text-[#0D2235] dark:text-white"
                    />
                  </label>
                  <label className="text-[10.5px] font-bold text-slate-500">
                    {p2.settingsObjectiveLabel}
                    <select
                      value={settings.objective}
                      onChange={(e) => updateField('objective', e.target.value as FitnessObjective)}
                      className="mt-1 w-full rounded-xl bg-white dark:bg-slate-900 border border-cyan-200 dark:border-slate-700 px-2.5 py-1.5 text-xs text-[#0D2235] dark:text-white"
                    >
                      <option value="hipertrofia">{p2.objectiveLabels.hipertrofia}</option>
                      <option value="recomposicao">{p2.objectiveLabels.recomposicao}</option>
                      <option value="definicao">{p2.objectiveLabels.definicao}</option>
                      <option value="performance">{p2.objectiveLabels.performance}</option>
                    </select>
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <label className="text-[10.5px] font-bold text-slate-500">
                    {p2.settingsCaloriesLabel}
                    <input
                      type="number"
                      value={settings.dailyCalories}
                      onChange={(e) =>
                        updateField('dailyCalories', Math.max(1000, Number(e.target.value) || 2000))
                      }
                      className="mt-1 w-full rounded-xl bg-white dark:bg-slate-900 border border-cyan-200 px-2.5 py-1.5 font-mono text-xs text-[#0D2235] dark:text-white"
                    />
                  </label>
                  <label className="text-[10.5px] font-bold text-slate-500">
                    {p2.settingsProteinLabel}
                    <input
                      type="number"
                      value={settings.proteinGrams}
                      onChange={(e) =>
                        updateField('proteinGrams', Math.max(40, Number(e.target.value) || 150))
                      }
                      className="mt-1 w-full rounded-xl bg-white dark:bg-slate-900 border border-cyan-200 px-2.5 py-1.5 font-mono text-xs text-[#0D2235] dark:text-white"
                    />
                  </label>
                </div>

                <label className="block text-[10.5px] font-bold text-slate-500">
                  {p2.settingsEnvironmentLabel}
                  <input
                    type="text"
                    value={settings.gymEnvironment}
                    onChange={(e) => updateField('gymEnvironment', e.target.value)}
                    className="mt-1 w-full rounded-xl bg-white dark:bg-slate-900 border border-cyan-200 px-2.5 py-1.5 text-xs text-[#0D2235] dark:text-white"
                  />
                </label>
              </div>
            </>
          )}

          {tab === 'app' && (
            <>
              <div className="guto-card rounded-[20px] p-3 space-y-2">
                <p className="text-[10px] font-extrabold uppercase tracking-[0.12em] text-cyan-700 dark:text-cyan-400">
                  {p2.settingsLanguageLabel.toUpperCase()}
                </p>
                <div className="grid grid-cols-3 gap-1.5">
                  {LANGUAGES.map((langOption) => {
                    const active = settings.language === langOption.id;
                    return (
                      <button
                        key={langOption.id}
                        type="button"
                        onClick={() => updateField('language', langOption.id)}
                        className={`rounded-xl py-2 px-1 text-center cursor-pointer transition-all ${
                          active ? 'guto-dock-tile-active' : 'bg-white/85 dark:bg-slate-900/60'
                        }`}
                      >
                        <p
                          className={`font-display text-[11px] font-bold ${
                            active ? 'text-white' : 'text-[#0D2235] dark:text-white'
                          }`}
                        >
                          {langOption.label}
                        </p>
                      </button>
                    );
                  })}
                </div>

                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => updateField('voiceEnabled', !settings.voiceEnabled)}
                    className={`rounded-xl py-2 px-2 inline-flex items-center justify-center gap-1.5 text-xs font-bold cursor-pointer ${
                      settings.voiceEnabled
                        ? 'guto-cyan-cta'
                        : 'guto-cyan-outline text-[#0D2235] dark:text-cyan-100'
                    }`}
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                    {lang === 'it-IT'
                      ? `Voce ${settings.voiceEnabled ? 'ON' : 'OFF'}`
                      : lang === 'en-US'
                        ? `Voice ${settings.voiceEnabled ? 'ON' : 'OFF'}`
                        : `Voz ${settings.voiceEnabled ? 'ON' : 'OFF'}`}
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      updateField('theme', settings.theme === 'light' ? 'dark' : 'light')
                    }
                    className="guto-cyan-outline rounded-xl py-2 px-2 inline-flex items-center justify-center gap-1.5 text-xs font-bold text-[#0D2235] dark:text-cyan-100 cursor-pointer"
                  >
                    {settings.theme === 'light' ? (
                      <>
                        <Moon className="w-3.5 h-3.5 text-cyan-600" />
                        {lang === 'it-IT' ? 'Scuro' : lang === 'en-US' ? 'Dark' : 'Escuro'}
                      </>
                    ) : (
                      <>
                        <Sun className="w-3.5 h-3.5 text-amber-400" />
                        {lang === 'it-IT' ? 'Chiaro' : lang === 'en-US' ? 'Light' : 'Claro'}
                      </>
                    )}
                  </button>
                </div>
              </div>

              <div className="guto-card rounded-[20px] p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-[0.12em] text-cyan-700 dark:text-cyan-400">
                    <Sparkles className="w-3.5 h-3.5" />
                    {lang === 'it-IT'
                      ? 'PROATTIVITÀ'
                      : lang === 'en-US'
                        ? 'PROACTIVITY'
                        : 'PROATIVIDADE'}
                  </span>
                  <button
                    type="button"
                    disabled={isEvaluatingProactive}
                    onClick={() => void onTriggerProactiveCheck()}
                    className="guto-cyan-outline rounded-full px-3 py-1 inline-flex items-center gap-1 text-[10.5px] font-bold text-[#0D2235] dark:text-cyan-100 cursor-pointer disabled:opacity-50"
                  >
                    {isEvaluatingProactive && <Loader2 className="w-3 h-3 animate-spin" />}
                    {lang === 'it-IT'
                      ? 'Valuta ora'
                      : lang === 'en-US'
                        ? 'Check now'
                        : 'Avaliar agora'}
                  </button>
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-snug">
                  {lang === 'it-IT'
                    ? 'GUTO valuta segnali reali e ti scrive solo quando c’è un fatto nuovo rilevante.'
                    : lang === 'en-US'
                      ? 'GUTO evaluates real signals and only reaches out when something genuinely matters.'
                      : 'Sinais locais avaliados sem limite arbitrário de contatos. A IA só age quando há acontecimento real inédito.'}
                </p>
                <div className="pt-1 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    disabled={enablingPush}
                    onClick={() => void handleEnableWebPush()}
                    className="guto-cyan-outline rounded-full px-3 py-1.5 inline-flex items-center gap-1.5 text-[10.5px] font-bold text-[#0D2235] dark:text-cyan-100 cursor-pointer disabled:opacity-50"
                  >
                    {enablingPush ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <Bell className="w-3 h-3 text-cyan-600" />
                    )}
                    {lang === 'it-IT'
                      ? 'Attiva Push'
                      : lang === 'en-US'
                        ? 'Enable Push'
                        : 'Ativar Push (app fechado)'}
                  </button>
                  {pushStatus && (
                    <span className="text-[10px] font-semibold text-cyan-700 dark:text-cyan-300 truncate">
                      {pushStatus}
                    </span>
                  )}
                </div>
              </div>

              <div className="guto-card rounded-[20px] p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-[0.12em] text-cyan-700 dark:text-cyan-400">
                    <Building2 className="w-3.5 h-3.5" />
                    {lang === 'it-IT'
                      ? 'STUDIO & COACH'
                      : lang === 'en-US'
                        ? 'STUDIO & COACH'
                        : 'ESTÚDIO & COACH'}
                  </span>
                  <Link
                    href="/studio"
                    onClick={onClose}
                    className="guto-cyan-cta rounded-full px-3 py-1 text-[10.5px] font-extrabold"
                  >
                    {lang === 'it-IT'
                      ? 'Apri Portale'
                      : lang === 'en-US'
                        ? 'Open Portal'
                        : 'Abrir Portal'}
                  </Link>
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-snug">
                  {lang === 'it-IT'
                    ? 'Collegamento attuale: '
                    : lang === 'en-US'
                      ? 'Current link: '
                      : 'Vínculo atual: '}
                  <strong className="text-[#0D2235] dark:text-white">
                    {state.access.tenantName ?? 'GUTO Individual'}
                  </strong>
                  {state.access.linkedProfessionals.find((p) => p.role === 'treinador')?.name
                    ? ` · ${state.access.linkedProfessionals.find((p) => p.role === 'treinador')?.name}`
                    : ''}
                  .{' '}
                  {lang === 'it-IT'
                    ? 'Le conversazioni private non vengono mai condivise.'
                    : lang === 'en-US'
                      ? 'Private conversations are never shared.'
                      : 'Conversas privadas nunca são compartilhadas.'}
                </p>
              </div>
            </>
          )}

          {tab === 'dados' && (
            <>
              <div className="guto-card rounded-[20px] p-3 space-y-1.5">
                <div className="flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-[0.12em] text-cyan-700 dark:text-cyan-400">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  {lang === 'it-IT'
                    ? 'TRASPARENZA & PRIVACY'
                    : lang === 'en-US'
                      ? 'TRANSPARENCY & PRIVACY'
                      : 'TRANSPARÊNCIA & PRIVACIDADE'}
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-snug">
                  {lang === 'it-IT'
                    ? 'Motore deterministico reale, consenso a 3 livelli nel codice, Mifflin-St Jeor e persistenza PostgreSQL.'
                    : lang === 'en-US'
                      ? 'Real deterministic engine, code-enforced 3-level consent, Mifflin-St Jeor, and PostgreSQL persistence.'
                      : 'Motor determinístico real, autorização em 3 níveis em código, Mifflin-St Jeor e persistência PostgreSQL.'}
                </p>
              </div>

              <FirestoreSyncCard state={state} onImportState={onImportState} />
              <GoogleDrivePanel state={state} onImportState={onImportState} />

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={handleExport}
                  className="guto-cyan-outline rounded-full py-2.5 px-3 inline-flex items-center justify-center gap-1.5 text-xs font-bold text-[#0D2235] dark:text-cyan-100 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-cyan-600" />
                  {lang === 'it-IT' ? 'Esporta' : lang === 'en-US' ? 'Export' : 'Exportar'}
                </button>
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="guto-cyan-outline rounded-full py-2.5 px-3 inline-flex items-center justify-center gap-1.5 text-xs font-bold text-[#0D2235] dark:text-cyan-100 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5 text-cyan-600" />
                  {lang === 'it-IT' ? 'Importa' : lang === 'en-US' ? 'Import' : 'Importar'}
                </button>
                <input
                  ref={fileRef}
                  type="file"
                  accept="application/json"
                  onChange={handleImportFile}
                  className="hidden"
                />
              </div>

              <button
                type="button"
                onClick={onResetState}
                className="w-full rounded-full py-2.5 px-3 inline-flex items-center justify-center gap-1.5 text-xs font-bold text-rose-700 dark:text-rose-300 bg-rose-50/80 dark:bg-rose-950/30 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                {lang === 'it-IT'
                  ? 'Ripristina stato iniziale'
                  : lang === 'en-US'
                    ? 'Reset initial state'
                    : 'Restaurar estado inicial'}
              </button>

              {importStatus && (
                <p className="text-xs font-semibold text-cyan-800 dark:text-cyan-200 text-center">
                  {importStatus}
                </p>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
