// A sala da central: cada agente é um bonequinho na mesa dele, digitando
// enquanto trabalha, com um balão dizendo o que está fazendo. Desenhada em SVG,
// com animação, para as telas que mostram figuras (o app e o VS Code).

import type { Ajudante, Trabalho } from '../types'
import { cortarPlaca, LETRAS_DA_PLACA, placaDoAjudante, placaDoTrabalho } from './placa'
import { progressoDo, textoDoProgresso } from './progresso'
import type { Duracoes, Progresso } from './progresso'

const LARGURA = 540
const PAREDE = 64
const LINHA_DA_CENTRAL = 150
const COLUNAS = 3
const CELULA_L = LARGURA / COLUNAS
const CELULA_A = 172
const MAXIMO = 9
const U = 5 // um "pixel" do bonequinho, em pixels de verdade

const PELES = ['#f1c27d', '#e0ac69', '#c68642', '#8d5524', '#ffdbac']
const CABELOS = ['#2b1d14', '#5a3825', '#d9b26f', '#8b4a2b', '#1c1c1c', '#b8b8b8']

const COR_DO_ESTADO: Record<Trabalho['estado'], string> = {
  'na fila': '#9aa0a6',
  trabalhando: '#4aa3ff',
  juntando: '#b07cff',
  pronto: '#4cc38a',
  falhou: '#ff5c5c',
  perdido: '#f2a541',
  cancelado: '#6b6f76',
}

const escapar = (texto: string) =>
  texto.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')

const cortar = (texto: string, tamanho: number) =>
  texto.length > tamanho ? `${texto.slice(0, tamanho - 1).trimEnd()}…` : texto

const espalhar = (texto: string) => {
  let h = 0
  for (const letra of texto) h = (h * 31 + letra.charCodeAt(0)) >>> 0
  return h
}

// A cor da camisa vem do projeto: os agentes do mesmo projeto vestem a mesma cor.
const CAMISAS = ['#e76f51', '#2a9d8f', '#e9c46a', '#8ab17d', '#5e60ce', '#f4a261', '#48cae4', '#ef476f', '#06d6a0', '#c77dff']
const corDoProjeto = (nome: string) => CAMISAS[espalhar(nome) % CAMISAS.length] ?? CAMISAS[0]!

// Os assistentes vestem uma cor só deles, que não é a da Central nem a de projeto nenhum.
const COR_DO_ASSISTENTE = '#577590'

// O que o balão de um assistente diz em cada estado.
export const falaDoAjudante = (a: Ajudante) => {
  if (a.estado === 'trabalhando') return a.passo || 'trabalhando'
  if (a.estado === 'pronto') return '✓ pronto'
  if (a.estado === 'falhou') return '✗ deu erro'
  return 'cancelado'
}

// Quem trabalha vem primeiro; entre iguais, o mais antigo primeiro.
const ORDEM_DO_AJUDANTE = { trabalhando: 0, falhou: 1, pronto: 2, cancelado: 3 } as const
export const ordenarAjudantes = (lista: readonly Ajudante[]) =>
  [...lista].sort((a, b) => ORDEM_DO_AJUDANTE[a.estado] - ORDEM_DO_AJUDANTE[b.estado] || a.inicio - b.inicio)

const ret = (x: number, y: number, l: number, a: number, cor: string, extra = '') =>
  `<rect x="${x}" y="${y}" width="${l}" height="${a}" fill="${cor}"${extra ? ` ${extra}` : ''}/>`

// Quem terminou e espera a pasta ficar livre para juntar o trabalho.
const isParaJuntar = (t: Trabalho) => t.estado === 'pronto' && t.nota === 'esperando para juntar ao projeto'

