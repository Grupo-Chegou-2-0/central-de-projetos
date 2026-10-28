import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On, ProcessRunResult, ProcessSpawnChunk } from 'claude-code'

import type { Trabalho } from '../types'
import { lerLancamento, textoDoSilencio } from './agentes'

const RAIZ = 'C:/Users/SEU-USUARIO/Documentos/Programação'
const CHAVE_DA_SALA = `sala:${RAIZ}`
// A sessão do teste não tem id: a chave dos agentes dela termina vazia.
const CHAVE_DOS_AGENTES = `agentes:${RAIZ}:`
const PASTA_DOS_AGENTES = 'C:/Users/SEU-USUARIO/AppData/Local/CentralDeProjetos/agentes'

const PAINEL = {
  plugin: 'central',
  component: 'Pane',
  requestId: 'central',
  props: {
    title: 'Central',
    isFocused: true,
    bodyColumns: 88,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 40 },
    view: {},
  },
} as const

const USO = { input_tokens: 1, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }

const ok = (stdout = ''): ProcessRunResult => ({ exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false })
const linha = (dado: unknown): ProcessSpawnChunk => ({ stream: 'stdout', text: `${JSON.stringify(dado)}\n` })
const usou = (ferramenta: string, arquivo: string) =>
  linha({ type: 'assistant', session_id: 'sessao', message: { content: [{ type: 'tool_use', name: ferramenta, input: { file_path: arquivo } }] } })
const resultado = (texto: string) => linha({ type: 'result', subtype: 'success', is_error: false, result: texto, session_id: 'sessao' })
const sinal = (parado: number) => linha({ type: 'central_sinal', parado })
const fim = (codigo: number | null = 0) => linha({ type: 'central_fim', codigo })

// Um trabalho como a sala guarda.
const umTrabalho = (id: string, nome: string, mudanca: Partial<Trabalho> = {}): Trabalho => ({
  id,
  pasta: `${RAIZ}/${nome}`,
  nome,
  estado: 'trabalhando',
  passo: '',
  resumo: `pedido ${id}`,
  isParalelo: false,
  nota: '',
  pedido: `pedido ${id}`,
  ...mudanca,
})
const umPedido = (t: Trabalho) => ({ trabalho: { ...t, estado: 'na fila' as const }, pedido: t.pedido ?? '', isNovaConversa: false, isParalelo: false, isAtualizar: true })
const processoDe = (id: string, pid: number) => ({
  pid,
  criado: 77,
  saida: `${PASTA_DOS_AGENTES}/${id}/saida.jsonl`,
  erros: `${PASTA_DOS_AGENTES}/${id}/erros.txt`,
})

type Lancado = { argv: readonly string[]; stdin?: string; env?: Record<string, string> }
type Seguido = { argv: readonly string[] }

// O motor embaixo da central, com o script dos agentes de mentira. `lancar`
// responde o número de processo da vez (4242, 5151...); `seguir` repete o que
// `agente(pid)` escreve. Sem Python, o script não roda e o agente fica preso
// à central (o `process.spawn` dele é o próprio agente, com `preso`).
const iniciarCentral = async (
  $: Engine,
  on: On,
  opcoes: {
    guardado?: Map<string, unknown>
    isSemPython?: boolean
    agente?: (pid: number) => AsyncGenerator<ProcessSpawnChunk, void>
    preso?: () => AsyncGenerator<ProcessSpawnChunk, void>
    lerArquivo?: (caminho: string) => string | undefined
    git?: (args: readonly string[], pasta: string) => ProcessRunResult | undefined
    // As pastas e o que existe nelas, quando o teste precisa (sem isso, tudo existe
    // e toda pasta tem "alfa" e "beta").
    listar?: (caminho: string) => { name: string; kind: 'dir' | 'file' }[]
    existe?: (caminho: string) => boolean
    // Chamado a cada mensagem que a central recebe, antes de ela seguir (pode esperar).
    aoRepassar?: (texto: string) => Promise<void>
  } = {},
) => {
  const guardado = opcoes.guardado ?? new Map<string, unknown>()
  on('store.get', (_$, e) => ({ value: guardado.get(e.key) }))
  on('store.set', (_$, e) => {
    guardado.set(e.key, e.value)
    return { value: undefined }
  })
  on('store.delete', (_$, e) => {
    guardado.delete(e.key)
    return { value: undefined }
  })
  on('store.keys', () => ({ value: [...guardado.keys()] }))
  const relogio = mock.clock(on, { now: 1_000_000 })
  const lancados: Lancado[] = []
  const seguidos: Seguido[] = []
  const parados: (readonly string[])[] = []
  const presos: Lancado[] = []
  const gits: string[] = []
  // O git com a pasta em que rodou ("pasta :: comando"), e os outros programas.
  const gitsComPasta: string[] = []
  const programas: (readonly string[])[] = []
  const enviados: string[] = []
  const avisos: string[] = []
  const pids = [4242, 5151, 6161, 7171, 8181]
  on('session.start', (_$, e) => ({ cwd: e.cwd }))
  on('session.root', () => ({ value: 'C:/central' }))
  on('session.surfaces', () => ({ value: ['desktop'] }))
  on('env.get', () => ({ value: undefined }))
  on('session.usage', () => ({ value: { startedAt: 0, context: {} as never, rateLimits: [] } }))
  on('session.model', () => ({ value: 'claude-opus-5-5' }))
  on('fs.exists', (_$, e) => ({
    value: opcoes.existe ? opcoes.existe(String((e as { path?: string }).path ?? '').replaceAll('\\', '/')) : true,
  }))
  on('fs.read', (_$, e) => {
    // O motor entrega o caminho do jeito do Windows; o teste compara com barras normais.
    const texto = opcoes.lerArquivo?.(String((e as { path?: string }).path ?? '').replaceAll('\\', '/'))
    if (texto === undefined) throw new Error('não existe')
    return { value: texto } as never
  })
  on('fs.list', (_$, e) => {
    const caminho = String((e as { path?: string }).path ?? '').replaceAll('\\', '/')
    if (opcoes.listar && caminho !== RAIZ) {
      return { value: opcoes.listar(caminho).map(item => ({ ...item, size: 0, mtimeMs: 0, isLink: false })) }
    }
    return {
      value: [
        { name: 'alfa', kind: 'dir', size: 0, mtimeMs: 0, isLink: false },
        { name: 'beta', kind: 'dir', size: 0, mtimeMs: 0, isLink: false },
      ],
    }
  })
  on('tool.register', (_$, e) => ({ value: { tool: `mcp__central__${e.name}` } }))
  on('command.register', (_$, e) => ({ value: { command: e.name } }))
  on('ui.open', () => ({ value: { isPlaced: true as const } }))
  on('ui.panes', () => ({ value: [] }))
  on('ui.toast', (_$, e) => {
    avisos.push(e.text)
    return { value: undefined }
  })
  on('prompt.submit', (_$, e) => {
    enviados.push(e.text)
    if (opcoes.aoRepassar) return opcoes.aoRepassar(e.text).then(() => ({ text: e.text }))
    return { text: e.text }
  })
  on('model.complete', () => ({ value: { isAnswered: true as const, text: '{}', usage: USO } }))
  on('process.run', (_$, e) => {
    if (e.argv.includes('lancar')) {
      if (opcoes.isSemPython) throw new Error('py não existe')
      lancados.push({ argv: e.argv, stdin: e.init?.stdin, env: e.init?.env })
      return { value: ok(`{"pid": ${pids[lancados.length - 1]}, "criado": 77, "isForaDoJob": true}\n`) }
    }
    if (e.argv.includes('parar')) parados.push(e.argv)
    // O git da cópia e da junção, como a central o usa (com nome e e-mail da Central na frente).
    if (e.argv[0] === 'git' && e.argv[1] === '-c' && opcoes.git) {
      const args = e.argv.slice(5)
      const pasta = String(e.init?.cwd ?? '').replaceAll('\\', '/')
      gits.push(args.join(' '))
      gitsComPasta.push(`${pasta} :: ${args.join(' ')}`)
      return { value: opcoes.git(args, pasta) ?? ok() }
    }
    if (e.argv[0] === 'git') return { value: { ...ok(), exitCode: 128 } }
    programas.push(e.argv)
    return { value: ok() }
  })
  on('process.spawn', async function* (_$, e) {
    if (e.argv.includes('seguir')) {
      seguidos.push({ argv: e.argv })
      const pid = Number(e.argv[e.argv.indexOf('seguir') + 1])
      if (opcoes.agente) yield* opcoes.agente(pid)
      else {
        yield resultado('Pronto.')
        yield fim()
      }
    } else {
      presos.push({ argv: e.argv, stdin: e.input })
      if (opcoes.preso) yield* opcoes.preso()
      else yield resultado('Pronto.')
    }
    return { value: { code: 0, signal: null } }
  })
  await $.session.start({ cwd: 'C:/central', surface: 'desktop', isInteractive: true })
  return { relogio, lancados, seguidos, parados, presos, gits, gitsComPasta, programas, enviados, avisos, guardado }
}

