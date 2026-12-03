import { create } from 'zustand';
import type { User as FirebaseUser } from 'firebase/auth';
import { auth, db, doc, getDoc, onAuthStateChanged, signInWithGoogle, signOutUser } from '../lib/firebase';
import { useUIStore } from './useUIStore';
import { usePedidosCadastroStore } from './usePedidosCadastroStore';
import { useNotificationStore } from './useNotificationStore';
import { useSyncStore } from './useSyncStore';
import { useConfirmStore } from './useConfirmStore';
import { garantirDonoLocal, limparMemoriaSensivel, wipeLocalData } from '../lib/localDataLifecycle';
import { flushSensivel } from '../lib/guardedStorage';
import { isOnline } from '../lib/connectivity';
import { reconciliarLegadoSensivel } from '../lib/migracaoSensivel';
import { ensureOwnerUUID } from '../lib/ownerRepository';
import { reivindicarAlunosLegados } from '../lib/alunosOwnership';
import { sincronizarAlunosComNuvem } from '../lib/alunosNuvem';
import { useAlunoStore } from './useAlunoStore';
import { setLocalAuthUid, setLocalOwnerUUID } from '../lib/localOwner';
import { mapAuthError, type AuthNoticeKind } from '../lib/authErrors';
import { decideAccess } from '../lib/accessPolicy';
import { lerMeuPedido, type PedidoCadastro } from '../lib/cadastroLinkRepository';
import { capturarConviteDaUrl, lerConviteGuardado } from '../lib/conviteStorage';
import { avaliarSituacaoDoMenor, buscarVinculosDoResponsavel } from '../lib/consentimentoRepository';

/** Sucessor de PT_EMAILS (index.html ~4247) — únicos e-mails com permissão
 *  de Personal Trainer. Alunos autenticam com qualquer conta Google já
 *  cadastrada (checada via Firestore em _checkAccess). */
export const PT_EMAILS = ['joelgouveia16@gmail.com', 'personaljoelgouveia@gmail.com'];

/** Qual tela de autocadastro mostrar para uma conta sem acesso (null = "acesso não autorizado"). */
/** Tempo máximo esperando a janela de login do Google antes de liberar o botão. */
export const LOGIN_TIMEOUT_MS = 60_000;

export function decidirTelaDeCadastro(
  pedido: { status: string } | null,
  conviteGuardado: string | null
): 'cadastro-convite' | 'cadastro-pendente' | 'cadastro-recusado' | null {
  if (pedido) return pedido.status === 'recusada' ? 'cadastro-recusado' : 'cadastro-pendente';
  return conviteGuardado ? 'cadastro-convite' : null;
}

export interface AuthUser {
  email: string;
  name: string;
  picture: string | null;
}

/** 'guardian-pending': aluno MENOR aguardando a autorização do responsável legal.
 *  'responsavel': conta de responsável legal — vê só o painel de autorização, nunca o app. */
export type GateStatus =
  | 'loading'
  | 'login'
  | 'denied'
  | 'guardian-pending'
  | 'responsavel'
  | 'cadastro-convite'
  | 'cadastro-pendente'
  | 'cadastro-recusado'
  | 'granted';

/**
 * Sucessor direto da distinção "Não logado / Personal / Aluno" usada em
 * ptSetModeFromEmail (index.html ~4261) — deriva sempre do e-mail
 * confirmado pelo Firebase Auth, nunca de um estado próprio/paralelo.
 * 'aluno' só é atingido com `status === 'granted'` (documento
 * `alunos/{email}` confirmado no Firestore); um Google logado mas não
 * cadastrado nem PT fica em 'nao-logado' aqui (equivalente a `status
 * === 'denied'` — ainda sem papel liberado no app).
 */
export type UserRole = 'nao-logado' | 'personal' | 'aluno';

