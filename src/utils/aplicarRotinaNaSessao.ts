import type { Exercise } from '../types/exercise';
import type { AlunoRotina } from '../types/aluno';
import type { WeekLog } from '../types/workout';
import { useWorkoutStore } from '../store/useWorkoutStore';
import { useSyncStore } from '../store/useSyncStore';
import type { ExDoneMap } from '../types/workout';
import { buildWeekLogFromAlunoRotina } from './importAlunoRotina';
import type { ModoAplicacao } from './aplicarRotinaNaSemana';

/** Calcula a semana resultante (puro — testável sem stores). */
export function calcularSemanaComRotina(
  atual: { weekLog: WeekLog; weekPSE: Record<number, number>; exDone: ExDoneMap },
  prescrito: WeekLog,
  modo: ModoAplicacao
): { weekLog: WeekLog; weekPSE: Record<number, number>; exDone: ExDoneMap } {
  if (modo === 'substituir-semana') return { weekLog: prescrito, weekPSE: {}, exDone: {} };
  const dias = new Set(Object.keys(prescrito));
  return {
    weekLog: { ...atual.weekLog, ...prescrito },
    weekPSE: Object.fromEntries(Object.entries(atual.weekPSE).filter(([d]) => !dias.has(d))) as Record<number, number>,
    exDone: Object.fromEntries(Object.entries(atual.exDone).filter(([k]) => !dias.has(k.split(':')[0]))),
  };
}

/**
 * Aplica a rotina de um ALUNO na semana da sessão em foco (Personal). Diferente de
 * `aplicarRotinaNaSemana`, NÃO toca nas impressões digitais de sincronização do próprio
 * aluno (`useRotinaSyncStore`) e pausa o auto-sync: é dado de sessão, não do treino pessoal.
 */
export function aplicarRotinaNaSessao(
  rotina: AlunoRotina,
  exercises: readonly Exercise[],
  addExercise: (ex: Exercise) => void,
  modo: ModoAplicacao
): { novosExercicios: string[] } {
  const banco = [...exercises];
  const { weekLog: prescrito, novosExercicios } = buildWeekLogFromAlunoRotina(rotina, banco, (ex) => {
    addExercise(ex);
    banco.push(ex);
  });
  const atual = useWorkoutStore.getState();
  const novo = calcularSemanaComRotina(atual, prescrito, modo);
  const sync = useSyncStore.getState();
  sync.pauseWatchers();
  try {
    useWorkoutStore.setState(novo);
  } finally {
    sync.resumeWatchers();
  }
  return { novosExercicios };
}
