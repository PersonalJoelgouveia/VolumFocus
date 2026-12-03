import { useEffect, useState } from 'react';
import { desativarConvite, gerarNovoConvite, obterConviteAtivo, type Convite } from '../../lib/cadastroLinkRepository';
import { linkWhatsApp, montarLinkConvite } from '../../utils/cadastroConvite';
import { useAuthStore } from '../../store/useAuthStore';
import { useUIStore } from '../../store/useUIStore';
import { useConfirmStore } from '../../store/useConfirmStore';
import { exigirOnline } from '../../lib/connectivity';
import './ClientesView.css';

function baseDoApp(): string {
  // BASE_URL é './' (vite base relativo): usar a URL atual, que já inclui a pasta do app (/VolumFocus/).
  return window.location.href;
}

/** Link de cadastro do Personal: o aluno abre, entra com Google, preenche os dados e aguarda a liberação. */
export function LinkCadastroModal({ onClose }: { onClose: () => void }) {
  const showToast = useUIStore((s) => s.showToast);
  const nomePersonal = useAuthStore((s) => s.user?.name ?? '');
  const [convite, setConvite] = useState<Convite | null | 'carregando' | 'erro'>('carregando');
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => {
    void obterConviteAtivo()
      .then(setConvite)
      .catch((e) => {
        console.error('LinkCadastroModal: falha ao ler o convite', e);
        setConvite('erro');
      });
  }, []);

  const link = convite && typeof convite === 'object' ? montarLinkConvite(baseDoApp(), convite.codigo) : '';

  async function gerar() {
    if (!exigirOnline('gerar o link de cadastro')) return;
    if (convite && typeof convite === 'object') {
      const ok = await useConfirmStore
        .getState()
        .ask('Gerar um link novo desativa o atual: quem ainda não usou o link antigo não conseguirá se cadastrar por ele. Continuar?', { confirmLabel: 'Gerar novo' });
      if (!ok) return;
    }
    setOcupado(true);
    try {
      setConvite(await gerarNovoConvite(nomePersonal.split(' ')[0] ?? ''));
    } catch (e) {
      console.error('LinkCadastroModal: falha ao gerar convite', e);
      showToast('⚠️ Não foi possível gerar o link. Confira a conexão e se as regras do Firebase foram publicadas.', 'error');
    }
    setOcupado(false);
  }

  async function desativar() {
    if (!convite || typeof convite !== 'object' || !exigirOnline('desativar o link')) return;
    setOcupado(true);
    try {
      await desativarConvite(convite.codigo);
      setConvite(null);
      showToast('Link desativado. Quem abrir o link antigo verá "link inválido".', 'success');
    } catch (e) {
      console.error('LinkCadastroModal: falha ao desativar', e);
      showToast('⚠️ Não foi possível desativar agora.', 'error');
    }
    setOcupado(false);
  }

  async function copiar() {
    try {
      await navigator.clipboard.writeText(link);
      showToast('🔗 Link copiado', 'success');
    } catch {
      showToast('Não foi possível copiar automaticamente — selecione o link e copie.', 'warning');
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="cli-form-panel" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>🔗 Link de cadastro</h2>
          <button className="modal-close" onClick={onClose} aria-label="Fechar">
            ×
          </button>
        </div>

        <p className="cli-hint">
          Envie este link ao aluno. Ele entra com a conta Google, preenche os dados e fica aguardando. O acesso só é liberado quando você aprovar
          o pedido em Clientes.
        </p>

        {convite === 'carregando' && <p className="cli-hint">Carregando…</p>}
        {convite === 'erro' && <p className="cli-hint">⚠️ Não foi possível consultar o link agora (conexão ou regras do Firebase não publicadas).</p>}

        {convite && typeof convite === 'object' && (
          <>
            <input readOnly value={link} onFocus={(e) => e.currentTarget.select()} style={{ width: '100%' }} />
            <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
              <button className="btn btn-primary" onClick={() => void copiar()}>
                Copiar link
              </button>
              <a
                className="btn btn-ghost"
                href={linkWhatsApp(`Oi! Faça seu cadastro no VolumFocus por aqui: ${link}`)}
                target="_blank"
                rel="noreferrer"
              >
                Enviar no WhatsApp
              </a>
            </div>
          </>
        )}

        <div style={{ display: 'flex', gap: 8, marginTop: 16, flexWrap: 'wrap' }}>
          <button className="btn btn-ghost" disabled={ocupado || convite === 'carregando'} onClick={() => void gerar()}>
            {convite && typeof convite === 'object' ? 'Gerar novo link' : 'Gerar link'}
          </button>
          {convite && typeof convite === 'object' && (
            <button className="btn btn-danger" disabled={ocupado} onClick={() => void desativar()}>
              Desativar link
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
