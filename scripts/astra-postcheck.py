"""Read-only postcheck: exact test-checkout process references, never kill by PID."""
import json
import os
from pathlib import Path
import subprocess

root = Path('/home/uah/src/uah-final-astra-81dfc8311bd5')
matches = []
for proc in Path('/proc').iterdir():
    if not proc.name.isdigit() or int(proc.name) == os.getpid():
        continue
    try:
        cwd = str((proc / 'cwd').resolve(strict=True))
        command = (proc / 'cmdline').read_bytes()
        if cwd == str(root) or cwd.startswith(str(root) + '/') or str(root).encode() in command:
            matches.append({'pid': int(proc.name), 'name': (proc / 'comm').read_text().strip(),
                            'cwd': cwd, 'startTicks': (proc / 'stat').read_text().rsplit(')', 1)[1].split()[19]})
    except (OSError, ValueError):
        pass
print(json.dumps({'checkpoint': 'after WSL suite and diagnostics', 'checkout': str(root),
                  'commit': subprocess.check_output(['git', '-C', str(root), 'rev-parse', 'HEAD'], text=True).strip(),
                  'processesReferencingOwnedCheckout': matches,
                  'locksInsideOwnedCheckout': [str(p.relative_to(root)) for p in root.glob('**/*.lock') if '.git' not in p.parts and 'node_modules' not in p.parts],
                  'deletedOrKilled': False}, indent=2))
