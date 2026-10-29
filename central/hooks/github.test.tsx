import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { EngineInterface, On, ProcessRunInit, ProcessRunResult } from 'claude-code'

import type { Git } from '../types'
import { gitParaCentral, lerGit, linhaDaAtualizacao, marcasDoGit, opcoesDoGit, resumoDaAtualizacao, textoDoGit, trazerDoGitHub } from './github'

const RAIZ = 'C:/Users/SEU-USUARIO/Documentos/Programação'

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

// Como o git de uma pasta responde. Sem dizer nada: repositório em dia no ramo main.
type Repo = {
  isRepo?: boolean
  prefixo?: string
  remotos?: string[]
  ramo?: string
  seguido?: string
  url?: string
  isBuscaOk?: boolean
  temCommit?: boolean
  contagem?: string
  autores?: string
  status?: string
  temRamoNoGitHub?: boolean
  fora?: string
  // Os arquivos que as novidades do GitHub mudam (um por linha).
  chegandoArquivos?: string
  // A junção falha (o git recusa).
  isJuncaoRecusada?: boolean
  // Uma operação do git pela metade ("MERGE_HEAD", "REBASE_HEAD"...).
  pelaMetade?: string
}

type Chamada = { argv: readonly string[]; cwd?: string; env?: Record<string, string> }

// O git de mentira: responde por pasta, como o de verdade, e anota cada chamada.
const responderComoGit = (repos: Record<string, Repo>, chamadas: Chamada[]) => (argv: readonly string[], init?: ProcessRunInit): ProcessRunResult => {
  chamadas.push({ argv, cwd: init?.cwd, env: init?.env })
  const ok = (stdout = '') => ({ exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false })
  const erro = (exitCode = 1) => ({ exitCode, stdout: '', stderr: 'fatal', isStdoutTruncated: false, isStderrTruncated: false })
  const [exe, ...resto] = argv
  if (exe !== 'git') return erro()
  if (resto[0] === '--version') return ok('git version 2.52.0.windows.1\n')
  const args = resto[0] === '--no-optional-locks' ? resto.slice(1) : resto
  const r = repos[(init?.cwd ?? '').split('/').pop() ?? '']
  if (!r || r.isRepo === false) return erro(128)
  const cmd = args.join(' ')
  if (cmd === 'rev-parse --show-prefix') return ok(`${r.prefixo ?? ''}\n`)
  if (cmd === 'remote') return ok(`${(r.remotos ?? ['origin']).join('\n')}\n`)
  if (cmd === 'symbolic-ref --quiet --short HEAD') return r.ramo === '' ? erro() : ok(`${r.ramo ?? 'main'}\n`)
  if (args[0] === 'for-each-ref') return ok(r.seguido ?? `origin\torigin/${r.ramo ?? 'main'}\n`)
  if (args[0] === 'remote' && args[1] === 'get-url') return ok(`${r.url ?? 'https://github.com/time/repo.git'}\n`)
  if (args[0] === 'config') return erro()
  if (args[0] === 'fetch') return r.isBuscaOk === false ? erro(128) : ok()
  if (/^rev-parse --verify --quiet [A-Z_]+_HEAD$/.test(cmd)) return r.pelaMetade && cmd.endsWith(r.pelaMetade) ? ok('abc\n') : erro()
  if (args[0] === 'diff' && args[1] === '--name-only') return ok(r.chegandoArquivos ?? '')
  if (args[0] === 'merge') {
    if (r.isJuncaoRecusada) return erro()
    // Avançou: a pasta fica em dia com o GitHub.
    r.contagem = '0\t0'
    return ok()
  }
  if (cmd.startsWith('rev-parse --verify --quiet refs/remotes/')) return r.temRamoNoGitHub ? ok('abc\n') : erro()
  if (cmd === 'rev-parse --verify --quiet HEAD') return r.temCommit === false ? erro() : ok('abc\n')
  if (args[0] === 'rev-list' && args[1] === '--left-right') return ok(`${r.contagem ?? '0\t0'}\n`)
  if (args[0] === 'rev-list') return ok(`${r.fora ?? '0'}\n`)
  if (args[0] === 'log') return ok(r.autores ?? '')
  if (args[0] === 'status') return ok(r.status ?? '')
  return erro()
}

// O git de mentira embaixo da central (o motor responde por ele). `antes`
// responde primeiro, quando sabe (o git da junção de um agente paralelo).
const gitDeMentira = (
  on: On,
  repos: Record<string, Repo>,
  antes?: (argv: readonly string[], init?: ProcessRunInit) => ProcessRunResult | undefined,
) => {
  const chamadas: Chamada[] = []
  const responder = responderComoGit(repos, chamadas)
  on('process.run', (_$, e) => ({ value: antes?.(e.argv, e.init) ?? responder(e.argv, e.init) }))
  return chamadas
}

