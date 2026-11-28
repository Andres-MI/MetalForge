/**
 * Why a module or a step of the course is closed, in plain Spanish and naming the module and the step that open it. Pure: the course
 * screen only shows it (src/scenes/course.ts), and tests/course-audit.test.ts checks it.
 */
import { GAMES } from '../game/registry';
import type { ModuleStatus, CourseState } from './progress';
import type { PlayStep } from './types';

const stars = (n: number): string => (n === 1 ? '1 estrella' : `${n} estrellas`);

/** What the practice step of a module asks: "Hechicero nivel 3, 2 estrellas". */
export function practiceGoalText(ms: ModuleStatus): string | null {
  const p = ms.module.steps.find((s): s is PlayStep => s.kind === 'practice');
  return p ? `${GAMES[p.game].title} nivel ${p.goals[0].level}, ${stars(p.goals[0].minStars)}` : null;
}

/**
 * The message of a closed module ("Bloqueado: supera Acordes · Practicar (Hechicero nivel 3, 2 estrellas)") or of a closed step of an open
 * module (review: play something first; boss: the missing step(s) among Aprender and Practicar). Null when the step is open.
 */
export function lockText(state: CourseState, ms: ModuleStatus, stepId: string): string | null {
  if (!ms.unlocked) {
    const need = ms.module.requires.map((r) => state.modules.find((m) => m.module.id === r)!).filter(Boolean);
    const names = need.map((m) => `${m.module.title} · Practicar`).join(' y ');
    const goals = need.map(practiceGoalText).filter((t): t is string => !!t).join(' / ');
    return `Bloqueado: supera ${names}${goals ? ` (${goals})` : ''}.`;
  }
  const st = ms.steps.find((s) => s.id === stepId);
  if (!st || st.open) return null;
  if (st.kind === 'review') return `Bloqueado: juega algo de ${ms.module.title} primero.`;
  if (st.kind === 'boss') {
    const missing = [!ms.learnDone ? 'Aprender' : '', !ms.practiceDone ? 'Practicar' : ''].filter(Boolean).join(' y ');
    return `Bloqueado: supera ${ms.module.title} · ${missing || 'Aprender y Practicar'}.`;
  }
  return 'Bloqueado.';
}
