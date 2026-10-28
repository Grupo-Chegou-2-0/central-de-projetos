import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On, RenderSurface } from 'claude-code'

const FAIXA = {
  plugin: 'central',
  component: 'AbovePrompt',
  props: {
    hasSurvey: false,
    isWorking: false,
    maxRows: 10,
    bodyColumns: 100,
    scroll: { offset: 0, bodyRows: 9 },
    view: {},
  },
} as const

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
const PASTA_ALFA = 'C:/Users/SEU-USUARIO/Documentos/Programação/alfa'

// Os textos de explicação que o painel tinha e que não voltam mais.
const EXPLICACOES = /Quanto do seu plano|Cada bonequinho|Clique no projeto|Trabalhando em|Qual IA usa|Mostra qual IA|sem palavras técnicas|Depois de cada resposta|1 e 2:|reabre este painel|Clique para pôr na caixa/

type Agente = { argv: readonly string[]; cwd?: string; input?: string }

// O motor de verdade embaixo da central, só no que ela usa ao iniciar e ao
// rodar o agente de um projeto. O agente do projeto responde e termina.
// Os hooks a mais de cada teste vêm antes: o primeiro uso de `$` carrega os mods.
const iniciarCentral = async (
  $: Engine,
  on: On,
  opcoes: { store?: Record<string, unknown>; guardado?: Map<string, unknown>; surfaces?: RenderSurface[] } = {},
) => {
  // O que fica guardado entre sessões: na memória do teste, ou num mapa que o teste lê.
  const guardado = opcoes.guardado
  if (guardado) {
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
  } else {
    mock.store(on, opcoes.store)
  }
  const relogio = mock.clock(on, { now: 1_000_000 })
  const agentes: Agente[] = []
  const enviados: string[] = []
  const avisos: string[] = []
  on('session.start', (_$, e) => ({ cwd: e.cwd }))
  on('session.root', () => ({ value: 'C:/central' }))
  on('session.surfaces', () => ({ value: opcoes.surfaces ?? [] }))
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
  const aberturas: { columns?: number }[] = []
  on('ui.open', (_$, e) => {
    aberturas.push(e)
    return { value: { isPlaced: true as const } }
  })
  on('ui.toast', (_$, e) => {
    avisos.push(e.text)
    return { value: undefined }
  })
  on('prompt.submit', (_$, e) => {
    enviados.push(e.text)
    return { text: e.text }
  })
  on('model.complete', (_$, e) => ({
    value: {
      isAnswered: true as const,
      text: e.system?.includes('plaquinha')
        ? '"Mudar botão."'
        : e.system?.includes('próximos passos')
          ? '{"passos":["Testar no celular","Revisar o texto"]}'
          : '{}',
      usage: USO,
    },
  }))
  on('process.spawn', async function* (_$, e) {
    agentes.push({ argv: e.argv, cwd: e.cwd, input: e.input })
    const linha = (dado: unknown) => ({ stream: 'stdout' as const, text: `${JSON.stringify(dado)}\n` })
    yield linha({ type: 'assistant', session_id: 'sessao-alfa', message: { content: [{ type: 'text', text: 'Troquei o botão.' }] } })
    yield linha({ type: 'result', subtype: 'success', is_error: false, result: 'Pronto: troquei o **botão** de comprar.', session_id: 'sessao-alfa' })
    return { value: { code: 0, signal: null } }
  })
  await $.session.start({ cwd: 'C:/central', surface: 'desktop', isInteractive: true })
  return { relogio, agentes, enviados, avisos, aberturas }
}

test('a faixa mostra o uso do plano em todo lugar que desenha', async ($, on) => {
  on('ui.panes', () => ({ value: [] }))
  for (const surface of ['terminal', 'desktop'] as const) {
    const faixa = await $.ui.mount({ ...FAIXA, surface })
    expect(await faixa.find({ type: 'Text', text: /plano/i })).toBeDefined()
    await faixa.unmount()
  }
})

