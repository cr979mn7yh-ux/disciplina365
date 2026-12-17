// Modelo de datos, valores iniciales y utilidades puras.
import { DEFAULT_TZ } from './dates.js';

export const PILLARS = ['god', 'trading', 'exercise', 'reading'];

export const PILLAR_INFO = {
  god: { name: 'Tiempo con Dios', short: 'Dios', unit: 'min', weight: 20 },
  trading: { name: 'Estudio de trading', short: 'Trading', unit: 'min', weight: 25 },
  exercise: { name: 'Ejercicio', short: 'Ejercicio', unit: 'min', weight: 25 },
  reading: { name: 'Lectura', short: 'Lectura', unit: 'pág', weight: 15 },
};
export const DISTRACTION_WEIGHT = 15;

// Fuentes de verificación (sección 7).
export const SOURCES = {
  declarado: 'Declarado',          // confirmación personal
  evidencia: 'Con evidencia',      // temporizador, notas, resumen
  integracion: 'Verificado por integración', // Salud, Atajos, datos del sistema
};

export const TRADING_CATEGORIES = {
  estrategia: 'Estudio de estrategias',
  backtesting: 'Backtesting',
  revision: 'Revisión de operaciones',
  riesgo: 'Gestión de riesgos',
  curso: 'Curso / libro / video',
  evaluacion: 'Evaluación semanal',
  operacion_real: 'Operar en cuenta real (no cuenta como estudio)',
};

export const EXERCISE_TYPES = {
  fuerza: 'Fuerza', cardio: 'Cardio', deporte: 'Deporte',
  movilidad: 'Movilidad (recuperación)', caminata: 'Caminata (recuperación)', estiramiento: 'Estiramientos (recuperación)',
};
export const RECOVERY_TYPES = ['movilidad', 'caminata', 'estiramiento'];

export const GOD_KINDS = { oracion: 'Oración', biblia: 'Lectura de la Biblia', reflexion: 'Reflexión sobre un pasaje', devocional: 'Devocional' };

export const EXCUSE_KINDS = {
  sin_tiempo: 'No tuve tiempo', cansancio: 'Cansancio', olvido: 'Se me olvidó', telefono: 'Me distraje con el teléfono',
  sin_ganas: 'No tuve ganas', posponer: 'Lo dejé para después', imprevisto: 'Imprevisto', otro: 'Otro motivo',
};

export const CIRCUMSTANCES = { dificil: 'Momento difícil / necesidad', normal: 'Día normal', bueno: 'Momento bueno / éxito' };

export const JOURNAL_TYPES = {
  oracion: 'Oración', gratitud: 'Gratitud', reflexion: 'Reflexión', motivo: 'Motivo de oración', pasaje: 'Pasaje bíblico',
  error: 'Error cometido', decision: 'Decisión importante', aprendizaje: 'Aprendizaje', meta: 'Meta',
  leccion_trading: 'Lección de trading', evolucion: 'Evolución personal',
};
export const SPIRITUAL_TYPES = ['oracion', 'gratitud', 'motivo', 'pasaje'];

export const IMPEDIMENT_KINDS = {
  enfermedad: 'Enfermedad', lesion: 'Lesión', emergencia: 'Emergencia', obligacion: 'Obligación inevitable',
};

