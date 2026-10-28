// Um agente trabalhando num pedido de um projeto, como a central mostra.
export type Trabalho = {
  id: string
  // A pasta do projeto (a original, mesmo quando o agente roda numa cópia).
  pasta: string
  nome: string
  // perdido: parou sem terminar e não volta sozinho (o processo dele fechou sem
  // resposta, ou a central recarregou com ele preso a ela); a nota diz por quê.
  estado: 'na fila' | 'trabalhando' | 'juntando' | 'pronto' | 'falhou' | 'perdido' | 'cancelado'
  passo: string
  // O pedido, curto, para saber qual agente é qual.
  resumo: string
  // Roda numa cópia separada do projeto, ao lado do agente principal.
  isParalelo: boolean
  // O que aconteceu depois: "juntado ao projeto", "sem mudanças"...
  nota: string
  // A plaquinha da mesa na sala: o pedido em 2 a 4 palavras ("Clonar site").
  placa?: string
  // O pedido como foi mandado (cortado no fim, se for muito longo), para o cartão do agente.
  pedido?: string
  // A resposta final do agente, para o cartão mostrar sem abrir a conversa.
  resposta?: string
  // Quando o pedido saiu da fila e começou (ms desde 1970), para a barra de progresso.
  iniciadoEm?: number
}

// As abas do painel: os agentes, ou a configuração.
export type Aba = 'agentes' | 'config'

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

// Um assistente da central: um agente de apoio que a própria central chama na
// conversa dela (com a ferramenta Agent) para o trabalho que não é de projeto.
// Fica na sala, na área dos assistentes, até o usuário finalizar.
export type Ajudante = {
  // O id do agente no Claude Code.
  id: string
  estado: 'trabalhando' | 'pronto' | 'falhou' | 'cancelado'
  // O que ele está fazendo agora ("lendo a.txt").
  passo: string
  // A descrição curta da tarefa, como a central escreveu.
  resumo: string
  // O que aconteceu depois: "parou quando o editor fechou"...
  nota: string
  // Quando começou (ms desde 1970).
  inicio: number
  // A plaquinha da mesa: a tarefa em 2 a 4 palavras.
  placa?: string
  // O pedido como a central mandou (cortado no fim, se for muito longo).
  pedido?: string
  // A resposta final dele, para o cartão mostrar.
  resposta?: string
}

// Como um projeto está em relação ao GitHub, na última conferência que deu certo.
export type Git = {
  // O ramo em que a pasta está ("" quando não está em ramo nenhum).
  ramo: string
  // Commits no GitHub, nesse ramo, que ainda não estão neste computador.
  chegando: number
  // Quem fez esses commits, sem repetir.
  autores: string[]
  // Arquivos mudados aqui que ainda não viraram commit.
  arquivos: number
  // Commits feitos aqui que ainda não foram enviados ao GitHub.
  naoEnviados: number
  // Quando foi conferido (ms desde 1970).
  em: number
}

// Os botões de liga e desliga da central.
export type Ajustes = {
  // Respostas em linguagem simples, sem jargão.
  simples: boolean
  // Sugestões de próximos passos depois de cada resposta.
  proximos: boolean
  // Esconde as linhas de ferramenta e mostra só o andamento.
  zen: boolean
  // Fala em voz alta quando o agente de um projeto termina, com ou sem chamada.
  avisoDeVoz: boolean
}

declare module 'claude-code' {
  interface PluginState {
    central: {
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
      // Os assistentes da central, cada um na sua mesa, na área dos assistentes.
      ajudantes: Ajudante[]
      // Como cada projeto está em relação ao GitHub, pelo nome do projeto.
      git: Record<string, Git>
      // A plaquinha da mesa da Central: o último pedido do usuário, em poucas palavras.
      placaDaCentral: string
      // A aba que o painel mostra.
      aba: Aba
      // O cartão de agente aberto no painel: o nome do projeto, ou nenhum.
      cartao: string | null
      // Quanto levou cada pedido terminado (ms, os últimos 10), por projeto: a conta da barra de progresso.
      duracoes: Record<string, number[]>
    }
  }
}
