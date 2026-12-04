import GutoApp from '@/components/guto/GutoApp';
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
  const requestedUserId =
    typeof params.userId === 'string' && params.userId.trim() ? params.userId.trim() : null;

  if (requestedUserId) {
    const saved = await serverFileGutoRepository.load(requestedUserId);
    if (saved) {
      return <GutoApp initialState={saved} loadedFromServer autoStart={autoStart} />;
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
