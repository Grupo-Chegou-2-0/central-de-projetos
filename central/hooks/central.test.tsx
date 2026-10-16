import { expect, mock, test } from 'claude-code/testing'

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
    file_path: 'C:/Users/Vinic/OneDrive/Documentos/Programação/qualquer/arquivo.ts',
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