test('o painel tem duas abas, Agentes e Configuração, sem textos de explicação', async ($, on) => {
  mock.store(on)
  for (const surface of ['terminal', 'desktop', 'vscode'] as const) {
    const painel = await $.ui.mount({ ...PAINEL, surface })
    expect(await painel.find({ type: 'Text', text: /Central de Projetos/ })).toBeDefined()
    expect(await painel.find({ key: 'aba:agentes' })).toBeDefined()
    expect(await painel.find({ key: 'aba:config' })).toBeDefined()
    if (surface === 'terminal') expect(await painel.find({ type: 'Text', text: /Sala/ })).toBeDefined()
    else expect(await painel.find({ type: 'Svg' })).toBeDefined()
    expect(await painel.find({ type: 'Text', text: /Nenhum agente agora/ })).toBeDefined()
    for (const texto of (await painel.findAll({ type: 'Text' })).map(t => t.text)) expect(texto).not.toMatch(EXPLICACOES)

    // A aba de configuração: o modelo, as respostas e a chamada, sem a sala.
    await painel.press({ key: 'aba:config' })
    expect(await painel.find({ type: 'Text', text: /^Modelo$/ })).toBeDefined()
    expect(await painel.find({ type: 'Text', text: /● Só sugerir/ })).toBeDefined()
    expect(await painel.find({ type: 'Text', text: /○ Trocar a cada pedido/ })).toBeDefined()
    expect(await painel.find({ type: 'Text', text: /^Respostas$/ })).toBeDefined()
    expect(await painel.find({ type: 'Text', text: /^Chamada$/ })).toBeDefined()
    expect(await painel.find({ type: 'Svg' })).toBeUndefined()
    expect(await painel.find({ key: 'chamada' })).toBeUndefined()
    for (const texto of (await painel.findAll({ type: 'Text' })).map(t => t.text)) expect(texto).not.toMatch(EXPLICACOES)

    await painel.press({ key: 'trocar' })
    expect(await painel.find({ type: 'Text', text: /● Trocar a cada pedido/ })).toBeDefined()
    await painel.press({ key: 'sugerir' })
    expect(await painel.find({ type: 'Text', text: /● Só sugerir/ })).toBeDefined()

    // De volta aos agentes.
    await painel.press({ key: 'aba:agentes' })
    expect(await painel.find({ key: 'chamada' })).toBeDefined()
    await painel.unmount()
  }
})

test('a escolha do modelo fica guardada entre sessões', async ($, on) => {
  // Uma sessão anterior deixou "trocar a cada pedido" guardado.
  const guardado = new Map<string, unknown>([['modo', 'trocar']])
  await iniciarCentral($, on, { guardado })
  const painel = await $.ui.mount({ ...PAINEL, surface: 'vscode' })
  await painel.press({ key: 'aba:config' })
  expect(await painel.find({ type: 'Text', text: /● Trocar a cada pedido/ })).toBeDefined()

  // Trocar de novo guarda a escolha nova para a próxima sessão.
  await painel.press({ key: 'sugerir' })
  expect(guardado.get('modo')).toBe('sugerir')
  await painel.press({ key: 'trocar' })
  expect(guardado.get('modo')).toBe('trocar')
  await painel.press({ key: 'aba:agentes' })
  await painel.unmount()
})

test('o painel pede para abrir bem mais largo', async ($, on) => {
  const { aberturas } = await iniciarCentral($, on)
  expect(aberturas.length).toBeGreaterThan(0)
  // Antes pedia 56 colunas.
  for (const pedido of aberturas) expect(pedido.columns ?? 0).toBeGreaterThanOrEqual(90)
})

test('na central, editar arquivo de projeto é recusado', async $ => {
  const r = await $.tool.call({
    tool: 'Edit',
    file_path: 'C:/Users/SEU-USUARIO/Documentos/Programação/qualquer/arquivo.ts',
    old_string: 'a',
    new_string: 'b',
  })
  expect(r.isError === true || r.deny !== undefined).toBe(true)
  expect(String(r.text ?? r.deny)).toMatch(/Claude do projeto/)
})

test('pedido para projeto que não existe é recusado', async $ => {
  const r = await $.tool.call({
    tool: 'mcp__central__enviar_para_projeto',
    projeto: 'projeto-que-nao-existe-xyz',
    pedido: 'teste',
  } as never)
  expect(r.isError === true || r.deny !== undefined).toBe(true)
})

test('os botões de ajuste ligam, e o modo zen esconde as linhas de ferramenta', async ($, on) => {
  mock.store(on)
  // O desenho normal da linha da ferramenta, que no Claude de verdade vem do próprio Claude.
  on('ui.render', { component: 'ToolUse' }, ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>Read a.txt</Text>
  })
  const painel = await $.ui.mount({ ...PAINEL, surface: 'terminal' })
  await painel.press({ key: 'aba:config' })
  expect(await painel.find({ type: 'Text', text: /○ Modo zen/ })).toBeDefined()

  const antes = await $.ui.mount({
    plugin: 'central',
    surface: 'terminal',
    component: 'ToolUse',
    props: { tool_use_id: 'teste', tool: 'Read', input: { file_path: 'a.txt' }, isRunning: false, isErrored: false, isInterrupted: false },
  })
  expect(await antes.find({ type: 'Text', text: /Read|a\.txt/ })).toBeDefined()
  await antes.unmount()

  await painel.press({ key: 'ajuste:zen' })
  await painel.press({ key: 'ajuste:simples' })
  expect(await painel.find({ type: 'Text', text: /● Modo zen/ })).toBeDefined()
  expect(await painel.find({ type: 'Text', text: /● Respostas simples/ })).toBeDefined()
  await painel.select({ key: 'audio:voz', value: 'pt-BR-AntonioNeural' })

  const depois = await $.ui.mount({
    plugin: 'central',
    surface: 'terminal',
    component: 'ToolUse',
    props: { tool_use_id: 'teste', tool: 'Read', input: { file_path: 'a.txt' }, isRunning: false, isErrored: false, isInterrupted: false },
  })
  expect(await depois.find({ type: 'Text', text: /Read|a\.txt/ })).toBeUndefined()
  await depois.unmount()
  await painel.press({ key: 'aba:agentes' })
  await painel.unmount()
})