// O git de um projeto com a cópia paralela e a junção funcionando. `isRamoSalvo`:
// o commit do agente já está no ramo dele; `isSemRamo`: o ramo já foi apagado.
const gitDoParalelo = (estado: { isRamoSalvo?: boolean; isSemRamo?: boolean } = {}) => (args: readonly string[]) => {
  const erro = (exitCode = 1): ProcessRunResult => ({ ...ok(), exitCode, stderr: 'fatal' })
  const cmd = args.join(' ')
  if (cmd === 'remote') return ok('origin\n')
  if (cmd === 'rev-parse --show-toplevel') return ok(`${RAIZ}/alfa\n`)
  if (cmd === 'rev-parse --path-format=absolute --git-common-dir') return ok(`${RAIZ}/alfa/.git\n`)
  if (cmd === 'write-tree') return ok('arvore\n')
  if (cmd === 'rev-parse --verify -q HEAD') return ok('cabeca\n')
  if (args[0] === 'commit-tree') return ok('foto\n')
  if (cmd.startsWith('rev-parse --verify -q refs/heads/central/')) {
    if (estado.isSemRamo) return erro()
    return ok(estado.isRamoSalvo ? 'trabalho-do-agente\n' : 'foto\n')
  }
  if (args[0] === 'diff' && args[1] === '--cached') return erro(1)
  if (cmd === 'rev-parse HEAD') return ok('trabalho-do-agente\n')
  if (args[0] === 'merge-tree') return ok('arvore-juntada\n')
  if (args[0] === 'diff') return ok('M\0src/botao.ts\0')
  return ok()
}

const paraleloNaSala = (id: string, mudanca: Partial<Trabalho> = {}) => umTrabalho(id, 'alfa', { isParalelo: true, resumo: 'arruma o rodapé', ...mudanca })
const fichaDoParalelo = (t: Trabalho, mudanca: Record<string, unknown>) => ({
  id: t.id,
  item: { ...umPedido(t), isParalelo: true },
  processo: processoDe(t.id, 4242),
  copia: { topo: `${RAIZ}/alfa`, caminho: `C:/copias/alfa-${t.id}`, base: 'foto', ramo: `central/${t.id}` },
  doGitHub: '',
  ...mudanca,
})

const andamento = async ($: Engine) => {
  const r = await $.tool.call({ tool: 'mcp__central__andamento_dos_projetos' } as never)
  return String(r.result ?? r.text ?? '')
}

test('o agente roda solto da central: o pedido vai pelo script, a central acompanha o arquivo e entrega a resposta', async ($, on) => {
  const { relogio, lancados, seguidos, enviados, guardado } = await iniciarCentral($, on, {
    agente: async function* () {
      yield sinal(0)
      yield usou('Read', 'C:/x/a.txt')
      yield resultado('Pronto: troquei o botão.')
      yield fim(0)
    },
  })
  await $.tool.call({ tool: 'mcp__central__enviar_para_projeto', projeto: 'alfa', pedido: 'muda o botão de comprar' } as never)
  await relogio.advance(1500)

  // Começou pelo script, solto: o comando do Claude do projeto vai depois de "--",
  // o pedido pela entrada e a marca de filho da central no ambiente.
  expect(lancados).toHaveLength(1)
  const comando = lancados[0]?.argv ?? []
  expect(comando[0]).toBe('py')
  expect(String(comando[1])).toMatch(/scripts\/agente\.py$/)
  expect(comando[2]).toBe('lancar')
  expect(String(comando[3])).toStartWith(`${PASTA_DOS_AGENTES}/`)
  expect(comando[4]).toBe(`${RAIZ}/alfa`)
  const doClaude = comando.slice(comando.indexOf('--') + 1).join(' ')
  expect(doClaude).toContain('-p --output-format stream-json --verbose --permission-mode auto -n Central: alfa')
  expect(lancados[0]?.stdin?.endsWith('\nmuda o botão de comprar')).toBe(true)
  expect(lancados[0]?.env?.CLAUDE_CENTRAL_FILHO).toBe('1')

  // A central acompanha pelo arquivo do agente, e a resposta chega como sempre.
  expect(seguidos).toHaveLength(1)
  expect(seguidos[0]?.argv.slice(3, 5)).toEqual(['4242', '77'])
  expect(String(seguidos[0]?.argv[5])).toMatch(/\/saida\.jsonl$/)
  expect(enviados.some(t => t.includes('[Resposta do projeto alfa]') && t.includes('Pronto: troquei o botão.'))).toBe(true)
  const texto = await andamento($)
  expect(texto).toContain('alfa (agente principal): pronto')
  expect(texto).toContain('▸ lendo a.txt')
  // Terminou: nada fica guardado para retomar.
  expect(guardado.has(CHAVE_DOS_AGENTES)).toBe(false)
})

test('enquanto o agente trabalha, a ficha dele fica guardada para a central retomar', async ($, on) => {
  let isLiberado = false
  const { relogio, guardado } = await iniciarCentral($, on, {
    agente: async function* () {
      yield usou('Read', 'C:/x/a.txt')
      while (!isLiberado) await relogio.sleep(500)
      yield resultado('Pronto.')
      yield fim(0)
    },
  })
  await $.tool.call({ tool: 'mcp__central__enviar_para_projeto', projeto: 'alfa', pedido: 'muda o botão' } as never)
  await $.tool.call({ tool: 'mcp__central__enviar_para_projeto', projeto: 'alfa', pedido: 'arruma o rodapé' } as never)
  await relogio.advance(6000)
  const guarda = guardado.get(CHAVE_DOS_AGENTES) as { fichas: { fase: string; processo?: { pid: number } }[]; fila: { pedido: string }[] }
  expect(guarda.fichas).toHaveLength(1)
  expect(guarda.fichas[0]?.fase).toBe('rodando')
  expect(guarda.fichas[0]?.processo?.pid).toBe(4242)
  // O segundo pedido espera na fila, e a fila também fica guardada.
  expect(guarda.fila.map(i => i.pedido)).toEqual(['arruma o rodapé'])
  isLiberado = true
  await relogio.advance(1000)
})

