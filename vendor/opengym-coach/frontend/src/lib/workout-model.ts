/**
 * ADAPTADOR DE INTERFACE DO GUTO — este arquivo NAO e codigo do
 * OpenGym. O modulo ORIGINAL active-exercise-swap.js importa
 * hasCompletedWork de './workout-model.ts'; no formato de entrada
 * da fronteira do GUTO, uma serie tem trabalho concluido quando
 * `done === true` (series de aquecimento nao sao produzidas por
 * esta fronteira, entao nao entram nesta classificacao).
 */
export function hasCompletedWork(
  row: { done?: boolean } | null | undefined,
): boolean {
  return Boolean(row && row.done === true);
}
