import { vi, describe, it, expect } from 'vitest';
vi.mock('../../lib/firebase', () => ({ auth: {}, db: {}, storage: {}, firebaseApp: {} }));
import { calcularSemanaComRotina } from '../aplicarRotinaNaSessao';
import type { WeekLog } from '../../types/workout';

const e = (id: string) => ({ id, exId: 'x', sets: 3, reps: 10, load: 10, serieReps: [10], serieLoads: [10] }) as never;

describe('calcularSemanaComRotina', () => {
  const atual = { weekLog: { 0: [e('a')], 1: [e('b')] } as WeekLog, weekPSE: { 0: 7, 1: 8 }, exDone: { '0:0': true as const, '1:0': true as const } };
  const prescrito = { 1: [e('n')] } as WeekLog;

  it('substitui a semana inteira e zera PSE/concluídos', () => {
    const r = calcularSemanaComRotina(atual, prescrito, 'substituir-semana');
    expect(r.weekLog).toEqual(prescrito);
    expect(r.weekPSE).toEqual({});
    expect(r.exDone).toEqual({});
  });

  it('mescla só os dias prescritos e limpa o progresso deles', () => {
    const r = calcularSemanaComRotina(atual, prescrito, 'mesclar-dias');
    expect(Object.keys(r.weekLog)).toEqual(['0', '1']);
    expect(r.weekPSE).toEqual({ 0: 7 });
    expect(r.exDone).toEqual({ '0:0': true });
  });
});