test('depois de recarregar, a central volta a acompanhar o agente solto e entrega a resposta, sem repetir o que ele já tinha feito', async ($, on) => {
  const a1 = umTrabalho('a1', 'alfa', { passo: 'lendo a.txt', resumo: 'muda o botão' })
  const guardado = new Map<string, unknown>([
    [CHAVE_DA_SALA, { trabalhos: [a1], atividade: { a1: ['▸ lendo a.txt'] } }],
    [CHAVE_DOS_AGENTES, { vivoEm: 0, fichas: [{ id: 'a1', fase: 'rodando', item: umPedido(a1), processo: processoDe('a1', 4242), lidas: 1 }], fila: [] }],
  ])
  const { relogio, lancados, seguidos, enviados } = await iniciarCentral($, on, {
    guardado,
    // O script repete tudo desde o começo: a primeira linha a central já tinha lido.
    agente: async function* () {
      yield sinal(3)
      yield usou('Read', 'C:/x/a.txt')
      yield usou('Edit', 'C:/x/b.ts')
      yield resultado('Pronto: botão trocado.')
      yield fim(0)
    },
  })
  await relogio.advance(1500)
  expect(lancados).toHaveLength(0)
  expect(seguidos).toHaveLength(1)
  expect(seguidos[0]?.argv.slice(3, 6)).toEqual(['4242', '77', `${PASTA_DOS_AGENTES}/a1/saida.jsonl`])
  const texto = await andamento($)
  expect(texto).toContain('alfa (agente principal): pronto')
  expect(texto.split('▸ lendo a.txt')).toHaveLength(2)
  expect(texto).toContain('▸ editando b.ts')
  expect(enviados.some(t => t.includes('[Resposta do projeto alfa]') && t.includes('Pronto: botão trocado.'))).toBe(true)
})

test('a fila volta inteira depois de recarregar: o pedido que esperava começa quando o da frente termina', async ($, on) => {
  const a1 = umTrabalho('a1', 'alfa')
  const a2 = umTrabalho('a2', 'alfa', { estado: 'na fila', pedido: 'arruma o rodapé' })
  const guardado = new Map<string, unknown>([
    [CHAVE_DA_SALA, { trabalhos: [a1, a2], atividade: {} }],
    [
      CHAVE_DOS_AGENTES,
      { vivoEm: 0, fichas: [{ id: 'a1', fase: 'rodando', item: umPedido(a1), processo: processoDe('a1', 9090), lidas: 0 }], fila: [umPedido(a2)] },
    ],
  ])
  let isLiberado = false
  // O agente retomado começa a ser acompanhado já ao iniciar, antes de o relógio do teste existir.
  const espera = { sleep: async (_ms: number) => undefined as void }
  const { relogio, lancados, seguidos, enviados } = await iniciarCentral($, on, {
    guardado,
    agente: async function* (pid) {
      if (pid === 9090) while (!isLiberado) await espera.sleep(500)
      yield resultado(`Pronto ${pid}.`)
      yield fim(0)
    },
  })
  espera.sleep = ms => relogio.sleep(ms)
  await relogio.advance(3000)
  // O da frente ainda trabalha: o da fila espera (nada de dois agentes na mesma pasta).
  expect(lancados).toHaveLength(0)
  expect(await andamento($)).toContain('alfa (agente principal): na fila')
  isLiberado = true
  await relogio.advance(3000)
  expect(lancados).toHaveLength(1)
  expect(lancados[0]?.stdin?.endsWith('\narruma o rodapé')).toBe(true)
  expect(seguidos.map(s => s.argv[3])).toEqual(['9090', '4242'])
  expect(enviados.filter(t => t.includes('[Resposta do projeto alfa]'))).toHaveLength(2)
})

test('o pedido que começava quando a central recarregou não começa dois agentes', async ($, on) => {
  const a1 = umTrabalho('a1', 'alfa', { passo: 'começando' })
  const comeco = { cwd: `${RAIZ}/alfa`, argv: ['claude', '-p'], entrada: 'pedido a1' }
  const guardado = new Map<string, unknown>([
    [CHAVE_DA_SALA, { trabalhos: [a1], atividade: {} }],
    [CHAVE_DOS_AGENTES, { vivoEm: 0, fichas: [{ id: 'a1', fase: 'preparando', item: umPedido(a1), comeco }], fila: [] }],
  ])
  // O script já tinha começado o agente: o número dele ficou no arquivo.
  const { relogio, lancados, seguidos } = await iniciarCentral($, on, {
    guardado,
    lerArquivo: caminho => (caminho === `${PASTA_DOS_AGENTES}/a1/processo.json` ? '{"pid": 3131, "criado": 77}' : undefined),
  })
  await relogio.advance(1500)
  expect(lancados).toHaveLength(0)
  expect(seguidos.map(s => s.argv[3])).toEqual(['3131'])
})

test('o pedido que ainda trazia o GitHub quando a central recarregou começa de novo, uma vez', async ($, on) => {
  const a1 = umTrabalho('a1', 'alfa', { passo: 'trazendo o que há de novo no GitHub' })
  const guardado = new Map<string, unknown>([
    [CHAVE_DA_SALA, { trabalhos: [a1], atividade: {} }],
    [CHAVE_DOS_AGENTES, { vivoEm: 0, fichas: [{ id: 'a1', fase: 'preparando', item: umPedido(a1) }], fila: [] }],
  ])
  const { relogio, lancados, enviados } = await iniciarCentral($, on, { guardado })
  await relogio.advance(3000)
  expect(lancados).toHaveLength(1)
  expect(lancados[0]?.stdin?.endsWith('\npedido a1')).toBe(true)
  expect(enviados.filter(t => t.includes('[Resposta do projeto alfa]'))).toHaveLength(1)
})

test('agente que a central de antes rodava preso a ela vira perdido; quem nunca teve ficha também; a central avisa uma vez', async ($, on) => {
  // A sala que sobreviveu ao recarregar (o estado da sessão), como o motor guarda.
  let sala: Trabalho[] = [
    umTrabalho('a1', 'alfa', { passo: 'editando a.ts', resumo: 'muda o botão' }),
    umTrabalho('b1', 'beta', { estado: 'na fila', resumo: 'arruma o rodapé' }),
  ]
  let versao = 1
  on('state.get', (_$, e, next) => {
    if ((e as { key?: string }).key !== 'trabalhos') return next(e)
    return { value: { value: sala, version: versao } } as never
  })
  on('state.set', (_$, e, next) => {
    if ((e as { key?: string }).key !== 'trabalhos') return next(e)
    sala = (e as unknown as { value: Trabalho[] }).value
    versao += 1
    return { value: { isSet: true, version: versao } } as never
  })
  const guardado = new Map<string, unknown>([
    [
      CHAVE_DOS_AGENTES,
      { vivoEm: Date.now(), fichas: [{ id: 'a1', fase: 'rodando', item: umPedido(sala[0]!), isPreso: true, lidas: 4 }], fila: [] },
    ],
  ])
  const { relogio, lancados, seguidos, presos, enviados } = await iniciarCentral($, on, { guardado })
  await relogio.advance(1500)
  // Ninguém começa nem acompanha nada: os dois pararam de verdade.
  expect(lancados).toHaveLength(0)
  expect(seguidos).toHaveLength(0)
  expect(presos).toHaveLength(0)
  expect(sala.map(t => [t.estado, t.nota])).toEqual([
    ['perdido', 'parou quando a central recarregou'],
    ['perdido', 'parou quando a central recarregou'],
  ])
  const avisos = enviados.filter(t => t.includes('[Falha no projeto'))
  expect(avisos).toHaveLength(1)
  expect(avisos[0]).toContain('[Falha no projeto alfa, beta] 2 pedidos pararam quando a central recarregou')
  expect(avisos[0]).toContain('- alfa: "muda o botão"')
  expect(avisos[0]).toContain('- beta: "arruma o rodapé" (ainda não tinha começado)')
  expect(await andamento($)).toContain('alfa (agente principal): perdido (parou sem terminar e não volta sozinho), parou quando a central recarregou')
  // A ficha do preso não fica guardada para trás.
  await relogio.advance(6000)
  expect(guardado.has(CHAVE_DOS_AGENTES)).toBe(false)
})