test('o balão da Central diz o que ela mesma está fazendo, em vez de "tudo tranquilo"', async ($, on) => {
  mock.store(on)
  // O que o Claude de verdade responde embaixo da central.
  on('turn.start', (_$, e) => ({ turnId: e.turnId }))
  on('turn.complete', (_$, e) => ({ text: e.answer }))
  on('tool.call', { tool: 'Read' }, () => ({ result: 'ok' }))
  on('clock.now', () => ({ value: Date.now() }))
  on('session.surfaces', () => ({ value: [] }))
  const painel = await $.ui.mount({ ...PAINEL, surface: 'desktop' })
  const balao = async () => String((await painel.find({ type: 'Svg' }))?.props.source ?? '')

  expect(await balao()).toContain('tudo tranquilo')

  await $.turn.start({ text: 'oi', turnId: 't1' })
  expect(await balao()).toContain('pensando')
  expect(await balao()).not.toContain('tudo tranquilo')

  await $.tool.call({ tool: 'Read', file_path: 'C:/pasta/a.txt' })
  expect(await balao()).toContain('lendo a.txt')

  await $.turn.complete({ answer: 'ok', durationMs: 10, isAborted: false, turnId: 't1', reason: 'answer' })
  expect(await balao()).toContain('tudo tranquilo')
  await painel.unmount()
})

test('o seletor de projeto fica na barra em cima do chat, e não no painel', async ($, on) => {
  on('ui.panes', () => ({ value: [{ id: 'central', plugin: 'central', title: 'Central', isShown: true, isPlaced: true }] as never }))
  await iniciarCentral($, on)

  // O painel não tem mais a lista de projetos.
  for (const surface of ['desktop', 'vscode', 'terminal'] as const) {
    const painel = await $.ui.mount({ ...PAINEL, surface })
    expect(await painel.find({ type: 'Text', text: /^Projeto$/ })).toBeUndefined()
    expect(await painel.find({ key: 'projeto:alfa' })).toBeUndefined()
    expect(await painel.find({ key: 'projeto' })).toBeUndefined()
    await painel.unmount()
  }

  for (const surface of ['terminal', 'desktop', 'vscode'] as const) {
    const faixa = await $.ui.mount({ ...FAIXA, surface })
    const seletor = await faixa.find({ key: 'projeto' })
    expect(seletor?.type).toBe('Select')
    expect(JSON.stringify(seletor?.props.options)).toContain('"alfa"')
    expect(JSON.stringify(seletor?.props.options)).toContain('"beta"')
    expect(seletor?.props.value).toBe('')

    // Escolher na barra vale como antes: pedido sem projeto citado vai para o escolhido.
    await faixa.select({ key: 'projeto', value: 'alfa' })
    expect((await faixa.find({ key: 'projeto' }))?.props.value).toBe('alfa')
    const r = await $.tool.call({ tool: 'mcp__central__enviar_para_projeto', pedido: `oi pelo ${surface}` } as never)
    expect(String(r.result ?? r.text ?? '')).toMatch(/projeto alfa/)

    // "Sem projeto" tira a escolha.
    await faixa.select({ key: 'projeto', value: '' })
    expect((await faixa.find({ key: 'projeto' }))?.props.value).toBe('')
    const semProjeto = await $.tool.call({ tool: 'mcp__central__enviar_para_projeto', pedido: 'oi' } as never)
    expect(semProjeto.isError === true || semProjeto.deny !== undefined).toBe(true)
    await faixa.unmount()
  }
})

