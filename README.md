# Central de Projetos

A conversa principal para gerenciar todos os projetos do Grupo Chegou sem abrir uma janela por projeto. Você pede aqui, e o Claude de cada projeto faz o trabalho na pasta dele.

Este repositório tem duas coisas:

- **O mod "central"**, que faz a central funcionar (pedidos para os projetos, sala de agentes, chamada de voz).
- **A pasta da central**, com as regras de como o Claude deve trabalhar daqui.

Funciona no Windows, com o Claude Code no VS Code.

## Como instalar (uma vez só)

1. Tenha acesso ao GitHub da organização Grupo-Chegou-Geral e o Git instalado no computador.
2. Baixe este repositório para a pasta Documentos, com o nome "Central de Projetos":

   ```
   git clone https://github.com/Grupo-Chegou-Geral/central-de-projetos.git "Central de Projetos"
   ```

3. Crie a pasta onde ficam os seus projetos (por exemplo, Documentos\Programação) e baixe para dentro dela os projetos que você vai usar.
4. Dentro de "Central de Projetos", na pasta oculta `.claude`, copie o arquivo `central.json.example` para `central.json` e troque o caminho de `raiz` pela pasta de projetos do seu computador. Cada pessoa tem o seu, e ele não vai para o GitHub.
5. Abra a pasta "Central de Projetos" no VS Code e abra o Claude Code nela. Quando ele perguntar se pode instalar o mod "meus-mods" / "central", aceite.
6. Pronto. Os projetos da sua pasta aparecem sozinhos na central.

## Chamada de voz (opcional)

Precisa do Python instalado e destas bibliotecas:

```
pip install numpy sounddevice soundfile faster-whisper edge-tts
```

## Atualizar

Para pegar as novidades do mod e das regras, entre na pasta "Central de Projetos" e rode `git pull`. Depois reinicie o Claude Code.

## Observações

- As regras da central (arquivo CLAUDE.md) e as mensagens do mod falam com o "Vinícius". O mod funciona igual para qualquer pessoa, mas o texto ainda cita esse nome.
- Nenhuma senha ou chave fica neste repositório. Não coloque nenhuma aqui.
