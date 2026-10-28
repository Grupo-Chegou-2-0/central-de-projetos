import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On } from 'claude-code'

import type { Trabalho } from '../types'
import { cortarPlaca, lerPlaca, placaRapida } from './placa'
import { desenharSala } from './sala'

const PAINEL = {
  plugin: 'central',
  component: 'Pane',
  requestId: 'central',
  props: {
    title: 'Central',
    isFocused: true,
    bodyColumns: 52,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 40 },
    view: {},
  },
} as const

const USO = { input_tokens: 1, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }

// O motor de verdade embaixo da central, só no que ela usa ao iniciar e ao
// mandar um pedido; a IA mais barata responde a plaquinha "Clonar site".
// Os hooks a mais de cada teste vêm antes: o primeiro uso de `$` carrega os mods.
const iniciarCentral = async ($: Engine, on: On) => {
  mock.store(on)
  const relogio = mock.clock(on, { now: 1_000_000 })
  on('session.start', (_$, e) => ({ cwd: e.cwd }))
  on('session.root', () => ({ value: 'C:/central' }))
  on('session.surfaces', () => ({ value: [] }))
  on('env.get', () => ({ value: undefined }))
  on('session.usage', () => ({ value: { startedAt: 0, context: {} as never, rateLimits: [] } }))
  on('session.model', () => ({ value: 'claude-opus-5-5' }))
  on('fs.exists', () => ({ value: true }))
  on('fs.list', () => ({
    value: [
      { name: 'alfa', kind: 'dir', size: 0, mtimeMs: 0, isLink: false },
      { name: 'beta', kind: 'dir', size: 0, mtimeMs: 0, isLink: false },
    ],
  }))
  on('tool.register', (_$, e) => ({ value: { tool: `mcp__central__${e.name}` } }))
  on('command.register', (_$, e) => ({ value: { command: e.name } }))
  on('ui.open', () => ({ value: { isPlaced: true as const } }))
  on('model.complete', (_$, e) => ({
    value: {
      isAnswered: true as const,
      text: e.system?.includes('plaquinha') ? '"Clonar site."' : '{}',
      usage: USO,
    },
  }))
  // O agente do projeto fica trabalhando enquanto o teste olha a sala.
  on('process.spawn', async function* () {
    await relogio.sleep(60 * 60_000)
    return { value: { code: 0, signal: null } }
  })
  await $.session.start({ cwd: 'C:/central', surface: 'desktop', isInteractive: true })
  return relogio
}

test('a plaquinha resume o pedido em poucas palavras, sem saudação nem link', () => {
  expect(placaRapida('clona esse site pra mim https://exemplo.com.br/loja')).toBe('Clona esse site')
  expect(placaRapida('oi, por favor corrige o login do painel')).toBe('Corrige o login')
  expect(placaRapida('arruma o rodapé\n\nRegra fixa da central: use a conta X')).toBe('Arruma o rodapé')
  expect(placaRapida('🎙 liga o site novo')).toBe('Liga o site novo')
  expect(placaRapida('Paralelepipedoextraordinariamente comprido')).toBe('Paralelepipedoextra…')
  expect(cortarPlaca('Corrigir tela de pedidos')).toBe('Corrigir tela de…')
  expect(cortarPlaca('Clonar site')).toBe('Clonar site')
  expect(lerPlaca('"Clonar site."')).toBe('Clonar site')
  expect(lerPlaca('Plaquinha: guardar estudo')).toBe('Guardar estudo')
  expect(lerPlaca('')).toBeUndefined()
})

test('texto comprido é cortado, escapado, e a plaquinha nunca passa da mesa', () => {
  const t: Trabalho = {
    id: 'x1',
    pasta: 'C:/p/alfa',
    nome: 'alfa',
    estado: 'trabalhando',
    passo: 'lendo a.txt',
    resumo: 'qualquer coisa',
    isParalelo: false,
    nota: '',
    placa: 'Refazer <a tela> inteira de pedidos e relatórios do mês',
  }
  const { svg } = desenharSala([t], false)
  const textos = [...svg.matchAll(/font-weight="700" fill="#2b1d14"[^>]*>([^<]*)<\/text>/g)].map(m => m[1] ?? '')
  expect(textos).toHaveLength(1)
  expect(textos[0]).toBe('Refazer &lt;a tela&gt;…')
  const larguras = [...svg.matchAll(/height="14" rx="2" fill="#f3e6c4"/g)]
  expect(larguras).toHaveLength(1)
  for (const m of svg.matchAll(/width="([\d.]+)" height="14" rx="2" fill="#f3e6c4"/g)) {
    expect(Number(m[1])).toBeLessThanOrEqual(124)
  }
  // Sem pedido ainda, a Central e o Assistente ficam sem plaquinha (nada inventado).
  expect(desenharSala([], false).svg).not.toContain('#f3e6c4')
})

