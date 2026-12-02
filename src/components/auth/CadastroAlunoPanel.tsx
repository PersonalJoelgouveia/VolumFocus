import { useEffect, useState } from 'react';
import { enviarPedido, lerConviteAtivo, type Convite, type PedidoCadastro } from '../../lib/cadastroLinkRepository';
import { lerConviteGuardado, limparConviteGuardado } from '../../lib/conviteStorage';
import { validarPedidoCadastro } from '../../utils/cadastroConvite';
import { isMenor } from '../../lib/consentimento';

interface Props {
  email: string;
  nomeGoogle: string;
  busy: boolean;
  onSwitchAccount: () => void;
}

/** Autocadastro: o aluno (logado com Google) preenche o pedido; o acesso só vem depois da liberação do Personal. */
export function CadastroAlunoPanel({ email, nomeGoogle, busy, onSwitchAccount }: Props) {
  const [convite, setConvite] = useState<Convite | null | 'carregando'>('carregando');
  const [nome, setNome] = useState(nomeGoogle);
  const [telefone, setTelefone] = useState('');
  const [dataNascimento, setDataNascimento] = useState('');
  const [foco, setFoco] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    const codigo = lerConviteGuardado();
    if (!codigo) {
      setConvite(null);
      return;
    }
    void lerConviteAtivo(codigo).then(setConvite);
  }, []);

  async function enviar() {
    if (convite === null || convite === 'carregando') return;
    const msg = validarPedidoCadastro({ nome, telefone, dataNascimento, foco });
    if (msg) {
      setErro(msg);
      return;
    }
    setErro(null);
    setEnviando(true);
    try {
      await enviarPedido(email, convite, { nome, telefone, dataNascimento, foco }, false);
      limparConviteGuardado();
      window.location.reload(); // reavalia o acesso: agora aparece "Aguardando liberação"
    } catch (e) {
      console.error('CadastroAlunoPanel: falha ao enviar o pedido', e);
      setErro('Não foi possível enviar agora. Confira a conexão e tente de novo (se já enviou um pedido, toque em "Verificar de novo").');
      setEnviando(false);
    }
  }

  if (convite === 'carregando') {
    return (
      <div className="vf-gate-state">
        <div className="vf-gate-spinner" />
        <p>Verificando o convite…</p>
      </div>
    );
  }

  if (convite === null) {
    return (
      <div className="vf-gate-state">
        <h2>Link inválido</h2>
        <p>Conectado como {email}</p>
        <p>Este link de cadastro não existe ou foi desativado. Peça um novo link ao seu Personal Trainer.</p>
        <button className="btn btn-primary" disabled={busy} onClick={() => window.location.reload()}>
          Tentar de novo
        </button>
        <button className="btn btn-ghost" disabled={busy} onClick={onSwitchAccount}>
          Tentar com outra conta
        </button>
      </div>
    );
  }

  const menor = isMenor(dataNascimento);
  return (
    <div className="vf-gate-state">
      <h2>Criar meu cadastro</h2>
      <p>
        Conectado como <strong>{email}</strong>
        {convite.personalNome ? ` · Convite de ${convite.personalNome}` : ''}
      </p>
      <label className="vf-gate-field">
        <span>Nome completo</span>
        <input value={nome} onChange={(e) => setNome(e.target.value)} maxLength={120} autoComplete="name" />
      </label>
      <label className="vf-gate-field">
        <span>Data de nascimento</span>
        <input type="date" value={dataNascimento} onChange={(e) => setDataNascimento(e.target.value)} />
      </label>
      <label className="vf-gate-field">
        <span>WhatsApp (opcional)</span>
        <input value={telefone} onChange={(e) => setTelefone(e.target.value)} maxLength={30} inputMode="tel" placeholder="(00) 00000-0000" />
      </label>
      <label className="vf-gate-field">
        <span>Objetivo (opcional)</span>
        <input value={foco} onChange={(e) => setFoco(e.target.value)} maxLength={200} placeholder="Ex: Hipertrofia, emagrecimento…" />
      </label>
      {menor && (
        <p className="vf-gate-info">
          Você é menor de 18 anos: seu Personal vai pedir o e-mail de um responsável legal, que precisa autorizar o seu acesso.
        </p>
      )}
      {erro && (
        <p className="vf-gate-error" role="alert">
          {erro}
        </p>
      )}
      <button className="btn btn-primary" disabled={busy || enviando} onClick={() => void enviar()}>
        {enviando ? 'Enviando…' : 'Enviar cadastro'}
      </button>
      <button className="btn btn-ghost" disabled={busy || enviando} onClick={onSwitchAccount}>
        Tentar com outra conta
      </button>
      <p className="vf-gate-info">Seu acesso ao app só é liberado depois que o Personal aprovar o cadastro.</p>
    </div>
  );
}

export function PedidoPendentePanel({ pedido, email, busy, onSwitchAccount }: { pedido: PedidoCadastro | null; email: string; busy: boolean; onSwitchAccount: () => void }) {
  return (
    <div className="vf-gate-state">
      <h2>Aguardando liberação</h2>
      <p>Conectado como {email}</p>
      <p>
        {pedido?.nome ? `${pedido.nome.split(' ')[0]}, seu` : 'Seu'} cadastro foi enviado. Assim que o seu Personal Trainer liberar o acesso, você poderá entrar e ver seus
        treinos. Depois, toque em "Verificar de novo".
      </p>
      <button className="btn btn-primary" disabled={busy} onClick={() => window.location.reload()}>
        Verificar de novo
      </button>
      <button className="btn btn-ghost" disabled={busy} onClick={onSwitchAccount}>
        Tentar com outra conta
      </button>
    </div>
  );
}

export function PedidoRecusadoPanel({ email, busy, onSwitchAccount }: { email: string; busy: boolean; onSwitchAccount: () => void }) {
  return (
    <div className="vf-gate-state">
      <h2>Cadastro não aprovado</h2>
      <p>Conectado como {email}</p>
      <p>Seu Personal Trainer não liberou este cadastro. Fale com ele para entender o motivo ou pedir um novo link.</p>
      <button className="btn btn-ghost" disabled={busy} onClick={onSwitchAccount}>
        Tentar com outra conta
      </button>
    </div>
  );
}
