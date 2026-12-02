import { collection, db, doc, getDoc, getDocs, query, serverTimestamp, setDoc, updateDoc, deleteDoc, where } from './firebase';
import { getMyOwnerUUID } from './ownerRepository';
import { CODIGO_CONVITE_RE, gerarCodigoConvite } from '../utils/cadastroConvite';

/**
 * Cadastro por link. Coleções (ver firestore.rules):
 *  - convites/{codigo}              → { ownerUUID, ativo, personalNome, criadoEm }   (Personal cria/desativa)
 *  - solicitacoesCadastro/{email}   → pedido do aluno (status pendente|aprovada|recusada)
 * O pedido NÃO dá acesso: só vira cliente quando o Personal cria alunos/{email} (fluxo normal de cadastro).
 */

export type StatusPedido = 'pendente' | 'aprovada' | 'recusada';

export interface Convite {
  codigo: string;
  ownerUUID: string;
  ativo: boolean;
  personalNome: string;
}

export interface PedidoCadastro {
  email: string;
  nome: string;
  telefone?: string;
  dataNascimento: string;
  foco?: string;
  convite: string;
  ownerUUID: string;
  status: StatusPedido;
}

function conviteDe(codigo: string, d: Record<string, unknown> | undefined): Convite | null {
  if (!d || typeof d.ownerUUID !== 'string' || typeof d.ativo !== 'boolean') return null;
  return { codigo, ownerUUID: d.ownerUUID, ativo: d.ativo, personalNome: typeof d.personalNome === 'string' ? d.personalNome : '' };
}

export function pedidoDe(email: string, d: Record<string, unknown> | undefined): PedidoCadastro | null {
  if (!d || typeof d.nome !== 'string' || typeof d.dataNascimento !== 'string' || typeof d.convite !== 'string') return null;
  if (typeof d.ownerUUID !== 'string') return null;
  const status: StatusPedido = d.status === 'aprovada' || d.status === 'recusada' ? d.status : 'pendente';
  return {
    email,
    nome: d.nome,
    dataNascimento: d.dataNascimento,
    convite: d.convite,
    ownerUUID: d.ownerUUID,
    status,
    ...(typeof d.telefone === 'string' && d.telefone ? { telefone: d.telefone } : {}),
    ...(typeof d.foco === 'string' && d.foco ? { foco: d.foco } : {}),
  };
}

// ---------------- lado do ALUNO ----------------

/** Lê o convite pelo código (null se não existe/foi desativado/negado). */
export async function lerConviteAtivo(codigo: string): Promise<Convite | null> {
  if (!CODIGO_CONVITE_RE.test(codigo)) return null;
  try {
    const snap = await getDoc(doc(db, 'convites', codigo));
    const c = snap.exists() ? conviteDe(codigo, snap.data()) : null;
    return c && c.ativo ? c : null;
  } catch {
    return null;
  }
}

/** Pedido do próprio aluno (e-mail do login). Lança em falha de rede/permissão. */
export async function lerMeuPedido(email: string): Promise<PedidoCadastro | null> {
  const e = email.trim().toLowerCase();
  const snap = await getDoc(doc(db, 'solicitacoesCadastro', e));
  return snap.exists() ? pedidoDe(e, snap.data()) : null;
}

export interface DadosPedido {
  nome: string;
  telefone: string;
  dataNascimento: string;
  foco: string;
}

/** Cria o pedido (ou corrige, se ainda pendente). O ownerUUID vem do CONVITE, nunca do cliente. */
export async function enviarPedido(email: string, convite: Convite, d: DadosPedido, jaExiste: boolean): Promise<void> {
  const e = email.trim().toLowerCase();
  const campos = {
    nome: d.nome.trim(),
    dataNascimento: d.dataNascimento,
    ...(d.telefone.trim() ? { telefone: d.telefone.trim() } : {}),
    ...(d.foco.trim() ? { foco: d.foco.trim() } : {}),
  };
  const ref = doc(db, 'solicitacoesCadastro', e);
  if (jaExiste) {
    await setDoc(ref, { ...campos, convite: convite.codigo, ownerUUID: convite.ownerUUID, status: 'pendente', criadoEm: (await getDoc(ref)).data()?.criadoEm });
    return;
  }
  await setDoc(ref, { ...campos, convite: convite.codigo, ownerUUID: convite.ownerUUID, status: 'pendente', criadoEm: serverTimestamp() });
}

// ---------------- lado do PERSONAL ----------------

/** Convite ativo mais recente do Personal logado (null se não há). */
export async function obterConviteAtivo(): Promise<Convite | null> {
  const ownerUUID = await getMyOwnerUUID();
  const snap = await getDocs(query(collection(db, 'convites'), where('ownerUUID', '==', ownerUUID)));
  const ativos = snap.docs
    .map((d) => ({ c: conviteDe(d.id, d.data()), t: d.data().criadoEm?.toMillis?.() ?? 0 }))
    .filter((x): x is { c: Convite; t: number } => !!x.c && x.c.ativo)
    .sort((a, b) => b.t - a.t);
  return ativos[0]?.c ?? null;
}

/** Cria um convite novo e desativa os anteriores (um link ativo por vez). */
export async function gerarNovoConvite(personalNome: string): Promise<Convite> {
  const ownerUUID = await getMyOwnerUUID();
  const antigos = await getDocs(query(collection(db, 'convites'), where('ownerUUID', '==', ownerUUID)));
  const codigo = gerarCodigoConvite();
  await setDoc(doc(db, 'convites', codigo), { ownerUUID, ativo: true, personalNome: personalNome.slice(0, 60), criadoEm: serverTimestamp() });
  await Promise.all(antigos.docs.filter((d) => d.data().ativo === true).map((d) => updateDoc(d.ref, { ativo: false })));
  return { codigo, ownerUUID, ativo: true, personalNome: personalNome.slice(0, 60) };
}

export async function desativarConvite(codigo: string): Promise<void> {
  await updateDoc(doc(db, 'convites', codigo), { ativo: false });
}

/** Pedidos pendentes dos clientes DESTE Personal. */
export async function listarPedidosPendentes(): Promise<PedidoCadastro[]> {
  const ownerUUID = await getMyOwnerUUID();
  const snap = await getDocs(query(collection(db, 'solicitacoesCadastro'), where('ownerUUID', '==', ownerUUID)));
  return snap.docs
    .map((d) => pedidoDe(d.id, d.data()))
    .filter((p): p is PedidoCadastro => !!p && p.status === 'pendente')
    .sort((a, b) => a.nome.localeCompare(b.nome));
}

export async function decidirPedido(email: string, status: 'aprovada' | 'recusada'): Promise<void> {
  await updateDoc(doc(db, 'solicitacoesCadastro', email.trim().toLowerCase()), { status, decididoEm: serverTimestamp() });
}

export async function apagarPedido(email: string): Promise<void> {
  await deleteDoc(doc(db, 'solicitacoesCadastro', email.trim().toLowerCase()));
}

