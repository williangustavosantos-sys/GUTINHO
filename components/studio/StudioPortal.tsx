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
import DietEditor from './DietEditor';
import MonthAgenda from './MonthAgenda';
import type {
  AppLanguage,
  CustomExerciseSubmission,
  StudioDirectoryState,
  StudioProfessionalRole,
  WeeklyPlanDay,
} from '@/lib/guto-types';
import CoachExerciseEditor from './CoachExerciseEditor';
import { validateCustomExerciseSubmission } from '@/lib/guto-custom-exercise-validation';

type StudioRoleTab = 'admin' | 'empresa' | 'coach' | 'banco';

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
  const [coachProfRole, setCoachProfRole] = useState<StudioProfessionalRole>('coach');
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
  const [dietEditorOpen, setDietEditorOpen] = useState(false);
  const [loadingStudent, setLoadingStudent] = useState(false);
  const [savingPlan, setSavingPlan] = useState(false);
  const [editPlanName, setEditPlanName] = useState('');
  const [editDays, setEditDays] = useState<WeeklyPlanDay[]>([]);
  const [planNote, setPlanNote] = useState('');
  const [modalityBusy, setModalityBusy] = useState<string | null>(null);
  const [draftLoadEdits, setDraftLoadEdits] = useState<Record<string, Record<string, string>>>({});
  const [draftScopeChoice, setDraftScopeChoice] = useState<Record<string, 'single_session' | 'all_occurrences'>>({});
  const [reviewingDraftId, setReviewingDraftId] = useState<string | null>(null);

  // Banco GUTO (89 catalog + custom exercises)
  const [bancoStats, setBancoStats] = useState<{
    totalCatalog: number;
    physicalMediaPresentCount: number;
    missingMediaCount: number;
    customExercises: CustomExerciseSubmission[];
  } | null>(null);
  const [customExName, setCustomExName] = useState('');
  const [customExGroup, setCustomExGroup] = useState('peito');
  const [customExVideoUrl, setCustomExVideoUrl] = useState('');
  const [customExDuration, setCustomExDuration] = useState('');
  const [customExSizeMb, setCustomExSizeMb] = useState('');
  const [customExHeight, setCustomExHeight] = useState('');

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
        professionalRole: coachProfRole,
        canPrescribeDiet: coachProfRole === 'nutritionist' || coachProfRole === 'coach_nutritionist',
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

  const loadBancoGuto = async () => {
    try {
      const res = await fetch('/api/studio/exercises', { cache: 'no-store' });
      const data = (await res.json()) as {
        ok?: boolean;
        totalCatalog?: number;
        physicalMediaPresentCount?: number;
        missingMediaCount?: number;
        customExercises?: CustomExerciseSubmission[];
      };
      if (data.ok) {
        setBancoStats({
          totalCatalog: data.totalCatalog ?? 89,
          physicalMediaPresentCount: data.physicalMediaPresentCount ?? 0,
          missingMediaCount: data.missingMediaCount ?? 89,
          customExercises: data.customExercises ?? [],
        });
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (roleTab !== 'banco' || !authSession) return;
    let cancelled = false;
    fetch('/api/studio/exercises', { cache: 'no-store' })
      .then((res) => res.json())
      .then((data: {
        ok?: boolean;
        totalCatalog?: number;
        physicalMediaPresentCount?: number;
        missingMediaCount?: number;
        customExercises?: CustomExerciseSubmission[];
      }) => {
        if (!cancelled && data.ok) {
          setBancoStats({
            totalCatalog: data.totalCatalog ?? 89,
            physicalMediaPresentCount: data.physicalMediaPresentCount ?? 0,
            missingMediaCount: data.missingMediaCount ?? 89,
            customExercises: data.customExercises ?? [],
          });
        }
      })
      .catch(() => {
        // ignore
      });
    return () => {
      cancelled = true;
    };
  }, [roleTab, authSession]);

  const handleStudentModalityAction = async (
    action: string,
    payload: Record<string, unknown> = {},
    successMsg: string,
  ) => {
    if (!studentView) return;
    setModalityBusy(action);
    setErrorBanner(null);
    setStatusBanner(null);
    try {
      const res = await fetch(
        `/api/studio/coach/students/${encodeURIComponent(studentView.student.userId)}`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action, ...payload }),
        },
      );
      const data = (await res.json()) as {
        ok?: boolean;
        view?: CoachStudentSafeView;
        detached?: boolean;
        error?: string;
      };
      if (!res.ok) {
        setErrorBanner(data.error ?? 'Falha ao executar ação operacional.');
        return;
      }
      if (data.detached) {
        setStudentView(null);
        setSelectedStudentId('');
        await loadDirectory();
        setStatusBanner(successMsg);
        return;
      }
      if (data.view) {
        setStudentView(data.view);
        setEditPlanName(data.view.weeklyPlan.sourceLabel);
        setEditDays(data.view.weeklyPlan.days);
      }
      setStatusBanner(successMsg);
    } finally {
      setModalityBusy(null);
    }
  };

  const handleSubmitCustomExercise = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorBanner(null);
    setStatusBanner(null);
    const durationSec = Number(customExDuration);
    const fileSizeMb = Number(customExSizeMb);
    const resolutionHeight = Number(customExHeight);
    const validationError = validateCustomExerciseSubmission({
      name: customExName,
      muscleGroup: customExGroup,
      videoUrl: customExVideoUrl,
      durationSec,
      fileSizeMb,
      resolutionHeight,
      hasAudio: false,
    });
    if (validationError) {
      setErrorBanner(validationError);
      return;
    }
    const res = await fetch('/api/studio/exercises', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'submit_custom',
        name: customExName,
        muscleGroup: customExGroup,
        videoUrl: customExVideoUrl,
        durationSec,
        fileSizeMb,
        resolutionHeight,
        hasAudio: false,
      }),
    });
    const data = (await res.json()) as { ok?: boolean; error?: string };
    if (!res.ok || !data.ok) {
      setErrorBanner(data.error ?? 'Erro ao enviar exercício personalizado.');
      return;
    }
    setCustomExName('');
    setCustomExVideoUrl('');
    setCustomExDuration('');
    setCustomExSizeMb('');
    setCustomExHeight('');
    setStatusBanner('Exercício personalizado enviado para aprovação do Admin no Banco GUTO.');
    await loadBancoGuto();
  };

  const handleReviewCustomExercise = async (submissionId: string, decision: 'approved' | 'rejected') => {
    setErrorBanner(null);
    const res = await fetch('/api/studio/exercises', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'review_custom', submissionId, decision }),
    });
    const data = (await res.json()) as { ok?: boolean; error?: string };
    if (!res.ok || !data.ok) {
      setErrorBanner(data.error ?? 'Erro ao revisar exercício.');
      return;
    }
    setStatusBanner(
      decision === 'approved'
        ? 'Exercício aprovado no Banco GUTO.'
        : 'Exercício rejeitado.',
    );
    await loadBancoGuto();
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
          className="guto-card rounded-full p-1.5 flex flex-wrap gap-1.5 max-w-xl"
        >
          {(
            [
              { id: 'admin', label: '1. Admin', icon: Building2, roles: ['admin'] },
              { id: 'empresa', label: '2. Empresa', icon: Users, roles: ['admin', 'empresa'] },
              { id: 'coach', label: '3. Coach', icon: Dumbbell, roles: ['admin', 'empresa', 'coach'] },
              { id: 'banco', label: '4. Banco GUTO', icon: ClipboardList, roles: ['admin', 'empresa', 'coach'] },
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
              {/* Hierarquia de Produto: somente Coach cria acesso de aluno */}
              <section className="guto-chamber rounded-[24px] p-4 space-y-3">
                <h2 className="font-display text-sm font-extrabold uppercase tracking-wider text-cyan-800 dark:text-cyan-300">
                  Equipe de Coaches / Nutricionistas ({orgCoaches.length})
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  Regra canônica do GUTO: <strong>Admin cria Empresa → Empresa cria Coach → somente o Coach cria o acesso do Aluno</strong>.
                  Usuários individuais pertencem à organização interna GUTO Individual.
                </p>
                <div className="space-y-2">
                  {orgCoaches.map((c) => (
                    <div key={c.id} className="guto-card rounded-2xl p-3 flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <p className="font-bold truncate">{c.name}</p>
                        <p className="text-[11px] text-slate-500 truncate">{c.email} · {c.specialty}</p>
                      </div>
                      <span className="shrink-0 font-mono text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-cyan-100 dark:bg-cyan-900/50 text-cyan-800 dark:text-cyan-200 uppercase">
                        {c.canPrescribeDiet ? 'Treino + Dieta' : 'Treino'}
                      </span>
                    </div>
                  ))}
                </div>
              </section>

              {/* Create Coach */}
              <section className="guto-chamber rounded-[24px] p-4 space-y-3">
                <h2 className="font-display text-sm font-extrabold uppercase tracking-wider text-cyan-800 dark:text-cyan-300">
                  Cadastrar Profissional no Estúdio ({orgCoaches.length})
                </h2>
                <form onSubmit={handleCreateCoach} className="space-y-2.5">
                  <label className="block text-xs font-bold text-slate-600 dark:text-slate-300">
                    Nome do Profissional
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
                  <div className="grid grid-cols-2 gap-2">
                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-300">
                      Habilitação Profissional
                      <select
                        value={coachProfRole}
                        onChange={(e) => setCoachProfRole(e.target.value as StudioProfessionalRole)}
                        className="mt-1 w-full rounded-xl bg-white dark:bg-slate-900 border border-cyan-200 dark:border-slate-700 px-2.5 py-2 text-xs"
                      >
                        <option value="coach">Coach (somente Treino)</option>
                        <option value="nutritionist">Nutricionista (Dieta)</option>
                        <option value="coach_nutritionist">Coach + Nutricionista</option>
                      </select>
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
                  </div>
                  <label className="block text-xs font-bold text-slate-600 dark:text-slate-300">
                    Senha de acesso (opcional, mín. 8 caracteres)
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
                    Adicionar Profissional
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

              {authSession?.role === 'coach' ? (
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
              ) : (
                <div className="guto-card rounded-[16px] p-2.5 text-[11px] text-slate-600 dark:text-slate-300">
                  Somente contas com perfil <strong>Coach</strong> criam o acesso de novos alunos.
                </div>
              )}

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
                          {studentView.profile.calibration.sex} ·{' '}
                          {studentView.profile.calibration.age} anos ·{' '}
                          {studentView.profile.calibration.weightKg}kg ·{' '}
                          {studentView.profile.calibration.heightCm}cm ·{' '}
                          {studentView.profile.calibration.fitnessLevel} ·{' '}
                          {studentView.profile.calibration.trainingLocation} ·{' '}
                          {studentView.profile.calibration.city}/{studentView.profile.calibration.country}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          Metas: {studentView.nutritionTargets.dailyCalories} kcal · P{' '}
                          {studentView.nutritionTargets.proteinGrams}g · C{' '}
                          {studentView.nutritionTargets.carbsGrams}g · G{' '}
                          {studentView.nutritionTargets.fatGrams}g · água{' '}
                          {studentView.nutritionTargets.waterMl} ml
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {studentView.profile.calibration.eatsEverything
                            ? 'Come de tudo (declarado).'
                            : `Restrições declaradas: ${studentView.profile.calibration.dietaryRestrictions || '—'}`}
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
                        {studentView.physicalReadiness && !studentView.physicalReadiness.ready ? (
                          <p className="mt-1 inline-flex rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-extrabold text-amber-800">
                            {studentView.physicalReadiness.status === 'paused_for_safety'
                              ? `Pausada por segurança${studentView.physicalReadiness.unsafeExerciseNames.length > 0 ? `: ${studentView.physicalReadiness.unsafeExerciseNames.join(', ')}` : ''}`
                              : 'Aguardando confirmação física'}
                          </p>
                        ) : null}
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

                  {/* 6 Modalidades de Prescrição (Treino + Dieta) & Continuidade Profissional */}
                  <div className="guto-chamber rounded-[24px] p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="font-display text-xs font-extrabold uppercase tracking-wider text-cyan-800 dark:text-cyan-300">
                        Modalidades (Treino &amp; Dieta) + Continuidade
                      </h3>
                      {studentView.student.orgId !== 'org-guto-individual' && (
                        <button
                          type="button"
                          disabled={modalityBusy === 'detach_to_individual'}
                          onClick={() =>
                            void handleStudentModalityAction(
                              'detach_to_individual',
                              { reason: 'Desvinculação pelo painel preservando a mesma Dupla no GUTO Individual.' },
                              'Aluno desvinculado para GUTO Individual preservando a mesma Dupla, histórico e autoria original.',
                            )
                          }
                          className="rounded-full px-3 py-1 text-[10.5px] font-extrabold bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-700 text-rose-700 dark:text-rose-200 cursor-pointer"
                        >
                          Desvincular para GUTO Individual
                        </button>
                      )}
                    </div>

                    <div className="grid sm:grid-cols-2 gap-2.5 text-xs">
                      <div className="guto-card rounded-2xl p-3 space-y-2">
                        <p className="text-[10px] font-extrabold uppercase text-cyan-700 dark:text-cyan-300">
                          Treino · Modalidade ativa: {studentView.weeklyPlan.modality ?? studentView.weeklyPlan.prescribedBy}
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            disabled={Boolean(modalityBusy)}
                            onClick={() =>
                              void handleStudentModalityAction(
                                'generate_workout_guto',
                                {},
                                'Plano de treino GUTO gerado e aplicado.',
                              )
                            }
                            className="guto-cyan-outline rounded-full px-2.5 py-1 text-[10.5px] font-bold cursor-pointer"
                          >
                            Gerar Treino GUTO
                          </button>
                          <button
                            type="button"
                            disabled={Boolean(modalityBusy)}
                            onClick={() =>
                              void handleStudentModalityAction(
                                'propose_workout_collaboration',
                                {},
                                'Rascunho colaborativo de treino criado para revisão.',
                              )
                            }
                            className="guto-cyan-outline rounded-full px-2.5 py-1 text-[10.5px] font-bold cursor-pointer"
                          >
                            Rascunho Colaboração
                          </button>
                        </div>
                      </div>

                      <div className="guto-card rounded-2xl p-3 space-y-2">
                        <p className="text-[10px] font-extrabold uppercase text-cyan-700 dark:text-cyan-300">
                          Dieta · Modalidade ativa: {studentView.dietPlan.modality ?? studentView.dietPlan.prescribedBy ?? 'guto'}
                        </p>
                        <p className="text-[11px] text-slate-600 dark:text-slate-300 truncate">
                          {studentView.dietPlan.sourceLabel} ({studentView.dietPlan.slots.length} refeições)
                          {studentView.dietPlan.suspended && (
                            <span className="ml-1 font-bold text-red-600">
                              · SUSPENSA pelo profissional
                              {studentView.dietPlan.suspensionReason
                                ? ` (${studentView.dietPlan.suspensionReason})`
                                : ''}
                            </span>
                          )}
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            disabled={Boolean(modalityBusy)}
                            onClick={() =>
                              void handleStudentModalityAction(
                                'generate_diet_guto',
                                {},
                                'Dieta GUTO (HiGHS) gerada respeitando todas as restrições.',
                              )
                            }
                            className="guto-cyan-outline rounded-full px-2.5 py-1 text-[10.5px] font-bold cursor-pointer"
                          >
                            Gerar Dieta GUTO (HiGHS)
                          </button>
                          <button
                            type="button"
                            disabled={Boolean(modalityBusy)}
                            onClick={() =>
                              void handleStudentModalityAction(
                                'propose_diet_collaboration',
                                {},
                                'Rascunho colaborativo de dieta (HiGHS) criado.',
                              )
                            }
                            className="guto-cyan-outline rounded-full px-2.5 py-1 text-[10.5px] font-bold cursor-pointer"
                          >
                            Rascunho Dieta (Colab)
                          </button>
                          <button
                            type="button"
                            onClick={() => setDietEditorOpen((v) => !v)}
                            className="guto-cyan-outline rounded-full px-2.5 py-1 text-[10.5px] font-bold cursor-pointer"
                          >
                            {dietEditorOpen ? 'Fechar editor' : 'Editar dieta oficial'}
                          </button>
                          {studentView.canPrescribeDiet &&
                            (studentView.dietPlan.suspended ? (
                              <button
                                type="button"
                                disabled={Boolean(modalityBusy)}
                                onClick={() =>
                                  void handleStudentModalityAction(
                                    'set_diet_suspension',
                                    { suspended: false },
                                    'Dieta oficial reativada.',
                                  )
                                }
                                className="guto-cyan-outline rounded-full px-2.5 py-1 text-[10.5px] font-bold cursor-pointer"
                              >
                                Reativar dieta
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={Boolean(modalityBusy)}
                                onClick={() => {
                                  const reason = window.prompt(
                                    'Motivo da suspensão da dieta (opcional):',
                                    '',
                                  );
                                  if (reason === null) return;
                                  void handleStudentModalityAction(
                                    'set_diet_suspension',
                                    { suspended: true, reason: reason || undefined },
                                    'Dieta oficial suspensa.',
                                  );
                                }}
                                className="guto-cyan-outline rounded-full px-2.5 py-1 text-[10.5px] font-bold cursor-pointer"
                              >
                                Suspender dieta
                              </button>
                            ))} 
                        </div>
                      </div>
                    </div>

                    {dietEditorOpen && studentView.canPrescribeDiet && (
                      <DietEditor
                        userId={studentView.student.userId}
                        authorName={studentView.coachName}
                        initialSlots={studentView.dietPlan.slots}
                        targets={studentView.nutritionTargets}
                        onPublished={(view) => setStudentView(view)}
                      />
                    )}

                    <MonthAgenda agenda={studentView.monthAgenda} activeDate={studentView.progress.activeDate} />

                    {studentView.collaborationDrafts.some((d) => d.status === 'pending_review') && (
                      <div className="space-y-2">
                        <p className="text-[10px] font-extrabold uppercase text-slate-500">
                          Rascunhos &amp; Recomendações Pendentes
                        </p>
                        {studentView.collaborationDrafts
                          .filter((d) => d.status === 'pending_review')
                          .map((draft) => {
                            const isPunctualLoad =
                              draft.domain === 'workout' &&
                              (draft.kind === 'load_progression' ||
                                (Array.isArray(draft.loadAdjustments) &&
                                  draft.loadAdjustments.length > 0));
                            const adjustments = draft.loadAdjustments ?? [];
                            return (
                              <div
                                key={draft.id}
                                className="guto-card rounded-2xl p-3 space-y-2 text-xs"
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <div className="min-w-0">
                                    <span className="font-mono text-[10px] font-bold uppercase text-cyan-700 dark:text-cyan-300 mr-1.5">
                                      [{draft.domain}{isPunctualLoad ? ' · carga pontual' : ''}]
                                    </span>
                                    <span>{draft.rationale}</span>
                                  </div>
                                </div>
                                {!isPunctualLoad && reviewingDraftId === draft.id && (
                                  <div className="space-y-1.5 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-cyan-200/70 dark:border-slate-700 px-2.5 py-2 text-[11px]">
                                    <p className="font-extrabold text-cyan-900 dark:text-cyan-200">
                                      Revisão do rascunho — nada foi publicado ainda.
                                    </p>
                                    {draft.domain === 'workout' &&
                                      (draft.weeklyPlanDays ?? []).map((day) => (
                                        <div key={day.dayOfWeek}>
                                          <span className="font-bold">
                                            {day.title} ({day.durationMin} min{day.isRestDay ? ' · descanso' : ''}):
                                          </span>{' '}
                                          {day.isRestDay
                                            ? '—'
                                            : day.exercises
                                                .map((ex) => `${ex.name}: ${ex.sets.map((s) => `${s.reps}×${s.weightKg}kg`).join(', ')}`)
                                                .join(' · ')}
                                        </div>
                                      ))}
                                    {draft.domain === 'diet' &&
                                      (draft.dietSlots ?? []).map((slot) => (
                                        <div key={`${slot.category}-${slot.targetTime}`}>
                                          <span className="font-bold">
                                            {slot.label} ({slot.targetTime}):
                                          </span>{' '}
                                          {slot.items.map((item) => `${item.name} ${item.grams}g`).join(' · ')}
                                        </div>
                                      ))}
                                    {draft.domain === 'diet' && draft.dietTotals && (
                                      <p className="font-mono">
                                        Totais: {draft.dietTotals.calories} kcal · P {draft.dietTotals.proteinGrams}g · C {draft.dietTotals.carbsGrams}g · G {draft.dietTotals.fatGrams}g
                                      </p>
                                    )}
                                  </div>
                                )}
                                {isPunctualLoad && adjustments.length > 0 && (
                                  <div className="space-y-1.5 pt-1">
                                    {adjustments.map((adj) => {
                                      const rawVal =
                                        draftLoadEdits[draft.id]?.[adj.exerciseKey] ??
                                        String(adj.recommendedLoadKg);
                                      return (
                                        <div
                                          key={adj.exerciseKey}
                                          className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-cyan-200/70 dark:border-slate-700 px-2.5 py-1.5"
                                        >
                                          <span className="text-[11px] font-semibold">
                                            {adj.exerciseName}:{' '}
                                            <span className="font-mono">
                                              {adj.previousLoadKg}kg → {adj.recommendedLoadKg}kg
                                            </span>
                                          </span>
                                          <label className="inline-flex items-center gap-1 text-[11px] text-slate-600 dark:text-slate-300">
                                            <span>Aprovar kg:</span>
                                            <input
                                              type="number"
                                              min={1}
                                              max={400}
                                              step={0.5}
                                              value={rawVal}
                                              onChange={(e) =>
                                                setDraftLoadEdits((prev) => ({
                                                  ...prev,
                                                  [draft.id]: {
                                                    ...(prev[draft.id] ?? {}),
                                                    [adj.exerciseKey]: e.target.value,
                                                  },
                                                }))
                                              }
                                              className="w-16 rounded-lg bg-white dark:bg-slate-800 border border-cyan-300 dark:border-slate-600 px-1.5 py-0.5 font-mono text-xs font-bold text-center"
                                            />
                                          </label>
                                        </div>
                                      );
                                    })}
                                    <label className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-cyan-50/70 dark:bg-slate-900/60 border border-cyan-200/70 dark:border-slate-700 px-2.5 py-1.5 text-[11px]">
                                      <span className="font-bold text-cyan-900 dark:text-cyan-200">
                                        Alcance da autorização:
                                      </span>
                                      <select
                                        value={draftScopeChoice[draft.id] ?? (adjustments[0]?.scope ?? 'single_session')}
                                        onChange={(e) =>
                                          setDraftScopeChoice((prev) => ({
                                            ...prev,
                                            [draft.id]: e.target.value as 'single_session' | 'all_occurrences',
                                          }))
                                        }
                                        className="rounded-lg bg-white dark:bg-slate-800 border border-cyan-300 dark:border-slate-600 px-2 py-0.5 text-[11px] font-semibold"
                                      >
                                        <option value="single_session">
                                          Somente sessão de {adjustments[0]?.targetDate ?? studentView.progress.activeDate} (preserva ficha semanal)
                                        </option>
                                        <option value="all_occurrences">
                                          Todas as ocorrências na ficha semanal (progressão permanente)
                                        </option>
                                      </select>
                                    </label>
                                  </div>
                                )}
                                <div className="flex flex-wrap items-center justify-end gap-1.5 pt-1">
                                  <button
                                    type="button"
                                    disabled={Boolean(modalityBusy)}
                                    onClick={() =>
                                      void handleStudentModalityAction(
                                        'reject_collaboration_draft',
                                        { draftId: draft.id },
                                        'Recomendação recusada; prescrição atual preservada e histórico de feedback mantido.',
                                      )
                                    }
                                    className="rounded-full px-3 py-1 text-[10.5px] font-bold bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-700 text-rose-700 dark:text-rose-200 cursor-pointer"
                                  >
                                    Recusar
                                  </button>
                                  <button
                                    type="button"
                                    disabled={Boolean(modalityBusy)}
                                    onClick={() => {
                                      if (!isPunctualLoad && reviewingDraftId !== draft.id) {
                                        setReviewingDraftId(draft.id);
                                        return;
                                      }
                                      setReviewingDraftId(null);
                                      const chosenScope =
                                        draftScopeChoice[draft.id] ??
                                        (adjustments[0]?.scope ?? 'single_session');
                                      const editedLoadAdjustments = isPunctualLoad
                                        ? adjustments.map((adj) => ({
                                            exerciseKey: adj.exerciseKey,
                                            approvedLoadKg: Number(
                                              draftLoadEdits[draft.id]?.[adj.exerciseKey] ??
                                                adj.recommendedLoadKg,
                                            ),
                                          }))
                                        : undefined;
                                      void handleStudentModalityAction(
                                        'publish_collaboration_draft',
                                        {
                                          draftId: draft.id,
                                          ...(editedLoadAdjustments
                                            ? { editedLoadAdjustments, approvedScope: chosenScope }
                                            : {}),
                                        },
                                        isPunctualLoad
                                          ? chosenScope === 'all_occurrences'
                                            ? 'Progressão permanente aplicada a todas as ocorrências na ficha semanal.'
                                            : 'Ajuste pontual de carga aplicado somente à sessão autorizada (ficha semanal preservada).'
                                          : `Rascunho colaborativo (${draft.domain}) publicado como plano oficial.`,
                                      );
                                    }}
                                    className="shrink-0 guto-cyan-cta rounded-full px-3 py-1 text-[10.5px] font-extrabold cursor-pointer"
                                  >
                                    {isPunctualLoad
                                      ? 'Aprovar & Aplicar'
                                      : reviewingDraftId === draft.id
                                        ? 'Publicar rascunho'
                                        : 'Revisar rascunho'}
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                      </div>
                    )}
                  </div>
                </>
              )}
            </section>
          </div>
        )}

        {/* ============================================================== */}
        {/* TAB 4: BANCO GUTO (89 EXERCÍCIOS + SUBMISSÃO + APROVAÇÃO)      */}
        {/* ============================================================== */}
        {roleTab === 'banco' && (
          <div className="grid md:grid-cols-2 gap-4">
            <section className="guto-chamber rounded-[24px] p-4 space-y-3">
              <h2 className="font-display text-sm font-extrabold uppercase tracking-wider text-cyan-800 dark:text-cyan-300">
                Catálogo Oficial — Banco GUTO ({bancoStats?.totalCatalog ?? 89} exercícios)
              </h2>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="guto-card rounded-2xl p-3">
                  <p className="text-[10px] font-bold uppercase text-slate-500">MP4 Físicos Presentes</p>
                  <p className="font-mono text-lg font-extrabold text-cyan-700 dark:text-cyan-300">
                    {bancoStats?.physicalMediaPresentCount ?? 0} / {bancoStats?.totalCatalog ?? 89}
                  </p>
                </div>
                <div className="guto-card rounded-2xl p-3">
                  <p className="text-[10px] font-bold uppercase text-slate-500">Aguardando Transferência</p>
                  <p className="font-mono text-lg font-extrabold text-amber-600 dark:text-amber-300">
                    {bancoStats?.missingMediaCount ?? 89}
                  </p>
                </div>
              </div>
              <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                O catálogo aponta para <code>/public/exercise/visuals/&lt;grupo&gt;/&lt;arquivo&gt;.mp4</code>.
                Nenhum vídeo substituto é fabricado: assim que os 89 MP4 originais forem copiados, o player os exibe automaticamente.
              </p>

              {authSession?.role === 'coach' && (
                <form onSubmit={handleSubmitCustomExercise} className="guto-card rounded-2xl p-3 space-y-2">
                  <p className="text-[10.5px] font-extrabold uppercase tracking-wider text-cyan-800 dark:text-cyan-300">
                    Submeter Exercício Personalizado (MP4 ≤30s · ≤12MB · ≤720p · sem áudio)
                  </p>
                  <input
                    type="text"
                    required
                    value={customExName}
                    onChange={(e) => setCustomExName(e.target.value)}
                    placeholder="Nome do exercício"
                    className="w-full rounded-xl bg-white dark:bg-slate-900 border border-cyan-200 dark:border-slate-700 px-3 py-1.5 text-xs"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={customExGroup}
                      onChange={(e) => setCustomExGroup(e.target.value)}
                      className="rounded-xl bg-white dark:bg-slate-900 border border-cyan-200 dark:border-slate-700 px-2.5 py-1.5 text-xs"
                    >
                      <option value="peito">Peito</option>
                      <option value="costas">Costas</option>
                      <option value="ombro">Ombro</option>
                      <option value="pernas">Pernas</option>
                      <option value="bracos">Braços</option>
                      <option value="abdomen">Abdômen</option>
                    </select>
                    <input
                      type="text"
                      required
                      value={customExVideoUrl}
                      onChange={(e) => setCustomExVideoUrl(e.target.value)}
                      placeholder="/exercise/visuals/custom/ex.mp4"
                      className="rounded-xl bg-white dark:bg-slate-900 border border-cyan-200 dark:border-slate-700 px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <div className="grid grid-cols-3 gap-1.5 text-[10.5px]">
                    <label>
                      Duração (s)
                      <input
                        type="number"
                        max={30}
                        min={1}
                        required
                        placeholder="Ex.: 18"
                        value={customExDuration}
                        onChange={(e) => setCustomExDuration(e.target.value)}
                        className="mt-0.5 w-full rounded-lg bg-white dark:bg-slate-900 border border-cyan-200 dark:border-slate-700 px-2 py-1 font-mono"
                      />
                    </label>
                    <label>
                      MB (≤12)
                      <input
                        type="number"
                        step="0.1"
                        max={12}
                        min={0.1}
                        required
                        placeholder="Ex.: 4.5"
                        value={customExSizeMb}
                        onChange={(e) => setCustomExSizeMb(e.target.value)}
                        className="mt-0.5 w-full rounded-lg bg-white dark:bg-slate-900 border border-cyan-200 dark:border-slate-700 px-2 py-1 font-mono"
                      />
                    </label>
                    <label>
                      Altura (≤720p)
                      <input
                        type="number"
                        max={720}
                        min={240}
                        required
                        placeholder="Ex.: 720"
                        value={customExHeight}
                        onChange={(e) => setCustomExHeight(e.target.value)}
                        className="mt-0.5 w-full rounded-lg bg-white dark:bg-slate-900 border border-cyan-200 dark:border-slate-700 px-2 py-1 font-mono"
                      />
                    </label>
                  </div>
                  <button
                    type="submit"
                    className="guto-cyan-cta rounded-full px-4 py-2 text-xs font-extrabold cursor-pointer"
                  >
                    Enviar para Aprovação (Admin)
                  </button>
                </form>
              )}
            </section>

            <section className="guto-chamber rounded-[24px] p-4 space-y-3">
              <h2 className="font-display text-sm font-extrabold uppercase tracking-wider text-cyan-800 dark:text-cyan-300">
                Fila de Exercícios Personalizados ({bancoStats?.customExercises.length ?? 0})
              </h2>
              {!bancoStats || bancoStats.customExercises.length === 0 ? (
                <p className="text-xs text-slate-500">
                  Nenhuma submissão de exercício personalizado registrada ainda.
                </p>
              ) : (
                <div className="space-y-2">
                  {bancoStats.customExercises.map((sub) => (
                    <div key={sub.id} className="guto-card rounded-2xl p-3 space-y-1.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <p className="font-bold">{sub.canonicalNamePt}</p>
                        <span className="font-mono text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full bg-cyan-100 dark:bg-cyan-900/50 text-cyan-800 dark:text-cyan-200">
                          {sub.status}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500">
                        {sub.muscleGroup} · {sub.durationSec}s · {(sub.sizeBytes / (1024 * 1024)).toFixed(1)}MB · {sub.maxHeightPx}p · sem áudio · por {sub.coachName}
                      </p>
                      {authSession?.role === 'admin' && sub.status === 'pending_admin' && (
                        <div className="flex items-center gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => void handleReviewCustomExercise(sub.id, 'approved')}
                            className="guto-cyan-cta rounded-full px-3 py-1 text-[10.5px] font-extrabold cursor-pointer"
                          >
                            Aprovar no Banco GUTO
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleReviewCustomExercise(sub.id, 'rejected')}
                            className="rounded-full px-3 py-1 text-[10.5px] font-bold bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-200 cursor-pointer"
                          >
                            Rejeitar
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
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