test('cada agente vira um cartão: clicar abre a resposta e o campo, e o texto vai para aquele projeto', async ($, on) => {
  const { relogio, agentes, enviados, avisos } = await iniciarCentral($, on)
  await $.tool.call({ tool: 'mcp__central__enviar_para_projeto', projeto: 'alfa', pedido: 'muda o botão de comprar' } as never)
  await relogio.advance(1500)
  expect(agentes).toHaveLength(1)
  // A resposta do projeto chega na conversa principal como sempre.
  expect(enviados.some(texto => texto.includes('[Resposta do projeto alfa]'))).toBe(true)

  for (const surface of ['desktop', 'vscode', 'terminal'] as const) {
    const painel = await $.ui.mount({ ...PAINEL, surface })
    // Fechado: uma linha só, sem a resposta e sem campo.
    expect(await painel.find({ key: 'cartao:alfa' })).toBeDefined()
    expect(await painel.find({ key: 'cartao:beta' })).toBeUndefined()
    expect(await painel.find({ type: 'Markdown' })).toBeUndefined()
    expect(await painel.find({ type: 'Input' })).toBeUndefined()

    // Aberto: o pedido, a resposta do agente e o campo para responder.
    await painel.press({ key: 'cartao:alfa' })
    expect(await painel.find({ type: 'Text', text: /pedido: muda o botão de comprar/ })).toBeDefined()
    expect((await painel.find({ type: 'Markdown' }))?.props.text).toBe('Pronto: troquei o **botão** de comprar.')
    expect(await painel.find({ type: 'Input' })).toBeDefined()
    expect(await painel.find({ key: 'fim:alfa' })).toBeDefined()

    // Clicar de novo fecha.
    await painel.press({ key: 'cartao:alfa' })
    expect(await painel.find({ type: 'Input' })).toBeUndefined()
    await painel.unmount()
  }

  // Responder pelo cartão: o texto vai como foi escrito, para o projeto alfa,
  // continuando a conversa dele (o mesmo caminho da ferramenta da central).
  const painel = await $.ui.mount({ ...PAINEL, surface: 'vscode' })
  await painel.press({ key: 'cartao:alfa' })
  const campo = await painel.find({ type: 'Input' })
  expect(campo?.key).toBeDefined()
  await painel.input({ key: String(campo?.key), text: 'agora deixa ele verde também' })
  expect(avisos).toContain('Enviado para alfa.')
  expect(await painel.find({ type: 'Text', text: /pedido: agora deixa ele verde também/ })).toBeDefined()

  await relogio.advance(1500)
  expect(agentes).toHaveLength(2)
  const segundo = agentes[1]
  expect(segundo?.cwd).toBe(PASTA_ALFA)
  expect(segundo?.input?.endsWith('\nagora deixa ele verde também')).toBe(true)
  expect(segundo?.argv.join(' ')).toContain('--resume sessao-alfa')
  // Um campo novo e vazio para a próxima resposta.
  expect((await painel.find({ type: 'Input' }))?.key).not.toBe(campo?.key)

  // Finalizar tira o agente da sala, e o cartão some.
  await painel.press({ key: 'fim:alfa' })
  expect(await painel.find({ key: 'cartao:alfa' })).toBeUndefined()
  expect(await painel.find({ type: 'Text', text: /Nenhum agente agora/ })).toBeDefined()
  await painel.unmount()
})

test('no celular o cartão abre a resposta, sem campo (o celular não tem campo de texto)', async ($, on) => {
  const { relogio } = await iniciarCentral($, on)
  await $.tool.call({ tool: 'mcp__central__enviar_para_projeto', projeto: 'alfa', pedido: 'muda o botão' } as never)
  await relogio.advance(1500)
  const painel = await $.ui.mount({ ...PAINEL, surface: 'mobile' })
  await painel.press({ key: 'cartao:alfa' })
  expect(await painel.find({ type: 'Markdown' })).toBeDefined()
  expect(await painel.find({ type: 'Input' })).toBeUndefined()
  await painel.unmount()
})

test('os próximos passos ficam só na barra em cima do chat, não no painel', async ($, on) => {
  on('turn.complete', (_$, e) => ({ text: e.answer }))
  on('ui.panes', () => ({ value: [{ id: 'central', plugin: 'central', title: 'Central', isShown: true, isPlaced: true }] as never }))
  const { relogio } = await iniciarCentral($, on, {
    store: { ajustes: { simples: false, proximos: true, zen: false } },
    surfaces: ['desktop'],
  })
  await $.turn.complete({ answer: 'Fiz a página.', durationMs: 10, isAborted: false, turnId: 't1', reason: 'answer' })
  await relogio.advance(1500)

  for (const surface of ['desktop', 'vscode'] as const) {
    const faixa = await $.ui.mount({ ...FAIXA, surface })
    expect(await faixa.find({ key: 'passo:0' })).toBeDefined()
    expect(await faixa.find({ key: 'passo:1' })).toBeDefined()
    await faixa.unmount()
  }

  for (const surface of ['desktop', 'vscode', 'terminal'] as const) {
    const painel = await $.ui.mount({ ...PAINEL, surface })
    for (const qual of ['aba:agentes', 'aba:config'] as const) {
      await painel.press({ key: qual })
      // Só o botão de ligar e desligar fica, na configuração; os passos sugeridos, não.
      expect(await painel.find({ type: 'Text', text: /^Próximos:|Testar no celular|Revisar o texto/ })).toBeUndefined()
      expect(await painel.find({ type: 'Button', text: /Testar no celular/ })).toBeUndefined()
    }
    await painel.press({ key: 'aba:agentes' })
    await painel.unmount()
  }
})

const CHAVE_DA_SALA = 'sala:C:/Users/SEU-USUARIO/Documentos/Programação'