// O git da cópia paralela e da junção, como a central o usa (com nome e e-mail
// da Central na frente). `isConflito`: a junção bate em mudanças daqui;
// `isSemRemoto`: a pasta não está ligada ao GitHub.
const gitDaJuncao = (isConflito: boolean, isSemRemoto = false) => (argv: readonly string[]): ProcessRunResult | undefined => {
  const ok = (stdout = '') => ({ exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false })
  const erro = (exitCode = 1) => ({ exitCode, stdout: '', stderr: 'conflito', isStdoutTruncated: false, isStderrTruncated: false })
  if (argv[0] === 'cmd') return ok()
  if (argv[0] !== 'git' || argv[1] !== '-c') return undefined
  const args = argv.slice(5)
  const cmd = args.join(' ')
  if (cmd === 'remote') return ok(isSemRemoto ? '' : 'origin\n')
  if (cmd === 'rev-parse --show-toplevel') return ok(`${RAIZ}/alfa\n`)
  if (cmd === 'rev-parse --path-format=absolute --git-common-dir') return ok(`${RAIZ}/alfa/.git\n`)
  if (cmd === 'write-tree') return ok('arvore\n')
  if (cmd === 'rev-parse --verify -q HEAD') return ok('cabeca\n')
  if (args[0] === 'commit-tree') return ok('foto\n')
  if (args[0] === 'diff' && args[1] === '--cached') return erro(1)
  if (cmd === 'rev-parse HEAD') return ok('trabalho-do-agente\n')
  if (args[0] === 'merge-tree') return isConflito ? erro(1) : ok('arvore-juntada\n')
  if (args[0] === 'diff') return ok('M\0src/botao.ts\0A\0src/novo.ts\0')
  return ok()
}

// O git de mentira direto na conferência, sem a central em volta: um `$` de
// mod que só sabe rodar o git.
const soGit = (repos: Record<string, Repo>) => {
  const chamadas: Chamada[] = []
  const responder = responderComoGit(repos, chamadas)
  const $ = { process: { run: async (argv: readonly string[], init?: ProcessRunInit) => responder(argv, init) } } as unknown as EngineInterface
  return { $, chamadas }
}

const OPCOES = opcoesDoGit('git version 2.52.0.windows.1', false)

test('a conferência de uma pasta: novidades do time e coisa só aqui, sem pedir senha e sem travar nada', async () => {
  const { $, chamadas } = soGit({
    alfa: { contagem: '1\t3', autores: 'Ana\nBruno\nAna\n', status: ' M a.ts\n?? b.ts\n' },
  })
  const g = await lerGit($, `${RAIZ}/alfa`, OPCOES)
  expect(g).toMatchObject({ ramo: 'main', chegando: 3, naoEnviados: 1, arquivos: 2, autores: ['Ana', 'Bruno'] })

  // Sem janela de senha, sem pergunta no terminal, sem o arquivo que um `git pull` usa.
  const busca = chamadas.find(c => c.argv.includes('fetch'))
  expect(busca?.argv).toContain('--no-write-fetch-head')
  expect(busca?.argv).toContain('origin')
  expect(busca?.env?.GIT_TERMINAL_PROMPT).toBe('0')
  expect(busca?.env?.GCM_INTERACTIVE).toBe('never')
  expect(busca?.cwd).toBe(`${RAIZ}/alfa`)
  // Nenhuma conferência trava o índice do projeto (um agente pode estar usando).
  for (const c of chamadas.filter(c => c.argv[1] !== '--version')) expect(c.argv[1]).toBe('--no-optional-locks')
  // E nenhuma mexe nos arquivos: só leitura e a busca.
  const comandos = chamadas.map(c => c.argv[2])
  for (const proibido of ['pull', 'merge', 'reset', 'checkout', 'stash', 'commit', 'push', 'add']) expect(comandos).not.toContain(proibido)
})

test('pasta sem GitHub, dentro de outro repositório, ou que falha na conferência: sem alerta', async () => {
  const { $ } = soGit({
    solta: { isRepo: false },
    semRemoto: { remotos: [] },
    dentro: { prefixo: 'sub/' },
    semInternet: { isBuscaOk: false, contagem: '0\t5' },
  })
  expect(await lerGit($, `${RAIZ}/solta`, OPCOES)).toBe('sem-github')
  expect(await lerGit($, `${RAIZ}/semRemoto`, OPCOES)).toBe('sem-github')
  expect(await lerGit($, `${RAIZ}/dentro`, OPCOES)).toBe('sem-github')
  expect(await lerGit($, `${RAIZ}/semInternet`, OPCOES)).toBe('falhou')
  // Pasta que o git nem reconhece: fica quieta, sem alerta.
  expect(await lerGit($, `${RAIZ}/qualquer`, OPCOES)).toBe('sem-github')
})

test('ramo que nunca foi enviado conta o que não está no GitHub; com SSH, o modo sem perguntas', async () => {
  const { $, chamadas } = soGit({
    novo: { ramo: 'teste', seguido: '', fora: '4', url: 'git@github.com:time/novo.git' },
    gemeo: { ramo: 'dev', seguido: '', temRamoNoGitHub: true, contagem: '0\t2', autores: 'Caio\n' },
  })
  expect(await lerGit($, `${RAIZ}/novo`, OPCOES)).toMatchObject({ ramo: 'teste', chegando: 0, naoEnviados: 4 })
  const busca = chamadas.find(c => c.argv.includes('fetch') && c.cwd?.endsWith('/novo'))
  expect(busca?.env?.GIT_SSH_COMMAND).toBe('ssh -o BatchMode=yes')
  // Sem acompanhamento, vale o ramo de mesmo nome no GitHub.
  expect(await lerGit($, `${RAIZ}/gemeo`, OPCOES)).toMatchObject({ ramo: 'dev', chegando: 2, autores: ['Caio'] })
  // Git antigo: busca sem a opção que ele não conhece.
  expect(opcoesDoGit('git version 2.25.1', false).isSemFetchHead).toBe(false)
})