test('ao reabrir o editor, quem trabalhava sem ficha aparece como perdido na sala, e dá para finalizar', async ($, on) => {
  const guardado = new Map<string, unknown>([[CHAVE_DA_SALA, { trabalhos: [umTrabalho('a1', 'alfa', { passo: 'editando a.ts' })], atividade: {} }]])
  const { enviados } = await iniciarCentral($, on, { guardado })
  // Reabrir o editor não manda aviso à central (como antes); a sala mostra.
  expect(enviados.some(t => t.includes('[Falha no projeto'))).toBe(false)
  for (const surface of ['desktop', 'vscode'] as const) {
    const painel = await $.ui.mount({ ...PAINEL, surface })
    expect(String((await painel.find({ type: 'Svg' }))?.props.source ?? '')).toContain('⚠ parou sem terminar')
    await painel.press({ key: 'cartao:alfa' })
    expect(await painel.find({ type: 'Text', text: /⚠ parou sem terminar/ })).toBeDefined()
    expect(await painel.find({ type: 'Text', text: /parou quando o editor fechou/ })).toBeDefined()
    expect(await painel.find({ key: 'fim:alfa' })).toBeDefined()
    await painel.press({ key: 'cartao:alfa' })
    await painel.unmount()
  }
  const terminal = await $.ui.mount({ ...PAINEL, surface: 'terminal' })
  expect(await terminal.find({ type: 'Text', text: /🧍 alfa/ })).toBeDefined()
  await terminal.unmount()
})

test('o agente que fecha sem dar resposta vira perdido, e a central avisa que ele parou sem terminar', async ($, on) => {
  const { relogio, enviados } = await iniciarCentral($, on, {
    agente: async function* () {
      yield usou('Read', 'C:/x/a.txt')
      yield fim(1)
    },
  })
  await $.tool.call({ tool: 'mcp__central__enviar_para_projeto', projeto: 'alfa', pedido: 'muda o botão' } as never)
  await relogio.advance(1500)
  expect(await andamento($)).toContain('alfa (agente principal): perdido (parou sem terminar e não volta sozinho), parou sem terminar')
  const aviso = enviados.find(t => t.includes('[Falha no projeto alfa]')) ?? ''
  expect(aviso).toContain('parou sem terminar: o processo dele fechou sem dar a resposta')
})

test('agente calado há muito tempo: o balão e o andamento dizem há quanto tempo, e voltam ao normal quando ele dá notícia', async ($, on) => {
  let isLiberado = false
  const { relogio } = await iniciarCentral($, on, {
    agente: async function* () {
      yield usou('Read', 'C:/x/a.txt')
      // O script conta que o agente não escreve nada há 20 minutos.
      yield sinal(20 * 60)
      while (!isLiberado) await relogio.sleep(500)
      yield usou('Edit', 'C:/x/b.ts')
      while (isLiberado) await relogio.sleep(500)
      yield resultado('Pronto.')
      yield fim(0)
    },
  })
  await $.tool.call({ tool: 'mcp__central__enviar_para_projeto', projeto: 'alfa', pedido: 'muda o botão' } as never)
  await relogio.advance(16_000)
  expect(await andamento($)).toContain('alfa (agente principal): trabalhando (agora: ⚠ sem notícia há 20 min)')
  const painel = await $.ui.mount({ ...PAINEL, surface: 'desktop' })
  expect(String((await painel.find({ type: 'Svg' }))?.props.source ?? '')).toContain('⚠ sem notícia há 20 min')
  await painel.unmount()

  isLiberado = true
  await relogio.advance(1000)
  expect(await andamento($)).toContain('alfa (agente principal): trabalhando (agora: editando b.ts)')
  isLiberado = false
  await relogio.advance(1000)
})

test('cancelar um agente solto fecha o processo dele pelo script', async ($, on) => {
  let isParado = false
  const espera = { sleep: async (_ms: number) => undefined as void }
  const r = await iniciarCentral($, on, {
    agente: async function* () {
      yield usou('Read', 'C:/x/a.txt')
      while (!isParado) await espera.sleep(500)
      yield fim(1)
    },
  })
  espera.sleep = ms => r.relogio.sleep(ms)
  await $.tool.call({ tool: 'mcp__central__enviar_para_projeto', projeto: 'alfa', pedido: 'muda o botão' } as never)
  await r.relogio.advance(1500)
  const cancelou = await $.tool.call({ tool: 'mcp__central__cancelar_pedido', projeto: 'alfa' } as never)
  expect(String(cancelou.result ?? cancelou.text ?? '')).toContain('Parei 1 agente do projeto alfa')
  expect(r.parados).toHaveLength(1)
  expect(r.parados[0]?.slice(2)).toEqual(['parar', '4242', '77'])
  isParado = true
  await r.relogio.advance(1000)
  expect(await andamento($)).toContain('alfa (agente principal): cancelado')
})

test('sem Python, o agente roda preso à central, como antes', async ($, on) => {
  const { relogio, lancados, seguidos, presos, enviados } = await iniciarCentral($, on, { isSemPython: true })
  await $.tool.call({ tool: 'mcp__central__enviar_para_projeto', projeto: 'alfa', pedido: 'muda o botão' } as never)
  await relogio.advance(1500)
  expect(lancados).toHaveLength(0)
  expect(seguidos).toHaveLength(0)
  expect(presos).toHaveLength(1)
  expect(presos[0]?.argv.join(' ')).toContain('-p --output-format stream-json')
  expect(presos[0]?.stdin?.endsWith('\nmuda o botão')).toBe(true)
  expect(enviados.some(t => t.includes('[Resposta do projeto alfa]'))).toBe(true)
})

test('recarregar com um agente preso à central avisa antes; mandar de novo recarrega', async ($, on) => {
  on('command.run', { command: 'reload-plugins' }, () => ({ text: 'recarregado' }))
  let isLiberado = false
  const { relogio } = await iniciarCentral($, on, {
    isSemPython: true,
    preso: async function* () {
      while (!isLiberado) await relogio.sleep(500)
      yield resultado('Pronto.')
    },
  })
  await $.tool.call({ tool: 'mcp__central__enviar_para_projeto', projeto: 'alfa', pedido: 'muda o botão' } as never)
  await relogio.advance(1500)
  const primeira = await $.command.run({ command: 'reload-plugins', args: '' } as never)
  expect(String(primeira.text)).toContain('Agora não é uma boa hora para recarregar a central.')
  expect(String(primeira.text)).toContain('Um agente roda preso a ela e pararia sem terminar (alfa).')
  const segunda = await $.command.run({ command: 'reload-plugins', args: '' } as never)
  expect(segunda.text).toBe('recarregado')
  isLiberado = true
  await relogio.advance(1000)
})

test('recarregar com o agente solto não segura nada: só avisa que ele segue trabalhando', async ($, on) => {
  on('command.run', { command: 'reload-plugins' }, () => ({ text: 'recarregado' }))
  let isLiberado = false
  const { relogio, avisos } = await iniciarCentral($, on, {
    agente: async function* () {
      yield usou('Read', 'C:/x/a.txt')
      while (!isLiberado) await relogio.sleep(500)
      yield resultado('Pronto.')
      yield fim(0)
    },
  })
  await $.tool.call({ tool: 'mcp__central__enviar_para_projeto', projeto: 'alfa', pedido: 'muda o botão' } as never)
  await relogio.advance(1500)
  const r = await $.command.run({ command: 'reload-plugins', args: '' } as never)
  expect(r.text).toBe('recarregado')
  expect(avisos).toContain('Um agente segue trabalhando; a central volta a acompanhá-lo depois de recarregar.')
  isLiberado = true
  await relogio.advance(1000)
})

test('os agentes de outra janela desta central, ainda aberta, ficam com ela', async ($, on) => {
  const a1 = umTrabalho('a1', 'alfa')
  const guardado = new Map<string, unknown>([
    [CHAVE_DA_SALA, { trabalhos: [a1], atividade: {} }],
    [`agentes:${RAIZ}:outra`, { vivoEm: Date.now(), fichas: [{ id: 'a1', fase: 'rodando', item: umPedido(a1), processo: processoDe('a1', 4242) }], fila: [] }],
  ])
  const { relogio, seguidos } = await iniciarCentral($, on, { guardado })
  await relogio.advance(6000)
  // Nem acompanha aqui, nem vira fantasma.
  expect(seguidos).toHaveLength(0)
  expect(await andamento($)).toContain('alfa (agente principal): trabalhando')

  // A outra janela fecha (para de dar sinal de vida): esta passa a acompanhar o agente.
  const outra = guardado.get(`agentes:${RAIZ}:outra`) as { vivoEm: number }
  guardado.set(`agentes:${RAIZ}:outra`, { ...outra, vivoEm: 0 })
  await relogio.advance(10_000)
  expect(seguidos.map(s => s.argv[3])).toEqual(['4242'])
  expect(guardado.has(`agentes:${RAIZ}:outra`)).toBe(false)
  expect(await andamento($)).toContain('alfa (agente principal): pronto')
})

