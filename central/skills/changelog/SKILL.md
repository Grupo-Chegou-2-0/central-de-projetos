---
name: changelog
description: Padrão de changelog do time para qualquer projeto, com o CHANGELOG.md em linguagem simples e versões 🧪 Teste e ✅ Oficial. Use SEMPRE ao terminar qualquer pedido que mudou o projeto (todo ajuste entra no changelog na hora, como versão de teste) e quando alguém pedir para atualizar o changelog, falar em versão de teste ou versão oficial, disser que finalizou um ajuste ou pedir para oficializar ("atualiza o changelog", "atualiza o changelog para a versão oficial", "passa para a versão oficial", "finalizei", "pode oficializar"). Traz o formato, a numeração, o fluxo de teste para oficial e como salvar, enviar e marcar a versão no GitHub.
---

# Changelog do time

Todo projeto tem um changelog na raiz, `CHANGELOG.md`, que conta em linguagem simples o que mudou em cada versão. Quem lê é quem usa o sistema, não quem programa.

Se você está na central (a conversa que só gerencia os projetos), não mexa em changelog nenhum: mande o pedido ao Claude do projeto.

## Quando entra no changelog

- Ao terminar qualquer pedido que mudou o projeto: o ajuste entra NA HORA, antes de salvar e enviar.
- Quando pedirem para atualizar o changelog.
- Quando falarem em versão de teste ou versão oficial, ou disserem que finalizaram ("finalizei", "versão oficial", "pode oficializar", "passa para a versão oficial", "atualiza o changelog para a versão oficial"). Isso é o pedido de oficializar: veja "Fluxo teste → oficial".
- Mudança sem efeito que a pessoa veja também entra, dita pelo efeito (mais rápido, mais estável, mais seguro).
- Não entra: pedido que não mudou o projeto (pergunta, conferência, leitura) e mudança só nas instruções do Claude, em anotações internas ou no próprio changelog.

## Antes de tudo: o projeto tem processo próprio?

Leia as instruções do projeto (CLAUDE.md e o que ele indicar) e o changelog atual.

- **Processo automático de versão** (por exemplo, o "Padrão Ouro" do funila, que lança versão a cada envio ao main): siga o processo do projeto e não o quebre. Não mude títulos, nomes de seção, numeração nem o formato que o processo lê ou escreve. Do padrão, acrescente só o que não briga com ele: linguagem simples, a área entre colchetes no começo de cada item e a seção ⚠️ Importante quando houver aviso. Na dúvida, não mexa no formato: só escreva os itens.
- **Instruções do projeto que pedem algo a mais** (por exemplo, subir o número da versão também em outro arquivo): faça também.
- No resto, vale este padrão (decisão de 29/10/2026), mesmo que o changelog antigo do projeto seja de outro jeito.

## Formato

Cabeçalho (use "do" ou "da" conforme o nome do sistema):

```
# 📋 Changelog - <Nome do sistema>

Histórico de versões do <Nome do sistema>, em linguagem simples.
Cada versão nova entra primeiro como 🧪 Teste, enquanto os ajustes estão sendo testados. Quando é finalizada, vira ✅ Oficial.
```

Uma versão, no modelo aprovado:

```
## [v1.1.0] - 29/10/2026 - 🧪 Teste

### ✨ Novo

- **[🤖 AGENTES DE IA]** Nova página do agente de IA dentro do Sonar

### ⚠️ Importante

- **[🤖 AGENTES DE IA]** A página nova ainda está em teste e pode mudar até ser finalizada
```

- Título: `## [vX.Y.Z] - DD/MM/AAAA - 🧪 Teste` ou `## [vX.Y.Z] - DD/MM/AAAA - ✅ Oficial`.
- A versão mais nova fica em cima, logo abaixo do cabeçalho. Entre uma versão e outra, uma linha `---`, como no changelog do Chegou Hub.
- Categorias, só as que tiverem item, nesta ordem: `### ✨ Novo`, `### 🔧 Melhorias`, `### 🐛 Correções`, `### 🗑️ Removido`, `### ⚠️ Importante`.
- Cada item começa com a área entre colchetes, em maiúsculas, com um emoji: `- **[📦 PEDIDOS]** ...`. A área é a parte do sistema como quem usa conhece (o nome da tela ou do menu). Pode ter subárea: `**[📦 PEDIDOS - Filtros]**`. Reaproveite as áreas e os emojis que o changelog já usa.
- Um item por mudança. Se ajudar, detalhes em subitens, recuados dois espaços.
- ⚠️ Importante: o que a pessoa precisa saber ou fazer, como algo ainda em teste, algo que deixa de funcionar, uma data ou um passo à mão. Numa versão de teste, vale dizer que ela ainda está em teste e pode mudar, como no modelo.

## Linguagem

- Escreva para quem usa o sistema. Diga o efeito, não o mecanismo: "Mudou o layout da tela de pedidos", "A lista de vendas abre mais rápido", "O botão de exportar voltou a funcionar".
- NUNCA use termo técnico: nada de arquivo, código, banco de dados, tabela, framework, biblioteca, servidor, API, endpoint, deploy, commit, branch, migração, componente, função, variável, arquitetura ou refatoração, nem nome de arquivo, pasta ou tela interna. Nome de serviço que a pessoa conhece e usa (Stripe, Whop, Shopify, Railway) pode.
- Frases curtas, em português.

## Numeração