// O git de mentira com um gh que sabe dar o token de cada conta.
const comGh = (repos: Record<string, Repo>, tokens: Record<string, string>) => {
  const chamadas: Chamada[] = []
  const responder = responderComoGit(repos, chamadas)
  const $ = {
    process: {
      run: async (argv: readonly string[], init?: ProcessRunInit) => {
        if (argv[0] !== 'gh') return responder(argv, init)
        chamadas.push({ argv, cwd: init?.cwd, env: init?.env })
        const conta = argv[argv.indexOf('--user') + 1] ?? ''
        const token = tokens[conta]
        return token
          ? { exitCode: 0, stdout: `${token}\n`, stderr: '', isStdoutTruncated: false, isStderrTruncated: false }
          : { exitCode: 1, stdout: '', stderr: 'no account', isStdoutTruncated: false, isStderrTruncated: false }
      },
    },
  } as unknown as EngineInterface
  return { $, chamadas }
}

test('central com conta própria do GitHub: a busca usa o token dela só no próprio comando', async () => {
  const { $, chamadas } = comGh(
    { pessoal: { contagem: '0\t2', autores: 'Ana\n' }, comSsh: { url: 'git@github.com:time/repo.git' } },
    { pessoalconta: 'tok-pessoal' },
  )
  const opcoes = opcoesDoGit('git version 2.52.0.windows.1', false, 'pessoalconta')
  expect(opcoes.contaDoGitHub).toBe('pessoalconta')
  expect(await lerGit($, `${RAIZ}/pessoal`, opcoes)).toMatchObject({ chegando: 2, autores: ['Ana'] })
  const gh = chamadas.find(c => c.argv[0] === 'gh')
  expect(gh?.argv).toEqual(['gh', 'auth', 'token', '--hostname', 'github.com', '--user', 'pessoalconta'])
  const busca = chamadas.find(c => c.argv.includes('fetch'))
  expect(busca?.env?.GH_TOKEN).toBe('tok-pessoal')
  expect(busca?.env?.GIT_TERMINAL_PROMPT).toBe('0')
  // Só a busca leva o token; nenhum outro comando, e nada troca a conta ativa.
  for (const c of chamadas.filter(c => !c.argv.includes('fetch'))) expect(c.env?.GH_TOKEN).toBeUndefined()
  expect(chamadas.some(c => c.argv.includes('switch'))).toBe(false)

  // Antes de começar um pedido, a mesma conta.
  chamadas.length = 0
  expect(await trazerDoGitHub($, `${RAIZ}/pessoal`, opcoes)).toMatchObject({ estado: 'trouxe', quantos: 2 })
  expect(chamadas.find(c => c.argv.includes('fetch'))?.env?.GH_TOKEN).toBe('tok-pessoal')

  // Com SSH, o token não vale: nem é pedido.
  chamadas.length = 0
  await lerGit($, `${RAIZ}/comSsh`, opcoes)
  expect(chamadas.some(c => c.argv[0] === 'gh')).toBe(false)
})

test('central sem conta própria (a do trabalho): a busca segue com a conta ativa, sem pedir token', async () => {
  const { $, chamadas } = comGh({ alfa: { contagem: '0\t1', autores: 'Bia\n' } }, { qualquer: 'tok' })
  expect(await lerGit($, `${RAIZ}/alfa`, OPCOES)).toMatchObject({ chegando: 1 })
  expect(chamadas.some(c => c.argv[0] === 'gh')).toBe(false)
  expect(chamadas.find(c => c.argv.includes('fetch'))?.env?.GH_TOKEN).toBeUndefined()
  // Conta que o gh não conhece: busca sem token (e falha quieta, como antes).
  const semToken = comGh({ alfa: {} }, {})
  await lerGit(semToken.$, `${RAIZ}/alfa`, opcoesDoGit('git version 2.52.0.windows.1', false, 'desconhecida'))
  expect(semToken.chamadas.find(c => c.argv.includes('fetch'))?.env?.GH_TOKEN).toBeUndefined()
  // Nome de conta inválido no central.json é ignorado.
  expect(opcoesDoGit('git version 2.52.0.windows.1', false, 'a b; rm').contaDoGitHub).toBeUndefined()
})

test('as palavras dos alertas: marcas curtas, a linha do painel e a frase da central', () => {
  const g: Git = { ramo: 'main', chegando: 3, autores: ['Ana', 'Bruno'], arquivos: 2, naoEnviados: 1, em: 0 }
  expect(marcasDoGit(g)).toBe('✉3 ⇡3')
  expect(textoDoGit(g)).toBe('3 novidades no GitHub de Ana e Bruno que ainda não estão aqui · só neste computador: 2 arquivos mudados e 1 envio pendente')
  expect(gitParaCentral(g)).toBe(
    'o GitHub tem 3 commits novos no ramo main de Ana e Bruno que ainda não estão neste computador; 2 arquivos mudados neste computador sem commit; 1 commit feito neste computador e não enviado ao GitHub',
  )
  const emDia: Git = { ramo: 'main', chegando: 0, autores: [], arquivos: 0, naoEnviados: 0, em: 0 }
  expect(marcasDoGit(emDia)).toBe('')
  expect(marcasDoGit(undefined)).toBe('')
  expect(marcasDoGit({ ...emDia, naoEnviados: 2 })).toBe('⇡2')
})

type Agente = { argv: readonly string[]; cwd?: string; input?: string }

