// A sala da central: cada agente é um bonequinho na mesa dele, digitando
// enquanto trabalha, com um balão dizendo o que está fazendo. Desenhada em SVG,
// com animação, para as telas que mostram figuras (o app e o VS Code).

import type { Trabalho } from '../types'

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

const ret = (x: number, y: number, l: number, a: number, cor: string, extra = '') =>
  `<rect x="${x}" y="${y}" width="${l}" height="${a}" fill="${cor}"${extra ? ` ${extra}` : ''}/>`

// Quanto tempo sem sinal do agente até a central avisar que ele está PARADO.
export const PARADO_APOS_MS = 10 * 60_000

// Está trabalhando, mas não faz nada há muito tempo.
export const estaParado = (t: Trabalho, agora: number) =>
  (t.estado === 'trabalhando' || t.estado === 'juntando') &&
  t.ultimaAtividade !== undefined &&
  agora - t.ultimaAtividade > PARADO_APOS_MS

export const minutosParado = (t: Trabalho, agora: number) =>
  Math.floor((agora - (t.ultimaAtividade ?? agora)) / 60_000)

// Sem histórico suficiente, a barra usa 10 minutos; com 3 pedidos ou mais, a mediana deles.
export const MEDIA_PADRAO_MS = 10 * 60_000
const MINIMO_PARA_MEDIA = 3
const TETO_DA_BARRA = 0.95

const mediana = (valores: readonly number[]) => {
  const ordenados = [...valores].sort((a, b) => a - b)
  const meio = Math.floor(ordenados.length / 2)
  return ordenados.length % 2 ? ordenados[meio]! : (ordenados[meio - 1]! + ordenados[meio]!) / 2
}

// Quanto do pedido já passou, pela média dos pedidos anteriores do mesmo projeto.
export const estimativa = (duracoes: readonly number[] = [], decorrido: number) => {
  const isEstimada = duracoes.length >= MINIMO_PARA_MEDIA
  const media = isEstimada ? mediana(duracoes) : MEDIA_PADRAO_MS
  const passou = decorrido > media
  const fracao = passou ? TETO_DA_BARRA : Math.max(0, Math.min(TETO_DA_BARRA, decorrido / media))
  return { media, fracao, passou, isEstimada }
}

const formatarMinutos = (ms: number) => `~${Math.max(1, Math.round(ms / 60_000))} min`

// A mesma barra em texto, para a faixa do chat: ▰▰▰▱▱ 50% · faltam ~2 min.
export const barraEmTexto = (t: Trabalho, agora: number, duracoes: Record<string, number[]> = {}) => {
  const decorrido = agora - (t.iniciadoEm ?? agora)
  const est = estimativa(duracoes[t.pasta], decorrido)
  const cheios = Math.round(est.fracao * 10)
  const barra = '▰'.repeat(cheios) + '▱'.repeat(10 - cheios)
  const quanto = est.passou
    ? 'passou da média'
    : `${Math.round(est.fracao * 100)}% · faltam ${formatarMinutos(Math.max(0, est.media - decorrido))}`
  return `${barra} ${quanto}${est.isEstimada ? '' : ' (padrão)'}`
}

