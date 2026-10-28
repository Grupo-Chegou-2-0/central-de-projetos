import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import type { Ajustes, Audio, Campanha, Chamada, Janela, Modo, Sugestao, Trabalho } from '../types'
import { ARQUIVO_DA_CAMPANHA, lerCampanha } from './campanha'
import { barraEmTexto, desenharSala, estaParado, minutosParado, pareceQuePergunta, terminouBem } from './sala'

// A pasta dos projetos. Cada subpasta é um projeto, as novas entram sozinhas.
// Cada central pode cuidar de outra pasta: ela diz qual no arquivo
// .claude/central.json da pasta dela ({ "nome": "...", "raiz": "..." }).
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
const ajustes = atom({ plugin: 'central', key: 'ajustes' } as const, { simples: false, proximos: false, zen: false, chamada: false })
const proximos = atom({ plugin: 'central', key: 'proximos' } as const, [])
const memoria = atom({ plugin: 'central', key: 'memoria' } as const, 0)
const relogio = atom({ plugin: 'central', key: 'relogio' } as const, 0)
const passoDaCentral = atom({ plugin: 'central', key: 'passoDaCentral' } as const, '')
// As marcas e as cores do bloco da campanha.
const MARCA_AGORA = { fazendo: '⏳', esperando: '🙋', parado: '✅' } as const
const COR_AGORA = { fazendo: 'warning', esperando: 'suggestion', parado: 'success' } as const
const MARCA_CAMINHO = { pronto: '✅', andando: '⏳', esperando: '🙋', problema: '⚠' } as const
const COR_CAMINHO = { pronto: 'success', andando: 'warning', esperando: 'suggestion', problema: 'error' } as const
const MARCA_PASSO = { ok: '✓', run: '…', wait: '○', '': '·' } as const

const melhorando = atom({ plugin: 'central', key: 'melhorando' } as const, false)
// A barra de progresso do bloco da campanha: 20 casas cheias ou vazias.
const barraDeProgresso = (feito: number, total: number): string => {
  const cheias = total > 0 ? Math.round((Math.min(feito, total) / total) * 20) : 0
  return `${'█'.repeat(cheias)}${'░'.repeat(20 - cheias)} ${total > 0 ? Math.round((Math.min(feito, total) / total) * 100) : 0}%`
}

const campanha = atom({ plugin: 'central', key: 'campanha' } as const, null as Campanha | null)
// A central terminou e espera uma resposta sua: o bonequinho dança e a sala pisca.
const aguardando = atom({ plugin: 'central', key: 'aguardando' } as const, false)
// Quanto levou cada pedido concluído, por projeto: a média que a barra de progresso usa.
const duracoes = atom({ plugin: 'central', key: 'duracoes' } as const, {} as Record<string, number[]>)
const TAMANHO_DO_HISTORICO = 10

// A explicação curta que aparece embaixo de cada função no painel.
const EXPLICA = {
  plano: 'Quanto do seu plano ainda está livre, e quando ele volta a zerar.',
  chamada: 'Converse por voz: você fala, a central responde falando.',
  audio: 'Escolha por onde a central te ouve, por onde ela fala e com qual voz.',
  sala: 'Cada bonequinho é um agente trabalhando num projeto.',
  modelo: 'Qual IA usa em cada pedido. As mais simples gastam menos do plano.',
  sugerir: 'Mostra qual IA bastava. Quem troca é você.',
  trocar: 'Cada pedido vai sozinho para a IA mais barata que resolve.',
  simples: 'Respostas sem palavras técnicas, fáceis de entender.',
  proximos: 'Depois de cada resposta, sugere o que fazer em seguida.',
  zen: 'Esconde os detalhes técnicos enquanto a central trabalha.',
  memoria: 'A conversa fica guardada pronta por 1 hora. Depois disso, a próxima mensagem gasta mais do plano.',
  melhorar: 'O botão ✨ acima da caixa reescreve seu pedido para a IA entender melhor.',
  aoVivo: 'O que cada agente está fazendo e escrevendo agora.',
} as const

const NOME_DO_AJUSTE: Record<keyof Ajustes, string> = {
  simples: 'Respostas simples',
  proximos: 'Próximos passos',
  zen: 'Modo zen',
  chamada: 'Chamada de voz',
}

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
  if (resta <= 0) return { texto: '🧠 memória curta expirou: a próxima mensagem relê a conversa toda', isVencida: true }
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

const FERRAMENTA = {
  enviar: 'mcp__central__enviar_para_projeto',
  listar: 'mcp__central__listar_projetos',
  andamento: 'mcp__central__andamento_dos_projetos',
  cancelar: 'mcp__central__cancelar_pedido',
}

// O que juntar de volta ao projeto depois que um agente paralelo termina.
type Juncao = {
  // A raiz do repositório do projeto.
  topo: string
  // A foto do projeto de onde a cópia partiu, e o trabalho do agente em cima dela.
  base: string
  agente: string
  ramo: string
}