// O que o balão diz em cada estado.
const fala = (t: Trabalho) => {
  if (t.estado === 'trabalhando') return t.passo || 'trabalhando'
  if (t.estado === 'na fila') return '🕓 esperando a vez'
  if (t.estado === 'juntando') return '🔀 juntando ao projeto'
  if (isParaJuntar(t)) return '🔀 p/ juntar'
  if (t.estado === 'pronto') return t.nota === 'juntado ao projeto' ? '✓ juntado ao projeto' : '✓ pronto'
  if (t.estado === 'falhou') return '✗ deu erro'
  if (t.estado === 'perdido') return '⚠ parou sem terminar'
  return 'cancelado'
}

// A luz do notebook e a borda do balão: a cor do estado; quem espera para
// juntar fica com a cor de "juntando" (roxo), como no painel original.
const luzDo = (t: Trabalho) => (isParaJuntar(t) ? COR_DO_ESTADO.juntando : COR_DO_ESTADO[t.estado])

const balao = (cx: number, topo: number, texto: string, cor: string, isAnimado: boolean) => {
  const dito = escapar(cortar(texto, 24))
  const largura = Math.min(CELULA_L - 8, Math.max(56, cortar(texto, 24).length * 6.4 + 16))
  const x = cx - largura / 2
  const flutua = isAnimado
    ? `<animateTransform attributeName="transform" type="translate" values="0 0;0 -2;0 0" dur="2.4s" repeatCount="indefinite"/>`
    : ''
  return `<g>${flutua}
    <rect x="${x}" y="${topo}" width="${largura}" height="20" rx="6" fill="#f6f2e9" stroke="${cor}" stroke-width="1.5"/>
    <path d="M ${cx - 5} ${topo + 20} L ${cx} ${topo + 26} L ${cx + 5} ${topo + 20} Z" fill="#f6f2e9" stroke="${cor}" stroke-width="1.5"/>
    <rect x="${cx - 5}" y="${topo + 18}" width="10" height="3" fill="#f6f2e9"/>
    <text x="${cx}" y="${topo + 14}" text-anchor="middle" font-family="Consolas, Menlo, monospace" font-size="11" fill="#2a2a2a">${dito}</text>
  </g>`
}

// A plaquinha presa na frente da mesa do bonequinho: o que ele foi fazer, em
// poucas palavras. (cx, y) são o meio da mesa e o topo do bonequinho, como em
// `pessoa`. Texto comprido é cortado e a plaquinha nunca passa da mesa.
const LARGURA_DA_PLACA = 26 * U - 6
const LETRA_DA_PLACA = 6.05 // largura de uma letra da fonte da plaquinha
const placa = (cx: number, y: number, texto: string) => {
  const dito = cortarPlaca(texto)
  if (!dito) return ''
  const caberia = Math.min(dito.length, LETRAS_DA_PLACA) * LETRA_DA_PLACA
  const largura = Math.min(LARGURA_DA_PLACA, Math.round(caberia + 14))
  const espacoDoTexto = largura - 14
  // Se a fonte da tela for mais larga, o texto se aperta para caber.
  const ajuste = caberia > espacoDoTexto ? ` textLength="${espacoDoTexto}" lengthAdjust="spacing"` : ''
  const x = cx - largura / 2
  const topo = y + 13 * U
  return `<g>
    <rect x="${x}" y="${topo}" width="${largura}" height="14" rx="2" fill="#f3e6c4" stroke="#3b2716" stroke-width="1"/>
    <rect x="${x + 3}" y="${topo + 6}" width="2" height="2" fill="#8a6a3f"/>
    <rect x="${x + largura - 5}" y="${topo + 6}" width="2" height="2" fill="#8a6a3f"/>
    <text x="${cx}" y="${topo + 10.5}" text-anchor="middle" font-family="Consolas, Menlo, monospace" font-size="10" font-weight="700" fill="#2b1d14"${ajuste}>${escapar(dito)}</text>
  </g>`
}

