import { useState } from 'react';
import { recuperarAlunosPorEmail, sincronizarAlunosComNuvem, type ResultadoRecuperacao } from '../../lib/alunosNuvem';
import './ClientesView.css';

const MSG: Record<ResultadoRecuperacao['status'], string> = {
  importado: '✅ Recuperado',
  'ja-existe': 'ℹ️ Já está na sua lista',
  inacessivel: '⚠️ Não encontrado na nuvem (ou pertence a outro Personal)',
  'sem-cadastro': '⚠️ Existe na nuvem, mas sem cadastro salvo — use "+ Novo Aluno" com o mesmo e-mail',
  invalido: '⚠️ E-mail inválido',
};

/** Recuperação de clientes a partir da nuvem: busca geral + busca por e-mail (cadastros antigos). */
export function RecuperarClientesModal({ onClose }: { onClose: () => void }) {
  const [buscando, setBuscando] = useState(false);
  const [resumo, setResumo] = useState<string | null>(null);
  const [emails, setEmails] = useState('');
  const [resultados, setResultados] = useState<ResultadoRecuperacao[] | null>(null);

  async function buscarTudo() {
    setBuscando(true);
    const r = await sincronizarAlunosComNuvem();
    setBuscando(false);
    setResumo(
      r.erro
        ? '⚠️ Não foi possível consultar a nuvem agora (sem conexão ou permissão). Tente de novo.'
        : `☁️ ${r.naNuvem} cliente(s) seu(s) na nuvem · ${r.restaurados} restaurado(s) agora neste aparelho.`
    );
  }

  async function buscarEmails() {
    setBuscando(true);
    setResultados(await recuperarAlunosPorEmail(emails.split(/[\s,;]+/)));
    setBuscando(false);
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="cli-form-panel" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>☁️ Recuperar clientes</h2>
          <button className="modal-close" onClick={onClose} aria-label="Fechar">
            ×
          </button>
        </div>

        <p className="cli-hint">1) Busca todos os clientes que a nuvem tem registrados para você.</p>
        <button className="btn btn-primary btn-full" disabled={buscando} onClick={() => void buscarTudo()}>
          {buscando ? 'Buscando…' : 'Buscar clientes na nuvem'}
        </button>
        {resumo && <p className="cli-hint">{resumo}</p>}

        <p className="cli-hint" style={{ marginTop: 16 }}>
          2) Faltou algum? Informe o e-mail (login) dele — vários, separados por vírgula ou linha.
        </p>
        <textarea
          rows={4}
          placeholder={'aluno1@gmail.com\naluno2@gmail.com'}
          value={emails}
          onChange={(e) => setEmails(e.target.value)}
          style={{ width: '100%' }}
        />
        <button className="btn btn-ghost btn-full" disabled={buscando || !emails.trim()} onClick={() => void buscarEmails()}>
          Recuperar por e-mail
        </button>
        {resultados && (
          <ul className="cli-hint" style={{ paddingLeft: 18 }}>
            {resultados.map((r) => (
              <li key={r.email}>
                {r.email}: {MSG[r.status]}
                {r.status === 'importado' && ` — ${r.nome}${r.naNuvem ? '' : ' (só neste aparelho: falha ao gravar na nuvem)'}`}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
