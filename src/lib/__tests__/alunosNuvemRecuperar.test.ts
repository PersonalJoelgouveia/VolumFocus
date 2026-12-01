import { beforeEach, describe, expect, it, vi } from 'vitest';

const getDoc = vi.fn();
vi.mock('../firebase', () => ({ db: {}, collection: vi.fn(), doc: vi.fn((_d, _c, id) => id), getDoc: (...a: unknown[]) => getDoc(...a), getDocs: vi.fn(), query: vi.fn(), where: vi.fn() }));
vi.mock('../ownerRepository', () => ({ getMyOwnerUUID: vi.fn() }));
const syncPerfil = vi.fn(async () => true);
vi.mock('../alunoRepository', () => ({ syncAlunoPerfilToCloud: (...a: unknown[]) => syncPerfil(...(a as [])) }));

import { recuperarAlunosPorEmail } from '../alunosNuvem';
import { useAlunoStore } from '../../store/useAlunoStore';

const perfil = { id: 'aluno-7', nome: 'Carla', email: 'carla@x.com', status: 'ativo', foco: 'Geral', rotina: [] };

beforeEach(() => {
  useAlunoStore.setState({ alunos: [] });
  getDoc.mockReset();
  syncPerfil.mockClear();
});

describe('recuperarAlunosPorEmail', () => {
  it('importa o cadastro, regrava na nuvem e não duplica na segunda vez', async () => {
    getDoc.mockResolvedValue({ exists: () => true, data: () => ({ perfilAluno: perfil, removidoEm: '2026-11-30' }) });
    const r1 = await recuperarAlunosPorEmail([' Carla@X.com ', 'carla@x.com']);
    expect(r1).toEqual([{ email: 'carla@x.com', status: 'importado', nome: 'Carla', naNuvem: true }]);
    expect(useAlunoStore.getState().alunos).toHaveLength(1);
    expect(syncPerfil).toHaveBeenCalledTimes(1);
    const r2 = await recuperarAlunosPorEmail(['carla@x.com']);
    expect(r2[0].status).toBe('ja-existe');
    expect(useAlunoStore.getState().alunos).toHaveLength(1);
  });
  it('classifica inválido, negado e sem cadastro sem alterar a lista', async () => {
    getDoc.mockRejectedValueOnce(new Error('permission-denied')).mockResolvedValueOnce({ exists: () => true, data: () => ({ rotina: [] }) });
    const r = await recuperarAlunosPorEmail(['xx', 'a@x.com', 'b@x.com']);
    expect(r.map((x) => x.status)).toEqual(['invalido', 'inacessivel', 'sem-cadastro']);
    expect(useAlunoStore.getState().alunos).toHaveLength(0);
  });
});
