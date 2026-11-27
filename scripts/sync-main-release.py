"""Pass the owned release installer to the approved WSL distro as LF-only bytes."""
import pathlib, subprocess, sys

sha = sys.argv[1]
if len(sha) != 40 or any(c not in '0123456789abcdef' for c in sha):
    raise SystemExit('A full lowercase commit SHA is required')
root = pathlib.Path(__file__).resolve().parents[1]
subprocess.run([
    'wsl.exe', '-d', 'UAH-Ubuntu-24.04', '-u', 'uah', '--exec', 'bash', '-s', '--',
    '/mnt/f/Universal-Agent-Harness/.qa/cli-environment/cli-release.bundle', sha,
], input=(root / 'scripts/sync-release.sh').read_bytes().replace(b'\r\n', b'\n'), check=True, timeout=180)
