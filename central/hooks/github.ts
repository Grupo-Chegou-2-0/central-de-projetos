// Os alertas do GitHub de cada projeto: se alguém do time mandou mudanças que
// ainda não estão neste computador, e se há mudanças neste computador que não
// foram para o GitHub. A conferência roda em segundo plano, sem pedir senha, e
// só lê: ela traz as novidades do GitHub para a pasta escondida do git (fetch),
// mas não mexe em arquivo nenhum do projeto.

import type { EngineInterface, ProcessRunResult } from 'claude-code'

import type { Git } from '../types'

// Nada de janela pedindo senha nem de pergunta no terminal: sem acesso, a
// conferência falha quieta e o projeto fica sem alerta.
const AMBIENTE = { GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' }

// O que a conferência precisa saber do computador, descoberto uma vez só.
export type OpcoesDoGit = {
  // O git é novo o bastante para buscar sem escrever o FETCH_HEAD (2.29 ou mais),
  // o que evita atrapalhar um `git pull` que o agente do projeto esteja fazendo.
  isSemFetchHead: boolean
  // A pessoa já escolheu como o git usa o SSH (aí a central não troca).
  isSshProprio: boolean
  // A conta do GitHub desta central, quando não é a conta ativa do gh (uma
  // central pessoal pode usar a conta pessoal; a do trabalho não diz nada e
  // segue com a ativa). A busca usa a conta só no próprio comando: nunca troca a ativa.
  contaDoGitHub?: string
}

// Nome de conta do GitHub: letras, números e traço.
export const ehContaDoGitHub = (conta: unknown): conta is string =>
  typeof conta === 'string' && /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/.test(conta)

// Lê a versão do git ("git version 2.52.0.windows.1").
export const opcoesDoGit = (versao: string, isSshProprio: boolean, contaDoGitHub?: string): OpcoesDoGit => {
  const [maior = 0, menor = 0] = (versao.match(/(\d+)\.(\d+)/) ?? []).slice(1).map(Number)
  return {
    isSemFetchHead: maior > 2 || (maior === 2 && menor >= 29),
    isSshProprio,
    ...(ehContaDoGitHub(contaDoGitHub) ? { contaDoGitHub } : {}),
  }
}

const isSsh = (url: string) => /^(?:ssh:\/\/|[\w.-]+@[\w.-]+:)/.test(url)

// O GitHub por https, onde o login do gh (e a conta) vale.
const isGitHubHttps = (url: string) => /^https:\/\/(?:[^@/]+@)?github\.com\//i.test(url)

/**
 * O ambiente da busca no GitHub com a conta desta central: o token dela, lido
 * do gh na hora (`gh auth token --user <conta>`) e passado só para este
 * comando (GH_TOKEN, que o ajudante de senha do gh usa no lugar da conta
 * ativa). Nunca é guardado nem escrito. Sem conta, fora do GitHub por https
 * ou sem o token: vazio, e a busca segue com a conta ativa, como sempre.
 */
export async function ambienteDaConta($: EngineInterface, url: string, opcoes: OpcoesDoGit): Promise<Record<string, string>> {
  const conta = opcoes.contaDoGitHub
  if (!conta || !isGitHubHttps(url)) return {}
  const lido = await $.process
    .run(['gh', 'auth', 'token', '--hostname', 'github.com', '--user', conta], { env: AMBIENTE, timeoutMs: 15_000 })
    .catch((): ProcessRunResult | undefined => undefined)
  const token = lido && lido.exitCode === 0 ? lido.stdout.trim() : ''
  return token && !/\s/.test(token) ? { GH_TOKEN: token } : {}
}

// "sem-github": a pasta não é um repositório próprio ou não tem para onde enviar.
// "falhou": não deu para conferir agora (sem internet, sem acesso, git travado).
export type Conferencia = Git | 'sem-github' | 'falhou'

/**
 * Confere um projeto. Só olha o ramo em que a pasta está. Nunca lança erro.
 */
export async function lerGit($: EngineInterface, pasta: string, opcoes: OpcoesDoGit): Promise<Conferencia> {
  const rodar = (args: string[], timeoutMs = 20_000, env: Record<string, string> = {}) =>
    $.process
      .run(['git', '--no-optional-locks', ...args], { cwd: pasta, env: { ...AMBIENTE, ...env }, timeoutMs })
      .catch((): ProcessRunResult | undefined => undefined)
  const saida = (r: ProcessRunResult | undefined) => (r && r.exitCode === 0 ? r.stdout.trim() : undefined)
  try {
    // Só a pasta que é ela mesma um repositório: uma pasta dentro de outro
    // repositório não ganha o alerta do repositório de cima. (No topo do
    // repositório, o caminho de dentro dele é vazio.)
    const dentro = saida(await rodar(['rev-parse', '--show-prefix']))
    if (dentro === undefined || dentro !== '') return 'sem-github'
    const remotos = (saida(await rodar(['remote'])) ?? '')
      .split('\n')
      .map(r => r.trim())
      .filter(Boolean)
    if (remotos.length === 0) return 'sem-github'

    const ramo = saida(await rodar(['symbolic-ref', '--quiet', '--short', 'HEAD'])) ?? ''
    let remoto = remotos.includes('origin') ? 'origin' : (remotos[0] ?? 'origin')
    // O ramo do GitHub que este acompanha ("origin/main").
    let acima = ''
    if (ramo) {
      const seguido = saida(
        await rodar(['for-each-ref', '--format=%(upstream:remotename)%09%(upstream:short)', `refs/heads/${ramo}`]),
      )
      const [nomeDoRemoto, curto] = (seguido ?? '').split('\t')
      if (nomeDoRemoto && curto) {
        remoto = nomeDoRemoto
        acima = curto
      }
    }

    // Busca as novidades sem pedir senha. Com SSH, o modo sem perguntas.
    const url = saida(await rodar(['remote', 'get-url', remoto])) ?? ''
    let env: Record<string, string> = {}
    if (isSsh(url) && !opcoes.isSshProprio && !saida(await rodar(['config', '--get', 'core.sshCommand']))) {
      env = { GIT_SSH_COMMAND: 'ssh -o BatchMode=yes' }
    }
    env = { ...env, ...(await ambienteDaConta($, url, opcoes)) }
    const buscou = await rodar(
      ['fetch', '--quiet', '--no-tags', ...(opcoes.isSemFetchHead ? ['--no-write-fetch-head'] : []), remoto],
      60_000,
      env,
    )
    if (!buscou || buscou.exitCode !== 0) return 'falhou'

    // Ramo sem acompanhamento: vale o ramo de mesmo nome no GitHub, se existir.
    if (ramo && !acima && saida(await rodar(['rev-parse', '--verify', '--quiet', `refs/remotes/${remoto}/${ramo}`]))) {
      acima = `${remoto}/${ramo}`
    }
    const temCommit = saida(await rodar(['rev-parse', '--verify', '--quiet', 'HEAD'])) !== undefined

    let chegando = 0
    let naoEnviados = 0
    let autores: string[] = []
    if (acima && temCommit) {
      // "<só aqui>\t<só no GitHub>"
      const contagem = saida(await rodar(['rev-list', '--left-right', '--count', `HEAD...${acima}`]))
      if (contagem === undefined) return 'falhou'
      const [aqui = 0, la = 0] = contagem.split(/\s+/).map(n => Number(n) || 0)
      naoEnviados = aqui
      chegando = la
      if (chegando > 0) {
        const nomes = saida(await rodar(['log', '--format=%an', '-n', '200', `HEAD..${acima}`])) ?? ''
        autores = [...new Set(nomes.split('\n').map(n => n.trim()).filter(Boolean))].slice(0, 5)
      }
    } else if (temCommit) {
      // O ramo nunca foi enviado: conta o que não está em ramo nenhum do GitHub.
      const fora = saida(await rodar(['rev-list', '--count', 'HEAD', '--not', `--remotes=${remoto}`]))
      if (fora === undefined) return 'falhou'
      naoEnviados = Number(fora) || 0
    }

    const estado = await rodar(['status', '--porcelain', '--untracked-files=normal'])
    if (!estado || estado.exitCode !== 0) return 'falhou'
    const arquivos = estado.stdout.split('\n').filter(linha => linha.trim()).length

    return { ramo, chegando, autores, arquivos, naoEnviados, em: Date.now() }
  } catch {
    return 'falhou'
  }
}

// Há algo a avisar? Projeto em dia não mostra nada.
export const temAlerta = (g: Git | undefined): g is Git =>
  g !== undefined && (g.chegando > 0 || g.arquivos > 0 || g.naoEnviados > 0)

// As marcas curtas na lista de projetos, com os mesmos símbolos dos selos do
// painel: "✉3" (novidades no GitHub) e "⇡2" (mudanças só aqui).
export const marcasDoGit = (g: Git | undefined) => {
  if (!temAlerta(g)) return ''
  return [g.chegando > 0 ? `✉${g.chegando}` : '', g.arquivos > 0 || g.naoEnviados > 0 ? `⇡${g.arquivos + g.naoEnviados}` : '']
    .filter(Boolean)
    .join(' ')
}

const deQuem = (autores: string[]) => {
  if (autores.length === 0) return ''
  if (autores.length === 1) return ` de ${autores[0]}`
  return ` de ${autores.slice(0, -1).join(', ')} e ${autores.at(-1)}`
}

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`

// As duas partes do aviso, para quem não programa: o que chegou no GitHub e o
// que está só neste computador. Vazia quando não há o que dizer.
export const partesDoGit = (g: Git) => ({
  chegando:
    g.chegando > 0
      ? `${plural(g.chegando, 'novidade', 'novidades')} no GitHub${deQuem(g.autores)} que ainda não ${g.chegando === 1 ? 'está' : 'estão'} aqui`
      : '',
  aqui: [
    g.arquivos > 0 ? plural(g.arquivos, 'arquivo mudado', 'arquivos mudados') : '',
    g.naoEnviados > 0 ? plural(g.naoEnviados, 'envio pendente', 'envios pendentes') : '',
  ]
    .filter(Boolean)
    .join(' e '),
})

// A linha curta do painel, para quem não programa.
export const textoDoGit = (g: Git) => {
  const { chegando, aqui } = partesDoGit(g)
  return [chegando, aqui ? `só neste computador: ${aqui}` : ''].filter(Boolean).join(' · ')
}

// O selo do GitHub ao lado do nome: cheio para novidade ("✉ 8"), contorno para
// o que está só aqui ("⇡ 3", a soma de arquivos e envios). Em dia: "✓ em dia".
export const seloDoGit = (g: Git | undefined) => {
  if (!g) return undefined
  if (g.chegando > 0) return { tipo: 'novo' as const, texto: `✉ ${g.chegando}` }
  if (g.arquivos > 0 || g.naoEnviados > 0) return { tipo: 'aqui' as const, texto: `⇡ ${g.arquivos + g.naoEnviados}` }
  return { tipo: 'ok' as const, texto: '✓ em dia' }
}

// O mesmo, com as palavras certas, para a central ler nas ferramentas.
export const gitParaCentral = (g: Git) => {
  const partes: string[] = []
  const noRamo = g.ramo ? ` no ramo ${g.ramo}` : ''
  if (g.chegando > 0) {
    partes.push(
      `o GitHub tem ${plural(g.chegando, 'commit novo', 'commits novos')}${noRamo}${deQuem(g.autores)} que ainda não ${g.chegando === 1 ? 'está' : 'estão'} neste computador`,
    )
  }
  if (g.arquivos > 0) partes.push(`${plural(g.arquivos, 'arquivo mudado', 'arquivos mudados')} neste computador sem commit`)
  if (g.naoEnviados > 0) {
    partes.push(`${plural(g.naoEnviados, 'commit feito', 'commits feitos')} neste computador e não ${g.naoEnviados === 1 ? 'enviado' : 'enviados'} ao GitHub`)
  }
  return partes.join('; ')
}

// O que aconteceu ao trazer o GitHub antes de um pedido começar.
// "sem-github": a pasta não é um repositório próprio, não tem para onde enviar
// ou não está num ramo; "falhou": não deu para conferir (sem internet, sem
// acesso); "em-dia": não havia nada novo; "trouxe": as novidades entraram;
// "nao-trouxe": havia novidade, mas não era seguro trazer (e nada mudou na pasta).
export type Atualizacao =
  | { estado: 'sem-github' }
  | { estado: 'falhou' }
  | { estado: 'em-dia'; ramo: string }
  | { estado: 'trouxe'; ramo: string; quantos: number; autores: string[] }
  | { estado: 'nao-trouxe'; ramo: string; quantos: number; autores: string[]; motivo: string }

// Os caminhos que aparecem num `git status --porcelain` (o de antes e o de depois, numa troca de nome).
const caminhosDoStatus = (saida: string) =>
  saida
    .split('\n')
    .filter(linha => linha.trim())
    .flatMap(linha => linha.slice(3).split(' -> '))
    .map(caminho => caminho.trim().replace(/^"|"$/g, ''))

/**
 * Traz para a pasta o que o time mandou ao GitHub, no ramo em que ela está,
 * antes de um pedido começar. Só traz quando é seguro: quando o ramo daqui não
 * tem nada que o GitHub não tenha (o git só avança, sem juntar nada) e quando
 * as novidades não mexem em arquivo que também mudou aqui. As mudanças locais
 * ficam onde estão. Em qualquer dúvida, não mexe na pasta e diz o motivo.
 * Nunca pede senha e nunca lança erro.
 */
export async function trazerDoGitHub($: EngineInterface, pasta: string, opcoes: OpcoesDoGit): Promise<Atualizacao> {
  const rodar = (args: string[], timeoutMs = 20_000, env: Record<string, string> = {}) =>
    $.process
      .run(['git', ...args], { cwd: pasta, env: { ...AMBIENTE, ...env }, timeoutMs })
      .catch((): ProcessRunResult | undefined => undefined)
  const saida = (r: ProcessRunResult | undefined) => (r && r.exitCode === 0 ? r.stdout.trim() : undefined)
  try {
    const dentro = saida(await rodar(['--no-optional-locks', 'rev-parse', '--show-prefix']))
    if (dentro === undefined || dentro !== '') return { estado: 'sem-github' }
    const remotos = (saida(await rodar(['--no-optional-locks', 'remote'])) ?? '')
      .split('\n')
      .map(r => r.trim())
      .filter(Boolean)
    if (remotos.length === 0) return { estado: 'sem-github' }
    const ramo = saida(await rodar(['--no-optional-locks', 'symbolic-ref', '--quiet', '--short', 'HEAD'])) ?? ''
    if (!ramo) return { estado: 'sem-github' }

    let remoto = remotos.includes('origin') ? 'origin' : (remotos[0] ?? 'origin')
    let acima = ''
    const seguido = saida(
      await rodar(['--no-optional-locks', 'for-each-ref', '--format=%(upstream:remotename)%09%(upstream:short)', `refs/heads/${ramo}`]),
    )
    const [nomeDoRemoto, curto] = (seguido ?? '').split('\t')
    if (nomeDoRemoto && curto) {
      remoto = nomeDoRemoto
      acima = curto
    }
    const url = saida(await rodar(['--no-optional-locks', 'remote', 'get-url', remoto])) ?? ''
    let env: Record<string, string> = {}
    if (isSsh(url) && !opcoes.isSshProprio && !saida(await rodar(['--no-optional-locks', 'config', '--get', 'core.sshCommand']))) {
      env = { GIT_SSH_COMMAND: 'ssh -o BatchMode=yes' }
    }
    env = { ...env, ...(await ambienteDaConta($, url, opcoes)) }
    const buscou = await rodar(
      ['--no-optional-locks', 'fetch', '--quiet', '--no-tags', ...(opcoes.isSemFetchHead ? ['--no-write-fetch-head'] : []), remoto],
      60_000,
      env,
    )
    if (!buscou || buscou.exitCode !== 0) return { estado: 'falhou' }
    if (!acima && saida(await rodar(['--no-optional-locks', 'rev-parse', '--verify', '--quiet', `refs/remotes/${remoto}/${ramo}`]))) {
      acima = `${remoto}/${ramo}`
    }
    // O ramo ainda não existe no GitHub: não há o que trazer.
    if (!acima) return { estado: 'em-dia', ramo }
    if (saida(await rodar(['--no-optional-locks', 'rev-parse', '--verify', '--quiet', 'HEAD'])) === undefined) return { estado: 'sem-github' }

    const contagem = saida(await rodar(['--no-optional-locks', 'rev-list', '--left-right', '--count', `HEAD...${acima}`]))
    if (contagem === undefined) return { estado: 'falhou' }
    const [aqui = 0, quantos = 0] = contagem.split(/\s+/).map(n => Number(n) || 0)
    if (quantos === 0) return { estado: 'em-dia', ramo }
    const nomes = saida(await rodar(['--no-optional-locks', 'log', '--format=%an', '-n', '200', `HEAD..${acima}`])) ?? ''
    const autores = [...new Set(nomes.split('\n').map(n => n.trim()).filter(Boolean))].slice(0, 5)
    const naoTrouxe = (motivo: string): Atualizacao => ({ estado: 'nao-trouxe', ramo, quantos, autores, motivo })

    // Os dois lados mudaram: juntar exigiria um commit de junção. Não força.
    if (aqui > 0) return naoTrouxe('este computador tem commits que ainda não estão no GitHub, e o GitHub tem outros: os dois lados mudaram')
    // Uma junção, um rebase ou outra operação do git pela metade: não mexe.
    for (const operacao of ['MERGE_HEAD', 'REBASE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD']) {
      if (saida(await rodar(['--no-optional-locks', 'rev-parse', '--verify', '--quiet', operacao])) !== undefined) {
        return naoTrouxe('há uma operação do git pela metade nesta pasta')
      }
    }
    const estado = await rodar(['--no-optional-locks', 'status', '--porcelain', '--untracked-files=normal'])
    if (!estado || estado.exitCode !== 0) return { estado: 'falhou' }
    if (estado.stdout.split('\n').some(linha => /^(UU|AA|DD|AU|UA|DU|UD) /.test(linha))) {
      return naoTrouxe('há conflitos não resolvidos nesta pasta')
    }
    // As novidades mexem em arquivos que também mudaram aqui: trazer poderia misturar os dois.
    const daqui = caminhosDoStatus(estado.stdout)
    const chegando = (saida(await rodar(['--no-optional-locks', 'diff', '--name-only', 'HEAD', acima])) ?? '').split('\n').filter(Boolean)
    const emComum = chegando.filter(caminho => daqui.some(d => d === caminho || (d.endsWith('/') && caminho.startsWith(d))))
    if (emComum.length > 0) {
      return naoTrouxe(
        `as novidades mexem em ${emComum.length === 1 ? 'um arquivo que também mudou' : `${emComum.length} arquivos que também mudaram`} neste computador (${emComum.slice(0, 3).join(', ')})`,
      )
    }
    // Só avança o ramo (sem commit de junção); o git recusa sozinho se algo daqui fosse sobrescrito.
    const avancou = await rodar(['merge', '--ff-only', '--quiet', acima], 120_000)
    if (!avancou || avancou.exitCode !== 0) return naoTrouxe('o git não conseguiu trazer sem mexer em mudanças deste computador')
    return { estado: 'trouxe', ramo, quantos, autores }
  } catch {
    return { estado: 'falhou' }
  }
}

// A linha que o agente lê no começo do pedido.
export const linhaDaAtualizacao = (a: Atualizacao | undefined) => {
  if (!a || a.estado === 'sem-github') return ''
  if (a.estado === 'falhou') return 'A central não conseguiu conferir o GitHub agora (sem acesso ou sem internet).'
  if (a.estado === 'em-dia') return `A central conferiu o GitHub: nada novo no ramo ${a.ramo}.`
  const mudancas = plural(a.quantos, 'mudança nova', 'mudanças novas')
  if (a.estado === 'trouxe') return `Antes de você começar, a central trouxe do GitHub ${mudancas}${deQuem(a.autores)} para o ramo ${a.ramo} desta pasta.`
  return `Atenção: o GitHub tem ${mudancas}${deQuem(a.autores)} no ramo ${a.ramo} que NÃO ${a.quantos === 1 ? 'foi trazida' : 'foram trazidas'} para esta pasta, porque ${a.motivo}. Resolva isso antes de trabalhar: traga com segurança, sem perder as mudanças daqui e sem desfazer o trabalho de ninguém; se não conseguir, pare e avise.`
}

// A mesma coisa, curta, para a resposta que a central recebe.
export const resumoDaAtualizacao = (a: Atualizacao | undefined) => {
  if (!a || a.estado === 'sem-github') return ''
  if (a.estado === 'falhou') return 'não deu para conferir o GitHub antes de começar.'
  if (a.estado === 'em-dia') return 'nada novo no GitHub antes de começar.'
  const mudancas = plural(a.quantos, 'mudança nova', 'mudanças novas')
  if (a.estado === 'trouxe') return `a central trouxe ${mudancas}${deQuem(a.autores)} antes de começar.`
  return `${mudancas}${deQuem(a.autores)} NÃO ${a.quantos === 1 ? 'foi trazida' : 'foram trazidas'} antes de começar (${a.motivo}); o agente foi avisado para resolver.`
}
