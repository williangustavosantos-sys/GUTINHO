import { NextRequest, NextResponse } from 'next/server';
import { resolveRequestSession } from '@/lib/guto-auth';
import { UNIFIED_FOOD_CATALOG, type UnifiedFoodItem } from '@/lib/guto-highs-nutrition';

export const runtime = 'nodejs';

/**
 * Catálogo de alimentos para o editor de dieta do Estúdio.
 * - GET ?q=texto: busca por nome (PT-BR) ou alias, até 40 itens.
 * - GET ?keys=a,b,c: resolve itens por foodKey (para o editor precificar
 *   os itens já presentes na dieta atual).
 * Os valores são por 100 g e servem de PRÉVIA no editor; os números
 * oficiais da prescrição são sempre recalculados no servidor.
 */
function toDto(f: UnifiedFoodItem) {
  return {
    key: f.id,
    name: f.namesByLanguage['pt-BR'] ?? f.namesByLanguage['en-US'] ?? f.id,
    calories: f.nutritionPer100g.calories,
    proteinGrams: f.nutritionPer100g.proteinGrams,
    carbsGrams: f.nutritionPer100g.carbsGrams,
    fatGrams: f.nutritionPer100g.fatGrams,
    containsGluten: f.dietaryProperties.containsGluten,
  };
}

export async function GET(req: NextRequest) {
  const session = await resolveRequestSession(req);
  if (!session) {
    return NextResponse.json({ ok: false, error: 'Não autenticado.' }, { status: 401 });
  }
  const keysParam = req.nextUrl.searchParams.get('keys');
  if (keysParam) {
    const wanted = new Set(
      keysParam
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 120),
    );
    return NextResponse.json({
      ok: true,
      foods: UNIFIED_FOOD_CATALOG.filter((f) => wanted.has(f.id)).map(toDto),
    });
  }
  const q = (req.nextUrl.searchParams.get('q') ?? '').trim().toLowerCase();
  const foods = UNIFIED_FOOD_CATALOG.filter((f) => {
    if (!q) return true;
    return (
      (f.namesByLanguage['pt-BR'] ?? '').toLowerCase().includes(q) ||
      (f.namesByLanguage['en-US'] ?? '').toLowerCase().includes(q) ||
      f.aliases.some((a) => a.toLowerCase().includes(q))
    );
  })
    .slice(0, 40)
    .map(toDto);
  return NextResponse.json({ ok: true, foods });
}
