import { expect, mock, test } from 'claude-code/testing'
import { barraEmTexto, desenharSala, estaParado, estimativa, MEDIA_PADRAO_MS, pareceQuePergunta, PARADO_APOS_MS } from './sala'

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
    bodyColumns: 52,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 40 },
    view: {},
  },
} as const

test('a faixa mostra o uso do plano em todo lugar que desenha', async ($, on) => {
  on('ui.panes', () => ({ value: [] }))
  for (const surface of ['terminal', 'desktop'] as const) {
    const faixa = await $.ui.mount({ ...FAIXA, surface })
    expect(await faixa.find({ type: 'Text', text: /plano/i })).toBeDefined()
    await faixa.unmount()
  }
})

test('o painel mostra as três partes e o botão troca o modo', async ($, on) => {
  mock.store(on)
  for (const surface of ['terminal', 'desktop', 'vscode'] as const) {
    const painel = await $.ui.mount({ ...PAINEL, surface })
    expect(await painel.find({ type: 'Text', text: /Central de Projetos/ })).toBeDefined()
    expect(await painel.find({ type: 'Text', text: /Clique no projeto/ })).toBeDefined()
    expect(await painel.find({ type: 'Text', text: /plano/i })).toBeDefined()
    if (surface === 'terminal') expect(await painel.find({ type: 'Text', text: /Sala/ })).toBeDefined()
    else expect(await painel.find({ type: 'Svg' })).toBeDefined()

    await painel.press({ key: 'trocar' })
    expect(await painel.find({ type: 'Text', text: /● Trocar sozinho/ })).toBeDefined()
    await painel.press({ key: 'sugerir' })
    expect(await painel.find({ type: 'Text', text: /● Só sugerir/ })).toBeDefined()
    await painel.unmount()
  }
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
  })
  expect(r.isError === true || r.deny !== undefined).toBe(true)
})

