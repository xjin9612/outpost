# 在虛擬終端機執行 j['args']，代為回答密碼。標準輸入關閉表示要求停止。
import fcntl, os, pty, select, signal, struct, sys, termios, time

os.environ.update(j['env'], TERM='dumb')
os.chdir(os.path.expanduser('~'))
argv = [os.path.expanduser(j['args'][0]), *j['args'][1:]]
pid, terminal = pty.fork()
if pid == 0:
    os.execvp(argv[0], argv)
fcntl.ioctl(terminal, termios.TIOCSWINSZ, struct.pack('HHHH', 50, 200, 0, 0))


def finish(limit):
    end = time.time() + limit
    while time.time() < end:
        done, code = os.waitpid(pid, os.WNOHANG)
        if done:
            return os.waitstatus_to_exitcode(code)
        time.sleep(0.1)
    os.kill(pid, signal.SIGKILL)
    return os.waitstatus_to_exitcode(os.waitpid(pid, 0)[1])


def asking():
    """終端機關掉回顯，表示正在等待密碼。sudo 執行指令時會把終端機改成 raw 模式，也不回顯，但同時關掉 ISIG。"""
    flags = termios.tcgetattr(terminal)[3]
    return not flags & termios.ECHO and flags & termios.ISIG


# 每次提問只回答一次
ready, masking = True, False
while True:
    readable = select.select([terminal, 0], [], [], 0.1)[0]
    if 0 in readable and not os.read(0, 4096):
        os.close(terminal)  # 等同關閉終端機視窗，前景的程式會收到 SIGHUP
        finish(20)
        sys.exit(130)
    if terminal in readable:
        try:
            data = os.read(terminal, 65536)
        except OSError:
            break
        if not data:
            break
        ready = True
        if masking:
            # sudo 會用星號顯示密碼的長度，不寫進紀錄
            _, newline, data = data.partition(b'\n')
            masking = not newline
            data = newline + data
        os.write(1, data)
    elif ready and asking():
        os.write(terminal, j['password'].encode() + b'\n')
        ready, masking = False, True
sys.exit(finish(60) & 255)
