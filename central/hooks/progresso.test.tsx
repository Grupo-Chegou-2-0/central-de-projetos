import { expect, test } from 'claude-code/testing'

import type { Ajudante, Trabalho } from '../types'
import {
  barraEmTexto,
  chaveDoProjeto,
  comDuracao,
  lerDuracoes,
  MINIMO_PARA_MEDIA,
  progressoDo,
  TAMANHO_DO_HISTORICO,
  textoDoProgresso,
  textoDoTempo,
} from './progresso'
import { desenharSala } from './sala'

const PASTA = 'C:/Users/SEU-USUARIO/Documentos/Programação/alfa'
const MINUTO = 60_000

// Um agente trabalhando há `passou` ms, como a sala guarda.
const umAgente = (passou: number | undefined, mudanca: Partial<Trabalho> = {}): Trabalho => ({
  id: 'a1',
  pasta: PASTA,
  nome: 'alfa',
  estado: 'trabalhando',
  passo: 'editando botao.ts',
  resumo: 'muda o botão',
  isParalelo: false,
  nota: '',
  ...(passou === undefined ? {} : { iniciadoEm: 10 * 60 * MINUTO - passou }),
  ...mudanca,
})
const AGORA = 10 * 60 * MINUTO
// O projeto alfa costuma levar 4 minutos por pedido.
const QUATRO_MINUTOS = { [chaveDoProjeto(PASTA)]: [4 * MINUTO, 4 * MINUTO, 4 * MINUTO] }

// O pedaço da sala que é a barra de um agente.
const barraNaSala = (svg: string, id: string) => svg.match(new RegExp(`<g class="progresso" data-id="${id}"[\\s\\S]*?</text></g>`))?.[0]

test('com histórico, a barra diz quanto já foi e quanto falta, pelo tempo de costume do projeto', () => {
  const p = progressoDo(umAgente(2 * MINUTO), AGORA, QUATRO_MINUTOS)
  expect(p).toEqual({ tipo: 'estimado', fracao: 0.5, faltaMs: 2 * MINUTO, isPassou: false, costumeMs: 4 * MINUTO })
  expect(textoDoProgresso(p!)).toBe('50% · falta ~2 min')
  expect(barraEmTexto(p!)).toBe('▰▰▰▰▰▱▱▱▱▱ 50% · falta ~2 min')

  // Um pedido que demorou demais uma vez não estraga a conta: vale o tempo do meio.
  const comUmLento = { [chaveDoProjeto(PASTA)]: [3 * MINUTO, 60 * MINUTO, 4 * MINUTO, 5 * MINUTO, 4 * MINUTO] }
  expect(progressoDo(umAgente(2 * MINUTO), AGORA, comUmLento)).toMatchObject({ tipo: 'estimado', costumeMs: 4 * MINUTO })

  // O mesmo projeto escrito com barra invertida e outra caixa acha o mesmo histórico.
  const outraEscrita = umAgente(2 * MINUTO, { pasta: PASTA.replaceAll('/', '\\').toUpperCase() })
  expect(progressoDo(outraEscrita, AGORA, QUATRO_MINUTOS)?.tipo).toBe('estimado')
})

test('passou do costume: a barra para quase no fim e diz que passou da média, sem inventar quanto falta', () => {
  const quase = progressoDo(umAgente(3.9 * MINUTO), AGORA, QUATRO_MINUTOS)
  expect(quase).toMatchObject({ tipo: 'estimado', fracao: 0.95, isPassou: false })
  const passou = progressoDo(umAgente(30 * MINUTO), AGORA, QUATRO_MINUTOS)
  expect(passou).toMatchObject({ tipo: 'estimado', fracao: 0.95, isPassou: true })
  expect(textoDoProgresso(passou!)).toBe('passou da média')
  expect(barraEmTexto(passou!)).not.toMatch(/\d+%|falta/)
  // Relógio que volta no tempo não dá barra negativa.
  expect(progressoDo(umAgente(-MINUTO), AGORA, QUATRO_MINUTOS)).toMatchObject({ fracao: 0 })
})

test('sem histórico do projeto (ou sem saber quando começou), nada de número: só "trabalhando"', () => {
  // Nenhum pedido terminado ainda.
  expect(progressoDo(umAgente(2 * MINUTO), AGORA, {})).toEqual({ tipo: 'trabalhando' })
  // Pedidos de menos ainda não bastam.
  const poucos = { [chaveDoProjeto(PASTA)]: Array.from({ length: MINIMO_PARA_MEDIA - 1 }, () => 4 * MINUTO) }
  expect(progressoDo(umAgente(2 * MINUTO), AGORA, poucos)).toEqual({ tipo: 'trabalhando' })
  // Histórico de outro projeto não vale para este.
  expect(progressoDo(umAgente(2 * MINUTO, { pasta: `${PASTA}-outro` }), AGORA, QUATRO_MINUTOS)).toEqual({ tipo: 'trabalhando' })
  // Agente de antes desta versão, sem a hora em que começou.
  expect(progressoDo(umAgente(undefined), AGORA, QUATRO_MINUTOS)).toEqual({ tipo: 'trabalhando' })

  expect(textoDoProgresso({ tipo: 'trabalhando' })).toBe('trabalhando')
  expect(barraEmTexto({ tipo: 'trabalhando' })).toBe('⋯ trabalhando')
  expect(barraEmTexto({ tipo: 'trabalhando' })).not.toMatch(/\d|▰|▱/)
})

