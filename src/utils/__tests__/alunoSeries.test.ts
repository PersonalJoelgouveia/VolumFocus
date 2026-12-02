import { describe, expect, it } from 'vitest';
import { camposDeSeries, resumoSeries, seriesDoExercicio } from '../alunoSeries';
import { buildWeekLogFromAlunoRotina } from '../importAlunoRotina';
import type { AlunoExercicioForca, AlunoRotina } from '../../types/aluno';

const base = (o: Partial<AlunoExercicioForca>): AlunoExercicioForca => ({ nome: 'Supino Reto com Barra', series: 3, reps: '10', carga: 20, ...o });

describe('séries com reps/carga diferentes', () => {
  it('camposDeSeries: iguais não geram detalhe; diferentes geram e resumem', () => {
    expect(camposDeSeries([{ reps: '10', carga: 20 }, { reps: '10', carga: 20 }])).toEqual({ series: 2, reps: '10', carga: 20 });
    const c = camposDeSeries([{ reps: '12', carga: 20 }, { reps: '10', carga: 22.5 }, { reps: '8', carga: 25 }]);
    expect(c).toMatchObject({ series: 3, reps: '12/10/8', carga: 20 });
    expect(c.seriesDetalhe).toHaveLength(3);
  });
  it('resumoSeries', () => {
    expect(resumoSeries(base({}))).toEqual({ repsTxt: '3×10', cargaTxt: '20kg' });
    const ex = base({ ...camposDeSeries([{ reps: '12', carga: 20 }, { reps: '10', carga: 22.5 }, { reps: '8', carga: 25 }]) });
    expect(resumoSeries(ex)).toEqual({ repsTxt: '3×12/10/8', cargaTxt: '20/22.5/25kg' });
  });
  it('legado "12/10/8" vira série a série; texto livre não', () => {
    expect(seriesDoExercicio(base({ reps: '12/10/8' })).map((s) => s.reps)).toEqual(['12', '10', '8']);
    expect(seriesDoExercicio(base({ reps: '8-12' })).map((s) => s.reps)).toEqual(['8-12', '8-12', '8-12']);
  });
  it('a semana do aluno recebe reps e carga de CADA série (não a média)', () => {
    const ex = base({ ...camposDeSeries([{ reps: '12', carga: 20 }, { reps: '10', carga: 22.5 }, { reps: '8', carga: 25 }]) });
    const rotina: AlunoRotina = Array.from({ length: 7 }, (_, i) => (i === 0 ? { tipo: 'A', exercicios: [ex] } : { tipo: 'Descanso Total', exercicios: [] }));
    const { weekLog } = buildWeekLogFromAlunoRotina(rotina, [], () => {});
    const e = weekLog[0][0] as { serieReps: number[]; serieLoads: number[]; sets: number };
    expect(e.sets).toBe(3);
    expect(e.serieReps).toEqual([12, 10, 8]);
    expect(e.serieLoads).toEqual([20, 22.5, 25]);
  });
});