test('o agente que some sem ninguém mais cuidar dele não fica trabalhando para sempre: vira perdido', async ($, on) => {
  const a1 = umTrabalho('a1', 'alfa')
  const guardado = new Map<string, unknown>([
    [CHAVE_DA_SALA, { trabalhos: [a1], atividade: {} }],
    [`agentes:${RAIZ}:outra`, { vivoEm: Date.now(), fichas: [{ id: 'a1', fase: 'rodando', item: umPedido(a1), processo: processoDe('a1', 4242) }], fila: [] }],
  ])
  const { relogio } = await iniciarCentral($, on, { guardado })
  await relogio.advance(3000)
  expect(await andamento($)).toContain('alfa (agente principal): trabalhando')
  // A outra janela deixa de ter o agente, sem dizer como ele terminou.
  guardado.delete(`agentes:${RAIZ}:outra`)
  await relogio.advance(25_000)
  expect(await andamento($)).toContain('alfa (agente principal): perdido (parou sem terminar e não volta sozinho), a central perdeu o contato com ele')
})

test('o agente paralelo também roda solto, na cópia; no fim a central guarda, junta e põe o envio ao main na fila', async ($, on) => {
  let isLiberado = false
  const espera = { sleep: async (_ms: number) => undefined as void }
  const { relogio, lancados, enviados } = await iniciarCentral($, on, {
    git: gitDoParalelo(),
    agente: async function* (pid) {
      if (pid === 4242) while (!isLiberado) await espera.sleep(500)
      yield resultado(`Pronto ${pid}.`)
      yield fim(0)
    },
  })
  espera.sleep = ms => relogio.sleep(ms)
  await $.tool.call({ tool: 'mcp__central__enviar_para_projeto', projeto: 'alfa', pedido: 'muda o botão' } as never)
  await relogio.advance(1500)
  await $.tool.call({ tool: 'mcp__central__enviar_para_projeto', projeto: 'alfa', pedido: 'arruma o rodapé', em_paralelo: true } as never)
  await relogio.advance(1500)
  // O paralelo começa solto, na cópia separada.
  expect(lancados).toHaveLength(2)
  expect(String(lancados[1]?.argv[4])).toContain('CentralDeProjetos/copias/alfa-')
  expect(lancados[1]?.argv.join(' ')).toContain('Central: alfa (paralelo)')
  expect(enviados.some(t => t.includes('[Resposta do projeto alfa, agente paralelo]'))).toBe(true)
  // Junta quando a pasta fica livre, e o envio ao main vai pelo agente principal.
  isLiberado = true
  await relogio.advance(3000)
  expect(enviados.some(t => t.includes('[Junção no projeto alfa]'))).toBe(true)
  expect(lancados).toHaveLength(3)
  expect(lancados[2]?.stdin).toContain('Arquivos juntados: src/botao.ts.')
})

test('o envio ao main começa logo depois da junção, na mesma vaga: o pedido que chega no meio espera, e nunca rodam dois na pasta', async ($, on) => {
  let isLiberado = false
  let isNoMeio = false
  const espera = { sleep: async (_ms: number) => undefined as void }
  const pids = [4242, 5151, 6161, 7171, 8181]
  // Quantos agentes trabalham ao mesmo tempo na pasta original (o paralelo, na cópia, não conta).
  let naPasta = 0
  let maximo = 0
  // Os agentes lançados, na ordem (a lista da central de mentira, assim que ela existe).
  let lancadosAqui: Lancado[] = []
  const { relogio, lancados, enviados } = await iniciarCentral($, on, {
    git: gitDoParalelo(),
    agente: async function* (pid) {
      const isNaCopia = (lancadosAqui[pids.indexOf(pid)]?.argv ?? []).join(' ').includes('(paralelo)')
      if (!isNaCopia) {
        naPasta += 1
        maximo = Math.max(maximo, naPasta)
      }
      if (pid === 4242) while (!isLiberado) await espera.sleep(500)
      else await espera.sleep(2000)
      if (!isNaCopia) naPasta -= 1
      yield resultado(`Pronto ${pid}.`)
      yield fim(0)
    },
    // A central demora a receber o aviso da junção: um pedido novo chega bem nessa hora.
    aoRepassar: async texto => {
      if (!texto.includes('[Junção no projeto alfa]')) return
      isNoMeio = true
      await espera.sleep(3000)
    },
  })
  espera.sleep = ms => relogio.sleep(ms)
  lancadosAqui = lancados
  await $.tool.call({ tool: 'mcp__central__enviar_para_projeto', projeto: 'alfa', pedido: 'muda o botão' } as never)
  await relogio.advance(1500)
  await $.tool.call({ tool: 'mcp__central__enviar_para_projeto', projeto: 'alfa', pedido: 'arruma o rodapé', em_paralelo: true } as never)
  await relogio.advance(4500)
  expect(lancados).toHaveLength(2)

  // O principal termina: a junção acontece e, enquanto a central recebe o aviso, chega outro pedido.
  isLiberado = true
  for (let i = 0; i < 40 && !isNoMeio; i++) await relogio.advance(250)
  expect(isNoMeio).toBe(true)
  await $.tool.call({ tool: 'mcp__central__enviar_para_projeto', projeto: 'alfa', pedido: 'troca a cor' } as never)
  await relogio.advance(20_000)

  // O envio entrou logo depois da junção; o pedido novo esperou ele terminar.
  expect(lancados).toHaveLength(4)
  expect(lancados[2]?.stdin).toContain('Arquivos juntados: src/botao.ts.')
  expect(lancados[3]?.stdin?.endsWith('\ntroca a cor')).toBe(true)
  expect(maximo).toBe(1)
  expect(enviados.some(t => t.includes('[Resposta do projeto alfa]') && t.includes('enviar ao main o trabalho paralelo'))).toBe(true)
})

test('o paralelo que tinha terminado quando a central recarregou: ela guarda o trabalho dele e junta ao projeto', async ($, on) => {
  const p1 = paraleloNaSala('p1', { passo: 'guardando as mudanças' })
  const guardado = new Map<string, unknown>([
    [CHAVE_DA_SALA, { trabalhos: [p1], atividade: {} }],
    [
      CHAVE_DOS_AGENTES,
      {
        vivoEm: 0,
        fichas: [fichaDoParalelo(p1, { fase: 'guardando', fim: { estado: 'pronto', resposta: 'Rodapé arrumado.', erros: '', isCancelado: false } })],
        fila: [],
      },
    ],
  ])
  const { relogio, gits, enviados, lancados } = await iniciarCentral($, on, { guardado, git: gitDoParalelo() })
  await relogio.advance(3000)
  // Guardou o que ele fez (commit no ramo dele), tirou a cópia e juntou ao projeto.
  expect(gits).toContain(`commit -q -m Central: arruma o rodapé`)
  expect(gits).toContain(`worktree remove --force C:/copias/alfa-p1`)
  expect(gits.some(g => g.startsWith('merge-tree'))).toBe(true)
  expect(enviados.some(t => t.includes('[Resposta do projeto alfa, agente paralelo]') && t.includes('Rodapé arrumado.'))).toBe(true)
  expect(enviados.some(t => t.includes('[Junção no projeto alfa]'))).toBe(true)
  // O agente já tinha terminado: ninguém novo começou, a não ser o envio ao main.
  expect(lancados).toHaveLength(1)
  expect(lancados[0]?.stdin).toContain('Arquivos juntados: src/botao.ts.')
})