// A faixa de cima da sala: uma barra por agente que está trabalhando.
const TOPO_DA_BARRA = 40
const MAXIMO_DE_BARRAS = 2
const VERDE_DA_BARRA = '#2ea043'
const faixaDeProgresso = (
  trabalhando: readonly Trabalho[],
  agora: number,
  duracoes: Record<string, number[]>,
) => {
  const visiveis = trabalhando.slice(0, MAXIMO_DE_BARRAS)
  const linhas = visiveis.map((t, i) => {
    const y = 10 + i * 18
    const decorrido = agora - (t.iniciadoEm ?? agora)
    const est = estimativa(duracoes[t.pasta], decorrido)
    const largura = 220
    const cor = VERDE_DA_BARRA
    const texto = est.passou
      ? 'passou da média'
      : `${Math.round(est.fracao * 100)}% · faltam ${formatarMinutos(Math.max(0, est.media - decorrido))}`
    return `<g data-progresso="${escapar(t.id)}">
      <text x="12" y="${y + 9}" font-family="Segoe UI, sans-serif" font-size="11" font-weight="700" fill="#f0ede8">${escapar(cortar(t.nome, 20))}</text>
      <rect x="170" y="${y}" width="${largura}" height="10" rx="5" fill="#1b1e24"/>
      <rect x="170" y="${y}" width="${Math.round(largura * est.fracao)}" height="10" rx="5" fill="${cor}"/>
      <text x="${170 + largura + 10}" y="${y + 9}" font-family="Consolas, Menlo, monospace" font-size="11" fill="#d8d4cc">${escapar(texto)}${est.isEstimada ? '' : ' (padrão)'}</text>
    </g>`
  })
  const sobra = trabalhando.length - visiveis.length
  const mais =
    sobra > 0
      ? `<text x="${LARGURA - 12}" y="${TOPO_DA_BARRA - 8}" text-anchor="end" font-family="Segoe UI, sans-serif" font-size="11" fill="#9aa0a6">+${sobra}</text>`
      : ''
  return `${ret(0, 0, LARGURA, TOPO_DA_BARRA, '#23272e')}${linhas.join('')}${mais}`
}

// O que o balão diz em cada estado.
const fala = (t: Trabalho, agora: number) => {
  if (estaParado(t, agora)) return `⚠ PARADO há ${minutosParado(t, agora)} min`
  if (t.estado === 'trabalhando') return t.passo || 'trabalhando'
  if (t.estado === 'na fila') return '🕓 esperando a vez'
  if (t.estado === 'juntando') return '🔀 juntando ao projeto'
  if (t.estado === 'pronto') return t.nota === 'juntado ao projeto' ? '✓ juntado ao projeto' : '✓ pronto'
  if (t.estado === 'falhou') return '✗ deu erro'
  return 'cancelado'
}

// O "!" vermelho que pisca ao lado do boneco parado.
const alertaParado = (id: string, cx: number, cy: number, isAnimado: boolean) =>
  `<g data-parado="${escapar(id)}"><circle cx="${cx}" cy="${cy}" r="13" fill="#ff3b30" stroke="#fff" stroke-width="2">${
    isAnimado ? `<animate attributeName="opacity" values="1;0.35;1" dur="1s" repeatCount="indefinite"/>` : ''
  }</circle><text x="${cx}" y="${cy + 6}" text-anchor="middle" font-family="Segoe UI, sans-serif" font-size="18" font-weight="800" fill="#fff">!</text></g>`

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
  const luzDoNotebook = isAnimado && estado !== 'pronto' && estado !== 'falhou' && estado !== 'cancelado'
    ? `<animate attributeName="opacity" values="1;0.45;1" dur="1.6s" repeatCount="indefinite"/>`
    : ''
  const boca =
    estado === 'pronto' ? p(5, 5.4, 2, 0.5, '#7a3b2e') : estado === 'falhou' ? p(5, 5.7, 2, 0.4, '#7a3b2e') : ''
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


// A resposta de um agente (ou da central) espera uma resposta sua: termina em
// pergunta, ou pede que você decida ou confirme.
export const pareceQuePergunta = (texto: string) => {
  const fim = texto.trim().split(/\n+/).slice(-8).join(' ')
  return fim.includes('?') || /\b(confirmo|responda|me diga|você decide|preciso de você)\b/i.test(fim)
}

// Terminou bem e não deixou nada pendente: o bonequinho pode sair da sala sozinho.
// Quem falhou fica na tela; quem espera para juntar ao projeto, ou não conseguiu
// guardar as mudanças, também fica.
const NOTAS_PENDENTES = ['esperando para juntar ao projeto', 'não deu para guardar as mudanças']
export const terminouBem = (t: { estado: string; nota: string }) => t.estado === 'pronto' && !NOTAS_PENDENTES.includes(t.nota)

