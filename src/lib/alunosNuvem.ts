import { collection, db, doc, getDoc, getDocs, query, where } from './firebase';
import { getMyOwnerUUID } from './ownerRepository';
import { syncAlunoPerfilToCloud } from './alunoRepository';
import { useAlunoStore } from '../store/useAlunoStore';
import { useUIStore } from '../store/useUIStore';
import { criarRotinaVazia } from '../types/aluno';
import type { Aluno, AlunoRotina, ResponsavelAluno } from '../types/aluno';

/**
 * Lista de clientes na nuvem. O cadastro (`alunos/{email}.perfilAluno`) já é gravado ao salvar o
 * cliente; aqui ele é LIDO de volta para um aparelho novo / dados do navegador apagados.
 * Regras de segurança: só adiciona o que falta (nunca sobrescreve nem apaga dado local) e só
 * traz clientes DONOS do Personal logado (a Rule exige where ownerUUID == o dele).
 */

export interface AlunoRemoto {
  aluno: Aluno;
  removido: boolean;
}

/** Converte o documento `alunos/{email}` em Aluno local. null se não houver cadastro utilizável. */
export function alunoDeDoc(email: string, data: Record<string, unknown>): AlunoRemoto | null {
  const perfil = data.perfilAluno as Record<string, unknown> | undefined;
  if (!perfil || typeof perfil !== 'object') return null;
  const mail = (typeof perfil.email === 'string' && perfil.email ? perfil.email : email).trim().toLowerCase();
  if (!mail.includes('@') || typeof perfil.nome !== 'string' || !perfil.nome) return null;
  const rotinaTop = Array.isArray(data.rotina) ? (data.rotina as AlunoRotina) : null;
  const rotinaPerfil = Array.isArray(perfil.rotina) ? (perfil.rotina as AlunoRotina) : null;
  const aluno: Aluno = {
    ...(perfil as unknown as Aluno),
    id: typeof perfil.id === 'string' && perfil.id ? perfil.id : `aluno-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    email: mail,
    status: perfil.status === 'inativo' ? 'inativo' : 'ativo',
    foco: typeof perfil.foco === 'string' ? perfil.foco : '',
    // A rotina publicada por último vale mais que a cópia do cadastro.
    rotina: rotinaTop ?? rotinaPerfil ?? criarRotinaVazia(),
  };
  return { aluno, removido: typeof data.removidoEm === 'string' && data.removidoEm.length > 0 };
}

/** Quem falta localmente (por e-mail, sem diferenciar maiúsculas) e não foi removido. Nunca altera os locais. */
export function alunosFaltantes(locais: readonly Aluno[], remotos: readonly AlunoRemoto[]): Aluno[] {
  const tem = new Set(locais.map((a) => a.email.trim().toLowerCase()));
  const ids = new Set(locais.map((a) => a.id));
  const out: Aluno[] = [];
  for (const r of remotos) {
    if (r.removido || tem.has(r.aluno.email)) continue;
    tem.add(r.aluno.email);
    out.push(ids.has(r.aluno.id) ? { ...r.aluno, id: `aluno-${Date.now()}-${Math.random().toString(36).slice(2, 8)}` } : r.aluno);
  }
  return out;
}

async function lerResponsavel(email: string): Promise<ResponsavelAluno | undefined> {
  try {
    const snap = await getDoc(doc(db, 'responsaveis', email));
    if (!snap.exists()) return undefined;
    const d = snap.data();
    if (!d.responsavelEmail || !d.responsavelNome) return undefined;
    return { nome: String(d.responsavelNome), email: String(d.responsavelEmail), parentesco: String(d.parentesco ?? '') };
  } catch {
    return undefined; // sem o vínculo local o cadastro volta mesmo assim; reabra o aluno para reinformar
  }
}

export interface ResumoSyncAlunos {
  /** Clientes encontrados na nuvem para este Personal (inclui os removidos). */
  naNuvem: number;
  restaurados: number;
  /** true se a consulta falhou (sem rede, Rules não publicadas, etc.). */
  erro: boolean;
}

let emAndamento: Promise<ResumoSyncAlunos> | null = null;

/**
 * Restaura os clientes do Personal logado a partir da nuvem e envia à nuvem os locais que ainda não
 * estão lá (para aparecerem em outros aparelhos). Retorna o resumo da operação.
 */
export function sincronizarAlunosComNuvem(): Promise<ResumoSyncAlunos> {
  if (emAndamento) return emAndamento;
  emAndamento = (async () => {
    try {
      const ownerUUID = await getMyOwnerUUID();
      const snap = await getDocs(query(collection(db, 'alunos'), where('ownerUUID', '==', ownerUUID)));
      const remotos = snap.docs.map((d) => alunoDeDoc(d.id, d.data())).filter((x): x is AlunoRemoto => x !== null);

      const faltantes = alunosFaltantes(useAlunoStore.getState().alunos, remotos);
      const completos = await Promise.all(
        faltantes.map(async (a) => {
          const r = await lerResponsavel(a.email);
          return r ? { ...a, responsavel: r } : a;
        })
      );
      if (completos.length) {
        // Reconfere no momento de gravar: o Personal pode ter cadastrado alguém durante a leitura.
        useAlunoStore.setState((s) => ({ alunos: [...s.alunos, ...alunosFaltantes(s.alunos, completos.map((aluno) => ({ aluno, removido: false })))] }));
        useUIStore.getState().showToast(`☁️ ${completos.length} cliente(s) restaurado(s) da nuvem`, 'success');
      }

      // Locais que não estão na nuvem (cadastrados antes do sync, ou falha de gravação): sobe agora.
      const naNuvem = new Set(remotos.map((r) => r.aluno.email));
      for (const a of useAlunoStore.getState().alunos) {
        if (!naNuvem.has(a.email.trim().toLowerCase())) await syncAlunoPerfilToCloud(a);
      }
      return { naNuvem: remotos.length, restaurados: completos.length, erro: false };
    } catch (e) {
      console.error('alunosNuvem: falha ao sincronizar clientes com a nuvem', e);
      return { naNuvem: 0, restaurados: 0, erro: true };
    } finally {
      emAndamento = null;
    }
  })();
  return emAndamento;
}

export type ResultadoRecuperacao =
  | { email: string; status: 'importado'; nome: string; naNuvem: boolean }
  | { email: string; status: 'ja-existe' | 'inacessivel' | 'sem-cadastro' | 'invalido' };

/**
 * Recupera clientes pelo e-mail quando a listagem automática não os trouxe (ex.: cadastros antigos,
 * criados antes de existir o vínculo com o Personal). Só lê o doc `alunos/{email}` (as Rules deixam o
 * Personal ler os DELE e os antigos sem dono), traz o cadastro e o regrava com o vínculo atual — o que
 * também faz o cliente aparecer na listagem dos outros aparelhos.
 */
export async function recuperarAlunosPorEmail(emails: readonly string[]): Promise<ResultadoRecuperacao[]> {
  const unicos = [...new Set(emails.map((e) => e.trim().toLowerCase()).filter(Boolean))];
  const out: ResultadoRecuperacao[] = [];
  for (const email of unicos) {
    if (!/^\S+@\S+\.\S+$/.test(email)) {
      out.push({ email, status: 'invalido' });
      continue;
    }
    if (useAlunoStore.getState().alunos.some((a) => a.email.trim().toLowerCase() === email)) {
      out.push({ email, status: 'ja-existe' });
      continue;
    }
    let data: Record<string, unknown> | null = null;
    try {
      const snap = await getDoc(doc(db, 'alunos', email));
      // Inexistente ou de outro Personal: as Rules respondem "negado" nos dois casos.
      data = snap.exists() ? snap.data() : null;
    } catch {
      out.push({ email, status: 'inacessivel' });
      continue;
    }
    const remoto = data ? alunoDeDoc(email, data) : null;
    if (!remoto) {
      out.push({ email, status: 'sem-cadastro' });
      continue;
    }
    const resp = await lerResponsavel(remoto.aluno.email);
    const [novo] = alunosFaltantes(useAlunoStore.getState().alunos, [{ aluno: resp ? { ...remoto.aluno, responsavel: resp } : remoto.aluno, removido: false }]);
    if (!novo) {
      out.push({ email, status: 'ja-existe' });
      continue;
    }
    useAlunoStore.setState((s) => ({ alunos: [...s.alunos, novo] }));
    const naNuvem = await syncAlunoPerfilToCloud(novo);
    out.push({ email, status: 'importado', nome: novo.nome, naNuvem });
  }
  return out;
}