test('o commit do paralelo já feito antes de recarregar não se perde: a central não apaga o ramo dele', async ($, on) => {
  const p1 = paraleloNaSala('p1', { passo: 'guardando as mudanças' })
  const guardado = new Map<string, unknown>([
    [CHAVE_DA_SALA, { trabalhos: [p1], atividade: {} }],
    [
      CHAVE_DOS_AGENTES,
      { vivoEm: 0, fichas: [fichaDoParalelo(p1, { fase: 'guardando', fim: { estado: 'pronto', resposta: 'Feito.', erros: '', isCancelado: false } })], fila: [] },
    ],
  ])
  const { relogio, gits } = await iniciarCentral($, on, { guardado, git: gitDoParalelo({ isRamoSalvo: true }) })
  await relogio.advance(3000)
  expect(gits.some(g => g.startsWith('commit -q'))).toBe(false)
  expect(gits.filter(g => g === 'branch -D central/p1')).toHaveLength(1)
  // O único "branch -D" é o da junção, depois de juntar o trabalho dele.
  expect(gits.indexOf('branch -D central/p1')).toBeGreaterThan(gits.findIndex(g => g.startsWith('merge-tree')))
})

test('a junção que a central fazia quando recarregou termina, e o pedido de enviar ao main entra na fila', async ($, on) => {
  const p1 = paraleloNaSala('p1', { estado: 'juntando', nota: 'juntando ao projeto' })
  const juntar = { topo: `${RAIZ}/alfa`, base: 'foto', agente: 'trabalho-do-agente', ramo: 'central/p1' }
  const guardado = new Map<string, unknown>([
    [CHAVE_DA_SALA, { trabalhos: [p1], atividade: {} }],
    [
      CHAVE_DOS_AGENTES,
      { vivoEm: 0, fichas: [{ id: 'p1', fase: 'juntando', item: { ...umPedido(p1), isParalelo: true, juntar }, mudancas: ['src/botao.ts'] }], fila: [] },
    ],
  ])
  // O ramo do agente já tinha sido apagado: a junção estava feita.
  const { relogio, gits, enviados, lancados } = await iniciarCentral($, on, { guardado, git: gitDoParalelo({ isSemRamo: true }) })
  await relogio.advance(3000)
  expect(gits.some(g => g.startsWith('merge-tree'))).toBe(false)
  expect(enviados.some(t => t.includes('[Junção no projeto alfa]'))).toBe(true)
  expect(lancados).toHaveLength(1)
  expect(lancados[0]?.stdin).toContain('Arquivos juntados: src/botao.ts.')
  expect(await andamento($)).toContain('alfa (agente paralelo): pronto, juntado ao projeto')
})

// Um projeto sem git com dois repositórios dentro: "app" e, um nível abaixo, "docs/site".
const PROJETO = `${RAIZ}/alfa`
const COPIAS = 'C:/Users/SEU-USUARIO/AppData/Local/CentralDeProjetos/copias'
const REPOS = [`${PROJETO}/app`, `${PROJETO}/docs/site`]
const listarMontado = (caminho: string): { name: string; kind: 'dir' | 'file' }[] => {
  if (caminho === PROJETO) {
    return [
      { name: '.claude', kind: 'dir' },
      { name: 'CLAUDE.md', kind: 'file' },
      { name: 'app', kind: 'dir' },
      { name: 'docs', kind: 'dir' },
    ]
  }
  if (caminho === `${PROJETO}/docs`) return [{ name: 'notas', kind: 'dir' }, { name: 'site', kind: 'dir' }]
  return []
}
const existeMontado = (caminho: string) => !caminho.endsWith('/.git') || REPOS.some(r => caminho === `${r}/.git`)
const gitMontado = (args: readonly string[], pasta: string): ProcessRunResult => {
  const erro = (exitCode = 1): ProcessRunResult => ({ ...ok(), exitCode, stderr: 'fatal' })
  const cmd = args.join(' ')
  // A cópia de um repositório, dentro da cópia montada.
  if (pasta.startsWith(`${COPIAS}/`)) {
    const nome = pasta.split('/').pop()
    if (args[0] === 'diff' && args[1] === '--cached') return erro(1)
    if (cmd === 'rev-parse HEAD') return ok(`agente-${nome}\n`)
    return ok()
  }
  const repo = REPOS.find(r => pasta === r)
  if (!repo) return erro(128)
  const nome = repo.split('/').pop()
  if (cmd === 'remote') return ok('origin\n')
  if (cmd === 'rev-parse --show-toplevel') return ok(`${repo}\n`)
  if (cmd === 'rev-parse --path-format=absolute --git-common-dir') return ok(`${repo}/.git\n`)
  if (cmd === 'write-tree') return ok('arvore\n')
  if (cmd === 'rev-parse --verify -q HEAD') return ok('cabeca\n')
  if (args[0] === 'commit-tree') return ok(`foto-${nome}\n`)
  if (cmd.startsWith('rev-parse --verify -q refs/heads/central/')) return ok(`foto-${nome}\n`)
  if (args[0] === 'merge-tree') return ok('arvore-juntada\n')
  if (args[0] === 'diff') return ok(`M\0src/${nome}.ts\0`)
  return ok()
}

test('projeto sem git com repositórios dentro: o paralelo começa na hora, numa cópia montada, e cada repositório é juntado ao seu', async ($, on) => {
  let isLiberado = false
  const espera = { sleep: async (_ms: number) => undefined as void }
  const { relogio, lancados, enviados, gitsComPasta, programas } = await iniciarCentral($, on, {
    git: gitMontado,
    listar: listarMontado,
    existe: existeMontado,
    agente: async function* (pid) {
      if (pid === 4242) while (!isLiberado) await espera.sleep(500)
      yield resultado(`Pronto ${pid}.`)
      yield fim(0)
    },
  })
  espera.sleep = ms => relogio.sleep(ms)
  await $.tool.call({ tool: 'mcp__central__enviar_para_projeto', projeto: 'alfa', pedido: 'muda o botão' } as never)
  await relogio.advance(1500)
  await $.tool.call({ tool: 'mcp__central__enviar_para_projeto', projeto: 'alfa', pedido: 'arruma o rodapé', em_paralelo: true } as never)
  await relogio.advance(1500)

  // O paralelo não espera o principal: começa numa cópia montada.
  expect(lancados).toHaveLength(2)
  const montada = String(lancados[1]?.argv[4])
  expect(montada).toStartWith(`${COPIAS}/alfa-`)
  expect(lancados[1]?.argv.join(' ')).toContain('Central: alfa (paralelo)')
  // As instruções do projeto vão junto (os arquivos do topo e a pasta .claude)...
  const copiados = programas.filter(p => p[0] === 'robocopy').map(p => `${p[1]} > ${p[2]}`)
  expect(copiados).toContain(`${PROJETO.replaceAll('/', '\\')} > ${montada.replaceAll('/', '\\')}`)
  expect(copiados).toContain(`${PROJETO.replaceAll('/', '\\')}\\.claude > ${montada.replaceAll('/', '\\')}\\.claude`)
  // ...e cada repositório ganha a sua cópia, no mesmo lugar, a partir de uma foto dele.
  expect(gitsComPasta.some(g => g.startsWith(`${PROJETO}/app :: worktree add -q -b central/`) && g.endsWith(` ${montada}/app foto-app`))).toBe(true)
  expect(
    gitsComPasta.some(g => g.startsWith(`${PROJETO}/docs/site :: worktree add -q -b central/`) && g.endsWith(` ${montada}/docs/site foto-site`)),
  ).toBe(true)
  // "docs/notas" não é repositório: fica de fora.
  expect(gitsComPasta.some(g => g.includes('notas :: worktree'))).toBe(false)
  expect(lancados[1]?.stdin).toContain('uma cópia separada de cada repositório dele, no mesmo lugar da pasta original: app, docs/site.')
  expect(lancados[1]?.stdin).toContain(`Você está numa cópia separada do projeto, criada só para este pedido:\n${montada}`)

  // Terminou: o que ele mudou em cada repositório vira commit no ramo dele, e a cópia montada sai.
  expect(gitsComPasta).toContain(`${montada}/app :: commit -q -m Central: arruma o rodapé`)
  expect(gitsComPasta).toContain(`${montada}/docs/site :: commit -q -m Central: arruma o rodapé`)
  expect(gitsComPasta).toContain(`${PROJETO}/app :: worktree remove --force ${montada}/app`)
  expect(programas.some(p => p.slice(0, 5).join(' ') === 'cmd /c rmdir /s /q' && p[5] === montada.replaceAll('/', '\\'))).toBe(true)
  expect(enviados.some(t => t.includes('[Resposta do projeto alfa, agente paralelo]') && t.includes('Pronto 5151.'))).toBe(true)
  expect(await andamento($)).toContain('alfa (agente paralelo): pronto, esperando para juntar ao projeto')

  // A pasta fica livre: um repositório de cada vez é juntado, e cada um ganha o seu envio ao main.
  isLiberado = true
  await relogio.advance(6000)
  const juntados = gitsComPasta.filter(g => g.includes(':: merge-tree'))
  expect(juntados.map(g => g.split(' :: ')[0])).toEqual([`${PROJETO}/app`, `${PROJETO}/docs/site`])
  expect(juntados[0]).toContain('agente-app')
  expect(juntados[1]).toContain('agente-site')
  expect(enviados.filter(t => t.includes('[Junção no projeto alfa]'))).toHaveLength(2)
  const envios = lancados.slice(2).map(l => l.stdin ?? '')
  expect(envios).toHaveLength(2)
  expect(envios.some(t => t.includes('Arquivos juntados: app/src/app.ts.') && t.includes('repositório da pasta app'))).toBe(true)
  expect(envios.some(t => t.includes('Arquivos juntados: docs/site/src/site.ts.') && t.includes('repositório da pasta docs/site'))).toBe(true)
})

