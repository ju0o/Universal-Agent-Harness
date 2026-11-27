#!/usr/bin/env python3
"""Validate a private installer root before writes; never adopt unmarked data.

stdin is the shell's exact generated env.sh payload. A legacy env.sh is accepted
only if byte-identical to that payload in an owned root. Credential contents are
never read. This cooperative-user guard is not an adversarial OS-user sandbox.
"""
import argparse
import os
from pathlib import Path
import stat
import sys
import tempfile

OWNER = b"UAH-CLI-ENV-20261127\n"
HEADER = b"# UAH-CLI-ENV-20261127 managed environment\n"
DIRECTORIES = ("toolchain", "downloads", "bin", "profiles", "accounts")


def require(condition, message):
    if not condition:
        raise ValueError(message)


def metadata(path):
    try:
        return path.lstat()
    except FileNotFoundError:
        return None


def owned_regular(path):
    info = metadata(path)
    require(info is not None and stat.S_ISREG(info.st_mode) and info.st_nlink == 1,
            "Installer metadata must be a regular file, not a link")
    require(info.st_uid == os.geteuid() and not info.st_mode & 0o022,
            "Installer metadata has foreign ownership or unsafe write permissions")


def base_path(raw):
    require(os.name == "posix" and os.geteuid() != 0, "Use the dedicated non-root POSIX user")
    require(raw.startswith("/") and not raw.startswith("//") and "\x00" not in raw,
            "An absolute local installer root is required")
    require(not any(part in (".", "..") for part in raw.split("/")), "Installer root traversal rejected")
    base = Path(raw)
    require(base != Path("/") and base != Path.home(), "A dedicated installer root is required")
    for entry in [*reversed(base.parents), base]:
        info = metadata(entry)
        if info is not None:
            require(stat.S_ISDIR(info.st_mode), "Installer root/ancestor is not a real directory")
            require(info.st_uid in (0, os.geteuid()), "Installer ancestor has a foreign owner")
            require(not info.st_mode & 0o022 or info.st_mode & stat.S_ISVTX,
                    "Installer ancestor is writable by other users without sticky protection")
    return base


def inspect_tree(root):
    info = metadata(root)
    if info is None:
        return
    require(stat.S_ISDIR(info.st_mode), "Installer writable directory is a link or non-directory")
    pending = [root]
    while pending:
        directory = pending.pop()
        info = directory.lstat()
        require(info.st_uid == os.geteuid() and not info.st_mode & 0o022,
                "Installer subtree has foreign ownership or unsafe write permissions")
        for entry in directory.iterdir():
            child = entry.lstat()
            require(child.st_uid == os.geteuid(), "Installer subtree has a foreign owner")
            if stat.S_ISLNK(child.st_mode):
                target = entry.resolve(strict=True)
                require(os.path.commonpath((str(root), str(target))) == str(root)
                        and target.is_file(), "Installer subtree link escapes its owned files")
                target_info = target.stat()
                require(target_info.st_uid == os.geteuid() and target_info.st_nlink == 1
                        and not target_info.st_mode & 0o022, "Installer alias target is unsafe")
            elif stat.S_ISDIR(child.st_mode):
                pending.append(entry)
            else:
                require(stat.S_ISREG(child.st_mode) and child.st_nlink == 1
                        and not child.st_mode & 0o022, "Installer subtree contains an unsafe file")


def validate(base, payload):
    require(0 < len(payload) <= 65536 and b"\x00" not in payload and payload.endswith(b"\n"),
            "Invalid generated environment payload")
    info = metadata(base)
    if info is None:
        return False
    require(info.st_uid == os.geteuid() and not info.st_mode & 0o022,
            "Installer root has foreign ownership or unsafe write permissions")
    marker = base / ".uah-environment-owner"
    owned_regular(marker)
    require(marker.read_bytes() == OWNER, "Existing installer root is not owned by this task")
    env = base / "env.sh"
    if metadata(env) is not None:
        owned_regular(env)
        require(env.read_bytes() in (payload, HEADER + payload),
                "Existing env.sh differs; preserve it and review migration")
    for name in DIRECTORIES:
        target = base / name
        current = metadata(target)
        if current is not None:
            require(stat.S_ISDIR(current.st_mode) and current.st_uid == os.geteuid()
                    and not current.st_mode & 0o022, "Installer writable directory is unsafe")
        if name in ("toolchain", "downloads", "bin"):
            inspect_tree(target)
    return True


def create_layout(base, exists):
    if not exists:
        base.mkdir(mode=0o700, parents=True, exist_ok=False)
        with (base / ".uah-environment-owner").open("xb") as stream:
            stream.write(OWNER)
            stream.flush()
            os.fsync(stream.fileno())
    for name in DIRECTORIES:
        (base / name).mkdir(mode=0o700, exist_ok=True)


def replace_environment(base, payload):
    env, desired = base / "env.sh", HEADER + payload
    if metadata(env) is not None and env.read_bytes() == desired:
        return
    temporary = None
    try:
        with tempfile.NamedTemporaryFile(dir=base, prefix=".env-owned-", delete=False) as stream:
            temporary = Path(stream.name)
            stream.write(desired)
            stream.flush()
            os.fsync(stream.fileno())
        validate(base_path(str(base)), payload)
        os.replace(temporary, env)
        temporary = None
    finally:
        if temporary is not None:
            temporary.unlink()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("check", "prepare", "write-env"))
    parser.add_argument("root")
    args = parser.parse_args()
    os.umask(0o077)
    base = base_path(args.root)
    payload = sys.stdin.buffer.read(65537)
    exists = validate(base, payload)
    if args.action == "write-env":
        require(exists, "Prepare the owned installer root first")
        replace_environment(base, payload)
    elif args.action == "prepare":
        create_layout(base, exists)
    print("Installer ownership " + args.action + " passed")


if __name__ == "__main__":
    try:
        main()
    except (ValueError, OSError, RuntimeError):
        print("Installer ownership operation failed; preserve existing data and review task-owned partial files",
              file=sys.stderr)
        sys.exit(1)
