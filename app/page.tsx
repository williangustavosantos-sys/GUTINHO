import { cookies } from 'next/headers';
import GutoApp from '@/components/guto/GutoApp';
import {
  authorizeStudentAccess,
  SESSION_COOKIE_NAME,
  verifySessionToken,
} from '@/lib/guto-auth';
import {
  createCleanOnboardingState,
  createInitialGutoState,
  getLocalIsoDate,
} from '@/lib/guto-seed';
import { serverFileGutoRepository } from '@/lib/guto-storage';

export const dynamic = 'force-dynamic';

interface HomePageProps {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}

export default async function HomePage({ searchParams }: HomePageProps) {
  const params = searchParams ? await searchParams : {};
  const autoStart = params.autostart === '1' || params.demo === '1';
  const forceNew = params.new === '1';
  const requestedUserId =
    typeof params.userId === 'string' && params.userId.trim() ? params.userId.trim() : null;

  const cookieStore = await cookies();
  const rawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  const session = await verifySessionToken(rawToken);

  if (requestedUserId && authorizeStudentAccess(session, requestedUserId).allowed) {
    const saved = await serverFileGutoRepository.load(requestedUserId);
    if (saved) {
      return <GutoApp initialState={saved} loadedFromServer autoStart={autoStart} />;
    }
  }

  if (!forceNew && !autoStart) {
    if (
      session &&
      (session.role === 'aluno' || session.role === 'individual') &&
      session.linkedUserId
    ) {
      const saved = await serverFileGutoRepository.load(session.linkedUserId);
      if (saved) {
        return <GutoApp initialState={saved} loadedFromServer autoStart={false} />;
      }
    }
  }

  if (autoStart) {
    const saved = await serverFileGutoRepository.load('local-demo-lucas');
    const initialState = saved ?? createInitialGutoState();
    return (
      <GutoApp
        initialState={initialState}
        loadedFromServer={Boolean(saved)}
        autoStart
      />
    );
  }

  const cleanState = createCleanOnboardingState({
    dateIso: getLocalIsoDate(),
    userId: 'pending-onboarding',
    language: 'pt-BR',
  });

  return <GutoApp initialState={cleanState} loadedFromServer={false} autoStart={false} />;
}
