"""Voz da Central de Projetos.

  py voz.py aparelhos                               lista microfones e saídas de som, em JSON
  py voz.py ouvir <arquivo-de-estado> [microfone]   ouve o microfone e escreve uma linha JSON por fala
  py voz.py falar <voz> [saída]                     lê o texto da entrada e fala em voz alta

Ouvir: percebe quando a pessoa começa e para de falar e transcreve no próprio
computador, com o Whisper, sem internet. Enquanto o arquivo de estado diz
"falando", o que o microfone pega é jogado fora, para a central não ouvir a si mesma.

Falar: usa a voz neural da Microsoft (precisa de internet) e toca na saída escolhida.

Os aparelhos são os do Windows pelo nome; sem nome (ou com um que sumiu), vale o padrão do Windows.
"""

import asyncio
import collections
import ctypes
import json
import os
import queue
import sys
import tempfile
import time

TAXA = 16000
BLOCO = 480  # 30 ms
COMECA_DEPOIS = 7  # blocos seguidos com voz (210 ms) para valer como fala
TERMINA_DEPOIS = 60.0  # segundos de silêncio que encerram a fala (1 minuto sem falar)
FALA_MAXIMA = 600.0
FALA_MINIMA = 0.7

# Frases que o Whisper inventa quando só ouve ruído.
INVENCOES = {
    "obrigado.",
    "obrigada.",
    "tchau.",
    "legendas pela comunidade amara.org",
    "e aí",
    "...",
}


def emitir(**dado):
    print(json.dumps(dado, ensure_ascii=False), flush=True)


def energia(bloco):
    import numpy as np

    return float(np.sqrt(np.mean(np.square(bloco)))) if len(bloco) else 0.0


def esta_pausado(caminho):
    try:
        with open(caminho, encoding="utf-8") as arquivo:
            return arquivo.read().strip() == "falando"
    except OSError:
        return False


def aparelhos_do_windows():
    """Os aparelhos pela interface mais simples do Windows (MME), que aceita
    qualquer taxa de som e lista cada aparelho uma vez só."""
    import sounddevice as sd

    mme = next(i for i, api in enumerate(sd.query_hostapis()) if api["name"] == "MME")
    lista = [(i, d) for i, d in enumerate(sd.query_devices()) if d["hostapi"] == mme and "Mapeador" not in d["name"]]
    entradas = [(i, d["name"]) for i, d in lista if d["max_input_channels"] > 0]
    saidas = [(i, d["name"]) for i, d in lista if d["max_output_channels"] > 0]
    return entradas, saidas


def achar(aparelhos, nome):
    return next((i for i, n in aparelhos if n == nome), None) if nome else None


def listar():
    entradas, saidas = aparelhos_do_windows()
    emitir(entradas=[n for _, n in entradas], saidas=[n for _, n in saidas])


def ouvir(caminho_do_estado, microfone=None):
    import numpy as np
    import sounddevice as sd
    from faster_whisper import WhisperModel

    emitir(tipo="carregando")
    modelo = WhisperModel("small", device="cpu", compute_type="int8")
    blocos = queue.Queue()
    aparelho = achar(aparelhos_do_windows()[0], microfone)

    def receber(dados, _quadros, _tempo, _situacao):
        blocos.put(dados[:, 0].copy())

    with sd.InputStream(
        samplerate=TAXA, channels=1, dtype="float32", blocksize=BLOCO, callback=receber, device=aparelho
    ):
        # Um segundo de silêncio para medir o ruído do ambiente.
        ruido = []
        inicio = time.time()
        while time.time() - inicio < 1.0:
            ruido.append(energia(blocos.get()))
        limiar = max(0.015, float(np.percentile(ruido, 90)) * 3)
        emitir(tipo="ouvindo")

        antes = collections.deque(maxlen=10)
        trechos = []
        is_falando = False
        com_voz = 0
        silencio = 0
        conferidos = 0
        is_pausado = False

        while True:
            bloco = blocos.get()
            conferidos += 1
            if conferidos % 10 == 0:
                agora_pausado = esta_pausado(caminho_do_estado)
                if is_pausado and not agora_pausado:
                    # Acabou de falar: descarta o que o microfone pegou enquanto isso.
                    while not blocos.empty():
                        blocos.get_nowait()
                    antes.clear()
                is_pausado = agora_pausado
            if is_pausado:
                trechos, is_falando, com_voz = [], False, 0
                continue

            nivel = energia(bloco)
            if not is_falando:
                antes.append(bloco)
                com_voz = com_voz + 1 if nivel > limiar else 0
                if com_voz >= COMECA_DEPOIS:
                    is_falando, trechos, silencio = True, list(antes), 0
                continue

            trechos.append(bloco)
            silencio = silencio + 1 if nivel < limiar * 0.7 else 0
            duracao = len(trechos) * BLOCO / TAXA
            if silencio * BLOCO / TAXA < TERMINA_DEPOIS and duracao < FALA_MAXIMA:
                continue

            audio = np.concatenate(trechos)
            trechos, is_falando, com_voz = [], False, 0
            if duracao < FALA_MINIMA:
                continue
            emitir(tipo="transcrevendo")
            partes, _info = modelo.transcribe(audio, language="pt", beam_size=1, vad_filter=False)
            texto = " ".join(parte.text.strip() for parte in partes).strip()
            if texto and texto.lower() not in INVENCOES:
                emitir(tipo="fala", texto=texto)
            emitir(tipo="ouvindo")


def tocar_no_padrao(caminho):
    mci = ctypes.windll.winmm.mciSendStringW
    mci(f'open "{caminho}" type mpegvideo alias centralvoz', None, 0, None)
    mci("play centralvoz wait", None, 0, None)
    mci("close centralvoz", None, 0, None)


def tocar(caminho, saida=None):
    """Toca na saída escolhida; sem escolha, ou se não der, na saída padrão do Windows."""
    aparelho = achar(aparelhos_do_windows()[1], saida) if saida else None
    if aparelho is None:
        tocar_no_padrao(caminho)
        return
    try:
        import sounddevice as sd
        import soundfile as sf

        som, taxa = sf.read(caminho, dtype="float32")
        sd.play(som, taxa, device=aparelho)
        sd.wait()
    except Exception:
        tocar_no_padrao(caminho)


def falar(voz, saida=None):
    import edge_tts

    texto = sys.stdin.read().strip()
    if not texto:
        return
    caminho = os.path.join(tempfile.gettempdir(), f"central-voz-{os.getpid()}.mp3")
    asyncio.run(edge_tts.Communicate(texto, voz, rate="+8%").save(caminho))
    try:
        tocar(caminho, saida)
    finally:
        os.remove(caminho)


if __name__ == "__main__":
    sys.stdin.reconfigure(encoding="utf-8")
    sys.stdout.reconfigure(encoding="utf-8")
    modo = sys.argv[1] if len(sys.argv) > 1 else ""
    if modo == "aparelhos":
        listar()
    elif modo == "ouvir":
        ouvir(sys.argv[2], sys.argv[3] if len(sys.argv) > 3 else None)
    elif modo == "falar":
        falar(sys.argv[2] if len(sys.argv) > 2 else "pt-BR-FranciscaNeural", sys.argv[3] if len(sys.argv) > 3 else None)
    else:
        print(__doc__)
        sys.exit(2)
