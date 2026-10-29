# Central de Projetos

A conversa principal para gerenciar todos os projetos do Grupo Chegou sem abrir uma janela por projeto. Você pede aqui, e o Claude de cada projeto faz o trabalho na pasta dele.

Este repositório tem duas coisas:

- **O mod "central"**, que faz a central funcionar: pedidos para os projetos (inclusive em paralelo), a sala com os agentes e os assistentes, o painel por projeto, os alertas do GitHub de cada projeto, o aviso falado quando um agente termina, a chamada de voz e o padrão de changelog dos projetos.
- **A pasta da central**, com as regras de como o Claude deve trabalhar daqui (a central só gerencia, todo trabalho começa trazendo o GitHub e termina no main, todo ajuste entra no changelog, artefato só quando pedido, tokens fora do GitHub).

O que mudou em cada versão da central está no [CHANGELOG.md](CHANGELOG.md).

Funciona no Windows, com o Claude Code no VS Code.

## O que cada pessoa precisa ter no computador

| O quê | Para quê | Obrigatório? |
|---|---|---|
| VS Code com a extensão do Claude Code | É onde a central roda. | Sim |
| Git | Baixar este repositório, os alertas do GitHub e os agentes em paralelo. | Sim |
| Acesso à organização Grupo-Chegou-2-0 no GitHub | Baixar a central e os projetos. | Sim |
| Python 3 (do python.org, com o "py" que vem junto) | Os agentes continuarem trabalhando quando a central recarrega, e a chamada de voz. Sem ele, a central funciona, mas um agente para se ela recarregar. | Recomendado |
| GitHub CLI (gh) | Só se os seus projetos forem de uma conta do GitHub diferente da que está ativa no computador. | Não |
| Railway CLI, com login feito | Só para projetos que usam o Railway. | Não |

## Como instalar (uma vez só)

1. Baixe este repositório para a pasta Documentos, com o nome "Central de Projetos":

   ```
   git clone https://github.com/Grupo-Chegou-2-0/central-de-projetos.git "Central de Projetos"
   ```

2. Crie a pasta onde ficam os seus projetos (por exemplo, Documentos\Programação) e baixe para dentro dela os projetos que você vai usar. Cada subpasta vira um projeto na central.
3. **Diga à central onde ficam os seus projetos.** Dentro de "Central de Projetos", na pasta oculta `.claude`, copie o arquivo `central.json.example` para `central.json` e troque o caminho de `raiz` pela pasta de projetos do seu computador (use barras `/`). Cada pessoa tem o seu, e ele não vai para o GitHub. Sem esse arquivo, a central procura uma pasta de exemplo que não existe e a lista de projetos fica vazia.

   ```json
   {
     "nome": "Central de Projetos",
     "raiz": "C:/Users/SEU-USUARIO/Documentos/Programação"
   }
   ```

   Use o caminho de verdade da pasta: copie da barra de endereço do Explorador de Arquivos. A pasta que o Windows mostra como "Documentos" costuma ser `C:/Users/<você>/Documents`, ou `C:/Users/<você>/OneDrive/Documentos` quando o OneDrive guarda os documentos.

   Opcional: se os seus projetos são de outra conta do GitHub que não a ativa no computador, acrescente `"contaDoGitHub": "nome-da-conta"` (a conta precisa estar logada no GitHub CLI). Sem isso, a central usa a conta ativa.

4. Abra a pasta "Central de Projetos" no VS Code e abra o Claude Code nela. Quando ele perguntar se pode instalar o mod "meus-mods" / "central", aceite. Se ele não perguntar, digite no Claude Code:

   ```
   /plugin install central --marketplace Grupo-Chegou-2-0/central-de-projetos
   ```

5. Pronto. Os projetos da sua pasta aparecem sozinhos na central.

## Python: agentes que sobrevivem e chamada de voz

Instale o Python 3 pelo site python.org, marcando a opção do "py launcher" (vem marcada). Isso já basta para os agentes continuarem trabalhando quando a central recarrega.

Para a chamada de voz, instale também estas bibliotecas:

```
py -m pip install numpy sounddevice soundfile faster-whisper edge-tts
```

A voz que responde precisa de internet.

## Tokens e chaves

Cada pessoa guarda os próprios tokens numa pasta `tokens` dentro de "Central de Projetos". Ela fica só no seu computador: o repositório está configurado para nunca enviá-la ao GitHub. Não coloque nenhuma senha, chave ou token em outro lugar deste repositório.

## Changelog dos projetos

Todo projeto tem um changelog (o CHANGELOG.md da pasta dele) que conta, em linguagem simples, o que mudou em cada versão. Em todo pedido que a central manda, o mod diz ao Claude do projeto como cuidar dele:

- Cada ajuste entra na hora numa versão marcada 🧪 Teste. Os ajustes seguintes entram nessa mesma versão.
- A versão só vira ✅ Oficial quando você pedir. Diga na central, por exemplo: "atualiza o changelog para a versão oficial", "passa para a versão oficial", "finalizei" ou "pode oficializar".
- Na oficial, o projeto revisa o texto, envia ao main e marca a versão no GitHub (por exemplo, v1.2.0).
- Projeto com ramo e ambiente de teste: a versão de teste fica no ramo de teste, e o main só recebe a oficial.

As regras completas ficam na habilidade "changelog" do mod. Elas vão junto com os pedidos que passam pela central. Numa conversa aberta direto na pasta de um projeto, a regra não vai sozinha: mande o pedido pela central.

## Atualizar

Quando sair versão nova:

1. Na pasta "Central de Projetos", traga as regras novas:

   ```
   git pull
   ```

2. Atualize o mod. No Claude Code, digite `/plugin`, vá em "meus-mods" e atualize o "central". Pelo terminal, o mesmo é:

   ```
   claude plugin marketplace update meus-mods
   claude plugin update central@meus-mods
   ```

3. Feche e abra o VS Code de novo.

Se a atualização do mod não achar a versão nova (quem instalou quando a organização ainda tinha o nome antigo), remova o "meus-mods" e o "central" pelo `/plugin` e instale de novo, já do endereço novo:

```
/plugin install central --marketplace Grupo-Chegou-2-0/central-de-projetos
```
