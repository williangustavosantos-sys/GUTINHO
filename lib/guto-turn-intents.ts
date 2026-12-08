import { Type, type FunctionDeclaration } from '@google/genai';
import { isRealIsoCalendarDate } from './guto-time-and-bond';

export interface TurnSourceSpan {
  quote: string;
  start: number;
  end: number;
}

export const sourceSpanSchema = {
  type: Type.OBJECT,
  description: 'Oração exata do usuário que afirma este fato, com sujeito, negação e condição relevantes. Offsets opcionais em pontos de código Unicode, zero-based, fim exclusivo.',
  properties: { quote: { type: Type.STRING }, start: { type: Type.INTEGER }, end: { type: Type.INTEGER } },
  required: ['quote'],
};

// The exact substring is provenance, never proof of the model's semantic label.
// Without offsets, an exact quotation must resolve to one unambiguous occurrence.
export function resolveTurnSourceSpan(message: string, input: unknown): TurnSourceSpan | null {
  if (!input || typeof input !== 'object') return null;
  const { quote, start, end } = input as Record<string, unknown>;
  if (typeof quote !== 'string' || !quote.trim()) return null;
  const points = Array.from(message);
  if (start !== undefined || end !== undefined) {
    if (typeof start !== 'number' || typeof end !== 'number' || !Number.isInteger(start) ||
      !Number.isInteger(end) || start < 0 || start >= end || end > points.length ||
      points.slice(start, end).join('') !== quote) return null;
    return { quote, start, end };
  }
  const i = message.indexOf(quote);
  if (i === -1 || message.indexOf(quote, i + 1) !== -1) return null;
  const offset = Array.from(message.slice(0, i)).length;
  return { quote, start: offset, end: offset + Array.from(quote).length };
}

// Scope integrity, not attribution inference. A span cut out from inside a
// sentence (including after a colon or inside quotation marks) is not sufficient
// evidence of a first-person report. The model still interprets the whole turn.
export function hasIntactReportScope(message: string, span: TurnSourceSpan, locale: string): boolean {
  const units = Array.from(message);
  const before = units.slice(0, span.start).join('');
  const offset = before.length;
  const sentence = [...new Intl.Segmenter(locale, { granularity: 'sentence' }).segment(message)]
    .find((part) => offset >= part.index && offset < part.index + part.segment.length);
  if (!sentence) return false;
  const sentenceEnd = sentence.index + sentence.segment.length;
  const prefix = message.slice(sentence.index, offset).split(';').at(-1) ?? '';
  if (/[\p{L}\p{N}:"“”«»„‹›]/u.test(prefix)) return false;
  // Quotation markup is allowed in ordinary conversation, not as standalone
  // ownership evidence for a safety write. Apostrophes in words are unaffected.
  if (/["“”«»„‹›]/u.test(span.quote)) return false;
  const suffix = message.slice(offset + span.quote.length, sentenceEnd).split(';', 1)[0];
  return !/[\p{L}\p{N}:"“”«»„‹›]/u.test(suffix);
}

export function officialJourneyDate(value: unknown): string | undefined {
  return isRealIsoCalendarDate(value) ? value : undefined;
}

export const COVERAGE_READ_VIEWS = ['water', 'diet', 'agenda', 'next_commitment', 'xp', 'xp_today', 'journey', 'calibration', 'dupla'] as const;
export const WORKOUT_READS = {
  get_weekly_plan: 'week', get_workout_context: 'workout', get_workout_history: 'workout_history',
} as const;
export type OfficialReadView = typeof COVERAGE_READ_VIEWS[number] | typeof WORKOUT_READS[keyof typeof WORKOUT_READS];
export type WorkoutHistoryRead = { on: string; includeDetails: boolean };

export const workoutHistoryDeclaration: FunctionDeclaration = {
  name: 'get_workout_history',
  description: 'Consulta treino realmente registrado no Percurso, não a ficha nem a sessão disponível.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      on: { type: Type.STRING, description: 'Data ISO solicitada; latest apenas para o último treino registrado.' },
      includeDetails: { type: Type.BOOLEAN, description: 'Inclui exercícios, séries e cargas registrados.' },
    },
    required: ['on'],
  },
};
export function officialReadViews(input: unknown): OfficialReadView[] {
  if (!Array.isArray(input)) return [];
  return COVERAGE_READ_VIEWS.filter((view) => input.includes(view));
}

export const turnCoverageDeclaration: FunctionDeclaration = {
  name: 'declare_turn_coverage',
  description: 'Indique as leituras pedidas e a conversa contextual, inclusive no mesmo turno. Dados e operações confirmadas saem do estado e dos recibos, não de dialogue.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      reads: { type: Type.ARRAY, description: 'diet inclui restrições; journey é o resumo do Percurso.', items: { type: Type.STRING, enum: [...COVERAGE_READ_VIEWS] } },
      date: { type: Type.STRING, description: 'Data ISO para o resumo do Percurso.' },
      dialogue: { type: Type.STRING, description: 'Acolhimento, orientação ou negociação natural em frases separadas. Também em turno misto; nunca inclua números/status do app ou alegue ação concluída.' },
      workoutChangeRequested: { type: Type.BOOLEAN, description: 'true somente se a pessoa pediu executar uma mudança na sessão; menção, dúvida, negociação e pedido de opções não são execução.' },
      readyToRender: { type: Type.BOOLEAN, description: 'true apenas quando não precisa de mais ferramentas nem de interpretação após os resultados.' },
    },
    required: ['reads'],
  },
};
