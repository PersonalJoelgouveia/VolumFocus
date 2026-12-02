import type { AlunoExercicioForca, AlunoSeriePrescrita } from '../types/aluno';

/** Prescrição série a série. Sem `seriesDetalhe`, replica reps/carga (e entende o legado "12/10/8"). */
export function seriesDoExercicio(ex: AlunoExercicioForca): AlunoSeriePrescrita[] {
  const n = Math.max(1, Math.floor(ex.series) || 1);
  if (ex.seriesDetalhe && ex.seriesDetalhe.length > 0) return ex.seriesDetalhe.map((s) => ({ reps: s.reps, carga: s.carga }));
  const partes = ex.reps.split('/').map((p) => p.trim());
  if (partes.length === n && n > 1 && partes.every((p) => /^\d+$/.test(p))) {
    return partes.map((reps) => ({ reps, carga: ex.carga })); // rotinas antigas (importação por extenso)
  }
  return Array.from({ length: n }, () => ({ reps: ex.reps, carga: ex.carga }));
}

/** Campos de resumo + `seriesDetalhe` (só quando as séries realmente diferem) a partir das séries editadas. */
export function camposDeSeries(
  series: readonly AlunoSeriePrescrita[]
): Pick<AlunoExercicioForca, 'series' | 'reps' | 'carga' | 'seriesDetalhe'> {
  const lista = series.map((s) => ({ reps: s.reps.trim() || '10', carga: Math.max(0, s.carga) }));
  const primeira = lista[0] ?? { reps: '10', carga: 0 };
  const iguais = lista.every((s) => s.reps === primeira.reps && s.carga === primeira.carga);
  if (iguais) return { series: Math.max(1, lista.length), reps: primeira.reps, carga: primeira.carga };
  const repsIguais = lista.every((s) => s.reps === primeira.reps);
  return {
    series: lista.length,
    reps: repsIguais ? primeira.reps : lista.map((s) => s.reps).join('/'),
    carga: primeira.carga,
    seriesDetalhe: lista,
  };
}

/** Textos dos chips: "3×12/10/8" e "20/22/24kg" (ou "20kg" quando igual). */
export function resumoSeries(ex: AlunoExercicioForca): { repsTxt: string; cargaTxt: string } {
  const lista = seriesDoExercicio(ex);
  const repsIguais = lista.every((s) => s.reps === lista[0].reps);
  const cargasIguais = lista.every((s) => s.carga === lista[0].carga);
  return {
    repsTxt: repsIguais ? `${lista.length}×${lista[0].reps}` : `${lista.length}×${lista.map((s) => s.reps).join('/')}`,
    cargaTxt: cargasIguais ? `${lista[0].carga}kg` : `${lista.map((s) => s.carga).join('/')}kg`,
  };
}
