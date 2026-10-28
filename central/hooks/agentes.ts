// Os agentes dos projetos, do jeito que a central guarda para não perdê-los.
//
// Cada agente roda solto da central (pelo scripts/agente.py): ele escreve o que
// faz num arquivo, e a central acompanha esse arquivo. Recarregar a central só
// fecha o acompanhamento; o agente segue trabalhando, e a central nova volta a
// acompanhá-lo pela ficha guardada. Sem Python, o agente roda preso à central,
// como antes, e para junto com ela.

import type { Trabalho } from '../types'

// O que juntar de volta ao projeto depois que um agente paralelo termina.
export type Juncao = {
  // A raiz do repositório do projeto.
  topo: string
  // A foto do projeto de onde a cópia partiu, e o trabalho do agente em cima dela.
  base: string
  agente: string
  ramo: string
  // Projeto sem git com repositórios dentro: o trabalho do mesmo agente nos
  // outros repositórios, juntado um de cada vez, logo depois deste.
  resto?: Juncao[]
}

// A cópia de um repositório para o agente paralelo: de onde veio, onde fica,
// de que foto partiu e o ramo dele.
export type Copia = { topo: string; caminho: string; base: string; ramo: string }

export type Pedido = {
  trabalho: Trabalho
  pedido: string
  modelo?: string
  isNovaConversa: boolean
  isParalelo: boolean
  juntar?: Juncao
  // Um pedido de verdade: o Claude do projeto traz o GitHub antes de começar.
  isAtualizar?: boolean
  // Volta de uma central que recarregou no meio do começo: pode ter sobrado
  // uma cópia ou um agente já começado deste mesmo pedido.
  isRetomado?: boolean
}

// O processo do agente solto: o número dele, quando nasceu (para não confundir
// com outro que reaproveite o número) e os arquivos onde ele escreve.
export type Processo = { pid: number; criado: number; saida: string; erros: string }

// Em que pé está um pedido que já saiu da fila:
// preparando: a central traz o GitHub ou faz a cópia, antes de o agente começar;
// rodando: o agente trabalha; guardando: o agente paralelo acabou e a central
// guarda o que ele mudou; juntando: a central junta esse trabalho ao projeto.
export type Fase = 'preparando' | 'rodando' | 'guardando' | 'juntando'

// Como o agente terminou, guardado para a central continuar depois de recarregar.
export type FimDoAgente = {
  estado: Trabalho['estado']
  resposta?: string
  erros: string
  isCancelado: boolean
  nota?: string
}

export type Ficha = {
  id: string
  fase: Fase
  item: Pedido
  processo?: Processo
  // Rodando preso à central (sem o script): não sobrevive a ela recarregar.
  isPreso?: boolean
  // Como começar o agente, guardado só enquanto ele começa: se a central
  // recarregar bem nessa hora, a nova termina o começo (sem começar dois).
  comeco?: { cwd: string; argv: string[]; entrada: string }
  // O que a central trouxe do GitHub antes de começar, para a resposta.
  doGitHub?: string
  // A cópia do agente paralelo: onde fica, de que foto partiu e o ramo dele.
  copia?: Copia
  // Projeto sem git, com repositórios dentro: a cópia é uma pasta montada,
  // com as instruções do projeto e uma cópia de cada repositório no mesmo lugar.
  sombra?: { caminho: string; partes: Copia[] }
  fim?: FimDoAgente
  // Os arquivos que a junção muda, guardados antes de mudar.
  mudancas?: string[]
  // Quantas linhas do agente a central já leu (para não repetir as falas).
  lidas?: number
  // Quando o pedido saiu da fila e começou (ms desde 1970): a barra de
  // progresso e a conta de quanto ele levou continuam depois de recarregar.
  inicio?: number
}

// O que fica guardado de uma sessão da central: os pedidos em andamento, a fila
// e quando a sessão deu sinal de vida pela última vez.
export type GuardaDosAgentes = { vivoEm: number; fichas: Ficha[]; fila: Pedido[] }

// Cada sessão guarda os seus agentes numa chave: uma central aberta em duas
// janelas não pega os agentes da outra enquanto ela estiver viva.
export const chaveDosAgentes = (raiz: string, dono: string) => `agentes:${raiz}:${dono}`
export const ehChaveDosAgentes = (chave: string, raiz: string) => chave.startsWith(`agentes:${raiz}:`)

// Sem sinal de vida por esse tempo, a sessão dona dos agentes já fechou.
export const SESSAO_PARADA = 30_000

// Sem notícia do agente por esse tempo, a sala avisa (ele pode ter travado).
export const SILENCIO = 15 * 60_000

export const ehGuarda = (valor: unknown): valor is GuardaDosAgentes =>
  typeof valor === 'object' &&
  valor !== null &&
  Array.isArray((valor as GuardaDosAgentes).fichas) &&
  Array.isArray((valor as GuardaDosAgentes).fila)

// O que o script responde quando começa um agente: o número e o nascimento dele.
export const lerLancamento = (texto: string): { pid: number; criado: number } | undefined => {
  for (const linha of texto.trim().split('\n').reverse()) {
    try {
      const dado = JSON.parse(linha) as { pid?: unknown; criado?: unknown }
      if (typeof dado.pid === 'number' && dado.pid > 0 && typeof dado.criado === 'number') {
        return { pid: dado.pid, criado: dado.criado }
      }
    } catch {
      // Linha que não é a resposta: segue procurando.
    }
  }
  return undefined
}

// O id de um trabalho vira nome de pasta: só letras, números e traço.
export const ehIdSeguro = (id: string) => /^[0-9a-z-]+$/i.test(id)

// "sem notícia há 20 min", para o balão e o andamento.
export const textoDoSilencio = (desde: number, agora: number) => {
  const minutos = Math.floor((agora - desde) / 60_000)
  if (minutos < 60) return `⚠ sem notícia há ${minutos} min`
  const horas = Math.floor(minutos / 60)
  return `⚠ sem notícia há ${horas}h${String(minutos % 60).padStart(2, '0')}`
}
