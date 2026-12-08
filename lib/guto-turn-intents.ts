import { Type, type FunctionDeclaration } from '@google/genai';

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

export const OFFICIAL_READ_VIEWS = ['water', 'diet', 'workout', 'week', 'agenda', 'next_commitment', 'xp', 'xp_today'] as const;
export type OfficialReadView = typeof OFFICIAL_READ_VIEWS[number];
export function officialReadViews(input: unknown): OfficialReadView[] {
  if (!Array.isArray(input)) return [];
  return OFFICIAL_READ_VIEWS.filter((view) => input.includes(view));
}

export const turnCoverageDeclaration: FunctionDeclaration = {
  name: 'declare_turn_coverage',
  description: 'Em um único chamado, indique todas as leituras pedidas, inclusive com ações. xp é saldo; xp_today é ganho líquido no dia. O servidor lê o estado depois das escritas.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      reads: { type: Type.ARRAY, items: { type: Type.STRING, enum: [...OFFICIAL_READ_VIEWS] } },
      dialogue: { type: Type.STRING, description: 'Opcional: pergunta, explicação ou negociação contextual. Sem afirmar dados oficiais, alterações ou resultados.' },
      readyToRender: { type: Type.BOOLEAN, description: 'true apenas quando não precisa de mais ferramentas nem de interpretação após os resultados.' },
    },
    required: ['reads'],
  },
};