// A central de verdade, com o motor embaixo só no que ela usa ao iniciar e ao
// rodar o agente de um projeto (que responde e termina).
// `juncao`: a cópia paralela e a junção funcionam (com ou sem conflito), e o
// primeiro agente demora, para o segundo pedido ir como paralelo.
const iniciarCentral = async ($: Engine, on: On, repos: Record<string, Repo>, juncao?: 'ok' | 'conflito', isSemRemoto = false) => {
  mock.store(on)
  const relogio = mock.clock(on, { now: 1_000_000 })
  const agentes: Agente[] = []
  const contextos: string[][] = []
  const enviados: string[] = []
  on('session.start', (_$, e) => ({ cwd: e.cwd }))
  on('session.root', () => ({ value: 'C:/central' }))
  on('session.surfaces', () => ({ value: ['desktop'] }))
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
  on('ui.toast', () => ({ value: undefined }))
  on('ui.panes', () => ({ value: [{ id: 'central', plugin: 'central', title: 'Central', isShown: true, isPlaced: true }] as never }))
  on('prompt.submit', (_$, e) => {
    contextos.push([...(e.context ?? [])])
    enviados.push(e.text)
    return { text: e.text }
  })
  on('model.complete', () => ({ value: { isAnswered: true as const, text: '{}', usage: USO } }))
  on('process.spawn', async function* (_$, e) {
    agentes.push({ argv: e.argv, cwd: e.cwd, input: e.input })
    if (juncao && agentes.length === 1) await relogio.sleep(5000)
    const linha = (dado: unknown) => ({ stream: 'stdout' as const, text: `${JSON.stringify(dado)}\n` })
    yield linha({ type: 'result', subtype: 'success', is_error: false, result: 'Pronto.', session_id: 'sessao' })
    return { value: { code: 0, signal: null } }
  })
  const chamadas = gitDeMentira(on, repos, juncao ? gitDaJuncao(juncao === 'conflito', isSemRemoto) : undefined)
  await $.session.start({ cwd: 'C:/central', surface: 'desktop', isInteractive: true })
  return { relogio, agentes, contextos, chamadas, enviados }
}

// Um pedido normal que demora e, enquanto isso, um paralelo que termina logo.
const pedidoMaisParalelo = async ($: Engine, relogio: { advance: (ms: number) => Promise<void> }) => {
  await $.tool.call({ tool: 'mcp__central__enviar_para_projeto', projeto: 'alfa', pedido: 'muda o botão' } as never)
  await relogio.advance(1500)
  await $.tool.call({ tool: 'mcp__central__enviar_para_projeto', projeto: 'alfa', pedido: 'arruma o rodapé', em_paralelo: true } as never)
  await relogio.advance(1500)
  await relogio.advance(6000)
}

// O fim do pedido de juntar ou de enviar: o que vem depois do "Pedido:" do prefácio.
const corpoDoPedido = (entrada: string) => entrada.slice(entrada.indexOf('\nPedido:\n') + '\nPedido:\n'.length)

test('a junção sem conflito termina salvando e enviando ao main: o agente principal começa logo, na mesma pasta', async ($, on) => {
  const { relogio, agentes, enviados } = await iniciarCentral($, on, {}, 'ok')
  await pedidoMaisParalelo($, relogio)
  // O principal, o paralelo e, por último, o envio ao main, pelo agente principal.
  expect(agentes).toHaveLength(3)
  expect(agentes[1]?.argv.join(' ')).toContain('(paralelo)')
  const envio = agentes[2]
  expect(envio?.cwd).toBe(`${RAIZ}/alfa`)
  expect(envio?.argv.join(' ')).not.toContain('(paralelo)')
  const texto = corpoDoPedido(envio?.input ?? '')
  expect(texto).toContain('trabalho de um agente paralelo (pedido "arruma o rodapé")')
  expect(texto).toContain('Este pedido termina essa junção.')
  expect(texto).toContain('Arquivos juntados: src/botao.ts, src/novo.ts.')
  expect(texto).toContain('Salve essas mudanças (commit) e envie ao ramo principal (main) do GitHub, trazendo antes o que houver de mais novo e juntando sem perder nada.')
  expect(texto).toContain('Se o projeto tem ramo e ambiente de teste no fluxo, a versão de teste vai só ao ramo de teste e para lá: o main só recebe quando a pessoa pede a versão oficial.')
  expect(texto).toContain('se enviar ao main publicar algo que o usuário pediu para segurar, não envie e avise')
  expect(texto).toContain('Vale também quando as instruções do projeto mandam segurar a publicação.')
  // Outra sessão enviando no mesmo projeto: espera, mas nunca mais de 15 minutos.
  expect(texto).toContain('veja se outra sessão está salvando ou enviando neste mesmo projeto agora')
  expect(texto).toContain('por no máximo 15 minutos; depois disso, envie assim mesmo')
  expect(texto).toContain('Na resposta, diga o que foi enviado.')
  // O prefácio de sempre: traz o GitHub antes e conta o que chegou.
  expect(envio?.input ?? '').toContain('Antes de começar: se esta pasta estiver ligada ao GitHub')
  // A central fica sabendo que o envio já começou, para não mandar outro igual.
  const juncao = enviados.find(t => t.includes('[Junção no projeto alfa]')) ?? ''
  expect(juncao).toContain('O Claude do projeto já começou a salvar e enviar esse trabalho ao main, como parte da junção')
  expect(juncao).toContain('não mande outro pedido igual')
  // Ele aparece na sala como mais um agente do projeto, e nenhum envio a mais aparece depois.
  const andamento = await $.tool.call({ tool: 'mcp__central__andamento_dos_projetos', projeto: 'alfa' } as never)
  expect(String(andamento.result ?? andamento.text ?? '')).toContain('enviar ao main o trabalho paralelo')
  await relogio.advance(10_000)
  expect(agentes).toHaveLength(3)
})

