// Puente entre las vistas y el Mentor Personality Engine: ninguna vista genera
// texto del mentor sin pasar por aquí.
import { createMentor } from '../core/personality.js';
import { dailyVerdict } from '../core/mentor.js';
import { PILLARS } from '../core/model.js';
import { today } from '../app.js';

export function mentorFor(S, day = today()) {
  const M = createMentor(S.db, day, { kb: S.kb || [], persona: S.persona, memory: false });
  return {
    ...M,
    // Advertencia de distracción ({level, text}) con la personalidad aplicada.
    warning: w => (w ? { ...w, text: M.say({ kind: 'warning', topic: 'distraction', lines: [w.text] }).join(' ') } : null),
  };
}

export function verdictFor(S, rep, vctx = {}) {
  const M = mentorFor(S, rep.day);
  const pending = PILLARS.find(p => !['cumplido', 'justificado'].includes(rep.pillars[p].status));
  const success = rep.complete && rep.distraction.status !== 'incumplido';
  return M.say({ kind: rep.hasData ? 'verdict' : 'nodata', topic: success ? 'success' : pending || 'distraction', lines: dailyVerdict(rep, vctx), success });
}
