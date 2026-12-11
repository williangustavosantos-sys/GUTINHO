/**
 * Prova de credencial (trilha paralela, 2026-12-11): testa as chaves Gemini ja
 * cadastradas no Mac (GUTO antigo + GUTINHO) contra os 3 modelos da V2.
 * NUNCA imprime valores de chave — apenas rotulo de origem, status HTTP e
 * modelVersion. Dados sinteticos minimos. Neon fora (sem free tier).
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { GoogleGenAI } from '@google/genai';
import { createGeminiDecisionClient } from '../lib/guto-decision-client';

interface Candidate { label: string; key: string }
function readKey(file: string, varName: string, label: string, out: Candidate[]) {
  try {
    const text = fs.readFileSync(file, 'utf8');
    for (const line of text.split('\n')) {
      const m = line.match(new RegExp(`^\\s*(?:export\\s+)?${varName}\\s*=\\s*(.+)$`));
      if (m) {
        const v = m[1].trim().replace(/^["']|["']$/g, '');
        if (v) out.push({ label, key: v });
      }
    }
  } catch { /* arquivo ausente: ignora */ }
}

const home = os.homedir();
const candidates: Candidate[] = [];
const backendEnv = path.join(home, 'GUTOO/guto-backend/.env');
readKey(backendEnv, 'GEMINI_API_KEY', 'guto-backend/.env:GEMINI_API_KEY', candidates);
for (let i = 1; i <= 4; i += 1) {
  readKey(backendEnv, `GEMINI_API_KEY_BACKUP_${i}`, `guto-backend/.env:GEMINI_API_KEY_BACKUP_${i}`, candidates);
}
readKey(backendEnv, 'VOICE_API_KEY', 'guto-backend/.env:VOICE_API_KEY', candidates);
readKey(path.join(home, 'Projects/GUTINHO/.env.local'), 'GEMINI_API_KEY', 'GUTINHO/.env.local:GEMINI_API_KEY', candidates);

function errInfo(err: unknown): { status: number | string; message: string } {
  const e = err as { status?: number; code?: number | string; message?: string };
  return {
    status: e?.status ?? e?.code ?? 'unknown',
    message: String(e?.message ?? err).slice(0, 160),
  };
}

async function tryEmbed(key: string): Promise<{ ok: boolean; status: number | string; dims?: number; modelVersion?: string }> {
  const ai = new GoogleGenAI({ apiKey: key });
  try {
    const resp = await ai.models.embedContent({ model: 'gemini-embedding-2', contents: 'teste sintetico de embedding' });
    const values = (resp as { embeddings?: Array<{ values?: number[] }> }).embeddings?.[0]?.values;
    return { ok: true, status: 200, dims: values?.length, modelVersion: (resp as { modelVersion?: string }).modelVersion };
  } catch (err) {
    const info = errInfo(err);
    return { ok: false, status: info.status };
  }
}

async function main() {
  console.log(`CANDIDATES: ${candidates.length} chaves encontradas (valores nunca impressos)`);
  let chosen: Candidate | null = null;
  for (const c of candidates) {
    const emb = await tryEmbed(c.key);
    console.log(`SCREEN embed(gemini-embedding-2) ${c.label} -> status=${emb.status}${emb.ok ? ` dims=${emb.dims}` : ''}`);
    if (emb.ok && !chosen) chosen = c;
  }
  if (!chosen) {
    console.log('RESULT: nenhuma chave respondeu 200 no embed — provas completas nao executadas (sem forcar chamada paga).');
    return;
  }
  console.log(`CHOSEN (primeira free-tier responsiva): ${chosen.label}`);
  const ai = new GoogleGenAI({ apiKey: chosen.key });

  // 1) decisions.create (gemini-decision-1)
  try {
    const dc = createGeminiDecisionClient(chosen.key);
    const r = await dc.evaluate({
      input: 'Parceiro: Teste. Hoje ele registrou 500 ml de agua.',
      questions: [
        { id: 'registrou_agua', kind: 'noul', question: 'O parceiro registrou ingestao de agua?', trueLabel: 'Sim', falseLabel: 'Nao' },
      ],
    });
    console.log(`PROOF decisions.create gemini-decision-1 -> status=200 model=${r.model} p(registrou_agua)=${r.noul.registrou_agua}`);
  } catch (err) {
    const info = errInfo(err);
    console.log(`PROOF decisions.create gemini-decision-1 -> status=${info.status} msg=${info.message}`);
  }

  // 2) generateContent (gemini-4-hydrogen)
  try {
    const resp = await ai.models.generateContent({ model: 'gemini-4-hydrogen', contents: 'Responda apenas: ok' });
    console.log(`PROOF generateContent gemini-4-hydrogen -> status=200 modelVersion=${(resp as { modelVersion?: string }).modelVersion ?? 'n/a'} text=${JSON.stringify((resp.text ?? '').slice(0, 30))}`);
  } catch (err) {
    const info = errInfo(err);
    console.log(`PROOF generateContent gemini-4-hydrogen -> status=${info.status} msg=${info.message}`);
  }

  // 3) embedContent (gemini-embedding-2) — ja provado no screening, repetir para o registro formal
  const emb = await tryEmbed(chosen.key);
  console.log(`PROOF embedContent gemini-embedding-2 -> status=${emb.status} dims=${emb.dims} modelVersion=${emb.modelVersion ?? 'n/a'}`);
}

main().catch((e) => {
  console.error('PROOF_SCRIPT_FAILED', String(e).slice(0, 200));
  process.exit(1);
});
