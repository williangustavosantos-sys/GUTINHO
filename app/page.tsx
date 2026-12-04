import GutoApp from '@/components/guto/GutoApp';
import { createInitialGutoState } from '@/lib/guto-seed';
import { serverFileGutoRepository } from '@/lib/guto-storage';

export const dynamic = 'force-dynamic';

interface HomePageProps {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}

export default async function HomePage({ searchParams }: HomePageProps) {
  const params = searchParams ? await searchParams : {};
  const autoStart = params.autostart === '1';

  const saved = await serverFileGutoRepository.load('local-demo-lucas');
  const initialState = saved ?? createInitialGutoState();

  return (
    <GutoApp
      initialState={initialState}
      loadedFromServer={Boolean(saved)}
      autoStart={autoStart}
    />
  );
}