test('se a junção do paralelo der conflito, o agente principal junta e ele mesmo salva e envia ao main, sem envio a mais', async ($, on) => {
  const { relogio, agentes, enviados } = await iniciarCentral($, on, {}, 'conflito')
  await pedidoMaisParalelo($, relogio)
  // O terceiro agente é o que junta à mão, e é ele quem termina a junção enviando.
  expect(agentes).toHaveLength(3)
  const entrada = agentes[2]?.input ?? ''
  const texto = corpoDoPedido(entrada)
  expect(texto).toContain('a central não conseguiu juntar sozinha')
  expect(texto).not.toContain('Não faça commit')
  expect(texto).toContain('não faça merge nem cherry-pick dessa branch')
  expect(texto).toContain('Depois de juntar, termine a junção:')
  expect(texto).toContain('Salve o que você juntou (commit) e envie ao ramo principal (main) do GitHub, trazendo antes o que houver de mais novo e juntando sem perder nada.')
  expect(texto).toContain('Se o projeto tem ramo e ambiente de teste no fluxo, a versão de teste vai só ao ramo de teste e para lá: o main só recebe quando a pessoa pede a versão oficial.')
  expect(texto).toContain('Vale também quando as instruções do projeto mandam segurar a publicação.')
  expect(texto).toContain('por no máximo 15 minutos; depois disso, envie assim mesmo')
  expect(texto).toContain('diga o que foi juntado, o que ficou de fora e o que foi enviado')
  // Ele também traz o GitHub antes de começar, como todo pedido de verdade.
  expect(entrada).toContain('Antes de começar: se esta pasta estiver ligada ao GitHub')
  // Nenhum pedido de envio separado: nem na hora, nem depois que ele termina.
  for (const a of agentes) expect(a.input ?? '').not.toContain('Arquivos juntados')
  await relogio.advance(10_000)
  expect(agentes).toHaveLength(3)
  expect(enviados.some(t => t.includes('[Junção no projeto alfa]'))).toBe(false)
})

test('projeto sem GitHub: a junção só salva, não tenta enviar e não dá erro', async ($, on) => {
  const { relogio, agentes, enviados } = await iniciarCentral($, on, {}, 'ok', true)
  await pedidoMaisParalelo($, relogio)
  expect(agentes).toHaveLength(3)
  const texto = corpoDoPedido(agentes[2]?.input ?? '')
  expect(texto).toContain('Arquivos juntados: src/botao.ts, src/novo.ts.')
  expect(texto).toContain('Salve essas mudanças (commit). Esta pasta não tem repositório remoto (não está ligada ao GitHub): não tente enviar; isso não é erro.')
  expect(texto).not.toContain('envie ao ramo principal')
  expect(texto).toContain('Na resposta, diga o que foi salvo.')
  const juncao = enviados.find(t => t.includes('[Junção no projeto alfa]')) ?? ''
  expect(juncao).toContain('Este projeto não está ligado ao GitHub')
  expect(juncao).toContain('Não mande pedido de envio.')
  expect(enviados.some(t => t.includes('[Falha no projeto'))).toBe(false)
  const andamento = await $.tool.call({ tool: 'mcp__central__andamento_dos_projetos', projeto: 'alfa' } as never)
  expect(String(andamento.result ?? andamento.text ?? '')).toContain('salvar o trabalho paralelo')
})

test('projeto sem GitHub, com conflito: o agente principal junta e só salva, sem tentar enviar', async ($, on) => {
  const { relogio, agentes, enviados } = await iniciarCentral($, on, {}, 'conflito', true)
  await pedidoMaisParalelo($, relogio)
  expect(agentes).toHaveLength(3)
  const texto = corpoDoPedido(agentes[2]?.input ?? '')
  expect(texto).toContain('a central não conseguiu juntar sozinha')
  expect(texto).toContain('Salve o que você juntou (commit). Esta pasta não tem repositório remoto (não está ligada ao GitHub): não tente enviar; isso não é erro.')
  expect(texto).not.toContain('envie ao ramo principal')
  expect(texto).toContain('o que foi salvo')
  expect(enviados.some(t => t.includes('[Falha no projeto'))).toBe(false)
})