test('o paralelo que a versão de antes deixou esperando na fila do principal, sem cópia, começa numa cópia montada depois de recarregar', async ($, on) => {
  const principal = umTrabalho('m1', 'alfa', { resumo: 'muda o botão' })
  const parado = umTrabalho('p1', 'alfa', { estado: 'na fila', isParalelo: true, nota: 'sem cópia: este projeto não usa git', resumo: 'arruma o rodapé' })
  const comum = umTrabalho('c1', 'alfa', { estado: 'na fila', resumo: 'troca a cor' })
  const guardado = new Map<string, unknown>([
    [CHAVE_DA_SALA, { trabalhos: [principal, parado, comum], atividade: {} }],
    [
      CHAVE_DOS_AGENTES,
      {
        vivoEm: 0,
        fichas: [{ id: 'm1', fase: 'rodando', item: umPedido(principal), processo: processoDe('m1', 9090), lidas: 0 }],
        // Como a versão de antes guardava: o paralelo sem cópia virava pedido do principal.
        fila: [umPedido(comum), { ...umPedido(parado), isParalelo: false }],
      },
    ],
  ])
  let isLiberado = false
  const espera = { sleep: async (_ms: number) => undefined as void }
  const { relogio, lancados, seguidos } = await iniciarCentral($, on, {
    guardado,
    git: gitMontado,
    listar: listarMontado,
    existe: existeMontado,
    agente: async function* (pid) {
      if (pid === 9090 || pid === 4242) while (!isLiberado) await espera.sleep(500)
      yield resultado(`Pronto ${pid}.`)
      yield fim(0)
    },
  })
  espera.sleep = ms => relogio.sleep(ms)
  await relogio.advance(3000)
  // O principal segue acompanhado; o paralelo começa na cópia; o pedido comum espera a vez.
  expect(seguidos[0]?.argv[3]).toBe('9090')
  expect(lancados).toHaveLength(1)
  expect(String(lancados[0]?.argv[4])).toBe(`${COPIAS}/alfa-p1`)
  expect(lancados[0]?.stdin?.endsWith('\npedido p1')).toBe(true)
  const texto = await andamento($)
  expect(texto).toContain('alfa (agente principal): na fila')
  expect(texto).not.toContain('sem cópia')
  isLiberado = true
  await relogio.advance(6000)
  // O pedido comum só começa depois do principal (e das junções do paralelo).
  expect(lancados.map(l => String(l.argv[4]))).toContain(PROJETO)
})

test('os pedidos tirados da fila pela central não voltam ao recarregar: o cartão fica cancelado, e os outros seguem', async ($, on) => {
  const principal = umTrabalho('m1', 'alfa', { resumo: 'muda o botão' })
  const tirado = umTrabalho('1793131599184-xujsd0', 'alfa', { estado: 'na fila', isParalelo: true, nota: 'sem cópia: este projeto não usa git' })
  const outro = umTrabalho('p2', 'alfa', { estado: 'na fila', isParalelo: true, nota: 'sem cópia: este projeto não usa git' })
  const guardado = new Map<string, unknown>([
    [CHAVE_DA_SALA, { trabalhos: [principal, tirado, outro], atividade: {} }],
    [
      CHAVE_DOS_AGENTES,
      {
        vivoEm: 0,
        fichas: [{ id: 'm1', fase: 'rodando', item: umPedido(principal), processo: processoDe('m1', 9090), lidas: 0 }],
        fila: [{ ...umPedido(tirado), isParalelo: false }, { ...umPedido(outro), isParalelo: false }],
      },
    ],
  ])
  const espera = { sleep: async (_ms: number) => undefined as void }
  const isLiberado = false
  const { relogio, lancados, guardado: depois } = await iniciarCentral($, on, {
    guardado,
    git: gitMontado,
    listar: listarMontado,
    existe: existeMontado,
    agente: async function* (pid) {
      if (pid === 9090) while (!isLiberado) await espera.sleep(500)
      yield resultado(`Pronto ${pid}.`)
      yield fim(0)
    },
  })
  espera.sleep = ms => relogio.sleep(ms)
  await relogio.advance(3000)
  expect(lancados).toHaveLength(1)
  expect(String(lancados[0]?.argv[4])).toBe(`${COPIAS}/alfa-p2`)
  expect(await andamento($)).toContain('cancelado, tirado da fila: repetia um pedido do agente principal')
  const guarda = depois.get(CHAVE_DOS_AGENTES) as { fila: { trabalho: { id: string } }[] }
  expect(guarda.fila.some(i => i.trabalho.id === '1793131599184-xujsd0')).toBe(false)
})

test('sem git nenhum (nem dentro), o paralelo continua esperando a vez do principal', async ($, on) => {
  let isLiberado = false
  const espera = { sleep: async (_ms: number) => undefined as void }
  const { relogio, lancados } = await iniciarCentral($, on, {
    git: () => ({ ...ok(), exitCode: 128 }),
    listar: () => [{ name: 'src', kind: 'dir' }],
    existe: caminho => !caminho.endsWith('/.git'),
    agente: async function* (pid) {
      if (pid === 4242) while (!isLiberado) await espera.sleep(500)
      yield resultado(`Pronto ${pid}.`)
      yield fim(0)
    },
  })
  espera.sleep = ms => relogio.sleep(ms)
  await $.tool.call({ tool: 'mcp__central__enviar_para_projeto', projeto: 'alfa', pedido: 'muda o botão' } as never)
  await relogio.advance(1500)
  await $.tool.call({ tool: 'mcp__central__enviar_para_projeto', projeto: 'alfa', pedido: 'arruma o rodapé', em_paralelo: true } as never)
  await relogio.advance(1500)
  expect(lancados).toHaveLength(1)
  expect(await andamento($)).toContain('na fila, sem cópia: este projeto não usa git')
  isLiberado = true
  await relogio.advance(3000)
  expect(lancados).toHaveLength(2)
  expect(String(lancados[1]?.argv[4])).toBe(PROJETO)
})