test('a sala fica guardada: o que acontece nela vai para a próxima sessão, e finalizar tira', async ($, on) => {
  const guardado = new Map<string, unknown>()
  const { relogio } = await iniciarCentral($, on, { guardado })
  await $.tool.call({ tool: 'mcp__central__enviar_para_projeto', projeto: 'alfa', pedido: 'muda o botão de comprar' } as never)
  await relogio.advance(1500)
  await relogio.advance(1000)
  const sala = guardado.get(CHAVE_DA_SALA) as { trabalhos: { nome: string; estado: string; resposta?: string }[] } | undefined
  expect(sala?.trabalhos).toHaveLength(1)
  expect(sala?.trabalhos[0]?.nome).toBe('alfa')
  expect(sala?.trabalhos[0]?.estado).toBe('pronto')
  expect(sala?.trabalhos[0]?.resposta).toBe('Pronto: troquei o **botão** de comprar.')

  const painel = await $.ui.mount({ ...PAINEL, surface: 'vscode' })
  await painel.press({ key: 'cartao:alfa' })
  await painel.press({ key: 'fim:alfa' })
  await relogio.advance(1000)
  expect((guardado.get(CHAVE_DA_SALA) as { trabalhos: unknown[] }).trabalhos).toHaveLength(0)
  await painel.unmount()
})

