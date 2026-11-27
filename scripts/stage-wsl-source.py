"""Source overlays are retired; no filesystem or subprocess operations occur."""
import sys


def main():
    print(
        "Source overlay disabled: the existing WSL scratch has no destination ownership manifest. "
        "Preserve all dirty files; use a reviewed commit bundle and scripts/sync-release.sh "
        "to stage a fresh immutable release directory instead. "
        "This command does not adopt, overwrite, clean or delete the scratch checkout.",
        file=sys.stderr,
    )
    return 2


if __name__ == "__main__":
    sys.exit(main())
