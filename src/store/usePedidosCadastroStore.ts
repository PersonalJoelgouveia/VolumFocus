import { create } from 'zustand';
import { listarPedidosPendentes, type PedidoCadastro } from '../lib/cadastroLinkRepository';

/** Fila de pedidos de cadastro (autocadastro por link) ainda pendentes — só o Personal usa. */
interface PedidosCadastroState {
  pedidos: PedidoCadastro[];
  status: 'idle' | 'carregando' | 'pronto' | 'erro';
  carregar: () => Promise<void>;
  remover: (email: string) => void;
}

export const usePedidosCadastroStore = create<PedidosCadastroState>()((set) => ({
  pedidos: [],
  status: 'idle',
  carregar: async () => {
    set({ status: 'carregando' });
    try {
      set({ pedidos: await listarPedidosPendentes(), status: 'pronto' });
    } catch (e) {
      console.error('usePedidosCadastroStore: falha ao carregar pedidos', e);
      set({ status: 'erro' }); // mantém a lista anterior
    }
  },
  remover: (email) => set((s) => ({ pedidos: s.pedidos.filter((p) => p.email !== email) })),
}));
