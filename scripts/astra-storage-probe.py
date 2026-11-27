"""Bounded synthetic storage timing; no settings changes or credential reads."""
import json
import os
import pathlib
import sqlite3
import tempfile
import time

with tempfile.TemporaryDirectory(prefix='uah-astra-storage-') as root:
    samples = []
    for index in range(6):
        started = time.monotonic()
        with open(pathlib.Path(root) / str(index), 'xb') as out:
            out.write(b'synthetic\n')
            out.flush()
            os.fsync(out.fileno())
        samples.append(round((time.monotonic() - started) * 1000, 3))
    database = sqlite3.connect(str(pathlib.Path(root) / 'probe.db'))
    database.execute('PRAGMA journal_mode=WAL')
    sync = database.execute('PRAGMA synchronous').fetchone()[0]
    database.execute('CREATE TABLE probe(n INTEGER)')
    commits = []
    for index in range(6):
        started = time.monotonic()
        database.execute('INSERT INTO probe VALUES(?)', (index,))
        database.commit()
        commits.append(round((time.monotonic() - started) * 1000, 3))
    database.close()
    print(json.dumps({'uptime': pathlib.Path('/proc/uptime').read_text().strip(),
                     'fsyncMs': samples, 'sqliteSynchronous': sync, 'sqliteCommitMs': commits}))
