/**
 * Integração meteorológica real, gratuita e sem chave de API (Open-Meteo).
 * Usada exclusivamente no servidor (API routes) com timeout curto e cache em memória (15 min)
 * para manter custo operacional zero e latência previsível.
 * Nunca fabrica clima: se a cidade não estiver preenchida ou a rede falhar, retorna available: false.
 */

export interface LocalWeatherSnapshot {
  available: boolean;
  city: string;
  country?: string;
  temperatureC?: number;
  windKmh?: number;
  precipitationMmToday?: number;
  weatherCode?: number;
  conditionLabel?: string;
  isHazardous: boolean;
  hazardSummary?: string;
  fetchedAt: string;
  source: 'open-meteo';
  reason?: string;
}

const WEATHER_CACHE_TTL_MS = 15 * 60 * 1000;
const weatherCache = new Map<string, { expiresAt: number; snapshot: LocalWeatherSnapshot }>();

interface WmoDescription {
  label: string;
  hazardous: boolean;
  hazardText?: string;
}

export function classifyWmoWeatherCode(
  code: number,
  precipitationMmToday: number,
  windKmh: number,
): WmoDescription {
  if (code === 95 || code === 96 || code === 99) {
    return {
      label: 'Tempestade com raios',
      hazardous: true,
      hazardText: 'tempestade com raios na região',
    };
  }
  if (code === 65 || code === 82) {
    return {
      label: 'Chuva forte',
      hazardous: true,
      hazardText: 'chuva forte prevista',
    };
  }
  if (code === 81 || precipitationMmToday >= 15) {
    return {
      label: 'Chuva intensa',
      hazardous: true,
      hazardText: `chuva intensa (${Math.round(precipitationMmToday)} mm hoje)`,
    };
  }
  if (code === 85 || code === 86 || code === 67 || code === 75) {
    return {
      label: 'Clima severo / neve intensa',
      hazardous: true,
      hazardText: 'condições severas de precipitação',
    };
  }
  if (windKmh >= 45) {
    return {
      label: 'Ventos muito fortes',
      hazardous: true,
      hazardText: `rajadas de vento fortes (${Math.round(windKmh)} km/h)`,
    };
  }
  if (code >= 61 && code <= 63) {
    return { label: 'Chuva moderada', hazardous: false };
  }
  if (code >= 51 && code <= 57) {
    return { label: 'Garoa', hazardous: false };
  }
  if (code >= 45 && code <= 48) {
    return { label: 'Neblina', hazardous: false };
  }
  if (code === 3) {
    return { label: 'Nublado', hazardous: false };
  }
  if (code === 1 || code === 2) {
    return { label: 'Parcialmente nublado', hazardous: false };
  }
  if (code === 0) {
    return { label: 'Céu limpo', hazardous: false };
  }
  return { label: 'Condição variável', hazardous: false };
}

/**
 * Consulta real à Open-Meteo (geocoding + forecast) para a cidade calibrada do usuário.
 */
export async function fetchLocalWeatherForCity(
  cityRaw: string,
  countryRaw?: string,
): Promise<LocalWeatherSnapshot> {
  const city = cityRaw.trim();
  const country = countryRaw?.trim() || undefined;
  const nowIso = new Date().toISOString();

  if (!city) {
    return {
      available: false,
      city: '',
      country,
      isHazardous: false,
      fetchedAt: nowIso,
      source: 'open-meteo',
      reason: 'Cidade não informada na calibragem.',
    };
  }

  const cacheKey = `${city.toLowerCase()}|${(country ?? '').toLowerCase()}`;
  const cached = weatherCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.snapshot;
  }

  try {
    const geoUrl = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=3&language=pt&format=json`;
    const geoRes = await fetch(geoUrl, {
      signal: AbortSignal.timeout(2500),
      headers: { Accept: 'application/json' },
    });
    if (!geoRes.ok) {
      return {
        available: false,
        city,
        country,
        isHazardous: false,
        fetchedAt: nowIso,
        source: 'open-meteo',
        reason: `Serviço de geocodificação indisponível (${geoRes.status}).`,
      };
    }

    const geoJson = (await geoRes.json()) as {
      results?: Array<{
        name: string;
        country?: string;
        latitude: number;
        longitude: number;
      }>;
    };

    const results = geoJson.results ?? [];
    if (results.length === 0) {
      return {
        available: false,
        city,
        country,
        isHazardous: false,
        fetchedAt: nowIso,
        source: 'open-meteo',
        reason: `Cidade "${city}" não encontrada na base meteorológica.`,
      };
    }

    const picked =
      (country
        ? results.find(
            (r) => r.country && r.country.toLowerCase().includes(country.toLowerCase()),
          )
        : undefined) ?? results[0];

    const forecastUrl = `https://api.open-meteo.com/v1/forecast?latitude=${picked.latitude}&longitude=${picked.longitude}&current=temperature_2m,weather_code,wind_speed_10m&daily=precipitation_sum,weather_code&forecast_days=1&timezone=auto`;
    const fcRes = await fetch(forecastUrl, {
      signal: AbortSignal.timeout(2500),
      headers: { Accept: 'application/json' },
    });

    if (!fcRes.ok) {
      return {
        available: false,
        city: picked.name,
        country: picked.country ?? country,
        isHazardous: false,
        fetchedAt: nowIso,
        source: 'open-meteo',
        reason: `Previsão indisponível (${fcRes.status}).`,
      };
    }

    const fcJson = (await fcRes.json()) as {
      current?: {
        temperature_2m?: number;
        weather_code?: number;
        wind_speed_10m?: number;
      };
      daily?: {
        precipitation_sum?: number[];
        weather_code?: number[];
      };
    };

    const currentCode = fcJson.current?.weather_code ?? fcJson.daily?.weather_code?.[0] ?? 0;
    const dailyCode = fcJson.daily?.weather_code?.[0] ?? currentCode;
    const precipitationMmToday = fcJson.daily?.precipitation_sum?.[0] ?? 0;
    const windKmh = fcJson.current?.wind_speed_10m ?? 0;
    const temperatureC = fcJson.current?.temperature_2m;

    // Avalia o pior entre o clima atual e o código diário previsto
    const currentEval = classifyWmoWeatherCode(currentCode, precipitationMmToday, windKmh);
    const dailyEval = classifyWmoWeatherCode(dailyCode, precipitationMmToday, windKmh);
    const pickedEval = currentEval.hazardous ? currentEval : dailyEval.hazardous ? dailyEval : currentEval;

    const snapshot: LocalWeatherSnapshot = {
      available: true,
      city: picked.name,
      country: picked.country ?? country,
      temperatureC: typeof temperatureC === 'number' ? Math.round(temperatureC) : undefined,
      windKmh: Math.round(windKmh),
      precipitationMmToday: Math.round(precipitationMmToday * 10) / 10,
      weatherCode: currentCode,
      conditionLabel: pickedEval.label,
      isHazardous: pickedEval.hazardous,
      hazardSummary: pickedEval.hazardText,
      fetchedAt: nowIso,
      source: 'open-meteo',
    };

    weatherCache.set(cacheKey, {
      expiresAt: Date.now() + WEATHER_CACHE_TTL_MS,
      snapshot,
    });
    return snapshot;
  } catch {
    return {
      available: false,
      city,
      country,
      isHazardous: false,
      fetchedAt: nowIso,
      source: 'open-meteo',
      reason: 'Consulta meteorológica indisponível ou sem conexão no momento.',
    };
  }
}
