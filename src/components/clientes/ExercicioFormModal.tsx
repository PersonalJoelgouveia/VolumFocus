import { useMemo, useState } from 'react';
import { useExerciseStore } from '../../store/useExerciseStore';
import { getLastLoad } from '../../utils/lastLoad';
import { useWorkoutStore } from '../../store/useWorkoutStore';
import { MUSCLE_COLOR } from '../../data/muscleColors';
import type { AlunoExercicio } from '../../types/aluno';
import { isAlunoExercicioCardio } from '../../types/aluno';
import { camposDeSeries, seriesDoExercicio } from '../../utils/alunoSeries';
import { resolverExercisePorNome, sugerirSubstitutos } from '../../utils/sugerirSubstitutos';
import { parseDecimal, sanitizeDecimalInput } from '../../utils/decimalInput';
import './ClientesView.css';

interface ExercicioFormModalProps {
  /** undefined = adicionar; AlunoExercicio = editar o existente na posição `idx`. */
  existing: AlunoExercicio | undefined;
  onSave: (ex: AlunoExercicio) => void;
  onRemove?: () => void;
  onClose: () => void;
}

/**
 * Sucessor de #modal-cli-ed-ex (cli_ed_abrirAddExercicio/cli_ed_abrirEditarExercicio/
 * cli_ed_handleComboInput/cli_ed_salvarExercicio, index.html ~10828-10952).
 * A busca (combo) só aparece ao adicionar um exercício novo, ou ao editar
 * um existente depois de tocar em "🔄 Substituir exercício" — fora isso,
 * ao editar o nome já foi fixado e só os campos (séries/reps/carga/RIR ou
 * cardio) mudam, igual ao original.
 *
 * Substituir exercício (utils/sugerirSubstitutos.ts) ranqueia sugestões
 * pela taxonomia do Banco (mesmo agonista → sinergistas em comum →
 * estabilizadores em comum) a partir do exercício atual, resolvido pelo
 * nome; a busca manual continua disponível pra qualquer exercício, mesmo
 * sem relação nenhuma. Isso mexe só na rotina do Cliente — nunca no
 * Modelo de onde a rotina possa ter vindo.
 */
