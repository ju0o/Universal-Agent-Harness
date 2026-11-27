"""Idempotent, interactive-only PATH setup for the dedicated test distro user."""
import hashlib
import json
import os
from pathlib import Path
import shutil

assert os.environ.get('WSL_DISTRO_NAME') == 'UAH-Ubuntu-24.04'
assert os.getuid() == 1000 and str(Path.home()) == '/home/uah'
target = Path.home() / '.bashrc'
backup = target.with_name('.bashrc.before-astra-81dfc8311bd5')
block = b'''\n# UAH dedicated test environment (task_81dfc8311bd5): no automatic controller.\ncase $- in\n  *i*) [ ! -r "$HOME/.local/share/uah/env.sh" ] || . "$HOME/.local/share/uah/env.sh" ;;\nesac\n'''
before = target.read_bytes()
if block not in before:
    assert not backup.exists(), 'backup exists; inspect before retrying'
    shutil.copy2(target, backup)
    with target.open('ab') as stream:
        stream.write(block)
        stream.flush()
        os.fsync(stream.fileno())
print(json.dumps({'file': str(target), 'backup': str(backup),
                  'sha256Before': hashlib.sha256(backup.read_bytes()).hexdigest(),
                  'sha256After': hashlib.sha256(target.read_bytes()).hexdigest(),
                  'interactiveOnly': True, 'autoController': False,
                  'recovery': 'cp -- /home/uah/.bashrc.before-astra-81dfc8311bd5 /home/uah/.bashrc'}))
