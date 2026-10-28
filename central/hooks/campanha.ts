import type { Campanha, CaminhoDaCampanha } from '../types'

// O arquivo que o Claude grava na pasta da central com o andamento de uma campanha.
export const ARQUIVO_DA_CAMPANHA = '.claude/campanha.json'

const ESTADOS = ['fazendo', 'esperando', 'parado'] as const
const STATUS = ['pronto', 'andando', 'esperando', 'problema'] as const
const PASSOS = ['ok', 'run', 'wait', ''] as const

const texto = (valor: unknown, max = 400): string => (typeof valor === 'string' ? valor.slice(0, max) : '')
const lista = (valor: unknown): unknown[] => (Array.isArray(valor) ? valor : [])
const objeto = (valor: unknown): Record<string, unknown> =>
  typeof valor === 'object' && valor !== null && !Array.isArray(valor) ? (valor as Record<string, unknown>) : {}
const inteiro = (valor: unknown): number => (typeof valor === 'number' && Number.isFinite(valor) ? Math.max(0, Math.floor(valor)) : 0)
const escolher = <T extends string>(valor: unknown, validos: readonly T[], padrao: T): T =>
  typeof valor === 'string' && (validos as readonly string[]).includes(valor) ? (valor as T) : padrao

// Lê o arquivo da campanha. Arquivo com defeito vira nada: a central não mostra o bloco.
// Só entram links https, porque o texto do arquivo não é de confiança.
export const lerCampanha = (bruto: string): Campanha | null => {
  let dado: unknown
  try {
    dado = JSON.parse(bruto)
  } catch {
    return null
  }
  if (typeof dado !== 'object' || dado === null || Array.isArray(dado)) return null
  const raiz = objeto(dado)
  const agora = objeto(raiz.agora)
  const prog = objeto(raiz.progresso)
  const total = inteiro(prog.total)
  const caminhos: CaminhoDaCampanha[] = lista(raiz.caminhos)
    .slice(0, 12)
    .map(item => {
      const c = objeto(item)
      return {
        titulo: texto(c.titulo, 120),
        plataforma: texto(c.plataforma, 60),
        status: escolher(c.status, STATUS, 'andando'),
        resumo: texto(c.resumo),
        passos: lista(c.passos)
          .slice(0, 12)
          .map(p => ({ n: texto(objeto(p).n, 60), s: escolher(objeto(p).s, PASSOS, '') })),
        links: lista(c.links)
          .slice(0, 8)
          .map(l => ({ t: texto(objeto(l).t, 80), u: texto(objeto(l).u, 2000) }))
          .filter(l => l.u.startsWith('https://')),
        custo: texto(c.custo, 120),
      }
    })
  return {
    titulo: texto(raiz.titulo, 120),
    agora: {
      estado: escolher(agora.estado, ESTADOS, 'fazendo'),
      texto: texto(agora.texto, 200),
      detalhe: texto(agora.detalhe),
      atualizado: texto(agora.atualizado, 40),
    },
    progresso: total > 0 ? { feito: Math.min(inteiro(prog.feito), total), total, rotulo: texto(prog.rotulo, 120) } : null,
    caminhos,
    custos: lista(raiz.custos)
      .slice(0, 10)
      .map(x => ({ t: texto(objeto(x).t, 120), v: texto(objeto(x).v, 60) })),
    pendente: lista(raiz.pendente)
      .slice(0, 10)
      .map(x => texto(x, 240))
      .filter(x => x !== ''),
  }
}
