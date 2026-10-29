import { atom, read, update } from 'claude-code'
import type { AgentInfo, EngineInterface, ProcessRunResult, Register } from 'claude-code'

import type { Aba, Ajudante, Ajustes, Audio, Chamada, Git, Janela, Modo, Sugestao, Trabalho } from '../types'
import { desenharSala, falaDoAjudante, ordenarAjudantes } from './sala'
import { lerPlaca, pedidoDePlaca, placaDoAjudante, placaDoTrabalho, placaRapida } from './placa'
import {
  ehContaDoGitHub,
  gitParaCentral,
  lerGit,
  linhaDaAtualizacao,
  marcasDoGit,
  opcoesDoGit,
  resumoDaAtualizacao,
  temAlerta,
  textoDoGit,
  trazerDoGitHub,
} from './github'
import type { Atualizacao, OpcoesDoGit } from './github'
import {
  chaveDosAgentes,
  ehChaveDosAgentes,
  ehGuarda,
  ehIdSeguro,
  lerLancamento,
  SESSAO_PARADA,
  SILENCIO,
  textoDoSilencio,
} from './agentes'
import type { Copia, Ficha, FimDoAgente, GuardaDosAgentes, Juncao, Pedido, Processo } from './agentes'
import { barraEmTexto, CHAVE_DAS_DURACOES, comDuracao, lerDuracoes, progressoDo, textoDoProgresso } from './progresso'

// A pasta dos projetos. Cada subpasta é um projeto, as novas entram sozinhas.
// Cada central pode cuidar de outra pasta: ela diz qual no arquivo
// .claude/central.json da pasta dela ({ "nome": "...", "raiz": "..." }), e,
// se os projetos dela são de outra conta do GitHub que não a ativa do gh,
// qual ({ "contaDoGitHub": "..." }).
const RAIZ_PADRAO = 'C:/Users/SEU-USUARIO/Documentos/Programação'
const NOME_PADRAO = 'Central de Projetos'

const trabalhos = atom({ plugin: 'central', key: 'trabalhos' } as const, [])
const atividade = atom({ plugin: 'central', key: 'atividade' } as const, {})
const sugestao = atom({ plugin: 'central', key: 'sugestao' } as const, null)
const uso = atom({ plugin: 'central', key: 'uso' } as const, [])
const modo = atom({ plugin: 'central', key: 'modo' } as const, 'sugerir')
const nomesDosProjetos = atom({ plugin: 'central', key: 'projetos' } as const, [])
const projetoAtual = atom({ plugin: 'central', key: 'atual' } as const, null)
const chamada = atom({ plugin: 'central', key: 'chamada' } as const, { estado: 'desligada', ouvido: '' })
// Como os botões da central vêm de fábrica. Um botão novo começa assim mesmo
// para quem já tem os outros guardados.
const AJUSTES_DE_FABRICA: Ajustes = { simples: false, proximos: false, zen: false, avisoDeVoz: true }
const ajustes = atom({ plugin: 'central', key: 'ajustes' } as const, AJUSTES_DE_FABRICA)
const proximos = atom({ plugin: 'central', key: 'proximos' } as const, [])
const memoria = atom({ plugin: 'central', key: 'memoria' } as const, 0)
const relogio = atom({ plugin: 'central', key: 'relogio' } as const, 0)
const passoDaCentral = atom({ plugin: 'central', key: 'passoDaCentral' } as const, '')
const melhorando = atom({ plugin: 'central', key: 'melhorando' } as const, false)
const ajudantes = atom({ plugin: 'central', key: 'ajudantes' } as const, [])
const gitDosProjetos = atom({ plugin: 'central', key: 'git' } as const, {})
const placaDaCentral = atom({ plugin: 'central', key: 'placaDaCentral' } as const, '')
const aba = atom({ plugin: 'central', key: 'aba' } as const, 'agentes' as Aba)
const cartao = atom({ plugin: 'central', key: 'cartao' } as const, null as string | null)
// Quanto levou cada pedido terminado, por projeto: a conta da barra de progresso.
const duracoes = atom({ plugin: 'central', key: 'duracoes' } as const, {} as Record<string, number[]>)

// A largura que o painel pede ao abrir, em colunas. Quem arrasta a borda manda.
const LARGURA_DO_PAINEL = 90

// Pedidos tirados da fila a pedido da central (27/10/2026): dois paralelos de
// um projeto que esperavam sem cópia e repetiam pedidos que o agente
// principal já fez ou está fazendo. Ao recarregar, saem da fila e o cartão
// fica cancelado. Os números são únicos: nenhum outro pedido é afetado.
const TIRADOS_DA_FILA: ReadonlySet<string> = new Set(['1793131599184-xujsd0', '1793131604244-rb0s26'])

// As plaquinhas da sala: cada pedido que chega espera aqui o resumo em poucas
// palavras, que o relógio da central pede à IA mais barata.
type PedidoDePlaca =
  | { tipo: 'trabalho'; id: string; texto: string }
  | { tipo: 'ajudante'; id: string; texto: string }
  | { tipo: 'central'; vez: number; texto: string }
const paraPlaca: PedidoDePlaca[] = []
// Conta os pedidos do usuário: um resumo atrasado não cobre o de um pedido mais novo.
let vezDaCentral = 0

// Os estados em que um agente de apoio ainda está trabalhando.
const AGENTE_TRABALHANDO: ReadonlySet<AgentInfo['status']> = new Set(['pending', 'running', 'waiting'])

// O estado de um assistente pelo que a lista de agentes do motor diz dele.
const estadoDoAgente = (status: AgentInfo['status']): Ajudante['estado'] => {
  if (AGENTE_TRABALHANDO.has(status)) return 'trabalhando'
  if (status === 'failed') return 'falhou'
  if (status === 'killed') return 'cancelado'
  return 'pronto'
}

// Como terminou o turno de um assistente: respondeu, foi parado ou deu erro.
const estadoDoFim = (motivo: string): Ajudante['estado'] =>
  motivo === 'answer' ? 'pronto' : motivo === 'aborted' ? 'cancelado' : 'falhou'

// Os assistentes da central: os agentes de apoio que a própria central chama
// nesta conversa. Cada um ganha uma mesa na área dos assistentes e fica lá até
// o usuário finalizar. Os agentes dos projetos rodam em outros processos e não
// entram aqui. O que está na tela fica em `$.state`; aqui, só o que ajuda a
// acompanhar (e que pode se perder num recarregar do mod sem problema).
// Agentes que o motor já mostrou na lista dele.
const vistosNaLista = new Set<string>()
// Como terminou o último turno de cada agente: o fim pode chegar antes de a
// sala saber do agente, e a lista do motor pode demorar a dizer que acabou.
const fins = new Map<string, { estado: Ajudante['estado']; resposta: string; em: number }>()

const guardarFim = (id: string, fim: { estado: Ajudante['estado']; resposta: string; em: number }) => {
  fins.delete(id)
  fins.set(id, fim)
  while (fins.size > 300) {
    const maisAntigo = fins.keys().next().value
    if (maisAntigo === undefined) break
    fins.delete(maisAntigo)
  }
}

const trocarAjudante = (id: string, mudanca: Partial<Ajudante>) => (lista: Ajudante[]) =>
  lista.map(a => (a.id === id ? { ...a, ...mudanca } : a))

// Um assistente começa: ganha a mesa dele. Um que já estava na sala e volta a
// trabalhar (uma mensagem o acordou) só volta a digitar, sem a resposta velha.
const entrarAjudante = async ($: EngineInterface, id: string, descricao: string, pedido: string) => {
  let isNovo = false
  await update($, ajudantes, lista => {
    isNovo = false
    if (lista.some(a => a.id === id)) {
      return lista.map(a => {
        if (a.id !== id) return a
        const { resposta: _velha, ...resto } = a
        return { ...resto, estado: 'trabalhando' as const, passo: '', nota: '' }
      })
    }
    isNovo = true
    const tarefa = (descricao || pedido).replace(/\s+/g, ' ').trim()
    const novo: Ajudante = {
      id,
      estado: 'trabalhando',
      passo: '',
      resumo: curto(tarefa || 'tarefa da central', 80),
      nota: '',
      inicio: Date.now(),
      placa: placaRapida(tarefa),
      ...(pedido.trim() ? { pedido: curto(limparTexto(pedido.trim()), 2000) } : {}),
    }
    return [...lista, novo]
  })
  if (isNovo && (descricao || pedido)) {
    paraPlaca.push({ tipo: 'ajudante', id, texto: descricao && pedido ? `${descricao}\n\n${pedido}` : descricao || pedido })
  }
}

// Um assistente terminou: a mesa fica com o resultado até o usuário finalizar.
const terminarAjudante = async ($: EngineInterface, id: string, estado: Ajudante['estado'], resposta?: string) => {
  const texto = resposta?.trim() ? { resposta: curto(limparTexto(resposta.trim()), 8000) } : {}
  await update($, ajudantes, trocarAjudante(id, { estado, passo: '', ...texto }))
}

// A conferência com a lista de agentes do motor, a cada poucos segundos: marca
// quem já acabou (caso o aviso de fim tenha se perdido) e põe na sala quem
// trabalha para a central sem ela ter visto começar (depois de o mod recarregar,
// por exemplo).
const conferirAjudantes = async ($: EngineInterface) => {
  let agentes: AgentInfo[]
  try {
    agentes = await $.agent.list()
  } catch {
    return
  }
  if (!Array.isArray(agentes)) return
  const porId = new Map(agentes.map(a => [a.id, a]))
  const agora = Date.now()
  const lista = await read($, ajudantes)
  for (const aj of lista.filter(a => a.estado === 'trabalhando')) {
    const agente = porId.get(aj.id)
    const fim = fins.get(aj.id)
    if (agente) {
      const estado = estadoDoAgente(agente.status)
      if (estado !== 'trabalhando') await terminarAjudante($, aj.id, fim?.estado ?? estado, fim?.resposta)
    } else if (vistosNaLista.has(aj.id) || agora - aj.inicio > 60_000) {
      // Sumir da lista também é fim: o motor tirou a tarefa.
      await terminarAjudante($, aj.id, fim?.estado ?? 'pronto', fim?.resposta)
    }
  }
  for (const a of agentes) {
    vistosNaLista.add(a.id)
    const isDaCentral = a.parentId === undefined && a.spawnedBy === undefined
    if (!isDaCentral || !AGENTE_TRABALHANDO.has(a.status)) continue
    // A lista do motor pode demorar a dizer que um agente acabou.
    if (agora - (fins.get(a.id)?.em ?? 0) < 10_000) continue
    const naSala = lista.find(x => x.id === a.id)
    if (!naSala || naSala.estado !== 'trabalhando') await entrarAjudante($, a.id, a.description ?? '', '')
  }
}

const NOME_DO_AJUSTE: Record<keyof Ajustes, string> = {
  simples: 'Respostas simples',
  proximos: 'Próximos passos',
  zen: 'Modo zen',
  avisoDeVoz: 'Avisar por voz quando um agente terminar',
}

// O aviso falado quando um agente termina: o pedido em poucas palavras e o projeto.
const textoDoAviso = (t: Trabalho, isPronto: boolean) => {
  const projeto = t.nome.replace(/[-_.]+/g, ' ').trim()
  const oQue = (t.placa || t.resumo).replace(/[.!…]+$/, '').trim()
  return isPronto ? `Finalizado: ${oQue}, no projeto ${projeto}.` : `Não terminou: ${oQue}, no projeto ${projeto}.`
}

// A regra de gestor: vale para toda central que usa o mod, em toda mensagem.
const AVISO_GESTOR = [
  '<central_gestora>',
  'Esta conversa é a central: ela só gerencia e delega. Aqui você não pesquisa, não lê código, não roda comandos, não testa e não edita arquivos de trabalho.',
  'Trabalho de projeto vai para o Claude do projeto (enviar_para_projeto). O resto vai para assistentes (a ferramenta Agent, em segundo plano). Se o assistente que já existe estiver ocupado, chame outro.',
  '</central_gestora>',
].join('\n')

const AVISO_SIMPLES = [
  '<respostas_simples>',
  'Responda em linguagem simples, para quem não é programador: sem jargão técnico e sem nomes de arquivo, função ou comando na conversa.',
  'Diga o efeito, não o mecanismo. Frases curtas. Se um termo técnico for inevitável, explique em poucas palavras.',
  '</respostas_simples>',
].join('\n')

// No chat do VS Code não há botões: os próximos passos vêm no fim da própria resposta.
const AVISO_PROXIMOS = [
  '<proximos_passos>',
  'No fim da resposta, sugira até 3 próximos passos curtos para melhorar o projeto, numa seção "Próximos passos" antes do rodapé.',
  '</proximos_passos>',
].join('\n')

const SISTEMA_PROXIMOS = `Você sugere os próximos passos de um trabalho feito com o Claude Code, para um dono de negócio que não é programador.
Leia o pedido e a resposta e sugira até 3 próximos passos concretos que melhorariam o resultado.
Cada passo é um pedido curto (até 12 palavras), em português, escrito como o usuário pediria ao Claude.
Responda só com JSON, sem mais nada: {"passos":["...","..."]}`

const SISTEMA_MELHORADOR = `Você reescreve pedidos que o usuário vai mandar ao Claude Code, para que saiam melhores na primeira tentativa.
O usuário pode não ser programador: ele diz o que quer, não como fazer.
Reescreva o pedido em português, na voz dele (primeira pessoa), mantendo a intenção e sem inventar requisitos.
Deixe claro: o objetivo; o contexto que importa (use o do projeto, se vier); o que deve ser entregue e como saber que ficou pronto; e as decisões grandes que o Claude deve perguntar antes de fazer, em vez de decidir sozinho.
Seja curto: no máximo uns 12 linhas. Sem títulos em markdown. Responda só com o pedido reescrito.`

// A memória curta da conversa (o cache) dura 1 hora na assinatura e 5 minutos fora dela.
const UMA_HORA = 60 * 60_000
const CINCO_MINUTOS = 5 * 60_000

const textoDaMemoria = (ate: number) => {
  if (!ate) return undefined
  const resta = Math.round((ate - Date.now()) / 60_000)
  if (resta <= 0) return { texto: '🧠 memória curta expirou', isVencida: true }
  return { texto: `🧠 memória curta: ${resta} min`, isVencida: false }
}

// O pedido ao modelo que reescreve o rascunho, com o projeto escolhido e um
// trecho das instruções dele, para o pedido sair sob medida.
const pedidoDeMelhora = (rascunho: string, projeto: string | null, instrucoes: string) => ({
  model: 'sonnet',
  system: SISTEMA_MELHORADOR,
  prompt: [
    projeto ? `Projeto: ${projeto}` : 'Nenhum projeto escolhido.',
    instrucoes ? `Instruções do projeto (trecho):\n${instrucoes}` : '',
    `Pedido do usuário:\n${rascunho}`,
  ]
    .filter(Boolean)
    .join('\n\n'),
  effort: 'low' as const,
  maxTokens: 1200,
  timeoutMs: 60_000,
})

const lerPassos = (resposta: string) => {
  const json = resposta.match(/\{[\s\S]*\}/)?.[0]
  if (!json) return []
  try {
    const dado = JSON.parse(json) as { passos?: unknown }
    return Array.isArray(dado.passos)
      ? dado.passos.filter((p): p is string => typeof p === 'string' && p.trim() !== '').slice(0, 3).map(p => p.trim())
      : []
  } catch {
    return []
  }
}

// As vozes que podem responder na chamada (neurais da Microsoft, em português).
const VOZES = [
  { value: 'pt-BR-FranciscaNeural', label: 'Francisca (feminina)' },
  { value: 'pt-BR-AntonioNeural', label: 'Antônio (masculina)' },
  { value: 'pt-BR-ThalitaMultilingualNeural', label: 'Thalita (feminina)' },
] as const
const VOZ = 'pt-BR-FranciscaNeural'
const audio = atom({ plugin: 'central', key: 'audio' } as const, { microfone: null, saida: null, voz: VOZ })
const aparelhos = atom({ plugin: 'central', key: 'aparelhos' } as const, { entradas: [], saidas: [] })
const PADRAO = 'Padrão do Windows'

const FALA_DA_CHAMADA: Record<Chamada['estado'], string> = {
  desligada: '',
  carregando: '⏳ ligando a chamada',
  ouvindo: '🎙 ouvindo',
  transcrevendo: '✍ entendendo',
  pensando: '💭 pensando',
  falando: '🗣 falando',
  erro: '⚠ a chamada caiu',
}

// Diz ao modelo da central que o pedido veio falado e a resposta vai ser ouvida.
const avisoDaChamada = (atual: string | null) =>
  [
    '<chamada_de_voz>',
    'O usuário está numa chamada de voz com você. A próxima mensagem foi falada e transcrita, então pode ter palavras trocadas: entenda pelo sentido.',
    'Sua resposta vai ser lida em voz alta: responda curto, em frases faladas, sem listas, sem tabelas, sem código e sem formatação.',
    atual ? `O projeto escolhido no painel é ${atual}.` : '',
    '</chamada_de_voz>',
  ]
    .filter(Boolean)
    .join('\n')

