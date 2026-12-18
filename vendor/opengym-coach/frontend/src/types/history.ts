/**
 * ADAPTADOR DE INTERFACE DO GUTO — este arquivo NAO e codigo do
 * OpenGym. O modulo ORIGINAL swap-plan.ts importa o TIPO StartState
 * de '../types/history.ts' (importacao somente de tipo, apagada na
 * transpilacao). No GUTO, o estado de abertura e um registro aberto
 * de configuracao de exercicio (sets/reps/sec/restSec/perSide).
 */
export type StartState = Record<string, unknown>;
