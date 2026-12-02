import { idadeEm } from '../lib/consentimento';

/** Utilitários PUROS do cadastro por link (convite do Personal → pedido do aluno). */

export const CODIGO_CONVITE_RE = /^[A-Za-z0-9]{24,40}$/;
const CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

/** Código aleatório de 28 caracteres (CSPRNG; sem Web Crypto, falha em vez de gerar algo previsível). */
export function gerarCodigoConvite(): string {
  const c = globalThis.crypto;
  if (!c || typeof c.getRandomValues !== 'function') throw new Error('Web Crypto indisponível — não é seguro gerar o convite');
  const bytes = new Uint8Array(28);
  let out = '';
  // 256 não é múltiplo de 62: descarta valores ≥ 248 para não enviesar os caracteres.
  while (out.length < 28) {
    c.getRandomValues(bytes);
    for (const b of bytes) {
      if (b < 248 && out.length < 28) out += CHARS[b % 62];
    }
  }
  return out;
}

/** Lê `?convite=CODIGO` de uma query string; null se ausente ou malformado. */
export function extrairCodigoConvite(search: string): string | null {
  const v = new URLSearchParams(search).get('convite');
  return v && CODIGO_CONVITE_RE.test(v) ? v : null;
}

/** Link público do convite. `base` = origem + caminho do app (ex.: https://x.github.io/VolumFocus/). */
export function montarLinkConvite(base: string, codigo: string): string {
  const semQuery = base.split(/[?#]/)[0];
  return `${semQuery}?convite=${encodeURIComponent(codigo)}`;
}

export interface PedidoCadastroForm {
  nome: string;
  telefone: string;
  dataNascimento: string;
  foco: string;
}

/** Mensagem de erro do formulário do aluno (null = ok). Espelha as Rules (nome 2–120, data válida). */
export function validarPedidoCadastro(f: PedidoCadastroForm, hoje: Date = new Date()): string | null {
  const nome = f.nome.trim();
  if (nome.length < 2) return 'Informe seu nome completo.';
  if (nome.length > 120) return 'Nome muito longo.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.dataNascimento) || idadeEm(f.dataNascimento, hoje) === null) {
    return 'Informe uma data de nascimento válida.';
  }
  if ((idadeEm(f.dataNascimento, hoje) ?? 0) > 110) return 'Confira a data de nascimento.';
  if (f.telefone.trim().length > 30) return 'WhatsApp muito longo.';
  if (f.foco.trim().length > 200) return 'Objetivo muito longo (máx. 200 caracteres).';
  return null;
}

/** Link `wa.me` para o Personal mandar o convite pelo WhatsApp. */
export function linkWhatsApp(texto: string): string {
  return `https://wa.me/?text=${encodeURIComponent(texto)}`;
}
