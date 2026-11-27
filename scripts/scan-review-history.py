"""Read-only, bounded secret/path scan of every object reachable from one review ref.

Reports hashes and paths only, never matching values. This is a pattern check,
not a claim that all possible credentials can be detected.
"""
import argparse
import datetime
import json
import re
import subprocess

p = argparse.ArgumentParser()
p.add_argument("ref")
p.add_argument("--output", required=True)
a = p.parse_args()

def git(*args):
    return subprocess.check_output(["git", *args])

sha = git("rev-parse", "--verify", a.ref + "^{commit}").decode().strip()
objects = git("rev-list", "--objects", sha).splitlines()
ids = [line.split(b" ", 1)[0] for line in objects]
names = {line.split(b" ", 1)[0]: line.split(b" ", 1)[1].decode("utf-8", "replace")
         for line in objects if b" " in line}
secret = re.compile(rb"(?:sk-(?:proj|ant)-[A-Za-z0-9_-]{20,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|-----BEGIN (?:RSA |OPENSSH |EC )?PRIVATE KEY-----|Bearer [A-Za-z0-9_.-]{20,}|eyJ[A-Za-z0-9_-]{30,}\.[A-Za-z0-9_-]{20,}\.)")
forbidden = re.compile(r"(^|/)(\.qa|\.harness|node_modules|\.env(?:\..*)?|auth\.json|hosts\.yml|\.credentials\.json|id_ed25519|sessions)(/|$)")
data = subprocess.check_output(["git", "cat-file", "--batch"], input=b"\n".join(ids) + b"\n")
offset = 0
findings = []
reviewed = []
counts = {}
for oid in ids:
    end = data.index(b"\n", offset)
    actual, kind, size = data[offset:end].split()
    assert actual == oid
    size = int(size)
    payload = data[end + 1:end + 1 + size]
    offset = end + size + 2
    kind = kind.decode()
    counts[kind] = counts.get(kind, 0) + 1
    path = names.get(oid)
    reasons = []
    if kind in ("blob", "commit", "tag") and secret.search(payload):
        reasons.append("credential-pattern")
    if path and forbidden.search(path):
        reasons.append("sensitive-path")
    if reasons:
        item = {"object": oid.decode(), "kind": kind, "path": path, "reasons": reasons}
        # Exact immutable historical blob: a redaction unit test uses the alphabet.
        # No path-wide or pattern-wide exclusions; changed content still blocks.
        if (oid == b"5fe94aabfdea17e8a62c3a8376cf5813c6a2ee60"
                and reasons == ["credential-pattern"]
                and secret.findall(payload) == [b"Bearer " + b"abcdefghijklmnopqrstuvwxyz"]):
            item["disposition"] = "Synthetic alphabet literal in redaction unit test, manually reviewed; not a credential"
            reviewed.append(item)
        else:
            findings.append(item)
report = {"sourceCommit": sha, "checkedAt": datetime.datetime.now(datetime.timezone.utc).isoformat(),
          "scope": "all reachable Git objects including prior revisions and commit messages; untracked files excluded",
          "objectCounts": counts, "findings": findings, "reviewedFalsePositives": reviewed,
          "status": "REQUIRES_REVIEW" if findings else "NO_UNRESOLVED_PATTERN_MATCHES",
          "limitation": "Pattern scan cannot prove absence of every secret; inspect committed file inventory as well."}
with open(a.output, "w", encoding="utf-8") as f:
    json.dump(report, f, indent=2, ensure_ascii=False)
print(json.dumps(report, ensure_ascii=False))
raise SystemExit(1 if findings else 0)