// A mesa sem ninguém: a cadeira vazia e o notebook fechado.
const mesaVazia = (x: number, y: number) =>
  [
    ret(x + 1 * U, y + 4 * U, 10 * U, 9 * U, '#23262c'),
    ret(x - 7 * U, y + 11.5 * U, 26 * U, 1.2 * U, '#9c6b43'),
    ret(x - 7 * U, y + 12.7 * U, 26 * U, 3.3 * U, '#7a5233'),
    ret(x - 6 * U, y + 16 * U, U, 2 * U, '#5e3f27'),
    ret(x + 17 * U, y + 16 * U, U, 2 * U, '#5e3f27'),
    ret(x + 3.2 * U, y + 10.4 * U, 5.6 * U, 1.1 * U, '#c9ccd1'),
  ].join('')

// O bonequinho que saiu da mesa e dança na frente dela: pula de um lado para o
// outro, com os braços para cima e a boca aberta.
const bonecoDancando = (x: number, y: number, semente: number, camisa: string, isAnimado: boolean) => {
  const p = (gx: number, gy: number, gl: number, ga: number, cor: string, extra = '') =>
    ret(x + gx * U, y + gy * U, gl * U, ga * U, cor, extra)
  const pele = PELES[semente % PELES.length] ?? PELES[0]!
  const cabelo = CABELOS[(semente >> 3) % CABELOS.length] ?? CABELOS[0]!
  const pulo = isAnimado
    ? `<animateTransform attributeName="transform" type="translate" values="0 0;14 -16;28 0;14 -16;0 0;-14 -16;-28 0;-14 -16;0 0" dur="1.6s" repeatCount="indefinite"/>`
    : ''
  const braco = (gx: number, giro: number) => {
    const cx = x + (gx + 1) * U
    const cy = y + 8 * U
    const mexe = isAnimado
      ? `<animateTransform attributeName="transform" type="rotate" values="${-giro} ${cx} ${cy};${giro} ${cx} ${cy};${-giro} ${cx} ${cy}" dur="0.4s" repeatCount="indefinite"/>`
      : ''
    return `<g>${mexe}${ret(x + gx * U, y + 3.5 * U, 2 * U, 5 * U, camisa)}${ret(x + gx * U, y + 2.5 * U, 2 * U, 1.2 * U, pele)}</g>`
  }
  const perna = (gx: number, atraso: number) => {
    const mexe = isAnimado
      ? `<animate attributeName="height" values="${6 * U};${4.5 * U};${6 * U}" dur="0.4s" begin="${atraso}s" repeatCount="indefinite"/>`
      : ''
    return `<rect x="${x + gx * U}" y="${y + 13 * U}" width="${3 * U}" height="${6 * U}" fill="#2b3340">${mexe}</rect>`
  }
  return `<g data-danca="1">${pulo}${[
    braco(-1, 28),
    braco(11, 28),
    p(1, 7, 10, 6, camisa),
    p(5, 6.5, 2, 1, pele),
    perna(2.5, 0),
    perna(6.5, 0.2),
    p(2, 1, 8, 6, pele),
    p(2, 0, 8, 2, cabelo),
    p(2, 1, 1, 3, cabelo),
    p(9, 1, 1, 3, cabelo),
    p(4, 3.4, 1, 1, '#1b1b1b'),
    p(7, 3.4, 1, 1, '#1b1b1b'),
    p(4.5, 5, 3, 1.2, '#7a3b2e'),
  ].join('')}</g>`
}