test('os alertas do GitHub aparecem na lista de projetos, no painel e no que a central lê', async ($, on) => {
  // alfa: o time mandou 3 commits e há 2 arquivos mudados aqui; beta: a conferência falha.
  const { relogio, chamadas } = await iniciarCentral($, on, {
    alfa: { contagem: '0\t3', autores: 'Ana\nBruno\n', status: ' M a.ts\n?? b.ts\n' },
    beta: { isBuscaOk: false },
  })
  // Antes da primeira conferência, nada.
  expect(chamadas.some(c => c.argv.includes('fetch'))).toBe(false)
  await relogio.advance(16_000)
  expect(chamadas.filter(c => c.argv.includes('fetch'))).toHaveLength(2)

  // A lista de projetos (o seletor em cima do chat): as marcas ao lado do nome.
  for (const surface of ['terminal', 'desktop', 'vscode'] as const) {
    const faixa = await $.ui.mount({ ...FAIXA, surface })
    const opcoes = (await faixa.find({ key: 'projeto' }))?.props.options as { value: string; label?: string }[]
    expect(opcoes.find(o => o.value === 'alfa')?.label).toBe('alfa  ✉3 ⇡2')
    expect(opcoes.find(o => o.value === 'beta')?.label).toBe('beta')
    // Com alfa escolhido, uma linha curta diz o que é.
    await faixa.select({ key: 'projeto', value: 'alfa' })
    expect(await faixa.find({ type: 'Text', text: /3 novidades no GitHub de Ana e Bruno/ })).toBeDefined()
    await faixa.select({ key: 'projeto', value: 'beta' })
    expect(await faixa.find({ type: 'Text', text: /novidades no GitHub/ })).toBeUndefined()
    await faixa.unmount()
  }

  // O painel: uma linha só, discreta, com os projetos com aviso; sem aviso, não aparece.
  for (const surface of ['terminal', 'desktop', 'mobile'] as const) {
    const painel = await $.ui.mount({ ...PAINEL, surface })
    const alfa = JSON.stringify(await painel.find({ key: 'git:alfa' }))
    expect(alfa).toContain('✉3 ⇡2')
    expect(alfa).toContain('alfa')
    expect(await painel.find({ key: 'git:beta' })).toBeUndefined()
    expect(await painel.find({ type: 'Text', text: /beta/ })).toBeUndefined()
    // O detalhe não ocupa o painel: ele fica na barra em cima do chat.
    expect(await painel.find({ type: 'Text', text: /só neste computador/ })).toBeUndefined()
    await painel.unmount()
  }

  // A central lê o mesmo, com as palavras certas, antes de mandar um pedido.
  const lista = await $.tool.call({ tool: 'mcp__central__listar_projetos' } as never)
  const texto = String(lista.result ?? lista.text ?? '')
  expect(texto).toContain('GitHub: o GitHub tem 3 commits novos no ramo main de Ana e Bruno que ainda não estão neste computador')
  expect(texto).toContain('2 arquivos mudados neste computador sem commit')
  expect(texto).toMatch(/- beta: [^\n]*beta$/m)
  expect(texto).toMatch(/GitHub conferido há \d+ min/)

  // E o pedido para um projeto desatualizado volta com o aviso.
  const r = await $.tool.call({ tool: 'mcp__central__enviar_para_projeto', projeto: 'alfa', pedido: 'muda o botão' } as never)
  expect(String(r.result ?? r.text ?? '')).toContain('Aviso do GitHub sobre alfa')
  const semAviso = await $.tool.call({ tool: 'mcp__central__enviar_para_projeto', projeto: 'beta', pedido: 'muda o rodapé' } as never)
  expect(String(semAviso.result ?? semAviso.text ?? '')).not.toContain('Aviso do GitHub')
})

test('o pedido ao Claude do projeto manda trazer o GitHub antes e contar o que chegou', async ($, on) => {
  const { relogio, agentes } = await iniciarCentral($, on, {})
  await $.tool.call({ tool: 'mcp__central__enviar_para_projeto', projeto: 'alfa', pedido: 'muda o botão de comprar' } as never)
  await relogio.advance(1500)
  expect(agentes).toHaveLength(1)
  const entrada = agentes[0]?.input ?? ''
  expect(entrada).toContain('Antes de começar: se esta pasta estiver ligada ao GitHub, traga o que houver de mais novo no ramo atual')
  expect(entrada).toContain('sem perder as mudanças locais e sem desfazer o trabalho de ninguém')
  expect(entrada).toContain('Se aparecer um conflito que não dê para resolver com segurança, pare e avise.')
  // Ao terminar: changelog, salvar e enviar ao main (ou só ao ramo de teste, se houver),
  // sem enviar o que o usuário pediu para segurar.
  expect(entrada).toContain('Ao terminar, se este pedido mudou o projeto: atualize o changelog (a regra vem logo abaixo), salve as mudanças (commit) e envie ao ramo principal (main) do GitHub, trazendo antes o que houver de mais novo.')
  expect(entrada).toContain('Se o projeto tem ramo e ambiente de teste no fluxo, a versão de teste vai só ao ramo de teste e para lá: o main só recebe quando a pessoa pede a versão oficial.')
  expect(entrada).toContain('se enviar ao main publicar algo que o usuário pediu para segurar, não envie e avise')
  expect(entrada).toContain('Vale também quando as instruções do projeto mandam segurar a publicação.')
  // Outra sessão enviando: espera no máximo 15 minutos. Sem GitHub, só salva, sem erro.
  expect(entrada).toContain('Nunca espere mais que 15 minutos.')
  expect(entrada).toContain('Se a pasta não tem repositório remoto (não está ligada ao GitHub), só salve (commit) e não tente enviar')
  expect(entrada).toContain('diga também se chegou coisa nova de alguém pelo GitHub')
  expect(entrada).toContain('se o seu trabalho foi enviado ao main (ou ao ramo de teste)')
  expect(entrada).toContain('se ficou alguma mudança só neste computador')
  // A ordem: trazer antes, enviar no fim, e o pedido do usuário depois de tudo.
  expect(entrada.indexOf('Antes de começar')).toBeLessThan(entrada.indexOf('Ao terminar'))
  // O pedido do usuário continua no fim, como veio.
  expect(entrada.endsWith('\nmuda o botão de comprar')).toBe(true)
})

// O padrão de changelog do time (29/10/2026): a habilidade vai junto com o mod,
// mas o mod só roda na central; o pedido leva a regra e o caminho da habilidade.
const REGRA_DO_CHANGELOG = 'Changelog: todo pedido que muda o projeto entra NA HORA no changelog dele (o CHANGELOG.md da raiz), na versão 🧪 Teste que estiver aberta'
const conferirChangelog = (entrada: string) => {
  expect(entrada).toContain(REGRA_DO_CHANGELOG)
  expect(entrada).toContain('A versão só vira ✅ Oficial quando a pessoa pedir ("versão oficial", "finalizei", "pode oficializar"), e aí ganha a marcação vX.Y.Z no GitHub.')
  expect(entrada).toMatch(/leia e siga as regras completas em \S+\/skills\/changelog\/SKILL\.md\./)
  expect(entrada).toContain('Na resposta, diga em que versão o ajuste entrou.')
  // A regra vem antes do pedido, que continua no fim, como veio.
  expect(entrada.indexOf(REGRA_DO_CHANGELOG)).toBeLessThan(entrada.indexOf('\nPedido:\n'))
}

