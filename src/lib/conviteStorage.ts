import { extrairCodigoConvite, CODIGO_CONVITE_RE } from '../utils/cadastroConvite';

const CHAVE = 'vf_convite_cadastro';

/** O código do convite NÃO é segredo de conta (só permite enviar um pedido que o Personal ainda libera). */
export function lerConviteGuardado(): string | null {
  try {
    const v = localStorage.getItem(CHAVE);
    return v && CODIGO_CONVITE_RE.test(v) ? v : null;
  } catch {
    return null;
  }
}

export function guardarConvite(codigo: string): void {
  try {
    localStorage.setItem(CHAVE, codigo);
  } catch {
    /* sem storage: o link ainda funciona nesta carga da página */
  }
}

export function limparConviteGuardado(): void {
  try {
    localStorage.removeItem(CHAVE);
  } catch {
    /* ignore */
  }
}

/** Lê ?convite= da URL, guarda e remove o parâmetro (o login por popup não perde o código). */
export function capturarConviteDaUrl(): string | null {
  if (typeof window === 'undefined') return null;
  const codigo = extrairCodigoConvite(window.location.search);
  if (!codigo) return lerConviteGuardado();
  guardarConvite(codigo);
  try {
    const url = new URL(window.location.href);
    url.searchParams.delete('convite');
    window.history.replaceState(null, '', url.pathname + (url.search || '') + url.hash);
  } catch {
    /* ignore */
  }
  return codigo;
}
