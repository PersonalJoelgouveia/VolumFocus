import { resumoSeries } from '../../utils/alunoSeries';
import { useState } from 'react';
import { AlunoCardioSemanaCard } from './AlunoCardioSemanaCard';
import { AlunoPerformanceModal } from './AlunoPerformanceModal';
import { useAlunoStore } from '../../store/useAlunoStore';
import { useUIStore } from '../../store/useUIStore';
import { useConfirmStore } from '../../store/useConfirmStore';
import { DAYS, DAYS_SHORT, GROUP_LABELS } from '../../types/workout';
import { calcularIdade, iniciais, isAlunoExercicioCardio } from '../../types/aluno';
import type { AlunoExercicio } from '../../types/aluno';
import { buildGroupedRows } from '../../utils/dayLogGrouping';
import { deletePhotosByAluno } from '../../lib/assessmentPhotoStore';
import { deletePersonalVideosByCliente } from '../../lib/localVideoStore';
import { limparRascunhoOnline } from '../../lib/onlineAssessmentDraftStore';
import { useSessionStore } from '../../store/useSessionStore';
import { ErrorBoundary } from '../ErrorBoundary';
import { AvaliacaoFisicaModal } from './AvaliacaoFisicaModal';
import { AlunoForcaCardioModal } from './AlunoForcaCardioModal';
import { marcarAlunoRemovidoNaNuvem } from '../../lib/alunoRepository';
import './ClientesView.css';

interface AlunoDetailModalProps {
  alunoId: string;
  onClose: () => void;
  onEditPerfil: () => void;
  onEditarRotina: (day: number) => void;
}

import { RotinasDoAlunoSection } from './RotinasDoAlunoSection';
/**
 * Sucessor de #modal-cli-aluno (cli_openAluno/cli_renderMiniPerfil/
 * cli_renderDaysBar/cli_renderDayContent, index.html ~10603-10716):
 * mini-perfil colapsável + barra de dias + lista de exercícios do dia
 * selecionado, somente leitura. "Editar Rotina" abre o RoutineEditorModal
 * no mesmo dia.
 */
