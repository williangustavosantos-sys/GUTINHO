import { GoogleGenAI } from '@google/genai';
import fs from 'node:fs';
const envText = fs.readFileSync(process.env.HOME + '/GUTOO/guto-backend/.env', 'utf8');
const get = (name: string) => {
  const m = envText.match(new RegExp('^' + name + '=(.*)$', 'm'));
  return m ? m[1].trim() : '';
};
async function main() {
  for (const name of ['GEMINI_API_KEY_BACKUP_4', 'VOICE_API_KEY']) {
    const key = get(name);
    if (!key) { console.log(name, 'MISSING'); continue; }
    const ai = new GoogleGenAI({ apiKey: key });
    const t0 = Date.now();
    try {
      await ai.models.generateContent({ model: 'gemini-4-hydrogen', contents: 'ok' });
      console.log(name, 'HYDROGEN OK', Date.now() - t0 + 'ms');
    } catch (e: any) {
      console.log(name, 'ERR', Date.now() - t0 + 'ms', String(e?.message ?? '').slice(0, 70));
    }
  }
}
main();