test('só quem está trabalhando tem barra', () => {
  for (const estado of ['na fila', 'juntando', 'pronto', 'falhou', 'perdido', 'cancelado'] as const) {
    expect(progressoDo(umAgente(2 * MINUTO, { estado }), AGORA, QUATRO_MINUTOS)).toBeUndefined()
  }
})

test('o histórico guarda só os últimos 10 pedidos de cada projeto, e o que veio estragado é ignorado', () => {
  let duracoes = {}
  for (let i = 1; i <= TAMANHO_DO_HISTORICO + 3; i++) duracoes = comDuracao(duracoes, PASTA, i * MINUTO)
  const lista = lerDuracoes(duracoes)[chaveDoProjeto(PASTA)] ?? []
  expect(lista).toHaveLength(TAMANHO_DO_HISTORICO)
  expect(lista[0]).toBe(4 * MINUTO)
  expect(lista.at(-1)).toBe(13 * MINUTO)
  // Tempo zero, negativo ou que não é número não entra.
  expect(comDuracao({}, PASTA, 0)).toEqual({})
  expect(comDuracao({}, PASTA, -5)).toEqual({})
  expect(lerDuracoes({ a: [1000, 'x', -3, Number.NaN, 2000], b: 'nada', c: [] })).toEqual({ a: [1000, 2000] })
  expect(lerDuracoes(undefined)).toEqual({})
  expect(lerDuracoes([1, 2])).toEqual({})

  expect(textoDoTempo(10_000)).toBe('~1 min')
  expect(textoDoTempo(70 * MINUTO)).toBe('~1h10')
})

test('na sala, a barra fica embaixo do nome de cada agente que trabalha, na cor da camisa dele', () => {
  const tempo = { agora: AGORA, duracoes: QUATRO_MINUTOS }
  const { svg } = desenharSala([umAgente(2 * MINUTO)], false, undefined, [], '', tempo)
  const barra = barraNaSala(svg, 'a1')
  expect(barra).toBeDefined()
  expect(barra).toContain('data-tipo="estimado"')
  expect(barra).toContain('>50% · falta ~2 min</text>')
  // Metade do trilho cheia.
  expect(barra).toContain('width="30"')
  // O resto da mesa continua lá: balão, plaquinha e nome.
  expect(svg).toContain('>editando botao.ts<')
  expect(svg).toContain('#f3e6c4')
  expect(svg).toContain('>alfa</text>')

  // Passou do costume: laranja e "passou da média".
  const atrasado = barraNaSala(desenharSala([umAgente(30 * MINUTO)], false, undefined, [], '', tempo).svg, 'a1')
  expect(atrasado).toContain('#ff9f1c')
  expect(atrasado).toContain('>passou da média</text>')

  // O paralelo ganha a barra embaixo da etiqueta, sem cobrir nada.
  const normal = barraNaSala(svg, 'a1')?.match(/<rect x="[\d.]+" y="([\d.]+)"/)?.[1]
  const paralelo = barraNaSala(desenharSala([umAgente(2 * MINUTO, { isParalelo: true })], false, undefined, [], '', tempo).svg, 'a1')
  expect(paralelo).toBeDefined()
  expect(Number(paralelo?.match(/<rect x="[\d.]+" y="([\d.]+)"/)?.[1])).toBeGreaterThan(Number(normal))
})

test('na sala, sem histórico a barra só mostra um pedacinho correndo e a palavra "trabalhando"', () => {
  const sem = desenharSala([umAgente(2 * MINUTO)], true, undefined, [], '', { agora: AGORA, duracoes: {} }).svg
  const barra = barraNaSala(sem, 'a1')
  expect(barra).toContain('data-tipo="trabalhando"')
  expect(barra).toContain('>trabalhando</text>')
  expect(barra).toContain('animateTransform')
  expect(barra).not.toMatch(/\d+%|falta|passou/)
})

test('na sala, quem não trabalha e os assistentes ficam sem barra', () => {
  const tempo = { agora: AGORA, duracoes: QUATRO_MINUTOS }
  const prontos = desenharSala(
    [umAgente(2 * MINUTO, { estado: 'pronto' }), umAgente(2 * MINUTO, { id: 'a2', estado: 'na fila' })],
    false,
    undefined,
    [],
    '',
    tempo,
  ).svg
  expect(prontos).not.toContain('class="progresso"')

  const assistente: Ajudante = { id: 'aj1', estado: 'trabalhando', passo: 'lendo', resumo: 'pesquisa', nota: '', inicio: 0 }
  const outro: Ajudante = { ...assistente, id: 'aj2' }
  const comAssistentes = desenharSala([], false, undefined, [assistente, outro], '', tempo).svg
  expect(comAssistentes).not.toContain('class="progresso"')
  // Sem o tempo, a sala desenha como antes (agente sem hora de começo: só "trabalhando").
  expect(barraNaSala(desenharSala([umAgente(undefined)], false).svg, 'a1')).toContain('data-tipo="trabalhando"')
})