// A barra de progresso embaixo do nome do agente: a parte cheia na cor da
// camisa dele, e ao lado quanto já foi e quanto falta. Passou do costume, ela
// para quase no fim, em laranja. Sem histórico do projeto, um pedacinho corre
// de um lado para o outro: só diz que ele está trabalhando. (cx, y) são o meio
// da mesa e o topo do bonequinho, como em `pessoa`; quem tem a etiqueta
// "paralelo" ganha a barra logo abaixo dela.
const LARGURA_DA_BARRA = 60
const LETRA_DA_BARRA = 5.25 // largura de uma letra do texto da barra
const COR_DE_PASSOU = '#ff9f1c'
const barraDeProgresso = (id: string, cx: number, y: number, isParalelo: boolean, p: Progresso, camisa: string, isAnimado: boolean) => {
  const texto = textoDoProgresso(p)
  const largura = LARGURA_DA_BARRA + 6 + texto.length * LETRA_DA_BARRA
  const x = Math.round(cx - largura / 2)
  const topo = y + (isParalelo ? 121 : 105)
  const trilho = `<rect x="${x}" y="${topo}" width="${LARGURA_DA_BARRA}" height="6" rx="3" fill="#1b1e24" stroke="#3a404c" stroke-width="1"/>`
  let cheio
  if (p.tipo === 'estimado') {
    const parte = Math.max(3, Math.round(LARGURA_DA_BARRA * p.fracao))
    cheio = `<rect x="${x}" y="${topo}" width="${parte}" height="6" rx="3" fill="${p.isPassou ? COR_DE_PASSOU : camisa}"/>`
  } else {
    const pedaco = 16
    const corre = isAnimado
      ? `<animateTransform attributeName="transform" type="translate" values="0 0;${LARGURA_DA_BARRA - pedaco} 0;0 0" dur="1.8s" repeatCount="indefinite"/>`
      : ''
    const meio = isAnimado ? 0 : (LARGURA_DA_BARRA - pedaco) / 2
    cheio = `<g>${corre}<rect x="${x + meio}" y="${topo}" width="${pedaco}" height="6" rx="3" fill="${camisa}"/></g>`
  }
  const legenda = `<text x="${x + LARGURA_DA_BARRA + 6}" y="${topo + 6}" font-family="Consolas, Menlo, monospace" font-size="9.5" fill="#d8d4cc">${escapar(texto)}</text>`
  return `<g class="progresso" data-id="${escapar(id)}" data-tipo="${p.tipo}">${trilho}${cheio}${legenda}</g>`
}

