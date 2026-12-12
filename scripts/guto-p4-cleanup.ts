/** Limpeza pre-prova do P4: remove todos os itens Mem0 da Dupla ruptura-legado-1. */
import { createMem0OssMemoryPort } from '../lib/guto-memory-port';

async function main() {
  const port = createMem0OssMemoryPort({
    apiKey: process.env.GEMINI_API_KEY ?? '',
    env: { ...process.env, GUTO_MEM0_LEGACY_BRIDGE: '0' },
  });
  const all = await port.listAll({ userId: 'ruptura-legado-1', topK: 100 });
  console.log('antes:', all.length);
  for (const item of all) {
    const r = await port.retract({ userId: 'ruptura-legado-1', memoryId: item.id });
    console.log('retract', item.id.slice(0, 8), JSON.stringify(r));
  }
  await new Promise((r) => setTimeout(r, 3000));
  const after = await port.listAll({ userId: 'ruptura-legado-1', topK: 100 });
  console.log('depois:', after.length);
}

main().catch((err) => {
  console.error('CLEANUP ERROR', err);
  process.exit(1);
});