// Deixa a resposta boa de ouvir: sem a linha do rodapé, sem formatação, sem emoji.
const paraFala = (texto: string) => {
  const limpo = texto
    .replace(/```[\s\S]*?```/g, ' ')
    .split('\n')
    .filter(linha => !linha.trim().startsWith('— '))
    .join('\n')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/[*_#>|]+/g, ' ')
    .replace(/^\s*[-•]\s+/gm, '')
    .replace(/\p{Extended_Pictographic}/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
  return limpo.length > 1500 ? `${limpo.slice(0, 1500)}. O resto está na tela.` : limpo
}

const PAINEL = 'central'

// O cartão aberto quando é o dos assistentes (nenhuma pasta de projeto se chama assim).
const CARTAO_DOS_ASSISTENTES = ':assistentes'

const FERRAMENTA = {
  enviar: 'mcp__central__enviar_para_projeto',
  listar: 'mcp__central__listar_projetos',
  andamento: 'mcp__central__andamento_dos_projetos',
  cancelar: 'mcp__central__cancelar_pedido',
}

type Projeto = { nome: string; pasta: string }

const normalizar = (texto: string) =>
  texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')

const nomeDaPasta = (pasta: string) => pasta.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? pasta

const ehCaminho = (texto: string) => /^[a-zA-Z]:[\\/]|^\//.test(texto)

// Um arquivo de projeto: dentro da pasta dos projetos e fora da pasta da própria central.
const ehDentroDosProjetos = (caminho: string, raiz: string, pastaDaCentral: string) => {
  const alvo = normalizar(caminho)
  return alvo.startsWith(normalizar(raiz)) && !(pastaDaCentral && alvo.startsWith(normalizar(pastaDaCentral)))
}

// Acha o projeto pelo nome (sem acento, sem maiúscula, ou só um pedaço dele).
const acharPorNome = (projetos: Projeto[], nome: string): Projeto | { erro: string } => {
  const alvo = normalizar(nome)
  const exatos = projetos.filter(p => normalizar(p.nome) === alvo)
  const parecidos = exatos.length > 0 ? exatos : projetos.filter(p => alvo && normalizar(p.nome).includes(alvo))
  if (parecidos.length === 1 && parecidos[0]) return parecidos[0]
  const opcoes = (parecidos.length > 1 ? parecidos : projetos).map(p => `- ${p.nome}: ${p.pasta}`)
  const motivo = parecidos.length > 1 ? `Mais de um projeto combina com "${nome}".` : `Nenhum projeto chamado "${nome}".`
  return { erro: `${motivo} Projetos:\n${opcoes.join('\n')}` }
}

const trocar = (id: string, mudanca: Partial<Trabalho>) => (lista: Trabalho[]) =>
  lista.map(t => (t.id === id ? { ...t, ...mudanca } : t))

const anotar = (id: string, linha: string) => (tudo: Record<string, string[]>) => ({
  ...tudo,
  [id]: [...(tudo[id] ?? []), linha].slice(-30),
})

const versao = (nome: string) => (nome.match(/(\d+)\.(\d+)\.(\d+)/) ?? []).slice(1).map(Number)

const maisNovaPrimeiro = (a: string, b: string) => {
  const [x, y] = [versao(a), versao(b)]
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (y[i] ?? 0) - (x[i] ?? 0)
  return 0
}

const restante = (janela: Janela) => Math.max(0, Math.round(100 - janela.percentUsed))

const tempoAte = (iso: string | undefined) => {
  if (!iso) return ''
  const minutos = Math.max(0, Math.round((Date.parse(iso) - Date.now()) / 60_000))
  if (minutos < 60) return `${minutos} min`
  const horas = Math.floor(minutos / 60)
  if (horas < 24) return `${horas}h${String(minutos % 60).padStart(2, '0')}`
  return `${Math.floor(horas / 24)}d ${horas % 24}h`
}

const NIVEL = { haiku: 1, sonnet: 2, opus: 3, fable: 4 } as const
const NOME_MODELO = { haiku: 'Haiku', sonnet: 'Sonnet', opus: 'Opus', fable: 'Fable' } as const

const familia = (modelo: string): keyof typeof NIVEL | undefined =>
  (Object.keys(NIVEL) as (keyof typeof NIVEL)[]).find(nome => modelo.toLowerCase().includes(nome))

// O que o agente do projeto está fazendo, em palavras de quem não programa.
const descreverPasso = (ferramenta: string, entrada: Record<string, unknown>) => {
  const arquivo = typeof entrada.file_path === 'string' ? nomeDaPasta(entrada.file_path) : ''
  if (['Edit', 'Write', 'MultiEdit', 'NotebookEdit'].includes(ferramenta)) return `editando ${arquivo}`
  if (ferramenta === 'Read') return `lendo ${arquivo}`
  if (ferramenta === 'Bash' || ferramenta === 'PowerShell') return 'rodando um comando'
  if (ferramenta === 'Grep' || ferramenta === 'Glob') return 'procurando no código'
  if (ferramenta === 'WebSearch' || ferramenta === 'WebFetch') return 'pesquisando na internet'
  if (ferramenta === 'Agent' || ferramenta === 'Task') return 'delegando a um ajudante'
  if (ferramenta === 'TodoWrite') return 'planejando'
  if (ferramenta.startsWith('mcp__')) return `usando ${ferramenta.split('__')[1] ?? ferramenta}`
  return `usando ${ferramenta}`
}

// O que vale toda vez que um agente salva e envia ao main (decisão tomada
// em 28/10/2026: tudo que finalizar vai com commit e envio ao main): segurar o
// que o usuário ou o projeto mandam segurar, não brigar com outra sessão que está
// enviando (esperar, mas nunca mais de 15 minutos, para ninguém travar
// esperando o outro) e, sem GitHub, só salvar.
const SEGURAR_O_ENVIO =
  'Exceção: se enviar ao main publicar algo que o usuário pediu para segurar, não envie e avise. Vale também quando as instruções do projeto mandam segurar a publicação.'
const REGRAS_DO_ENVIO = [
  'Antes de enviar, veja se outra sessão está salvando ou enviando neste mesmo projeto agora (sinais: o arquivo index.lock na pasta do git, ou um commit, pull ou push do git rodando nesta pasta). Se estiver, espere, conferindo a cada minuto, por no máximo 15 minutos; depois disso, envie assim mesmo (se a trava index.lock continuar lá, ela ficou para trás: apague só esse arquivo). Nunca espere mais que 15 minutos.',
  'Se a pasta não tem repositório remoto (não está ligada ao GitHub), só salve (commit) e não tente enviar: isso não é erro, só diga na resposta.',
]

// O projeto com ramo e ambiente de teste (decisão de 29/10/2026,
// junto com o padrão de changelog): a versão de teste vai só ao ramo de teste;
// o main só recebe a versão oficial.
const RAMO_DE_TESTE =
  'Se o projeto tem ramo e ambiente de teste no fluxo, a versão de teste vai só ao ramo de teste e para lá: o main só recebe quando a pessoa pede a versão oficial.'

// Antes de trabalhar, o Claude do projeto traz o que o time mandou ao GitHub;
// ao terminar, o que ele mudou entra no changelog e vai salvo e enviado ao
// ramo principal (main), ou ao ramo de teste, no projeto que tem um.
// Vale para todo pedido que a central entrega, para quem usa o mod.
const ATUALIZAR_ANTES = [
  'Antes de começar: se esta pasta estiver ligada ao GitHub, traga o que houver de mais novo no ramo atual, sem perder as mudanças locais e sem desfazer o trabalho de ninguém (nada de reset, de forçar envio ou de descartar arquivos). Se aparecer um conflito que não dê para resolver com segurança, pare e avise.',
  `Ao terminar, se este pedido mudou o projeto: atualize o changelog (a regra vem logo abaixo), salve as mudanças (commit) e envie ao ramo principal (main) do GitHub, trazendo antes o que houver de mais novo. ${RAMO_DE_TESTE} ${SEGURAR_O_ENVIO}`,
  ...REGRAS_DO_ENVIO,
  'Na resposta, diga também se chegou coisa nova de alguém pelo GitHub (de quem), se o seu trabalho foi enviado ao main (ou ao ramo de teste) e se ficou alguma mudança só neste computador, sem enviar ao GitHub.',
]

// O padrão de changelog do time (decisão de 29/10/2026): todo
// pedido que muda o projeto entra no changelog dele como versão de teste, e a
// oficial só sai quando a pessoa pede. As regras inteiras ficam na habilidade
// do mod (skills/changelog). O mod só roda na central, então a habilidade não
// aparece sozinha nas conversas dos projetos: o pedido leva o caminho dela.
const regraDoChangelog = (arquivo: string) =>
  `Changelog: todo pedido que muda o projeto entra NA HORA no changelog dele (o CHANGELOG.md da raiz), na versão 🧪 Teste que estiver aberta (ou numa nova, se não houver), em linguagem simples, sem termo técnico. A versão só vira ✅ Oficial quando a pessoa pedir ("versão oficial", "finalizei", "pode oficializar"), e aí ganha a marcação vX.Y.Z no GitHub. Antes de mexer no changelog, leia e siga as regras completas em ${arquivo}. Na resposta, diga em que versão o ajuste entrou.`

// Como a junção do trabalho paralelo termina: salvando e enviando ao main o
// que foi juntado (ou, sem GitHub, só salvando).
const fimDaJuncao = (oQue: string, isSemRemoto: boolean) =>
  isSemRemoto
    ? [`Salve ${oQue} (commit). Esta pasta não tem repositório remoto (não está ligada ao GitHub): não tente enviar; isso não é erro.`]
    : [
        `Salve ${oQue} (commit) e envie ao ramo principal (main) do GitHub, trazendo antes o que houver de mais novo e juntando sem perder nada. ${RAMO_DE_TESTE}`,
        SEGURAR_O_ENVIO,
        REGRAS_DO_ENVIO[0] ?? '',
      ]

// O fim da junção que a central fez sozinha (sem conflito): o agente principal
// salva e envia ao main só o que foi juntado, logo depois da junção, na mesma vaga da pasta.
// `repositorio`: num projeto sem git com repositórios dentro, a pasta do
// repositório que recebeu o trabalho (os arquivos vêm a partir do projeto).
// `isSemRemoto`: a pasta não tem para onde enviar; o agente só salva.
const pedidoDeEnvioAoMain = (resumo: string, arquivos: string[], repositorio?: string, isSemRemoto = false) =>
  [
    `A central acabou de juntar a esta pasta o trabalho de um agente paralelo (pedido "${resumo}"). Essas mudanças estão na pasta, ainda sem commit. Este pedido termina essa junção.`,
    ...(repositorio ? [`As mudanças estão no repositório da pasta ${repositorio}: rode os comandos de git de dentro dela.`] : []),
    `Arquivos juntados: ${arquivos.slice(0, 40).join(', ')}${arquivos.length > 40 ? ` e mais ${arquivos.length - 40}` : ''}.`,
    ...fimDaJuncao('essas mudanças', isSemRemoto),
    `Não mude mais nada no projeto. Na resposta, diga o que foi ${isSemRemoto ? 'salvo' : 'enviado'}.`,
  ].join('\n')

// O pedido ao agente principal quando a junção bate em mudanças daqui: ele
// junta à mão e termina a junção salvando e enviando ao main.
const pedidoDeJuntar = (resumo: string, j: { topo: string; base: string; agente: string; ramo: string }, parte: string, isSemRemoto: boolean) =>
  [
    `Um agente paralelo terminou o pedido "${resumo}" numa cópia separada deste projeto,`,
    'mas as mudanças dele batem em partes que também mudaram aqui, e a central não conseguiu juntar sozinha.',
    ...(parte ? [`As mudanças são no repositório da pasta ${parte}: rode os comandos de git de dentro dela (${j.topo}).`] : []),
    `As mudanças dele estão no commit ${j.agente} (branch ${j.ramo}), feitas a partir do commit ${j.base}.`,
    `Veja o que ele mudou com: git diff ${j.base} ${j.agente}`,
    'Incorpore essas mudanças ao projeto com cuidado, mantendo também as mudanças que já estão aqui.',
    'Traga só as mudanças dele para os arquivos: não faça merge nem cherry-pick dessa branch (os commits dela são só da central e não vão ao GitHub).',
    `No fim, apague a branch com: git branch -D ${j.ramo}`,
    'Se não for seguro juntar alguma parte, não junte e diga qual parte ficou de fora.',
    'Depois de juntar, termine a junção:',
    ...fimDaJuncao('o que você juntou', isSemRemoto),
    `Não mude mais nada no projeto. Na resposta, diga o que foi juntado, o que ficou de fora e o que foi ${isSemRemoto ? 'salvo' : 'enviado'}.`,
  ].join('\n')

// Numa cópia paralela não se traz nem se envia nada: a central junta o trabalho
// ao projeto a partir da foto de onde a cópia partiu.
const NAO_ATUALIZAR_NA_COPIA = 'Não traga nada do GitHub nem envie nada a ele nesta cópia: a central junta o seu trabalho ao projeto no fim.'

const finalDoPrefacio = (antesDoFim: string[] = []) => [
  'Ele não está acompanhando esta conversa e não consegue responder no meio dela.',
  'Trabalhe até o fim por conta própria.',
  'Se faltar uma decisão que só ele pode tomar, pare e diga exatamente qual é.',
  ...antesDoFim,
  'No fim, responda curto: o que ficou pronto, o que não ficou e o que ele precisa fazer.',
  '',
  'Pedido:',
]

// `isAtualizar`: um pedido de verdade (da ferramenta ou de um cartão), que traz
// o GitHub antes; a junção que a própria central pede não traz.
// `doGitHub`: a linha do que a central trouxe (ou não) do GitHub antes de o pedido começar.
// `changelog`: onde fica a habilidade do changelog, no computador de quem usa o mod.
const prefacio = (isAtualizar: boolean, doGitHub: string, changelog: string) =>
  [
    '[Pedido enviado pela Central de Projetos]',
    ...(doGitHub ? [doGitHub] : []),
    ...finalDoPrefacio([...(isAtualizar ? ATUALIZAR_ANTES : []), regraDoChangelog(changelog)]),
  ].join('\n')

const prefacioParalelo = (copia: string, pasta: string, doGitHub: string, changelog: string) =>
  [
    '[Pedido enviado pela Central de Projetos, para um agente paralelo]',
    ...(doGitHub ? [doGitHub] : []),
    'Outro agente está trabalhando neste projeto agora. Você está numa cópia separada do projeto, criada só para este pedido:',
    copia,
    `Mexa só nos arquivos desta pasta. Não mexa na pasta original do projeto (${pasta}).`,
    'As pastas ignoradas pelo controle de versão (dependências instaladas, dados locais) não foram copiadas.',
    'Não faça commit: quando você terminar, a central junta suas mudanças ao projeto.',
    ...finalDoPrefacio([NAO_ATUALIZAR_NA_COPIA, regraDoChangelog(changelog)]),
  ].join('\n')

// O paralelo de um projeto sem git que tem repositórios dentro: a cópia é uma
// pasta montada, com as instruções do projeto e uma cópia de cada repositório.
// `copiados`: os repositórios copiados (caminho a partir do projeto);
// `faltaram`: os que não deu para copiar.
const prefacioParaleloMontado = (copia: string, pasta: string, copiados: string[], faltaram: string[], changelog: string) =>
  [
    '[Pedido enviado pela Central de Projetos, para um agente paralelo]',
    'Outro agente está trabalhando neste projeto agora. Você está numa cópia separada do projeto, criada só para este pedido:',
    copia,
    `Ela tem as instruções do projeto e uma cópia separada de cada repositório dele, no mesmo lugar da pasta original: ${copiados.join(', ')}.`,
    ...(faltaram.length > 0 ? [`Não deu para copiar: ${faltaram.join(', ')}. Se o pedido precisar mudar algo lá, não mude: diga na resposta o que ficou faltando.`] : []),
    `O resto da pasta original (${pasta}) não foi copiado. Se precisar consultar algo de lá, só leia: não mude nada na pasta original.`,
    'Mexa só nos arquivos das cópias dos repositórios: o que ficar fora delas não volta ao projeto.',
    'As pastas ignoradas pelo controle de versão (dependências instaladas, dados locais) não foram copiadas.',
    'Não faça commit em nenhum deles: quando você terminar, a central junta suas mudanças ao projeto.',
    ...finalDoPrefacio([NAO_ATUALIZAR_NA_COPIA, regraDoChangelog(changelog)]),
  ].join('\n')

const SISTEMA_SUGESTAO = `Você escolhe o modelo mais barato do Claude que resolve BEM um pedido feito ao Claude Code.
- haiku: pergunta rápida, explicar algo, texto curto, mudança pequena e óbvia, conferir um status.
- sonnet: o trabalho do dia a dia: criar ou mudar uma funcionalidade, corrigir um erro comum, mexer em vários arquivos, texto longo.
- opus: difícil ou arriscado: planejar algo grande, arquitetura, erro difícil que já falhou antes, dados ou produção, decisão cara de desfazer.
Responda só com JSON, sem mais nada: {"modelo":"haiku|sonnet|opus","motivo":"até 8 palavras em português"}`

const pedidoDeSugestao = (texto: string) => ({
  model: 'haiku',
  system: SISTEMA_SUGESTAO,
  prompt: texto.slice(0, 4000),
  effort: 'low' as const,
  maxTokens: 120,
  timeoutMs: 15_000,
})

const lerSugestao = (resposta: string, atual: string): Sugestao | undefined => {
  const json = resposta.match(/\{[\s\S]*\}/)?.[0]
  if (!json) return undefined
  try {
    const dado = JSON.parse(json) as { modelo?: string; motivo?: string }
    if (dado.modelo !== 'haiku' && dado.modelo !== 'sonnet' && dado.modelo !== 'opus') return undefined
    return { modelo: dado.modelo, motivo: String(dado.motivo ?? '').slice(0, 80), atual }
  } catch {
    return undefined
  }
}

// Os modelos para onde a troca automática manda cada pedido.
const MODELO_ID = { haiku: 'claude-haiku-5-5', sonnet: 'claude-sonnet-5-5', opus: 'claude-opus-5-5' } as const

// A cor de cada modelo: na tela do terminal, e em bolinha no chat do VS Code, que não tem cor.
const COR_MODELO = { haiku: 'success', sonnet: 'suggestion', opus: 'permission', fable: 'claude' } as const
const BOLINHA = { haiku: '🟢', sonnet: '🔵', opus: '🟣', fable: '🟠' } as const

const MARCA = {
  'na fila': '🕓',
  trabalhando: '⏳',
  juntando: '🔀',
  pronto: '✓',
  falhou: '✗',
  perdido: '⚠',
  cancelado: '–',
} as const
const COR_ESTADO = {
  'na fila': 'subtle',
  trabalhando: 'suggestion',
  juntando: 'suggestion',
  pronto: 'success',
  falhou: 'error',
  perdido: 'warning',
  cancelado: 'subtle',
} as const

const ehAtivo = (t: Trabalho) => t.estado === 'trabalhando' || t.estado === 'na fila' || t.estado === 'juntando'

const NOMES_JANELA: Record<string, string> = { five_hour: '5h', seven_day: 'semana' }

// Quanto resta de cada janela do plano; uma que já zerou volta inteira.
const janelasDoPlano = (janelas: Janela[]) =>
  janelas
    .filter(j => NOMES_JANELA[j.kind])
    .map(j => {
      const isZerada = j.resetsAt !== undefined && Date.parse(j.resetsAt) <= Date.now()
      const sobra = isZerada ? 100 : restante(j)
      const zera = isZerada ? '' : tempoAte(j.resetsAt)
      return {
        sobra,
        texto: `${NOMES_JANELA[j.kind]} ${sobra}%${zera ? ` (zera em ${zera})` : ''}`,
      }
    })

// O que dizer do modelo do último pedido. `nome` desenha o nome do modelo:
// em cor na tela, com bolinha e negrito no chat do VS Code.
const fraseModelo = (dica: Sugestao, modoAtual: Modo, nome: (m: keyof typeof NIVEL) => string) => {
  const atual = familia(dica.atual)
  if (modoAtual === 'trocar') return `🔁 Usei ${nome(dica.modelo)} neste pedido (${dica.motivo}).`
  if (atual && NIVEL[dica.modelo] < NIVEL[atual]) {
    return `💡 ${nome(dica.modelo)} bastava (${dica.motivo}). Você está no ${NOME_MODELO[atual]}.`
  }
  if (atual && NIVEL[dica.modelo] > NIVEL[atual]) {
    return `⚠️ Este pedido pede ${nome(dica.modelo)} (${dica.motivo}). Você está no ${NOME_MODELO[atual]}.`
  }
  return `✅ ${nome(dica.modelo)} é o certo (${dica.motivo}).`
}

const nomeComBolinha = (m: keyof typeof NIVEL) => `${BOLINHA[m]} **${NOME_MODELO[m]}**`

// Os agentes ativos de cada projeto, numa linha: "hub-criativos 2 agentes".
const agentesPorProjeto = (lista: Trabalho[]) => {
  const contagem = new Map<string, Trabalho[]>()
  for (const t of lista.filter(ehAtivo)) contagem.set(t.nome, [...(contagem.get(t.nome) ?? []), t])
  return [...contagem.entries()].map(([nome, ts]) =>
    ts.length > 1 ? `⏳ ${nome} ${ts.length} agentes` : `${MARCA[ts[0]?.estado ?? 'trabalhando']} ${nome} ${ts[0]?.estado ?? ''}`,
  )
}

// A linha do fim de cada resposta onde não há tela (o chat do VS Code).
// O uso do plano vai por último e em itálico, sem destaque.
const rodape = (
  janelas: Janela[],
  dica: Sugestao | null,
  lista: Trabalho[],
  modoAtual: Modo,
  atual: string | null,
) => {
  const plano = janelasDoPlano(janelas)
  const pouco = plano.some(j => j.sobra <= 20) ? '🔴 ' : ''
  return [
    atual ? `📁 **${atual}**` : '',
    dica ? fraseModelo(dica, modoAtual, nomeComBolinha) : '',
    agentesPorProjeto(lista).join(' · '),
    plano.length ? `${pouco}*plano: ${plano.map(j => j.texto).join(' · ')}*` : '',
  ]
    .filter(Boolean)
    .join('  ·  ')
}

const comRodape = (linha: string) =>
  `<rodape_central>${linha}</rodape_central>\nTermine a resposta com uma linha separada: "— " seguido do texto de rodape_central, sem mudar nada.`

// Diz ao modelo da central qual projeto o usuário escolheu no painel.
const avisoDoProjeto = (atual: string) =>
  `<projeto_selecionado>${atual}</projeto_selecionado>\nO usuário escolheu o projeto ${atual} no painel. Pedido que não cita outro projeto vai para ele.`

const ordenarNomes = (nomes: string[]) =>
  [...nomes].sort((a, b) => normalizar(a).localeCompare(normalizar(b)))

const curto = (texto: string, tamanho: number) =>
  texto.length > tamanho ? `${texto.slice(0, tamanho).trimEnd()}…` : texto

// Texto que vem de um agente, pronto para a tela: só quebra de linha e tab como controle.
const limparTexto = (texto: string) =>
  texto.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '')

// O que o cartão do agente guarda da resposta final dele (as muito longas, cortadas).
const respostaDoCartao = (resposta: string | undefined): Partial<Trabalho> =>
  resposta?.trim() ? { resposta: curto(limparTexto(resposta.trim()), 8000) } : {}

// A sala como fica guardada entre sessões, uma por pasta de projetos (cada central a sua).
type SalaGuardada = { trabalhos: Trabalho[]; atividade: Record<string, string[]>; ajudantes?: Ajudante[] }
const chaveDaSala = (raiz: string) => `sala:${raiz}`

// Um agente que a sala mostra trabalhando (ou na fila), mas de quem ninguém
// cuida mais: o processo dele já não existe (a central recarregou com ele preso
// a ela, ou o editor fechou). Ele fica como perdido, com o porquê, até o
// usuário finalizar; a junção que esperava a vez não acontece mais.
const perdidoNaSala = (t: Trabalho, nota: string, antes: string): Trabalho => {
  if (ehAtivo(t)) return { ...t, estado: 'perdido', passo: '', nota }
  if (t.nota === 'esperando para juntar ao projeto') return { ...t, nota: `não juntado: ${antes}` }
  return t
}

// Por que um agente sem dono parou, como a sala e a central dizem.
const PORQUE = {
  recarga: { nota: 'parou quando a central recarregou', antes: 'a central recarregou antes' },
  editor: { nota: 'parou quando o editor fechou', antes: 'o editor fechou antes' },
  semDono: { nota: 'a central perdeu o contato com ele', antes: 'a central perdeu o contato antes' },
} as const

// Um assistente que volta para a sala numa sessão nova: quem trabalhava parou
// junto com o editor; quem terminou continua até o usuário finalizar.
const ajudanteRetomado = (a: Ajudante): Ajudante =>
  a.estado === 'trabalhando' ? { ...a, estado: 'cancelado', passo: '', nota: 'parou quando o editor fechou' } : a

// Como estão os assistentes, numa palavra ou duas, com a cor do estado.
const situacaoDosAjudantes = (lista: Ajudante[]) => {
  const ativos = lista.filter(a => a.estado === 'trabalhando').length
  if (ativos > 0) return { texto: `⏳ ${ativos} trabalhando`, cor: 'suggestion' as const }
  const falhas = lista.filter(a => a.estado === 'falhou').length
  if (falhas > 0) return { texto: `✗ ${falhas} ${falhas === 1 ? 'não terminou' : 'não terminaram'}`, cor: 'error' as const }
  const prontos = lista.filter(a => a.estado === 'pronto').length
  if (prontos > 0) return { texto: `✓ ${prontos} ${prontos === 1 ? 'pronto' : 'prontos'}`, cor: 'success' as const }
  return { texto: '– parados', cor: 'subtle' as const }
}

// Os assistentes como a central lê nas ferramentas: o que cada um faz e as últimas coisas.
const andamentoDosAjudantes = (lista: Ajudante[], tudo: Record<string, string[]>) =>
  ordenarAjudantes(lista).map(a => {
    const titulo = `- Assistente (${a.id}): ${a.estado}${a.nota ? `, ${a.nota}` : ''}. Tarefa: "${a.resumo}"`
    const feito = (tudo[a.id] ?? []).slice(-6).map(l => `    ${l}`)
    return [titulo, ...feito].join('\n')
  })

// Os cartões do painel: um por projeto com agente na sala, na ordem em que chegaram.
const cartoesDosAgentes = (lista: Trabalho[]) => {
  const porNome = new Map<string, Trabalho[]>()
  for (const t of lista) porNome.set(t.nome, [...(porNome.get(t.nome) ?? []), t])
  return [...porNome.entries()].map(([nome, trabalhos]) => ({ nome, trabalhos }))
}

// Como estão os agentes de um projeto, numa palavra ou duas, com a cor do estado.
const situacaoDosAgentes = (ts: Trabalho[]) => {
  const ativos = ts.filter(ehAtivo)
  if (ativos.length > 1) return { texto: `⏳ ${ativos.length} agentes`, cor: 'suggestion' as const }
  const ultimo = ativos[0] ?? ts.at(-1)
  if (!ultimo) return { texto: '', cor: 'subtle' as const }
  const detalhe = ultimo.estado === 'trabalhando' && ultimo.passo ? ultimo.passo : ultimo.estado
  return { texto: `${MARCA[ultimo.estado]} ${detalhe}`, cor: COR_ESTADO[ultimo.estado] }
}

const ehRepasse = (texto: string) =>
  ['[Resposta do projeto ', '[Falha no projeto ', '[Junção no projeto '].some(marca => texto.includes(marca))

// Lê a saída de um `git diff --name-status -z --no-renames`: o que mudou e onde.
const lerMudancas = (saida: string) => {
  const partes = saida.split('\0').filter(Boolean)
  const mudancas: { status: string; caminho: string }[] = []
  for (let i = 0; i + 1 < partes.length; i += 2) {
    mudancas.push({ status: partes[i] ?? '', caminho: partes[i + 1] ?? '' })
  }
  return mudancas
}

const comBarrasDoWindows = (caminho: string) => caminho.replaceAll('/', '\\')

// O que a entrega de um pedido precisa saber da central que está rodando.
type Expedicao = {
  isPronta: () => boolean
  projetos: () => Projeto[]
  // Pedidos que o relógio da central ainda vai começar.
  novos: Pedido[]
  // Quem está rodando agora, pela pasta (ou vaga de cópia).
  emAndamento: ReadonlyMap<string, unknown>
  // Guarda a fila na hora: um pedido que acabou de entrar não se perde se a central recarregar.
  guardar: () => Promise<void>
}

type Entrega = {
  projeto?: string
  // O cartão já sabe a pasta do projeto (vale também fora da pasta dos projetos).
  pasta?: string
  pedido?: string
  em_paralelo?: boolean
  modelo?: string
  nova_conversa?: boolean
}

// Entrega um pedido ao Claude de um projeto: a ferramenta da central e o
// campo de resposta de cada cartão de agente passam por aqui, com a mesma fila.
const entregarPedido = async (
  $: EngineInterface,
  central: Expedicao,
  entrada: Entrega,
): Promise<{ deny: string } | { result: string; nome: string; isOcupado: boolean }> => {
  if (!central.isPronta()) return { deny: 'A central ainda não terminou de iniciar. Tente de novo.' }
  const texto = entrada.pedido
  if (!texto?.trim()) return { deny: 'Faltou o pedido.' }
  const nomeDoProjeto = entrada.pasta || entrada.projeto?.trim() || (await read($, projetoAtual))
  if (!nomeDoProjeto) {
    return { deny: 'Nenhum projeto foi citado nem escolhido no painel. Pergunte ao usuário qual é o projeto.' }
  }

  const projetos = central.projetos()
  let achado: Projeto | { erro: string }
  const conhecido = entrada.pasta ? projetos.find(p => p.pasta === entrada.pasta) : undefined
  if (conhecido) {
    achado = conhecido
  } else if (ehCaminho(nomeDoProjeto)) {
    const pasta = nomeDoProjeto.replaceAll('\\', '/').replace(/\/+$/, '')
    const isPasta = (await $.fs.exists(pasta)) && (await $.fs.stat(pasta)).kind === 'dir'
    achado = isPasta ? { nome: nomeDaPasta(pasta), pasta } : { erro: `A pasta ${pasta} não existe.` }
  } else {
    achado = acharPorNome(projetos, nomeDoProjeto)
  }
  if ('erro' in achado) return { deny: achado.erro }

  const isParalelo = entrada.em_paralelo === true
  const trabalho: Trabalho = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    pasta: achado.pasta,
    nome: achado.nome,
    estado: 'na fila',
    passo: '',
    resumo: curto(texto.replace(/\s+/g, ' ').trim(), 80),
    isParalelo,
    nota: '',
    placa: placaRapida(texto),
    pedido: curto(limparTexto(texto.trim()), 2000),
  }
  paraPlaca.push({ tipo: 'trabalho', id: trabalho.id, texto })
  const isOcupado = central.emAndamento.has(achado.pasta) || central.novos.some(n => n.trabalho.pasta === achado.pasta)
  central.novos.push({
    trabalho,
    pedido: texto,
    modelo: entrada.modelo,
    isNovaConversa: entrada.nova_conversa === true,
    isParalelo,
    isAtualizar: true,
  })
  await update($, trabalhos, lista => [...lista, trabalho])
  await central.guardar().catch(() => undefined)

  // O que a última conferência viu no GitHub: a central avisa o usuário.
  const noGit = (await read($, gitDosProjetos))[achado.nome]
  const avisoDoGit = temAlerta(noGit)
    ? `\nAviso do GitHub sobre ${achado.nome}: ${gitParaCentral(noGit)}. O Claude do projeto foi orientado a trazer o que houver de novo antes de começar; avise o usuário em uma linha.`
    : ''

  return {
    nome: achado.nome,
    isOcupado,
    result:
      (!isOcupado
        ? `Pedido entregue ao Claude do projeto ${achado.nome}. Ele trabalha sozinho; a resposta chega aqui quando terminar. Não espere por ela: avise o usuário e siga.`
        : isParalelo
          ? `O projeto ${achado.nome} já tem um agente trabalhando. Um agente paralelo começou numa cópia separada do projeto; quando terminar, as mudanças dele são juntadas ao projeto. A resposta chega aqui.`
          : `O projeto ${achado.nome} ainda está num pedido anterior. Este entrou na fila e começa logo depois. Se for independente do que está rodando, dá para mandar de novo com em_paralelo.`) + avisoDoGit,
  }
}