test('um atalho (junção do Windows) para uma pasta também é projeto', async ($, on) => {
  mock.store(on)
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.root', () => ({ value: 'C:/Central' }))
  on('env.get', () => ({ value: undefined }))
  on('session.usage', () => ({ value: { rateLimits: [] } }))
  on('process.run', () => ({ value: { exitCode: 1, stdout: '', stderr: '' } }))
  on('clock.every', () => ({ value: undefined }))
  on('tool.register', () => ({ value: undefined }))
  on('fs.exists', (_, e) => ({ value: /central.json$|Projetos$/.test(e.path) }))
  on('fs.read', () => ({ value: JSON.stringify({ raiz: 'C:/Projetos' }) }))
  on('fs.list', () => ({
    value: [
      { name: 'pasta-comum', kind: 'dir', size: 0, mtimeMs: 0, isLink: false },
      { name: 'atalho-de-pasta', kind: 'other', size: 0, mtimeMs: 0, isLink: true },
      { name: 'atalho-de-arquivo', kind: 'other', size: 0, mtimeMs: 0, isLink: true },
      { name: 'arquivo.txt', kind: 'file', size: 1, mtimeMs: 0, isLink: false },
    ],
  }))
  on('fs.stat', (_, e) => ({
    value: { kind: e.path.endsWith('atalho-de-pasta') ? 'dir' : 'file', size: 0, mtimeMs: 0, isLink: true },
  }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('command.register', () => ({ value: { command: 'central' } }))

  await $.session.start({ cwd: 'C:/Central', surface: 'desktop', isInteractive: true })
  const r = await $.tool.call({ tool: 'mcp__central__listar_projetos' })
  const texto = JSON.stringify(r)
  expect(texto).toMatch(/pasta-comum/)
  expect(texto).toMatch(/atalho-de-pasta/)
  expect(texto).not.toMatch(/atalho-de-arquivo|arquivo\.txt/)
})

test('um agente sem sinal há mais de 5 minutos aparece como PARADO na sala', async () => {
  const agora = 10_000_000
  const base = {
    id: 'a1',
    pasta: 'C:/p',
    nome: 'projeto',
    estado: 'trabalhando' as const,
    passo: 'rodando um comando',
    resumo: 'x',
    isParalelo: false,
    nota: '',
  }
  const parado = { ...base, ultimaAtividade: agora - PARADO_APOS_MS - 60_000 }
  const vivo = { ...base, id: 'a2', ultimaAtividade: agora - 30_000 }
  const semMarca = { ...base, id: 'a3' }

  expect(estaParado(parado, agora)).toBe(true)
  expect(estaParado(vivo, agora)).toBe(false)
  expect(estaParado(semMarca, agora)).toBe(false)
  expect(estaParado({ ...parado, estado: 'pronto' }, agora)).toBe(false)

  expect(desenharSala([parado], false, undefined, agora).svg).toMatch(/PARADO/)
  expect(desenharSala([vivo], false, undefined, agora).svg).not.toMatch(/PARADO/)

  // A central (o boneco do meio) também avisa quantos estão parados, e o boneco parado ganha o "!" vermelho.
  const comParado = desenharSala([parado, vivo], false, undefined, agora).svg
  expect(comParado).toContain('⚠ 1 PARADO')
  expect(comParado).toContain('data-parado="a1"')
  expect(comParado).not.toContain('data-parado="a2"')
  expect(desenharSala([parado, { ...parado, id: 'a9' }], false, undefined, agora).svg).toContain('⚠ 2 PARADOS')
})

test('os botões de ajuste ligam, e o modo zen esconde as linhas de ferramenta', async ($, on) => {
  mock.store(on)
  // O desenho normal da linha da ferramenta, que no Claude de verdade vem do próprio Claude.
  on('ui.render', { component: 'ToolUse' }, ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>Read a.txt</Text>
  })
  const painel = await $.ui.mount({ ...PAINEL, surface: 'terminal' })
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
  expect(await painel.find({ type: 'Text', text: /sem palavras técnicas/ })).toBeDefined()
  await painel.select({ key: 'audio:voz', value: 'pt-BR-AntonioNeural' })

  const depois = await $.ui.mount({
    plugin: 'central',
    surface: 'terminal',
    component: 'ToolUse',
    props: { tool_use_id: 'teste', tool: 'Read', input: { file_path: 'a.txt' }, isRunning: false, isErrored: false, isInterrupted: false },
  })
  expect(await depois.find({ type: 'Text', text: /Read|a\.txt/ })).toBeUndefined()
  await depois.unmount()
  await painel.unmount()
})

test('quando espera uma resposta sua, o bonequinho sai da mesa e dança, e a sala vira discoteca', () => {
  const pronto = {
    id: 'p1',
    pasta: 'C:/p',
    nome: 'projeto',
    estado: 'pronto' as const,
    passo: '',
    resumo: 'x',
    isParalelo: false,
    nota: '',
  }

  // A central esperando você: ela dança e a sala pisca.
  const central = desenharSala([], true, undefined, undefined, true).svg
  expect(central).toContain('data-danca')
  expect(central).toContain('data-disco')
  expect(central).toContain('preciso de você')

  // Sem espera, tudo quieto.
  const quieta = desenharSala([pronto], true).svg
  expect(quieta).not.toContain('data-danca')
  expect(quieta).not.toContain('data-disco')

  // Um agente que terminou e espera sua resposta também dança.
  const agente = desenharSala([{ ...pronto, aguardaVoce: true }], true).svg
  expect(agente).toContain('data-danca')
  expect(agente).toContain('data-disco')
  expect(agente).toContain('espera você')

  // Quem ainda trabalha não dança, mesmo com a marca.
  expect(desenharSala([{ ...pronto, estado: 'trabalhando' as const, aguardaVoce: true }], true).svg).not.toContain('data-danca')
})

test('reconhece quando uma resposta espera resposta do usuário', () => {
  expect(pareceQuePergunta('Feito. Quer que eu continue?')).toBe(true)
  expect(pareceQuePergunta('Responda «confirmo» para eu mandar.')).toBe(true)
  expect(pareceQuePergunta('Pronto, tudo entregue. A pasta já está aberta.')).toBe(false)
})

test('sem histórico, a média é 10 min e a barra não diz que é estimada', () => {
  expect(estimativa([], 0)).toEqual({ media: MEDIA_PADRAO_MS, fracao: 0, passou: false, isEstimada: false })
  // Duas amostras ainda não bastam: continua no padrão.
  expect(estimativa([60_000, 120_000], 0).media).toBe(MEDIA_PADRAO_MS)
  expect(estimativa([], 5 * 60_000).fracao).toBe(0.5)
  // Relógio que volta no tempo não pode dar barra negativa.
  expect(estimativa([], -60_000).fracao).toBe(0)
})

test('com três ou mais pedidos, a média é a mediana das últimas durações', () => {
  // Mediana de [2, 4, 9] é 4 minutos; a média aritmética seria 5.
  const duracoes = [2 * 60_000, 9 * 60_000, 4 * 60_000]
  const r = estimativa(duracoes, 2 * 60_000)
  expect(r.media).toBe(4 * 60_000)
  expect(r.fracao).toBe(0.5)
  expect(r.isEstimada).toBe(true)
  // Par: média dos dois do meio.
  expect(estimativa([1 * 60_000, 3 * 60_000, 5 * 60_000, 7 * 60_000], 0).media).toBe(4 * 60_000)
})

test('a barra para em 95% e avisa quando o pedido passa da média', () => {
  const dentro = estimativa([4 * 60_000, 4 * 60_000, 4 * 60_000], 2 * 60_000)
  expect(dentro.passou).toBe(false)
  expect(dentro.fracao).toBe(0.5)

  // Quase no fim da média: a barra encosta no teto, mas ainda não passou.
  const quase = estimativa([4 * 60_000, 4 * 60_000, 4 * 60_000], 3.9 * 60_000)
  expect(quase.passou).toBe(false)
  expect(quase.fracao).toBe(0.95)

  const passou = estimativa([4 * 60_000, 4 * 60_000, 4 * 60_000], 30 * 60_000)
  expect(passou.passou).toBe(true)
  expect(passou.fracao).toBe(0.95)
})

test('a sala desenha a barra de progresso só de quem está trabalhando', () => {
  const trabalhando = {
    id: 'a',
    pasta: 'C:/x',
    nome: 'produtividade-com-ia',
    estado: 'trabalhando' as const,
    passo: 'lendo',
    resumo: 'pedido',
    isParalelo: false,
    nota: '',
    iniciadoEm: Date.now() - 2 * 60_000,
  }
  const com = desenharSala([trabalhando], true, undefined, undefined, false, { 'C:/x': [4 * 60_000, 4 * 60_000, 4 * 60_000] }).svg
  expect(com).toContain('data-progresso')
  expect(com).toContain('~2 min')

  const pronto = { ...trabalhando, estado: 'pronto' as const }
  expect(desenharSala([pronto], true).svg).not.toContain('data-progresso')
})

test('a faixa do chat mostra a mesma barra em texto, com o tempo que falta', () => {
  const agente = {
    id: 'b',
    pasta: 'C:/y',
    nome: 'projeto',
    estado: 'trabalhando' as const,
    passo: '',
    resumo: '',
    isParalelo: false,
    nota: '',
    iniciadoEm: 0,
  }
  const meio = barraEmTexto(agente, 2 * 60_000, { 'C:/y': [4 * 60_000, 4 * 60_000, 4 * 60_000] })
  expect(meio).toContain('▰▰▰▰▰▱▱▱▱▱')
  expect(meio).toContain('50%')
  expect(meio).toContain('faltam ~2 min')
  expect(meio).not.toContain('padrão')

  const sem = barraEmTexto(agente, 60_000)
  expect(sem).toContain('(padrão)')

  const passou = barraEmTexto(agente, 30 * 60_000, { 'C:/y': [4 * 60_000, 4 * 60_000, 4 * 60_000] })
  expect(passou).toContain('passou da média')
})
