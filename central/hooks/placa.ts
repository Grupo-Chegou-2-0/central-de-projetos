// A plaquinha da mesa de cada bonequinho da sala: o que ele foi fazer, em
// poucas palavras ("Clonar site"). Logo que o pedido chega, ela mostra o começo
// do pedido, limpo; um instante depois, a IA mais barata troca pelo resumo.

import type { Ajudante, Trabalho } from '../types'

// Quantas letras cabem na plaquinha (contando os espaços).
export const LETRAS_DA_PLACA = 20

// Aberturas que não dizem o que fazer: "oi", "por favor", "você pode"...
const ABERTURA =
  /^(?:oi|ol[aá]|ei|e a[ií]|bom dia|boa tarde|boa noite|claude|por favor|pfv|pf|voc[eê] pode|vc pode|pode|voc[eê] consegue|consegue|quero que(?: voc[eê]| vc)?|preciso que(?: voc[eê]| vc)?|gostaria que(?: voc[eê]| vc)?|me ajud[ae] a)(?=[\s,.:;!?-]|$)[\s,.:;!?-]*/i

// Tira do pedido o que não é do usuário (a linha de regra fixa da central),
// os links, os emojis e a pontuação de enfeite.
export const limparPedido = (pedido: string) =>
  pedido
    .split('\n')
    .filter(linha => !/^\s*regra fixa da central/i.test(linha))
    .join(' ')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/\p{Extended_Pictographic}|️|‍/gu, ' ')
    .replace(/["'`*_#>|()[\]{}<]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

const comMaiuscula = (texto: string) => (texto ? texto[0]!.toUpperCase() + texto.slice(1) : texto)

// Corta um texto para caber na plaquinha, de preferência entre palavras.
export const cortarPlaca = (texto: string) => {
  const limpo = texto
    .replace(/\p{Extended_Pictographic}|️|‍/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
  if (limpo.length <= LETRAS_DA_PLACA) return limpo
  const pedaco = limpo.slice(0, LETRAS_DA_PLACA - 1)
  const espaco = pedaco.lastIndexOf(' ')
  return `${(espaco >= 10 ? pedaco.slice(0, espaco) : pedaco).replace(/[\s,.;:!?-]+$/, '')}…`
}

/**
 * A plaquinha de antes do resumo: as primeiras palavras do pedido (até quatro,
 * e só as que cabem), sem saudação nem link.
 */
export const placaRapida = (pedido: string) => {
  let texto = limparPedido(pedido)
  for (let i = 0; i < 4 && ABERTURA.test(texto); i++) texto = texto.replace(ABERTURA, '').trim()
  texto = texto.replace(/^[\s,.:;!?-]+/, '')
  const palavras = texto.split(' ').filter(Boolean)
  let placa = ''
  for (const palavra of palavras.slice(0, 4)) {
    const junto = placa ? `${placa} ${palavra}` : palavra
    if (junto.length > LETRAS_DA_PLACA) break
    placa = junto
  }
  if (!placa && palavras[0]) placa = cortarPlaca(palavras[0])
  // Sem palavra solta no fim ("Corrige o login do" vira "Corrige o login").
  placa = placa.replace(/[\s,.;:!?-]+$/, '')
  while (/\s(?:o|a|os|as|um|uma|de|do|da|dos|das|em|no|na|nos|nas|e|pra|para|com|por|que|meu|minha|esse|essa|isso)$/i.test(placa)) {
    placa = placa.replace(/\s+\S+$/, '')
  }
  return comMaiuscula(placa)
}

// A plaquinha de um agente de projeto: o resumo, ou o começo do pedido.
export const placaDoTrabalho = (t: Trabalho) => t.placa || placaRapida(t.resumo)

// A plaquinha de um assistente: o resumo da tarefa, ou o começo da descrição.
export const placaDoAjudante = (a: Ajudante) => a.placa || placaRapida(a.resumo)

const SISTEMA_PLACA = `Você escreve a plaquinha que fica na mesa de um agente de IA, dizendo em pouquíssimas palavras o que ele foi fazer.
Leia o pedido e responda com 2 a 4 palavras em português, começando por um verbo no infinitivo, com no máximo ${LETRAS_DA_PLACA} caracteres contando os espaços.
Exemplos: "clona esse site pra mim ..." -> Clonar site. "o botão de login não funciona" -> Corrigir login. "guarda o que estudamos hoje" -> Guardar estudo.
Responda só com a plaquinha: sem aspas, sem ponto final e sem mais nada.`

// O pedido à IA mais barata que resume o pedido na plaquinha.
export const pedidoDePlaca = (texto: string) => ({
  model: 'haiku',
  system: SISTEMA_PLACA,
  prompt: limparPedido(texto).slice(0, 3000) || texto.slice(0, 3000),
  effort: 'low' as const,
  maxTokens: 40,
  timeoutMs: 15_000,
})

// A resposta da IA, limpa; nada que pareça uma plaquinha fica de fora.
export const lerPlaca = (resposta: string) => {
  const linha = resposta.trim().split('\n')[0] ?? ''
  const limpo = linha
    .replace(/^\s*plaquinha\s*:\s*/i, '')
    .replace(/^["'“”‘’`*\s]+|["'“”‘’`*.\s]+$/g, '')
    .trim()
  return limpo.length >= 2 && limpo.length <= 40 ? comMaiuscula(limpo) : undefined
}