// Um bonequinho sentado atrás da mesa, com o notebook aberto.
// (x, y) é o canto de cima à esquerda do bonequinho; ele mede 12 x 16 "pixels".
const pessoa = (
  x: number,
  y: number,
  semente: number,
  camisa: string,
  luz: string,
  estado: Trabalho['estado'] | 'central',
  isAnimado: boolean,
) => {
  const p = (gx: number, gy: number, gl: number, ga: number, cor: string, extra = '') =>
    ret(x + gx * U, y + gy * U, gl * U, ga * U, cor, extra)
  const pele = PELES[semente % PELES.length] ?? PELES[0]!
  const cabelo = CABELOS[(semente >> 3) % CABELOS.length] ?? CABELOS[0]!
  const isDigitando = isAnimado && (estado === 'trabalhando' || estado === 'juntando' || estado === 'central')
  const piscar = isAnimado
    ? `<animate attributeName="height" values="${U};${U};1;${U}" keyTimes="0;0.92;0.96;1" dur="${3 + (semente % 3)}s" repeatCount="indefinite"/>`
    : ''
  const mao = (gx: number, atraso: number) => {
    const y0 = y + 10.5 * U
    const anima = isDigitando
      ? `<animate attributeName="y" values="${y0};${y0 - 3};${y0}" dur="0.32s" begin="${atraso}s" repeatCount="indefinite"/>`
      : ''
    return `<rect x="${x + gx * U}" y="${y0}" width="${2 * U}" height="${1.5 * U}" fill="${pele}">${anima}</rect>`
  }
  const luzDoNotebook = isAnimado && estado !== 'pronto' && estado !== 'falhou' && estado !== 'perdido' && estado !== 'cancelado'
    ? `<animate attributeName="opacity" values="1;0.45;1" dur="1.6s" repeatCount="indefinite"/>`
    : ''
  const boca =
    estado === 'pronto'
      ? p(5, 5.4, 2, 0.5, '#7a3b2e')
      : estado === 'falhou' || estado === 'perdido'
        ? p(5, 5.7, 2, 0.4, '#7a3b2e')
        : ''
  const fone =
    estado === 'central'
      ? `${p(1.4, 0.6, 9.2, 0.8, '#30343b')}${p(1, 2.5, 1.2, 2.5, '#30343b')}${p(9.8, 2.5, 1.2, 2.5, '#30343b')}${p(9.8, 5, 0.5, 1.5, '#30343b')}${p(8, 6.3, 2.3, 0.6, '#30343b')}`
      : ''
  return [
    // encosto da cadeira
    p(1, 4, 10, 9, '#23262c'),
    // corpo, braços e pescoço
    p(1, 7, 10, 6, camisa),
    p(5, 6.5, 2, 1, pele),
    p(0, 8, 2, 3.5, camisa),
    p(10, 8, 2, 3.5, camisa),
    // cabeça, cabelo e rosto
    p(2, 1, 8, 6, pele),
    p(2, 0, 8, 2, cabelo),
    p(2, 1, 1, 3, cabelo),
    p(9, 1, 1, 3, cabelo),
    `<rect x="${x + 4 * U}" y="${y + 3.4 * U}" width="${U}" height="${U}" fill="#1b1b1b">${piscar}</rect>`,
    `<rect x="${x + 7 * U}" y="${y + 3.4 * U}" width="${U}" height="${U}" fill="#1b1b1b">${piscar}</rect>`,
    boca,
    fone,
    // mesa
    ret(x - 7 * U, y + 11.5 * U, 26 * U, 1.2 * U, '#9c6b43'),
    ret(x - 7 * U, y + 12.7 * U, 26 * U, 3.3 * U, '#7a5233'),
    ret(x - 6 * U, y + 16 * U, U, 2 * U, '#5e3f27'),
    ret(x + 17 * U, y + 16 * U, U, 2 * U, '#5e3f27'),
    // notebook (a tampa virada para nós) e as mãos no teclado
    p(3.2, 7.2, 5.6, 4.3, '#c9ccd1'),
    p(3.6, 7.6, 4.8, 3.5, '#aeb2b8'),
    `<rect x="${x + 5.5 * U}" y="${y + 8.8 * U}" width="${U}" height="${U}" rx="2" fill="${luz}">${luzDoNotebook}</rect>`,
    p(2.6, 11.3, 6.8, 0.5, '#8d9097'),
    mao(1.2, 0),
    mao(8.8, 0.16),
  ].join('')
}

const salaVazia = (altura: number) => {
  const janelas = [40, 180, 320, 460]
    .map(
      jx =>
        `${ret(jx, 12, 54, 34, '#2f4a63')}${ret(jx + 3, 15, 23, 28, '#7fb3e0')}${ret(jx + 28, 15, 23, 28, '#7fb3e0')}` +
        ret(jx + 3, 15, 48, 6, '#a9cdee', 'opacity="0.5"'),
    )
    .join('')
  const tabuas = Array.from({ length: Math.ceil((altura - PAREDE) / 18) }, (_, i) =>
    ret(0, PAREDE + i * 18, LARGURA, 1, '#262a30'),
  ).join('')
  const planta = `${ret(500, PAREDE - 6, 18, 16, '#8a5a3b')}<circle cx="509" cy="${PAREDE - 14}" r="11" fill="#3f8f4f"/><circle cx="502" cy="${PAREDE - 20}" r="7" fill="#4fa95f"/><circle cx="516" cy="${PAREDE - 22}" r="6" fill="#4fa95f"/>`
  return [
    ret(0, 0, LARGURA, altura, '#2c3038'),
    ret(0, 0, LARGURA, PAREDE, '#3a404c'),
    janelas,
    ret(0, PAREDE - 4, LARGURA, 4, '#2a2e36'),
    tabuas,
    planta,
  ].join('')
}