export function defaultSettings() {
  return {
    tz: DEFAULT_TZ,
    goals: { god: 15, trading: 45, exercise: 30, reading: 1 },
    entertainmentLimit: 60,
    warnings: [30, 45, 60],
    wakeTime: '06:00',
    wakePlan: null,
    fixedTimes: {},   // hora fija por compromiso, p. ej. { god: '22:30' }: el plan lo pone ahí todos los días   // despertar progresivo { start, target, startDay, step, everyDays }
    sleepTime: '22:30',
    nightReviewTime: '21:30',
    churchDay: 0, // domingo
    churchTime: '09:00',
    weeklyReportDay: 0,
    distractingApps: ['Instagram', 'TikTok', 'YouTube', 'X', 'Juegos'],
    educationalApps: [],
    bibleVersionNote: 'RVR1960',
    mentor: { model: 'claude-opus-5-5', includeJournal: false, intensity: 3, customRules: [], customVersion: 0, customHistory: [], excluded: [],
      memory: { enabled: true, keepSensitive: false, sendSensitive: false, budgetChars: 3500 },
      budget: { monthlyUSD: 5, dailyRequests: 30, maxOutputTokens: 4000, minSecondsBetween: 5, regenerations: 0 } },
    profile: null, // null = perfil por defecto del mentor (personality.js DEFAULT_PROFILE)
    // Mínimos de recuperación: sólo se aplican en un día declarado «difícil» y nunca cuentan como cumplimiento completo.
    minimums: { god: 5, trading: 15, exercise: 10, reading: 1 },
    // Horario editable (0 = domingo … 6 = sábado).
    schedule: [
      { id: 'trabajo', label: 'Trabajo', days: [1, 2, 3, 4, 5], from: '08:00', to: '15:00' },
      { id: 'uni-lmx', label: 'Universidad', days: [1, 2, 3], from: '16:00', to: '22:00' },
      { id: 'uni-j', label: 'Universidad', days: [4], from: '19:00', to: '22:00' },
    ],
    bufferMin: 30, // traslado / preparación alrededor de cada bloque
    strict: { enabled: false, blocks: [{ days: [1, 2, 3, 4, 5, 6, 0], from: '05:30', to: '08:00' }], entertainmentLimit: 30, waitSeconds: 60, extraReminders: true },
    autodominio: { inReports: false, inMentor: false },
    createdAt: new Date().toISOString(),
  };
}

export function emptyDB() {
  return {
    schema: 1,
    settings: defaultSettings(),
    activities: [],   // registros de los 4 compromisos
    impediments: [],  // impedimentos legítimos
    screen: [],       // datos de tiempo de pantalla por día
    appOpens: [],     // aperturas interceptadas por Atajos de iOS
    journal: [],      // diario espiritual (privado; puede ir cifrado)
    books: [],        // libros de lectura general
    reviews: [],      // revisiones nocturnas
    church: [],       // asistencia a la iglesia
    bibleProgress: [],// capítulos leídos de un plan
    goalHistory: [],  // historial de cambios de objetivos
    audit: [],        // historial de modificaciones
    promises: [],     // promesas y acciones correctivas aceptadas (memoria del mentor)
    excuses: [],      // motivos declarados de incumplimiento
    interventions: [],// intervenciones del motor de responsabilidad y su resultado
    hardDays: [],     // días declarados difíciles (activan los mínimos de recuperación)
    checkins: [],     // estado del día: difícil / normal / bueno
    focusExits: [],   // salidas anticipadas de sesiones de concentración
    notifLog: [],     // notificaciones mostradas y abiertas (para medir cuáles ayudan)
    strictLog: [],    // activaciones y desactivaciones del Modo Disciplina Estricta
    autodominio: null,// módulo privado cifrado con PIN (blob cifrado)
    mentorLibrary: [],// Biblioteca del Mentor: enlaces, transcripciones, documentos y notas (conocimiento público)
    conversations: [],// sesiones de conversación con el mentor (memoria permanente)
    messages: [],     // mensajes de esas sesiones (lo sensible sólo con consentimiento)
    memories: [],     // compromisos, recomendaciones, hechos, resúmenes y capítulos autobiográficos
    spend: [],        // registro de gasto de la API (tokens y coste estimado por llamada)
    quarantine: [],   // registros inválidos apartados al cargar o importar (no se pierden en silencio)
    mentorQuality: [],// autoevaluación de respuestas del mentor de IA (sólo resultados, no el texto)
  };
}

export function uid() {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
  return 'id-' + Math.random().toString(36).slice(2) + Date.now().toString(36);
}

// Cantidad que un registro aporta a su compromiso.
// Operar en cuenta real NO cuenta como estudio (sección 4).
export function contribution(a) {
  if (a.deleted) return 0;
  if (a.pillar === 'reading') return Math.max(0, Number(a.pages) || 0);
  if (a.pillar === 'trading' && a.detail?.category === 'operacion_real') return 0;
  return Math.max(0, Number(a.minutes) || 0);
}

export const SOURCE_RANK = { declarado: 1, evidencia: 2, integracion: 3 };
