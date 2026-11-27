"""Drive only the explicitly supplied owned tmux attach command in a fresh PTY."""
import json
import os
import pty
import select
import signal
import struct
import sys
import termios
import fcntl
import time

plan = json.loads(sys.argv[1])
pid, fd = pty.fork()
if pid == 0:
    os.chdir(plan['cwd'])
    env = dict(os.environ)
    for key in plan['unsetEnv']:
        env.pop(key, None)
    env['TERM'] = 'xterm-256color'
    os.execvpe(plan['command'], [plan['command'], *plan['args']], env)

fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack('HHHH', 24, 80, 0, 0))
chunks = []
status = None
try:
    deadline = time.monotonic() + 6
    while time.monotonic() < deadline:
        if select.select([fd], [], [], 0.1)[0]:
            try:
                data = os.read(fd, 65536)
            except OSError:
                break
            if not data:
                break
            chunks.append(data)
            if plan['marker'].encode() in b''.join(chunks):
                break
    found = plan['marker'].encode() in b''.join(chunks)
    if found:
        time.sleep(1)  # let the attach client finish entering raw terminal mode
        os.write(fd, b'\x02')  # tmux prefix
        time.sleep(0.2)
        os.write(fd, b'd')
    deadline = time.monotonic() + 6
    while time.monotonic() < deadline:
        child, status = os.waitpid(pid, os.WNOHANG)
        if child == pid:
            break
        if select.select([fd], [], [], 0.1)[0]:
            try:
                chunks.append(os.read(fd, 65536))
            except OSError:
                pass
    else:
        # The owned PTY child is still our unreaped child; never signal by PID alone.
        os.kill(pid, signal.SIGTERM)
        _, status = os.waitpid(pid, 0)
        print(json.dumps({'markerSeen': found, 'childReaped': True, 'detached': False, 'terminalTail': b''.join(chunks)[-4000:].decode('utf8', 'replace')}))
        sys.exit(1)
    print(json.dumps({'markerSeen': found, 'exitCode': os.waitstatus_to_exitcode(status), 'terminalBytes': sum(map(len, chunks)), 'childReaped': True}))
finally:
    os.close(fd)