/**
 * Desenha a sala com os agentes, como no painel original. Na fileira de cima
 * ficam a Central e, ao lado dela, a mesa do Assistente: o primeiro assistente
 * que a central chamou, ou a mesa "livre" quando não há nenhum. Os outros
 * assistentes sentam nas mesas de baixo, antes dos agentes dos projetos, iguais
 * a eles. Os que estão trabalhando vêm primeiro; cabem nove, e o resto vira um
 * "+N" no canto. Cada agente de projeto que trabalha ganha a barra de
 * progresso embaixo do nome, pela hora (`tempo.agora`) e pelo histórico do projeto.
 */
export const desenharSala = (
  lista: readonly Trabalho[],
  isAnimado = true,
  falaDaCentral?: string,
  ajudantes: readonly Ajudante[] = [],
  placaDaCentral = '',
  tempo: { agora: number; duracoes: Duracoes } = { agora: Date.now(), duracoes: {} },
) => {
  const ordem = { trabalhando: 0, juntando: 1, 'na fila': 2, falhou: 3, perdido: 3, pronto: 4, cancelado: 5 } as const
  const assistentes = ordenarAjudantes(ajudantes)
  const [primeiro, ...outros] = assistentes
  const projetos = [...lista].sort((a, b) => ordem[a.estado] - ordem[b.estado])
  const naGrade: ({ tipo: 'ajudante'; a: Ajudante } | { tipo: 'trabalho'; t: Trabalho })[] = [
    ...outros.map(a => ({ tipo: 'ajudante' as const, a })),
    ...projetos.map(t => ({ tipo: 'trabalho' as const, t })),
  ]
  const sentados = naGrade.slice(0, MAXIMO)
  const sobra = naGrade.length - sentados.length
  const linhas = Math.max(1, Math.ceil(sentados.length / COLUNAS))
  const yProjetos = PAREDE + LINHA_DA_CENTRAL
  const altura = yProjetos + linhas * CELULA_A + 8
  const trabalhando = lista.filter(t => t.estado === 'trabalhando' || t.estado === 'juntando').length

  // A mesa da central, com fone: é com ela que você conversa. Na chamada de
  // voz, o balão dela diz se está ouvindo, pensando ou falando. As duas mesas
  // da fileira de cima ficam afastadas o bastante para os balões não se tocarem.
  const cxCentral = LARGURA / 2 - 90
  const yCentral = PAREDE + 52
  const central = [
    balao(
      cxCentral,
      yCentral - 34,
      falaDaCentral ??
        (trabalhando === 0 ? 'tudo tranquilo' : `${trabalhando} ${trabalhando === 1 ? 'agente trabalhando' : 'agentes trabalhando'}`),
      falaDaCentral ? '#4aa3ff' : '#e07a5f',
      isAnimado,
    ),
    pessoa(cxCentral - 6 * U, yCentral, 7, '#e07a5f', '#e07a5f', 'central', isAnimado),
    placa(cxCentral, yCentral, placaDaCentral),
    `<text x="${cxCentral}" y="${yCentral + 19 * U + 2}" text-anchor="middle" font-family="Segoe UI, sans-serif" font-size="12" font-weight="700" fill="#f0ede8">Central</text>`,
  ].join('')

  // A mesa de um assistente: o bonequinho com a cor dos assistentes, o balão
  // com o que ele faz, a plaquinha com a tarefa e o nome "Assistente".
  const mesaDoAjudante = (a: Ajudante, cx: number, y: number) => {
    const luz = COR_DO_ESTADO[a.estado]
    const rotulo = `<text x="${cx}" y="${y + 19 * U + 2}" text-anchor="middle" font-family="Segoe UI, sans-serif" font-size="12" font-weight="700" fill="#f0ede8">Assistente</text>`
    return `<g class="assistente" data-id="${escapar(a.id)}"${a.estado === 'cancelado' ? ' opacity="0.45"' : ''}>${balao(cx, y - 34, falaDoAjudante(a), luz, isAnimado && a.estado === 'trabalhando')}${pessoa(cx - 6 * U, y, espalhar(a.id), COR_DO_ASSISTENTE, luz, a.estado, isAnimado)}${placa(cx, y, placaDoAjudante(a))}${rotulo}</g>`
  }

  // Ao lado da Central: o primeiro assistente, ou a mesa livre, parada.
  const cxAssistente = LARGURA / 2 + 90
  const ladoDaCentral = primeiro
    ? mesaDoAjudante(primeiro, cxAssistente, yCentral)
    : [
        balao(cxAssistente, yCentral - 34, 'livre', COR_DO_ASSISTENTE, false),
        pessoa(cxAssistente - 6 * U, yCentral, 20, COR_DO_ASSISTENTE, COR_DO_ESTADO['na fila'], 'pronto', isAnimado),
        `<text x="${cxAssistente}" y="${yCentral + 19 * U + 2}" text-anchor="middle" font-family="Segoe UI, sans-serif" font-size="12" font-weight="700" fill="#f0ede8">Assistente</text>`,
      ].join('')

  const mesas = sentados
    .map((item, i) => {
      const coluna = i % COLUNAS
      const linha = Math.floor(i / COLUNAS)
      const cx = coluna * CELULA_L + CELULA_L / 2
      const y = yProjetos + linha * CELULA_A + 40
      if (item.tipo === 'ajudante') return mesaDoAjudante(item.a, cx, y)
      const t = item.t
      const cor = corDoProjeto(t.nome)
      const luz = luzDo(t)
      const isApagado = t.estado === 'cancelado'
      const rotulo = `<text x="${cx}" y="${y + 19 * U + 2}" text-anchor="middle" font-family="Segoe UI, sans-serif" font-size="12" font-weight="700" fill="#f0ede8">${escapar(cortar(t.nome, 22))}</text>`
      const etiqueta = t.isParalelo
        ? `<rect x="${cx - 28}" y="${y + 19 * U + 7}" width="56" height="14" rx="7" fill="${cor}" opacity="0.85"/><text x="${cx}" y="${y + 19 * U + 17}" text-anchor="middle" font-family="Segoe UI, sans-serif" font-size="9.5" fill="#111">paralelo</text>`
        : ''
      const progresso = progressoDo(t, tempo.agora, tempo.duracoes)
      const barra = progresso ? barraDeProgresso(t.id, cx, y, t.isParalelo, progresso, cor, isAnimado) : ''
      return `<g${isApagado ? ' opacity="0.45"' : ''}>${balao(cx, y - 34, fala(t), luz, isAnimado && t.estado === 'trabalhando')}${pessoa(cx - 6 * U, y, espalhar(t.id), cor, luz, t.estado, isAnimado)}${placa(cx, y, placaDoTrabalho(t))}${rotulo}${etiqueta}${barra}</g>`
    })
    .join('')

  const vazio =
    sentados.length === 0
      ? `<text x="${LARGURA / 2}" y="${yProjetos + 80}" text-anchor="middle" font-family="Segoe UI, sans-serif" font-size="13" fill="#9aa0a6">Nenhum agente nos projetos agora.</text>`
      : ''
  const mais =
    sobra > 0
      ? `<text x="${LARGURA - 12}" y="${altura - 12}" text-anchor="end" font-family="Segoe UI, sans-serif" font-size="12" fill="#9aa0a6">+${sobra} agentes</text>`
      : ''

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${LARGURA}" height="${altura}" viewBox="0 0 ${LARGURA} ${altura}" shape-rendering="crispEdges">${salaVazia(altura)}${central}${ladoDaCentral}${mesas}${vazio}${mais}</svg>`
  return { svg, altura, largura: LARGURA }
}
