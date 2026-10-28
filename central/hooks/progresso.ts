// A barra de progresso de cada agente que está trabalhando: quanto do pedido
// já foi, pelo tempo que os últimos pedidos do mesmo projeto costumam levar.
// Sem esse histórico (ou sem saber quando o agente começou), a barra não
// inventa número: só mostra que ele está trabalhando.

import type { Trabalho } from '../types'

// Onde fica guardado quanto levou cada pedido terminado, por projeto.
export const CHAVE_DAS_DURACOES = 'duracoes'
// Quantos pedidos de cada projeto a conta lembra.
export const TAMANHO_DO_HISTORICO = 10
// Com menos pedidos terminados que isso, a barra não arrisca número.
export const MINIMO_PARA_MEDIA = 3
// A barra para aqui enquanto o agente não termina, mesmo passando do costume.
export const TETO_DA_BARRA = 0.95

// Quanto levou cada pedido terminado (ms), os mais novos por último, por projeto.
export type Duracoes = Record<string, number[]>

// O mesmo projeto, escrito com barra invertida ou com outra caixa, é um só.
export const chaveDoProjeto = (pasta: string) => pasta.replaceAll('\\', '/').replace(/\/+$/, '').toLowerCase()

const ehDuracao = (ms: unknown): ms is number => typeof ms === 'number' && Number.isFinite(ms) && ms > 0

// O que veio guardado, só com o que serve: listas de tempos de verdade.
export const lerDuracoes = (valor: unknown): Duracoes => {
  if (typeof valor !== 'object' || valor === null || Array.isArray(valor)) return {}
  const limpo: Duracoes = {}
  for (const [chave, lista] of Object.entries(valor)) {
    if (!Array.isArray(lista)) continue
    const tempos = lista.filter(ehDuracao).slice(-TAMANHO_DO_HISTORICO)
    if (tempos.length > 0) limpo[chave] = tempos
  }
  return limpo
}

// Mais um pedido terminado no projeto: entra no fim, e só os últimos ficam.
export const comDuracao = (atuais: Duracoes, pasta: string, ms: number): Duracoes => {
  if (!ehDuracao(ms)) return atuais
  const chave = chaveDoProjeto(pasta)
  return { ...atuais, [chave]: [...(atuais[chave] ?? []), Math.round(ms)].slice(-TAMANHO_DO_HISTORICO) }
}

// O tempo do meio: um pedido que demorou demais uma vez não estraga a conta.
const tempoDoMeio = (tempos: readonly number[]) => {
  const ordenados = [...tempos].sort((a, b) => a - b)
  const meio = Math.floor(ordenados.length / 2)
  return ordenados.length % 2 ? ordenados[meio]! : (ordenados[meio - 1]! + ordenados[meio]!) / 2
}

export type Progresso =
  // Com histórico: quanto já foi (de 0 a 0,95), quanto falta e se já passou do costume.
  | { tipo: 'estimado'; fracao: number; faltaMs: number; isPassou: boolean; costumeMs: number }
  // Sem histórico, ou sem saber quando começou: só "trabalhando".
  | { tipo: 'trabalhando' }

/**
 * O progresso de um agente agora. Só quem está trabalhando tem barra: na fila,
 * juntando, pronto, perdido ou cancelado, nenhuma.
 */
export const progressoDo = (t: Trabalho, agora: number, duracoes: Duracoes): Progresso | undefined => {
  if (t.estado !== 'trabalhando') return undefined
  const tempos = duracoes[chaveDoProjeto(t.pasta)] ?? []
  if (t.iniciadoEm === undefined || tempos.length < MINIMO_PARA_MEDIA) return { tipo: 'trabalhando' }
  const costume = tempoDoMeio(tempos)
  const passou = Math.max(0, agora - t.iniciadoEm)
  const isPassou = passou > costume
  const fracao = isPassou ? TETO_DA_BARRA : Math.min(TETO_DA_BARRA, passou / costume)
  return { tipo: 'estimado', fracao, faltaMs: Math.max(0, costume - passou), isPassou, costumeMs: costume }
}

// "~3 min", "~1h10": nunca menos de um minuto.
export const textoDoTempo = (ms: number) => {
  const minutos = Math.max(1, Math.round(ms / 60_000))
  if (minutos < 60) return `~${minutos} min`
  return `~${Math.floor(minutos / 60)}h${String(minutos % 60).padStart(2, '0')}`
}

// O que vai escrito ao lado da barra.
export const textoDoProgresso = (p: Progresso) => {
  if (p.tipo === 'trabalhando') return 'trabalhando'
  if (p.isPassou) return 'passou da média'
  return `${Math.round(p.fracao * 100)}% · falta ${textoDoTempo(p.faltaMs)}`
}

// A barra em texto, para o cartão e para a sala do terminal: ▰▰▰▱▱▱▱▱▱▱ 30% · falta ~5 min.
// Sem histórico, nada de barra cheia ou vazia: só a marca de "trabalhando".
export const barraEmTexto = (p: Progresso, celulas = 10) => {
  if (p.tipo === 'trabalhando') return '⋯ trabalhando'
  const cheias = Math.min(celulas, Math.max(0, Math.round(p.fracao * celulas)))
  return `${'▰'.repeat(cheias)}${'▱'.repeat(celulas - cheias)} ${textoDoProgresso(p)}`
}
