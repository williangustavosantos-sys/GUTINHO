/** Render journey JSONL transcripts into readable Markdown (one file per Duo). */
import fs from 'node:fs';
import path from 'node:path';
const RUN_DIR = path.join(process.env.HOME!, 'Projects/guto-intelligence-lab/runs/beta1-conclusao-20261214');
const TDIR = path.join(RUN_DIR, 'transcripts');
const OUT = path.join(RUN_DIR, 'rendered');
fs.mkdirSync(OUT, { recursive: true });
for (const file of fs.readdirSync(TDIR).filter((f) => f.endsWith('.jsonl'))) {
  const duo = file.replace('.jsonl', '');
  const recs = fs.readFileSync(path.join(TDIR, file), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
  const lines: string[] = ['# Transcricao integral — ' + duo, ''];
  for (const r of recs) {
    if (r.kind === 'init') { lines.push('## Inicio da Dupla (' + r.day + ')', '', '```json', JSON.stringify(r.seed, null, 1), '```', ''); continue; }
    if (r.kind === 'advance') { lines.push('## Virada de dia: ' + r.from + ' -> ' + r.to + ' (XP ' + r.xpBefore + ' -> ' + r.xpAfter + ')', ''); continue; }
    if (r.kind === 'card_confirm') { lines.push('## [ACAO DE CARD] confirm_proposal ' + r.proposalId + ' (' + r.proposalType + ')', '', 'Readiness apos: ' + JSON.stringify(r.stateAfter?.safetyReadiness), ''); continue; }
    if (r.kind === 'proactive') { lines.push('## [PROATIVO] ' + r.nowIso + ' enforceQuietHours=' + r.enforceQuietHours, '', '```json', JSON.stringify(r.result, null, 1), '```', ''); continue; }
    if (r.kind === 'turn') {
      const validity = r.modelFallbackUsed ? 'INVALIDO (fallback de modelo — nao conta como evidencia)' : 'valido';
      lines.push('## ' + r.turnId + ' — dia ' + r.day + ' [' + validity + ']', '');
      lines.push('**Dupla:** ' + r.user, '');
      lines.push('**GUTO:** ' + r.reply, '');
      lines.push('- modelsUsed: ' + (r.modelsUsed ?? []).join(', '));
      lines.push('- memoryRetention: ' + JSON.stringify(r.memoryRetention));
      lines.push('- propostas criadas: ' + JSON.stringify(r.createdProposals));
      lines.push('- estado apos: ' + JSON.stringify(r.stateAfter), '');
    }
  }
  fs.writeFileSync(path.join(OUT, duo + '.md'), lines.join('\n'));
  console.log('RENDERED', duo, recs.length, 'records');
}
