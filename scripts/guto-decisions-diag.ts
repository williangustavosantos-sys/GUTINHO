/** Diag: descobre o formato aceito de criteria para perguntas score na Decisions API real. */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

function readKey(varName: string): string {
  const text = fs.readFileSync(path.join(os.homedir(), 'GUTOO/guto-backend/.env'), 'utf8');
  const m = text.match(new RegExp(`^${varName}\\s*=\\s*(.+)$`, 'm'));
  if (!m) throw new Error('key not found');
  return m[1].trim().replace(/^["']|["']$/g, '');
}

const RUBRIC = [
  '0: Annoying, redundant, or intrusive; staying silent is clearly better.',
  '1: Low value or poor timing; better to wait.',
  '2: Mildly relevant but not worth interrupting the user.',
  '3: Timely, helpful, and genuinely supportive for the user right now.',
  '4: High-value, caring, or time-sensitive moment where a real friend would definitely reach out.',
];

async function call(label: string, question: unknown) {
  const apiKey = readKey(process.env.KEYVAR ?? 'GEMINI_API_KEY_BACKUP_4');
  const body = {
    model: 'gemini-decision-1',
    input: 'Partner: Marina. Trigger: commitment "Fisioterapia" today at 09:30 starts in 30 minutes. No recent conversation.',
    questions: {
      helpfulness: question,
    },
  };
  const resp = await fetch('https://generativelanguage.googleapis.com/v1beta/decisions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
      'User-Agent': 'aistudio-build',
    },
    body: JSON.stringify(body),
  });
  const text = await resp.text();
  console.log(label, 'HTTP', resp.status, text.slice(0, 320).replace(/\n/g, ' '));
}

async function main() {
  const base = {
    type: 'score',
    instructions: 'Rate how helpful and welcome a proactive message from GUTO would be right now.',
  };
  await call('Z criteria=array puro de strings', { ...base, criteria: RUBRIC });
}

main().catch((err) => {
  console.error('DIAG ERROR', err);
  process.exit(1);
});