test('quando um agente termina, a central avisa falando, mesmo sem chamada; o botão desliga o aviso', async ($, on) => {
  // O que a central mandou falar em voz alta.
  const falas: string[] = []
  on('process.run', (_$, e) => {
    if (e.argv.includes('falar')) falas.push(e.init?.stdin ?? '')
    return { value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  const { relogio } = await iniciarCentral($, on)
  await $.tool.call({ tool: 'mcp__central__enviar_para_projeto', projeto: 'alfa', pedido: 'muda o botão de comprar' } as never)
  await relogio.advance(1500)
  await relogio.advance(1000)
  await relogio.advance(1000)
  expect(falas).toHaveLength(1)
  expect(falas[0]).toMatch(/^Finalizado: .+, no projeto alfa\.$/)

  // Falar o aviso não liga a chamada no painel.
  const painel = await $.ui.mount({ ...PAINEL, surface: 'vscode' })
  expect(await painel.find({ type: 'Text', text: /falando/ })).toBeUndefined()

  // Com o botão desligado, o próximo fim passa em silêncio.
  await painel.press({ key: 'aba:config' })
  expect(await painel.find({ type: 'Text', text: /^Avisos$/ })).toBeDefined()
  expect(await painel.find({ type: 'Text', text: /● Avisar por voz quando um agente terminar/ })).toBeDefined()
  await painel.press({ key: 'ajuste:avisoDeVoz' })
  expect(await painel.find({ type: 'Text', text: /○ Avisar por voz quando um agente terminar/ })).toBeDefined()
  await $.tool.call({ tool: 'mcp__central__enviar_para_projeto', projeto: 'beta', pedido: 'arruma o rodapé' } as never)
  await relogio.advance(1500)
  await relogio.advance(1000)
  await relogio.advance(1000)
  expect(falas).toHaveLength(1)
  await painel.press({ key: 'aba:agentes' })
  await painel.unmount()
})

test('quem já tinha os botões guardados ganha o aviso de voz ligado', async ($, on) => {
  await iniciarCentral($, on, { store: { ajustes: { simples: true, proximos: false, zen: false } } })
  const painel = await $.ui.mount({ ...PAINEL, surface: 'terminal' })
  await painel.press({ key: 'aba:config' })
  expect(await painel.find({ type: 'Text', text: /● Respostas simples/ })).toBeDefined()
  expect(await painel.find({ type: 'Text', text: /● Avisar por voz quando um agente terminar/ })).toBeDefined()
  await painel.press({ key: 'aba:agentes' })
  await painel.unmount()
})

test('ao reabrir o editor os cartões voltam, e dá para responder o agente pelo cartão', async ($, on) => {
  // O que a sessão anterior deixou guardado: alfa respondeu; beta ainda trabalhava.
  const anterior = (id: string, nome: string, mudanca: Record<string, unknown>) => ({
    id,
    pasta: `C:/Users/SEU-USUARIO/Documentos/Programação/${nome}`,
    nome,
    estado: 'pronto',
    passo: '',
    resumo: 'pedido antigo',
    isParalelo: false,
    nota: '',
    pedido: 'muda o botão de comprar',
    ...mudanca,
  })
  const guardado = new Map<string, unknown>([
    ['sessoes', { [PASTA_ALFA]: 'sessao-alfa' }],
    [
      CHAVE_DA_SALA,
      {
        trabalhos: [
          anterior('a1', 'alfa', { resposta: 'Troquei o botão. Quer que eu mude a cor também?' }),
          anterior('b1', 'beta', { estado: 'trabalhando', passo: 'editando a.ts' }),
        ],
        atividade: { b1: ['▸ editando a.ts'], velho: ['💬 de um agente que já saiu'] },
      },
    ],
  ])
  const { relogio, agentes, avisos } = await iniciarCentral($, on, { guardado })

  const painel = await $.ui.mount({ ...PAINEL, surface: 'vscode' })
  expect(await painel.find({ key: 'cartao:alfa' })).toBeDefined()
  expect(await painel.find({ key: 'cartao:beta' })).toBeDefined()

  // Quem trabalhava parou junto com o editor, e dá para finalizar.
  await painel.press({ key: 'cartao:beta' })
  expect(await painel.find({ type: 'Text', text: /parou quando o editor fechou/ })).toBeDefined()
  expect(await painel.find({ key: 'fim:beta' })).toBeDefined()

  // O cartão de alfa mostra a resposta e responde direto ao agente, na mesma conversa dele.
  await painel.press({ key: 'cartao:alfa' })
  expect((await painel.find({ type: 'Markdown' }))?.props.text).toBe('Troquei o botão. Quer que eu mude a cor também?')
  const campo = await painel.find({ type: 'Input' })
  await painel.input({ key: String(campo?.key), text: 'sim, deixa verde' })
  expect(avisos).toContain('Enviado para alfa.')
  await relogio.advance(1500)
  expect(agentes).toHaveLength(1)
  expect(agentes[0]?.cwd).toBe(PASTA_ALFA)
  expect(agentes[0]?.input?.endsWith('\nsim, deixa verde')).toBe(true)
  expect(agentes[0]?.argv.join(' ')).toContain('--resume sessao-alfa')
  await painel.unmount()
})

// Um agente de apoio que a central abre, como o motor o abre.
const abrirSecretario = (descricao: string) => ({
  tool_use_id: `uso-${descricao}`,
  prompt: 'faça a tarefa',
  description: descricao,
  subagentType: 'general-purpose',
  provider: { plugin: 'engine', tier: 'core' } as const,
  parentModel: 'claude-opus-5-5',
  background: true,
  fork: false,
})

const fimDoTurno = (agentId: string) =>
  ({ answer: 'feito', durationMs: 10, isAborted: false, turnId: `turno-${agentId}`, reason: 'answer', agentId }) as const

test('a mesa do Assistente aparece sempre, ao lado da Central, em toda tela', async ($, on) => {
  mock.store(on)
  for (const surface of ['desktop', 'vscode', 'mobile'] as const) {
    const painel = await $.ui.mount({ ...PAINEL, surface })
    const sala = String((await painel.find({ type: 'Svg' }))?.props.source ?? '')
    expect(sala).toContain('>Central<')
    expect(sala).toContain('>Assistente<')
    expect(sala).toContain('>livre<')
    await painel.unmount()
  }
  const terminal = await $.ui.mount({ ...PAINEL, surface: 'terminal' })
  // A linha do Assistente na sala do terminal: o bonequinho parado e "livre".
  const linha = await terminal.find({ type: 'Text', text: /🧍 Assistente/ })
  expect(linha).toBeDefined()
  expect(JSON.stringify(linha?.children ?? [])).toContain('livre')
  await terminal.unmount()
})

// Quantas mesas de assistente a sala desenhou.
const mesasDeAssistente = (svg: string) => svg.split('>Assistente<').length - 1

test('cada assistente ganha uma mesa como os agentes: o primeiro ao lado da Central, os outros nas mesas de baixo', async ($, on) => {
  mock.store(on)
  // O motor de verdade embaixo: abre o agente com o id pedido e responde aos turnos.
  let proximoId = 0
  on('agent.spawn', () => ({ model: 'claude-sonnet-5-5', agentId: `sec${++proximoId}` }))
  on('turn.start', (_$, e) => ({ turnId: e.turnId }))
  on('turn.complete', (_$, e) => ({ text: e.answer }))
  on('tool.call', { tool: 'Read' }, () => ({ result: 'ok' }))
  on('clock.now', () => ({ value: Date.now() }))
  on('session.surfaces', () => ({ value: [] }))
  const painel = await $.ui.mount({ ...PAINEL, surface: 'desktop' })
  const sala = async () => String((await painel.find({ type: 'Svg' }))?.props.source ?? '')

  expect(await sala()).toContain('>livre<')

  // Um assistente começa: ele senta na mesa do Assistente, ao lado da Central.
  const primeiro = await $.agent.spawn(abrirSecretario('arrumar a sala'))
  expect(primeiro.agentId).toBe('sec1')
  expect(await sala()).not.toContain('>Assistentes<')
  expect(await sala()).toContain('class="assistente" data-id="sec1"')
  expect(await sala()).toContain('>Arrumar a sala<')
  expect(await sala()).toContain('>trabalhando<')
  expect(await sala()).not.toContain('>livre<')
  expect(mesasDeAssistente(await sala())).toBe(1)

  // O que ele está fazendo vira o balão da mesa dele, sem mexer no balão da Central.
  await $.tool.call({ tool: 'Read', file_path: 'C:/pasta/sala.ts', agentId: 'sec1' } as never)
  expect(await sala()).toContain('>lendo sala.ts<')
  expect(await sala()).toContain('tudo tranquilo')

  // Vários ao mesmo tempo: cada um na sua mesa (os outros nas mesas de baixo).
  await $.agent.spawn(abrirSecretario('pesquisar preços'))
  await $.agent.spawn(abrirSecretario('conferir planilha'))
  expect(mesasDeAssistente(await sala())).toBe(3)
  expect(await sala()).not.toContain('>livre<')
  expect(await sala()).toContain('>Pesquisar preços<')
  expect(await sala()).toContain('>Conferir planilha<')

  // Um termina bem, outro dá erro: os dois ficam na sala até finalizar.
  await $.turn.complete(fimDoTurno('sec1'))
  await $.turn.complete({ ...fimDoTurno('sec2'), reason: 'error', answer: '' })
  expect(await sala()).toContain('>✓ pronto<')
  expect(await sala()).toContain('>✗ deu erro<')
  expect(mesasDeAssistente(await sala())).toBe(3)

  // O cartão dos assistentes: a tarefa, a resposta e o botão de finalizar.
  expect(await painel.find({ key: 'assistentes:cartao' })).toBeDefined()
  await painel.press({ key: 'assistentes:cartao' })
  expect(await painel.find({ type: 'Text', text: /tarefa: arrumar a sala/ })).toBeDefined()
  expect((await painel.find({ type: 'Markdown' }))?.props.text).toBe('feito')
  expect(await painel.find({ type: 'Text', text: /✗ não terminou/ })).toBeDefined()

  // Finalizar tira só quem terminou; quem ainda trabalha fica.
  await painel.press({ key: 'assistentes:fim' })
  expect(mesasDeAssistente(await sala())).toBe(1)
  expect(await sala()).toContain('>Conferir planilha<')
  expect(await sala()).not.toContain('>Arrumar a sala<')

  // O último termina e é finalizado: a mesa livre volta ao lado da Central.
  await $.turn.complete(fimDoTurno('sec3'))
  await painel.press({ key: 'assistentes:fim' })
  expect(await sala()).toContain('>livre<')
  expect(mesasDeAssistente(await sala())).toBe(1)
  expect(await painel.find({ key: 'assistentes:cartao' })).toBeUndefined()
  await painel.unmount()
})

test('na sala do terminal cada assistente é uma linha com a tarefa e o estado', async ($, on) => {
  mock.store(on)
  on('agent.spawn', () => ({ model: 'claude-sonnet-5-5', agentId: 'sec1' }))
  on('turn.complete', (_$, e) => ({ text: e.answer }))
  const terminal = await $.ui.mount({ ...PAINEL, surface: 'terminal' })
  await $.agent.spawn(abrirSecretario('pesquisar preços'))
  const linha = await terminal.find({ type: 'Text', text: /🧑‍💻 Assistente/ })
  expect(linha).toBeDefined()
  expect(JSON.stringify(linha?.children ?? [])).toContain('Pesquisar preços')
  expect(await terminal.find({ type: 'Text', text: /🧍 Assistente/ })).toBeUndefined()
  await $.turn.complete(fimDoTurno('sec1'))
  expect(await terminal.find({ type: 'Text', text: /🙋 Assistente/ })).toBeDefined()
  await terminal.unmount()
})

test('a lista de agentes do motor também põe na sala e marca o fim dos assistentes', async ($, on) => {
  mock.store(on)
  // O que o motor diz dos agentes da conversa: muda no meio do teste.
  let agentes = [{ id: 'sec9', description: 'tarefa', type: 'general-purpose', status: 'running' }] as never[]
  on('agent.list', () => ({ value: agentes }))
  on('turn.start', (_$, e) => ({ turnId: e.turnId }))
  const painel = await $.ui.mount({ ...PAINEL, surface: 'desktop' })
  const sala = async () => String((await painel.find({ type: 'Svg' }))?.props.source ?? '')

  // Um assistente que a central não viu abrir (o mod recarregou, por exemplo).
  await $.turn.start({ text: '', turnId: 'tx', agentId: 'sec9' })
  expect(await sala()).toContain('>trabalhando<')
  expect(await sala()).toContain('>Tarefa<')

  // O motor diz que ele terminou, e um agente de dentro dele começa: a mesa
  // dele mostra o fim, e o agente de dentro não ganha mesa.
  agentes = [
    { id: 'sec9', description: 'tarefa', type: 'general-purpose', status: 'completed' },
    { id: 'neto', description: 'ajuda', type: 'Explore', status: 'running', parentId: 'sec9' },
  ] as never[]
  await $.turn.start({ text: '', turnId: 'ty', agentId: 'neto' })
  expect(await sala()).toContain('>✓ pronto<')
  expect(mesasDeAssistente(await sala())).toBe(1)
  await painel.unmount()
})

test('a central lê o andamento dos assistentes (o que fizeram e escreveram) e finaliza pela ferramenta', async ($, on) => {
  mock.store(on)
  on('agent.spawn', () => ({ model: 'claude-sonnet-5-5', agentId: 'sec1' }))
  on('turn.complete', (_$, e) => ({ text: e.answer }))
  on('tool.call', { tool: 'Read' }, () => ({ result: 'ok' }))
  await $.agent.spawn(abrirSecretario('pesquisar preços'))
  await $.tool.call({ tool: 'Read', file_path: 'C:/pasta/precos.csv', agentId: 'sec1' } as never)
  // Uma linha da resposta do assistente, como o motor guarda.
  await $.session.append({
    message: { type: 'assistant', role: 'assistant', content: [{ type: 'text', text: 'Achei três fornecedores mais baratos.' }] },
    door: 'response',
    origin: { kind: 'model', model: 'claude-sonnet-5-5' },
    uuid: 'linha-1',
    agentId: 'sec1',
  } as never)

  const andamento = await $.tool.call({ tool: 'mcp__central__andamento_dos_projetos' } as never)
  const texto = String(andamento.result ?? andamento.text ?? '')
  expect(texto).toMatch(/Assistente \(sec1\): trabalhando\. Tarefa: "pesquisar preços"/)
  expect(texto).toContain('▸ lendo precos.csv')
  expect(texto).toContain('💬 Achei três fornecedores mais baratos.')

  // Só os assistentes, pelo filtro.
  const so = await $.tool.call({ tool: 'mcp__central__andamento_dos_projetos', projeto: 'assistentes' } as never)
  expect(String(so.result ?? so.text ?? '')).toContain('Assistente (sec1)')

  // Quem ainda trabalha não sai; depois de terminar, sai.
  const cedo = await $.tool.call({ tool: 'mcp__central__finalizar_agentes', projeto: 'assistentes' } as never)
  expect(String(cedo.result ?? cedo.text ?? '')).toMatch(/Nenhum agente terminado/)
  await $.turn.complete(fimDoTurno('sec1'))
  const fim = await $.tool.call({ tool: 'mcp__central__finalizar_agentes' } as never)
  expect(String(fim.result ?? fim.text ?? '')).toContain('1 assistente')
  const depois = await $.tool.call({ tool: 'mcp__central__andamento_dos_projetos' } as never)
  expect(String(depois.result ?? depois.text ?? '')).toMatch(/Nenhum agente na sala/)
})

test('os assistentes ficam guardados para a próxima sessão: quem trabalhava parou, quem terminou continua', async ($, on) => {
  const assistente = (id: string, mudanca: Record<string, unknown>) => ({
    id,
    estado: 'pronto',
    passo: '',
    resumo: 'pesquisar preços',
    nota: '',
    inicio: 1,
    ...mudanca,
  })
  const guardado = new Map<string, unknown>([
    [
      CHAVE_DA_SALA,
      {
        trabalhos: [],
        atividade: { sec1: ['💬 achei'], velho: ['💬 de um que já saiu'] },
        ajudantes: [assistente('sec1', { resposta: 'Achei três fornecedores.' }), assistente('sec2', { estado: 'trabalhando', resumo: 'conferir planilha' })],
      },
    ],
  ])
  const { relogio } = await iniciarCentral($, on, { guardado })
  const painel = await $.ui.mount({ ...PAINEL, surface: 'vscode' })
  await painel.press({ key: 'assistentes:cartao' })
  expect((await painel.find({ type: 'Markdown' }))?.props.text).toBe('Achei três fornecedores.')
  expect(await painel.find({ type: 'Text', text: /parou quando o editor fechou/ })).toBeDefined()

  // Finalizar tira os dois (nenhum trabalha mais), e a sala guardada fica vazia.
  await painel.press({ key: 'assistentes:fim' })
  await relogio.advance(1000)
  const sala = guardado.get(CHAVE_DA_SALA) as { ajudantes?: unknown[]; atividade: Record<string, unknown> }
  expect(sala.ajudantes).toHaveLength(0)
  expect(Object.keys(sala.atividade)).toHaveLength(0)
  await painel.unmount()
})

test('um agente aberto por outro agente não conta como tarefa nova do Assistente', async ($, on) => {
  mock.store(on)
  on('agent.spawn', () => ({ model: 'claude-sonnet-5-5', agentId: 'ajudante-do-secretario' }))
  const painel = await $.ui.mount({ ...PAINEL, surface: 'desktop' })
  await $.agent.spawn({ ...abrirSecretario('ajudar'), parentAgentId: 'sec1' })
  expect(String((await painel.find({ type: 'Svg' }))?.props.source ?? '')).toContain('>livre<')
  await painel.unmount()
})

test('com o painel aberto, a barra em cima do chat não lista os agentes (eles estão no painel)', async ($, on) => {
  on('ui.panes', () => ({ value: [{ id: 'central', plugin: 'central', title: 'Central', isShown: true, isPlaced: true }] as never }))
  await iniciarCentral($, on)
  await $.tool.call({ tool: 'mcp__central__enviar_para_projeto', projeto: 'alfa', pedido: 'muda o botão de comprar' } as never)
  await $.tool.call({ tool: 'mcp__central__enviar_para_projeto', projeto: 'alfa', pedido: 'arruma o rodapé', em_paralelo: true } as never)
  for (const surface of ['terminal', 'desktop', 'vscode'] as const) {
    const faixa = await $.ui.mount({ ...FAIXA, surface })
    // O resto da barra continua: o seletor de projeto e o melhorar pedido.
    expect(await faixa.find({ key: 'projeto' })).toBeDefined()
    expect(await faixa.find({ key: 'melhorar' })).toBeDefined()
    // Nenhuma linha de agente (nem o principal, nem o paralelo).
    expect(await faixa.find({ type: 'Text', text: /alfa/ })).toBeUndefined()
    await faixa.unmount()
  }
})
