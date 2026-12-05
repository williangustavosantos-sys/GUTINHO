export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { startGutoBackgroundScheduler } = await import('./lib/guto-scheduler');
    startGutoBackgroundScheduler();
  }
}