test('todo pedido ao Claude do projeto leva a regra do changelog e onde está a habilidade', async ($, on) => {
  const { relogio, agentes } = await iniciarCentral($, on, {}, 'ok')
  await pedidoMaisParalelo($, relogio)
  expect(agentes).toHaveLength(3)
  // O pedido comum: o changelog entra antes de salvar e enviar.
  const comum = agentes[0]?.input ?? ''
  conferirChangelog(comum)
  expect(comum).toContain('atualize o changelog (a regra vem logo abaixo), salve as mudanças (commit)')
  // O paralelo, na cópia: atualiza o changelog, mas não salva nem envia.
  const paralelo = agentes[1]?.input ?? ''
  conferirChangelog(paralelo)
  expect(paralelo).toContain('Não faça commit')
  expect(paralelo).not.toContain('atualize o changelog (a regra vem logo abaixo), salve as mudanças')
  // O envio ao main depois da junção também leva a regra (ele confere o changelog juntado).
  conferirChangelog(agentes[2]?.input ?? '')
})

test('toda mensagem do usuário leva a regra de gestor da central', async ($, on) => {
  const { contextos } = await iniciarCentral($, on, {})
  await $.prompt.submit({ text: 'quero saber quanto vendemos ontem', origin: { kind: 'composer' } } as never)
  const regra = contextos.at(-1)?.find(bloco => bloco.includes('<central_gestora>')) ?? ''
  expect(regra).toContain('ela só gerencia e delega')
  expect(regra).toContain('não pesquisa, não lê código, não roda comandos, não testa e não edita arquivos de trabalho')
  expect(regra).toContain('enviar_para_projeto')
  expect(regra).toContain('assistentes (a ferramenta Agent, em segundo plano)')
  expect(regra).toContain('Se o assistente que já existe estiver ocupado, chame outro.')
  // Curta: cabe em poucas linhas.
  expect(regra.length).toBeLessThan(600)
})


// ---------- trazer o GitHub antes de um pedido começar ----------

const comandosDe = (chamadas: Chamada[]) => chamadas.map(c => c.argv.filter(a => a !== '--no-optional-locks').slice(1).join(' '))

test('antes de começar, a central traz o GitHub quando é seguro: só avança o ramo, sem mexer no que é daqui', async () => {
  const { $, chamadas } = soGit({
    alfa: { contagem: '0\t2', autores: 'Ana\nBruno\n', status: ' M local.ts\n?? rascunho.md\n', chegandoArquivos: 'novo.ts\nsrc/b.ts\n' },
  })
  const a = await trazerDoGitHub($, `${RAIZ}/alfa`, OPCOES)
  expect(a).toEqual({ estado: 'trouxe', ramo: 'main', quantos: 2, autores: ['Ana', 'Bruno'] })
  const comandos = comandosDe(chamadas)
  expect(comandos).toContain('merge --ff-only --quiet origin/main')
  // Nada que desfaça trabalho, force ou envie: só buscar e avançar.
  for (const c of comandos) expect(c).not.toMatch(/^(reset|stash|checkout|push|rebase|clean)\b/)
  // Sem pedir senha.
  const busca = chamadas.find(c => c.argv.includes('fetch'))
  expect(busca?.env?.GIT_TERMINAL_PROMPT).toBe('0')
  expect(busca?.env?.GCM_INTERACTIVE).toBe('never')
  expect(linhaDaAtualizacao(a)).toBe('Antes de você começar, a central trouxe do GitHub 2 mudanças novas de Ana e Bruno para o ramo main desta pasta.')
  expect(resumoDaAtualizacao(a)).toBe('a central trouxe 2 mudanças novas de Ana e Bruno antes de começar.')
})

test('quando não é seguro, a central não traz nada e diz o motivo (a pasta fica como estava)', async () => {
  const { $, chamadas } = soGit({
    mesmoArquivo: { contagem: '0\t1', autores: 'Ana\n', status: ' M a.ts\n', chegandoArquivos: 'a.ts\nb.ts\n' },
    divergente: { contagem: '1\t2', autores: 'Caio\n' },
    pelaMetade: { contagem: '0\t1', pelaMetade: 'MERGE_HEAD' },
    conflito: { contagem: '0\t1', status: 'UU c.ts\n' },
    recusada: { contagem: '0\t1', isJuncaoRecusada: true },
  })
  const casos: [string, RegExp][] = [
    ['mesmoArquivo', /mexem em um arquivo que também mudou neste computador \(a\.ts\)/],
    ['divergente', /os dois lados mudaram/],
    ['pelaMetade', /operação do git pela metade/],
    ['conflito', /conflitos não resolvidos/],
    ['recusada', /o git não conseguiu trazer/],
  ]
  for (const [pasta, motivo] of casos) {
    const a = await trazerDoGitHub($, `${RAIZ}/${pasta}`, OPCOES)
    expect(a.estado).toBe('nao-trouxe')
    expect(a.estado === 'nao-trouxe' ? a.motivo : '').toMatch(motivo)
  }
  // Só a pasta em que o git mesmo recusou chegou a tentar; nas outras, nada foi tentado.
  const tentativas = chamadas.filter(c => c.argv.includes('merge'))
  expect(tentativas).toHaveLength(1)
  expect(tentativas[0]?.cwd).toBe(`${RAIZ}/recusada`)
  const aviso = linhaDaAtualizacao(await trazerDoGitHub($, `${RAIZ}/mesmoArquivo`, OPCOES))
  expect(aviso).toContain('Atenção: o GitHub tem 1 mudança nova de Ana no ramo main que NÃO foi trazida para esta pasta')
  expect(aviso).toContain('Resolva isso antes de trabalhar')
  expect(aviso).toContain('se não conseguir, pare e avise')
})

