# 📋 Changelog - Central de Projetos

Histórico de versões da Central de Projetos, em linguagem simples.
Cada versão nova entra primeiro como 🧪 Teste, enquanto os ajustes estão sendo testados. Quando é finalizada, vira ✅ Oficial.

## [v0.3.0] - 29/10/2026 - ✅ Oficial

### ✨ Novo

- **[📋 CHANGELOG DOS PROJETOS]** Todo pedido que a central manda a um projeto agora leva a regra do changelog: o ajuste entra na hora numa versão 🧪 Teste, em linguagem simples, e os ajustes seguintes entram nessa mesma versão
- **[📋 CHANGELOG DOS PROJETOS]** A versão só vira ✅ Oficial quando a pessoa pedir, com frases como "atualiza o changelog para a versão oficial", "passa para a versão oficial", "finalizei" ou "pode oficializar". Aí o projeto revisa o texto, envia ao ramo principal (main) e marca a versão no GitHub
- **[📋 CHANGELOG DOS PROJETOS]** Projeto sem changelog ganha um, começando pela v1.0.0 com o que o sistema faz hoje
- **[📋 CHANGELOG DA CENTRAL]** A própria central passou a ter changelog, este aqui

### 🔧 Melhorias

- **[🧪 RAMO DE TESTE]** Em projeto com ramo e ambiente de teste, a versão de teste vai só ao ramo de teste, e o ramo principal (main) só recebe a versão oficial. Antes, todo ajuste passava pelo teste e seguia direto para o main
- **[📖 REGRAS DA CENTRAL]** As regras da central e o guia de instalação explicam o changelog e as frases que o time usa

### ⚠️ Importante

- **[📋 CHANGELOG DOS PROJETOS]** A regra vai junto com os pedidos que passam pela central. Numa conversa aberta direto na pasta de um projeto, ela não vai sozinha
- **[🔄 ATUALIZAR]** Para receber esta versão, atualize a pasta da central e o mod, e abra o VS Code de novo (veja "Atualizar" no guia)

---

## [v0.2.0] - 28/10/2026 - ✅ Oficial

### ✨ O que o sistema faz hoje

- **[💬 CENTRAL]** Uma conversa só para cuidar de todos os projetos: a central entrega cada pedido ao Claude do projeto, que trabalha na pasta dele, e repassa a resposta quando ele termina
- **[📂 PROJETOS]** Os projetos da pasta de projetos aparecem sozinhos, e dá para escolher um no painel e mandar pedidos sem repetir o nome
- **[👥 AGENTES EM PARALELO]** Mais de um agente no mesmo projeto: o agente a mais trabalha numa cópia separada, e no fim a central junta o trabalho dele ao projeto e já manda salvar e enviar
- **[🏢 SALA]** A sala mostra cada agente e cada assistente trabalhando, o que está fazendo, uma barra de progresso, o aviso de quem está parado ou sem notícia e o resultado, até a pessoa finalizar
- **[🔔 GITHUB]** Aviso por projeto quando o time enviou novidades que ainda não estão no computador, ou quando há mudanças só no computador. Todo pedido começa trazendo o que há de novo e termina salvo e enviado ao ramo principal (main)
- **[🛟 RECARREGAR]** Os agentes continuam trabalhando quando a central recarrega
- **[🧠 MODELO]** Mostra o uso restante do plano e sugere o modelo mais barato que resolve cada pedido
- **[🎛️ BOTÕES]** Respostas simples, próximos passos, modo zen e melhorar o pedido antes de mandar
- **[🔊 AVISO DE VOZ]** Aviso falado quando um agente termina
- **[🎙️ CHAMADA DE VOZ]** Conversar com a central falando, com escolha de microfone, saída de som e voz
- **[📏 REGRAS]** A central só gerencia e delega; página publicada só quando a pessoa pede; os tokens ficam no computador de cada pessoa, nunca no GitHub; o Railway entra pelo login feito no computador

### ⚠️ Importante

- **[🐍 PYTHON]** Sem o Python instalado, a central funciona, mas um agente para se ela recarregar, e a chamada de voz não funciona
- **[🪟 WINDOWS]** Funciona no Windows, com o Claude Code no VS Code