export function ExercicioFormModal({ existing, onSave, onRemove, onClose }: ExercicioFormModalProps) {
  const exercises = useExerciseStore((s) => s.exercises);
  const weekLog = useWorkoutStore((s) => s.weekLog);
  const isEdit = !!existing;

  const [query, setQuery] = useState(existing?.nome ?? '');
  const [ddOpen, setDdOpen] = useState(false);
  const [selectedExId, setSelectedExId] = useState<string | null>(null);
  const [isCardio, setIsCardio] = useState(existing ? isAlunoExercicioCardio(existing) : false);
  const [nomeFixo, setNomeFixo] = useState(existing?.nome ?? '');
  const [substituindo, setSubstituindo] = useState(false);

  const [series, setSeries] = useState(existing && !isAlunoExercicioCardio(existing) ? String(existing.series) : '3');
  const [reps, setReps] = useState(existing && !isAlunoExercicioCardio(existing) ? existing.reps : '10-12');
  const [carga, setCarga] = useState(existing && !isAlunoExercicioCardio(existing) ? String(existing.carga) : '0');
  const [rir, setRir] = useState(existing && !isAlunoExercicioCardio(existing) && existing.rir != null ? String(existing.rir) : '');
  const [duracao, setDuracao] = useState(existing && isAlunoExercicioCardio(existing) ? existing.duracao : '');
  const [intensidade, setIntensidade] = useState(existing && isAlunoExercicioCardio(existing) ? existing.intensidade : '');
  const [notas, setNotas] = useState(existing?.notes ?? '');

  // Séries com reps/carga diferentes: uma linha por série (aberto quando o exercício já varia).
  const seriesExistentes = existing && !isAlunoExercicioCardio(existing) ? seriesDoExercicio(existing) : [];
  const jaVaria = seriesExistentes.some((x) => x.reps !== seriesExistentes[0].reps || x.carga !== seriesExistentes[0].carga);
  const [variar, setVariar] = useState(jaVaria);
  const [linhas, setLinhas] = useState<{ reps: string; carga: string }[]>(
    jaVaria ? seriesExistentes.map((x) => ({ reps: x.reps, carga: String(x.carga) })) : []
  );

  function alternarVariar(on: boolean) {
    if (on) {
      const n = Math.min(12, Math.max(1, parseInt(series, 10) || 1));
      setLinhas(Array.from({ length: n }, () => ({ reps: reps.trim() || '10', carga: carga || '0' })));
    }
    setVariar(on);
  }

  function mudarQtdSeries(valor: string) {
    setSeries(valor);
    if (!variar) return;
    const n = Math.min(12, Math.max(1, parseInt(valor, 10) || 1));
    setLinhas((atual) => Array.from({ length: n }, (_, i) => atual[i] ?? atual[atual.length - 1] ?? { reps: '10', carga: '0' }));
  }

  function mudarLinha(i: number, campo: 'reps' | 'carga', valor: string) {
    setLinhas((atual) => atual.map((l, k) => (k === i ? { ...l, [campo]: campo === 'carga' ? sanitizeDecimalInput(valor) : valor } : l)));
  }

  const mostrarBusca = !isEdit || substituindo;

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q || !mostrarBusca) return [];
    return exercises.filter((e) => e.name.toLowerCase().includes(q) || e.agonist.toLowerCase().includes(q)).slice(0, 12);
  }, [query, exercises, mostrarBusca]);

  const exercicioAtual = useMemo(
    () => (substituindo && nomeFixo ? resolverExercisePorNome(nomeFixo, exercises) : undefined),
    [substituindo, nomeFixo, exercises]
  );
  const sugestoes = useMemo(
    () => (exercicioAtual ? sugerirSubstitutos(exercicioAtual, exercises) : []),
    [exercicioAtual, exercises]
  );

  function handleSelect(id: string) {
    const ex = exercises.find((e) => e.id === id);
    if (!ex) return;
    setSelectedExId(id);
    setNomeFixo(ex.name);
    setQuery(ex.name);
    setDdOpen(false);
    setSubstituindo(false);
    const cardio = ex.type === 'cardio';
    setIsCardio(cardio);
    if (!cardio) {
      const last = getLastLoad(id, weekLog);
      if (last && last > 0) setCarga(String(Math.round(last * 1.025 * 2) / 2));
    }
  }

  const nome = isEdit ? nomeFixo : nomeFixo || query;
  const valid = isEdit ? true : !!selectedExId;

  function handleSubmit() {
    if (!valid) return;
    const notesVal = notas.trim();
    let ex: AlunoExercicio;
    if (isCardio) {
      ex = {
        nome,
        cardio: true,
        duracao: duracao.trim() || '20 min',
        intensidade: intensidade.trim() || 'Moderada',
        ...(notesVal && { notes: notesVal }),
      };
    } else {
      const campos = variar
        ? camposDeSeries(linhas.map((l) => ({ reps: l.reps, carga: parseDecimal(l.carga) ?? 0 })))
        : { series: parseInt(series, 10) || 1, reps: reps.trim() || '10', carga: Math.max(0, parseDecimal(carga) ?? 0) };
      ex = {
        nome,
        ...campos,
        ...(rir !== '' && { rir: parseInt(rir, 10) }),
        ...(existing && !isAlunoExercicioCardio(existing) && existing.sugestao ? { sugestao: existing.sugestao } : {}),
        ...(notesVal && { notes: notesVal }),
      };
    }
    onSave(ex);
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="cli-ex-form-panel" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>{isEdit ? '✎ Editar Exercício' : '➕ Adicionar Exercício'}</h2>
          <button className="modal-close" onClick={onClose} aria-label="Fechar">
            ×
          </button>
        </div>

        {isEdit && !substituindo && (
          <div className="cli-ex-current-row">
            <span className="cli-ex-current-nome">{nomeFixo}</span>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSubstituindo(true)}>
              🔄 Substituir exercício
            </button>
          </div>
        )}

        {substituindo && (
          <div className="cli-ex-sub-header">
            <span>Escolha o novo exercício pra "{nomeFixo}"</span>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSubstituindo(false)}>
              ← Cancelar
            </button>
          </div>
        )}

        {substituindo &&
          (sugestoes.length > 0 ? (
            <div className="cli-sub-list">
              {sugestoes.map((s) => (
                <div className="combo-item" key={s.exercise.id} onClick={() => handleSelect(s.exercise.id)}>
                  <div className="combo-dot" style={{ background: MUSCLE_COLOR[s.exercise.agonist] ?? '#888' }} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="combo-name">{s.exercise.name}</div>
                    <div className="combo-muscle">{s.motivo}</div>
                  </div>
                  <div className="combo-muscle">{s.exercise.agonist}</div>
                </div>
              ))}
            </div>
          ) : (
            <div className="cli-ex-sub-hint">
              Não encontramos esse exercício no banco pra sugerir substitutos parecidos — busque manualmente abaixo.
            </div>
          ))}

        {mostrarBusca && (
          <div className="combo-wrap">
            <input
              className="combo-input"
              placeholder="Buscar exercício no banco…"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setSelectedExId(null);
                setDdOpen(true);
              }}
              onFocus={() => query && setDdOpen(true)}
            />
            {ddOpen && (
              <div className="combo-dd open">
                {results.length === 0 ? (
                  <div style={{ padding: '12px 14px', fontSize: '0.78rem', color: 'var(--text-3)' }}>
                    Nenhum exercício encontrado
                  </div>
                ) : (
                  results.map((e) => (
                    <div className="combo-item" key={e.id} onClick={() => handleSelect(e.id)}>
                      <div className="combo-dot" style={{ background: MUSCLE_COLOR[e.agonist] ?? '#888' }} />
                      <div className="combo-name">{e.name}</div>
                      <div className="combo-muscle">{e.agonist}</div>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        )}

        {!substituindo && (isEdit || selectedExId) && (
          <div className="cli-ex-form-fields">
            {isCardio ? (
              <>
                <label className="cli-form-field">
                  <span>Duração</span>
                  <input value={duracao} onChange={(e) => setDuracao(e.target.value)} placeholder="Ex: 25 min" />
                </label>
                <label className="cli-form-field">
                  <span>Intensidade</span>
                  <input value={intensidade} onChange={(e) => setIntensidade(e.target.value)} placeholder="Ex: Moderada" />
                </label>
              </>
            ) : (
              <>
                <label className="cli-form-field">
                  <span>Séries</span>
                  <input type="number" min={1} max={12} value={series} onChange={(e) => mudarQtdSeries(e.target.value)} />
                </label>
                {!variar && (
                  <>
                    <label className="cli-form-field">
                      <span>Repetições</span>
                      <input value={reps} onChange={(e) => setReps(e.target.value)} placeholder="Ex: 10-12" />
                    </label>
                    <label className="cli-form-field">
                      <span>Carga (kg)</span>
                      <input type="text" inputMode="decimal" autoComplete="off" value={carga} onChange={(e) => setCarga(sanitizeDecimalInput(e.target.value))} />
                    </label>
                  </>
                )}
                <label className="cli-form-field full" style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <input type="checkbox" checked={variar} onChange={(e) => alternarVariar(e.target.checked)} />
                  <span>Reps e carga diferentes em cada série</span>
                </label>
                {variar &&
                  linhas.map((l, i) => (
                    <div className="full" key={i} style={{ display: 'grid', gridTemplateColumns: '56px 1fr 1fr', gap: 8, alignItems: 'end' }}>
                      <span style={{ paddingBottom: 10, fontWeight: 700 }}>Série {i + 1}</span>
                      <label className="cli-form-field">
                        <span>Reps</span>
                        <input value={l.reps} onChange={(e) => mudarLinha(i, 'reps', e.target.value)} placeholder="Ex: 10-12" />
                      </label>
                      <label className="cli-form-field">
                        <span>Carga (kg)</span>
                        <input type="text" inputMode="decimal" autoComplete="off" value={l.carga} onChange={(e) => mudarLinha(i, 'carga', e.target.value)} />
                      </label>
                    </div>
                  ))}
                <label className="cli-form-field">
                  <span>RIR (opcional)</span>
                  <input type="number" min={0} max={10} value={rir} onChange={(e) => setRir(e.target.value)} />
                </label>
              </>
            )}
            <label className="cli-form-field full">
              <span># Notas (opcional)</span>
              <textarea rows={2} maxLength={240} value={notas} onChange={(e) => setNotas(e.target.value)} />
            </label>
          </div>
        )}

        {!substituindo && (
          <div style={{ display: 'flex', gap: 8, marginTop: 16 }}>
            {isEdit && onRemove && (
              <button className="btn btn-danger" onClick={onRemove}>
                🗑️ Remover
              </button>
            )}
            <button className="btn-block-primary" style={{ flex: 1 }} disabled={!valid} onClick={handleSubmit}>
              {isEdit ? 'Salvar' : 'Adicionar'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
