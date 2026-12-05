'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  Bell,
  Building2,
  CheckCircle2,
  ClipboardList,
  Copy,
  Dumbbell,
  KeyRound,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  ShieldCheck,
  UserCheck,
  Users,
} from 'lucide-react';
import type { CoachStudentSafeView } from '@/lib/guto-studio';
import type {
  AppLanguage,
  StudioDirectoryState,
  WeeklyPlanDay,
} from '@/lib/guto-types';
import CoachExerciseEditor from './CoachExerciseEditor';

type StudioRoleTab = 'admin' | 'empresa' | 'coach';

const WEEKDAY_SHORT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

export default function StudioPortal() {
  const [roleTab, setRoleTab] = useState<StudioRoleTab>('coach');
  const [authSession, setAuthSession] = useState<{
    email: string;
    name: string;
    role: string;
  } | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [needsBootstrap, setNeedsBootstrap] = useState(false);
  const [loginName, setLoginName] = useState('');
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [authSubmitting, setAuthSubmitting] = useState(false);

  const [directory, setDirectory] = useState<StudioDirectoryState | null>(null);
  const [loading, setLoading] = useState(true);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  // Admin: create org
  const [orgName, setOrgName] = useState('');
  const [orgCity, setOrgCity] = useState('Milano');
  const [orgCountry, setOrgCountry] = useState('Italia');

  // Empresa: selected org, create coach, create student
  const [selectedOrgId, setSelectedOrgId] = useState('org-movimento-milano');
  const [coachName, setCoachName] = useState('');
  const [coachEmail, setCoachEmail] = useState('');
  const [coachSpecialty, setCoachSpecialty] = useState('Força e Hipertrofia');
  const [coachPassword, setCoachPassword] = useState('');
  const [staffRole, setStaffRole] = useState<'empresa' | 'coach'>('empresa');
  const [staffName, setStaffName] = useState('');
  const [staffEmail, setStaffEmail] = useState('');
  const [staffPassword, setStaffPassword] = useState('');

  const [studentName, setStudentName] = useState('');
  const [studentEmail, setStudentEmail] = useState('');
  const [studentCoachId, setStudentCoachId] = useState('coach-marco-rossi');
  const [studentLanguage, setStudentLanguage] = useState<AppLanguage>('it-IT');
  const [lastCreatedInvite, setLastCreatedInvite] = useState<{
    name: string;
    code: string;
  } | null>(null);

  // Coach: selected student + safe view + editable weekly plan
  const [selectedStudentId, setSelectedStudentId] = useState<string>('');
  const [studentView, setStudentView] = useState<CoachStudentSafeView | null>(null);
  const [loadingStudent, setLoadingStudent] = useState(false);
  const [savingPlan, setSavingPlan] = useState(false);
  const [editPlanName, setEditPlanName] = useState('');
  const [editDays, setEditDays] = useState<WeeklyPlanDay[]>([]);
  const [planNote, setPlanNote] = useState('');

  const loadDirectory = async (selectUserId?: string) => {
    setLoading(true);
    setErrorBanner(null);
    try {
      const res = await fetch('/api/studio/directory', { cache: 'no-store' });
      const data = (await res.json()) as {
        ok?: boolean;
        directory?: StudioDirectoryState;
        error?: string;
      };
      if (!res.ok || !data.directory) {
        if (res.status === 401 || res.status === 403) {
          setDirectory(null);
        }
        setErrorBanner(data.error ?? 'Falha ao carregar o diretório do estúdio.');
        return;
      }
      setDirectory(data.directory);
      if (
        data.directory.organizations.length > 0 &&
        !data.directory.organizations.some((o) => o.id === selectedOrgId)
      ) {
        setSelectedOrgId(data.directory.organizations[0].id);
      }
      if (
        data.directory.coaches.length > 0 &&
        !data.directory.coaches.some((c) => c.id === studentCoachId)
      ) {
        setStudentCoachId(data.directory.coaches[0].id);
      }
      const nextStudentId =
        selectUserId ||
        selectedStudentId ||
        data.directory.students[0]?.userId ||
        '';
      if (nextStudentId) {
        setSelectedStudentId(nextStudentId);
      }
    } catch {
      setErrorBanner('Falha de rede ao consultar o Portal do Estúdio.');
    } finally {
      setLoading(false);
    }
  };

  const handleStudioLogin = async (email: string, password: string) => {
    setAuthSubmitting(true);
    setErrorBanner(null);
    setStatusBanner(null);
    try {
      const res = await fetch('/api/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          needsBootstrap
            ? {
                action: 'bootstrap_admin',
                email,
                password,
                name: loginName.trim() || 'Admin GUTO',
              }
            : { action: 'login', email, password },
        ),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        user?: { email: string; name: string; role: string };
        error?: string;
      };
      if (!res.ok || !data.user) {
        setErrorBanner(data.error ?? 'Credenciais inválidas.');
        return;
      }
      if (!['admin', 'empresa', 'coach'].includes(data.user.role)) {
        setErrorBanner('Esta conta não pertence ao Portal Estúdio (Admin/Empresa/Coach).');
        return;
      }
      setNeedsBootstrap(false);
      setAuthSession(data.user);
      if (data.user.role === 'admin' || data.user.role === 'empresa' || data.user.role === 'coach') {
        setRoleTab(data.user.role);
      }
      setStatusBanner(`Sessão autenticada: ${data.user.name} (${data.user.role.toUpperCase()}).`);
      await loadDirectory();
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleStudioLogout = async () => {
    await fetch('/api/auth', { method: 'DELETE' });
    setAuthSession(null);
    setDirectory(null);
    setStudentView(null);
    setStatusBanner('Sessão encerrada.');
  };

  useEffect(() => {
    let cancelled = false;
    async function initSessionAndDirectory() {
      try {
        const authRes = await fetch('/api/auth', { cache: 'no-store' });
        const authData = (await authRes.json()) as {
          authenticated?: boolean;
          needsBootstrap?: boolean;
          session?: { email: string; name: string; role: string } | null;
        };
        if (cancelled) return;
        setNeedsBootstrap(Boolean(authData.needsBootstrap));
        const sess =
          authData.authenticated &&
          authData.session &&
          ['admin', 'empresa', 'coach'].includes(authData.session.role)
            ? authData.session
            : null;
        setAuthSession(sess);
        setAuthChecked(true);
        if (!sess) {
          setLoading(false);
          return;
        }
        if (sess.role === 'admin' || sess.role === 'empresa' || sess.role === 'coach') {
          setRoleTab(sess.role);
        }

        const res = await fetch('/api/studio/directory', { cache: 'no-store' });
        const data = (await res.json()) as {
          ok?: boolean;
          directory?: StudioDirectoryState;
          error?: string;
        };
        if (cancelled) return;
        if (!res.ok || !data.directory) {
          setErrorBanner(data.error ?? 'Falha ao carregar o diretório do estúdio.');
          return;
        }
        setDirectory(data.directory);
        if (data.directory.organizations.length > 0) {
          setSelectedOrgId((prev) =>
            data.directory!.organizations.some((o) => o.id === prev)
              ? prev
              : data.directory!.organizations[0].id,
          );
        }
        if (data.directory.coaches.length > 0) {
          setStudentCoachId((prev) =>
            data.directory!.coaches.some((c) => c.id === prev)
              ? prev
              : data.directory!.coaches[0].id,
          );
        }
        const firstStudentId = data.directory.students[0]?.userId ?? '';
        if (firstStudentId) {
          setSelectedStudentId(firstStudentId);
        }
      } catch {
        if (!cancelled) {
          setErrorBanner('Falha de rede ao consultar o Portal do Estúdio.');
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
          setAuthChecked(true);
        }
      }
    }
    void initSessionAndDirectory();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!selectedStudentId || !authSession) {
      return;
    }
    let cancelled = false;
    async function fetchStudent() {
      setLoadingStudent(true);
      setErrorBanner(null);
      try {
        const res = await fetch(
          `/api/studio/coach/students/${encodeURIComponent(selectedStudentId)}`,
          { cache: 'no-store' },
        );
        const data = (await res.json()) as {
          ok?: boolean;
          view?: CoachStudentSafeView;
          error?: string;
        };
        if (cancelled) return;
        if (!res.ok || !data.view) {
          setStudentView(null);
          setErrorBanner(data.error ?? 'Não foi possível carregar os dados operacionais do aluno.');
          return;
        }
        setStudentView(data.view);
        setEditPlanName(data.view.weeklyPlan.sourceLabel);
        setEditDays(data.view.weeklyPlan.days);
      } catch {
        if (!cancelled) {
          setErrorBanner('Falha de rede ao carregar visão do Coach.');
        }
      } finally {
        if (!cancelled) {
          setLoadingStudent(false);
        }
      }
    }
    void fetchStudent();
    return () => {
      cancelled = true;
    };
  }, [selectedStudentId, authSession]);

  const handleCreateOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorBanner(null);
    setStatusBanner(null);
    const res = await fetch('/api/studio/directory', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'create_organization',
        name: orgName,
        city: orgCity,
        country: orgCountry,
      }),
    });
    const data = (await res.json()) as {
      ok?: boolean;
      organization?: { id: string; name: string };
      directory?: StudioDirectoryState;
      error?: string;
    };
    if (!res.ok || !data.directory) {
      setErrorBanner(data.error ?? 'Erro ao criar empresa.');
      return;
    }
    setDirectory(data.directory);
    if (data.organization) setSelectedOrgId(data.organization.id);
    setOrgName('');
    setStatusBanner(`Estúdio "${data.organization?.name}" criado com sucesso.`);
  };

  const handleCreateCoach = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorBanner(null);
    setStatusBanner(null);
    const res = await fetch('/api/studio/directory', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'create_coach',
        organizationId: selectedOrgId,
        name: coachName,
        email: coachEmail,
        specialty: coachSpecialty,
      }),
    });
    const data = (await res.json()) as {
      ok?: boolean;
      coach?: { id: string; name: string };
      directory?: StudioDirectoryState;
      error?: string;
    };
    if (!res.ok || !data.directory) {
      setErrorBanner(data.error ?? 'Erro ao cadastrar Coach.');
      return;
    }
    setDirectory(data.directory);
    if (data.coach) setStudentCoachId(data.coach.id);
    let loginMsg = '';
    if (coachPassword.trim().length >= 8 && data.coach) {
      const authRes = await fetch('/api/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'provision_staff',
          email: coachEmail,
          password: coachPassword,
          name: coachName,
          role: 'coach',
          orgId: selectedOrgId,
          linkedUserId: data.coach.id,
        }),
      });
      if (authRes.ok) {
        loginMsg = ' Acesso de login criado para o Coach.';
      }
    }
    setCoachName('');
    setCoachEmail('');
    setCoachPassword('');
    setStatusBanner(`Coach "${data.coach?.name}" cadastrado no estúdio.${loginMsg}`);
  };

  const handleProvisionStaffLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorBanner(null);
    setStatusBanner(null);
    const res = await fetch('/api/auth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'provision_staff',
        email: staffEmail,
        password: staffPassword,
        name: staffName,
        role: authSession?.role === 'empresa' ? 'coach' : staffRole,
        orgId: selectedOrgId,
      }),
    });
    const data = (await res.json()) as { ok?: boolean; error?: string };
    if (!res.ok || !data.ok) {
      setErrorBanner(data.error ?? 'Erro ao criar login da equipe.');
      return;
    }
    setStaffName('');
    setStaffEmail('');
    setStaffPassword('');
    setStatusBanner(`Login ${staffRole.toUpperCase()} criado com sucesso para o estúdio.`);
  };

  const handleCreateStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorBanner(null);
    setStatusBanner(null);
    const coachesInOrg =
      directory?.coaches.filter((c) => c.orgId === selectedOrgId) ?? [];
    const effectiveCoachId =
      coachesInOrg.find((c) => c.id === studentCoachId)?.id ?? coachesInOrg[0]?.id ?? '';

    const res = await fetch('/api/studio/directory', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'create_student',
        organizationId: selectedOrgId,
        coachId: effectiveCoachId,
        name: studentName,
        email: studentEmail,
        language: studentLanguage,
      }),
    });
    const data = (await res.json()) as {
      ok?: boolean;
      inviteCode?: string;
      userId?: string;
      directory?: StudioDirectoryState;
      error?: string;
    };
    if (!res.ok || !data.directory || !data.inviteCode) {
      setErrorBanner(data.error ?? 'Erro ao gerar convite de aluno.');
      return;
    }
    setDirectory(data.directory);
    setLastCreatedInvite({ name: studentName.trim(), code: data.inviteCode });
    if (data.userId) setSelectedStudentId(data.userId);
    setStudentName('');
    setStudentEmail('');
    setStatusBanner(
      `Aluno cadastrado com convite ${data.inviteCode}. Estado inicial limpo criado (0 XP, sem dados herdados).`,
    );
  };

  const handleSaveCoachPlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!studentView) return;
    setSavingPlan(true);
    setErrorBanner(null);
    setStatusBanner(null);
    try {
      const res = await fetch(
        `/api/studio/coach/students/${encodeURIComponent(studentView.student.userId)}`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'update_weekly_plan',
            coachName: studentView.coachName,
            planName: editPlanName,
            days: editDays,
            note: planNote || undefined,
          }),
        },
      );
      const data = (await res.json()) as {
        ok?: boolean;
        view?: CoachStudentSafeView;
        error?: string;
      };
      if (!res.ok || !data.view) {
        setErrorBanner(data.error ?? 'Erro ao salvar prescrição oficial.');
        return;
      }
      setStudentView(data.view);
      setEditPlanName(data.view.weeklyPlan.sourceLabel);
      setEditDays(data.view.weeklyPlan.days);
      setPlanNote('');
      setStatusBanner(
        `Prescrição oficial salva! O GUTO de ${data.view.profile.userName} já opera sobre este plano semanal.`,
      );
    } finally {
      setSavingPlan(false);
    }
  };

  const handleAckAlert = async (alertId: string) => {
    if (!studentView) return;
    const res = await fetch(
      `/api/studio/coach/students/${encodeURIComponent(studentView.student.userId)}`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'acknowledge_alert', alertId }),
      },
    );
    const data = (await res.json()) as { ok?: boolean; view?: CoachStudentSafeView };
    if (res.ok && data.view) {
      setStudentView(data.view);
    }
  };

  const orgCoaches =
    directory?.coaches.filter((c) => c.orgId === selectedOrgId) ?? [];

  return (
    <div className="min-h-dvh w-full bg-[#ebf4fb] dark:bg-[#071221] text-[#0D2235] dark:text-slate-100 p-4 sm:p-6">
      <div className="max-w-5xl mx-auto space-y-4">
        {/* Top Bar */}
        <header className="guto-chamber rounded-[24px] p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/assets/aistudio/GUTO-logo-HD_317e43bc.png"
              alt="GUTO"
              className="h-7 w-auto object-contain"
            />
            <div className="h-6 w-px bg-cyan-300/60" />
            <div>
              <p className="font-display text-sm font-extrabold uppercase tracking-[0.12em] text-[#0D2235] dark:text-white">
                Portal Operacional do Estúdio
              </p>
              <p className="text-[11px] text-slate-600 dark:text-slate-300">
                Hierarquia real: ADMIN → EMPRESA → COACH → ALUNO (+ GUTO Individual)
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {authSession && (
              <div className="guto-card rounded-full px-3 py-1 text-[11px] font-bold text-[#0D2235] dark:text-cyan-200 inline-flex items-center gap-2">
                <span>
                  {authSession.name} · <strong className="uppercase">{authSession.role}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => void handleStudioLogout()}
                  className="text-rose-600 dark:text-rose-300 underline cursor-pointer"
                >
                  Sair
                </button>
              </div>
            )}
            {authSession && (
              <button
                type="button"
                onClick={() => void loadDirectory()}
                className="guto-cyan-outline rounded-full px-3 py-1.5 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                Atualizar
              </button>
            )}
            <Link
              href="/"
              className="guto-cyan-cta rounded-full px-3.5 py-1.5 text-xs font-extrabold inline-flex items-center gap-1.5"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              App da Dupla
            </Link>
          </div>
        </header>

        {/* Privacy & Scope Notice */}
        <div className="guto-card rounded-[20px] p-3.5 flex flex-wrap items-center justify-between gap-2 border border-cyan-300/60">
          <div className="flex items-center gap-2.5 text-xs">
            <Lock className="w-4 h-4 text-cyan-600 shrink-0" />
            <span>
              <strong>Muralha de Privacidade Ativa:</strong> Admin, Empresa e Coach nunca têm acesso
              às conversas privadas da Dupla nem a memórias pessoais/emocionais.
            </span>
          </div>
          <span className="text-[11px] font-bold text-cyan-800 dark:text-cyan-300 inline-flex items-center gap-1">
            <ShieldCheck className="w-3.5 h-3.5" />
            Coach prescreve treino · Dieta clínica exige nutricionista
          </span>
        </div>

        {statusBanner && (
          <div className="rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-300/80 px-4 py-2.5 text-xs font-semibold text-emerald-900 dark:text-emerald-200 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{statusBanner}</span>
          </div>
        )}
        {errorBanner && (
          <div className="rounded-2xl bg-rose-50 dark:bg-rose-950/50 border border-rose-300/80 px-4 py-2.5 text-xs font-semibold text-rose-800 dark:text-rose-200">
            {errorBanner}
          </div>
        )}

        {!authChecked ? (
          <div className="guto-card rounded-[24px] p-8 max-w-lg mx-auto flex items-center justify-center gap-2 text-xs font-bold text-slate-500">
            <Loader2 className="w-4 h-4 animate-spin text-cyan-600" />
            Verificando sessão do Portal Estúdio...
          </div>
        ) : !authSession ? (
          <section className="guto-card rounded-[24px] p-6 max-w-lg mx-auto space-y-4">
            <div className="flex items-center gap-2.5">
              <KeyRound className="w-5 h-5 text-cyan-600" />
              <div>
                <h1 className="font-display text-base font-extrabold text-[#0D2235] dark:text-white">
                  {needsBootstrap
                    ? 'Configuração Inicial — Admin do Estúdio'
                    : 'Autenticação do Portal Estúdio'}
                </h1>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  {needsBootstrap
                    ? 'Nenhuma conta demonstrativa ativa. Defina o primeiro Admin real (senha mínima de 8 caracteres).'
                    : 'Sessão real assinada obrigatória para acessar alunos, prescrições e cadastros.'}
                </p>
              </div>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleStudioLogin(loginEmail, loginPassword);
              }}
              className="space-y-3"
            >
              {needsBootstrap && (
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Nome do Admin
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Seu nome"
                    value={loginName}
                    onChange={(e) => setLoginName(e.target.value)}
                    className="w-full rounded-xl border border-cyan-200 dark:border-slate-700 bg-white/90 dark:bg-slate-900 px-3 py-2 text-sm"
                  />
                </div>
              )}
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  E-mail profissional
                </label>
                <input
                  type="email"
                  required
                  placeholder="voce@estudio.com"
                  value={loginEmail}
                  onChange={(e) => setLoginEmail(e.target.value)}
                  className="w-full rounded-xl border border-cyan-200 dark:border-slate-700 bg-white/90 dark:bg-slate-900 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  Senha {needsBootstrap ? '(mín. 8 caracteres)' : ''}
                </label>
                <input
                  type="password"
                  required
                  minLength={needsBootstrap ? 8 : 6}
                  placeholder="••••••••"
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  className="w-full rounded-xl border border-cyan-200 dark:border-slate-700 bg-white/90 dark:bg-slate-900 px-3 py-2 text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={authSubmitting}
                className="w-full guto-cyan-cta rounded-full py-2.5 text-xs font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
              >
                {authSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {needsBootstrap ? 'Criar Admin e Entrar' : 'Entrar no Portal Estúdio'}
              </button>
            </form>
          </section>
        ) : (
        <>
        {/* Role Selector (scoped strictly to authenticated RBAC role) */}
        <nav
          aria-label="Papéis do Portal Estúdio"
          className="guto-card rounded-full p-1.5 flex flex-wrap gap-1.5 max-w-md"
        >
          {(
            [
              { id: 'admin', label: '1. Admin', icon: Building2, roles: ['admin'] },
              { id: 'empresa', label: '2. Empresa', icon: Users, roles: ['admin', 'empresa'] },
              { id: 'coach', label: '3. Coach', icon: Dumbbell, roles: ['admin', 'empresa', 'coach'] },
            ] as const
          )
            .filter((item) => (item.roles as readonly string[]).includes(authSession?.role ?? ''))
            .map((item) => {
              const Icon = item.icon;
              const active = roleTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setRoleTab(item.id)}
                  className={`flex-1 rounded-full py-2 px-3 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
                    active ? 'guto-cyan-cta' : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {item.label}
                </button>
              );
            })}
        </nav>

        {/* ============================================================== */}
        {/* TAB 1: ADMIN (ORGANIZAÇÕES / ESTÚDIOS + GUTO INDIVIDUAL)       */}
        {/* ============================================================== */}
        {roleTab === 'admin' && directory && (
          <div className="grid md:grid-cols-2 gap-4">
            <section className="guto-chamber rounded-[24px] p-4 space-y-3">
              <h2 className="font-display text-sm font-extrabold uppercase tracking-wider text-cyan-800 dark:text-cyan-300">
                Empresas / Estúdios Ativos ({directory.organizations.length})
              </h2>
              <div className="space-y-2">
                {directory.organizations.map((org) => {
                  const coachCount = directory.coaches.filter(
                    (c) => c.orgId === org.id,
                  ).length;
                  const studentCount = directory.students.filter(
                    (s) => s.orgId === org.id,
                  ).length;
                  return (
                    <div
                      key={org.id}
                      className="guto-card rounded-[18px] p-3 flex items-center justify-between gap-2"
                    >
                      <div>
                        <p className="font-display text-sm font-extrabold">
                          {org.name}{' '}
                          {org.kind === 'individual_internal' && (
                            <span className="ml-1 text-[10px] font-mono uppercase px-2 py-0.5 rounded-full bg-cyan-100 dark:bg-cyan-900/60 text-cyan-800 dark:text-cyan-200">
                              Interno
                            </span>
                          )}
                        </p>
                        <p className="text-[11px] text-slate-600 dark:text-slate-300">
                          {org.city}, {org.country} · {coachCount} coach(es) · {studentCount}{' '}
                          aluno(s)
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedOrgId(org.id);
                          setRoleTab('empresa');
                        }}
                        className="guto-cyan-outline rounded-full px-3 py-1 text-[11px] font-bold cursor-pointer"
                      >
                        Gerenciar
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>

            <section className="guto-chamber rounded-[24px] p-4 space-y-3">
              <h2 className="font-display text-sm font-extrabold uppercase tracking-wider text-cyan-800 dark:text-cyan-300">
                Cadastrar Novo Estúdio
              </h2>
              <form onSubmit={handleCreateOrg} className="space-y-2.5">
                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300">
                  Nome do Estúdio / Empresa
                  <input
                    type="text"
                    required
                    value={orgName}
                    onChange={(e) => setOrgName(e.target.value)}
                    placeholder="Ex: Studio Forza Torino"
                    className="mt-1 w-full rounded-xl bg-white dark:bg-slate-900 border border-cyan-200 dark:border-slate-700 px-3 py-2 text-xs"
                  />
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="block text-xs font-bold text-slate-600 dark:text-slate-300">
                    Cidade
                    <input
                      type="text"
                      value={orgCity}
                      onChange={(e) => setOrgCity(e.target.value)}
                      className="mt-1 w-full rounded-xl bg-white dark:bg-slate-900 border border-cyan-200 dark:border-slate-700 px-3 py-2 text-xs"
                    />
                  </label>
                  <label className="block text-xs font-bold text-slate-600 dark:text-slate-300">
                    País
                    <input
                      type="text"
                      value={orgCountry}
                      onChange={(e) => setOrgCountry(e.target.value)}
                      className="mt-1 w-full rounded-xl bg-white dark:bg-slate-900 border border-cyan-200 dark:border-slate-700 px-3 py-2 text-xs"
                    />
                  </label>
                </div>
                <button
                  type="submit"
                  className="guto-cyan-cta rounded-full px-4 py-2.5 text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  Criar Estúdio
                </button>
              </form>
            </section>
          </div>
        )}

        {/* ============================================================== */}
        {/* TAB 2: EMPRESA (COACHES + CONVITES DE ALUNOS)                  */}
        {/* ============================================================== */}
        {roleTab === 'empresa' && directory && (
          <div className="space-y-4">
            <div className="guto-card rounded-[20px] p-3.5 flex flex-wrap items-center gap-3">
              <span className="text-xs font-extrabold uppercase tracking-wider text-cyan-800 dark:text-cyan-300">
                Estúdio Selecionado:
              </span>
              <select
                value={selectedOrgId}
                onChange={(e) => setSelectedOrgId(e.target.value)}
                className="rounded-xl bg-white dark:bg-slate-900 border border-cyan-300 dark:border-slate-700 px-3 py-1.5 text-xs font-bold"
              >
                {directory.organizations.map((org) => (
                  <option key={org.id} value={org.id}>
                    {org.name} ({org.city})
                  </option>
                ))}
              </select>
            </div>

            {lastCreatedInvite && (
              <div className="guto-cyan-outline rounded-[20px] p-4 bg-white/95 dark:bg-slate-900/90 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <KeyRound className="w-5 h-5 text-cyan-600" />
                  <div>
                    <p className="text-xs font-bold text-slate-600 dark:text-slate-300">
                      Convite gerado para <strong>{lastCreatedInvite.name}</strong> (usar na Tela 02
                      do app):
                    </p>
                    <p className="font-mono text-lg font-extrabold text-cyan-700 dark:text-cyan-300">
                      {lastCreatedInvite.code}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void navigator.clipboard?.writeText(lastCreatedInvite.code)}
                  className="guto-cyan-cta rounded-full px-3.5 py-2 text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  Copiar código
                </button>
              </div>
            )}

            <div className="grid md:grid-cols-2 gap-4">
              {/* Create Student & Generate Invite */}
              <section className="guto-chamber rounded-[24px] p-4 space-y-3">
                <h2 className="font-display text-sm font-extrabold uppercase tracking-wider text-cyan-800 dark:text-cyan-300">
                  Convidar Novo Aluno (Nasce Limpo · 0 XP)
                </h2>
                <form onSubmit={handleCreateStudent} className="space-y-2.5">
                  <label className="block text-xs font-bold text-slate-600 dark:text-slate-300">
                    Nome do Aluno
                    <input
                      type="text"
                      required
                      value={studentName}
                      onChange={(e) => setStudentName(e.target.value)}
                      placeholder="Ex: Giulia Bianchi"
                      className="mt-1 w-full rounded-xl bg-white dark:bg-slate-900 border border-cyan-200 dark:border-slate-700 px-3 py-2 text-xs"
                    />
                  </label>
                  <label className="block text-xs font-bold text-slate-600 dark:text-slate-300">
                    E-mail do Aluno
                    <input
                      type="email"
                      required
                      value={studentEmail}
                      onChange={(e) => setStudentEmail(e.target.value)}
                      placeholder="giulia@esempio.it"
                      className="mt-1 w-full rounded-xl bg-white dark:bg-slate-900 border border-cyan-200 dark:border-slate-700 px-3 py-2 text-xs"
                    />
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-300">
                      Coach Responsável
                      <select
                        value={
                          orgCoaches.find((c) => c.id === studentCoachId)?.id ??
                          orgCoaches[0]?.id ??
                          ''
                        }
                        onChange={(e) => setStudentCoachId(e.target.value)}
                        className="mt-1 w-full rounded-xl bg-white dark:bg-slate-900 border border-cyan-200 dark:border-slate-700 px-2.5 py-2 text-xs"
                      >
                        {orgCoaches.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-300">
                      Idioma Inicial
                      <select
                        value={studentLanguage}
                        onChange={(e) => setStudentLanguage(e.target.value as AppLanguage)}
                        className="mt-1 w-full rounded-xl bg-white dark:bg-slate-900 border border-cyan-200 dark:border-slate-700 px-2.5 py-2 text-xs"
                      >
                        <option value="it-IT">Italiano (IT)</option>
                        <option value="pt-BR">Português (BR)</option>
                        <option value="en-US">English (US)</option>
                      </select>
                    </label>
                  </div>
                  <button
                    type="submit"
                    disabled={orgCoaches.length === 0}
                    className="guto-cyan-cta rounded-full px-4 py-2.5 text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <KeyRound className="w-4 h-4" />
                    Gerar Convite &amp; Criar Aluno
                  </button>
                </form>
              </section>

              {/* Create Coach */}
              <section className="guto-chamber rounded-[24px] p-4 space-y-3">
                <h2 className="font-display text-sm font-extrabold uppercase tracking-wider text-cyan-800 dark:text-cyan-300">
                  Cadastrar Coach no Estúdio ({orgCoaches.length})
                </h2>
                <form onSubmit={handleCreateCoach} className="space-y-2.5">
                  <label className="block text-xs font-bold text-slate-600 dark:text-slate-300">
                    Nome do Coach
                    <input
                      type="text"
                      required
                      value={coachName}
                      onChange={(e) => setCoachName(e.target.value)}
                      placeholder="Ex: Coach Elena Conti"
                      className="mt-1 w-full rounded-xl bg-white dark:bg-slate-900 border border-cyan-200 dark:border-slate-700 px-3 py-2 text-xs"
                    />
                  </label>
                  <label className="block text-xs font-bold text-slate-600 dark:text-slate-300">
                    E-mail profissional
                    <input
                      type="email"
                      required
                      value={coachEmail}
                      onChange={(e) => setCoachEmail(e.target.value)}
                      placeholder="elena@movimentomilano.it"
                      className="mt-1 w-full rounded-xl bg-white dark:bg-slate-900 border border-cyan-200 dark:border-slate-700 px-3 py-2 text-xs"
                    />
                  </label>
                  <label className="block text-xs font-bold text-slate-600 dark:text-slate-300">
                    Especialidade
                    <input
                      type="text"
                      value={coachSpecialty}
                      onChange={(e) => setCoachSpecialty(e.target.value)}
                      className="mt-1 w-full rounded-xl bg-white dark:bg-slate-900 border border-cyan-200 dark:border-slate-700 px-3 py-2 text-xs"
                    />
                  </label>
                  <label className="block text-xs font-bold text-slate-600 dark:text-slate-300">
                    Senha de acesso do Coach (opcional, mín. 8 caracteres)
                    <input
                      type="password"
                      minLength={8}
                      value={coachPassword}
                      onChange={(e) => setCoachPassword(e.target.value)}
                      placeholder="Criar login imediato no /studio"
                      className="mt-1 w-full rounded-xl bg-white dark:bg-slate-900 border border-cyan-200 dark:border-slate-700 px-3 py-2 text-xs"
                    />
                  </label>
                  <button
                    type="submit"
                    className="guto-cyan-outline rounded-full px-4 py-2 text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <UserCheck className="w-4 h-4 text-cyan-600" />
                    Adicionar Coach
                  </button>
                </form>

                {authSession?.role === 'admin' && (
                  <div className="pt-3 mt-3 border-t border-cyan-100 dark:border-slate-800 space-y-2">
                    <h3 className="font-display text-xs font-extrabold uppercase tracking-wider text-cyan-800 dark:text-cyan-300">
                      Provisionar Login de Equipe (Empresa / Coach)
                    </h3>
                    <form onSubmit={handleProvisionStaffLogin} className="space-y-2">
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="text"
                          required
                          value={staffName}
                          onChange={(e) => setStaffName(e.target.value)}
                          placeholder="Nome do responsável"
                          className="rounded-xl bg-white dark:bg-slate-900 border border-cyan-200 dark:border-slate-700 px-3 py-1.5 text-xs"
                        />
                        <select
                          value={staffRole}
                          onChange={(e) => setStaffRole(e.target.value as 'empresa' | 'coach')}
                          className="rounded-xl bg-white dark:bg-slate-900 border border-cyan-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-bold"
                        >
                          <option value="empresa">Perfil Empresa</option>
                          <option value="coach">Perfil Coach</option>
                        </select>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="email"
                          required
                          value={staffEmail}
                          onChange={(e) => setStaffEmail(e.target.value)}
                          placeholder="gestor@estudio.com"
                          className="rounded-xl bg-white dark:bg-slate-900 border border-cyan-200 dark:border-slate-700 px-3 py-1.5 text-xs"
                        />
                        <input
                          type="password"
                          required
                          minLength={8}
                          value={staffPassword}
                          onChange={(e) => setStaffPassword(e.target.value)}
                          placeholder="Senha (mín. 8 chars)"
                          className="rounded-xl bg-white dark:bg-slate-900 border border-cyan-200 dark:border-slate-700 px-3 py-1.5 text-xs"
                        />
                      </div>
                      <button
                        type="submit"
                        className="guto-cyan-outline rounded-full px-3.5 py-1.5 text-[11px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <KeyRound className="w-3.5 h-3.5 text-cyan-600" />
                        Criar Login para o Estúdio Selecionado
                      </button>
                    </form>
                  </div>
                )}
              </section>
            </div>
          </div>
        )}

        {/* ============================================================== */}
        {/* TAB 3: COACH (VISÃO SEGURA + PRESCRIÇÃO OFICIAL + ALERTAS)     */}
        {/* ============================================================== */}
        {roleTab === 'coach' && directory && (
          <div className="grid lg:grid-cols-3 gap-4">
            {/* Student List + Direct Coach Invite Creation */}
            <aside className="guto-chamber rounded-[24px] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-xs font-extrabold uppercase tracking-wider text-cyan-800 dark:text-cyan-300">
                  Alunos ({directory.students.length})
                </h2>
                {authSession?.role !== 'coach' && (
                  <button
                    type="button"
                    onClick={() => setRoleTab('empresa')}
                    className="text-[11px] font-bold text-cyan-700 dark:text-cyan-300 underline cursor-pointer"
                  >
                    + Gerenciar Empresa
                  </button>
                )}
              </div>

              {lastCreatedInvite && (
                <div className="guto-cyan-outline rounded-[16px] p-3 bg-white/95 dark:bg-slate-900/90 space-y-1.5">
                  <p className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                    Convite de <strong>{lastCreatedInvite.name}</strong>:
                  </p>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-sm font-extrabold text-cyan-700 dark:text-cyan-300">
                      {lastCreatedInvite.code}
                    </span>
                    <button
                      type="button"
                      onClick={() => void navigator.clipboard?.writeText(lastCreatedInvite.code)}
                      className="guto-cyan-cta rounded-full px-2.5 py-1 text-[10px] font-extrabold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Copy className="w-3 h-3" />
                      Copiar
                    </button>
                  </div>
                </div>
              )}

              <form onSubmit={handleCreateStudent} className="guto-card rounded-[16px] p-3 space-y-2">
                <p className="text-[10px] font-extrabold uppercase tracking-wider text-cyan-800 dark:text-cyan-300">
                  Criar acesso de aluno (Convite único)
                </p>
                <input
                  type="text"
                  required
                  value={studentName}
                  onChange={(e) => setStudentName(e.target.value)}
                  placeholder="Nome do aluno"
                  className="w-full rounded-xl bg-white dark:bg-slate-900 border border-cyan-200 dark:border-slate-700 px-2.5 py-1.5 text-xs"
                />
                <input
                  type="email"
                  required
                  value={studentEmail}
                  onChange={(e) => setStudentEmail(e.target.value)}
                  placeholder="E-mail do aluno"
                  className="w-full rounded-xl bg-white dark:bg-slate-900 border border-cyan-200 dark:border-slate-700 px-2.5 py-1.5 text-xs"
                />
                <div className="grid grid-cols-2 gap-1.5">
                  <select
                    value={studentLanguage}
                    onChange={(e) => setStudentLanguage(e.target.value as AppLanguage)}
                    className="rounded-xl bg-white dark:bg-slate-900 border border-cyan-200 dark:border-slate-700 px-2 py-1.5 text-[11px]"
                  >
                    <option value="pt-BR">Português (BR)</option>
                    <option value="it-IT">Italiano (IT)</option>
                    <option value="en-US">English (US)</option>
                  </select>
                  <button
                    type="submit"
                    disabled={directory.coaches.length === 0}
                    className="guto-cyan-cta rounded-full px-3 py-1.5 text-[11px] font-extrabold inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    <KeyRound className="w-3 h-3" />
                    Gerar convite
                  </button>
                </div>
              </form>

              {directory.students.length === 0 ? (
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  Nenhum aluno vinculado ainda. Gere o primeiro código de convite acima.
                </p>
              ) : (
                <div className="space-y-2">
                  {directory.students.map((stu) => {
                    const active = stu.userId === selectedStudentId;
                    const org = directory.organizations.find((o) => o.id === stu.orgId);
                    return (
                      <button
                        key={stu.userId}
                        type="button"
                        onClick={() => setSelectedStudentId(stu.userId)}
                        className={`w-full text-left rounded-[16px] p-3 transition-all cursor-pointer ${
                          active
                            ? 'guto-cyan-outline bg-white dark:bg-slate-900'
                            : 'guto-card hover:border-cyan-300'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-display text-xs font-extrabold truncate">
                            {stu.name}
                          </span>
                          <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded-full bg-cyan-100/80 dark:bg-cyan-900/50 text-cyan-800 dark:text-cyan-200">
                            {stu.inviteCode}
                          </span>
                        </div>
                        <p className="text-[10.5px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                          {org?.name} · {stu.language} ·{' '}
                          {stu.activated ? 'Ativo' : 'Convite pendente'}
                        </p>
                      </button>
                    );
                  })}
                </div>
              )}
            </aside>

            {/* Student Safe Operational Detail */}
            <section className="lg:col-span-2 space-y-4">
              {loadingStudent ? (
                <div className="guto-chamber rounded-[24px] p-8 flex items-center justify-center gap-2 text-xs font-bold text-cyan-700">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Carregando dados operacionais do aluno...
                </div>
              ) : !studentView ? (
                <div className="guto-chamber rounded-[24px] p-6 text-xs text-slate-600 dark:text-slate-300">
                  Selecione um aluno à esquerda ou cadastre um novo aluno na aba{' '}
                  <strong>2. Empresa</strong> para acompanhar aderência, alertas operacionais e
                  prescrever o plano semanal de treino.
                </div>
              ) : (
                <>
                  {/* Progress & Operational Profile */}
                  <div className="guto-chamber rounded-[24px] p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-[10px] font-extrabold uppercase tracking-wider text-cyan-700 dark:text-cyan-400">
                          {studentView.organizationName} · {studentView.coachName}
                        </p>
                        <h2 className="font-display text-lg font-extrabold">
                          GUTO &amp; {studentView.profile.userName}
                        </h2>
                      </div>
                      <div className="flex items-center gap-2 text-xs font-mono font-bold">
                        <span className="rounded-full bg-cyan-100 dark:bg-cyan-900/50 px-3 py-1 text-cyan-900 dark:text-cyan-200">
                          {studentView.progress.stageLabel} · {studentView.progress.xpTotal} XP
                        </span>
                        <span className="rounded-full bg-white dark:bg-slate-800 border border-cyan-200 dark:border-slate-700 px-3 py-1">
                          {studentView.progress.validatedWorkoutsCount} treino(s)
                        </span>
                      </div>
                    </div>

                    <div className="grid sm:grid-cols-3 gap-2 text-xs">
                      <div className="guto-card rounded-2xl p-2.5">
                        <p className="text-[10px] font-bold uppercase text-slate-500">Objetivo</p>
                        <p className="font-bold capitalize">{studentView.profile.objective}</p>
                        <p className="text-[11px] text-slate-500">
                          {studentView.profile.calibration.weightKg}kg ·{' '}
                          {studentView.profile.calibration.heightCm}cm ·{' '}
                          {studentView.profile.calibration.fitnessLevel}
                        </p>
                      </div>
                      <div className="guto-card rounded-2xl p-2.5">
                        <p className="text-[10px] font-bold uppercase text-slate-500">
                          Sessão de Hoje ({studentView.progress.activeDate})
                        </p>
                        <p className="font-bold truncate">{studentView.todayWorkout.title}</p>
                        <p className="text-[11px] text-slate-500">
                          {studentView.todayWorkout.status} · {studentView.todayWorkout.durationMin}{' '}
                          min
                        </p>
                      </div>
                      <div className="guto-card rounded-2xl p-2.5">
                        <p className="text-[10px] font-bold uppercase text-slate-500">
                          Limitações Físicas Ativas
                        </p>
                        <p className="font-semibold text-[11px]">
                          {studentView.profile.activePhysicalLimitations.length > 0
                            ? studentView.profile.activePhysicalLimitations.join(' · ')
                            : 'Nenhuma limitação sinalizada'}
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Operational Coach Alerts (NO private chat!) */}
                  <div className="guto-chamber rounded-[24px] p-4 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <h3 className="font-display text-xs font-extrabold uppercase tracking-wider text-cyan-800 dark:text-cyan-300 inline-flex items-center gap-1.5">
                        <Bell className="w-3.5 h-3.5" />
                        Alertas Operacionais do GUTO ({studentView.coachAlerts.length})
                      </h3>
                      <span className="text-[10px] text-slate-500">
                        Chat privado da Dupla excluído por design
                      </span>
                    </div>

                    {studentView.coachAlerts.length === 0 ? (
                      <p className="text-xs text-slate-500">
                        Nenhuma adaptação, falta ou limitação sinalizada ainda.
                      </p>
                    ) : (
                      <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
                        {studentView.coachAlerts.map((alert) => (
                          <div
                            key={alert.id}
                            className="guto-card rounded-2xl p-2.5 flex items-center justify-between gap-2 text-xs"
                          >
                            <div>
                              <span className="font-mono text-[10px] font-bold text-cyan-700 dark:text-cyan-300 mr-1.5">
                                [{alert.date} · {alert.kind}]
                              </span>
                              <span>{alert.summary}</span>
                            </div>
                            {!alert.acknowledgedByCoach ? (
                              <button
                                type="button"
                                onClick={() => void handleAckAlert(alert.id)}
                                className="shrink-0 guto-cyan-outline rounded-full px-2.5 py-1 text-[10px] font-bold cursor-pointer"
                              >
                                Ciente
                              </button>
                            ) : (
                              <span className="shrink-0 text-[10px] font-bold text-emerald-600">
                                Visto
                              </span>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Official Weekly Training Prescription Editor */}
                  <form
                    onSubmit={handleSaveCoachPlan}
                    className="guto-chamber rounded-[24px] p-4 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="font-display text-xs font-extrabold uppercase tracking-wider text-cyan-800 dark:text-cyan-300 inline-flex items-center gap-1.5">
                        <ClipboardList className="w-3.5 h-3.5" />
                        Prescrição Semanal Oficial do Coach
                      </h3>
                      <span className="text-[10.5px] font-semibold text-slate-500">
                        {studentView.weeklyPlan.prescribedBy === 'coach'
                          ? `Ativa por ${studentView.weeklyPlan.coachName}`
                          : 'Plano base calibrado (ainda não personalizado pelo Coach)'}
                      </span>
                    </div>

                    <div className="grid sm:grid-cols-2 gap-2">
                      <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300">
                        Nome do Plano Semanal
                        <input
                          type="text"
                          value={editPlanName}
                          onChange={(e) => setEditPlanName(e.target.value)}
                          className="mt-1 w-full rounded-xl bg-white dark:bg-slate-900 border border-cyan-200 dark:border-slate-700 px-3 py-1.5 text-xs"
                        />
                      </label>
                      <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300">
                        Nota operacional para o GUTO
                        <input
                          type="text"
                          value={planNote}
                          onChange={(e) => setPlanNote(e.target.value)}
                          placeholder="Ex: Priorizar estabilidade de ombro nesta semana"
                          className="mt-1 w-full rounded-xl bg-white dark:bg-slate-900 border border-cyan-200 dark:border-slate-700 px-3 py-1.5 text-xs"
                        />
                      </label>
                    </div>

                    <div className="space-y-1.5">
                      {editDays.map((day, idx) => (
                        <CoachExerciseEditor
                          key={day.dayOfWeek}
                          day={day}
                          dayLabel={WEEKDAY_SHORT[day.dayOfWeek]}
                          studentLanguage={studentView.profile.language}
                          onChangeDay={(updatedDay) => {
                            const next = [...editDays];
                            next[idx] = updatedDay;
                            setEditDays(next);
                          }}
                        />
                      ))}
                    </div>

                    <button
                      type="submit"
                      disabled={savingPlan}
                      className="guto-cyan-cta rounded-full px-5 py-2.5 text-xs font-extrabold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
                    >
                      {savingPlan && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      Salvar Prescrição Oficial para o GUTO
                    </button>
                  </form>
                </>
              )}
            </section>
          </div>
        )}
        </>
        )}
      </div>
    </div>
  );
}