interface AuthState {
  status: GateStatus;
  role: UserRole;
  user: AuthUser | null;
  /** ownerUUID estável da conta (vínculo Auth UID → ownerUUID no Firestore).
   *  Só para organizar dados no frontend — NÃO é confiável para autorização
   *  (quem autoriza são as Security Rules via request.auth.uid). */
  ownerUUID: string | null;
  ownerUUIDStatus: 'idle' | 'loading' | 'ready' | 'error';
  /** true enquanto um popup de login/logout está em andamento (evita duplo clique). */
  busy: boolean;
  /** Mensagem de erro pontual da última tentativa de login/verificação, para exibir no gate. */
  errorMessage: string | null;
  /** 'info' (ex.: login cancelado) ou 'error' — define a cor do aviso no gate. */
  errorKind: AuthNoticeKind;
  /** Fotos/vídeos liberados: adulto/Personal sempre; menor só com a autorização opcional de uso de imagem. */
  usoImagemOk: boolean;
  /** Aluno ainda menor de 18 (as Rules dispensam o aceite individual: vale a autorização do responsável). */
  menorDeIdade: boolean;
  /** Pedido de cadastro por link do aluno ainda não liberado (telas de cadastro/aguardando). */
  pedido: PedidoCadastro | null;

  /** Registra o listener onAuthStateChanged uma única vez — sucessor de vfGate.start()
   *  + vfAuth.init(). Chamado uma vez no topo do App. */
  init: () => void;
  /** Sucessor de vfAuth._requestSignIn('login') / vfGate.login(). */
  login: () => Promise<void>;
  /** Sucessor de vfAuth.logout(). */
  logout: () => Promise<void>;
  /** Sucessor de vfGate.tryAnotherAccount(): desloga e volta para a tela de login. */
  tryAnotherAccount: () => Promise<void>;
}

let listenerAttached = false;
/** Sucessor em memória de LS_PENDING_ACTION (index.html ~7282, ~7309-7349):
 *  marcado por login() antes de abrir o popup, lido dentro do
 *  onAuthStateChanged assim que o acesso é confirmado — só então dispara
 *  o push-ou-pull. Garante que a sincronização só roda após um login
 *  explícito (nunca numa reconexão silenciosa de sessão já existente). */
let pendingSyncOnGrant = false;

/** Uma resolução por vez por uid (onAuthStateChanged pode disparar em sequência). */
const ownerInFlight = new Map<string, Promise<void>>();

/**
 * Lê (ou cria, só na 1ª vez) o ownerUUID do uid logado. Não bloqueia o gate:
 * se falhar (rede/regras ainda não publicadas), o app segue e a próxima
 * sessão tenta de novo. Descarta o resultado se a conta mudou no meio.
 */
function resolveOwnerUUID(uid: string, set: (p: Partial<AuthState>) => void): void {
  if (ownerInFlight.has(uid)) return;
  set({ ownerUUID: null, ownerUUIDStatus: 'loading' });
  const p = ensureOwnerUUID(uid)
    .then((ownerUUID) => {
      if (auth.currentUser?.uid !== uid) return;
      set({ ownerUUID, ownerUUIDStatus: 'ready' });
      setLocalOwnerUUID(uid, ownerUUID); // namespace dos dados locais (fotos)
      // Personal: carimba com o próprio ownerUUID os clientes antigos (sem dono) — transitório.
      if (useAuthStore.getState().role === 'personal') {
        void Promise.resolve(reivindicarAlunosLegados(useAlunoStore.getState().alunos.map((a) => a.email))).finally(() => {
          // Restaura clientes que faltam neste aparelho (outro dispositivo / dados do navegador apagados).
          if (auth.currentUser?.uid === uid) void sincronizarAlunosComNuvem();
        });
      }
    })
    .catch((e) => {
      console.error('useAuthStore: falha ao obter ownerUUID', e);
      if (auth.currentUser?.uid === uid) set({ ownerUUID: null, ownerUUIDStatus: 'error' });
    })
    .finally(() => ownerInFlight.delete(uid));
  ownerInFlight.set(uid, p);
}

function toAuthUser(fbUser: FirebaseUser): AuthUser {
  return {
    email: fbUser.email ?? '',
    name: fbUser.displayName || fbUser.email || 'Conta Google',
    picture: fbUser.photoURL,
  };
}

