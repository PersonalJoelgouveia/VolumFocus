import { describe, expect, it, vi } from 'vitest';

vi.mock('../firebase', () => ({ db: {}, collection: vi.fn(), doc: vi.fn(), getDoc: vi.fn(), getDocs: vi.fn(), query: vi.fn(), where: vi.fn() }));
vi.mock('../ownerRepository', () => ({ getMyOwnerUUID: vi.fn() }));
vi.mock('../alunoRepository', () => ({ syncAlunoPerfilToCloud: vi.fn() }));

import { alunoDeDoc, alunosFaltantes } from '../alunosNuvem';
import type { Aluno } from '../../types/aluno';

const perfil = { id: 'aluno-1', nome: 'Maira', email: 'Maira@X.com', status: 'ativo', foco: 'Hipertrofia', rotina: [] };

describe('alunoDeDoc', () => {
  it('converte o perfil, normaliza o e-mail e prefere a rotina publicada', () => {
    const rotina = [{ tipo: 'Peito', exercicios: [] }];
    const r = alunoDeDoc('maira@x.com', { perfilAluno: perfil, rotina });
    expect(r?.aluno.email).toBe('maira@x.com');
    expect(r?.aluno.id).toBe('aluno-1');
    expect(r?.aluno.rotina).toBe(rotina);
    expect(r?.removido).toBe(false);
  });
  it('ignora doc sem cadastro e marca removidos', () => {
    expect(alunoDeDoc('a@x.com', { rotina: [] })).toBeNull();
    expect(alunoDeDoc('a@x.com', { perfilAluno: { ...perfil, nome: '' } })).toBeNull();
    expect(alunoDeDoc('maira@x.com', { perfilAluno: perfil, removidoEm: '2026-11-30' })?.removido).toBe(true);
  });
});

describe('alunosFaltantes', () => {
  const local = { id: 'aluno-9', nome: 'Local', email: 'LOCAL@x.com', status: 'ativo', foco: '', rotina: [] } as Aluno;
  it('só traz quem falta, sem tocar nos locais e sem trazer removidos', () => {
    const rem = [
      alunoDeDoc('local@x.com', { perfilAluno: { ...perfil, id: 'z', nome: 'Outro', email: 'local@x.com' } })!,
      alunoDeDoc('maira@x.com', { perfilAluno: perfil })!,
      alunoDeDoc('rem@x.com', { perfilAluno: { ...perfil, email: 'rem@x.com' }, removidoEm: 'x' })!,
    ];
    const out = alunosFaltantes([local], rem);
    expect(out.map((a) => a.email)).toEqual(['maira@x.com']);
  });
  it('gera novo id se o id restaurado já existir localmente', () => {
    const out = alunosFaltantes([{ ...local, id: 'aluno-1' }], [alunoDeDoc('maira@x.com', { perfilAluno: perfil })!]);
    expect(out[0].id).not.toBe('aluno-1');
  });
});
