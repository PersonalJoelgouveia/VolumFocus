import { useEffect, useState } from 'react';
import { usePedidosCadastroStore } from '../../store/usePedidosCadastroStore';
import { decidirPedido, type PedidoCadastro } from '../../lib/cadastroLinkRepository';
import { idadeEm, isMenor } from '../../lib/consentimento';
import { useUIStore } from '../../store/useUIStore';
import { useConfirmStore } from '../../store/useConfirmStore';
import { exigirOnline } from '../../lib/connectivity';
import { AlunoFormModal } from './AlunoFormModal';
import './ClientesView.css';

/** Fila de pedidos de cadastro por link: Liberar (abre o cadastro já preenchido) ou Recusar. */
export function PedidosCadastroCard() {
  const pedidos = usePedidosCadastroStore((s) => s.pedidos);
  const status = usePedidosCadastroStore((s) => s.status);
  const carregar = usePedidosCadastroStore((s) => s.carregar);
  const remover = usePedidosCadastroStore((s) => s.remover);
  const showToast = useUIStore((s) => s.showToast);
  const [liberando, setLiberando] = useState<PedidoCadastro | null>(null);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  async function aprovar(p: PedidoCadastro) {
    // Cliente já salvo na nuvem: marca o pedido (best-effort — o acesso já existe pelo cadastro).
    try {
      await decidirPedido(p.email, 'aprovada');
    } catch (e) {
      console.error('PedidosCadastroCard: falha ao marcar pedido como aprovado', e);
    }
    remover(p.email);
    void carregar();
  }

  async function recusar(p: PedidoCadastro) {
    if (!exigirOnline('recusar o pedido')) return;
    const ok = await useConfirmStore.getState().ask(`Recusar o cadastro de ${p.nome}? Ele não terá acesso ao app.`, { confirmLabel: 'Recusar', danger: true });
    if (!ok) return;
    try {
      await decidirPedido(p.email, 'recusada');
      remover(p.email);
      showToast('Pedido recusado', 'success');
    } catch (e) {
      console.error('PedidosCadastroCard: falha ao recusar', e);
      showToast('⚠️ Não foi possível recusar agora. Tente de novo.', 'error');
    }
  }

  if (pedidos.length === 0) {
    return status === 'erro' ? <div className="cli-hint">⚠️ Não foi possível consultar os pedidos de cadastro agora.</div> : null;
  }

  return (
    <div className="card" style={{ marginBottom: 14 }}>
      <div className="routine-name" style={{ marginBottom: 8 }}>
        📨 Pedidos de cadastro ({pedidos.length})
      </div>
      {pedidos.map((p) => (
        <div key={p.email} className="routine-item" style={{ marginBottom: 10 }}>
          <div className="routine-name">{p.nome}</div>
          <div className="routine-meta">
            {p.email} · {idadeEm(p.dataNascimento) ?? '?'} anos{isMenor(p.dataNascimento) ? ' (menor — exige responsável)' : ''}
            {p.telefone ? ` · ${p.telefone}` : ''}
            {p.foco ? ` · ${p.foco}` : ''}
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
            <button className="btn btn-primary btn-sm" onClick={() => setLiberando(p)}>
              ✅ Liberar
            </button>
            <button className="btn btn-ghost btn-sm" onClick={() => void recusar(p)}>
              Recusar
            </button>
          </div>
        </div>
      ))}

      {liberando && (
        <AlunoFormModal
          aluno={undefined}
          prefill={{ nome: liberando.nome, email: liberando.email, foco: liberando.foco, dataNascimento: liberando.dataNascimento, telefone: liberando.telefone }}
          onSaved={() => void aprovar(liberando)}
          onClose={() => setLiberando(null)}
        />
      )}
    </div>
  );
}