/**
 * Sucessor de vfGate + vfAuth (index.html ~7278-7845): valida se o e-mail
 * logado é o Personal Trainer (PT_EMAILS) ou um aluno já cadastrado
 * (documento `alunos/{email}` no Firestore) antes de liberar o app —
 * mesma checagem, mesma coleção, para o React e o legado convergirem.
 *
 * Escopo desta store: identidade + gate de acesso (quem pode entrar, e
 * como). A sincronização de backup em si (o payload, upload/download,
 * dirty-tracking) vive em useSyncStore — aqui só decide QUANDO disparar
 * (logo após um login explícito bem-sucedido).
 */
export const useAuthStore = create<AuthState>()((set, get) => ({
  status: 'loading',
  role: 'nao-logado',
  user: null,
  ownerUUID: null,
  ownerUUIDStatus: 'idle',
  busy: false,
  errorMessage: null,
  errorKind: 'error',
  usoImagemOk: true,
  menorDeIdade: false,
  pedido: null,

  init: () => {
    capturarConviteDaUrl(); // ?convite=… do link do Personal (guarda antes do login)
    if (listenerAttached) return;
    listenerAttached = true;

    onAuthStateChanged(auth, async (fbUser) => {
      if (!fbUser) {
        pendingSyncOnGrant = false;
        setLocalAuthUid(null);
        limparMemoriaSensivel();
        useUIStore.getState().setPersonalMode(false);
        useUIStore.getState().setAlunoMode(false);
        set({ status: 'login', role: 'nao-logado', user: null, ownerUUID: null, ownerUUIDStatus: 'idle' });
        return;
      }

      // Só login Google é suportado (as Rules também exigem e-mail verificado).
      if (!fbUser.providerData.some((p) => p.providerId === 'google.com')) {
        pendingSyncOnGrant = false;
        void signOutUser().catch(() => undefined);
        set({ status: 'login', role: 'nao-logado', user: null, errorKind: 'error', errorMessage: 'Use uma conta Google para entrar.' });
        return;
      }

      const emailLc = (fbUser.email ?? '').toLowerCase();
      const isPT = PT_EMAILS.includes(emailLc);
      let alunoDocExists = false;
      let menor = false;
      let consentimentoOk = true;
      let usoImagemOk = true;
      let responsavelVinculado = false;
      let pedido: PedidoCadastro | null = null;

      if (!isPT) {
        try {
          const snap = await getDoc(doc(db, 'alunos', emailLc));
          alunoDocExists = snap.exists();
          if (alunoDocExists) {
            // Menor: lê vínculo + autorizações do Firestore (as Rules também impõem). Falha => cai no catch
            // abaixo e NÃO libera (fail-closed).
            const sit = await avaliarSituacaoDoMenor(emailLc, snap.data()?.maioridadeEm);
            menor = sit.menor;
            consentimentoOk = sit.obrigatorioOk;
            usoImagemOk = sit.usoImagemOk;
          } else {
            // Conta que não é aluno: pode ser responsável legal de algum menor. Falha aqui não é fatal
            // (ex.: Rules sem a Etapa C) — a conta só segue como "acesso não autorizado".
            try {
              responsavelVinculado = (await buscarVinculosDoResponsavel(emailLc)).length > 0;
            } catch {
              responsavelVinculado = false;
            }
            // Autocadastro por link: o pedido (se houver) define se a conta vê "aguardando" ou o formulário.
            if (!responsavelVinculado) {
              try {
                pedido = await lerMeuPedido(emailLc);
              } catch {
                pedido = null; // sem as Rules novas / sem rede: segue como "acesso não autorizado"
              }
            }
          }
        } catch (e) {
          // Falha ao consultar o Firestore (rede/permissão) — mantém o e-mail
          // já identificado pelo Firebase Auth, mas não libera o acesso;
          // evita travar em 'loading' e perder a mensagem de erro no gate.
          console.error('useAuthStore: falha ao verificar cadastro do aluno', e);
          pendingSyncOnGrant = false;
          set({
            status: 'login',
            role: 'nao-logado',
            errorKind: 'error',
            errorMessage: 'Não foi possível verificar seu acesso. Tente novamente.',
          });
          return;
        }
        // A conta mudou/saiu enquanto a consulta rodava: descarta o resultado antigo.
        if (auth.currentUser?.uid !== fbUser.uid) return;
      }

      const access = decideAccess({ isPT, alunoDocExists, menor, consentimentoOk, responsavelVinculado });
      const authorized = (access.role === 'personal' || access.role === 'aluno') && !access.guardianPending;
      const user = toAuthUser(fbUser);

      if (access.guardianPending) {
        pendingSyncOnGrant = false;
        setLocalAuthUid(null);
        limparMemoriaSensivel();
        useUIStore.getState().setPersonalMode(false);
        useUIStore.getState().setAlunoMode(false);
        set({ status: 'guardian-pending', role: 'nao-logado', user, ownerUUID: null, ownerUUIDStatus: 'idle', errorMessage: null });
        return;
      }

      if (access.role === 'responsavel') {
        pendingSyncOnGrant = false;
        setLocalAuthUid(null);
        limparMemoriaSensivel();
        useUIStore.getState().setPersonalMode(false);
        useUIStore.getState().setAlunoMode(false);
        set({ status: 'responsavel', role: 'nao-logado', user, ownerUUID: null, ownerUUIDStatus: 'idle', errorMessage: null });
        return;
      }

      if (authorized) {
        // Dados locais de OUTRA conta (sessão anterior encerrada sem o logout do app) não podem ser
        // herdados nem enviados ao backup desta: limpa e recarrega ANTES de liberar o app e sincronizar.
        if ((await garantirDonoLocal(fbUser.uid)) === 'recarregar') {
          pendingSyncOnGrant = false;
          window.location.reload();
          return;
        }
        setLocalAuthUid(fbUser.uid, emailLc); // só contas autorizadas acessam dados locais
        flushSensivel(); // contexto autorizado de volta: grava o que ficou só em memória (mesmo dono)
        useUIStore.getState().setPersonalMode(isPT);
        useUIStore.getState().setAlunoMode(!isPT);
        set({ status: 'granted', role: isPT ? 'personal' : 'aluno', user, errorMessage: null, usoImagemOk, menorDeIdade: menor });
        // Só contas autorizadas (PT ou aluno cadastrado) ganham ownerUUID.
        resolveOwnerUUID(fbUser.uid, set);
        // Migração sem perda do cache sensível antigo (avaliações/anotações em disco): só online.
        if (isOnline()) {
          void reconciliarLegadoSensivel()
            .then((r) => {
              if (r.status === 'pendencias') {
                useUIStore.getState().showToast(`${r.pendentes} item(ns) antigo(s) não puderam ser confirmados na nuvem e foram mantidos neste aparelho.`, 'error');
              }
            })
            .catch((e) => console.error('useAuthStore: falha na reconciliação do legado sensível', e));
        }
        // Carrega as notificações de "treino concluído" só pro Personal —
        // sucessor de ntfInit() (index.html ~10502), que também roda uma
        // vez ao carregar a página.
        if (isPT) useNotificationStore.getState().fetchAll();
        if (isPT) void usePedidosCadastroStore.getState().carregar(); // pedidos de cadastro por link (selo no menu)
        // Sucessor da decisão push-ou-pull de _requestSignIn() — só roda
        // logo após um login explícito (ver pendingSyncOnGrant acima).
        if (pendingSyncOnGrant) {
          pendingSyncOnGrant = false;
          useUIStore.getState().showToast(`✅ Conectado como ${user.name.split(' ')[0]}`, 'success');
          useSyncStore.getState().syncAfterLogin();
        }
      } else {
        pendingSyncOnGrant = false;
        setLocalAuthUid(null);
        limparMemoriaSensivel();
        useUIStore.getState().setPersonalMode(false);
        useUIStore.getState().setAlunoMode(false);
        const cadastro = decidirTelaDeCadastro(pedido, lerConviteGuardado());
        if (cadastro) {
          set({ status: cadastro, role: 'nao-logado', user, pedido, ownerUUID: null, ownerUUIDStatus: 'idle', errorMessage: null });
          return;
        }
        set({ status: 'denied', role: 'nao-logado', user, ownerUUID: null, ownerUUIDStatus: 'idle', errorMessage: null });
      }
    });
  },

  login: async () => {
    if (get().busy) return;
    set({ busy: true, errorMessage: null });
    pendingSyncOnGrant = true;
    try {
      // Fechar o popup não é detectado quando o navegador aplica COOP (GitHub Pages):
      // sem limite o botão ficaria em "Conectando…" para sempre. Se o login terminar depois,
      // onAuthStateChanged ainda cuida dele normalmente.
      let timer: ReturnType<typeof setTimeout> | undefined;
      const limite = new Promise<never>((_, rej) => {
        timer = setTimeout(() => rej({ code: 'vf/login-timeout' }), LOGIN_TIMEOUT_MS);
      });
      try {
        await Promise.race([signInWithGoogle(), limite]);
      } finally {
        clearTimeout(timer);
      }
      // onAuthStateChanged acima cuida do resto (checagem + status + sync).
    } catch (e: unknown) {
      const code = (e as { code?: string })?.code;
      if (code !== 'vf/login-timeout') pendingSyncOnGrant = false;
      const notice = mapAuthError(code);
      if (notice.kind === 'error') console.error('useAuthStore: erro ao fazer login', e);
      set({ errorKind: notice.kind, errorMessage: notice.message });
    } finally {
      set({ busy: false });
    }
  },

  logout: async () => {
    if (get().busy) return;

    const ok = await useConfirmStore
      .getState()
      .ask('Sair da conta e apagar os dados salvos neste dispositivo?', { confirmLabel: 'Sair e Apagar', danger: true });
    if (!ok) return;

    set({ busy: true });

    // Proteção contra perda de dados: scheduleAutoSync() tem debounce de
    // alguns segundos, então uma edição feita agora mesmo pode ainda não
    // ter chegado à nuvem. Sem isso, apagar os dados locais abaixo antes
    // do upload pendente terminar destrói a alteração pra sempre —
    // sucessor direto do fix documentado em vfAuth.logout() (index.html
    // ~7535-7552, bug: "meus clientes são excluídos no logout").
    if (auth.currentUser && useSyncStore.getState().dirty) {
      try {
        useUIStore.getState().showToast('☁️ Enviando últimas alterações antes de sair…');
        const pushed = await useSyncStore.getState().pushNow();
        if (!pushed) throw new Error('push falhou');
      } catch (e) {
        console.error('useAuthStore: falha ao sincronizar antes do logout', e);
        const proceedAnyway = await useConfirmStore.getState().ask(
          '⚠️ Não foi possível confirmar que suas últimas alterações foram salvas na nuvem. Sair mesmo assim e apagar os dados deste dispositivo?',
          { confirmLabel: 'Sair Mesmo Assim', danger: true }
        );
        if (!proceedAnyway) {
          set({ busy: false });
          return;
        }
      }
    }

    try {
      await signOutUser();
    } catch (e) {
      // Ainda logado: NÃO apaga os dados locais (ficaria uma sessão ativa sem dados) e avisa.
      console.error('useAuthStore: erro ao sair', e);
      useUIStore.getState().showToast('Não foi possível sair agora. Verifique a conexão e tente de novo.', 'error');
      set({ busy: false });
      return;
    }

    // Apaga TODOS os dados locais da conta (localStorage, rascunhos, wearables, dono). Fotos e vídeos
    // ficam no aparelho, namespaceados por ownerUUID (ver wipeLocalData({ includeMedia: true })).
    await wipeLocalData({ includeMedia: false }).catch((e) => console.error('useAuthStore: falha ao limpar dados locais', e));
    useUIStore.getState().showToast('👋 Sessão encerrada. Limpando dados deste dispositivo…');
    setTimeout(() => window.location.reload(), 600);
  },

  tryAnotherAccount: async () => {
    // Tela de acesso negado: a conta não tem dados neste app, então não pede confirmação de apagar.
    // Encerra a sessão, limpa o que existir localmente e recarrega para um login limpo.
    if (get().busy) return;
    set({ busy: true });
    try {
      await signOutUser();
    } catch (e) {
      console.error('useAuthStore: erro ao trocar de conta', e);
      set({ busy: false, errorKind: 'error', errorMessage: 'Não foi possível sair agora. Tente de novo.' });
      return;
    }
    await wipeLocalData({ includeMedia: false }).catch((e) => console.error('useAuthStore: falha ao limpar dados locais', e));
    window.location.reload();
  },
}));
