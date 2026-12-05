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

  if (!open) return null;

  const handleEnableWebPush = async () => {
    setEnablingPush(true);
    setPushStatus(null);
    try {
      if (typeof window === 'undefined' || !('serviceWorker' in navigator) || !('PushManager' in window)) {
        setPushStatus('Este navegador não suporta Web Push.');
        return;
      }
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') {
        setPushStatus('Permissão de notificação não concedida.');
        return;
      }
      const reg = await navigator.serviceWorker.register('/sw.js');
      const keyRes = await fetch(`/api/guto/push/subscribe?userId=${encodeURIComponent(state.access.userId)}`);
      const keyData = (await keyRes.json()) as { ok?: boolean; vapidPublicKey?: string };
      if (!keyData.ok || !keyData.vapidPublicKey) {
        setPushStatus('Chave VAPID indisponível no servidor.');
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
      setPushStatus(saved.ok ? 'Notificações com app fechado ativadas.' : saved.error ?? 'Erro ao ativar.');
    } catch {
      setPushStatus('Não foi possível registrar o Web Push neste navegador.');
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
        setImportStatus('Arquivo JSON incompatível.');
        return;
      }
      onImportState(validated);
      setImportStatus('Backup restaurado.');
    } catch {
      setImportStatus('Erro ao ler arquivo.');
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Configurações do GUTO"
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
              CONFIGURAÇÕES
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar configurações"
            className="guto-orb-btn w-8 h-8 rounded-full flex items-center justify-center text-slate-700 dark:text-slate-200 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 3 Crisp Tabs so EVERY section fits cleanly without endless scrolling */}
        <div className="shrink-0 guto-card rounded-full p-1 grid grid-cols-3 gap-1">
          {(
            [
              { id: 'perfil', label: 'Perfil' },
              { id: 'app', label: 'App & IA' },
              { id: 'dados', label: 'Dados' },
            ] as const
          ).map((item) => (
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
                    CALIBRAGEM ATIVA
                  </span>
                  <button
                    type="button"
                    onClick={onReplayActivation}
                    className="text-[10.5px] font-bold text-cyan-700 dark:text-cyan-300 underline cursor-pointer"
                  >
                    Rever telas 01–06
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-1.5 text-center">
                  <div className="rounded-xl bg-white/85 dark:bg-slate-900/60 py-1.5 px-1">
                    <p className="font-mono text-xs font-extrabold text-[#0D2235] dark:text-white">
                      {calibration.age}a
                    </p>
                    <p className="text-[9px] text-slate-500 uppercase">Idade</p>
                  </div>
                  <div className="rounded-xl bg-white/85 dark:bg-slate-900/60 py-1.5 px-1">
                    <p className="font-mono text-xs font-extrabold text-[#0D2235] dark:text-white">
                      {calibration.weightKg}kg
                    </p>
                    <p className="text-[9px] text-slate-500 uppercase">Peso</p>
                  </div>
                  <div className="rounded-xl bg-white/85 dark:bg-slate-900/60 py-1.5 px-1">
                    <p className="font-mono text-xs font-extrabold text-[#0D2235] dark:text-white">
                      {calibration.heightCm}cm
                    </p>
                    <p className="text-[9px] text-slate-500 uppercase">Altura</p>
                  </div>
                </div>
              </div>

              <div className="guto-card rounded-[20px] p-3 space-y-2.5">
                <div className="grid grid-cols-2 gap-2">
                  <label className="text-[10.5px] font-bold text-slate-500">
                    Seu nome
                    <input
                      type="text"
                      maxLength={12}
                      value={settings.userName}
                      onChange={(e) => updateField('userName', e.target.value.slice(0, 12))}
                      className="mt-1 w-full rounded-xl bg-white dark:bg-slate-900 border border-cyan-200 dark:border-slate-700 px-2.5 py-1.5 text-xs text-[#0D2235] dark:text-white"
                    />
                  </label>
                  <label className="text-[10.5px] font-bold text-slate-500">
                    Objetivo
                    <select
                      value={settings.objective}
                      onChange={(e) => updateField('objective', e.target.value as FitnessObjective)}
                      className="mt-1 w-full rounded-xl bg-white dark:bg-slate-900 border border-cyan-200 dark:border-slate-700 px-2.5 py-1.5 text-xs text-[#0D2235] dark:text-white"
                    >
                      <option value="hipertrofia">Hipertrofia</option>
                      <option value="recomposicao">Recomposição</option>
                      <option value="definicao">Definição</option>
                      <option value="performance">Performance</option>
                    </select>
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <label className="text-[10.5px] font-bold text-slate-500">
                    Calorias/dia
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
                    Proteína (g)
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
                  Local de treino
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
                  IDIOMA
                </p>
                <div className="grid grid-cols-3 gap-1.5">
                  {LANGUAGES.map((lang) => {
                    const active = settings.language === lang.id;
                    return (
                      <button
                        key={lang.id}
                        type="button"
                        onClick={() => updateField('language', lang.id)}
                        className={`rounded-xl py-2 px-1 text-center cursor-pointer transition-all ${
                          active ? 'guto-dock-tile-active' : 'bg-white/85 dark:bg-slate-900/60'
                        }`}
                      >
                        <p
                          className={`font-display text-[11px] font-bold ${
                            active ? 'text-white' : 'text-[#0D2235] dark:text-white'
                          }`}
                        >
                          {lang.label}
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
                    Voz {settings.voiceEnabled ? 'ON' : 'OFF'}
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
                        Escuro
                      </>
                    ) : (
                      <>
                        <Sun className="w-3.5 h-3.5 text-amber-400" />
                        Claro
                      </>
                    )}
                  </button>
                </div>
              </div>

              <div className="guto-card rounded-[20px] p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-[0.12em] text-cyan-700 dark:text-cyan-400">
                    <Sparkles className="w-3.5 h-3.5" />
                    PROATIVIDADE
                  </span>
                  <button
                    type="button"
                    disabled={isEvaluatingProactive}
                    onClick={() => void onTriggerProactiveCheck()}
                    className="guto-cyan-outline rounded-full px-3 py-1 inline-flex items-center gap-1 text-[10.5px] font-bold text-[#0D2235] dark:text-cyan-100 cursor-pointer disabled:opacity-50"
                  >
                    {isEvaluatingProactive && <Loader2 className="w-3 h-3 animate-spin" />}
                    Avaliar agora
                  </button>
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-snug">
                  Sinais locais avaliados sem limite arbitrário de contatos. A IA só age quando há acontecimento real inédito.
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
                    Ativar Push (app fechado)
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
                    ESTÚDIO &amp; COACH
                  </span>
                  <Link
                    href="/studio"
                    onClick={onClose}
                    className="guto-cyan-cta rounded-full px-3 py-1 text-[10.5px] font-extrabold"
                  >
                    Abrir Portal
                  </Link>
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-snug">
                  Vínculo atual:{' '}
                  <strong className="text-[#0D2235] dark:text-white">
                    {state.access.tenantName ?? 'GUTO Individual'}
                  </strong>
                  {state.access.linkedProfessionals.find((p) => p.role === 'treinador')?.name
                    ? ` · ${state.access.linkedProfessionals.find((p) => p.role === 'treinador')?.name}`
                    : ''}
                  . Conversas privadas nunca são compartilhadas.
                </p>
              </div>
            </>
          )}

          {tab === 'dados' && (
            <>
              <div className="guto-card rounded-[20px] p-3 space-y-1.5">
                <div className="flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-[0.12em] text-cyan-700 dark:text-cyan-400">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  TRANSPARÊNCIA &amp; PRIVACIDADE
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-snug">
                  <strong className="text-[#0D2235] dark:text-white">Real:</strong> motor
                  determinístico, autorização em 3 níveis em código, Mifflin-St Jeor e persistência.
                </p>
                <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-snug">
                  <strong className="text-[#0D2235] dark:text-white">Demonstrativo:</strong> convite
                  GUTO-BETA, base de exercícios e tabela nutricional de substituição.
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
                  Exportar
                </button>
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="guto-cyan-outline rounded-full py-2.5 px-3 inline-flex items-center justify-center gap-1.5 text-xs font-bold text-[#0D2235] dark:text-cyan-100 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5 text-cyan-600" />
                  Importar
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
                Restaurar estado inicial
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