test('cada bonequinho de projeto ganha a plaquinha, normal e paralelo, em toda tela', async ($, on) => {
  const relogio = await iniciarCentral($, on)
  const pedido = 'clona esse site pra mim https://exemplo.com'
  const r1 = await $.tool.call({ tool: 'mcp__central__enviar_para_projeto', projeto: 'alfa', pedido } as never)
  expect(String(r1.text ?? r1.result ?? '')).not.toMatch(/não existe|Nenhum projeto/)
  await $.tool.call({
    tool: 'mcp__central__enviar_para_projeto',
    projeto: 'alfa',
    pedido: 'muda a cor do botão de comprar',
    em_paralelo: true,
  } as never)

  // Logo que o pedido chega: o começo dele, limpo.
  for (const surface of ['desktop', 'vscode', 'mobile'] as const) {
    const painel = await $.ui.mount({ ...PAINEL, surface })
    const sala = String((await painel.find({ type: 'Svg' }))?.props.source ?? '')
    expect(sala).toContain('>Clona esse site<')
    expect(sala).toContain('>Muda a cor<')
    // O que já existia continua lá.
    expect(sala).toContain('>Central<')
    expect(sala).toContain('>Assistente<')
    expect(sala).toContain('>alfa<')
    expect(sala).toContain('>paralelo<')
    await painel.unmount()
  }
  const terminal = await $.ui.mount({ ...PAINEL, surface: 'terminal' })
  expect(await terminal.find({ type: 'Text', text: /\[Clona esse site\]/ })).toBeDefined()
  await terminal.unmount()

  // Um instante depois, a IA mais barata troca pelo resumo.
  await relogio.advance(1500)
  const painel = await $.ui.mount({ ...PAINEL, surface: 'desktop' })
  const sala = String((await painel.find({ type: 'Svg' }))?.props.source ?? '')
  expect(sala).toContain('>Clonar site<')
  expect(sala).not.toContain('>Clona esse site<')
  await painel.unmount()
})

test('a plaquinha da Central mostra o último pedido do usuário, e o repasse não troca', async ($, on) => {
  on('prompt.submit', (_$, e) => ({ text: e.text }))
  const relogio = await iniciarCentral($, on)
  const painel = await $.ui.mount({ ...PAINEL, surface: 'desktop' })
  const sala = async () => String((await painel.find({ type: 'Svg' }))?.props.source ?? '')
  expect(await sala()).toContain('>Central<')

  // Como o motor carimba o que o usuário digita na caixa.
  await $.prompt.submit({ text: 'clona esse site pra mim', origin: { kind: 'composer' } } as never)
  expect(await sala()).toContain('>Clona esse site<')
  await relogio.advance(1500)
  expect(await sala()).toContain('>Clonar site<')

  await $.prompt.submit({
    text: '[Resposta do projeto alfa] O Claude do projeto terminou o pedido.',
    origin: { kind: 'plugin', name: 'central' },
  } as never)
  expect(await sala()).toContain('>Clonar site<')
  await painel.unmount()
})

test('a plaquinha do assistente diz a tarefa dele e continua depois que ele termina', async ($, on) => {
  on('agent.spawn', () => ({ model: 'claude-sonnet-5-5', agentId: 'sec1' }))
  on('turn.complete', (_$, e) => ({ text: e.answer }))
  const relogio = await iniciarCentral($, on)
  const painel = await $.ui.mount({ ...PAINEL, surface: 'desktop' })
  const sala = async () => String((await painel.find({ type: 'Svg' }))?.props.source ?? '')

  await $.agent.spawn({
    tool_use_id: 'uso-1',
    prompt: 'Clone o site que o usuário mandou.',
    description: 'clonar o site novo',
    subagentType: 'general-purpose',
    provider: { plugin: 'engine', tier: 'core' },
    parentModel: 'claude-opus-5-5',
    background: true,
    fork: false,
  })
  expect(await sala()).toContain('>Clonar o site novo<')
  expect(await sala()).toContain('>trabalhando<')
  await relogio.advance(1500)
  expect(await sala()).toContain('>Clonar site<')

  // Ele termina: a mesa dele fica na sala, com a plaquinha, até o usuário finalizar.
  await $.turn.complete({ answer: 'feito', durationMs: 10, isAborted: false, turnId: 'turno-sec1', reason: 'answer', agentId: 'sec1' })
  expect(await sala()).toContain('>✓ pronto<')
  expect(await sala()).toContain('>Clonar site<')
  expect(await sala()).not.toContain('>livre<')
  await painel.unmount()
})

test('quem terminou e espera para juntar mostra "p/ juntar" no balão, na cor de juntar', () => {
  const t: Trabalho = {
    id: 'p1',
    pasta: 'C:/p/alfa',
    nome: 'alfa',
    estado: 'pronto',
    passo: '',
    resumo: 'copiar adspower',
    isParalelo: true,
    nota: 'esperando para juntar ao projeto',
  }
  const { svg } = desenharSala([t], false)
  expect(svg).toContain('>🔀 p/ juntar<')
  expect(svg).toContain('stroke="#b07cff"')
  // Depois de juntado, volta ao balão de sempre.
  expect(desenharSala([{ ...t, nota: 'juntado ao projeto' }], false).svg).toContain('>✓ juntado ao projeto<')
})