test('o que o script responde e o aviso de silêncio', () => {
  expect(lerLancamento('{"pid": 12, "criado": 34, "isForaDoJob": true}\n')).toEqual({ pid: 12, criado: 34 })
  expect(lerLancamento('aviso qualquer\n{"pid": 12, "criado": 0}')).toEqual({ pid: 12, criado: 0 })
  expect(lerLancamento('')).toBeUndefined()
  expect(lerLancamento('{"erro": "sem python"}')).toBeUndefined()
  expect(textoDoSilencio(0, 20 * 60_000)).toBe('⚠ sem notícia há 20 min')
  expect(textoDoSilencio(0, 75 * 60_000)).toBe('⚠ sem notícia há 1h15')
})

// A barra de progresso de cada agente, de ponta a ponta: o histórico do
// projeto vem guardado, o painel mostra a barra e o pedido que termina entra
// no histórico. Os pedidos do teste levam segundos: a conta é a mesma.
const CHAVE_DO_ALFA = `${RAIZ}/alfa`.toLowerCase()
const barraDoPainel = async ($: Engine, surface: 'desktop' | 'terminal' = 'desktop') => {
  const painel = await $.ui.mount({ ...PAINEL, surface })
  const svg = String((await painel.find({ type: 'Svg' }))?.props.source ?? '')
  return { painel, svg, barra: svg.match(/<g class="progresso"[\s\S]*?<\/text><\/g>/)?.[0] }
}

test('a barra de progresso: com histórico o painel mostra quanto já foi e quanto falta; no fim, o tempo entra no histórico', async ($, on) => {
  let isLiberado = false
  const guardado = new Map<string, unknown>([['duracoes', { [CHAVE_DO_ALFA]: [40_000, 40_000, 40_000] }]])
  const { relogio } = await iniciarCentral($, on, {
    guardado,
    agente: async function* () {
      yield usou('Read', 'C:/x/a.txt')
      while (!isLiberado) await relogio.sleep(500)
      yield resultado('Pronto.')
      yield fim(0)
    },
  })
  await $.tool.call({ tool: 'mcp__central__enviar_para_projeto', projeto: 'alfa', pedido: 'muda o botão' } as never)
  await relogio.advance(1000)
  // A hora em que o pedido começou fica na ficha, que sobrevive a recarregar.
  const guarda = guardado.get(CHAVE_DOS_AGENTES) as { fichas: { inicio?: number }[] }
  expect(guarda.fichas[0]?.inicio).toBe(1_001_000)

  // Metade do tempo de costume: metade da barra.
  await relogio.advance(20_000)
  const { painel, svg, barra } = await barraDoPainel($)
  expect(barra).toContain('data-tipo="estimado"')
  expect(barra).toContain('>50% · falta ~1 min</text>')
  // O balão continua dizendo o que ele faz.
  expect(svg).toContain('>lendo a.txt<')

  // O cartão aberto mostra a mesma barra, em texto.
  await painel.press({ key: 'cartao:alfa' })
  expect(await painel.find({ type: 'Text', text: /▰▰▰▰▰▱▱▱▱▱ 50% · falta ~1 min/ })).toBeDefined()
  await painel.unmount()

  // Na sala do terminal, a barra vai na linha do agente.
  const terminal = await $.ui.mount({ ...PAINEL, surface: 'terminal' })
  expect(await terminal.find({ type: 'Text', text: /▰▰▰▰▰▱▱▱▱▱ 50% · falta ~1 min/ })).toBeDefined()
  await terminal.unmount()

  // Terminou: quanto levou entra no fim do histórico do projeto, e a barra some.
  isLiberado = true
  await relogio.advance(1000)
  const historico = (guardado.get('duracoes') as Record<string, number[]>)[CHAVE_DO_ALFA] ?? []
  expect(historico).toHaveLength(4)
  expect(historico.at(-1)).toBeGreaterThanOrEqual(20_000)
  expect(historico.at(-1)).toBeLessThanOrEqual(22_000)
  expect((await barraDoPainel($)).barra).toBeUndefined()
})

test('a barra de progresso sem histórico do projeto: nada de número, só "trabalhando"; e o pedido que falha não conta', async ($, on) => {
  let isLiberado = false
  const guardado = new Map<string, unknown>()
  const { relogio } = await iniciarCentral($, on, {
    guardado,
    agente: async function* () {
      yield usou('Read', 'C:/x/a.txt')
      while (!isLiberado) await relogio.sleep(500)
      yield linha({ type: 'result', subtype: 'error_during_execution', is_error: true, result: 'deu erro', session_id: 'sessao' })
      yield fim(1)
    },
  })
  await $.tool.call({ tool: 'mcp__central__enviar_para_projeto', projeto: 'alfa', pedido: 'muda o botão' } as never)
  await relogio.advance(20_000)
  const { painel, barra } = await barraDoPainel($)
  expect(barra).toContain('data-tipo="trabalhando"')
  expect(barra).toContain('>trabalhando</text>')
  expect(barra).not.toMatch(/\d+%|falta|passou/)
  await painel.press({ key: 'cartao:alfa' })
  expect(await painel.find({ type: 'Text', text: /⋯ trabalhando \(sem estimativa de tempo ainda\)/ })).toBeDefined()
  expect(await painel.find({ type: 'Text', text: /▰|\d+%/ })).toBeUndefined()
  await painel.unmount()

  isLiberado = true
  await relogio.advance(1000)
  expect(guardado.has('duracoes')).toBe(false)
})

test('depois de recarregar, a barra continua da hora em que o pedido começou; agente de antes, sem a hora, fica só "trabalhando"', async ($, on) => {
  // Os agentes voltam a ser acompanhados enquanto a central ainda inicia: eles
  // esperam o teste liberar, sem depender do relógio (que ainda não existe).
  let liberar = () => undefined as void
  const liberado = new Promise<void>(resolve => {
    liberar = resolve
  })
  const a1 = umTrabalho('a1', 'alfa', { passo: 'lendo a.txt', resumo: 'muda o botão' })
  const b1 = umTrabalho('b1', 'beta', { passo: 'lendo b.txt', resumo: 'arruma o rodapé' })
  const guardado = new Map<string, unknown>([
    [CHAVE_DA_SALA, { trabalhos: [a1, b1], atividade: {} }],
    [
      CHAVE_DOS_AGENTES,
      {
        vivoEm: 0,
        fichas: [
          // Começou 30 segundos antes de a central recarregar.
          { id: 'a1', fase: 'rodando', item: umPedido(a1), processo: processoDe('a1', 4242), lidas: 1, inicio: 1_000_000 - 30_000 },
          // Começou com a versão de antes: a ficha não tem a hora.
          { id: 'b1', fase: 'rodando', item: umPedido(b1), processo: processoDe('b1', 5151), lidas: 1 },
        ],
        fila: [],
      },
    ],
    ['duracoes', { [CHAVE_DO_ALFA]: [60_000, 60_000, 60_000], [`${RAIZ}/beta`.toLowerCase()]: [60_000, 60_000, 60_000] }],
  ])
  const { relogio } = await iniciarCentral($, on, {
    guardado,
    agente: async function* () {
      yield usou('Read', 'C:/x/a.txt')
      await liberado
      yield resultado('Pronto.')
      yield fim(0)
    },
  })
  await relogio.advance(1000)
  const { painel, svg } = await barraDoPainel($)
  const barraDe = (id: string) => svg.match(new RegExp(`<g class="progresso" data-id="${id}"[\\s\\S]*?</text></g>`))?.[0]
  // 31 dos 60 segundos de costume.
  expect(barraDe('a1')).toContain('>52% · falta ~1 min</text>')
  expect(barraDe('b1')).toContain('data-tipo="trabalhando"')
  await painel.unmount()

  liberar()
  await relogio.advance(1000)
  const historico = guardado.get('duracoes') as Record<string, number[]>
  // O de antes do recarregar conta desde o começo de verdade; o sem hora não conta.
  expect(historico[CHAVE_DO_ALFA]).toHaveLength(4)
  expect(historico[CHAVE_DO_ALFA]?.at(-1)).toBeGreaterThanOrEqual(31_000)
  expect(historico[`${RAIZ}/beta`.toLowerCase()]).toHaveLength(3)
})
