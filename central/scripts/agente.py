"""O agente de um projeto, solto da central.

  py agente.py lancar <pasta-do-agente> <pasta-de-trabalho> -- <comando...>
      Lê o pedido da entrada e começa o comando solto da central: a entrada
      dele vem do pedido, guardado em <pasta-do-agente>/pedido.txt, e o que ele
      escreve vai para <pasta-do-agente>/saida.jsonl e erros.txt. Responde uma
      linha JSON com o número do processo e quando ele nasceu (em
      milissegundos, para caber exato num número do JavaScript):
      {"pid": 123, "criado": 13437..., "isForaDoJob": true}.

  py agente.py seguir <pid> <criado> <saida>
      Repete o que o agente escreveu desde o começo e continua acompanhando
      até ele fechar. Logo no começo e a cada 30 segundos, uma linha
      {"type": "central_sinal", "parado": <segundos sem ele escrever nada>};
      no fim, {"type": "central_fim", "codigo": <código de saída, ou null>}.

  py agente.py parar <pid> <criado>
      Fecha o agente e o que ele abriu, se o processo ainda for o mesmo.

Solto quer dizer que o agente não é filho da central: se a central recarregar
(ou o seguir for fechado), ele continua trabalhando e escrevendo na saída, e a
central volta a acompanhá-lo pelo arquivo. "criado" garante que um número de
processo reaproveitado pelo Windows não é confundido com o agente.
"""

import json
import os
import subprocess
import sys
import time

IS_WINDOWS = sys.platform == "win32"

CREATE_NEW_PROCESS_GROUP = 0x00000200
CREATE_BREAKAWAY_FROM_JOB = 0x01000000
CREATE_NO_WINDOW = 0x08000000
SYNCHRONIZE = 0x00100000
PROCESS_QUERY_LIMITED_INFORMATION = 0x1000
STILL_ACTIVE = 259
WAIT_OBJECT_0 = 0
SINAL_A_CADA = 30.0
ESPERA = 0.3

if IS_WINDOWS:
    import ctypes
    import ctypes.wintypes as w

    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel32.OpenProcess.restype = w.HANDLE
    kernel32.OpenProcess.argtypes = [w.DWORD, w.BOOL, w.DWORD]
    kernel32.GetProcessTimes.argtypes = [w.HANDLE] + [ctypes.POINTER(w.FILETIME)] * 4
    kernel32.GetExitCodeProcess.argtypes = [w.HANDLE, ctypes.POINTER(w.DWORD)]
    kernel32.WaitForSingleObject.argtypes = [w.HANDLE, w.DWORD]
    kernel32.CloseHandle.argtypes = [w.HANDLE]


def emitir(**dado):
    sys.stdout.write(json.dumps(dado, ensure_ascii=False) + "\n")
    sys.stdout.flush()


def criacao(handle):
    """Quando o processo nasceu, em milissegundos no relógio do Windows (inteiro).

    Em milissegundos, e não nos 100 ns do Windows: o número passa pela central,
    que guarda número como o JavaScript (exato só até 2^53, uns 9 quatrilhões).
    Nos 100 ns (uns 134 quatrilhões hoje) ele voltava arredondado, o "seguir"
    achava que era outro processo e dava o agente por fechado logo no começo,
    enquanto ele seguia trabalhando sem ninguém olhando.
    """
    tempos = [w.FILETIME() for _ in range(4)]
    if not kernel32.GetProcessTimes(handle, *[ctypes.byref(t) for t in tempos]):
        return 0
    return ((tempos[0].dwHighDateTime << 32) | tempos[0].dwLowDateTime) // 10_000


# Acima disso, o "criado" veio no formato antigo (100 ns, arredondado pelo
# JavaScript): compara com folga em vez de exato.
LIMITE_DO_FORMATO_ANTIGO = 2**53


def mesmo_nascimento(real, criado):
    if criado > LIMITE_DO_FORMATO_ANTIGO:
        return abs(real * 10_000 - criado) < 20_000
    return real == criado


def abrir(pid, criado):
    """O processo do agente, se ele ainda for o mesmo; senão None."""
    if not IS_WINDOWS:
        return None
    handle = kernel32.OpenProcess(SYNCHRONIZE | PROCESS_QUERY_LIMITED_INFORMATION, False, pid)
    if not handle:
        return None
    if criado and not mesmo_nascimento(criacao(handle), criado):
        kernel32.CloseHandle(handle)
        return None
    return handle


def codigo_de_saida(handle):
    codigo = w.DWORD()
    if not kernel32.GetExitCodeProcess(handle, ctypes.byref(codigo)):
        return None
    return None if codigo.value == STILL_ACTIVE else codigo.value