// A sala vira discoteca: luz que troca de cor, holofotes e a bola de espelhos.
const disco = (altura: number, isAnimado: boolean) => {
  const cores = '#ff2d95;#2dd4ff;#ffe600;#7cff3d;#b07cff;#ff2d95'
  const luz = isAnimado
    ? `<animate attributeName="fill" values="${cores}" dur="1.2s" repeatCount="indefinite"/><animate attributeName="opacity" values="0.3;0.08;0.3" dur="0.6s" repeatCount="indefinite"/>`
    : ''
  const holofote = (cx: number, cor: string, atraso: number) =>
    `<polygon points="${cx},0 ${cx - 46},${altura} ${cx + 46},${altura}" fill="${cor}" opacity="0.1">${
      isAnimado ? `<animate attributeName="opacity" values="0;0.2;0" dur="1.2s" begin="${atraso}s" repeatCount="indefinite"/>` : ''
    }</polygon>`
  const brilho = (dx: number, atraso: number) =>
    `<rect x="${LARGURA / 2 + dx}" y="${14 + Math.abs(dx) / 2}" width="3" height="3" fill="#fff">${
      isAnimado ? `<animate attributeName="opacity" values="1;0;1" dur="0.5s" begin="${atraso}s" repeatCount="indefinite"/>` : ''
    }</rect>`
  return `<g data-disco="1" pointer-events="none"><rect x="0" y="0" width="${LARGURA}" height="${altura}" fill="#ff2d95" opacity="0.2">${luz}</rect>${
    holofote(90, '#2dd4ff', 0) + holofote(270, '#ffe600', 0.4) + holofote(450, '#ff2d95', 0.8)
  }<line x1="${LARGURA / 2}" y1="0" x2="${LARGURA / 2}" y2="6" stroke="#8a8f98" stroke-width="2"/><circle cx="${LARGURA / 2}" cy="14" r="10" fill="#cfd8e3"/>${
    brilho(-14, 0) + brilho(10, 0.2) + brilho(-6, 0.35) + brilho(18, 0.1)
  }</g>`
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
 * Desenha a sala com os agentes. Os que estão trabalhando vêm primeiro; cabem
 * nove, e o resto vira um "+N" no canto.
 */
export const desenharSala = (
  lista: readonly Trabalho[],
  isAnimado = true,
  falaDaCentral?: string,
  agora = Date.now(),
  isAguardando = false,
  duracoes: Record<string, number[]> = {},
) => {
  const ordem = { trabalhando: 0, juntando: 1, 'na fila': 2, falhou: 3, pronto: 4, cancelado: 5 } as const
  const agentes = [...lista].sort((a, b) => ordem[a.estado] - ordem[b.estado]).slice(0, MAXIMO)
  const sobra = lista.length - agentes.length
  const linhas = Math.max(1, Math.ceil(agentes.length / COLUNAS))
  const emTrabalho = lista.filter(t => t.estado === 'trabalhando' && t.iniciadoEm !== undefined)
  const topo = emTrabalho.length ? TOPO_DA_BARRA : 0
  const altura = PAREDE + LINHA_DA_CENTRAL + linhas * CELULA_A + 8
  const trabalhando = lista.filter(t => t.estado === 'trabalhando' || t.estado === 'juntando').length
  const parados = lista.filter(t => estaParado(t, agora)).length

  // A mesa da central, no meio, com fone: é com ela que você conversa. Na
  // chamada de voz, o balão dela diz se está ouvindo, pensando ou falando.
  const cxCentral = LARGURA / 2
  const yCentral = PAREDE + 52
  const central = [
    balao(
      cxCentral,
      yCentral - 34,
      falaDaCentral ??
        (isAguardando
          ? '💃 preciso de você!'
          : parados > 0
          ? `⚠ ${parados} PARADO${parados > 1 ? 'S' : ''}`
          : trabalhando === 0
            ? 'tudo tranquilo'
            : `${trabalhando} ${trabalhando === 1 ? 'agente trabalhando' : 'agentes trabalhando'}`),
      falaDaCentral ? '#4aa3ff' : isAguardando ? '#ff2d95' : parados > 0 ? '#ff3b30' : '#e07a5f',
      isAnimado,
    ),
    isAguardando
      ? `${mesaVazia(cxCentral - 6 * U, yCentral)}${bonecoDancando(cxCentral - 6 * U, yCentral + 2 * U, 7, '#e07a5f', isAnimado)}`
      : pessoa(cxCentral - 6 * U, yCentral, 7, '#e07a5f', '#e07a5f', 'central', isAnimado),
    `<text x="${cxCentral}" y="${yCentral + 19 * U + 2}" text-anchor="middle" font-family="Segoe UI, sans-serif" font-size="12" font-weight="700" fill="#f0ede8">Central</text>`,
  ].join('')

  const mesas = agentes
    .map((t, i) => {
      const coluna = i % COLUNAS
      const linha = Math.floor(i / COLUNAS)
      const cx = coluna * CELULA_L + CELULA_L / 2
      const y = PAREDE + LINHA_DA_CENTRAL + linha * CELULA_A + 40
      const cor = corDoProjeto(t.nome)
      const isParado = estaParado(t, agora)
      const luz = isParado ? '#ff3b30' : COR_DO_ESTADO[t.estado]
      const isApagado = t.estado === 'cancelado'
      const rotulo = `<text x="${cx}" y="${y + 19 * U + 2}" text-anchor="middle" font-family="Segoe UI, sans-serif" font-size="12" font-weight="700" fill="#f0ede8">${escapar(cortar(t.nome, 22))}</text>`
      const etiqueta = t.isParalelo
        ? `<rect x="${cx - 28}" y="${y + 19 * U + 7}" width="56" height="14" rx="7" fill="${cor}" opacity="0.85"/><text x="${cx}" y="${y + 19 * U + 17}" text-anchor="middle" font-family="Segoe UI, sans-serif" font-size="9.5" fill="#111">paralelo</text>`
        : ''
      const isDancando = t.estado === 'pronto' && t.aguardaVoce === true
      const quem = isDancando
        ? `${mesaVazia(cx - 6 * U, y)}${bonecoDancando(cx - 6 * U, y + 2 * U, espalhar(t.id), cor, isAnimado)}`
        : pessoa(cx - 6 * U, y, espalhar(t.id), cor, luz, t.estado, isAnimado && !isParado)
      const dito = isDancando ? '💃 espera você!' : fala(t, agora)
      return `<g${isApagado ? ' opacity="0.45"' : ''}>${balao(cx, y - 34, dito, isDancando ? '#ff2d95' : luz, isAnimado && (isDancando || (t.estado === 'trabalhando' && !isParado)))}${quem}${isParado ? alertaParado(t.id, cx + 6 * U + 16, y + 4, isAnimado) : ''}${rotulo}${etiqueta}</g>`
    })
    .join('')

  const vazio =
    agentes.length === 0
      ? `<text x="${LARGURA / 2}" y="${PAREDE + LINHA_DA_CENTRAL + 80}" text-anchor="middle" font-family="Segoe UI, sans-serif" font-size="13" fill="#9aa0a6">Nenhum agente nos projetos agora.</text>`
      : ''
  const mais =
    sobra > 0
      ? `<text x="${LARGURA - 12}" y="${altura - 12}" text-anchor="end" font-family="Segoe UI, sans-serif" font-size="12" fill="#9aa0a6">+${sobra} agentes</text>`
      : ''

  const temDanca = isAguardando || agentes.some(t => t.estado === 'pronto' && t.aguardaVoce === true)

  const barra = topo ? faixaDeProgresso(emTrabalho, agora, duracoes) : ''
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${LARGURA}" height="${altura + topo}" viewBox="0 0 ${LARGURA} ${altura + topo}" shape-rendering="crispEdges">${barra}<g transform="translate(0 ${topo})">${salaVazia(altura)}${central}${mesas}${vazio}${mais}${temDanca ? disco(altura, isAnimado) : ''}</g></svg>`
  return { svg, altura: altura + topo, largura: LARGURA }
}
