/**
 * Validation for the Studio custom-exercise submission (Banco GUTO).
 *
 * Root cause of the defect: the StudioPortal form was born with example
 * values (videoUrl '/exercise/visuals/custom/meu-exercicio.mp4',
 * duration 18 s, size 4.5 MB, height 720), so a coach who submitted
 * without editing persisted invented data as if it were real. This
 * module is the single source of truth shared by the client form and
 * the server (submitCustomExerciseByCoach, used by
 * POST /api/studio/exercises):
 * - the form starts with EMPTY fields (empty string -> Number('') is 0
 *   or the field stays ''), never with example values;
 * - empty, non-finite or out-of-range numbers are rejected;
 * - the example/placeholder video paths are rejected explicitly.
 */

export const CUSTOM_EXERCISE_PLACEHOLDER_VIDEO_URLS: readonly string[] = [
  '/exercise/visuals/custom/meu-exercicio.mp4',
  '/exercise/visuals/custom/ex.mp4',
];

export function isCustomExercisePlaceholderVideoUrl(videoUrl: string): boolean {
  return CUSTOM_EXERCISE_PLACEHOLDER_VIDEO_URLS.includes(videoUrl.trim());
}

const ALLOWED_CUSTOM_MUSCLE_GROUPS: ReadonlySet<string> = new Set([
  'aquecimento',
  'peito',
  'costas',
  'ombro',
  'bracos',
  'pernas',
  'abdomen',
]);

export interface CustomExerciseSubmissionInput {
  name: string;
  muscleGroup: string;
  videoUrl: string;
  durationSec: number;
  fileSizeMb: number;
  resolutionHeight: number;
  hasAudio?: boolean;
}

/** Returns a pt-BR error message, or null when the submission is valid. */
export function validateCustomExerciseSubmission(
  input: CustomExerciseSubmissionInput,
): string | null {
  const name = input.name.trim();
  const muscleGroup = input.muscleGroup.trim().toLowerCase();
  const videoUrl = input.videoUrl.trim();
  if (!name || !muscleGroup || !videoUrl) {
    return 'Nome, grupo muscular e caminho do vídeo MP4 são obrigatórios.';
  }
  if (isCustomExercisePlaceholderVideoUrl(videoUrl)) {
    return 'Informe o caminho real do vídeo MP4 do exercício: o caminho de exemplo não é um vídeo real.';
  }
  if (!ALLOWED_CUSTOM_MUSCLE_GROUPS.has(muscleGroup)) {
    return 'Grupo muscular inválido. Use aquecimento, peito, costas, ombro, bracos, pernas ou abdomen.';
  }
  if (!videoUrl.toLowerCase().endsWith('.mp4')) {
    return 'O vídeo personalizado deve estar no formato MP4.';
  }
  if (!Number.isFinite(input.durationSec) || input.durationSec <= 0) {
    return 'Informe a duração real do vídeo, entre 1 e 30 segundos.';
  }
  if (input.durationSec > 30) {
    return 'Duração máxima permitida: 30 segundos.';
  }
  if (!Number.isFinite(input.fileSizeMb) || input.fileSizeMb <= 0) {
    return 'Informe o tamanho real do arquivo, até 12 MB.';
  }
  if (input.fileSizeMb > 12) {
    return 'Tamanho máximo permitido: 12 MB.';
  }
  if (!Number.isFinite(input.resolutionHeight) || input.resolutionHeight <= 0) {
    return 'Informe a altura real do vídeo, até 720p.';
  }
  if (input.resolutionHeight > 720) {
    return 'Resolução máxima permitida: 720p.';
  }
  if (input.hasAudio) {
    return 'O vídeo do exercício deve ser enviado SEM áudio.';
  }
  return null;
}
