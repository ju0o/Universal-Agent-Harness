"""Deliver a local Git bundle to the two approved test hosts over WSL SSH."""
import pathlib,subprocess,sys
sha=sys.argv[1]
assert len(sha)==40 and all(c in '0123456789abcdef' for c in sha)
root=pathlib.Path(__file__).resolve().parents[1]
prefix=['wsl.exe','-d','UAH-Ubuntu-24.04','-u','uah','--exec']
config='/home/uah/.local/share/uah/ssh/config'
bundle='/mnt/f/Universal-Agent-Harness/.qa/cli-environment/cli-release.bundle'
setup=(root/'scripts/sync-release.sh').read_text().replace('\r\n','\n')
for host in ['asus','mac']:
    subprocess.run(prefix+['/usr/bin/scp','-F',config,bundle,host+':.local/share/uah/downloads/cli-release.bundle'],check=True,timeout=60)
    script='bundle="$HOME/.local/share/uah/downloads/cli-release.bundle"\n'+setup.replace('bundle="${1:?local bundle path}"; sha="${2:?full commit SHA}"','sha="'+sha+'"')
    script+='\nfor provider in codex claude opencode; do if ! harness accounts list | jq -e --arg id "$provider-personal" \'any(.profiles[]; .id == $id)\' >/dev/null; then harness accounts add "$provider-personal" "$provider"; fi; done\n'
    subprocess.run(prefix+['/usr/bin/ssh','-F',config,host,'bash -s'],input=script.encode(),check=True,timeout=180)
