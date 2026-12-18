/**
 * ADAPTADOR DE INTERFACE DO GUTO — este arquivo NAO e codigo do
 * OpenGym. Ele existe para que os modulos ORIGINAIS vendorizados
 * neste diretorio (active-exercise-swap.js e swap-plan.ts, byte-
 * identicos ao repositorio DuarteSantos8/openGym, rev 1160bc0)
 * executem sobre o modelo de sessao do GUTO sem nenhuma modificacao
 * neles: os dois importam funcoes-folha de './history.ts', e esta
 * folha as implementa sobre o formato de entrada da fronteira do
 * GUTO (lib/guto-opengym-coach.ts): entradas com `sg` (grupo/bloco)
 * e series com `done`.
 *
 * - supersetUnits/unitOf: unidades = entradas consecutivas com o
 *   mesmo `sg` (o blockId do GUTO); a convencao de chamada
 *   unitOf(supersetUnits(entries), index) e a do modulo original.
 * - pickedExerciseConfig: a configuracao de abertura PROPRIA de um
 *   exercicio escolhido. No GUTO ela e provida pelo chamador da
 *   troca (defaults do catalogo/KB) via __setGutoPickedConfigProvider
 *   — a fronteira registra o provedor antes de executar a troca.
 * - modeOf/isPerSide: classificacao da configuracao do slot — 'time'
 *   quando ela carrega `sec` (ou mode 'time'), senao 'reps'; perSide
 *   apenas quando o marcador explicito esta presente.
 */

export type GutoShimEntry = {
  sg?: string | null;
  sets?: Array<{ done?: boolean }>;
  [key: string]: unknown;
};

export function supersetUnits(entries: GutoShimEntry[]): number[][] {
  const units: number[][] = [];
  let i = 0;
  while (i < entries.length) {
    const sg = entries[i]?.sg;
    if (sg) {
      const unit = [i];
      let j = i + 1;
      while (j < entries.length && entries[j]?.sg === sg) {
        unit.push(j);
        j += 1;
      }
      units.push(unit);
      i = j;
    } else {
      units.push([i]);
      i += 1;
    }
  }
  return units;
}

export function unitOf(units: number[][], index: number): number[] {
  return units.find((u) => u.includes(index)) ?? [index];
}

let pickedConfigProvider: ((id: string) => Record<string, unknown>) | null = null;

export function __setGutoPickedConfigProvider(
  fn: ((id: string) => Record<string, unknown>) | null,
): void {
  pickedConfigProvider = fn;
}

export function pickedExerciseConfig(
  id: string,
  _slot?: unknown,
  _state?: unknown,
): Record<string, unknown> {
  return pickedConfigProvider ? pickedConfigProvider(id) : {};
}

export function modeOf(
  cfg: { sec?: unknown; mode?: unknown; [key: string]: unknown } | null | undefined,
): string {
  return cfg && (cfg.sec != null || cfg.mode === 'time') ? 'time' : 'reps';
}

export function isPerSide(
  cfg: { perSide?: unknown; [key: string]: unknown } | null | undefined,
): boolean {
  return Boolean(cfg && cfg.perSide === true);
}