type Pedido = {
  trabalho: Trabalho
  pedido: string
  modelo?: string
  isNovaConversa: boolean
  isParalelo: boolean
  juntar?: Juncao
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

const FINAL_DO_PREFACIO = [
  'Ele não está acompanhando esta conversa e não consegue responder no meio dela.',
  'Trabalhe até o fim por conta própria.',
  'ATENÇÃO: esta sessão termina quando você dá a resposta final, e isso MATA qualquer ajudante (agente em segundo plano) que ainda esteja trabalhando.',
  'Por isso: não entregue a produção a um ajudante em segundo plano e responda em seguida. Faça o trabalho você mesmo, ou espere o ajudante terminar antes de responder.',
  'Se o trabalho for longo, faça em passos curtos e grave o progresso num arquivo (PROGRESSO.md) a cada passo, para uma sessão nova poder continuar.',
  'Se faltar uma decisão que só ele pode tomar, pare e diga exatamente qual é.',
  'No fim, responda curto: o que ficou pronto, o que não ficou e o que ele precisa fazer.',
  '',
  'Pedido:',
]

const PREFACIO = ['[Pedido enviado pela Central de Projetos]', ...FINAL_DO_PREFACIO].join('\n')

const prefacioParalelo = (copia: string, pasta: string) =>
  [
    '[Pedido enviado pela Central de Projetos, para um agente paralelo]',
    'Outro agente está trabalhando neste projeto agora. Você está numa cópia separada do projeto, criada só para este pedido:',
    copia,
    `Mexa só nos arquivos desta pasta. Não mexa na pasta original do projeto (${pasta}).`,
    'As pastas ignoradas pelo controle de versão (dependências instaladas, dados locais) não foram copiadas.',
    'Não faça commit: quando você terminar, a central junta suas mudanças ao projeto.',
    ...FINAL_DO_PREFACIO,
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
  cancelado: '–',
} as const
const COR_ESTADO = {
  'na fila': 'subtle',
  trabalhando: 'suggestion',
  juntando: 'suggestion',
  pronto: 'success',
  falhou: 'error',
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

export const register: Register = on => {
  // Nas sessões que a própria central abre nos projetos, o mod fica quieto.
  let ehFilho = false
  let isPronta = false
  // De qual pasta esta central cuida, como ela se chama e onde ela mesma mora.
  let raiz = RAIZ_PADRAO
  let nomeDaCentral = NOME_PADRAO
  let pastaDaCentral = ''
  let projetos: Projeto[] = []
  // Pedidos que as ferramentas aceitaram e o relógio da central ainda vai começar.
  const novos: Pedido[] = []
  // A fila de cada projeto: pedidos e junções que esperam a pasta original ficar livre.
  const filas = new Map<string, Pedido[]>()
  // Quem está rodando agora. A pasta original ocupa a vaga com o caminho do
  // projeto; cada agente paralelo, uma vaga "copia:<id>".
  const emAndamento = new Map<string, { id: string; pasta: string; parar: () => void }>()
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
  let isFalando = false
  // O último pedido do usuário, para os próximos passos saberem do que se trata.
  let ultimoPedido = ''
  // Respostas que esperam os próximos passos serem sugeridos.
  const paraSugerirPassos: { pedido: string; resposta: string }[] = []

  on('session.start', async ($, e, next) => {
    const iniciado = await next(e)
    ehFilho = (await $.env.get('CLAUDE_CENTRAL_FILHO')) === '1'
    if (ehFilho) return iniciado

    pastaDaCentral = (await $.session.root()).replaceAll('\\', '/').replace(/\/+$/, '')
    const configuracao = `${pastaDaCentral}/.claude/central.json`
    if (await $.fs.exists(configuracao)) {
      try {
        const dado = JSON.parse(String(await $.fs.read(configuracao))) as { nome?: string; raiz?: string }
        if (dado.raiz) raiz = dado.raiz.replaceAll('\\', '/').replace(/\/+$/, '')
        if (dado.nome) nomeDaCentral = dado.nome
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

    const git = (args: string[], cwd: string, env?: Record<string, string>) =>
      $.process.run(['git', '-c', 'user.name=Central', '-c', 'user.email=central@local', ...args], {
        cwd,
        env,
        timeoutMs: 180_000,
      })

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

    // Relê a pasta Programação; o painel só redesenha quando a lista muda.
    const atualizarProjetos = async () => {
      if (!(await $.fs.exists(raiz))) return
      // Um atalho (junção do Windows) vem como "other": vale se levar a uma pasta.
      const ehPasta = async (item: { name: string; kind: string; isLink?: boolean }) =>
        item.kind === 'dir' ||
        (item.isLink === true &&
          (await $.fs.stat(`${raiz}/${item.name}`).then(
            s => s.kind === 'dir',
            () => false,
          )))
      const itens = (await $.fs.list(raiz)).filter(
        item =>
          !item.name.startsWith('.') && normalizar(`${raiz}/${item.name}`) !== normalizar(pastaDaCentral),
      )
      const ehPastaCada = await Promise.all(itens.map(ehPasta))
      const nomes = ordenarNomes(itens.filter((_, i) => ehPastaCada[i]).map(item => item.name))
      projetos = nomes.map(nome => ({ nome, pasta: `${raiz}/${nome}` }))
      const antes = await read($, nomesDosProjetos)
      if (antes.join('\n') !== nomes.join('\n')) await update($, nomesDosProjetos, () => nomes)
      const atual = await read($, projetoAtual)
      if (atual && !nomes.includes(atual)) await update($, projetoAtual, () => null)
    }

    // Relê o andamento da campanha que o Claude grava na pasta da central; sem arquivo, o bloco some.
    let campanhaBruta = ''
    const atualizarCampanha = async () => {
      const arquivo = `${pastaDaCentral}/${ARQUIVO_DA_CAMPANHA}`
      const bruto = (await $.fs.exists(arquivo)) ? String(await $.fs.read(arquivo)) : ''
      if (bruto === campanhaBruta) return
      const nova = bruto ? lerCampanha(bruto) : null
      // Arquivo no meio da escrita ou com defeito: fica o que já está na tela.
      if (bruto && !nova) return
      campanhaBruta = bruto
      await update($, campanha, () => nova)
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

    // Guarda quanto levou o pedido, para a média da barra (só os últimos 10 de cada projeto).
    const registrarDuracao = async (pasta: string, ms: number) => {
      const atuais = ((await $.store.get('duracoes')) ?? {}) as Record<string, number[]>
      const proximo = [...(atuais[pasta] ?? []), ms].slice(-TAMANHO_DO_HISTORICO)
      const novo = { ...atuais, [pasta]: proximo }
      await $.store.set('duracoes', novo)
      await update($, duracoes, () => novo)
    }

    // Roda o agente de um projeto e acompanha cada passo dele.
    const executar = async (
      trabalho: Trabalho,
      vaga: string,
      cwd: string,
      argv: string[],
      entrada: string,
    ) => {
      let isCancelado = false
      let parar = () => {
        isCancelado = true
      }
      emAndamento.set(vaga, { id: trabalho.id, pasta: trabalho.pasta, parar: () => parar() })
      const inicio = Date.now()
      await update($, trabalhos, trocar(trabalho.id, { estado: 'trabalhando', passo: 'começando', ultimaAtividade: inicio, iniciadoEm: inicio }))

      // O agente deixou um ajudante em segundo plano: ele morre quando a sessão termina.
      let isAjudanteNoFundo = false
      let pendente = ''
      let resposta: string | undefined
      let isErro = false
      let novaSessao: string | undefined
      let erros = ''
      const filho = $.process.spawn({ argv, cwd, input: entrada, env: { CLAUDE_CENTRAL_FILHO: '1' } })
      parar = () => {
        isCancelado = true
        void filho.return(undefined as never)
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
            if (typeof msg.session_id === 'string') novaSessao = msg.session_id
            if (msg.type === 'assistant') {
              for (const bloco of msg.message?.content ?? []) {
                if (bloco.type === 'tool_use') {
                  const passo = descreverPasso(bloco.name, bloco.input ?? {})
                  if ((bloco.name === 'Agent' || bloco.name === 'Task') && bloco.input?.run_in_background === true) {
                    isAjudanteNoFundo = true
                  }
                  await update($, trabalhos, trocar(trabalho.id, { passo, ultimaAtividade: Date.now() }))
                  await update($, atividade, anotar(trabalho.id, `▸ ${passo}`))
                } else if (bloco.type === 'text' && typeof bloco.text === 'string' && bloco.text.trim()) {
                  await update($, trabalhos, trocar(trabalho.id, { passo: 'escrevendo', ultimaAtividade: Date.now() }))
                  await update($, atividade, anotar(trabalho.id, `💬 ${curto(bloco.text.trim().replace(/\s+/g, ' '), 280)}`))
                }
              }
            }
            if (msg.type === 'result') {
              resposta = typeof msg.result === 'string' ? msg.result : undefined
              isErro = msg.is_error === true || msg.subtype !== 'success'
            }
          }
        }
      } catch (falha) {
        isErro = true
        erros = `${erros}\n${String(falha)}`.slice(-2000)
      }
      emAndamento.delete(vaga)
      const estado = isCancelado ? 'cancelado' : isErro || resposta === undefined ? 'falhou' : 'pronto'
      if (isAjudanteNoFundo && estado === 'pronto' && resposta !== undefined) {
        resposta = `${resposta}\n\n⚠ ALERTA PARADO (da central): este agente deixou um ajudante trabalhando em segundo plano e a sessão dele terminou. Quando a sessão termina, o ajudante é encerrado e o trabalho dele PARA no meio. Confira o que ficou pronto, não confie que continua rodando, e peça para retomar de onde parou.`
      }
      if (estado === 'pronto') await registrarDuracao(trabalho.pasta, Date.now() - inicio)
      return { estado, resposta, erros, novaSessao, isCancelado } as const
    }

    // A pasta original ficou livre: começa o próximo da fila.
    const proximoDaFila = (pasta: string) => {
      const proximo = filas.get(pasta)?.shift()
      if (!proximo) return
      void (proximo.juntar ? juntar(proximo) : rodar(proximo))
    }

    // Quem terminou bem sai da sala sozinho; quem falhou fica, avisando o problema.
    const fecharSala = async (id: string) => {
      await update($, trabalhos, atuais => atuais.filter(t => t.id !== id))
      await update($, atividade, tudo => Object.fromEntries(Object.entries(tudo).filter(([chave]) => chave !== id)))
    }

    const textoDeFalha = (nome: string, resumo: string, resposta: string | undefined, erros: string) =>
      `[Falha no projeto ${nome}] O pedido "${resumo}" não terminou.\n\nÚltima resposta: ${resposta ?? '(nenhuma)'}\nSaída de erro: ${erros.trim() || '(nenhuma)'}\n\nDiga ao usuário o efeito prático, sem detalhe técnico.`

    // O agente principal: roda na pasta original e continua a conversa do projeto.
    const rodar = async (item: Pedido) => {
      const { trabalho } = item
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

      const r = await executar(trabalho, trabalho.pasta, trabalho.pasta, argv, `${PREFACIO}\n${item.pedido}`)
      if (r.novaSessao) {
        const atuais = ((await $.store.get('sessoes')) ?? {}) as Record<string, string>
        await $.store.set('sessoes', { ...atuais, [trabalho.pasta]: r.novaSessao })
      }
      await update($, trabalhos, trocar(trabalho.id, { estado: r.estado, passo: '', aguardaVoce: r.estado === 'pronto' && pareceQuePergunta(r.resposta ?? '') }))

      try {
        if (!r.isCancelado) {
          avisar(trabalho.nome, r.estado === 'pronto' ? 'Terminou o pedido.' : 'O pedido não terminou.')
          await repassar(
            r.estado === 'pronto'
              ? `[Resposta do projeto ${trabalho.nome}] O Claude do projeto terminou o pedido "${trabalho.resumo}". Resposta dele:\n\n${r.resposta}\n\nRepasse isso ao usuário.`
              : textoDeFalha(trabalho.nome, trabalho.resumo, r.resposta, r.erros),
          )
        }
      } finally {
        if (terminouBem({ estado: r.estado, nota: '' })) await fecharSala(trabalho.id)
        proximoDaFila(trabalho.pasta)
      }
    }

    // Um agente a mais no mesmo projeto: trabalha numa cópia separada, feita a
    // partir de uma foto do projeto como está agora, e no fim a central junta
    // as mudanças dele à pasta original.
    const rodarParalelo = async (item: Pedido) => {
      const { trabalho } = item
      const vaga = `copia:${trabalho.id}`
      emAndamento.set(vaga, { id: trabalho.id, pasta: trabalho.pasta, parar: () => undefined })
      await update($, trabalhos, trocar(trabalho.id, { estado: 'trabalhando', passo: 'criando a cópia separada' }))

      const topoR = await git(['rev-parse', '--show-toplevel'], trabalho.pasta)
      const gitdirR = await git(['rev-parse', '--path-format=absolute', '--git-common-dir'], trabalho.pasta)
      if (topoR.exitCode !== 0 || gitdirR.exitCode !== 0) {
        // Sem controle de versão não dá para fazer a cópia: espera na fila.
        emAndamento.delete(vaga)
        await update($, trabalhos, trocar(trabalho.id, { estado: 'na fila', passo: '', nota: 'sem cópia: este projeto não usa git' }))
        if (emAndamento.has(trabalho.pasta)) {
          filas.set(trabalho.pasta, [...(filas.get(trabalho.pasta) ?? []), { ...item, isParalelo: false }])
        } else {
          void rodar({ ...item, isParalelo: false })
        }
        return
      }
      const topo = topoR.stdout.trim()
      const gitdir = gitdirR.stdout.trim()
      const ramo = `central/${trabalho.id}`
      const copia = `${PASTA_DAS_COPIAS}/${normalizar(trabalho.nome)}-${trabalho.id}`
      const base = await fotografar(topo, `${gitdir}/central-${trabalho.id}.idx`, 'Central: foto do projeto')
      const criou = base ? await git(['worktree', 'add', '-q', '-b', ramo, copia, base], topo) : undefined
      emAndamento.delete(vaga)
      if (!base || !criou || criou.exitCode !== 0) {
        await update($, trabalhos, trocar(trabalho.id, { estado: 'falhou', passo: '', nota: 'não deu para criar a cópia' }))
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
      const r = await executar(trabalho, vaga, copia, argv, `${prefacioParalelo(copia, trabalho.pasta)}\n${item.pedido}`)

      // Guarda o que o agente mudou como um commit no ramo da cópia, e apaga a cópia.
      await update($, trabalhos, trocar(trabalho.id, { passo: 'guardando as mudanças' }))
      await git(['add', '-A'], copia)
      const temMudanca = (await git(['diff', '--cached', '--quiet', base], copia)).exitCode === 1
      let agente: string | undefined
      if (temMudanca && !r.isCancelado) {
        const salvou = await git(['commit', '-q', '-m', `Central: ${trabalho.resumo}`], copia)
        if (salvou.exitCode === 0) agente = (await git(['rev-parse', 'HEAD'], copia)).stdout.trim()
      }
      await git(['worktree', 'remove', '--force', copia], topo)
      if (!agente) await git(['branch', '-D', ramo], topo)

      const nota = r.isCancelado
        ? 'cancelado, nada foi juntado'
        : agente
          ? 'esperando para juntar ao projeto'
          : temMudanca
            ? 'não deu para guardar as mudanças'
            : 'não mudou nenhum arquivo'
      await update($, trabalhos, trocar(trabalho.id, { estado: r.estado, passo: '', nota, aguardaVoce: r.estado === 'pronto' && pareceQuePergunta(r.resposta ?? '') }))

      if (agente) {
        const juncao: Pedido = { ...item, juntar: { topo, base, agente, ramo } }
        if (emAndamento.has(trabalho.pasta)) {
          filas.set(trabalho.pasta, [...(filas.get(trabalho.pasta) ?? []), juncao])
        } else {
          void juntar(juncao)
        }
      }

      if (r.isCancelado) return
      avisar(`${trabalho.nome} (paralelo)`, r.estado === 'pronto' ? 'Terminou o pedido.' : 'O pedido não terminou.')
      const depois = agente
        ? 'As mudanças dele vão ser juntadas ao projeto assim que a pasta original estiver livre.'
        : 'Ele não mudou nenhum arquivo.'
      await repassar(
        r.estado === 'pronto'
          ? `[Resposta do projeto ${trabalho.nome}, agente paralelo] Um agente paralelo terminou o pedido "${trabalho.resumo}" numa cópia separada do projeto. Resposta dele:\n\n${r.resposta}\n\n${depois}\n\nRepasse isso ao usuário.`
          : textoDeFalha(trabalho.nome, trabalho.resumo, r.resposta, r.erros) + `\n${depois}`,
      )
      if (terminouBem({ estado: r.estado, nota })) await fecharSala(trabalho.id)
    }

    // Junta o trabalho de um agente paralelo à pasta original, num merge de três
    // vias: a foto de onde a cópia partiu, o que o agente fez e o projeto agora.
    // Nada vira commit no projeto: as mudanças ficam como não salvas, ao lado das outras.
    const juntar = async (item: Pedido) => {
      const { trabalho } = item
      const j = item.juntar
      if (!j) return
      emAndamento.set(trabalho.pasta, { id: trabalho.id, pasta: trabalho.pasta, parar: () => undefined })
      await update($, trabalhos, trocar(trabalho.id, { estado: 'juntando', nota: 'juntando ao projeto' }))

      const gitdir = (await git(['rev-parse', '--path-format=absolute', '--git-common-dir'], j.topo)).stdout.trim()
      const agora = await fotografar(j.topo, `${gitdir}/central-${trabalho.id}-agora.idx`, 'Central: projeto agora')
      const mesclou = agora
        ? await git(['merge-tree', '--write-tree', `--merge-base=${j.base}`, agora, j.agente], j.topo)
        : undefined

      if (agora && mesclou && mesclou.exitCode === 0) {
        const arvore = mesclou.stdout.split('\n')[0]?.trim() ?? ''
        const mudou = await git(['diff', '--name-status', '-z', '--no-renames', agora, arvore], j.topo)
        const mudancas = lerMudancas(mudou.stdout)
        const indice = `${gitdir}/central-${trabalho.id}-novo.idx`
        await git(['read-tree', arvore], j.topo, { GIT_INDEX_FILE: indice })
        const escrever = mudancas.filter(m => m.status !== 'D').map(m => m.caminho)
        if (escrever.length > 0) {
          await git(['checkout-index', '-f', '--', ...escrever], j.topo, { GIT_INDEX_FILE: indice })
        }
        for (const m of mudancas.filter(m => m.status === 'D')) await apagarArquivo(`${j.topo}/${m.caminho}`)
        await apagarArquivo(indice)
        await git(['branch', '-D', j.ramo], j.topo)

        emAndamento.delete(trabalho.pasta)
        await update($, trabalhos, trocar(trabalho.id, { estado: 'pronto', nota: 'juntado ao projeto' }))
        await update($, atividade, anotar(trabalho.id, '🔀 mudanças juntadas ao projeto'))
        try {
          await repassar(
            `[Junção no projeto ${trabalho.nome}] As mudanças do agente paralelo (pedido "${trabalho.resumo}") foram juntadas ao projeto sem conflito. Avise o usuário em uma linha.`,
          )
        } finally {
          await fecharSala(trabalho.id)
          proximoDaFila(trabalho.pasta)
        }
        return
      }

      // Conflito: o agente principal do projeto junta à mão, com calma.
      emAndamento.delete(trabalho.pasta)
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
      }
      await update($, trabalhos, lista => [...lista.filter(t => t.id !== trabalho.id), juntador])
      void rodar({
        trabalho: juntador,
        isNovaConversa: false,
        isParalelo: false,
        pedido: [
          `Um agente paralelo terminou o pedido "${trabalho.resumo}" numa cópia separada deste projeto,`,
          'mas as mudanças dele batem em partes que também mudaram aqui, e a central não conseguiu juntar sozinha.',
          `As mudanças dele estão no commit ${j.agente} (branch ${j.ramo}), feitas a partir do commit ${j.base}.`,
          `Veja o que ele mudou com: git diff ${j.base} ${j.agente}`,
          'Incorpore essas mudanças ao projeto com cuidado, mantendo também as mudanças que já estão aqui. Não faça commit.',
          `No fim, apague a branch com: git branch -D ${j.ramo}`,
          'Se não for seguro juntar alguma parte, não junte e diga qual parte ficou de fora.',
        ].join('\n'),
      })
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
                    message: { type: 'user', content: [{ type: 'text', text: avisoDaChamada(await read($, projetoAtual)) }] },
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

    const falarAlto = async (texto: string) => {
      isFalando = true
      await $.fs.write(ESTADO_DA_VOZ, 'falando')
      await update($, chamada, (c): Chamada => ({ ...c, estado: 'falando' }))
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
      await $.fs.write(ESTADO_DA_VOZ, 'ouvindo')
      if (ouvido) await update($, chamada, (c): Chamada => ({ ...c, estado: 'ouvindo' }))
      isFalando = false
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

    await atualizarProjetos()
    await atualizarCampanha()
    const salvo = await $.store.get('modo')
    if (salvo === 'sugerir' || salvo === 'trocar') await update($, modo, () => salvo)
    const ajustesSalvos = (await $.store.get('ajustes')) as Partial<Ajustes> | undefined
    if (ajustesSalvos) await update($, ajustes, a => ({ ...a, ...ajustesSalvos }))
    const audioSalvo = (await $.store.get('audio')) as Partial<Audio> | undefined
    if (audioSalvo) audioAtual = await update($, audio, a => ({ ...a, ...audioSalvo }))
    const duracoesSalvas = (await $.store.get('duracoes')) as Record<string, number[]> | undefined
    if (duracoesSalvas) await update($, duracoes, () => duracoesSalvas)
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

    // Quem já foi avisado como PARADO (some da lista quando volta a trabalhar ou termina).
    const jaAvisadoParado = new Set<string>()
    const vigiarParados = async () => {
      const agora = Date.now()
      const lista = await read($, trabalhos)
      const parados = lista.filter(t => estaParado(t, agora))
      for (const id of [...jaAvisadoParado]) if (!parados.some(t => t.id === id)) jaAvisadoParado.delete(id)
      for (const t of parados) {
        if (jaAvisadoParado.has(t.id)) continue
        jaAvisadoParado.add(t.id)
        const min = minutosParado(t, agora)
        avisar(t.nome, `PARADO há ${min} min`)
        await repassar(
          `[ALERTA PARADO da central] O agente do projeto ${t.nome} está sem fazer nada há ${min} minutos (último passo: ${t.passo || 'nenhum'}). Pedido: "${t.resumo}". Pode estar travado, esperando uma ferramenta lenta ou ter perdido a sessão. Avise o usuário agora em uma linha e confira o andamento (andamento_dos_projetos) e os arquivos do projeto. Não gaste nada nem mande refazer sem a aprovação dele.`,
        )
      }
    }

    // O relógio da central: começa os pedidos novos, faz a sugestão de modelo
    // e, a cada 5 segundos, relê a pasta para pegar projeto novo.
    let tique = 0
    $.clock.every(1000, () => {
      tique += 1
      while (novos.length > 0) {
        const item = novos.shift()
        if (!item) break
        const isOcupado = emAndamento.has(item.trabalho.pasta)
        if (isOcupado && item.isParalelo) void rodarParalelo(item)
        else if (isOcupado) filas.set(item.trabalho.pasta, [...(filas.get(item.trabalho.pasta) ?? []), item])
        else void rodar(item)
      }
      if (paraSugerir !== undefined) {
        const texto = paraSugerir
        paraSugerir = undefined
        void sugerir(texto)
      }
      if (tique % 5 === 0) void atualizarProjetos()
      // O andamento da campanha anda na tela a cada 3 segundos.
      if (tique % 3 === 0) void atualizarCampanha()
      // Agente sem sinal há mais de 5 minutos: avisa uma vez (na tela e para o Claude repassar).
      if (tique % 10 === 0) void vigiarParados()
      // O contador da memória curta anda na tela a cada 20 segundos.
      if (tique % 20 === 0) void update($, relogio, () => tique)
      const passosPendentes = paraSugerirPassos.pop()
      paraSugerirPassos.length = 0
      if (passosPendentes) void gerarPassos(passosPendentes.pedido, passosPendentes.resposta)

      // A chamada: liga ou desliga o ouvido, e fala as respostas na ordem.
      if (querChamada && !ouvido) ligarOuvido()
      if (!querChamada && ouvido) ouvido.parar()
      if (!querChamada) paraFalar.length = 0
      const proximaFala = !isFalando && ouvido ? paraFalar.shift() : undefined
      if (proximaFala) void falarAlto(proximaFala)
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
      description: 'Lista os projetos do usuário (nome e pasta) e diz quais estão trabalhando agora.',
      isDeferred: false,
    })
    await $.tool.register({
      name: 'andamento_dos_projetos',
      description:
        'Diz o que cada agente está fazendo agora, com as últimas coisas que ele fez e escreveu. Com `projeto`, mostra só os agentes daquele projeto.',
      inputSchema: {
        type: 'object',
        properties: { projeto: { type: 'string', description: 'Nome da pasta do projeto. Vazio para todos.' } },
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
        'Tira da sala os agentes que já terminaram, quando o usuário disser que já viu ou finalizou. Com `projeto`, só os daquele projeto. Não mexe em quem ainda trabalha nem em quem espera para juntar as mudanças.',
      inputSchema: {
        type: 'object',
        properties: { projeto: { type: 'string', description: 'Nome da pasta do projeto. Vazio para todos os que terminaram.' } },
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
      name: 'central',
      description: 'Abre o painel da central: modelo, projetos e uso do plano',
    })
    await $.command.register({
      name: 'alternar-modelo',
      description: 'Alterna entre só sugerir o modelo e trocar o modelo sozinho a cada pedido',
    })
    // No terminal largo o painel já abre ao lado da conversa.
    void $.ui.open({ id: PAINEL, title: 'Central', columns: 56 })
    isPronta = true
    return iniciado
  })

  on('command.run', { command: 'central' }, async $ => {
    const aberto = await $.ui.open({ id: PAINEL, title: 'Central', columns: 56 })
    return { text: aberto.isPlaced ? 'Painel da central aberto.' : 'Esta tela não mostra painéis. Use a central pelo terminal.' }
  })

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
    if (ehFilho || e.agentId !== undefined) return fim

    const isAssinatura = (await read($, uso)).length > 0
    const agora = await $.clock.now()
    await update($, memoria, () => agora + (isAssinatura ? UMA_HORA : CINCO_MINUTOS))
    await update($, passoDaCentral, () => '')
    await update($, aguardando, () => e.reason === 'answer' && pareceQuePergunta(fim.text ?? ''))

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

  // Marca o modelo de cada turno: o escolhido para o pedido, ou o Sonnet para
  // repassar a resposta de um projeto. Só vale na troca automática.
  on('turn.start', async ($, e, next) => {
    if (ehFilho || e.agentId !== undefined) return next(e)
    await update($, aguardando, () => false)
    const isTrocando = (await read($, modo)) === 'trocar'
    turno = { id: e.turnId, modelo: ehRepasse(e.text) ? (isTrocando ? MODELO_ID.sonnet : undefined) : modeloPedido }
    modeloPedido = undefined
    return next(e)
  })

  on('turn.step', async function* ($, e, next) {
    if (ehFilho || e.agentId !== undefined || !turno?.modelo || turno.id !== e.turnId) return yield* next(e)
    return yield* next({ ...e, model: turno.modelo })
  })

  on('tool.call', { tool: 'mcp__central__enviar_para_projeto' }, async ($, e) => {
    const entrada = e as unknown as {
      projeto?: string
      pedido?: string
      em_paralelo?: boolean
      modelo?: string
      nova_conversa?: boolean
    }
    if (!isPronta) return { deny: 'A central ainda não terminou de iniciar. Tente de novo.' }
    if (!entrada.pedido) return { deny: 'Faltou o pedido.' }
    const nomeDoProjeto = entrada.projeto?.trim() || (await read($, projetoAtual))
    if (!nomeDoProjeto) {
      return { deny: 'Nenhum projeto foi citado nem escolhido no painel. Pergunte ao usuário qual é o projeto.' }
    }

    let achado: Projeto | { erro: string }
    if (ehCaminho(nomeDoProjeto)) {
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
      resumo: curto(entrada.pedido.replace(/\s+/g, ' ').trim(), 80),
      isParalelo,
      nota: '',
    }
    const isOcupado = emAndamento.has(achado.pasta) || novos.some(n => n.trabalho.pasta === achado.pasta)
    novos.push({
      trabalho,
      pedido: entrada.pedido,
      modelo: entrada.modelo,
      isNovaConversa: entrada.nova_conversa === true,
      isParalelo,
    })
    await update($, trabalhos, lista => [...lista, trabalho])

    return {
      result: !isOcupado
        ? `Pedido entregue ao Claude do projeto ${achado.nome}. Ele trabalha sozinho; a resposta chega aqui quando terminar. Não espere por ela: avise o usuário e siga.`
        : isParalelo
          ? `O projeto ${achado.nome} já tem um agente trabalhando. Um agente paralelo começou numa cópia separada do projeto; quando terminar, as mudanças dele são juntadas ao projeto. A resposta chega aqui.`
          : `O projeto ${achado.nome} ainda está num pedido anterior. Este entrou na fila e começa logo depois. Se for independente do que está rodando, dá para mandar de novo com em_paralelo.`,
    }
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
    const linhas = projetos.map(p => {
      const agentes = ativos.filter(t => t.pasta === p.pasta).length
      const marcas = [
        agentes > 0 ? `${agentes} ${agentes > 1 ? 'agentes trabalhando' : 'agente trabalhando'}` : '',
        sessoes[p.pasta] ? 'já tem conversa' : '',
      ].filter(Boolean)
      return `- ${p.nome}: ${p.pasta}${marcas.length ? ` (${marcas.join(', ')})` : ''}`
    })
    return { result: linhas.join('\n') || 'Nenhum projeto encontrado.' }
  })

  on('tool.call', { tool: 'mcp__central__andamento_dos_projetos' }, async ($, e) => {
    const filtro = String((e as unknown as { projeto?: string }).projeto ?? '').trim()
    const tudo = await read($, atividade)
    const lista = (await read($, trabalhos)).filter(t => !filtro || normalizar(t.nome).includes(normalizar(filtro)))
    if (lista.length === 0) return { result: 'Nenhum agente na sala agora.' }
    return {
      result: lista
        .map(t => {
          const titulo = `- ${t.nome} (${t.isParalelo ? 'agente paralelo' : 'agente principal'}): ${t.estado}${t.nota ? `, ${t.nota}` : ''}. Pedido: "${t.resumo}"`
          const feito = (tudo[t.id] ?? []).slice(-6).map(l => `    ${l}`)
          return [titulo, ...feito].join('\n')
        })
        .join('\n'),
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
    const saem = (await read($, trabalhos)).filter(
      t =>
        !ehAtivo(t) &&
        t.nota !== 'esperando para juntar ao projeto' &&
        (!filtro || normalizar(t.nome).includes(normalizar(filtro))),
    )
    if (saem.length === 0) return { result: 'Nenhum agente terminado para tirar da sala.' }
    const ids = saem.map(t => t.id)
    await update($, trabalhos, atuais => atuais.filter(t => !ids.includes(t.id)))
    await update($, atividade, tudo => Object.fromEntries(Object.entries(tudo).filter(([id]) => !ids.includes(id))))
    return { result: `Tirei da sala: ${saem.map(t => t.nome + (t.isParalelo ? ' (paralelo)' : '')).join(', ')}.` }
  })

  // Toda ferramenta que a central usa passa aqui: no modo zen, vira o passo
  // que a faixa mostra; e mudança em arquivo de projeto vai pelo Claude do projeto.
  on('tool.call', async ($, e, next) => {
    if (ehFilho) return next(e)
    if (e.agentId === undefined && (await read($, ajustes)).zen) {
      await update($, passoDaCentral, () => descreverPasso(e.tool, e as unknown as Record<string, unknown>))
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
    if (ehFilho || e.origin.kind === 'plugin' || e.isMeta || e.command || texto.length < 3) return next(e)
    const modoAtual = await read($, modo)
    const atual = await read($, projetoAtual)
    const liga = await read($, ajustes)
    const temTela = (await $.session.surfaces()).length > 0
    const contexto = [
      ...(e.context ?? []),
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

  // A faixa acima da caixa de mensagem: com o painel na tela, só os agentes
  // trabalhando; sem ele, também o modelo e o uso do plano.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (ehFilho || e.props.hasSurvey) return next(e)
    const { Box, Button, Text } = $.ui.resolve(e)
    const lista = await read($, trabalhos)
    const isPainelNaTela = (await $.ui.panes()).some(p => p.id === PAINEL && p.isShown)
    const ativos = lista.filter(ehAtivo)
    const comProblema = lista.filter(t => t.estado === 'falhou')
    await read($, relogio)
    const memoriaCurta = textoDaMemoria(await read($, memoria))
    const passos = await read($, proximos)
    const liga = await read($, ajustes)
    const passoAgora = await read($, passoDaCentral)
    const isMelhorando = await read($, melhorando)
    const historico = await read($, duracoes)

    // A linha de cima, sempre: o melhorador de pedido, a memória curta e, no
    // modo zen, o que a central está fazendo.
    const topo = (
      <Box flexDirection="row" columnGap={2}>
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
              const atual = await read($, projetoAtual)
              const instrucoes =
                atual && (await $.fs.exists(`${raiz}/${atual}/CLAUDE.md`))
                  ? String(await $.fs.read(`${raiz}/${atual}/CLAUDE.md`)).slice(0, 4000)
                  : ''
              const r = await $.model.complete(pedidoDeMelhora(rascunho, atual, instrucoes))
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
        {ativos
          .filter(t => t.estado === 'trabalhando' && t.iniciadoEm !== undefined)
          .slice(0, 2)
          .map(t => (
            <Text key={`barra:${t.id}`} color="success" wrap="truncate-end">
              {t.nome.length > 16 ? `${t.nome.slice(0, 15)}…` : t.nome} {barraEmTexto(t, Date.now(), historico)}
            </Text>
          ))}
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
    const linhaComProblema = (t: Trabalho) => (
      <Text key={`problema:${t.id}`} bold color="error" wrap="truncate-end">
        ✗ {t.nome}
        {t.isParalelo ? ' (paralelo)' : ''}: estou com problemas
      </Text>
    )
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

    // Com o painel na tela, a faixa fica enxuta: o resto está no painel.
    if (isPainelNaTela) {
      return (
        <Box flexDirection="column">
          {topo}
          {linhaDePassos}
          {ativos.map(linhaDoAgente)}
          {comProblema.map(linhaComProblema)}
        </Box>
      )
    }

    const dica = await read($, sugestao)
    const modoAtual = await read($, modo)
    const plano = janelasDoPlano(await read($, uso))
    return (
      <Box flexDirection="column">
        {topo}
        {linhaDePassos}
        {dica && (
          <Text color={COR_MODELO[dica.modelo]} wrap="truncate-end">
            {fraseModelo(dica, modoAtual, m => NOME_MODELO[m])}
          </Text>
        )}
        {lista.slice(-6).map(t => (t.estado === 'falhou' ? linhaComProblema(t) : linhaDoAgente(t)))}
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

  // O painel grande ao lado da conversa.
  on('ui.render', { component: 'Pane', requestId: PAINEL }, async ($, e) => {
    const { Box, Button, Link, Text } = $.ui.resolve(e)
    const lista = await read($, trabalhos)
    const andamento = await read($, campanha)
    const feito = await read($, atividade)
    // Lê o relógio para a barra andar a cada 20 segundos.
    await read($, relogio)
    const dica = await read($, sugestao)
    const modoAtual = await read($, modo)
    const plano = janelasDoPlano(await read($, uso))
    const nomes = await read($, nomesDosProjetos)
    const atual = await read($, projetoAtual)
    const ligacao = await read($, chamada)
    const somEscolhido = await read($, audio)
    const somDisponivel = await read($, aparelhos)
    const trocarAudio = (campo: keyof Audio) => async (valor: string) => {
      const novo = await update($, audio, a => ({ ...a, [campo]: campo === 'voz' ? valor : valor || null }))
      await $.store.set('audio', novo)
      aplicarAudio(novo)
    }
    // As listas de escolha do áudio. O terminal antigo e o celular podem não ter
    // lista de escolha: aí fica só o nome do que está valendo.
    const opcoesDe = (nomes: readonly string[]) => [
      { value: '', label: PADRAO },
      ...nomes.map(nome => ({ value: nome, label: nome })),
    ]
    const liga = await read($, ajustes)
    const passos = await read($, proximos)
    await read($, relogio)
    const memoriaCurta = textoDaMemoria(await read($, memoria))
    const alternar = (chave: keyof Ajustes) => async () => {
      const novos = await update($, ajustes, a => ({ ...a, [chave]: !a[chave] }))
      await $.store.set('ajustes', novos)
      if (chave === 'proximos' && !novos.proximos) await update($, proximos, () => [])
    }
    // A explicação simples, apagadinha, embaixo de cada função.
    const explica = (texto: string) => (
      <Text dimColor italic wrap="wrap">
        {'   '}
        {texto}
      </Text>
    )
    const chave = (qual: keyof Ajustes, tecla: string) => (
      <Box flexDirection="column">
        <Button key={`ajuste:${qual}`} plain hotkey={tecla} onPress={alternar(qual)}>
          <Text color={liga[qual] ? 'success' : undefined} dimColor={!liga[qual]}>
            {liga[qual] ? '●' : '○'} {NOME_DO_AJUSTE[qual]}
          </Text>
        </Button>
        {explica(EXPLICA[qual])}
      </Box>
    )
    const isEmChamada = ligacao.estado !== 'desligada' && ligacao.estado !== 'erro'
    const outros = lista.filter(t => !nomes.includes(t.nome))
    // Ao vivo: os agentes do projeto escolhido; sem escolha, os que estão trabalhando.
    const aoVivo = (atual ? lista.filter(t => t.nome === atual) : lista.filter(t => ehAtivo(t) || t.estado === 'falhou')).slice(-4).reverse()

    const escolher = (novo: Modo) => async () => {
      await update($, modo, () => novo)
      await $.store.set('modo', novo)
    }
    // Clicar no projeto escolhido tira a escolha.
    const escolherProjeto = (nome: string) => async () => {
      const novo = (await read($, projetoAtual)) === nome ? null : nome
      await update($, projetoAtual, () => novo)
      if (novo) await $.store.set(`projetoAtual:${raiz}`, novo)
      else await $.store.delete(`projetoAtual:${raiz}`)
    }
    const opcao = (valor: Modo, rotulo: string, tecla: string) => {
      const isEscolhida = modoAtual === valor
      return (
        <Box flexDirection="column">
          <Button key={valor} plain hotkey={tecla} onPress={escolher(valor)}>
            <Text color={isEscolhida ? 'success' : undefined} dimColor={!isEscolhida}>
              {isEscolhida ? '●' : '○'} {rotulo}
            </Text>
          </Button>
          {explica(EXPLICA[valor])}
        </Box>
      )
    }
    const situacaoDoProjeto = (nome: string) => {
      const ativos = lista.filter(t => t.nome === nome && ehAtivo(t))
      if (ativos.length > 1) return { texto: ` ⏳ ${ativos.length} agentes`, cor: 'suggestion' as const }
      const ultimo = ativos[0] ?? lista.filter(t => t.nome === nome).at(-1)
      if (!ultimo) return undefined
      const detalhe = ultimo.estado === 'trabalhando' && ultimo.passo ? ultimo.passo : ultimo.estado
      return { texto: ` ${MARCA[ultimo.estado]} ${detalhe}`, cor: COR_ESTADO[ultimo.estado] }
    }

    // Quem terminou fica na sala até o usuário finalizar. Quem ainda espera
    // para juntar as mudanças ao projeto não sai antes da hora.
    const finalizaveis = lista.filter(t => !ehAtivo(t) && t.nota !== 'esperando para juntar ao projeto')
    const finalizar = (ids: string[]) => async () => {
      await update($, trabalhos, atuais => atuais.filter(t => !ids.includes(t.id)))
      await update($, atividade, tudo => Object.fromEntries(Object.entries(tudo).filter(([id]) => !ids.includes(id))))
    }
    const botoesDeFinalizar =
      finalizaveis.length === 0 ? null : (
        <Box flexDirection="column">
          <Text dimColor>Terminaram. Finalize para tirar da sala:</Text>
          <Box flexDirection="row" flexWrap="wrap" columnGap={1}>
            {finalizaveis.map(t => (
              <Button
                key={`fim:${t.id}`}
                onPress={finalizar([t.id])}
                label={`${MARCA[t.estado]} ${t.nome}${t.isParalelo ? ' (paralelo)' : ''}`}
              />
            ))}
            {finalizaveis.length > 1 && (
              <Button
                key="fim:todos"
                variant="primary"
                onPress={finalizar(finalizaveis.map(t => t.id))}
                label="Finalizar todos"
              />
            )}
          </Box>
        </Box>
      )

    // A escolha do áudio da chamada. Um aparelho que sumiu (desconectado) volta ao padrão.
    const valorDe = (nome: string | null, nomes: readonly string[]) => (nome && nomes.includes(nome) ? nome : '')
    let seletorDeAudio
    if (e.surface === 'mobile') {
      seletorDeAudio = explica(
        `Microfone: ${somEscolhido.microfone ?? PADRAO} · saída: ${somEscolhido.saida ?? PADRAO} · voz: ${VOZES.find(v => v.value === somEscolhido.voz)?.label ?? somEscolhido.voz}`,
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
            label="Saída de som: "
            options={opcoesDe(somDisponivel.saidas)}
            value={valorDe(somEscolhido.saida, somDisponivel.saidas)}
            onSelect={trocarAudio('saida')}
          />
          <Select key="audio:voz" label="Voz: " options={VOZES} value={somEscolhido.voz} onSelect={trocarAudio('voz')} />
          {explica(EXPLICA.audio)}
        </Box>
      )
    }

    // A sala com os bonequinhos. O terminal não desenha figuras: lá a sala é
    // uma lista com um bonequinho por agente.
    const descricao = lista.length
      ? `Sala da central: ${lista.map(t => `${t.nome}${t.isParalelo ? ' (paralelo)' : ''}, ${t.passo || t.estado}`).join('; ')}`
      : 'Sala da central: nenhum agente nos projetos agora.'
    const isAguardando = await read($, aguardando)
    let sala
    if (e.surface === 'terminal') {
      sala = (
        <Box flexDirection="column">
          <Text bold>Sala</Text>
          {lista.length === 0 && <Text dimColor>Nenhum agente nos projetos agora.</Text>}
          {lista.map(t => (
            <Text key={`sala:${t.id}`} color={estaParado(t, Date.now()) ? 'error' : COR_ESTADO[t.estado]} wrap="truncate-end">
              {ehAtivo(t) ? '🧑‍💻' : t.estado === 'pronto' ? '🙋' : '🧍'} {t.nome}
              {t.isParalelo ? ' (paralelo)' : ''}
              {t.estado === 'falhou' ? (
                <Text bold color="error"> ⚠ estou com problemas</Text>
              ) : estaParado(t, Date.now()) ? (
                <Text bold> ⚠ PARADO há {minutosParado(t, Date.now())} min</Text>
              ) : (
                <Text dimColor> {t.passo || t.nota || t.estado}</Text>
              )}
            </Text>
          ))}
        </Box>
      )
    } else {
      const { Svg } = $.ui.resolve(e)
      sala = (
        <Svg
          key="sala"
          source={desenharSala(lista, true, isEmChamada ? FALA_DA_CHAMADA[ligacao.estado] : undefined, undefined, isAguardando, await read($, duracoes)).svg}
          alt={descricao}
          isInteractive
        />
      )
    }

    return (
      <Box flexDirection="column" gap={1}>
        <Box flexDirection="column">
          <Text bold color="claude">
            ◆ {nomeDaCentral}
          </Text>
          <Text
            dimColor={!plano.some(j => j.sobra <= 20)}
            color={plano.some(j => j.sobra <= 20) ? 'warning' : undefined}
            wrap="truncate-end"
          >
            plano: {plano.length ? plano.map(j => j.texto).join(' · ') : 'aparece depois da primeira resposta'}
          </Text>
          {explica(EXPLICA.plano)}
        </Box>

        {(liga.chamada || isEmChamada) && (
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
            {ligacao.estado === 'erro' && <Text color="error">A chamada caiu. Ligue de novo.</Text>}
          </Box>
          {isEmChamada && ligacao.ouvido && (
            <Text dimColor wrap="truncate-end">
              você: {ligacao.ouvido}
            </Text>
          )}
          {explica(EXPLICA.chamada)}
          {seletorDeAudio}
        </Box>
        )}

        <Box flexDirection="column">
          {sala}
          {explica(EXPLICA.sala)}
        </Box>

        <Box flexDirection="column">
          <Text bold>Ao vivo{atual ? ` · ${atual}` : ''}</Text>
          {explica(EXPLICA.aoVivo)}
          {aoVivo.length === 0 && (
            <Text dimColor>{atual ? 'Nenhum agente neste projeto agora.' : 'Nenhum agente trabalhando agora.'}</Text>
          )}
          {aoVivo.map(t => (
            <Box key={t.id} flexDirection="column">
              <Text color={COR_ESTADO[t.estado]} wrap="truncate-end">
                {MARCA[t.estado]} {atual ? '' : `${t.nome} · `}
                {t.isParalelo ? 'paralelo' : 'principal'}: {t.resumo}
              </Text>
              {t.estado === 'falhou' && (
                <Text bold color="error" wrap="truncate-end">
                  {'  '}⚠ estou com problemas
                </Text>
              )}
              {t.nota && (
                <Text dimColor wrap="truncate-end">
                  {'  '}
                  {t.nota}
                </Text>
              )}
              {(feito[t.id] ?? []).slice(-6).map((linha, i) => (
                <Text key={`${t.id}:${i}`} dimColor wrap="truncate-end">
                  {'  '}
                  {linha}
                </Text>
              ))}
            </Box>
          ))}
        </Box>
        {botoesDeFinalizar}

        {andamento && (
          <Box flexDirection="column">
            <Text bold color="claude">
              🛍 {andamento.titulo || 'Campanha'}
            </Text>
            <Text color={COR_AGORA[andamento.agora.estado]} wrap="wrap">
              {MARCA_AGORA[andamento.agora.estado]} {andamento.agora.texto || 'Sem atividade registrada.'}
            </Text>
            {andamento.progresso && (
              <Text color="success" wrap="truncate-end">
                {'  '}
                {barraDeProgresso(andamento.progresso.feito, andamento.progresso.total)} {andamento.progresso.feito}/{andamento.progresso.total}
                {andamento.progresso.rotulo ? ` · ${andamento.progresso.rotulo}` : ''}
              </Text>
            )}
          </Box>
        )}

        <Box flexDirection="column">
          <Text bold>Modelo</Text>
          {explica(EXPLICA.modelo)}
          {dica ? (
            <Text color={COR_MODELO[dica.modelo]}>{fraseModelo(dica, modoAtual, m => NOME_MODELO[m])}</Text>
          ) : (
            <Text dimColor>A sugestão aparece no seu próximo pedido.</Text>
          )}
          {opcao('sugerir', 'Só sugerir', '1')}
          {opcao('trocar', 'Trocar sozinho a cada pedido', '2')}
        </Box>

        <Box flexDirection="column">
          <Text bold>Ajustes</Text>
          {chave('simples', '4')}
          {chave('proximos', '5')}
          {chave('zen', '6')}
          {chave('chamada', '7')}
          <Text dimColor={!memoriaCurta?.isVencida} color={memoriaCurta?.isVencida ? 'warning' : undefined}>
            {memoriaCurta?.texto ?? '🧠 memória curta: começa a contar depois da primeira resposta'}
          </Text>
          {explica(EXPLICA.memoria)}
          <Text>✨ Melhorar pedido</Text>
          {explica(EXPLICA.melhorar)}
        </Box>

        {passos.length > 0 && (
          <Box flexDirection="column">
            <Text bold>Próximos passos</Text>
            <Text dimColor>Clique para pôr na caixa, revisar e enviar.</Text>
            {passos.map((passo, i) => (
              <Button key={`painel-passo:${i}`} plain onPress={() => void $.prompt.fill({ text: passo, mode: 'replace' })}>
                <Text color="suggestion">
                  {i + 1}. {passo}
                </Text>
              </Button>
            ))}
          </Box>
        )}

        <Box flexDirection="column">
          <Text bold>Projeto</Text>
          <Text dimColor>{atual ? `Trabalhando em ${atual}. Clique de novo para soltar.` : 'Clique no projeto em que quer trabalhar.'}</Text>
          {nomes.length === 0 && <Text dimColor>Nenhuma pasta em Programação.</Text>}
          {nomes.map(nome => {
            const isAtual = nome === atual
            const situacao = situacaoDoProjeto(nome)
            return (
              <Button key={`projeto:${nome}`} plain onPress={escolherProjeto(nome)}>
                <Text bold={isAtual} color={isAtual ? 'claude' : undefined} dimColor={!isAtual && !situacao}>
                  {isAtual ? '●' : '○'} {nome}
                </Text>
                <Text color={situacao?.cor}>{situacao?.texto ?? ''}</Text>
              </Button>
            )
          })}
        </Box>

        {outros.length > 0 && (
          <Box flexDirection="column">
            <Text bold>Outros pedidos</Text>
            {outros.map(t => (
              <Text key={t.id} color={COR_ESTADO[t.estado]} wrap="truncate-end">
                {MARCA[t.estado]} {t.nome}: {t.resumo}
              </Text>
            ))}
          </Box>
        )}

        <Text dimColor>1 e 2: modo do modelo · 3: chamada (se ligada) · 4, 5, 6 e 7: ajustes · /central reabre este painel</Text>
      </Box>
    )
  })
}
