/**
 * Shim de ambiente para os módulos vendorizados do Workout Splits
 * (vendor/workout-splits — MIT, revisão d41474a): os arquivos originais
 * são IIFEs que leem e escrevem `window.WS`. No servidor (Node/tsx) não
 * há `window`; este módulo, importado ANTES dos arquivos da fonte pela
 * fronteira (lib/guto-workout-splits-adapter.ts), garante
 * `window === globalThis` para que o namespace `WS` se acumule no objeto
 * global — o mesmo objeto que o navegador expõe naturalmente (no cliente
 * este shim é um no-op). Nenhum código da fonte é modificado.
 */
const g = globalThis as unknown as { window?: unknown };
if (typeof g.window === 'undefined') {
  g.window = globalThis;
}

export {};