test('pasta em dia, sem GitHub ou sem internet: o pedido segue sem travar', async () => {
  const { $, chamadas } = soGit({
    emDia: { contagem: '0\t0' },
    solta: { isRepo: false },
    semInternet: { isBuscaOk: false },
  })
  expect(await trazerDoGitHub($, `${RAIZ}/emDia`, OPCOES)).toEqual({ estado: 'em-dia', ramo: 'main' })
  expect(await trazerDoGitHub($, `${RAIZ}/solta`, OPCOES)).toEqual({ estado: 'sem-github' })
  expect(await trazerDoGitHub($, `${RAIZ}/semInternet`, OPCOES)).toEqual({ estado: 'falhou' })
  expect(chamadas.some(c => c.argv.includes('merge'))).toBe(false)
  expect(linhaDaAtualizacao({ estado: 'sem-github' })).toBe('')
  expect(linhaDaAtualizacao({ estado: 'em-dia', ramo: 'main' })).toBe('A central conferiu o GitHub: nada novo no ramo main.')
})

test('o GitHub é trazido na hora em que o pedido começa, não quando ele entra na fila, e a resposta conta o que veio', async ($, on) => {
  const repos: Record<string, Repo> = { alfa: { contagem: '0\t0' } }
  const { relogio, agentes, enviados, chamadas } = await iniciarCentral($, on, repos, 'ok')
  // O primeiro pedido começa com a pasta em dia, e demora.
  await $.tool.call({ tool: 'mcp__central__enviar_para_projeto', projeto: 'alfa', pedido: 'muda o botão' } as never)
  await relogio.advance(1500)
  expect(agentes).toHaveLength(1)
  expect(agentes[0]?.input).toContain('A central conferiu o GitHub: nada novo no ramo main.')
  // O segundo entra na fila; enquanto espera, o time manda duas mudanças.
  await $.tool.call({ tool: 'mcp__central__enviar_para_projeto', projeto: 'alfa', pedido: 'arruma o rodapé' } as never)
  repos.alfa = { contagem: '0\t2', autores: 'Caio\n' }
  await relogio.advance(6000)
  expect(agentes).toHaveLength(2)
  // Quando ele começa, as duas mudanças são trazidas e o agente fica sabendo, no começo do pedido.
  const entrada = agentes[1]?.input ?? ''
  expect(entrada.split('\n')[1]).toBe('Antes de você começar, a central trouxe do GitHub 2 mudanças novas de Caio para o ramo main desta pasta.')
  expect(chamadas.filter(c => c.argv.includes('merge'))).toHaveLength(1)
  // A instrução de reserva continua no pedido.
  expect(entrada).toContain('Antes de começar: se esta pasta estiver ligada ao GitHub')
  // A central recebe o mesmo na resposta.
  expect(enviados.some(t => t.includes('[Resposta do projeto alfa]') && t.includes('GitHub: a central trouxe 2 mudanças novas de Caio antes de começar.'))).toBe(true)
})

test('se não é seguro trazer, o agente começa avisado de que há novidade para resolver', async ($, on) => {
  const { relogio, agentes, enviados, chamadas } = await iniciarCentral($, on, {
    alfa: { contagem: '0\t1', autores: 'Ana\n', status: ' M a.ts\n', chegandoArquivos: 'a.ts\n' },
  })
  await $.tool.call({ tool: 'mcp__central__enviar_para_projeto', projeto: 'alfa', pedido: 'muda o botão' } as never)
  await relogio.advance(1500)
  const entrada = agentes[0]?.input ?? ''
  expect(entrada.split('\n')[1]).toMatch(/^Atenção: o GitHub tem 1 mudança nova de Ana no ramo main que NÃO foi trazida/)
  expect(chamadas.some(c => c.argv.includes('merge'))).toBe(false)
  expect(enviados.some(t => t.includes('GitHub: 1 mudança nova de Ana NÃO foi trazida antes de começar'))).toBe(true)
})

test('agente paralelo: com a pasta principal ocupada, nada é trazido nem nela nem na cópia', async ($, on) => {
  const repos: Record<string, Repo> = { alfa: { contagem: '0\t3', autores: 'Ana\n' } }
  const { relogio, agentes, chamadas } = await iniciarCentral($, on, repos, 'ok')
  await pedidoMaisParalelo($, relogio)
  // O principal trouxe ao começar; o paralelo começou com a pasta ocupada e não trouxe.
  expect(agentes[0]?.input).toContain('a central trouxe do GitHub 3 mudanças novas de Ana')
  expect(agentes[1]?.argv.join(' ')).toContain('(paralelo)')
  expect(agentes[1]?.input).not.toContain('a central trouxe do GitHub')
  expect(agentes[1]?.input).toContain('Não traga nada do GitHub nem envie nada a ele nesta cópia')
  expect(chamadas.filter(c => c.argv.includes('merge'))).toHaveLength(1)
  // O envio ao main depois da junção também confere o GitHub ao começar.
  expect(agentes[2]?.input).toContain('A central conferiu o GitHub: nada novo no ramo main.')
})
