// Um agente trabalhando num pedido de um projeto, como a central mostra.
export type Trabalho = {
  id: string
  // A pasta do projeto (a original, mesmo quando o agente roda numa cópia).
  pasta: string
  nome: string
  estado: 'na fila' | 'trabalhando' | 'juntando' | 'pronto' | 'falhou' | 'cancelado'
  passo: string
  // O pedido, curto, para saber qual agente é qual.
  resumo: string
  // Roda numa cópia separada do projeto, ao lado do agente principal.
  isParalelo: boolean
  // O que aconteceu depois: "juntado ao projeto", "sem mudanças"...
  nota: string
  // Quando o agente fez a última coisa (milissegundos). Sem sinal por muito tempo = PARADO.
  ultimaAtividade?: number
  // Quando o agente começou (milissegundos), para a barra de progresso.
  iniciadoEm?: number
  // O agente terminou e a resposta dele espera uma resposta sua: o bonequinho dança.
  aguardaVoce?: boolean
}

// O modelo mais barato que resolve o último pedido digitado.
export type Sugestao = {
  modelo: 'haiku' | 'sonnet' | 'opus'
  motivo: string
  atual: string
}

// Uma janela de limite do plano (5 horas ou semana).
export type Janela = { kind: string; percentUsed: number; resetsAt?: string }

// Só sugerir o modelo, ou trocar sozinho a cada pedido.
export type Modo = 'sugerir' | 'trocar'

// A chamada de voz com a central: em que pé está e a última coisa que ela ouviu.
export type Chamada = {
  estado: 'desligada' | 'carregando' | 'ouvindo' | 'transcrevendo' | 'pensando' | 'falando' | 'erro'
  ouvido: string
}

// O áudio da chamada: por onde a central ouve, por onde fala e com que voz.
// null é o aparelho padrão do Windows.
export type Audio = { microfone: string | null; saida: string | null; voz: string }

// Os aparelhos de som do computador, pelo nome.
export type Aparelhos = { entradas: string[]; saidas: string[] }

// Os botões de liga e desliga da central.
export type Ajustes = {
  // Respostas em linguagem simples, sem jargão.
  simples: boolean
  // Sugestões de próximos passos depois de cada resposta.
  proximos: boolean
  // Esconde as linhas de ferramenta e mostra só o andamento.
  zen: boolean
  // Mostra a chamada de voz no painel; começa oculta.
  chamada: boolean
}

// Um caminho de produção de uma campanha: onde está, em que pé, com links e custo.
export type CaminhoDaCampanha = {
  titulo: string
  plataforma: string
  status: 'pronto' | 'andando' | 'esperando' | 'problema'
  resumo: string
  passos: { n: string; s: 'ok' | 'run' | 'wait' | '' }[]
  links: { t: string; u: string }[]
  custo: string
}

// O andamento de uma campanha, lido do arquivo .claude/campanha.json da central.
export type Campanha = {
  titulo: string
  agora: { estado: 'fazendo' | 'esperando' | 'parado'; texto: string; detalhe: string; atualizado: string }
  // A barra de progresso: quantas etapas estão feitas de quantas; null sem barra.
  progresso: { feito: number; total: number; rotulo: string } | null
  caminhos: CaminhoDaCampanha[]
  custos: { t: string; v: string }[]
  pendente: string[]
}

declare module 'claude-code' {
  interface PluginState {
    central: {
      // O andamento da campanha em curso; null sem arquivo.
      campanha: Campanha | null
      trabalhos: Trabalho[]
      // As últimas linhas do que cada agente fez, por id do trabalho.
      atividade: Record<string, string[]>
      sugestao: Sugestao | null
      uso: Janela[]
      modo: Modo
      projetos: string[]
      atual: string | null
      chamada: Chamada
      audio: Audio
      aparelhos: Aparelhos
      ajustes: Ajustes
      // Os próximos passos sugeridos depois da última resposta.
      proximos: string[]
      // Quando a memória curta da conversa expira (ms desde 1970); 0 antes da primeira resposta.
      memoria: number
      // Um tique a cada 20 segundos, para o contador da memória andar na tela.
      relogio: number
      // O que a central está fazendo agora, para o modo zen.
      passoDaCentral: string
      // O melhorador de pedido está trabalhando.
      melhorando: boolean
      // A central terminou e espera uma resposta sua: o bonequinho dança e a sala pisca.
      aguardando: boolean
      // Quanto levou cada pedido concluído, por pasta do projeto (ms, os últimos 10): a média da barra.
      duracoes: Record<string, number[]>
    }
  }
}