// O GitHub de um projeto, numa linha para a central ler.
const linhaDoGitParaCentral = (g: Git | undefined) => (temAlerta(g) ? `GitHub: ${gitParaCentral(g)}` : '')

export const register: Register = on => {
  // Nas sessões que a própria central abre nos projetos, o mod fica quieto.
  let ehFilho = false
  let isPronta = false
  // De qual pasta esta central cuida, como ela se chama e onde ela mesma mora.
  let raiz = RAIZ_PADRAO
  let nomeDaCentral = NOME_PADRAO
  let pastaDaCentral = ''
  // A conta do GitHub desta central ("contaDoGitHub" no central.json), quando
  // não é a conta ativa do gh. Sem ela, a conferência usa a ativa, como sempre.
  let contaDoGitHub: string | undefined
  let projetos: Projeto[] = []
  // Pedidos que as ferramentas aceitaram e o relógio da central ainda vai começar.
  const novos: Pedido[] = []
  // A fila de cada projeto: pedidos e junções que esperam a pasta original ficar livre.
  const filas = new Map<string, Pedido[]>()
  // Quem está rodando agora. A pasta original ocupa a vaga com o caminho do
  // projeto; cada agente paralelo, uma vaga "copia:<id>".
  const emAndamento = new Map<string, { id: string; pasta: string; parar: () => void }>()
  // Os pedidos que já saíram da fila, cada um com a sua ficha: a fase, o
  // processo do agente e o que falta fazer. A ficha e a fila ficam guardadas
  // (`$.store`), para a central continuar de onde parou depois de recarregar.
  const fichas = new Map<string, Ficha>()
  // Os pedidos de que este carregamento do mod está cuidando agora, cada um
  // com a marca de quem cuida (quem passa o pedido adiante não apaga a do outro).
  const cuidando = new Map<string, object>()
  // A última notícia de cada agente rodando (ms desde 1970), e os que estão
  // calados há tempo demais, com o último passo de verdade deles.
  const noticias = new Map<string, number>()
  const calados = new Map<string, string>()
  // Pedidos de outra sessão desta mesma central, ainda aberta: ela cuida deles.
  const deOutraSessao = new Set<string>()
  // Agentes que pareceram sem dono na última conferência (fantasma só na segunda).
  let suspeitos = new Set<string>()
  // Quando o aviso de "não recarregue agora" foi dado (repetir em 1 minuto recarrega).
  let avisoDeRecarga = 0
  let paraSugerir: string | undefined
  // Na troca automática: o modelo escolhido para o pedido que acabou de chegar,
  // e o do turno em andamento.
  let modeloPedido: string | undefined
  let turno: { id: string; modelo?: string } | undefined
  // A chamada de voz: se o usuário quer ela ligada, o ouvido que está rodando
  // e as respostas que esperam para ser faladas.
  let querChamada = false
  let ouvido: { parar: () => void } | undefined
  // O ouvido foi parado só para religar com outro microfone: não é queda.
  let isReligando = false
  // O áudio escolhido, à mão para quem liga o ouvido e fala.
  let audioAtual: Audio = { microfone: null, saida: null, voz: VOZ }
  // Passa a valer o áudio novo; se o microfone mudou no meio da chamada, religa o ouvido.
  const aplicarAudio = (novo: Audio) => {
    const isOutroMicrofone = novo.microfone !== audioAtual.microfone
    audioAtual = novo
    if (isOutroMicrofone && ouvido) {
      isReligando = true
      ouvido.parar()
    }
  }
  const paraFalar: string[] = []
  // Os avisos de que um agente terminou: falados com ou sem chamada.
  const paraAvisar: string[] = []
  let isFalando = false
  // O último pedido do usuário, para os próximos passos saberem do que se trata.
  let ultimoPedido = ''
  // Respostas que esperam os próximos passos serem sugeridos.
  const paraSugerirPassos: { pedido: string; resposta: string }[] = []
  // O que a entrega de pedidos (ferramenta e cartões) lê desta central.
  const expedicao: Expedicao = {
    isPronta: () => isPronta,
    projetos: () => projetos,
    novos,
    emAndamento,
    guardar: () => guardarAgentes(),
  }
  // Guarda as fichas e a fila desta sessão (o relógio também guarda, a cada segundo).
  let guardarAgentes = async () => undefined as void
  // Os alertas do GitHub: as pastas que pedem conferência fora da hora (um
  // agente acabou de trabalhar nelas), se uma rodada está em andamento, quando
  // a última rodada inteira terminou, e quem começa uma rodada inteira agora.
  const paraConferirGit = new Set<string>()
  let isConferindoGit = false
  let ultimaRodadaDoGit = 0
  let conferirTodoGit = () => undefined as void

  on('session.start', async ($, e, next) => {
    const iniciado = await next(e)
    ehFilho = (await $.env.get('CLAUDE_CENTRAL_FILHO')) === '1'
    if (ehFilho) return iniciado

    pastaDaCentral = (await $.session.root()).replaceAll('\\', '/').replace(/\/+$/, '')
    const configuracao = `${pastaDaCentral}/.claude/central.json`
    if (await $.fs.exists(configuracao)) {
      try {
        const dado = JSON.parse(String(await $.fs.read(configuracao))) as { nome?: string; raiz?: string; contaDoGitHub?: unknown }
        if (dado.raiz) raiz = dado.raiz.replaceAll('\\', '/').replace(/\/+$/, '')
        if (dado.nome) nomeDaCentral = dado.nome
        if (ehContaDoGitHub(dado.contaDoGitHub)) contaDoGitHub = dado.contaDoGitHub
      } catch {
        // Arquivo com defeito: fica a pasta padrão.
      }
    }

    // O claude.exe mais novo da extensão do VS Code; senão o do npm; senão o do PATH.
    let claude = 'claude'
    const casa = ((await $.env.get('USERPROFILE')) ?? 'C:/Users/SEU-USUARIO').replaceAll('\\', '/')
    const extensoes = `${casa}/.vscode/extensions`
    if (await $.fs.exists(extensoes)) {
      const nomes = (await $.fs.list(extensoes))
        .filter(item => item.kind === 'dir' && item.name.startsWith('anthropic.claude-code-'))
        .map(item => item.name)
        .sort(maisNovaPrimeiro)
      for (const nome of nomes) {
        const exe = `${extensoes}/${nome}/resources/native-binary/claude.exe`
        if (await $.fs.exists(exe)) {
          claude = exe
          break
        }
      }
    }
    if (claude === 'claude') {
      const appdata = ((await $.env.get('APPDATA')) ?? '').replaceAll('\\', '/')
      const npm = `${appdata}/npm/node_modules/@anthropic-ai/claude-code/bin/claude.exe`
      if (await $.fs.exists(npm)) claude = npm
    }
    // Onde ficam as cópias dos agentes paralelos: fora do OneDrive, que não precisa sincronizá-las.
    const local = ((await $.env.get('LOCALAPPDATA')) ?? `${casa}/AppData/Local`).replaceAll('\\', '/')
    const PASTA_DAS_COPIAS = `${local}/CentralDeProjetos/copias`

    // Sem git no computador (ou se ele travar), a chamada volta como uma falha
    // comum, e quem chamou segue pelo caminho de "não deu".
    const git = (args: string[], cwd: string, env?: Record<string, string>) =>
      $.process
        .run(['git', '-c', 'user.name=Central', '-c', 'user.email=central@local', ...args], {
          cwd,
          env,
          timeoutMs: 180_000,
        })
        .catch(
          (): ProcessRunResult => ({ exitCode: 1, stdout: '', stderr: 'o git não rodou', isStdoutTruncated: false, isStderrTruncated: false }),
        )

    const apagarArquivo = (caminho: string) =>
      $.process.run(['cmd', '/c', 'del', '/f', '/q', comBarrasDoWindows(caminho)]).catch(() => undefined)

    // Uma foto do projeto do jeito que está agora, com o que ainda não foi salvo
    // no git e os arquivos novos, sem mexer no que o usuário tem preparado.
    const fotografar = async (topo: string, arquivoDoIndice: string, mensagem: string) => {
      const env = { GIT_INDEX_FILE: arquivoDoIndice }
      try {
        const adicionou = await git(['add', '-A'], topo, env)
        if (adicionou.exitCode !== 0) return undefined
        const arvore = await git(['write-tree'], topo, env)
        if (arvore.exitCode !== 0) return undefined
        const temCabeca = (await git(['rev-parse', '--verify', '-q', 'HEAD'], topo)).exitCode === 0
        const foto = await git(
          ['commit-tree', arvore.stdout.trim(), ...(temCabeca ? ['-p', 'HEAD'] : []), '-m', mensagem],
          topo,
        )
        return foto.exitCode === 0 ? foto.stdout.trim() : undefined
      } finally {
        await apagarArquivo(arquivoDoIndice)
      }
    }

    // Os repositórios dentro de um projeto que não usa git (até dois níveis
    // abaixo), pelo caminho a partir da pasta do projeto. Só entra a pasta que é
    // a raiz do próprio repositório.
    const reposDentro = async (pasta: string) => {
      const achados: string[] = []
      const olhar = async (relativo: string, nivel: number) => {
        let itens: Awaited<ReturnType<typeof $.fs.list>>
        try {
          itens = await $.fs.list(relativo ? `${pasta}/${relativo}` : pasta)
        } catch {
          return
        }
        for (const item of itens) {
          if (item.kind !== 'dir' || item.isLink || item.name.startsWith('.') || item.name === 'node_modules') continue
          const sub = relativo ? `${relativo}/${item.name}` : item.name
          const caminho = `${pasta}/${sub}`
          if (await $.fs.exists(`${caminho}/.git`).catch(() => false)) {
            const topo = await git(['rev-parse', '--show-toplevel'], caminho)
            if (topo.exitCode === 0 && normalizar(topo.stdout.trim()) === normalizar(caminho)) achados.push(sub)
          } else if (nivel < 2) {
            await olhar(sub, nivel + 1)
          }
        }
      }
      await olhar('', 1)
      return achados
    }

    // Copia uma pasta pelo robocopy do Windows: só os arquivos dela, ou, com
    // `isTudo`, as subpastas também. Arquivo grande (mais de 2 MB) fica de fora.
    const copiarPasta = async (de: string, para: string, isTudo: boolean) => {
      if (!(await $.fs.exists(de).catch(() => false))) return
      await $.process
        .run(
          ['robocopy', comBarrasDoWindows(de), comBarrasDoWindows(para), ...(isTudo ? ['/E'] : []), '/XJ', '/MAX:2000000', '/R:1', '/W:1', '/NFL', '/NDL', '/NJH', '/NJS', '/NP'],
          { timeoutMs: 60_000 },
        )
        .catch(() => undefined)
    }

    // Apaga uma pasta, só se ela fica dentro da pasta das cópias.
    const apagarCopiaMontada = async (caminho: string) => {
      if (!caminho.startsWith(`${PASTA_DAS_COPIAS}/`) || caminho.length <= PASTA_DAS_COPIAS.length + 1) return
      await $.process
        .run(['cmd', '/c', 'rmdir', '/s', '/q', comBarrasDoWindows(caminho)], { timeoutMs: 120_000 })
        .catch(() => undefined)
    }

    // A cópia de um projeto sem git que tem repositórios dentro: uma pasta
    // montada, com as instruções do projeto (os arquivos soltos do topo e a pasta
    // .claude) e uma cópia de cada repositório no mesmo lugar, feita a partir de
    // uma foto dele como está agora.
    const montarCopia = async (trabalho: Trabalho, montada: string, repos: string[], ramo: string) => {
      await copiarPasta(trabalho.pasta, montada, false)
      await copiarPasta(`${trabalho.pasta}/.claude`, `${montada}/.claude`, true)
      const partes: Copia[] = []
      const faltaram: string[] = []
      for (const relativo of repos) {
        const topo = `${trabalho.pasta}/${relativo}`
        const caminho = `${montada}/${relativo}`
        const gitdir = (await git(['rev-parse', '--path-format=absolute', '--git-common-dir'], topo)).stdout.trim()
        const base = gitdir ? await fotografar(topo, `${gitdir}/central-${trabalho.id}.idx`, 'Central: foto do projeto') : undefined
        const criou = base ? await git(['worktree', 'add', '-q', '-b', ramo, caminho, base], topo) : undefined
        if (base && criou?.exitCode === 0) partes.push({ topo, caminho, base, ramo })
        else faltaram.push(relativo)
      }
      return { partes, faltaram }
    }

    // Tira o que sobrou de uma cópia montada pela metade (a central recarregou
    // enquanto montava): as cópias dos repositórios, os ramos delas e a pasta.
    const desmontarSobra = async (pasta: string, montada: string, repos: string[], ramo: string) => {
      for (const relativo of repos) {
        const topo = `${pasta}/${relativo}`
        await git(['worktree', 'remove', '--force', `${montada}/${relativo}`], topo)
        await git(['branch', '-D', ramo], topo)
      }
      await apagarCopiaMontada(montada)
      for (const relativo of repos) await git(['worktree', 'prune'], `${pasta}/${relativo}`)
    }

    // Relê a pasta Programação; o painel só redesenha quando a lista muda.
    const atualizarProjetos = async () => {
      if (!(await $.fs.exists(raiz))) return
      const nomes = ordenarNomes(
        (await $.fs.list(raiz))
          .filter(item => item.kind === 'dir' && !item.name.startsWith('.'))
          .filter(item => normalizar(`${raiz}/${item.name}`) !== normalizar(pastaDaCentral))
          .map(item => item.name),
      )
      projetos = nomes.map(nome => ({ nome, pasta: `${raiz}/${nome}` }))
      const antes = await read($, nomesDosProjetos)
      if (antes.join('\n') !== nomes.join('\n')) await update($, nomesDosProjetos, () => nomes)
      const atual = await read($, projetoAtual)
      if (atual && !nomes.includes(atual)) await update($, projetoAtual, () => null)
    }

    // Manda a mensagem que faz a central repassar o resultado ao usuário.
    const repassar = async (texto: string) => {
      const isSemTela = (await $.session.surfaces()).length === 0
      const linha = isSemTela
        ? `\n\n${comRodape(
            rodape(
              await read($, uso),
              await read($, sugestao),
              await read($, trabalhos),
              await read($, modo),
              await read($, projetoAtual),
            ),
          )}`
        : ''
      await $.prompt.submit({ text: texto + linha })
    }

    const avisar = (titulo: string, texto: string) => {
      try {
        void $.ui.notify(texto, { title: titulo }).catch(() => undefined)
      } catch {
        // Claude antigo, sem aviso do sistema: a resposta chega pelo chat do mesmo jeito.
      }
    }

    // Põe na fila de falar que o agente terminou, se o aviso de voz está ligado.
    // A plaquinha mais nova está na sala; a do trabalho pode ser a provisória.
    const avisarPorVoz = async (trabalho: Trabalho, isPronto: boolean) => {
      if (!(await read($, ajustes)).avisoDeVoz) return
      const naSala = (await read($, trabalhos)).find(t => t.id === trabalho.id) ?? trabalho
      paraAvisar.push(textoDoAviso(naSala, isPronto))
    }

    // Os agentes soltos. Cada agente de projeto roda fora da central, pelo
    // script: ele escreve o que faz num arquivo, e a central acompanha esse
    // arquivo. Recarregar a central fecha só o acompanhamento: o agente segue
    // trabalhando, e a central nova volta a acompanhá-lo pela ficha guardada.
    const SCRIPT_DO_AGENTE = `${$.plugin.root.replaceAll('\\', '/')}/scripts/agente.py`
    // A habilidade do changelog, que vai junto com o mod: o pedido diz ao Claude do projeto onde ela está.
    const HABILIDADE_DO_CHANGELOG = `${$.plugin.root.replaceAll('\\', '/')}/skills/changelog/SKILL.md`
    const PASTA_DOS_AGENTES = `${local}/CentralDeProjetos/agentes`
    const ambienteDoScript = { PYTHONIOENCODING: 'utf-8' }
    const pastaDoAgente = (id: string) => `${PASTA_DOS_AGENTES}/${id}`
    // Cada sessão guarda os seus agentes na chave dela.
    const dono = await $.session.id().catch(() => '')
    const minhaChave = chaveDosAgentes(raiz, dono)
    let agentesGuardados = ''
    let ultimaGuarda = 0

    // Guarda as fichas e a fila desta sessão: quando mudam, e a cada 5 segundos
    // (o sinal de que esta sessão segue cuidando deles). A foto é tirada de uma
    // vez, antes de esperar qualquer coisa: o que fica guardado é sempre inteiro.
    guardarAgentes = async () => {
      const fila = [...[...filas.values()].flat(), ...novos]
      const lista = [...fichas.values()]
      const texto = JSON.stringify({ fichas: lista.map(f => ({ ...f, lidas: undefined })), fila })
      const agora = Date.now()
      const isVazio = lista.length === 0 && fila.length === 0
      if (texto === agentesGuardados && (isVazio || agora - ultimaGuarda < 5000)) return
      agentesGuardados = texto
      ultimaGuarda = agora
      if (isVazio) await $.store.delete(minhaChave)
      else await $.store.set(minhaChave, { vivoEm: agora, fichas: lista, fila } satisfies GuardaDosAgentes)
    }

    // O agente que este pedido já começou, se a central recarregou antes de
    // ficar sabendo: o script deixa o número dele num arquivo.
    const agenteJaComecado = async (id: string) => {
      const pasta = pastaDoAgente(id)
      try {
        const lancado = lerLancamento(String(await $.fs.read(`${pasta}/processo.json`)))
        return lancado && { ...lancado, saida: `${pasta}/saida.jsonl`, erros: `${pasta}/erros.txt` }
      } catch {
        return undefined
      }
    }

    // Começa o agente do pedido solto da central, pelo script. Sem Python (ou se
    // o script não começar o agente), ele roda preso à central, como antes, e
    // aí para se ela recarregar. Devolve o jeito de rodar preso, nesse caso.
    const comecar = async (ficha: Ficha) => {
      const comeco = ficha.comeco
      if (!comeco) return undefined
      // Com o começo guardado: se a central recarregar agora, a nova acha o agente pelo arquivo.
      await guardarAgentes()
      const pasta = pastaDoAgente(ficha.id)
      let processo = ehIdSeguro(ficha.id) ? await agenteJaComecado(ficha.id) : undefined
      if (!processo && ehIdSeguro(ficha.id)) {
        const r = await $.process
          .run(['py', SCRIPT_DO_AGENTE, 'lancar', pasta, comeco.cwd, '--', ...comeco.argv], {
            stdin: comeco.entrada,
            // O ambiente vai inteiro para o agente: só a marca de filho da central a mais.
            env: { CLAUDE_CENTRAL_FILHO: '1' },
            timeoutMs: 60_000,
          })
          .catch(() => undefined)
        const lancado = r && r.exitCode === 0 ? lerLancamento(r.stdout) : undefined
        processo = lancado ? { ...lancado, saida: `${pasta}/saida.jsonl`, erros: `${pasta}/erros.txt` } : await agenteJaComecado(ficha.id)
      }
      ficha.fase = 'rodando'
      delete ficha.comeco
      if (processo) ficha.processo = processo
      else ficha.isPreso = true
      await guardarAgentes()
      return processo ? undefined : comeco
    }

    // A pasta de trabalho do agente solto sai quando ele fecha.
    const apagarPastaDoAgente = (ficha: Ficha) => {
      if (!ficha.processo || !ehIdSeguro(ficha.id)) return
      void $.process
        .run(['cmd', '/c', 'rmdir', '/s', '/q', comBarrasDoWindows(pastaDoAgente(ficha.id))], { timeoutMs: 30_000 })
        .catch(() => undefined)
    }

    // Fecha o agente solto (e o que ele abriu), pelo script.
    const fecharSolto = (processo: Processo) =>
      void $.process
        .run(['py', SCRIPT_DO_AGENTE, 'parar', String(processo.pid), String(processo.criado)], {
          env: ambienteDoScript,
          timeoutMs: 30_000,
        })
        .catch(() => undefined)

    // Chegou notícia do agente: se ele estava calado, o balão volta ao passo dele.
    const marcarNoticia = async (id: string, quando: number) => {
      noticias.set(id, quando)
      const passo = calados.get(id)
      if (passo === undefined || Date.now() - quando >= SILENCIO) return
      calados.delete(id)
      await update($, trabalhos, trocar(id, { passo }))
    }

    // O pedido saiu da fila e começou: a hora fica na ficha (que sobrevive a
    // recarregar) e na sala, para a barra de progresso. Retomando depois de
    // recarregar, vale a hora de antes; uma ficha antiga, sem hora, fica sem
    // (a barra só diz "trabalhando").
    const marcarInicio = async (trabalho: Trabalho, ficha: Ficha, isNovo: boolean) => {
      try {
        if (isNovo && ficha.inicio === undefined) ficha.inicio = await $.clock.now()
        const inicio = ficha.inicio
        if (inicio !== undefined) await update($, trabalhos, trocar(trabalho.id, { iniciadoEm: inicio }))
      } catch {
        // Sem a hora, a barra só diz "trabalhando": o pedido segue igual.
      }
    }

    // O pedido terminou bem: quanto ele levou entra no histórico do projeto
    // (só os últimos 10), que a barra dos próximos pedidos usa.
    const registrarDuracao = async (pasta: string, ficha: Ficha) => {
      if (ficha.inicio === undefined) return
      try {
        const levou = (await $.clock.now()) - ficha.inicio
        const novas = comDuracao(lerDuracoes(await $.store.get(CHAVE_DAS_DURACOES)), pasta, levou)
        await $.store.set(CHAVE_DAS_DURACOES, novas)
        await update($, duracoes, () => novas)
      } catch {
        // A barra é só para ver: um erro aqui nunca atrapalha o pedido.
      }
    }

    // Acompanha o agente de um projeto e cada passo dele: o solto, pelo arquivo
    // em que ele escreve (o script repete tudo desde o começo, e a central pula
    // o que já tinha lido); o preso, pelo próprio processo. Se o acompanhamento
    // do solto cair com o agente vivo, a central volta a acompanhar.
    const executar = async (
      trabalho: Trabalho,
      vaga: string,
      ficha: Ficha,
      direto?: { cwd: string; argv: string[]; entrada: string },
    ): Promise<FimDoAgente & { novaSessao?: string; isAberto: boolean }> => {
      const { processo } = ficha
      let isCancelado = false
      let parar = () => {
        isCancelado = true
        if (processo) fecharSolto(processo)
      }
      emAndamento.set(vaga, { id: trabalho.id, pasta: trabalho.pasta, parar: () => parar() })
      const isRetomando = ficha.lidas !== undefined
      await update($, trabalhos, trocar(trabalho.id, isRetomando ? { estado: 'trabalhando' } : { estado: 'trabalhando', passo: 'começando' }))
      if (!processo && !direto) {
        // Rodava preso à central de antes e parou junto com ela.
        emAndamento.delete(vaga)
        return { estado: 'perdido', erros: '', isCancelado: false, nota: 'parou quando a central de antes fechou', isAberto: false }
      }
      if (isRetomando && (await read($, trabalhos)).find(t => t.id === trabalho.id)?.passo.startsWith('⚠ sem notícia')) {
        calados.set(trabalho.id, 'trabalhando')
      }

      let resposta: string | undefined
      let isErro = false
      let novaSessao: string | undefined
      let erros = ''
      let isFechado = false
      ficha.lidas ??= 0
      noticias.set(trabalho.id, Date.now())

      for (let tentativa = 0; tentativa < 4 && !isFechado && !isCancelado; tentativa++) {
        if (tentativa > 0) await $.clock.sleep(2000).catch(() => undefined)
        let pendente = ''
        // As linhas desta leitura: o script do solto começa do começo a cada vez.
        let contadas = 0
        const filho = processo
          ? $.process.spawn({
              argv: ['py', SCRIPT_DO_AGENTE, 'seguir', String(processo.pid), String(processo.criado), processo.saida],
              env: ambienteDoScript,
            })
          : $.process.spawn({ argv: direto!.argv, cwd: direto!.cwd, input: direto!.entrada, env: { CLAUDE_CENTRAL_FILHO: '1' } })
        if (!processo) {
          parar = () => {
            isCancelado = true
            void filho.return(undefined as never)
          }
        }
        try {
          for await (const pedaco of filho) {
            if (pedaco.stream === 'stderr') {
              erros = (erros + pedaco.text).slice(-2000)
              continue
            }
            pendente += pedaco.text
            let fim = pendente.indexOf('\n')
            while (fim >= 0) {
              const linha = pendente.slice(0, fim).trim()
              pendente = pendente.slice(fim + 1)
              fim = pendente.indexOf('\n')
              if (!linha.startsWith('{')) continue
              let msg: any
              try {
                msg = JSON.parse(linha)
              } catch {
                continue
              }
              // O que o script conta do agente: há quanto tempo ele não escreve, e o fim dele.
              if (msg.type === 'central_sinal') {
                if (typeof msg.parado === 'number') await marcarNoticia(trabalho.id, Date.now() - msg.parado * 1000)
                continue
              }
              if (msg.type === 'central_fim') {
                isFechado = true
                continue
              }
              contadas += 1
              const isNova = contadas > (ficha.lidas ?? 0)
              if (isNova) {
                ficha.lidas = contadas
                await marcarNoticia(trabalho.id, Date.now())
              }
              if (typeof msg.session_id === 'string') novaSessao = msg.session_id
              if (msg.type === 'assistant' && isNova) {
                for (const bloco of msg.message?.content ?? []) {
                  if (bloco.type === 'tool_use') {
                    const passo = descreverPasso(bloco.name, bloco.input ?? {})
                    await update($, trabalhos, trocar(trabalho.id, { passo }))
                    await update($, atividade, anotar(trabalho.id, `▸ ${passo}`))
                  } else if (bloco.type === 'text' && typeof bloco.text === 'string' && bloco.text.trim()) {
                    await update($, trabalhos, trocar(trabalho.id, { passo: 'escrevendo' }))
                    await update($, atividade, anotar(trabalho.id, `💬 ${curto(bloco.text.trim().replace(/\s+/g, ' '), 280)}`))
                  }
                }
              }
              if (msg.type === 'result') {
                resposta = typeof msg.result === 'string' ? msg.result : undefined
                isErro = msg.is_error === true || msg.subtype !== 'success'
                // A resposta é a última coisa que o agente escreve: depois dela, ele fecha.
                isFechado = true
              }
            }
          }
        } catch (falha) {
          // O preso que nem começou é falha; o acompanhamento do solto que caiu, a central refaz.
          if (!processo) isErro = true
          erros = `${erros}\n${String(falha)}`.slice(-2000)
        }
        // O preso é o próprio agente: o fim da leitura é o fim dele.
        if (!processo) isFechado = true
      }
      emAndamento.delete(vaga)
      noticias.delete(trabalho.id)
      calados.delete(trabalho.id)
      if (processo) {
        const doAgente = await $.fs
          .read(processo.erros)
          .then(texto => String(texto))
          .catch(() => '')
        if (doAgente.trim()) erros = `${doAgente.slice(-2000)}\n${erros}`.trim().slice(-2000)
      }
      // O acompanhamento do solto caiu de vez: o agente pode seguir vivo, sem ninguém olhando.
      const isAberto = processo !== undefined && !isFechado && !isCancelado
      const estado = isCancelado ? 'cancelado' : isErro ? 'falhou' : resposta !== undefined ? 'pronto' : 'perdido'
      const nota = estado !== 'perdido' ? undefined : isAberto ? 'a central perdeu o acompanhamento dele' : 'parou sem terminar'
      return { estado, resposta, erros, novaSessao, isCancelado, isAberto, ...(nota ? { nota } : {}) }
    }

    // A pasta original ficou livre: começa o próximo da fila.
    const proximoDaFila = (pasta: string) => {
      const proximo = filas.get(pasta)?.shift()
      if (!proximo) return
      void (proximo.juntar ? juntar(proximo) : rodar(proximo))
    }

    const textoDeFalha = (nome: string, resumo: string, resposta: string | undefined, erros: string, nota?: string) =>
      nota
        ? `[Falha no projeto ${nome}] O agente do pedido "${resumo}" ${nota === 'a central perdeu o acompanhamento dele' ? 'pode ainda estar trabalhando, mas a central perdeu o acompanhamento dele e não vai receber a resposta' : 'parou sem terminar: o processo dele fechou sem dar a resposta'}.\n\nSaída de erro: ${erros.trim() || '(nenhuma)'}\n\nDiga ao usuário o efeito prático, sem detalhe técnico, e pergunte se quer mandar o pedido de novo.`
        : `[Falha no projeto ${nome}] O pedido "${resumo}" não terminou.\n\nÚltima resposta: ${resposta ?? '(nenhuma)'}\nSaída de erro: ${erros.trim() || '(nenhuma)'}\n\nDiga ao usuário o efeito prático, sem detalhe técnico.`

    // O agente principal: roda na pasta original e continua a conversa do projeto.
    // `retomada`: a ficha de um pedido que já tinha começado quando a central recarregou.
    const rodar = async (item: Pedido, retomada?: Ficha) => {
      const { trabalho } = item
      // A pasta fica ocupada desde já: ninguém mais começa nela (nem a conferência
      // do GitHub) enquanto a central traz as novidades.
      let isParadoAntes = false
      emAndamento.set(trabalho.pasta, {
        id: trabalho.id,
        pasta: trabalho.pasta,
        parar: () => {
          isParadoAntes = true
        },
      })
      const meu = {}
      cuidando.set(trabalho.id, meu)
      const ficha: Ficha = retomada ?? { id: trabalho.id, fase: 'preparando', item }
      fichas.set(trabalho.id, ficha)
      let isPastaDoAgenteLivre = false
      try {
        await marcarInicio(trabalho, ficha, retomada === undefined)
        let direto: Awaited<ReturnType<typeof comecar>> = undefined
        if (ficha.fase === 'preparando') {
          if (!ficha.comeco) {
            await guardarAgentes()
            // Na hora em que o pedido começa (e não quando entrou na fila), a central
            // traz o que há de novo no GitHub, se for seguro.
            const atualizacao = item.isAtualizar ? await trazerAntesDeComecar(trabalho) : undefined
            if (isParadoAntes) {
              await update($, trabalhos, trocar(trabalho.id, { estado: 'cancelado', passo: '' }))
              return
            }
            ficha.doGitHub = resumoDaAtualizacao(atualizacao)
            const sessoes = ((await $.store.get('sessoes')) ?? {}) as Record<string, string>
            const sessao = item.isNovaConversa ? undefined : sessoes[trabalho.pasta]
            const argv = [
              claude, '-p',
              '--output-format', 'stream-json', '--verbose',
              '--permission-mode', 'auto',
              '-n', `Central: ${trabalho.nome}`,
            ]
            if (sessao) argv.push('--resume', sessao)
            if (item.modelo) argv.push('--model', item.modelo)
            ficha.comeco = {
              cwd: trabalho.pasta,
              argv,
              entrada: `${prefacio(item.isAtualizar === true, linhaDaAtualizacao(atualizacao), HABILIDADE_DO_CHANGELOG)}\n${item.pedido}`,
            }
          }
          direto = await comecar(ficha)
          // Cancelado enquanto começava: o agente que chegou a começar fecha.
          if (isParadoAntes) {
            if (ficha.processo) fecharSolto(ficha.processo)
            await update($, trabalhos, trocar(trabalho.id, { estado: 'cancelado', passo: '' }))
            return
          }
        }

        const r = await executar(trabalho, trabalho.pasta, ficha, direto)
        isPastaDoAgenteLivre = !r.isAberto
        if (r.estado === 'pronto') await registrarDuracao(trabalho.pasta, ficha)
        if (r.novaSessao) {
          const atuais = ((await $.store.get('sessoes')) ?? {}) as Record<string, string>
          await $.store.set('sessoes', { ...atuais, [trabalho.pasta]: r.novaSessao })
        }
        await update(
          $,
          trabalhos,
          trocar(trabalho.id, { estado: r.estado, passo: '', ...(r.nota ? { nota: r.nota } : {}), ...respostaDoCartao(r.resposta) }),
        )
        // Daqui em diante a resposta vai para a central: recarregar não a repete.
        fichas.delete(trabalho.id)
        await guardarAgentes()

        if (!r.isCancelado) {
          const doGitHub = ficha.doGitHub ?? ''
          avisar(trabalho.nome, r.estado === 'pronto' ? 'Terminou o pedido.' : 'O pedido não terminou.')
          await avisarPorVoz(trabalho, r.estado === 'pronto')
          await repassar(
            r.estado === 'pronto'
              ? `[Resposta do projeto ${trabalho.nome}] O Claude do projeto terminou o pedido "${trabalho.resumo}". Resposta dele:\n\n${r.resposta}${doGitHub ? `\n\nGitHub: ${doGitHub}` : ''}\n\nRepasse isso ao usuário.`
              : textoDeFalha(trabalho.nome, trabalho.resumo, r.resposta, r.erros, r.estado === 'perdido' ? r.nota : undefined) +
                  (doGitHub ? `\nGitHub: ${doGitHub}` : ''),
          )
        }
      } finally {
        if (fichas.get(trabalho.id) === ficha) fichas.delete(trabalho.id)
        if (cuidando.get(trabalho.id) === meu) cuidando.delete(trabalho.id)
        if (emAndamento.get(trabalho.pasta)?.id === trabalho.id) emAndamento.delete(trabalho.pasta)
        void guardarAgentes().catch(() => undefined)
        if (isPastaDoAgenteLivre) apagarPastaDoAgente(ficha)
        // O agente pode ter trazido ou enviado mudanças: o alerta do GitHub se refaz.
        paraConferirGit.add(trabalho.pasta)
        proximoDaFila(trabalho.pasta)
      }
    }

    // Um agente a mais no mesmo projeto: trabalha numa cópia separada, feita a
    // partir de uma foto do projeto como está agora, e no fim a central junta
    // as mudanças dele à pasta original.
    const rodarParalelo = async (item: Pedido, retomada?: Ficha) => {
      const { trabalho } = item
      const vaga = `copia:${trabalho.id}`
      emAndamento.set(vaga, { id: trabalho.id, pasta: trabalho.pasta, parar: () => undefined })
      const meu = {}
      cuidando.set(trabalho.id, meu)
      const ficha: Ficha = retomada ?? { id: trabalho.id, fase: 'preparando', item }
      fichas.set(trabalho.id, ficha)
      let isPastaDoAgenteLivre = false
      try {
        await marcarInicio(trabalho, ficha, retomada === undefined)
        let direto: Awaited<ReturnType<typeof comecar>> = undefined
        if (ficha.fase === 'preparando') {
          if (!(ficha.copia || ficha.sombra) || !ficha.comeco) {
            await guardarAgentes()
            // A nota de antes (de quando esperava sem cópia) sai.
            await update($, trabalhos, trocar(trabalho.id, { estado: 'trabalhando', passo: 'criando a cópia separada', nota: '' }))

            const topoR = await git(['rev-parse', '--show-toplevel'], trabalho.pasta)
            const gitdirR = await git(['rev-parse', '--path-format=absolute', '--git-common-dir'], trabalho.pasta)
            const isSemGit = topoR.exitCode !== 0 || gitdirR.exitCode !== 0
            // A pasta do projeto não usa git, mas pode ter repositórios dentro
            // (um por parte do projeto): aí a cópia é montada com eles.
            const repos = isSemGit ? await reposDentro(trabalho.pasta) : []
            if (repos.length > 0) {
              const ramo = `central/${trabalho.id}`
              const montada = `${PASTA_DAS_COPIAS}/${normalizar(trabalho.nome)}-${trabalho.id}`
              // A central que recarregou no meio do começo pode ter deixado a cópia pela metade.
              if (item.isRetomado) await desmontarSobra(trabalho.pasta, montada, repos, ramo)
              // A pasta original segue com o outro agente: nada é trazido do GitHub
              // (o que faltar entra no pedido de enviar ao main, depois da junção).
              const { partes, faltaram } = await montarCopia(trabalho, montada, repos, ramo)
              if (partes.length === 0) {
                await apagarCopiaMontada(montada)
                emAndamento.delete(vaga)
                fichas.delete(trabalho.id)
                await update($, trabalhos, trocar(trabalho.id, { estado: 'falhou', passo: '', nota: 'não deu para criar a cópia' }))
                await avisarPorVoz(trabalho, false)
                await repassar(textoDeFalha(trabalho.nome, trabalho.resumo, 'Não deu para criar a cópia separada do projeto.', ''))
                return
              }
              const argv = [
                claude, '-p',
                '--output-format', 'stream-json', '--verbose',
                '--permission-mode', 'auto',
                '-n', `Central: ${trabalho.nome} (paralelo)`,
              ]
              if (item.modelo) argv.push('--model', item.modelo)
              const copiados = partes.map(p => p.topo.slice(trabalho.pasta.length + 1))
              ficha.doGitHub = ''
              ficha.sombra = { caminho: montada, partes }
              ficha.comeco = {
                cwd: montada,
                argv,
                entrada: `${prefacioParaleloMontado(montada, trabalho.pasta, copiados, faltaram, HABILIDADE_DO_CHANGELOG)}\n${item.pedido}`,
              }
            } else if (isSemGit) {
              // Sem controle de versão não dá para fazer a cópia: espera na fila,
              // como pedido do agente principal (que passa a cuidar dele).
              emAndamento.delete(vaga)
              await update($, trabalhos, trocar(trabalho.id, { estado: 'na fila', passo: '', nota: 'sem cópia: este projeto não usa git' }))
              fichas.delete(trabalho.id)
              cuidando.delete(trabalho.id)
              const comoPrincipal: Pedido = { ...item, isParalelo: false, isRetomado: undefined }
              if (emAndamento.has(trabalho.pasta)) {
                filas.set(trabalho.pasta, [...(filas.get(trabalho.pasta) ?? []), comoPrincipal])
              } else {
                void rodar(comoPrincipal)
              }
              return
            } else {
              const topo = topoR.stdout.trim()
              const gitdir = gitdirR.stdout.trim()
              const ramo = `central/${trabalho.id}`
              const copia = `${PASTA_DAS_COPIAS}/${normalizar(trabalho.nome)}-${trabalho.id}`
              // A central que recarregou no meio do começo pode ter deixado a cópia pela metade.
              if (item.isRetomado) {
                await git(['worktree', 'remove', '--force', copia], topo)
                await git(['branch', '-D', ramo], topo)
              }
              // A cópia nasce de uma foto da pasta principal. Se ninguém está usando a
              // pasta agora, a central traz o GitHub nela antes, e a cópia já nasce
              // atualizada. Se está ocupada, nada é trazido: nem na pasta (o outro agente
              // está nela) nem na cópia (as novidades entrariam na junção como mudanças
              // soltas). O que faltar entra no pedido de enviar ao main depois da junção,
              // que também traz o GitHub antes de começar.
              const isPastaLivre = ![...emAndamento.entries()].some(([v, a]) => v !== vaga && a.pasta === trabalho.pasta)
              let atualizacao: Atualizacao | undefined
              if (isPastaLivre && item.isAtualizar) {
                emAndamento.set(trabalho.pasta, { id: trabalho.id, pasta: trabalho.pasta, parar: () => undefined })
                atualizacao = await trazerAntesDeComecar(trabalho)
                emAndamento.delete(trabalho.pasta)
                proximoDaFila(trabalho.pasta)
                await update($, trabalhos, trocar(trabalho.id, { passo: 'criando a cópia separada' }))
              }
              ficha.doGitHub = resumoDaAtualizacao(atualizacao)
              const base = await fotografar(topo, `${gitdir}/central-${trabalho.id}.idx`, 'Central: foto do projeto')
              const criou = base ? await git(['worktree', 'add', '-q', '-b', ramo, copia, base], topo) : undefined
              if (!base || !criou || criou.exitCode !== 0) {
                emAndamento.delete(vaga)
                fichas.delete(trabalho.id)
                await update($, trabalhos, trocar(trabalho.id, { estado: 'falhou', passo: '', nota: 'não deu para criar a cópia' }))
                await avisarPorVoz(trabalho, false)
                await repassar(
                  textoDeFalha(trabalho.nome, trabalho.resumo, 'Não deu para criar a cópia separada do projeto.', criou?.stderr ?? ''),
                )
                return
              }
              const argv = [
                claude, '-p',
                '--output-format', 'stream-json', '--verbose',
                '--permission-mode', 'auto',
                '-n', `Central: ${trabalho.nome} (paralelo)`,
              ]
              if (item.modelo) argv.push('--model', item.modelo)
              ficha.copia = { topo, caminho: copia, base, ramo }
              ficha.comeco = {
                cwd: copia,
                argv,
                entrada: `${prefacioParalelo(copia, trabalho.pasta, linhaDaAtualizacao(atualizacao), HABILIDADE_DO_CHANGELOG)}\n${item.pedido}`,
              }
            }
          }
          direto = await comecar(ficha)
        }
        // A cópia de um repositório, ou, na cópia montada, a de cada repositório dela.
        const partes: Copia[] = ficha.sombra?.partes ?? (ficha.copia ? [ficha.copia] : [])
        if (partes.length === 0) return

        let r: FimDoAgente & { isAberto?: boolean }
        if (ficha.fase === 'guardando' && ficha.fim) {
          // O agente já tinha fechado antes de a central recarregar.
          r = ficha.fim
          isPastaDoAgenteLivre = true
        } else {
          r = await executar(trabalho, vaga, ficha, direto)
          if (r.isAberto) {
            // O agente pode seguir trabalhando na cópia: ela fica como está.
            fichas.delete(trabalho.id)
            await update($, trabalhos, trocar(trabalho.id, { estado: r.estado, passo: '', nota: r.nota ?? '' }))
            await guardarAgentes()
            await repassar(textoDeFalha(trabalho.nome, trabalho.resumo, r.resposta, r.erros, r.nota))
            return
          }
          isPastaDoAgenteLivre = true
          if (r.estado === 'pronto') await registrarDuracao(trabalho.pasta, ficha)
          ficha.fase = 'guardando'
          ficha.fim = {
            estado: r.estado,
            erros: r.erros,
            isCancelado: r.isCancelado,
            ...(r.resposta !== undefined ? { resposta: r.resposta } : {}),
            ...(r.nota ? { nota: r.nota } : {}),
          }
          await guardarAgentes()
        }

        // Guarda o que o agente mudou como um commit no ramo da cópia, e apaga a cópia.
        // Retomando depois de recarregar, o commit pode já estar feito no ramo.
        await update($, trabalhos, trocar(trabalho.id, { passo: 'guardando as mudanças' }))
        const guardados: Juncao[] = []
        let temMudanca = false
        for (const { topo, caminho, base, ramo } of partes) {
          const noRamo = (await git(['rev-parse', '--verify', '-q', `refs/heads/${ramo}`], topo)).stdout.trim()
          let agente: string | undefined = noRamo && noRamo !== base ? noRamo : undefined
          if (agente) temMudanca = true
          if (!agente) {
            await git(['add', '-A'], caminho)
            const mudou = (await git(['diff', '--cached', '--quiet', base], caminho)).exitCode === 1
            if (mudou) temMudanca = true
            if (mudou && !r.isCancelado) {
              const salvou = await git(['commit', '-q', '-m', `Central: ${trabalho.resumo}`], caminho)
              if (salvou.exitCode === 0) agente = (await git(['rev-parse', 'HEAD'], caminho)).stdout.trim()
            }
          }
          await git(['worktree', 'remove', '--force', caminho], topo)
          if (!agente) await git(['branch', '-D', ramo], topo)
          if (agente) guardados.push({ topo, base, agente, ramo })
        }
        // A cópia montada sai inteira (as instruções copiadas e o que ficou fora dos repositórios).
        if (ficha.sombra) {
          await apagarCopiaMontada(ficha.sombra.caminho)
          for (const { topo } of partes) await git(['worktree', 'prune'], topo)
        }

        // O agente que parou sem terminar não entra no projeto: o que ele fez fica à parte.
        const isPerdido = r.estado === 'perdido'
        const nota = r.isCancelado
          ? 'cancelado, nada foi juntado'
          : isPerdido
            ? `${r.nota ?? 'parou sem terminar'}${guardados.length > 0 ? '; o que ele fez ficou guardado à parte, fora do projeto' : ''}`
            : guardados.length > 0
              ? 'esperando para juntar ao projeto'
              : temMudanca
                ? 'não deu para guardar as mudanças'
                : 'não mudou nenhum arquivo'
        await update($, trabalhos, trocar(trabalho.id, { estado: r.estado, passo: '', nota, ...respostaDoCartao(r.resposta) }))

        // A ficha sai e a junção entra na fila juntas: recarregar não faz as duas coisas.
        // A junção vai na frente da fila: o trabalho pronto entra no projeto antes
        // dos pedidos que ainda nem começaram. Na cópia montada, os repositórios
        // são juntados um de cada vez, na mesma junção.
        fichas.delete(trabalho.id)
        const [primeira, ...resto] = guardados
        if (primeira && !isPerdido) {
          const juncao: Pedido = { ...item, isRetomado: undefined, juntar: resto.length > 0 ? { ...primeira, resto } : primeira }
          if (emAndamento.has(trabalho.pasta)) {
            filas.set(trabalho.pasta, [juncao, ...(filas.get(trabalho.pasta) ?? [])])
          } else {
            void juntar(juncao)
          }
        }
        await guardarAgentes()

        if (r.isCancelado) return
        const doGitHub = ficha.doGitHub ?? ''
        avisar(`${trabalho.nome} (paralelo)`, r.estado === 'pronto' ? 'Terminou o pedido.' : 'O pedido não terminou.')
        await avisarPorVoz(trabalho, r.estado === 'pronto')
        const depois = isPerdido
          ? guardados.length > 0
            ? `O que ele fez ficou guardado à parte, sem entrar no projeto (${guardados
                .map(g => `commit ${g.agente}, no ramo ${g.ramo}${ficha.sombra ? `, no repositório ${g.topo}` : ''}`)
                .join('; ')}).`
            : 'Ele não deixou nenhuma mudança.'
          : guardados.length > 0
            ? 'As mudanças dele vão ser juntadas ao projeto assim que a pasta original estiver livre.'
            : 'Ele não mudou nenhum arquivo.'
        await repassar(
          r.estado === 'pronto'
            ? `[Resposta do projeto ${trabalho.nome}, agente paralelo] Um agente paralelo terminou o pedido "${trabalho.resumo}" numa cópia separada do projeto. Resposta dele:\n\n${r.resposta}\n\n${depois}${doGitHub ? `\nGitHub: ${doGitHub}` : ''}\n\nRepasse isso ao usuário.`
            : textoDeFalha(trabalho.nome, trabalho.resumo, r.resposta, r.erros, isPerdido ? (r.nota ?? 'parou sem terminar') : undefined) + `\n${depois}`,
        )
      } finally {
        if (fichas.get(trabalho.id) === ficha) fichas.delete(trabalho.id)
        if (cuidando.get(trabalho.id) === meu) cuidando.delete(trabalho.id)
        if (emAndamento.get(vaga)?.id === trabalho.id) emAndamento.delete(vaga)
        void guardarAgentes().catch(() => undefined)
        if (isPastaDoAgenteLivre) apagarPastaDoAgente(ficha)
      }
    }

    // A pasta tem para onde enviar (um repositório remoto)? Se o git não
    // responder, conta que tem: o agente confere de novo antes de enviar.
    const temRemoto = async (topo: string) => {
      const r = await git(['remote'], topo)
      return r.exitCode !== 0 || r.stdout.trim() !== ''
    }

    // Junta o trabalho de um agente paralelo à pasta original, num merge de três
    // vias: a foto de onde a cópia partiu, o que o agente fez e o projeto agora.
    // A central não faz commit: as mudanças ficam como não salvas, ao lado das
    // outras, e a junção termina com o agente principal salvando e enviando ao
    // main só o que foi juntado. No conflito, ele junta à mão e envia também.
    const juntar = async (item: Pedido, retomada?: Ficha) => {
      const { trabalho } = item
      const j = item.juntar
      if (!j) return
      emAndamento.set(trabalho.pasta, { id: trabalho.id, pasta: trabalho.pasta, parar: () => undefined })
      const meu = {}
      cuidando.set(trabalho.id, meu)
      const ficha: Ficha = retomada ?? { id: trabalho.id, fase: 'juntando', item }
      fichas.set(trabalho.id, ficha)
      // No conflito, quem junta é o agente principal, e a fila do projeto segue depois dele.
      let isFilaComOutro = false
      // Na cópia montada (projeto sem git com repositórios dentro): a pasta do
      // repositório a partir do projeto, e a junção do próximo repositório, que
      // entra na frente da fila quando esta termina.
      const parte = j.topo.startsWith(`${trabalho.pasta}/`) ? j.topo.slice(trabalho.pasta.length + 1) : ''
      const [seguinte, ...depoisDela] = j.resto ?? []
      const proxima: Pedido | undefined = seguinte
        ? { ...item, isRetomado: undefined, juntar: depoisDela.length > 0 ? { ...seguinte, resto: depoisDela } : seguinte }
        : undefined
      try {
        await guardarAgentes()
        await update($, trabalhos, trocar(trabalho.id, { estado: 'juntando', nota: 'juntando ao projeto' }))

        // Retomando: sem o ramo do agente, a junção já tinha sido feita antes de a central recarregar.
        const isJaJuntado =
          retomada !== undefined &&
          ficha.mudancas !== undefined &&
          (await git(['rev-parse', '--verify', '-q', `refs/heads/${j.ramo}`], j.topo)).exitCode !== 0
        let juntados: string[] | undefined = isJaJuntado ? ficha.mudancas : undefined
        if (!isJaJuntado) {
          const gitdir = (await git(['rev-parse', '--path-format=absolute', '--git-common-dir'], j.topo)).stdout.trim()
          const agora = await fotografar(j.topo, `${gitdir}/central-${trabalho.id}-agora.idx`, 'Central: projeto agora')
          const mesclou = agora
            ? await git(['merge-tree', '--write-tree', `--merge-base=${j.base}`, agora, j.agente], j.topo)
            : undefined
          if (agora && mesclou && mesclou.exitCode === 0) {
            const arvore = mesclou.stdout.split('\n')[0]?.trim() ?? ''
            const mudou = await git(['diff', '--name-status', '-z', '--no-renames', agora, arvore], j.topo)
            const mudancas = lerMudancas(mudou.stdout)
            // Guardadas antes de mexer na pasta: recarregar no meio não perde o pedido de envio.
            ficha.mudancas = [...new Set([...(ficha.mudancas ?? []), ...mudancas.map(m => m.caminho)])]
            await guardarAgentes()
            const indice = `${gitdir}/central-${trabalho.id}-novo.idx`
            await git(['read-tree', arvore], j.topo, { GIT_INDEX_FILE: indice })
            const escrever = mudancas.filter(m => m.status !== 'D').map(m => m.caminho)
            if (escrever.length > 0) {
              await git(['checkout-index', '-f', '--', ...escrever], j.topo, { GIT_INDEX_FILE: indice })
            }
            for (const m of mudancas.filter(m => m.status === 'D')) await apagarArquivo(`${j.topo}/${m.caminho}`)
            await apagarArquivo(indice)
            await git(['branch', '-D', j.ramo], j.topo)
            juntados = ficha.mudancas
          }
        }

        // A pasta segue ocupada pela junção até o agente que a termina começar:
        // ela passa direto de um para o outro, e nenhum pedido que chegue no
        // meio começa junto (em 27/10, o envio e outro pedido rodaram ao mesmo
        // tempo na mesma pasta e travaram um esperando o outro).
        if (juntados) {
          paraConferirGit.add(trabalho.pasta)
          await update($, trabalhos, trocar(trabalho.id, { estado: 'pronto', nota: 'juntado ao projeto' }))
          await update($, atividade, anotar(trabalho.id, '🔀 mudanças juntadas ao projeto'))

          // O trabalho juntado ficou na pasta sem salvar: a junção termina com o
          // agente principal do projeto salvando e enviando ao main, logo em
          // seguida, na mesma vaga da pasta. Sem GitHub, ele só salva.
          const isComEnvio = juntados.length > 0
          const isSemRemoto = isComEnvio && !(await temRemoto(j.topo))
          const envio: Trabalho = {
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
            pasta: trabalho.pasta,
            nome: trabalho.nome,
            estado: 'na fila',
            passo: '',
            resumo: curto(`${isSemRemoto ? 'salvar' : 'enviar ao main'} o trabalho paralelo: ${trabalho.resumo}`, 80),
            isParalelo: false,
            nota: '',
            placa: isSemRemoto ? 'Salvar mudanças' : 'Enviar ao main',
          }
          const texto = parte
            ? pedidoDeEnvioAoMain(trabalho.resumo, juntados.map(c => `${parte}/${c}`), parte, isSemRemoto)
            : pedidoDeEnvioAoMain(trabalho.resumo, juntados, undefined, isSemRemoto)
          if (isComEnvio) await update($, trabalhos, lista => [...lista, { ...envio, pedido: curto(texto, 2000) }])
          // A ficha da junção sai e a do envio entra juntas (sem esperar nada no
          // meio): recarregar não perde o envio nem faz os dois. A junção do
          // próximo repositório da cópia montada vai na frente da fila, depois do envio.
          fichas.delete(trabalho.id)
          if (proxima) filas.set(trabalho.pasta, [proxima, ...(filas.get(trabalho.pasta) ?? [])])
          if (isComEnvio) {
            isFilaComOutro = true
            void rodar({ trabalho: envio, pedido: texto, isNovaConversa: false, isParalelo: false, isAtualizar: true })
          }
          await guardarAgentes()
          await repassar(
            `[Junção no projeto ${trabalho.nome}] As mudanças do agente paralelo (pedido "${trabalho.resumo}")${parte ? ` na parte ${parte}` : ''} foram juntadas ao projeto sem conflito.${
              !isComEnvio
                ? ''
                : isSemRemoto
                  ? ' Este projeto não está ligado ao GitHub: o Claude do projeto já começou a salvar essas mudanças, sem enviar. Não mande pedido de envio.'
                  : ' O Claude do projeto já começou a salvar e enviar esse trabalho ao main, como parte da junção (a resposta dele chega depois): não mande outro pedido igual.'
            } Avise o usuário em uma linha.`,
          )
          return
        }

        // Conflito: o agente principal do projeto junta à mão, com calma, e ele
        // mesmo termina a junção salvando e enviando ao main (sem GitHub, só
        // salvando). Antes, a central traz o GitHub para a pasta, se for seguro.
        const isSemRemoto = !(await temRemoto(j.topo))
        await update($, trabalhos, trocar(trabalho.id, { estado: 'pronto', nota: 'conflito: o agente principal vai juntar' }))
        const juntador: Trabalho = {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          pasta: trabalho.pasta,
          nome: trabalho.nome,
          estado: 'na fila',
          passo: '',
          resumo: `juntar o trabalho paralelo: ${trabalho.resumo}`,
          isParalelo: false,
          nota: '',
          placa: 'Juntar mudanças',
        }
        await update($, trabalhos, lista => [...lista, juntador])
        fichas.delete(trabalho.id)
        // O próximo repositório da cópia montada é juntado logo depois do agente principal.
        if (proxima) filas.set(trabalho.pasta, [proxima, ...(filas.get(trabalho.pasta) ?? [])])
        isFilaComOutro = true
        void rodar({
          trabalho: juntador,
          isNovaConversa: false,
          isParalelo: false,
          isAtualizar: true,
          pedido: pedidoDeJuntar(trabalho.resumo, j, parte, isSemRemoto),
        })
      } finally {
        if (fichas.get(trabalho.id) === ficha) fichas.delete(trabalho.id)
        if (cuidando.get(trabalho.id) === meu) cuidando.delete(trabalho.id)
        if (emAndamento.get(trabalho.pasta)?.id === trabalho.id) emAndamento.delete(trabalho.pasta)
        void guardarAgentes().catch(() => undefined)
        if (!isFilaComOutro) proximoDaFila(trabalho.pasta)
      }
    }

    // Um pedido que sai de `novos`: começa agora, entra na fila do projeto ou
    // (o paralelo, com a pasta ocupada) começa numa cópia separada.
    const despachar = (item: Pedido) => {
      const isOcupado = emAndamento.has(item.trabalho.pasta)
      // O paralelo que ficou esperando na fila do principal por falta de cópia
      // (o cartão dele continua dizendo paralelo) tenta a cópia de novo.
      const isParaleloNaFila = !item.isParalelo && item.trabalho.isParalelo && !item.juntar && !item.isRetomado && isOcupado
      if (item.juntar) {
        if (isOcupado) filas.set(item.trabalho.pasta, [...(filas.get(item.trabalho.pasta) ?? []), item])
        else void juntar(item)
      } else if (isParaleloNaFila) {
        void rodarParalelo({ ...item, isParalelo: true })
      } else if (item.isParalelo && (isOcupado || item.isRetomado)) {
        void rodarParalelo(item)
      } else if (isOcupado) {
        filas.set(item.trabalho.pasta, [...(filas.get(item.trabalho.pasta) ?? []), item])
      } else {
        void rodar(item)
      }
    }

    // Um pedido que já tinha saído da fila quando a central recarregou (ou o
    // editor fechou): a central continua de onde ele parou.
    const continuar = (ficha: Ficha) => {
      const { item } = ficha
      // O principal que rodava preso à central de antes parou junto com ela:
      // a varredura dos fantasmas marca, e a central conta numa mensagem só.
      if (ficha.fase === 'rodando' && ficha.isPreso && !item.isParalelo) return
      if (ficha.fase === 'juntando') void juntar(item, ficha)
      else if (ficha.fase === 'preparando' && !ficha.comeco) novos.unshift({ ...item, isRetomado: true })
      else if (item.isParalelo) void rodarParalelo(item, ficha)
      else void rodar(item, ficha)
    }

    // Os agentes guardados por uma sessão: a desta mesma (recarregou) ou a de
    // uma que já fechou. Os pedidos em andamento continuam; a fila volta inteira,
    // na mesma ordem, depois deles.
    const adotar = async (chave: string, guarda: GuardaDosAgentes) => {
      for (const ficha of guarda.fichas) {
        if (fichas.has(ficha.id) || cuidando.has(ficha.id)) continue
        deOutraSessao.delete(ficha.id)
        continuar(ficha)
      }
      const tirados: string[] = []
      for (const item of guarda.fila) {
        if (cuidando.has(item.trabalho.id) || estaNaFila(item.trabalho.id)) continue
        deOutraSessao.delete(item.trabalho.id)
        if (TIRADOS_DA_FILA.has(item.trabalho.id) && !item.juntar) {
          tirados.push(item.trabalho.id)
          continue
        }
        novos.push(item)
      }
      // A sala desta sessão passa a mostrar esses pedidos, se ainda não mostrava.
      const conhecidos = new Set((await read($, trabalhos)).map(t => t.id))
      const faltam = [...guarda.fichas.map(f => f.item.trabalho), ...guarda.fila.map(i => i.trabalho)].filter(t => !conhecidos.has(t.id))
      if (faltam.length > 0) await update($, trabalhos, lista => [...lista, ...faltam.filter(t => !lista.some(x => x.id === t.id))])
      if (tirados.length > 0) {
        await update($, trabalhos, lista =>
          lista.map(t => (tirados.includes(t.id) ? { ...t, estado: 'cancelado' as const, passo: '', nota: 'tirado da fila: repetia um pedido do agente principal' } : t)),
        )
      }
      if (chave !== minhaChave) await $.store.delete(chave).catch(() => undefined)
      await guardarAgentes()
    }

    // Procura os agentes guardados desta central: os desta sessão e os de
    // sessões que fecharam são adotados; os de outra janela ainda aberta ficam
    // com ela (e não viram fantasma aqui).
    // A chave desta sessão só é lida uma vez, ao iniciar: depois, ela é a que esta sessão escreve.
    let isMinhaLida = false
    const procurarGuardados = async () => {
      const chaves = (await $.store.keys().catch(() => [] as string[])).filter(c => ehChaveDosAgentes(c, raiz))
      const vivos = new Set<string>()
      const isPrimeira = !isMinhaLida
      isMinhaLida = true
      for (const chave of chaves) {
        if (chave === minhaChave && !isPrimeira) continue
        const guarda = await $.store.get(chave).catch(() => undefined)
        if (!ehGuarda(guarda)) continue
        if (chave !== minhaChave && Date.now() - guarda.vivoEm < SESSAO_PARADA) {
          for (const id of [...guarda.fichas.map(f => f.id), ...guarda.fila.map(i => i.trabalho.id)]) vivos.add(id)
          continue
        }
        await adotar(chave, guarda)
      }
      // Os da outra janela que saíram de lá (terminaram ou foram adotados por outra) deixam de ser dela.
      const sairam = [...deOutraSessao].filter(id => !vivos.has(id))
      deOutraSessao.clear()
      for (const id of vivos) deOutraSessao.add(id)
      return sairam
    }

    // Quem a sala mostra trabalhando (na fila, ou esperando para juntar) sem
    // ninguém cuidando dele é fantasma: o processo dele já não existe. Vira
    // perdido, com o porquê, e nunca fica congelado como se trabalhasse.
    const estaNaFila = (id: string) =>
      novos.some(n => n.trabalho.id === id) || [...filas.values()].some(fila => fila.some(n => n.trabalho.id === id))
    const ehFantasma = (t: Trabalho) =>
      (ehAtivo(t) || t.nota === 'esperando para juntar ao projeto') &&
      !cuidando.has(t.id) &&
      !estaNaFila(t.id) &&
      !deOutraSessao.has(t.id)
    const varrerFantasmas = async (nota: string, antes: string, ids?: ReadonlySet<string>) => {
      const perdidos: Trabalho[] = []
      await update($, trabalhos, lista => {
        perdidos.length = 0
        return lista.map(t => {
          if (!ehFantasma(t) || (ids && !ids.has(t.id))) return t
          perdidos.push(t)
          return perdidoNaSala(t, nota, antes)
        })
      })
      return perdidos
    }

    // Os pedidos que pararam quando a central recarregou: um aviso só, para a
    // central contar ao usuário e perguntar se manda de novo.
    const textoDosPerdidos = (lista: Trabalho[]) => {
      const nomes = [...new Set(lista.map(t => t.nome))]
      const umSo = lista.length === 1
      return [
        `[Falha no projeto ${nomes.join(', ')}] ${umSo ? 'Um pedido parou' : `${lista.length} pedidos pararam`} quando a central recarregou e não ${umSo ? 'vai terminar sozinho' : 'vão terminar sozinhos'}:`,
        ...lista.map(t => {
          const como =
            t.estado === 'na fila'
              ? ' (ainda não tinha começado)'
              : t.estado === 'pronto'
                ? ' (terminou, mas o trabalho dele não foi juntado ao projeto: ficou guardado à parte)'
                : ''
          return `- ${t.nome}${t.isParalelo ? ' (paralelo)' : ''}: "${t.resumo}"${como}`
        }),
        '',
        'Diga ao usuário o efeito prático, sem detalhe técnico, e pergunte se quer mandar de novo.',
      ].join('\n')
    }

    // O agente calado há tempo demais: o balão diz há quanto tempo, até ele dar notícia.
    const conferirSilencio = async () => {
      const agora = Date.now()
      for (const [id, desde] of noticias) {
        if (agora - desde < SILENCIO) continue
        const t = (await read($, trabalhos)).find(x => x.id === id)
        if (!t || t.estado !== 'trabalhando') continue
        if (!calados.has(id)) calados.set(id, t.passo && !t.passo.startsWith('⚠ sem notícia') ? t.passo : 'trabalhando')
        const passo = textoDoSilencio(desde, agora)
        if (t.passo !== passo) await update($, trabalhos, trocar(id, { passo }))
      }
    }

    // A chamada de voz. O ouvido é um programa que fica escutando o microfone e
    // manda cada fala transcrita; a resposta da central volta falada.
    const SCRIPT_DA_VOZ = `${$.plugin.root.replaceAll('\\', '/')}/scripts/voz.py`
    const ESTADO_DA_VOZ = `${local}/Temp/central-chamada.txt`
    const ambienteDaVoz = { PYTHONIOENCODING: 'utf-8' }

    const ligarOuvido = () => {
      void $.fs.write(ESTADO_DA_VOZ, 'ouvindo')
      const microfone = audioAtual.microfone
      const filho = $.process.spawn({
        argv: ['py', SCRIPT_DA_VOZ, 'ouvir', ESTADO_DA_VOZ, ...(microfone ? [microfone] : [])],
        env: ambienteDaVoz,
      })
      ouvido = { parar: () => void filho.return(undefined as never) }
      void (async () => {
        let pendente = ''
        let erros = ''
        try {
          for await (const pedaco of filho) {
            if (pedaco.stream === 'stderr') {
              erros = (erros + pedaco.text).slice(-1500)
              continue
            }
            pendente += pedaco.text
            let fim = pendente.indexOf('\n')
            while (fim >= 0) {
              const linha = pendente.slice(0, fim).trim()
              pendente = pendente.slice(fim + 1)
              fim = pendente.indexOf('\n')
              let msg: { tipo?: string; texto?: string }
              try {
                msg = JSON.parse(linha)
              } catch {
                continue
              }
              const agora = (await read($, chamada)).estado
              if (msg.tipo === 'carregando') await update($, chamada, (c): Chamada => ({ ...c, estado: 'carregando' }))
              if (msg.tipo === 'transcrevendo' && agora === 'ouvindo') {
                await update($, chamada, (c): Chamada => ({ ...c, estado: 'transcrevendo' }))
              }
              if (msg.tipo === 'ouvindo' && (agora === 'carregando' || agora === 'transcrevendo')) {
                await update($, chamada, (c): Chamada => ({ ...c, estado: 'ouvindo' }))
              }
              if (msg.tipo === 'fala' && msg.texto) {
                const fala = msg.texto
                await update($, chamada, (): Chamada => ({ estado: 'pensando', ouvido: fala }))
                try {
                  await $.session.append({
                    message: {
                      type: 'user',
                      content: [{ type: 'text', text: `${AVISO_GESTOR}\n${avisoDaChamada(await read($, projetoAtual))}` }],
                    },
                  })
                } catch {
                  // Sem o aviso a central ainda entende; o CLAUDE.md dela fala da chamada.
                }
                await $.prompt.submit({ text: `🎙 ${fala}`, asUser: true })
              }
            }
          }
        } catch (falha) {
          erros = `${erros}\n${String(falha)}`.slice(-1500)
        }
        ouvido = undefined
        if (isReligando) {
          // Trocou o microfone: o relógio liga o ouvido de novo, já com o novo.
          isReligando = false
        } else if (querChamada) {
          // O ouvido parou sem ninguém pedir: a chamada caiu.
          querChamada = false
          await update($, chamada, (c): Chamada => ({ ...c, estado: 'erro' }))
          $.ui.log(`chamada caiu: ${erros.trim()}`, { to: 'debug' })
        } else {
          await update($, chamada, (): Chamada => ({ estado: 'desligada', ouvido: '' }))
        }
      })()
    }

    // Fala um texto: a resposta da chamada ou um aviso de fim. Sem chamada, o
    // aviso sai do mesmo jeito, e o painel não finge que a chamada ligou.
    const falarAlto = async (texto: string, isAviso = false) => {
      isFalando = true
      try {
        const antes = (await read($, chamada)).estado
        await $.fs.write(ESTADO_DA_VOZ, 'falando').catch(() => undefined)
        if (ouvido) await update($, chamada, (c): Chamada => ({ ...c, estado: 'falando' }))
        try {
          const { voz, saida } = audioAtual
          await $.process.run(['py', SCRIPT_DA_VOZ, 'falar', voz, ...(saida ? [saida] : [])], {
            stdin: texto,
            env: ambienteDaVoz,
            timeoutMs: 600_000,
          })
        } catch {
          // Sem internet a voz não sai; a resposta continua na tela.
        }
        await $.fs.write(ESTADO_DA_VOZ, 'ouvindo').catch(() => undefined)
        // Depois de um aviso, a chamada volta ao que estava (a central pode estar pensando).
        const depois = isAviso && antes !== 'falando' && antes !== 'desligada' && antes !== 'erro' ? antes : 'ouvindo'
        if (ouvido) await update($, chamada, (c): Chamada => ({ ...c, estado: depois }))
      } finally {
        isFalando = false
      }
    }

    // Pede ao modelo mais barato até 3 próximos passos para a última resposta.
    const gerarPassos = async (pedido: string, resposta: string) => {
      const r = await $.model.complete({
        model: 'haiku',
        system: SISTEMA_PROXIMOS,
        prompt: `Pedido:\n${pedido.slice(0, 3000)}\n\nResposta:\n${resposta.slice(0, 6000)}`,
        effort: 'low',
        maxTokens: 300,
        timeoutMs: 20_000,
      })
      const passos = r.isAnswered ? lerPassos(r.text) : []
      await update($, proximos, () => passos)
    }

    const sugerir = async (texto: string) => {
      const atual = await $.session.model()
      const r = await $.model.complete(pedidoDeSugestao(texto))
      const nova = r.isAnswered ? lerSugestao(r.text, atual) : undefined
      if (nova) await update($, sugestao, () => nova)
    }

    // A plaquinha de um bonequinho: a IA mais barata resume o pedido em poucas
    // palavras. Se ela não responder, fica a plaquinha com o começo do pedido.
    const escreverPlaca = async (item: PedidoDePlaca) => {
      try {
        const r = await $.model.complete(pedidoDePlaca(item.texto))
        const placa = r.isAnswered ? lerPlaca(r.text) : undefined
        if (!placa) return
        if (item.tipo === 'trabalho') {
          await update($, trabalhos, trocar(item.id, { placa }))
        } else if (item.tipo === 'central') {
          if (item.vez === vezDaCentral) await update($, placaDaCentral, () => placa)
        } else {
          await update($, ajudantes, trocarAjudante(item.id, { placa }))
        }
      } catch {
        // A plaquinha é só para ver: um erro aqui não atrapalha nada.
      }
    }

    // Os alertas do GitHub. O que o computador tem de git, uma vez só; depois,
    // uma pasta de cada vez, em segundo plano. Pasta com agente trabalhando
    // fica para a próxima (a busca no GitHub não atrapalha o trabalho dele).
    let opcoesGit: OpcoesDoGit | undefined
    const descobrirGit = async () => {
      if (opcoesGit) return opcoesGit
      const versao = await $.process.run(['git', '--version'], { timeoutMs: 15_000 }).catch(() => undefined)
      if (!versao || versao.exitCode !== 0) return undefined
      const sshProprio = Boolean((await $.env.get('GIT_SSH_COMMAND')) || (await $.env.get('GIT_SSH')))
      opcoesGit = opcoesDoGit(versao.stdout, sshProprio, contaDoGitHub)
      return opcoesGit
    }
    const conferirGit = async (lista: Projeto[], isRodadaInteira: boolean) => {
      if (isConferindoGit) {
        for (const p of lista) paraConferirGit.add(p.pasta)
        return
      }
      isConferindoGit = true
      try {
        const opcoes = await descobrirGit()
        for (const p of lista) {
          const isOcupado = emAndamento.has(p.pasta) || [...emAndamento.values()].some(v => v.pasta === p.pasta)
          if (isOcupado) {
            paraConferirGit.add(p.pasta)
            continue
          }
          // Sem git no computador, ou conferência que falhou: o projeto fica sem alerta.
          const visto = opcoes ? await lerGit($, p.pasta, opcoes) : 'falhou'
          await update($, gitDosProjetos, tudo => {
            const novo = { ...tudo }
            if (typeof visto === 'string') delete novo[p.nome]
            else novo[p.nome] = visto
            return novo
          })
        }
        if (isRodadaInteira) {
          ultimaRodadaDoGit = Date.now()
          // Projeto que saiu da pasta sai dos alertas.
          const nomes = new Set(projetos.map(p => p.nome))
          await update($, gitDosProjetos, tudo => Object.fromEntries(Object.entries(tudo).filter(([nome]) => nomes.has(nome))))
        }
      } catch {
        // A conferência é só um aviso: um erro aqui não atrapalha nada.
      } finally {
        isConferindoGit = false
      }
    }
    // Traz o GitHub para a pasta de um pedido que vai começar, se for seguro, e
    // anota o que aconteceu nas últimas coisas do agente. Sem git, sem GitHub ou
    // com falha, o pedido segue normalmente.
    const trazerAntesDeComecar = async (trabalho: Trabalho): Promise<Atualizacao | undefined> => {
      try {
        const opcoes = await descobrirGit()
        if (!opcoes) return undefined
        await update($, trabalhos, trocar(trabalho.id, { estado: 'trabalhando', passo: 'trazendo o que há de novo no GitHub' }))
        const atualizacao = await trazerDoGitHub($, trabalho.pasta, opcoes)
        if (atualizacao.estado === 'trouxe') paraConferirGit.add(trabalho.pasta)
        const resumo = resumoDaAtualizacao(atualizacao)
        if (resumo) await update($, atividade, anotar(trabalho.id, `▸ GitHub: ${resumo}`))
        return atualizacao
      } catch {
        return undefined
      }
    }

    conferirTodoGit = () => {
      void conferirGit([...projetos], true)
    }

    await atualizarProjetos()
    const salvo = await $.store.get('modo')
    if (salvo === 'sugerir' || salvo === 'trocar') await update($, modo, () => salvo)
    const ajustesSalvos = (await $.store.get('ajustes')) as Partial<Ajustes> | undefined
    await update($, ajustes, a => ({ ...AJUSTES_DE_FABRICA, ...a, ...ajustesSalvos }))
    const audioSalvo = (await $.store.get('audio')) as Partial<Audio> | undefined
    if (audioSalvo) audioAtual = await update($, audio, a => ({ ...a, ...audioSalvo }))
    // O histórico de quanto os pedidos levaram, para a barra de progresso.
    try {
      const duracoesSalvas = lerDuracoes(await $.store.get(CHAVE_DAS_DURACOES))
      await update($, duracoes, () => duracoesSalvas)
    } catch {
      // Sem histórico, a barra só diz "trabalhando" até o próximo pedido terminar.
    }
    // Os aparelhos de som, para escolher na tela (leva um segundo, não segura o início).
    void $.process
      .run(['py', SCRIPT_DA_VOZ, 'aparelhos'], { env: ambienteDaVoz, timeoutMs: 30_000 })
      .then(async r => {
        const lista = JSON.parse(r.stdout.trim().split('\n').at(-1) ?? '{}') as { entradas?: string[]; saidas?: string[] }
        await update($, aparelhos, () => ({ entradas: lista.entradas ?? [], saidas: lista.saidas ?? [] }))
      })
      .catch(() => undefined)
    const escolhido = await $.store.get(`projetoAtual:${raiz}`)
    if (typeof escolhido === 'string' && projetos.some(p => p.nome === escolhido)) {
      await update($, projetoAtual, () => escolhido)
    }
    const { rateLimits } = await $.session.usage()
    await update($, uso, () => rateLimits)

    // A sala fica guardada entre sessões: ao recarregar ou reabrir o editor, os
    // agentes voltam com seus cartões até o usuário finalizar. (Um recarregar
    // só do mod mantém a sala.) Os assistentes também voltam, até o usuário
    // finalizar; o assistente que trabalhava quando o editor fechou parou junto.
    let salaGuardada = ''
    const isRecarga = (await read($, trabalhos)).length > 0 || (await read($, ajudantes)).length > 0
    if (!isRecarga) {
      const guardada = (await $.store.get(chaveDaSala(raiz))) as SalaGuardada | undefined
      const voltaram = Array.isArray(guardada?.trabalhos) ? guardada.trabalhos : []
      const ajudantesDeVolta = Array.isArray(guardada?.ajudantes) ? guardada.ajudantes.map(ajudanteRetomado) : []
      if (voltaram.length > 0 || ajudantesDeVolta.length > 0) {
        const ids = new Set([...voltaram.map(t => t.id), ...ajudantesDeVolta.map(a => a.id)])
        const falas = Object.fromEntries(Object.entries(guardada?.atividade ?? {}).filter(([id]) => ids.has(id)))
        await update($, trabalhos, () => voltaram)
        await update($, ajudantes, () => ajudantesDeVolta)
        await update($, atividade, () => falas)
      }
    }
    const guardarSala = async () => {
      const sala: SalaGuardada = {
        trabalhos: await read($, trabalhos),
        atividade: await read($, atividade),
        ajudantes: await read($, ajudantes),
      }
      const texto = JSON.stringify(sala)
      if (texto === salaGuardada) return
      salaGuardada = texto
      await $.store.set(chaveDaSala(raiz), sala)
    }

    // Os agentes que já trabalhavam quando a central recarregou (ou quando o
    // editor fechou, se seguiram vivos): a central volta a acompanhar cada um
    // de onde parou, e a fila volta inteira. Quem a sala ainda mostra
    // trabalhando sem ninguém mais cuidar dele parou de verdade: vira perdido,
    // e, depois de recarregar, a central conta ao usuário.
    await procurarGuardados()
    const porque = isRecarga ? PORQUE.recarga : PORQUE.editor
    const perdidosAoIniciar = await varrerFantasmas(porque.nota, porque.antes)
    if (isRecarga && perdidosAoIniciar.length > 0) void repassar(textoDosPerdidos(perdidosAoIniciar)).catch(() => undefined)

    // A conferência dos fantasmas, no relógio: um agente que fica sem dono duas
    // vezes seguidas (5 segundos entre elas) vira perdido.
    const conferirFantasmas = async () => {
      const agora = new Set((await read($, trabalhos)).filter(ehFantasma).map(t => t.id))
      const confirmados = new Set([...agora].filter(id => suspeitos.has(id)))
      suspeitos = new Set([...agora].filter(id => !confirmados.has(id)))
      if (confirmados.size > 0) await varrerFantasmas(PORQUE.semDono.nota, PORQUE.semDono.antes, confirmados)
    }

    // Os de outra janela desta central que fechou passam para esta; os que
    // terminaram lá ficam com o fim que ela guardou na sala.
    const conferirOutrasSessoes = async () => {
      const sairam = await procurarGuardados()
      if (sairam.length === 0) return
      const guardada = (await $.store.get(chaveDaSala(raiz))) as SalaGuardada | undefined
      const porId = new Map((guardada?.trabalhos ?? []).map(t => [t.id, t]))
      await update($, trabalhos, lista =>
        lista.map(t => {
          const la = porId.get(t.id)
          return sairam.includes(t.id) && ehAtivo(t) && la && !ehAtivo(la) ? la : t
        }),
      )
    }

    // O relógio da central: começa os pedidos novos, faz a sugestão de modelo
    // e, a cada 5 segundos, relê a pasta para pegar projeto novo.
    let tique = 0
    $.clock.every(1000, () => {
      tique += 1
      // Guarda a sala quando ela muda (agente novo, resposta, finalizar).
      void guardarSala().catch(() => undefined)
      while (novos.length > 0) {
        const item = novos.shift()
        if (item) despachar(item)
      }
      // As fichas e a fila desta sessão, e o sinal de vida dela.
      void guardarAgentes().catch(() => undefined)
      // Fantasmas, agentes calados e os de outra janela que fechou.
      if (tique % 5 === 0) void conferirFantasmas().catch(() => undefined)
      if (tique % 15 === 0) void conferirSilencio().catch(() => undefined)
      if (tique % 10 === 0 && deOutraSessao.size > 0) void conferirOutrasSessoes().catch(() => undefined)
      if (paraSugerir !== undefined) {
        const texto = paraSugerir
        paraSugerir = undefined
        void sugerir(texto)
      }
      if (tique % 5 === 0) void atualizarProjetos()
      // Os assistentes: a sala confere a lista de agentes do motor a cada 3 segundos.
      if (tique % 3 === 0) void conferirAjudantes($)
      // O GitHub: logo depois de abrir (sem atrasar o começo) e a cada 7 minutos;
      // fora disso, a pasta em que um agente acabou de trabalhar.
      if (tique === 15 || tique % 420 === 0) conferirTodoGit()
      else if (paraConferirGit.size > 0 && !isConferindoGit) {
        const pastas = new Set(paraConferirGit)
        paraConferirGit.clear()
        void conferirGit(
          projetos.filter(p => pastas.has(p.pasta)),
          false,
        )
      }
      // O contador da memória curta anda na tela a cada 20 segundos.
      if (tique % 20 === 0) void update($, relogio, () => tique)
      const passosPendentes = paraSugerirPassos.pop()
      paraSugerirPassos.length = 0
      if (passosPendentes) void gerarPassos(passosPendentes.pedido, passosPendentes.resposta)
      // As plaquinhas da sala: cada pedido novo ganha o resumo em poucas palavras.
      while (paraPlaca.length > 0) {
        const item = paraPlaca.shift()
        if (item) void escreverPlaca(item)
      }

      // A chamada: liga ou desliga o ouvido. Fala uma coisa de cada vez: primeiro
      // os avisos de fim (com ou sem chamada), depois as respostas da chamada.
      if (querChamada && !ouvido) ligarOuvido()
      if (!querChamada && ouvido) ouvido.parar()
      if (!querChamada) paraFalar.length = 0
      if (!isFalando) {
        const aviso = paraAvisar.shift()
        const proximaFala = aviso ?? (ouvido ? paraFalar.shift() : undefined)
        if (proximaFala) void falarAlto(proximaFala, aviso !== undefined)
      }
    })

    await $.tool.register({
      name: 'enviar_para_projeto',
      description:
        'Entrega um pedido ao Claude de um projeto, que roda na pasta do projeto com o CLAUDE.md, as instruções e a memória dele. Use para QUALQUER pedido que mexa num projeto; não edite arquivos de projeto daqui. Volta na hora; a resposta do projeto chega depois como uma mensagem "[Resposta do projeto ...]". Cada projeto continua a mesma conversa entre pedidos. Se o projeto já estiver ocupado, o pedido espera na fila, a não ser que vá com `em_paralelo`. Sem `projeto`, vai para o projeto escolhido no painel.',
      inputSchema: {
        type: 'object',
        properties: {
          projeto: { type: 'string', description: 'Nome da pasta do projeto (ex.: hub-criativos) ou o caminho inteiro. Deixe vazio para usar o projeto escolhido no painel.' },
          pedido: { type: 'string', description: 'O pedido completo, com o contexto que o Claude do projeto precisa. Ele não vê esta conversa.' },
          em_paralelo: { type: 'boolean', description: 'true para, se o projeto estiver ocupado, rodar outro agente ao mesmo tempo numa cópia separada do projeto; as mudanças dele são juntadas ao projeto no fim. Use quando o pedido não depende do que já está em andamento. O agente paralelo começa sem a conversa anterior do projeto.' },
          modelo: { type: 'string', enum: ['haiku', 'sonnet', 'opus', 'fable'], description: 'Só quando o usuário pedir um modelo. Sem isso, usa o padrão do projeto.' },
          nova_conversa: { type: 'boolean', description: 'true para começar uma conversa nova no projeto em vez de continuar a anterior.' },
        },
        required: ['pedido'],
      },
      isDeferred: false,
    })
    await $.tool.register({
      name: 'selecionar_projeto',
      description:
        'Escolhe o projeto em que o usuário vai trabalhar agora, o mesmo que clicar nele no painel. Depois disso, pedidos sem projeto citado vão para ele. Projeto vazio tira a escolha.',
      inputSchema: {
        type: 'object',
        properties: { projeto: { type: 'string', description: 'Nome da pasta do projeto, ou vazio para tirar a escolha.' } },
        required: ['projeto'],
      },
      isDeferred: false,
    })
    await $.tool.register({
      name: 'listar_projetos',
      description:
        'Lista os projetos do usuário (nome e pasta), diz quais estão trabalhando agora e avisa, por projeto, quando o GitHub tem mudanças do time que ainda não estão neste computador ou quando há mudanças só neste computador. Consulte antes de mandar pedido a um projeto, para avisar o usuário.',
      isDeferred: false,
    })
    await $.tool.register({
      name: 'andamento_dos_projetos',
      description:
        'Diz o que cada agente está fazendo agora (os dos projetos e os assistentes da central), com as últimas coisas que ele fez e escreveu. Um agente "perdido" parou sem terminar (a nota diz por quê) e não volta sozinho. Com `projeto`, mostra só os agentes daquele projeto; com "assistentes", só os assistentes.',
      inputSchema: {
        type: 'object',
        properties: {
          projeto: { type: 'string', description: 'Nome da pasta do projeto, ou "assistentes". Vazio para todos.' },
        },
      },
      isDeferred: false,
    })
    await $.tool.register({
      name: 'cancelar_pedido',
      description: 'Para todos os agentes de um projeto, inclusive os paralelos, e esvazia a fila dele.',
      inputSchema: {
        type: 'object',
        properties: { projeto: { type: 'string', description: 'Nome da pasta do projeto ou o caminho inteiro.' } },
        required: ['projeto'],
      },
      isDeferred: false,
    })
    await $.tool.register({
      name: 'finalizar_agentes',
      description:
        'Tira da sala os agentes que já terminaram (os dos projetos e os assistentes da central), quando o usuário disser que já viu ou finalizou. Com `projeto`, só os daquele projeto; com "assistentes", só os assistentes. Não mexe em quem ainda trabalha nem em quem espera para juntar as mudanças.',
      inputSchema: {
        type: 'object',
        properties: {
          projeto: { type: 'string', description: 'Nome da pasta do projeto, ou "assistentes". Vazio para todos os que terminaram.' },
        },
      },
      isDeferred: false,
    })
    await $.tool.register({
      name: 'chamada',
      description:
        'Liga ou desliga a chamada de voz: com ela ligada, a central ouve o usuário pelo microfone e responde falando. Use quando ele pedir para ligar ou desligar a chamada.',
      inputSchema: {
        type: 'object',
        properties: { ligar: { type: 'boolean', description: 'true liga, false desliga.' } },
        required: ['ligar'],
      },
      isDeferred: false,
    })
    await $.tool.register({
      name: 'configurar_audio',
      description:
        'Mostra e troca o áudio da chamada de voz: o microfone, a saída de som e a voz. Chamada sem nada, só mostra o que está valendo e os aparelhos disponíveis. Use quando o usuário pedir para trocar microfone, fone, caixa de som ou voz.',
      inputSchema: {
        type: 'object',
        properties: {
          microfone: { type: 'string', description: 'Nome do microfone, como aparece na lista, ou "padrão".' },
          saida: { type: 'string', description: 'Nome da saída de som, como aparece na lista, ou "padrão".' },
          voz: { type: 'string', enum: VOZES.map(v => v.value), description: 'A voz que responde.' },
        },
      },
      isDeferred: false,
    })
    await $.command.register({
      name: 'chamada',
      description: 'Liga ou desliga a chamada de voz com a central',
    })
    await $.command.register({
      name: 'melhorar',
      description: 'Reescreve o pedido que está na caixa (ou o que vier depois do comando) para sair melhor',
      argumentHint: '[pedido]',
    })
    await $.command.register({
      name: 'respostas-simples',
      description: 'Liga ou desliga as respostas em linguagem simples',
    })
    await $.command.register({
      name: 'proximos-passos',
      description: 'Liga ou desliga as sugestões de próximos passos depois de cada resposta',
    })
    await $.command.register({
      name: 'modo-zen',
      description: 'Liga ou desliga o modo zen: esconde as linhas de ferramenta e mostra só o andamento',
    })
    await $.command.register({
      name: 'aviso-de-voz',
      description: 'Liga ou desliga o aviso falado quando o agente de um projeto termina',
    })
    await $.command.register({
      name: 'central',
      description: 'Abre o painel da central: agentes, uso do plano e configuração',
    })
    await $.command.register({
      name: 'alternar-modelo',
      description: 'Alterna entre só sugerir o modelo e trocar o modelo sozinho a cada pedido',
    })
    // No terminal largo o painel já abre ao lado da conversa.
    void $.ui.open({ id: PAINEL, title: 'Central', columns: LARGURA_DO_PAINEL })
    isPronta = true
    return iniciado
  })

  on('command.run', { command: 'central' }, async $ => {
    // Abrir o painel também confere o GitHub, se a última conferência já tem uns minutos.
    if (isPronta && !isConferindoGit && Date.now() - ultimaRodadaDoGit > 2 * 60_000) conferirTodoGit()
    const aberto = await $.ui.open({ id: PAINEL, title: 'Central', columns: LARGURA_DO_PAINEL })
    return { text: aberto.isPlaced ? 'Painel da central aberto.' : 'Esta tela não mostra painéis. Use a central pelo terminal.' }
  })

  // Recarregar os mods não para os agentes soltos: a central volta a acompanhá-los.
  // Mas o agente preso à central (sem Python) para junto com ela, e quem está
  // no meio de um passo com o GitHub fica com o passo pela metade. Aí a central
  // avisa antes, e só recarrega se o usuário mandar de novo em até 1 minuto.
  on('command.run', { command: 'reload-plugins' }, async ($, e, next) => {
    if (ehFilho) return next(e)
    const lista = [...fichas.values()]
    const presos = lista.filter(f => f.isPreso && f.fase === 'rodando')
    const noMeio = lista.filter(f => f.fase !== 'rodando')
    const agora = Date.now()
    if (presos.length + noMeio.length > 0 && agora - avisoDeRecarga > 60_000) {
      avisoDeRecarga = agora
      const nomes = (fs: Ficha[]) => [...new Set(fs.map(f => f.item.trabalho.nome))].join(', ')
      return {
        text: [
          '⚠ Agora não é uma boa hora para recarregar a central.',
          presos.length === 1 ? `Um agente roda preso a ela e pararia sem terminar (${nomes(presos)}).` : '',
          presos.length > 1 ? `${presos.length} agentes rodam presos a ela e parariam sem terminar (${nomes(presos)}).` : '',
          noMeio.length > 0 ? `${noMeio.length === 1 ? 'Um pedido está' : `${noMeio.length} pedidos estão`} no meio de um passo com o GitHub (${nomes(noMeio)}); leva poucos segundos.` : '',
          'Espere terminar, ou mande /reload-plugins de novo em até 1 minuto para recarregar mesmo assim.',
        ]
          .filter(Boolean)
          .join(' '),
      }
    }
    avisoDeRecarga = 0
    const soltos = lista.filter(f => f.processo && f.fase === 'rodando').length
    if (soltos > 0) {
      $.ui.toast(
        `${soltos === 1 ? 'Um agente segue' : `${soltos} agentes seguem`} trabalhando; a central volta a ${soltos === 1 ? 'acompanhá-lo' : 'acompanhá-los'} depois de recarregar.`,
      )
    }
    return next(e)
  }).catch(($, e, next) => next(e))

  on('command.run', { command: 'alternar-modelo' }, async $ => {
    const novo: Modo = (await read($, modo)) === 'trocar' ? 'sugerir' : 'trocar'
    await update($, modo, () => novo)
    await $.store.set('modo', novo)
    return {
      text:
        novo === 'trocar'
          ? 'Agora a central troca o modelo sozinha a cada pedido.'
          : 'Agora a central só sugere o modelo. Quem troca é você.',
    }
  })

  on('command.run', { command: 'chamada' }, async $ => {
    querChamada = !querChamada
    await update($, chamada, (c): Chamada => ({ ...c, estado: querChamada ? 'carregando' : 'desligada' }))
    return { text: querChamada ? 'Chamada ligando. Pode falar quando aparecer "ouvindo".' : 'Chamada desligada.' }
  })

  on('tool.call', { tool: 'mcp__central__chamada' }, async ($, e) => {
    const isLigar = (e as unknown as { ligar?: boolean }).ligar === true
    querChamada = isLigar
    await update($, chamada, (c): Chamada => ({ ...c, estado: isLigar ? (ouvido ? c.estado : 'carregando') : 'desligada' }))
    return {
      result: isLigar
        ? 'Chamada ligada. A central vai ouvir pelo microfone e responder falando.'
        : 'Chamada desligada.',
    }
  })

  on('tool.call', { tool: 'mcp__central__configurar_audio' }, async ($, e) => {
    const pedido = e as unknown as { microfone?: string; saida?: string; voz?: string }
    const disponivel = await read($, aparelhos)
    const escolher = (nome: string | undefined, nomes: string[]) => {
      if (nome === undefined) return undefined
      if (normalizar(nome) === 'padrao' || !nome.trim()) return null
      return nomes.find(n => n === nome) ?? nomes.find(n => normalizar(n).includes(normalizar(nome))) ?? false
    }
    const microfone = escolher(pedido.microfone, disponivel.entradas)
    const saida = escolher(pedido.saida, disponivel.saidas)
    if (microfone === false || saida === false) {
      return {
        deny: `Não achei esse aparelho. Microfones: ${disponivel.entradas.join('; ') || 'nenhum'}. Saídas: ${disponivel.saidas.join('; ') || 'nenhuma'}.`,
      }
    }
    const novo = await update($, audio, a => ({
      microfone: microfone === undefined ? a.microfone : microfone,
      saida: saida === undefined ? a.saida : saida,
      voz: pedido.voz ?? a.voz,
    }))
    await $.store.set('audio', novo)
    aplicarAudio(novo)
    const vozNome = VOZES.find(v => v.value === novo.voz)?.label ?? novo.voz
    return {
      result: [
        `Microfone: ${novo.microfone ?? PADRAO}. Saída: ${novo.saida ?? PADRAO}. Voz: ${vozNome}.`,
        `Microfones disponíveis: ${disponivel.entradas.join('; ') || 'nenhum'}.`,
        `Saídas disponíveis: ${disponivel.saidas.join('; ') || 'nenhuma'}.`,
      ].join('\n'),
    }
  })

  // No fim de cada resposta da central: zera o contador da memória curta,
  // pede os próximos passos e, na chamada, põe a resposta na fila de falar.
  on('turn.complete', async ($, e, next) => {
    const fim = await next(e)
    if (ehFilho) return fim
    if (e.agentId !== undefined) {
      // O turno de um agente acabou: se é um assistente, a mesa dele fica com o
      // resultado até o usuário finalizar. Todo hook ouve o fim de um agente,
      // inclusive o de um que foi interrompido ou deu erro.
      try {
        const estado = estadoDoFim(e.reason)
        guardarFim(e.agentId, { estado, resposta: e.answer, em: Date.now() })
        await terminarAjudante($, e.agentId, estado, e.answer)
      } catch {
        // A sala é só para ver: um erro aqui nunca atrapalha o agente.
      }
      return fim
    }

    const isAssinatura = (await read($, uso)).length > 0
    const agora = await $.clock.now()
    await update($, memoria, () => agora + (isAssinatura ? UMA_HORA : CINCO_MINUTOS))
    await update($, passoDaCentral, () => '')

    const temTela = (await $.session.surfaces()).length > 0
    if ((await read($, ajustes)).proximos && temTela && fim.text) {
      paraSugerirPassos.push({ pedido: ultimoPedido, resposta: fim.text })
    }

    if (!querChamada) return fim
    const fala = paraFala(fim.text ?? '')
    if (fala) paraFalar.push(fala)
    else if ((await read($, chamada)).estado === 'pensando') await update($, chamada, (c): Chamada => ({ ...c, estado: 'ouvindo' }))
    return fim
  })

  // Liga ou desliga um dos botões da central pelo comando.
  on('command.run', { command: 'respostas-simples' }, async $ => {
    const novos = await update($, ajustes, a => ({ ...a, simples: !a.simples }))
    await $.store.set('ajustes', novos)
    return { text: `${NOME_DO_AJUSTE.simples}: ${novos.simples ? 'ligado' : 'desligado'}.` }
  })

  on('command.run', { command: 'proximos-passos' }, async $ => {
    const novos = await update($, ajustes, a => ({ ...a, proximos: !a.proximos }))
    await $.store.set('ajustes', novos)
    if (!novos.proximos) await update($, proximos, () => [])
    return { text: `${NOME_DO_AJUSTE.proximos}: ${novos.proximos ? 'ligado' : 'desligado'}.` }
  })

  on('command.run', { command: 'modo-zen' }, async $ => {
    const novos = await update($, ajustes, a => ({ ...a, zen: !a.zen }))
    await $.store.set('ajustes', novos)
    return { text: `${NOME_DO_AJUSTE.zen}: ${novos.zen ? 'ligado' : 'desligado'}.` }
  })

  on('command.run', { command: 'aviso-de-voz' }, async $ => {
    const novos = await update($, ajustes, a => ({ ...a, avisoDeVoz: !a.avisoDeVoz }))
    await $.store.set('ajustes', novos)
    return { text: `${NOME_DO_AJUSTE.avisoDeVoz}: ${novos.avisoDeVoz ? 'ligado' : 'desligado'}.` }
  })

  // O melhorador de pedido pelo comando: usa o texto depois do comando, ou o da caixa.
  on('command.run', { command: 'melhorar' }, async ($, e) => {
    const rascunho = e.args.trim() || (await $.prompt.read()).text.trim()
    if (!rascunho) return { text: 'Escreva o pedido depois do comando, ou na caixa, e rode /melhorar de novo.' }
    const atual = await read($, projetoAtual)
    const instrucoes =
      atual && (await $.fs.exists(`${raiz}/${atual}/CLAUDE.md`))
        ? String(await $.fs.read(`${raiz}/${atual}/CLAUDE.md`)).slice(0, 4000)
        : ''
    const r = await $.model.complete(pedidoDeMelhora(rascunho, atual, instrucoes))
    if (!r.isAnswered) return { text: 'Não deu para melhorar o pedido agora. Tente de novo.' }
    const preenchido = await $.prompt.fill({ text: r.text.trim(), mode: 'replace' })
    return {
      text: preenchido.isFilled
        ? 'Pedido melhorado e colocado na caixa. Revise e envie.'
        : `Pedido melhorado (copie e envie):\n\n${r.text.trim()}`,
    }
  })

  // Quando a central começa a trabalhar num pedido, o balão dela deixa de dizer
  // "tudo tranquilo" já neste instante, antes mesmo da primeira ferramenta.
  // E marca o modelo de cada turno: o escolhido para o pedido, ou o Sonnet para
  // repassar a resposta de um projeto. Só vale na troca automática.
  on('turn.start', async ($, e, next) => {
    if (ehFilho) return next(e)
    if (e.agentId !== undefined) {
      try {
        const naSala = (await read($, ajudantes)).find(a => a.id === e.agentId)
        if (naSala) {
          // Um assistente que já estava na sala volta a trabalhar (uma mensagem o acordou).
          if (naSala.estado !== 'trabalhando') await entrarAjudante($, naSala.id, naSala.resumo, '')
        } else {
          // Um agente que a central ainda não viu abrir: a lista do motor diz se
          // ele é um assistente dela (sem esperar a conferência do relógio).
          await conferirAjudantes($)
        }
      } catch {
        // A sala é só para ver: um erro aqui nunca atrapalha o agente.
      }
      return next(e)
    }
    await update($, passoDaCentral, () => 'pensando')
    const isTrocando = (await read($, modo)) === 'trocar'
    turno = { id: e.turnId, modelo: ehRepasse(e.text) ? (isTrocando ? MODELO_ID.sonnet : undefined) : modeloPedido }
    modeloPedido = undefined
    return next(e)
  })

  on('turn.step', async function* ($, e, next) {
    if (ehFilho || e.agentId !== undefined || !turno?.modelo || turno.id !== e.turnId) return yield* next(e)
    return yield* next({ ...e, model: turno.modelo })
  })

  // Os assistentes: cada agente de apoio que a central chama (aberto pela
  // conversa principal, não por outro agente) ganha uma mesa na área dos
  // assistentes. Só observa: o pedido de abrir o agente segue como veio.
  on('agent.spawn', async ($, e, next) => {
    const inicio = Date.now()
    const aberto = await next(e)
    try {
      const id = aberto.agentId
      if (ehFilho || !id || e.parentAgentId !== undefined || e.workflow !== undefined) return aberto
      await entrarAjudante($, id, e.description ?? '', e.prompt ?? '')
      // O fim dele pode ter chegado enquanto ele abria.
      const fim = fins.get(id)
      if (fim && fim.em >= inicio) await terminarAjudante($, id, fim.estado, fim.resposta)
    } catch {
      // A sala é só para ver: um erro aqui nunca atrapalha o agente.
    }
    return aberto
  }).catch(($, e, next) => next(e))

  // O que um assistente escreve vira as últimas coisas que ele fez, como nos
  // agentes dos projetos. Só lê: a linha da conversa segue como veio.
  on('session.append', { door: 'response' }, async ($, e, next) => {
    const guardado = await next(e)
    if (ehFilho || e.agentId === undefined) return guardado
    try {
      const id = e.agentId
      if (!(await read($, ajudantes)).some(a => a.id === id && a.estado === 'trabalhando')) return guardado
      const texto = e.message.content
        .map(bloco => {
          const texto = (bloco as { text?: unknown }).text
          return bloco.type === 'text' && typeof texto === 'string' ? texto : ''
        })
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim()
      if (texto) {
        await update($, ajudantes, trocarAjudante(id, { passo: 'escrevendo' }))
        await update($, atividade, anotar(id, `💬 ${curto(limparTexto(texto), 280)}`))
      }
    } catch {
      // A sala é só para ver: um erro aqui nunca atrapalha o agente.
    }
    return guardado
  }).catch(($, e, next) => next(e))

  on('tool.call', { tool: 'mcp__central__enviar_para_projeto' }, async ($, e) => {
    // A pasta direta é só do cartão: a ferramenta escolhe o projeto pelo nome ou caminho.
    const r = await entregarPedido($, expedicao, { ...(e as unknown as Entrega), pasta: undefined })
    return 'deny' in r ? { deny: r.deny } : { result: r.result }
  })

  on('tool.call', { tool: 'mcp__central__selecionar_projeto' }, async ($, e) => {
    const nome = String((e as unknown as { projeto?: string }).projeto ?? '').trim()
    if (!nome) {
      await update($, projetoAtual, () => null)
      await $.store.delete(`projetoAtual:${raiz}`)
      return { result: 'Nenhum projeto escolhido agora.' }
    }
    const achado = acharPorNome(projetos, nome)
    if ('erro' in achado) return { deny: achado.erro }
    await update($, projetoAtual, () => achado.nome)
    await $.store.set(`projetoAtual:${raiz}`, achado.nome)
    return { result: `Projeto escolhido: ${achado.nome}. Pedidos sem projeto citado vão para ele.` }
  })

  on('tool.call', { tool: 'mcp__central__listar_projetos' }, async $ => {
    const sessoes = ((await $.store.get('sessoes')) ?? {}) as Record<string, string>
    const ativos = (await read($, trabalhos)).filter(ehAtivo)
    const noGit = await read($, gitDosProjetos)
    const linhas = projetos.map(p => {
      const agentes = ativos.filter(t => t.pasta === p.pasta).length
      const marcas = [
        agentes > 0 ? `${agentes} ${agentes > 1 ? 'agentes trabalhando' : 'agente trabalhando'}` : '',
        sessoes[p.pasta] ? 'já tem conversa' : '',
        linhaDoGitParaCentral(noGit[p.nome]),
      ].filter(Boolean)
      return `- ${p.nome}: ${p.pasta}${marcas.length ? ` (${marcas.join('; ')})` : ''}`
    })
    if (linhas.length === 0) return { result: 'Nenhum projeto encontrado.' }
    // Quando o GitHub foi conferido: projeto sem aviso está em dia (ou não é ligado ao GitHub).
    const quando = ultimaRodadaDoGit
      ? `GitHub conferido há ${Math.max(0, Math.round((Date.now() - ultimaRodadaDoGit) / 60_000))} min; projeto sem aviso de GitHub está em dia ou não é ligado a ele.`
      : 'O GitHub ainda não foi conferido nesta sessão.'
    return { result: `${linhas.join('\n')}\n\n${quando}` }
  })

  on('tool.call', { tool: 'mcp__central__andamento_dos_projetos' }, async ($, e) => {
    const filtro = String((e as unknown as { projeto?: string }).projeto ?? '').trim()
    const isSoAssistentes = filtro !== '' && normalizar(filtro).startsWith('assistente')
    const tudo = await read($, atividade)
    const noGit = await read($, gitDosProjetos)
    const lista = isSoAssistentes
      ? []
      : (await read($, trabalhos)).filter(t => !filtro || normalizar(t.nome).includes(normalizar(filtro)))
    const assistentes = !filtro || isSoAssistentes ? await read($, ajudantes) : []
    if (lista.length === 0 && assistentes.length === 0) return { result: 'Nenhum agente na sala agora.' }
    // O aviso do GitHub vai uma vez por projeto, depois do último agente dele.
    const ultimoDoProjeto = new Map(lista.map(t => [t.nome, t.id]))
    return {
      result: [
        ...lista.map(t => {
          // O passo de agora diz também quando o agente está calado há muito tempo.
          const agora = t.estado === 'trabalhando' && t.passo ? ` (agora: ${t.passo})` : ''
          const perdido = t.estado === 'perdido' ? ' (parou sem terminar e não volta sozinho)' : ''
          const titulo = `- ${t.nome} (${t.isParalelo ? 'agente paralelo' : 'agente principal'}): ${t.estado}${agora}${perdido}${t.nota ? `, ${t.nota}` : ''}. Pedido: "${t.resumo}"`
          const feito = (tudo[t.id] ?? []).slice(-6).map(l => `    ${l}`)
          const doGit = ultimoDoProjeto.get(t.nome) === t.id ? linhaDoGitParaCentral(noGit[t.nome]) : ''
          return [titulo, ...feito, ...(doGit ? [`    ${doGit}`] : [])].join('\n')
        }),
        ...andamentoDosAjudantes(assistentes, tudo),
      ].join('\n'),
    }
  })

  on('tool.call', { tool: 'mcp__central__cancelar_pedido' }, async ($, e) => {
    const entrada = e as unknown as { projeto?: string }
    const achado = acharPorNome(projetos, entrada.projeto ?? '')
    if ('erro' in achado) return { deny: achado.erro }
    const tirados = [
      ...(filas.get(achado.pasta) ?? []).filter(item => !item.juntar),
      ...novos.filter(n => n.trabalho.pasta === achado.pasta),
    ]
    // As junções ficam na fila: o trabalho já feito por um agente paralelo não se perde.
    filas.set(achado.pasta, (filas.get(achado.pasta) ?? []).filter(item => item.juntar))
    for (let i = novos.length - 1; i >= 0; i--) if (novos[i]?.trabalho.pasta === achado.pasta) novos.splice(i, 1)
    for (const item of tirados) await update($, trabalhos, trocar(item.trabalho.id, { estado: 'cancelado' }))
    const rodando = [...emAndamento.values()].filter(v => v.pasta === achado.pasta)
    for (const v of rodando) v.parar()
    if (rodando.length === 0 && tirados.length === 0) return { result: `O projeto ${achado.nome} não tinha nada em andamento.` }
    return {
      result: `Parei ${rodando.length} ${rodando.length === 1 ? 'agente' : 'agentes'} do projeto ${achado.nome}${tirados.length ? ` e tirei ${tirados.length} da fila` : ''}.`,
    }
  })

  on('tool.call', { tool: 'mcp__central__finalizar_agentes' }, async ($, e) => {
    const filtro = String((e as unknown as { projeto?: string }).projeto ?? '').trim()
    const isSoAssistentes = filtro !== '' && normalizar(filtro).startsWith('assistente')
    const saem = isSoAssistentes
      ? []
      : (await read($, trabalhos)).filter(
          t =>
            !ehAtivo(t) &&
            t.nota !== 'esperando para juntar ao projeto' &&
            (!filtro || normalizar(t.nome).includes(normalizar(filtro))),
        )
    const assistentesQueSaem =
      !filtro || isSoAssistentes ? (await read($, ajudantes)).filter(a => a.estado !== 'trabalhando') : []
    if (saem.length === 0 && assistentesQueSaem.length === 0) return { result: 'Nenhum agente terminado para tirar da sala.' }
    const ids = [...saem.map(t => t.id), ...assistentesQueSaem.map(a => a.id)]
    await update($, trabalhos, atuais => atuais.filter(t => !ids.includes(t.id)))
    await update($, ajudantes, atuais => atuais.filter(a => !ids.includes(a.id)))
    await update($, atividade, tudo => Object.fromEntries(Object.entries(tudo).filter(([id]) => !ids.includes(id))))
    const nomes = [
      ...saem.map(t => t.nome + (t.isParalelo ? ' (paralelo)' : '')),
      ...(assistentesQueSaem.length > 0
        ? [`${assistentesQueSaem.length} ${assistentesQueSaem.length === 1 ? 'assistente' : 'assistentes'}`]
        : []),
    ]
    return { result: `Tirei da sala: ${nomes.join(', ')}.` }
  })

  // Toda ferramenta que a central usa passa aqui: vira o passo que o balão da
  // Central (e, no modo zen, a faixa) mostra; e mudança em arquivo de projeto
  // vai pelo Claude do projeto.
  on('tool.call', async ($, e, next) => {
    if (ehFilho) return next(e)
    if (e.agentId === undefined) {
      await update($, passoDaCentral, () => descreverPasso(e.tool, e as unknown as Record<string, unknown>))
    } else {
      // O passo de um assistente vira o balão da mesa dele e as últimas coisas que fez.
      try {
        const id = e.agentId
        if ((await read($, ajudantes)).some(a => a.id === id && a.estado === 'trabalhando')) {
          const passo = descreverPasso(e.tool, e as unknown as Record<string, unknown>)
          await update($, ajudantes, trocarAjudante(id, { passo }))
          await update($, atividade, anotar(id, `▸ ${passo}`))
        }
      } catch {
        // A sala é só para ver: um erro aqui nunca atrapalha o agente.
      }
    }
    if (!['Edit', 'Write', 'MultiEdit', 'NotebookEdit'].includes(e.tool)) return next(e)
    const entrada = e as unknown as { file_path?: string; notebook_path?: string }
    if (ehDentroDosProjetos(entrada.file_path ?? entrada.notebook_path ?? '', raiz, pastaDaCentral)) {
      return { deny: `Na central, mudanças em projetos vão pelo Claude do projeto. Use ${FERRAMENTA.enviar}.` }
    }
    return next(e)
  })

  on('session.measure', async ($, e, next) => {
    if (!ehFilho && e.changed.includes('rateLimits')) await update($, uso, () => e.rateLimits)
    return next(e)
  })

  on('prompt.submit', async ($, e, next) => {
    const texto = e.text.trim()
    // A plaquinha da mesa da Central: o que o usuário pediu agora (digitado
    // ou falado na chamada). Repasses de projeto e avisos do sistema não contam.
    const origem = e.origin as typeof e.origin | undefined
    const isDoUsuario =
      ['composer', 'bridge', 'sdk', 'slack-ping', 'unclassified'].includes(origem?.kind ?? '') ||
      (origem?.kind === 'plugin' && origem.asUser === true)
    if (!ehFilho && isDoUsuario && !e.isMeta && !e.command && texto.length >= 3 && !ehRepasse(texto)) {
      try {
        vezDaCentral += 1
        await update($, placaDaCentral, () => placaRapida(texto))
        paraPlaca.push({ tipo: 'central', vez: vezDaCentral, texto })
      } catch {
        // A plaquinha é só para ver: o pedido segue de qualquer jeito.
      }
    }
    if (ehFilho || e.origin.kind === 'plugin' || e.isMeta || e.command || texto.length < 3) return next(e)
    const modoAtual = await read($, modo)
    const atual = await read($, projetoAtual)
    const liga = await read($, ajustes)
    const temTela = (await $.session.surfaces()).length > 0
    const contexto = [
      ...(e.context ?? []),
      AVISO_GESTOR,
      ...(atual ? [avisoDoProjeto(atual)] : []),
      ...(liga.simples ? [AVISO_SIMPLES] : []),
      // Sem tela não há botões: os próximos passos vão na própria resposta.
      ...(liga.proximos && !temTela ? [AVISO_PROXIMOS] : []),
    ]
    modeloPedido = undefined
    ultimoPedido = texto
    await update($, proximos, () => [])

    // Na tela, só sugerindo: o relógio sugere o modelo sem atrasar o envio.
    if (temTela && modoAtual === 'sugerir') {
      paraSugerir = texto
      return next({ ...e, context: contexto })
    }

    // Trocando sozinho, ou no chat do VS Code: escolhe o modelo antes de mandar.
    const modeloDaSessao = await $.session.model()
    const r = await $.model.complete(pedidoDeSugestao(texto))
    const nova = r.isAnswered ? lerSugestao(r.text, modeloDaSessao) : undefined
    if (nova) await update($, sugestao, () => nova)
    if (modoAtual === 'trocar' && nova) modeloPedido = MODELO_ID[nova.modelo]
    if (temTela) return next({ ...e, context: contexto })

    // O chat do VS Code não desenha telas: a resposta termina com a linha do rodapé.
    const linha = rodape(await read($, uso), nova ?? null, await read($, trabalhos), modoAtual, atual)
    return next({ ...e, context: [...contexto, comRodape(linha)] })
  })

  // A barra acima da caixa de mensagem: o seletor de projeto, o melhorador de
  // pedido, a memória curta e os próximos passos. Com o painel na tela, só os
  // agentes trabalhando; sem ele, também o modelo e o uso do plano.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (ehFilho || e.props.hasSurvey) return next(e)
    const { Box, Button, Text } = $.ui.resolve(e)
    const lista = await read($, trabalhos)
    const isPainelNaTela = (await $.ui.panes()).some(p => p.id === PAINEL && p.isShown)
    await read($, relogio)
    const memoriaCurta = textoDaMemoria(await read($, memoria))
    const passos = await read($, proximos)
    const liga = await read($, ajustes)
    const passoAgora = await read($, passoDaCentral)
    const isMelhorando = await read($, melhorando)
    const nomes = await read($, nomesDosProjetos)
    const atual = await read($, projetoAtual)
    const noGit = await read($, gitDosProjetos)
    const assistentes = await read($, ajudantes)
    // As marcas do GitHub ao lado do nome: "↓3" (novidade no GitHub) e "↑" (coisa só aqui).
    const comMarcas = (nome: string) => {
      const marcas = marcasDoGit(noGit[nome])
      return marcas ? `${nome}  ${marcas}` : nome
    }

    // O seletor do projeto: pedido que não cita outro projeto vai para o escolhido.
    let seletor
    if (e.surface === 'mobile') {
      seletor = atual ? <Text color="claude">📁 {comMarcas(atual)}</Text> : null
    } else {
      const { Select } = $.ui.resolve(e)
      seletor = (
        <Select
          key="projeto"
          label="📁 "
          options={[{ value: '', label: 'Sem projeto' }, ...nomes.map(nome => ({ value: nome, label: comMarcas(nome) }))]}
          value={atual && nomes.includes(atual) ? atual : ''}
          onSelect={async valor => {
            // Escolher "Sem projeto" tira a escolha.
            const novo = valor && projetos.some(p => p.nome === valor) ? valor : null
            await update($, projetoAtual, () => novo)
            if (novo) await $.store.set(`projetoAtual:${raiz}`, novo)
            else await $.store.delete(`projetoAtual:${raiz}`)
          }}
        />
      )
    }

    // A linha de cima, sempre: o projeto, o melhorador de pedido, a memória
    // curta e, no modo zen, o que a central está fazendo.
    const topo = (
      <Box flexDirection="row" flexWrap="wrap" columnGap={2}>
        {seletor}
        <Button
          key="melhorar"
          plain
          onPress={async () => {
            const rascunho = (await $.prompt.read()).text.trim()
            if (!rascunho) {
              $.ui.toast('Escreva o pedido na caixa e aperte de novo.')
              return
            }
            await update($, melhorando, () => true)
            try {
              const escolhido = await read($, projetoAtual)
              const instrucoes =
                escolhido && (await $.fs.exists(`${raiz}/${escolhido}/CLAUDE.md`))
                  ? String(await $.fs.read(`${raiz}/${escolhido}/CLAUDE.md`)).slice(0, 4000)
                  : ''
              const r = await $.model.complete(pedidoDeMelhora(rascunho, escolhido, instrucoes))
              if (r.isAnswered) await $.prompt.fill({ text: r.text.trim(), mode: 'replace' })
              else $.ui.toast('Não deu para melhorar o pedido agora.')
            } finally {
              await update($, melhorando, () => false)
            }
          }}
        >
          <Text color="claude">{isMelhorando ? '✨ melhorando…' : '✨ Melhorar pedido'}</Text>
        </Button>
        {memoriaCurta && (
          <Text dimColor={!memoriaCurta.isVencida} color={memoriaCurta.isVencida ? 'warning' : undefined} wrap="truncate-end">
            {memoriaCurta.texto}
          </Text>
        )}
        {liga.zen && e.props.isWorking && (
          <Text color="suggestion" wrap="truncate-end">
            ⚙ {passoAgora || 'pensando'}
          </Text>
        )}
      </Box>
    )
    // Os próximos passos: clicar põe o passo na caixa, para revisar e enviar.
    const linhaDePassos =
      passos.length === 0 ? null : (
        <Box flexDirection="row" flexWrap="wrap" columnGap={1}>
          <Text dimColor>Próximos:</Text>
          {passos.map((passo, i) => (
            <Button
              key={`passo:${i}`}
              onPress={() => void $.prompt.fill({ text: passo, mode: 'replace' })}
              label={`${i + 1}. ${passo}`}
            />
          ))}
        </Box>
      )
    // O projeto escolhido está desatualizado ou tem coisa só aqui: uma linha curta.
    const gitDoAtual = atual ? noGit[atual] : undefined
    const linhaDoGit = temAlerta(gitDoAtual) ? (
      <Text key="git:atual" color={gitDoAtual.chegando > 0 ? 'warning' : 'suggestion'} wrap="truncate-end">
        {marcasDoGit(gitDoAtual)} {atual}: {textoDoGit(gitDoAtual)}
      </Text>
    ) : null
    const linhaDoAgente = (t: Trabalho) => (
      <Text key={t.id} wrap="truncate-end">
        <Text color={COR_ESTADO[t.estado]}>
          {MARCA[t.estado]} {t.nome}
          {t.isParalelo ? ' (paralelo)' : ''}
        </Text>
        <Text dimColor>
          {' '}
          {t.passo || t.nota || t.estado}
        </Text>
      </Text>
    )
    const linhaDoAjudante = (a: Ajudante) => (
      <Text key={`assistente:${a.id}`} wrap="truncate-end">
        <Text color={COR_ESTADO[a.estado]}>
          {MARCA[a.estado]} Assistente [{placaDoAjudante(a)}]
        </Text>
        <Text dimColor> {a.passo || a.nota || a.estado}</Text>
      </Text>
    )

    // Com o painel na tela, a barra fica enxuta: os agentes estão no painel.
    if (isPainelNaTela) {
      return (
        <Box flexDirection="column">
          {topo}
          {linhaDoGit}
          {linhaDePassos}
        </Box>
      )
    }

    const dica = await read($, sugestao)
    const modoAtual = await read($, modo)
    const plano = janelasDoPlano(await read($, uso))
    return (
      <Box flexDirection="column">
        {topo}
        {linhaDoGit}
        {linhaDePassos}
        {dica && (
          <Text color={COR_MODELO[dica.modelo]} wrap="truncate-end">
            {fraseModelo(dica, modoAtual, m => NOME_MODELO[m])}
          </Text>
        )}
        {lista.slice(-6).map(linhaDoAgente)}
        {ordenarAjudantes(assistentes).slice(0, 3).map(linhaDoAjudante)}
        <Text dimColor wrap="truncate-end">
          plano: {plano.length ? plano.map(j => j.texto).join(' · ') : 'aparece depois da primeira resposta'}
        </Text>
      </Box>
    )
  })

  // Modo zen: as linhas de ferramenta somem da conversa (a faixa mostra o
  // andamento). Com ctrl+o, a conversa expandida mostra tudo como sempre.
  on('ui.render', { component: 'ToolUse' }, async ($, e, next) => {
    if (ehFilho || !(await read($, ajustes)).zen) return next(e)
    const { Box } = $.ui.resolve(e)
    return <Box />
  })

  on('ui.render', { component: 'ToolResult' }, async ($, e, next) => {
    if (ehFilho || !(await read($, ajustes)).zen) return next(e)
    const { Box } = $.ui.resolve(e)
    return <Box />
  })

  on('ui.render', { component: 'ToolGroup' }, async ($, e, next) => {
    if (ehFilho || e.props.isExpanded || !(await read($, ajustes)).zen) return next(e)
    const { Box } = $.ui.resolve(e)
    return <Box />
  })

  // O painel ao lado da conversa, em duas abas: os agentes (um cartão por
  // projeto, com a sala e a chamada) e a configuração.
  on('ui.render', { component: 'Pane', requestId: PAINEL }, async ($, e) => {
    const tabela = $.ui.resolve(e)
    const { Box, Button, Text, Markdown } = tabela
    const abaAtual = await read($, aba)
    const plano = janelasDoPlano(await read($, uso))
    const isPouco = plano.some(j => j.sobra <= 20)

    // O topo, nas duas abas: o nome da central, as abas e o uso do plano.
    const cabecalho = (
      <Box flexDirection="column">
        <Box flexDirection="row" flexWrap="wrap" columnGap={2} alignItems="center">
          <Text bold color="claude">
            ◆ {nomeDaCentral}
          </Text>
          <Box flexDirection="row" columnGap={1}>
            {([
              ['agentes', 'Agentes'],
              ['config', 'Configuração'],
            ] as const).map(([valor, rotulo]) => (
              <Button
                key={`aba:${valor}`}
                variant={abaAtual === valor ? 'primary' : undefined}
                label={rotulo}
                onPress={async () => {
                  await update($, aba, () => valor)
                }}
              />
            ))}
          </Box>
        </Box>
        {plano.length > 0 && (
          <Text dimColor={!isPouco} color={isPouco ? 'warning' : undefined} wrap="truncate-end">
            plano: {plano.map(j => j.texto).join(' · ')}
          </Text>
        )}
      </Box>
    )

    if (abaAtual === 'config') {
      const modoAtual = await read($, modo)
      const liga = await read($, ajustes)
      const somEscolhido = await read($, audio)
      const somDisponivel = await read($, aparelhos)
      const escolher = (novo: Modo) => async () => {
        await update($, modo, () => novo)
        await $.store.set('modo', novo)
      }
      const alternar = (chave: keyof Ajustes) => async () => {
        const novos = await update($, ajustes, a => ({ ...a, [chave]: !a[chave] }))
        await $.store.set('ajustes', novos)
        if (chave === 'proximos' && !novos.proximos) await update($, proximos, () => [])
      }
      const trocarAudio = (campo: keyof Audio) => async (valor: string) => {
        const novo = await update($, audio, a => ({ ...a, [campo]: campo === 'voz' ? valor : valor || null }))
        await $.store.set('audio', novo)
        aplicarAudio(novo)
      }
      const opcao = (valor: Modo, rotulo: string, tecla: string) => {
        const isEscolhida = modoAtual === valor
        return (
          <Button key={valor} plain hotkey={tecla} onPress={escolher(valor)}>
            <Text color={isEscolhida ? 'success' : undefined} dimColor={!isEscolhida}>
              {isEscolhida ? '●' : '○'} {rotulo}
            </Text>
          </Button>
        )
      }
      const chave = (qual: keyof Ajustes, tecla: string) => (
        <Button key={`ajuste:${qual}`} plain hotkey={tecla} onPress={alternar(qual)}>
          <Text color={liga[qual] ? 'success' : undefined} dimColor={!liga[qual]}>
            {liga[qual] ? '●' : '○'} {NOME_DO_AJUSTE[qual]}
          </Text>
        </Button>
      )
      // O áudio da chamada. Um aparelho que sumiu (desconectado) volta ao padrão.
      // O celular não tem lista de escolha: lá fica só o que está valendo.
      const valorDe = (nome: string | null, nomes: readonly string[]) => (nome && nomes.includes(nome) ? nome : '')
      const opcoesDe = (nomes: readonly string[]) => [
        { value: '', label: PADRAO },
        ...nomes.map(nome => ({ value: nome, label: nome })),
      ]
      const nomeDaVoz = VOZES.find(v => v.value === somEscolhido.voz)?.label ?? somEscolhido.voz
      let seletorDeAudio
      if (e.surface === 'mobile') {
        seletorDeAudio = (
          <Text dimColor wrap="wrap">
            {`Microfone: ${somEscolhido.microfone ?? PADRAO} · saída: ${somEscolhido.saida ?? PADRAO} · voz: ${nomeDaVoz}`}
          </Text>
        )
      } else {
        const { Select } = $.ui.resolve(e)
        seletorDeAudio = (
          <Box flexDirection="column">
            <Select
              key="audio:microfone"
              label="Microfone: "
              options={opcoesDe(somDisponivel.entradas)}
              value={valorDe(somEscolhido.microfone, somDisponivel.entradas)}
              onSelect={trocarAudio('microfone')}
            />
            <Select
              key="audio:saida"
              label="Saída: "
              options={opcoesDe(somDisponivel.saidas)}
              value={valorDe(somEscolhido.saida, somDisponivel.saidas)}
              onSelect={trocarAudio('saida')}
            />
            <Select key="audio:voz" label="Voz: " options={VOZES} value={somEscolhido.voz} onSelect={trocarAudio('voz')} />
          </Box>
        )
      }

      // Cada grupo é um título e suas opções; ajuste novo entra como mais um grupo.
      return (
        <Box flexDirection="column" gap={1}>
          {cabecalho}
          <Box flexDirection="column">
            <Text bold>Modelo</Text>
            {opcao('sugerir', 'Só sugerir', '1')}
            {opcao('trocar', 'Trocar a cada pedido', '2')}
          </Box>
          <Box flexDirection="column">
            <Text bold>Respostas</Text>
            {chave('simples', '4')}
            {chave('proximos', '5')}
            {chave('zen', '6')}
          </Box>
          <Box flexDirection="column">
            <Text bold>Avisos</Text>
            {chave('avisoDeVoz', '7')}
          </Box>
          <Box flexDirection="column">
            <Text bold>Chamada</Text>
            {seletorDeAudio}
          </Box>
        </Box>
      )
    }

    const lista = await read($, trabalhos)
    const assistentes = await read($, ajudantes)
    const noGit = await read($, gitDosProjetos)
    const tudo = await read($, atividade)
    const aberto = await read($, cartao)
    const dica = await read($, sugestao)
    const modoAtual = await read($, modo)
    const ligacao = await read($, chamada)
    const passoNaCentral = await read($, passoDaCentral)
    const placaNaCentral = await read($, placaDaCentral)
    // A barra de progresso de quem trabalha. Com alguém trabalhando, o painel
    // redesenha a cada 20 segundos, para a barra andar; sem ninguém, fica quieto.
    const historico = await read($, duracoes)
    if (lista.some(t => t.estado === 'trabalhando')) await read($, relogio)
    let agora = Date.now()
    try {
      agora = await $.clock.now()
    } catch {
      // Sem o relógio da central, vale a hora do computador.
    }
    const progressoDe = (t: Trabalho) => progressoDo(t, agora, historico)

    const isEmChamada = ligacao.estado !== 'desligada' && ligacao.estado !== 'erro'
    // O balão da Central: o que ela ouve ou fala na chamada; fora isso, o que ela
    // mesma está fazendo. Sem nada disso, ele diz que está tudo tranquilo.
    const falaDaChamada = isEmChamada ? FALA_DA_CHAMADA[ligacao.estado] : undefined
    const falaDaCentral =
      falaDaChamada && ligacao.estado !== 'ouvindo'
        ? falaDaChamada
        : passoNaCentral
          ? `⚙ ${passoNaCentral}`
          : falaDaChamada

    const blocoDaChamada = (
      <Box flexDirection="column">
        <Box flexDirection="row" columnGap={1}>
          <Button
            key="chamada"
            hotkey="3"
            variant={isEmChamada ? 'secondary' : 'primary'}
            onPress={async () => {
              querChamada = !isEmChamada
              await update($, chamada, (c): Chamada => ({ ...c, estado: querChamada ? 'carregando' : 'desligada' }))
            }}
            label={isEmChamada ? '🔴 Desligar chamada' : '📞 Ligar chamada'}
          />
          {isEmChamada && <Text color="suggestion">{FALA_DA_CHAMADA[ligacao.estado]}…</Text>}
          {ligacao.estado === 'erro' && <Text color="error">⚠ A chamada caiu.</Text>}
        </Box>
        {isEmChamada && ligacao.ouvido && (
          <Text dimColor wrap="truncate-end">
            você: {ligacao.ouvido}
          </Text>
        )}
      </Box>
    )

    // Os avisos do GitHub numa linha só, discreta: só os projetos com aviso
    // ("✉3" novidade no GitHub, "⇡2" coisa só neste computador). O detalhe fica
    // na barra em cima do chat, para o projeto escolhido.
    const alertas = Object.entries(noGit)
      .filter((par): par is [string, Git] => temAlerta(par[1]))
      .sort(([a], [b]) => normalizar(a).localeCompare(normalizar(b)))
    const blocoDoGit =
      alertas.length === 0 ? null : (
        <Box key="git:alertas" flexDirection="row" flexWrap="wrap" columnGap={2}>
          {alertas.map(([nome, g]) => (
            <Box key={`git:${nome}`}>
              <Text dimColor wrap="truncate-end">
                <Text color={g.chegando > 0 ? 'warning' : undefined}>{marcasDoGit(g)}</Text> {nome}
              </Text>
            </Box>
          ))}
        </Box>
      )

    // Quem terminou fica na sala até o usuário finalizar. Quem ainda espera
    // para juntar as mudanças ao projeto não sai antes da hora. Vale também
    // para os assistentes.
    const finalizaveis = lista.filter(t => !ehAtivo(t) && t.nota !== 'esperando para juntar ao projeto')
    const assistentesProntos = assistentes.filter(a => a.estado !== 'trabalhando')
    const finalizar = (ids: string[]) => async () => {
      await update($, trabalhos, atuais => atuais.filter(t => !ids.includes(t.id)))
      await update($, ajudantes, atuais => atuais.filter(a => !ids.includes(a.id)))
      await update($, atividade, todas => Object.fromEntries(Object.entries(todas).filter(([id]) => !ids.includes(id))))
    }

    // O campo de cada cartão: o texto vai para aquele projeto como foi escrito,
    // pelo mesmo caminho (e a mesma fila) da ferramenta da central.
    const Input = 'Input' in tabela ? tabela.Input : undefined
    const responder = (pasta: string) => async (texto: string) => {
      const pedido = texto.trim()
      if (!pedido) return
      const r = await entregarPedido($, expedicao, { pasta, pedido })
      if ('deny' in r) $.ui.toast(`Não foi enviado: ${r.deny}`)
      else $.ui.toast(r.isOcupado ? `Na fila de ${r.nome}.` : `Enviado para ${r.nome}.`)
    }

    // Um cartão por projeto com agente na sala: fechado, uma linha; aberto, as
    // últimas mensagens daquele agente e o campo para responder.
    const cartaoDe = ({ nome, trabalhos: ts }: { nome: string; trabalhos: Trabalho[] }) => {
      const isAberto = aberto === nome
      const situacao = situacaoDosAgentes(ts)
      const ultimo = ts.at(-1)
      const placa = ultimo ? placaDoTrabalho(ultimo) : ''
      const cabeca = (
        <Button
          key={`cartao:${nome}`}
          plain
          onPress={async () => {
            await update($, cartao, atual => (atual === nome ? null : nome))
          }}
        >
          <Text bold={isAberto} color={isAberto ? 'claude' : undefined}>
            {isAberto ? '▾' : '▸'} {nome}
          </Text>
          <Text color={situacao.cor}> {situacao.texto}</Text>
          {placa ? <Text dimColor> · {placa}</Text> : ''}
        </Button>
      )
      if (!isAberto) {
        return (
          <Box key={`cartao-caixa:${nome}`} flexDirection="column">
            {cabeca}
          </Box>
        )
      }
      const prontos = ts.filter(t => finalizaveis.includes(t))
      return (
        <Box key={`cartao-caixa:${nome}`} flexDirection="column" borderStyle="round" borderColor="claude" paddingX={1} rowGap={1}>
          {cabeca}
          {ts.slice(-2).map(t => {
            const falas = (tudo[t.id] ?? [])
              .filter(linha => linha.startsWith('💬 '))
              .slice(-2)
              .map(linha => linha.slice(3))
            const progresso = progressoDe(t)
            return (
              <Box key={`conversa:${t.id}`} flexDirection="column">
                <Text dimColor wrap="wrap">
                  pedido: {curto((t.pedido ?? t.resumo).replace(/\s+/g, ' '), 400)}
                </Text>
                {t.resposta ? (
                  <Markdown key={`resposta:${t.id}`} text={curto(t.resposta, 4000)} />
                ) : (
                  falas.map((fala, i) => (
                    <Text key={`fala:${t.id}:${i}`} wrap="wrap">
                      {fala}
                    </Text>
                  ))
                )}
                {ehAtivo(t) && (
                  <Text color="suggestion" wrap="truncate-end">
                    {MARCA[t.estado]} {t.passo || t.estado}
                  </Text>
                )}
                {progresso && (
                  <Text
                    key={`progresso:${t.id}`}
                    color={progresso.tipo === 'estimado' && progresso.isPassou ? 'warning' : undefined}
                    dimColor={progresso.tipo === 'trabalhando'}
                    wrap="truncate-end"
                  >
                    {barraEmTexto(progresso)}
                    {progresso.tipo === 'trabalhando' ? ' (sem estimativa de tempo ainda)' : ''}
                  </Text>
                )}
                {t.estado === 'falhou' && <Text color="error">✗ não terminou</Text>}
                {t.estado === 'perdido' && <Text color="warning">⚠ parou sem terminar</Text>}
                {t.nota && (
                  <Text dimColor wrap="truncate-end">
                    {t.nota}
                  </Text>
                )}
              </Box>
            )
          })}
          {Input && ultimo ? (
            <Input
              key={`responder:${nome}:${ts.length}`}
              placeholder={`Responder a ${nome}…`}
              submitLabel="enviar"
              rows={2}
              onSubmit={responder(ultimo.pasta)}
            />
          ) : null}
          {prontos.length > 0 && (
            <Box flexDirection="row">
              <Button key={`fim:${nome}`} label="Finalizar" onPress={finalizar(prontos.map(t => t.id))} />
            </Box>
          )}
        </Box>
      )
    }
    const cartoes = cartoesDosAgentes(lista)

    // O cartão dos assistentes, como o de um projeto: fechado, uma linha; aberto,
    // o que cada um foi fazer, o que fez ou respondeu, e o botão de finalizar.
    // Não tem campo: quem conversa com os assistentes é a central.
    const assistentesEmOrdem = ordenarAjudantes(assistentes)
    const cartaoDosAssistentes = () => {
      if (assistentes.length === 0) return null
      const isAberto = aberto === CARTAO_DOS_ASSISTENTES
      const situacao = situacaoDosAjudantes(assistentes)
      const recente = assistentesEmOrdem[0]
      const placa = recente ? placaDoAjudante(recente) : ''
      const cabeca = (
        <Button
          key="assistentes:cartao"
          plain
          onPress={async () => {
            await update($, cartao, atual => (atual === CARTAO_DOS_ASSISTENTES ? null : CARTAO_DOS_ASSISTENTES))
          }}
        >
          <Text bold={isAberto} color={isAberto ? 'claude' : undefined}>
            {isAberto ? '▾' : '▸'} Assistentes
          </Text>
          <Text color={situacao.cor}> {situacao.texto}</Text>
          {placa ? <Text dimColor> · {placa}</Text> : ''}
        </Button>
      )
      if (!isAberto) {
        return (
          <Box key="assistentes:caixa" flexDirection="column">
            {cabeca}
          </Box>
        )
      }
      return (
        <Box key="assistentes:caixa" flexDirection="column" borderStyle="round" borderColor="claude" paddingX={1} rowGap={1}>
          {cabeca}
          {assistentesEmOrdem.slice(0, 4).map(a => {
            const falas = (tudo[a.id] ?? [])
              .filter(linha => linha.startsWith('💬 '))
              .slice(-2)
              .map(linha => linha.slice(3))
            return (
              <Box key={`assistente-conversa:${a.id}`} flexDirection="column">
                <Text dimColor wrap="wrap">
                  tarefa: {curto(a.resumo, 400)}
                </Text>
                {a.resposta ? (
                  <Markdown key={`assistente-resposta:${a.id}`} text={curto(a.resposta, 3000)} />
                ) : (
                  falas.map((fala, i) => (
                    <Text key={`assistente-fala:${a.id}:${i}`} wrap="wrap">
                      {fala}
                    </Text>
                  ))
                )}
                {a.estado === 'trabalhando' && (
                  <Text color="suggestion" wrap="truncate-end">
                    {MARCA.trabalhando} {a.passo || 'trabalhando'}
                  </Text>
                )}
                {a.estado === 'falhou' && <Text color="error">✗ não terminou</Text>}
                {a.estado === 'cancelado' && <Text dimColor>– parado</Text>}
                {a.nota && (
                  <Text dimColor wrap="truncate-end">
                    {a.nota}
                  </Text>
                )}
              </Box>
            )
          })}
          {assistentesEmOrdem.length > 4 && <Text dimColor>+{assistentesEmOrdem.length - 4} assistentes</Text>}
          {assistentesProntos.length > 0 && (
            <Box flexDirection="row">
              <Button key="assistentes:fim" label="Finalizar" onPress={finalizar(assistentesProntos.map(a => a.id))} />
            </Box>
          )}
        </Box>
      )
    }

    // A sala com os bonequinhos. O terminal não desenha figuras: lá a sala é
    // uma lista com um bonequinho por agente.
    const sobreOsAssistentes = assistentes.length
      ? `Assistentes: ${assistentesEmOrdem.map(a => `[${placaDoAjudante(a)}] ${falaDoAjudante(a)}`).join('; ')}.`
      : 'Assistente: livre.'
    const comoVai = (t: Trabalho) => {
      const progresso = progressoDe(t)
      return progresso?.tipo === 'estimado' ? `, ${textoDoProgresso(progresso)}` : ''
    }
    const descricao = lista.length
      ? `Sala da central. ${sobreOsAssistentes} Agentes: ${lista.map(t => `${t.nome}${t.isParalelo ? ' (paralelo)' : ''}${placaDoTrabalho(t) ? ` [${placaDoTrabalho(t)}]` : ''}, ${t.passo || t.estado}${comoVai(t)}`).join('; ')}`
      : `Sala da central. ${sobreOsAssistentes} Nenhum agente nos projetos agora.`
    let sala
    if (e.surface === 'terminal') {
      sala = (
        <Box flexDirection="column">
          <Text bold>Sala</Text>
          {assistentes.length === 0 ? (
            <Text key="sala:assistente" dimColor wrap="truncate-end">
              🧍 Assistente
              <Text dimColor> livre</Text>
            </Text>
          ) : (
            assistentesEmOrdem.map(a => (
              <Text key={`sala:assistente:${a.id}`} color={COR_ESTADO[a.estado]} wrap="truncate-end">
                {a.estado === 'trabalhando' ? '🧑‍💻' : a.estado === 'pronto' ? '🙋' : '🧍'} Assistente
                <Text bold> [{placaDoAjudante(a)}]</Text>
                <Text dimColor> {falaDoAjudante(a)}</Text>
              </Text>
            ))
          )}
          {lista.map(t => {
            const progresso = progressoDe(t)
            return (
              <Text key={`sala:${t.id}`} color={COR_ESTADO[t.estado]} wrap="truncate-end">
                {ehAtivo(t) ? '🧑‍💻' : t.estado === 'pronto' ? '🙋' : '🧍'} {t.nome}
                {t.isParalelo ? ' (paralelo)' : ''}
                {placaDoTrabalho(t) ? <Text bold> [{placaDoTrabalho(t)}]</Text> : ''}
                {progresso?.tipo === 'estimado' ? (
                  <Text color={progresso.isPassou ? 'warning' : undefined}> {barraEmTexto(progresso)}</Text>
                ) : (
                  ''
                )}
                <Text dimColor> {t.passo || t.nota || t.estado}</Text>
              </Text>
            )
          })}
        </Box>
      )
    } else {
      const { Svg } = $.ui.resolve(e)
      sala = (
        <Svg
          key="sala"
          source={desenharSala(lista, true, falaDaCentral, assistentes, placaNaCentral, { agora, duracoes: historico }).svg}
          alt={descricao}
          isInteractive
        />
      )
    }

    const totalFinalizavel = finalizaveis.length + assistentesProntos.length
    return (
      <Box flexDirection="column" gap={1}>
        {cabecalho}
        {dica && (
          <Text color={COR_MODELO[dica.modelo]} wrap="truncate-end">
            {fraseModelo(dica, modoAtual, m => NOME_MODELO[m])}
          </Text>
        )}
        {blocoDaChamada}
        <Box flexDirection="column">
          {cartoes.length === 0 && assistentes.length === 0 && <Text dimColor>Nenhum agente agora.</Text>}
          {cartaoDosAssistentes()}
          {cartoes.map(cartaoDe)}
          {totalFinalizavel > 1 && (
            <Box flexDirection="row">
              <Button
                key="fim:todos"
                onPress={finalizar([...finalizaveis.map(t => t.id), ...assistentesProntos.map(a => a.id)])}
                label="Finalizar todos"
              />
            </Box>
          )}
        </Box>
        {sala}
        {blocoDoGit}
      </Box>
    )
  })
}
