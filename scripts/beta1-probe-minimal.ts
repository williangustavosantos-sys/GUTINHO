import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import fs from 'node:fs';
const envText = fs.readFileSync(process.env.HOME + '/GUTOO/guto-backend/.env', 'utf8');
const get = (name: string) => {
  const m = envText.match(new RegExp('^' + name + '=(.*)$', 'm'));
  return m ? m[1].trim() : '';
};
const names = ['GEMINI_API_KEY_BACKUP_2', 'GEMINI_API_KEY_BACKUP_3', 'GEMINI_API_KEY_BACKUP_4', 'VOICE_API_KEY'];
async function main() {
for (const name of names) {
  const key = get(name);
  if (!key) { console.log(name, 'MISSING'); continue; }
  const ai = new GoogleGenAI({ apiKey: key });
  const t0 = Date.now();
  try {
    const r = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: 'Responda apenas: ok',
      config: { thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL } },
    });
    console.log(name, 'MINIMAL OK', Date.now() - t0 + 'ms', JSON.stringify(r.text ?? '').slice(0, 24));
  } catch (e: any) {
    console.log(name, 'MINIMAL ERR', Date.now() - t0 + 'ms', String(e?.message ?? '').slice(0, 100));
  }
}
}
main();