export function AlunoDetailModal({ alunoId, onClose, onEditPerfil, onEditarRotina }: AlunoDetailModalProps) {
  const aluno = useAlunoStore((s) => s.getAluno(alunoId));
  const removeAluno = useAlunoStore((s) => s.removeAluno);
  const showToast = useUIStore((s) => s.showToast);

  const initialDay = aluno?.rotina.findIndex((d) => d.exercicios.length > 0) ?? -1;
  const [activeDay, setActiveDay] = useState(initialDay >= 0 ? initialDay : 0);
  const [perfilOpen, setPerfilOpen] = useState(false);
  const [avaliacaoOpen, setAvaliacaoOpen] = useState(false);
  const [testesOpen, setTestesOpen] = useState(false);
  const [perfOpen, setPerfOpen] = useState(false);

  if (!aluno) return null;

  const idade = calcularIdade(aluno.dataNascimento);
  const dia = aluno.rotina[activeDay];

  function handleExcluir() {
    useConfirmStore
      .getState()
      .ask(`Remover ${aluno!.nome} da lista de alunos? Serão apagados neste dispositivo: fotos, vídeos, rascunhos, sessão aberta e o cache de avaliações e anotações. Nada é apagado na nuvem, e o acesso do aluno ao app NÃO é revogado.`, {
        confirmLabel: 'Remover',
        danger: true,
      })
      .then((ok) => {
        if (!ok) return;
        void deletePhotosByAluno(aluno!.id).catch((e) =>
          console.error('AlunoDetailModal: falha ao apagar fotos locais do aluno', e)
        );
        void deletePersonalVideosByCliente(aluno!.id).catch((e) =>
          console.error('AlunoDetailModal: falha ao apagar vídeos locais do aluno', e)
        );
        limparRascunhoOnline(aluno!.id);
        const sessoes = useSessionStore.getState();
        sessoes.sessions.filter((s) => s.alunoId === aluno!.id).forEach((s) => sessoes.fecharSessao(s.id));
        void marcarAlunoRemovidoNaNuvem(aluno!.email);
        removeAluno(aluno!.id);
        showToast('🗑️ Aluno removido', 'success');
        onClose();
      });
  }

  function renderExItem(ex: AlunoExercicio, i: number) {
    return (
      <div className="cli-ex-item" key={i}>
        <div className="cli-ex-info">
          <div className="cli-ex-name" title={ex.nome}>
            {ex.nome}
          </div>
          <div className="cli-ex-detail">
            {isAlunoExercicioCardio(ex) ? (
              <>
                <span className="cli-ex-chip">{ex.duracao}</span>
                <span className="cli-ex-chip">Intensidade: {ex.intensidade}</span>
              </>
            ) : (
              <>
                <span className="cli-ex-chip">{resumoSeries(ex).repsTxt}</span>
                <span className="cli-ex-chip">{resumoSeries(ex).cargaTxt}</span>
                {ex.sugestao && <span className="cli-ex-chip cli-ex-chip-sug">▲ {ex.sugestao}kg</span>}
              </>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="cli-detail-panel" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div className="cli-avatar">{iniciais(aluno.nome)}</div>
            <div>
              <h2 style={{ marginBottom: 2 }}>{aluno.nome}</h2>
              <div className="cli-detail-sub">
                {aluno.foco} · Último treino: {aluno.ultimoTreino ?? '—'}
              </div>
            </div>
          </div>
          <button className="modal-close" onClick={onClose} aria-label="Fechar">
            ×
          </button>
        </div>

        <button className="cli-profile-toggle" onClick={() => setPerfilOpen((v) => !v)}>
          {perfilOpen ? '▲ Ocultar' : '▼ Ver'} mini-perfil
        </button>

        <button className="btn btn-ghost btn-sm" style={{ width: '100%', marginTop: 8 }} onClick={() => setPerfOpen(true)}>
          📈 Performance e Histórico
        </button>
        <button className="btn btn-ghost btn-sm" style={{ width: '100%', marginTop: 8 }} onClick={() => setAvaliacaoOpen(true)}>
          📋 Avaliação Física
        </button>
        <button className="btn btn-ghost btn-sm" style={{ width: '100%', marginTop: 8 }} onClick={() => setTestesOpen(true)}>
          💪 Força &amp; Cardio (testes e carga ideal)
        </button>

        <div style={{ marginTop: 8 }}>
          <AlunoCardioSemanaCard alunoEmail={aluno.email} />
        </div>

        {perfilOpen && (
          <div className="cli-profile-grid">
            <div className="cli-profile-item full">
              <div className="cli-profile-label">E-mail</div>
              <div className="cli-profile-value">{aluno.email}</div>
            </div>
            <div className="cli-profile-item">
              <div className="cli-profile-label">Idade</div>
              <div className={`cli-profile-value${idade == null ? ' empty' : ''}`}>{idade != null ? `${idade} anos` : '—'}</div>
            </div>
            <div className="cli-profile-item">
              <div className="cli-profile-label">WhatsApp</div>
              <div className={`cli-profile-value${aluno.telefone ? '' : ' empty'}`}>{aluno.telefone || '—'}</div>
            </div>
            <div className="cli-profile-item">
              <div className="cli-profile-label">Gênero</div>
              <div className={`cli-profile-value${aluno.genero ? '' : ' empty'}`}>{aluno.genero || '—'}</div>
            </div>
            <div className="cli-profile-item">
              <div className="cli-profile-label">Objetivo</div>
              <div className={`cli-profile-value${aluno.objetivo ? '' : ' empty'}`}>{aluno.objetivo || '—'}</div>
            </div>
            <div className="cli-profile-item full">
              <div className="cli-profile-label">Lesões / Restrições</div>
              <div className={`cli-profile-value${aluno.restricoes ? '' : ' empty'}`}>{aluno.restricoes || '—'}</div>
            </div>
            <button className="btn btn-ghost btn-sm" style={{ marginTop: 4 }} onClick={onEditPerfil}>
              ✏️ Editar dados cadastrais
            </button>
          </div>
        )}

        <RotinasDoAlunoSection email={aluno.email} />

        <div className="cli-days-bar">
          {DAYS_SHORT.map((label, d) => {
            const count = aluno.rotina[d].exercicios.length;
            return (
              <button
                key={label}
                className={`cli-day-btn${activeDay === d ? ' active' : ''}`}
                onClick={() => setActiveDay(d)}
              >
                <div className="cli-dl">{label}</div>
                <div className="cli-ds">{count > 0 ? `${count}ex` : '-'}</div>
              </button>
            );
          })}
        </div>

        <div className="cli-day-type">{dia.tipo}</div>

        <div className="cli-ex-list">
          {dia.exercicios.length === 0 ? (
            <div className="cli-rest-day">💤 Dia de descanso — nenhum exercício programado.</div>
          ) : (
            buildGroupedRows(dia.exercicios).map((row) =>
              row.kind === 'free' ? (
                renderExItem(row.entry, row.index)
              ) : (
                <div className="cj-group" key={row.groupId}>
                  <div className="cj-group-header">
                    <span className="cj-group-badge">{GROUP_LABELS[row.members[0].entry.groupType ?? 'biset']}</span>
                    <span className="cj-group-desc">{row.members.length} exercícios conjugados</span>
                  </div>
                  {row.members.map((m, k) => (
                    <div key={m.index}>
                      {k > 0 && <div className="cj-connector" />}
                      {renderExItem(m.entry, m.index)}
                    </div>
                  ))}
                </div>
              )
            )
          )}
        </div>

        <div className="cli-detail-actions">
          <button className="btn btn-primary" style={{ flex: 1 }} onClick={() => onEditarRotina(activeDay)}>
            ✎ Editar Rotina — {DAYS[activeDay]}
          </button>
          <button className="btn btn-danger btn-sm" onClick={handleExcluir}>
            Excluir
          </button>
        </div>
      </div>

      {perfOpen && (
        <ErrorBoundary area="Performance e Histórico do aluno" onClose={() => setPerfOpen(false)}>
          <AlunoPerformanceModal aluno={aluno} onClose={() => setPerfOpen(false)} />
        </ErrorBoundary>
      )}

      {testesOpen && (
        <ErrorBoundary area="Força & Cardio do aluno" onClose={() => setTestesOpen(false)}>
          <AlunoForcaCardioModal aluno={aluno} onClose={() => setTestesOpen(false)} />
        </ErrorBoundary>
      )}

      {avaliacaoOpen && (
        <ErrorBoundary area="a Avaliação Física" onClose={() => setAvaliacaoOpen(false)}>
          <AvaliacaoFisicaModal alunoId={alunoId} onClose={() => setAvaliacaoOpen(false)} />
        </ErrorBoundary>
      )}
    </div>
  );
}
