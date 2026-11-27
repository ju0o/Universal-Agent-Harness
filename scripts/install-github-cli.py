"""Install a pinned official gh binary in the owned Linux prefix; no global account change."""
import hashlib,io,os,pathlib,shutil,subprocess,tarfile,tempfile,urllib.request
base=pathlib.Path.home()/'.local/share/uah'
for item in [base,*base.parents]:
    assert not item.is_symlink(), 'symlink ancestor rejected'
assert base.stat().st_uid==os.getuid() and (base/'.uah-environment-owner').read_text().strip()=='UAH-CLI-ENV-20261127'
for name in ['toolchain','downloads','bin']:
    item=base/name;assert item.is_dir() and not item.is_symlink() and item.stat().st_uid==os.getuid()
version='2.103.3';target=base/'toolchain'/('gh-'+version);link=base/'bin/gh';binary=target/'bin/gh'
assert not target.is_symlink()
if link.exists() or link.is_symlink():assert link.is_symlink() and link.resolve()==binary
if target.exists():
    assert (target/'.uah-owner').read_text()=='UAH-CLI-ENV-20261127'
else:
    archive='gh_'+version+'_linux_amd64.tar.gz'
    url='https://github.com/cli/cli/releases/download/v'+version+'/'
    checks=urllib.request.urlopen(url+'gh_'+version+'_checksums.txt',timeout=30).read().decode()
    expected=next(line.split()[0] for line in checks.splitlines() if line.split()[-1]==archive)
    data=urllib.request.urlopen(url+archive,timeout=90).read()
    assert hashlib.sha256(data).hexdigest()==expected
    temporary=pathlib.Path(tempfile.mkdtemp(prefix='gh-install-',dir=base/'downloads'))
    try:
        with tarfile.open(fileobj=io.BytesIO(data),mode='r:gz') as bundle:bundle.extractall(temporary,filter='data')
        unpacked=temporary/('gh_'+version+'_linux_amd64')
        (unpacked/'.uah-owner').write_text('UAH-CLI-ENV-20261127')
        unpacked.rename(target)
    finally:shutil.rmtree(temporary)
if not link.is_symlink():link.symlink_to(binary)
subprocess.run([str(binary),'--version'],check=True)
