import { describe, expect, it, vi } from 'vitest';
vi.mock('../../lib/firebase', () => ({ auth: {}, db: {} }));
import { extrairCodigoConvite, gerarCodigoConvite, linkWhatsApp, montarLinkConvite, validarPedidoCadastro, CODIGO_CONVITE_RE } from '../cadastroConvite';
import { pedidoDe } from '../../lib/cadastroLinkRepository';
import { decidirTelaDeCadastro } from '../../store/useAuthStore';

const COD = 'AbCdEfGhIjKlMnOpQrStUvWxYz12';

describe('código e link do convite', () => {
  it('gera códigos válidos, longos e diferentes', () => {
    const a = gerarCodigoConvite();
    const b = gerarCodigoConvite();
    expect(a).toMatch(CODIGO_CONVITE_RE);
    expect(a).not.toBe(b);
  });
  it('monta o link sem duplicar query/hash e extrai de volta', () => {
    const link = montarLinkConvite('https://x.github.io/VolumFocus/?velho=1#h', COD);
    expect(link).toBe(`https://x.github.io/VolumFocus/?convite=${COD}`);
    expect(extrairCodigoConvite(new URL(link).search)).toBe(COD);
  });
  it('rejeita código malformado/curto/com símbolo', () => {
    expect(extrairCodigoConvite('?convite=abc')).toBeNull();
    expect(extrairCodigoConvite(`?convite=${COD}!`)).toBeNull();
    expect(extrairCodigoConvite('')).toBeNull();
  });
  it('link do WhatsApp codifica o texto', () => {
    expect(linkWhatsApp('oi a&b')).toBe('https://wa.me/?text=oi%20a%26b');
  });
});

describe('validarPedidoCadastro', () => {
  const ok = { nome: 'Maria Silva', telefone: '', dataNascimento: '2000-05-10', foco: '' };
  const hoje = new Date(2026, 11, 2);
  it('aceita dados válidos', () => expect(validarPedidoCadastro(ok, hoje)).toBeNull());
  it('exige nome, nascimento real e limites', () => {
    expect(validarPedidoCadastro({ ...ok, nome: 'A' }, hoje)).toMatch(/nome/i);
    expect(validarPedidoCadastro({ ...ok, dataNascimento: '' }, hoje)).toMatch(/nascimento/i);
    expect(validarPedidoCadastro({ ...ok, dataNascimento: '2030-01-01' }, hoje)).toMatch(/nascimento/i);
    expect(validarPedidoCadastro({ ...ok, dataNascimento: '1900-01-01' }, hoje)).toMatch(/nascimento/i);
    expect(validarPedidoCadastro({ ...ok, foco: 'x'.repeat(201) }, hoje)).toMatch(/Objetivo/);
  });
});

describe('pedidoDe e tela de cadastro', () => {
  it('lê o pedido e ignora docs malformados', () => {
    const p = pedidoDe('a@x.com', { nome: 'Ana', dataNascimento: '2000-01-01', convite: COD, ownerUUID: 'u', status: 'recusada', telefone: '1' });
    expect(p).toMatchObject({ email: 'a@x.com', status: 'recusada', telefone: '1' });
    expect(pedidoDe('a@x.com', { nome: 'Ana' })).toBeNull();
    expect(pedidoDe('a@x.com', { nome: 'Ana', dataNascimento: 'x', convite: COD, ownerUUID: 'u', status: 'qualquer' })?.status).toBe('pendente');
  });
  it('decide qual tela mostrar', () => {
    expect(decidirTelaDeCadastro(null, null)).toBeNull();
    expect(decidirTelaDeCadastro(null, COD)).toBe('cadastro-convite');
    expect(decidirTelaDeCadastro({ status: 'pendente' }, COD)).toBe('cadastro-pendente');
    expect(decidirTelaDeCadastro({ status: 'aprovada' }, null)).toBe('cadastro-pendente');
    expect(decidirTelaDeCadastro({ status: 'recusada' }, COD)).toBe('cadastro-recusado');
  });
});