- Cada projeto tem a sua. Continue a partir da versão mais alta do changelog.
- Novidade (qualquer coisa além de correção: algo novo, melhoria, remoção) sobe o número do meio e zera o último: 1.0.0 → 1.1.0.
- Só correção sobe o último: 1.0.0 → 1.0.1.
- O primeiro número só sobe se a pessoa pedir.
- Se a versão de teste aberta era só de correções (por exemplo, v1.0.1) e entra uma novidade, troque o número dela para o do meio (v1.1.0). Continua sendo a mesma versão de teste.

## Fluxo teste → oficial

1. **Ajuste (início ou continuação).** Procure a versão 🧪 Teste aberta (a mais nova do changelog marcada como teste).
   - Se existe, o ajuste entra NELA. Não abra outra. Se um item já fala da mesma coisa, atualize o item em vez de repetir.
   - Se não existe, crie a próxima versão (ver Numeração), marcada 🧪 Teste, com a data de hoje.
   - A data da versão de teste é a do dia em que ela foi aberta. Ajustes seguintes não mudam a data.
2. **Oficial, só quando a pessoa pedir.** Nunca oficialize por conta própria, nem quando tudo parecer pronto. Quando ela pedir:
   - Troque o título para `✅ Oficial`, com a data de hoje.
   - Revise o texto para cobrir tudo o que entrou nesta versão. Compare com o que mudou no projeto desde a oficial anterior (pela marcação dela no GitHub, se existir; senão, pelo histórico do changelog). Acrescente o que faltou, junte itens repetidos e tire avisos de "em teste" que não valem mais.
   - Salve, envie ao main (ver GitHub) e marque a versão no GitHub com a tag `vX.Y.Z`, no commit do main que tem o changelog oficial: `git tag -a vX.Y.Z -m "vX.Y.Z"` e `git push origin vX.Y.Z`. Se a tag já existir, não sobrescreva: diga na resposta. Sem GitHub ligado, crie a tag só neste computador e diga isso.
   - Se não houver versão de teste aberta: se o projeto mudou desde a última oficial e isso não está no changelog, crie a versão com essas mudanças e oficialize. Se não mudou nada, diga que não há o que oficializar.

## GitHub, conforme o projeto

- **Projeto com ramo e ambiente de teste no fluxo** (as instruções do projeto descrevem um ramo de teste com um ambiente de teste no ar; por exemplo, Hub Operacional, Hub de Criativos e Shopping-Chegou): a versão de teste é salva e enviada ao ramo de teste, e para lá. Só vai ao main quando vira oficial: aí leve o ramo de teste ao main do jeito que o projeto faz (as instruções dele dizem como), envie o main e marque a versão.
- Um ramo que existe só para trabalho, sem ambiente de teste no ar (como o `staging` do Chegou Hub), não conta: o projeto é dos sem ambiente de teste.
- **Projeto sem ambiente de teste** (a maioria, inclusive o Chegou Hub): o ajuste é salvo e enviado ao main como sempre, e vai ao ar, mas fica marcado 🧪 Teste no changelog até a pessoa finalizar.
- Nos dois casos, nada fica só no computador. Se não der para enviar, diga na resposta.
- Num projeto com ambiente de teste, isto vale no lugar da regra genérica de "passar pelo ramo de teste e terminar no main": a versão de teste não vai ao main antes da oficial, a não ser que a pessoa peça com todas as letras para publicar aquele ajuste no main.

## Casos especiais

- **Agente paralelo ou cópia separada** (o pedido diz para não fazer commit nem enviar): atualize o changelog na cópia do mesmo jeito, na versão de teste aberta, mas não salve, não envie e não crie tag. Se o pedido era oficializar, marque ✅ Oficial no changelog e diga na resposta que a marcação no GitHub fica para quando o trabalho for enviado ao main.
- **Ao enviar ao main** (em qualquer pedido, inclusive no fim de uma junção): se a versão ✅ Oficial mais nova do changelog é de hoje e ainda não tem tag no GitHub (`git ls-remote --tags origin vX.Y.Z` volta vazio), crie e envie a tag depois de enviar o main.
- **Junção do trabalho de um agente paralelo**: o changelog dele vem junto. Não abra versão nova por causa da junção. Confira que os itens ficaram numa versão de teste só (se cada lado abriu a sua, junte as duas numa, com o número certo) e que nada ficou repetido ou se perdeu.
- **Projeto sem `CHANGELOG.md` na raiz**: crie com o cabeçalho e a `v1.0.0` ✅ Oficial, com a data de hoje, como uma foto do que o sistema faz hoje e funciona: uma seção `### ✨ O que o sistema faz hoje`, com um item por área, e `### ⚠️ Importante` com os limites que a pessoa precisa saber (o que ainda não funciona ou está pela metade). Tire isso do sistema de verdade (telas, menus, instruções do projeto), sem inventar. O ajuste do pedido atual entra na versão seguinte, como 🧪 Teste.
- **Changelog de outro jeito** (outro cabeçalho, uma seção "[Não lançado]" ou "[Não publicado]", versões sem 🧪 ou ✅), fora de processo automático: troque o cabeçalho pelo do padrão; a seção "[Não lançado]" ou "[Não publicado]" vira a próxima versão 🧪 Teste, com os itens dela escritos no padrão; as versões antigas ficam como estão e contam como oficiais. Não reescreva o histórico.

## Na resposta

- Diga em que versão o ajuste entrou, por exemplo: "entrou na v1.1.0, em teste".
- Ao oficializar, diga que a versão vX.Y.Z virou oficial e se a marcação no GitHub foi feita.