def lancar(pasta, cwd, comando):
    os.makedirs(pasta, exist_ok=True)
    pedido = os.path.join(pasta, "pedido.txt")
    with open(pedido, "wb") as arquivo:
        arquivo.write(sys.stdin.buffer.read())
    with open(pedido, "rb") as entrada, open(os.path.join(pasta, "saida.jsonl"), "ab") as saida, open(
        os.path.join(pasta, "erros.txt"), "ab"
    ) as erros:
        jeito = dict(cwd=cwd, stdin=entrada, stdout=saida, stderr=erros, close_fds=True)
        if not IS_WINDOWS:
            processo = subprocess.Popen(comando, start_new_session=True, **jeito)
            resposta = dict(pid=processo.pid, criado=0, isForaDoJob=False)
        else:
            flags = CREATE_NO_WINDOW | CREATE_NEW_PROCESS_GROUP
            try:
                # Fora do "job" da central, quando o Windows deixa: assim nem o fim
                # da central leva o agente junto.
                processo = subprocess.Popen(comando, creationflags=flags | CREATE_BREAKAWAY_FROM_JOB, **jeito)
                fora_do_job = True
            except OSError:
                processo = subprocess.Popen(comando, creationflags=flags, **jeito)
                fora_do_job = False
            resposta = dict(pid=processo.pid, criado=criacao(int(processo._handle)), isForaDoJob=fora_do_job)
    # Também num arquivo: se a central não receber a resposta (recarregou no
    # meio), ela acha o agente por aqui e não começa outro igual.
    with open(os.path.join(pasta, "processo.json"), "w", encoding="utf-8") as arquivo:
        json.dump(resposta, arquivo)
    emitir(**resposta)


def vivo_fora_do_windows(pid):
    try:
        os.kill(pid, 0)
        return True
    except OSError:
        return False


def seguir(pid, criado, caminho):
    saida = sys.stdout.buffer
    # O que já saiu termina numa linha inteira: um sinal só entra entre duas linhas do agente.
    no_fim_da_linha = True

    def linha(**dado):
        # No fim, a última linha do agente pode ter ficado sem fim: começa numa nova.
        saida.write((("" if no_fim_da_linha else "\n") + json.dumps(dado) + "\n").encode())
        saida.flush()

    handle = abrir(pid, criado)
    codigo = codigo_de_saida(handle) if handle else None
    vivo = handle is not None and codigo is None
    if not IS_WINDOWS:
        vivo = vivo_fora_do_windows(pid)
    arquivo = None
    ultimo_dado = os.path.getmtime(caminho) if os.path.exists(caminho) else time.time()
    ultimo_sinal = 0.0
    while True:
        if arquivo is None and os.path.exists(caminho):
            arquivo = open(caminho, "rb")
        dado = arquivo.read(65536) if arquivo else b""
        if dado:
            saida.write(dado)
            saida.flush()
            no_fim_da_linha = dado.endswith(b"\n")
            ultimo_dado = time.time()
            continue
        agora = time.monotonic()
        if no_fim_da_linha and agora - ultimo_sinal >= SINAL_A_CADA:
            ultimo_sinal = agora
            linha(type="central_sinal", parado=int(max(0, time.time() - ultimo_dado)))
        if not vivo:
            # Já fechou, e o que ele escreveu já foi todo repetido.
            break
        if IS_WINDOWS:
            if kernel32.WaitForSingleObject(handle, int(ESPERA * 1000)) == WAIT_OBJECT_0:
                vivo = False
                codigo = codigo_de_saida(handle)
        else:
            time.sleep(ESPERA)
            vivo = vivo_fora_do_windows(pid)
    if arquivo:
        arquivo.close()
    if handle:
        kernel32.CloseHandle(handle)
    linha(type="central_fim", codigo=codigo)


def parar(pid, criado):
    if not IS_WINDOWS:
        try:
            os.killpg(pid, 15)
            emitir(isParado=True)
        except OSError:
            emitir(isParado=False)
        return
    handle = abrir(pid, criado)
    if handle is None:
        emitir(isParado=False)
        return
    kernel32.CloseHandle(handle)
    feito = subprocess.run(["taskkill", "/PID", str(pid), "/T", "/F"], capture_output=True)
    emitir(isParado=feito.returncode == 0)


if __name__ == "__main__":
    modo = sys.argv[1] if len(sys.argv) > 1 else ""
    if modo == "lancar" and len(sys.argv) > 5 and sys.argv[4] == "--":
        lancar(sys.argv[2], sys.argv[3], sys.argv[5:])
    elif modo == "seguir" and len(sys.argv) > 4:
        seguir(int(sys.argv[2]), int(sys.argv[3]), sys.argv[4])
    elif modo == "parar" and len(sys.argv) > 3:
        parar(int(sys.argv[2]), int(sys.argv[3]))
    else:
        print(__doc__, file=sys.stderr)
        sys.exit(2)
