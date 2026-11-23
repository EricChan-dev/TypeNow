#!/usr/bin/env python3
"""Artifact release transaction. Standard library only; never provisions dependencies."""
import argparse
import fcntl
import hashlib
import io
import json
import os
from pathlib import Path, PurePosixPath
import re
import shlex
import shutil
import signal
import subprocess
import sys
import tarfile
import tempfile
import time
import uuid

PROTECTED = ('public/uploads', 'public/images/courses', 'public/media/phonetics')
# Turbopack 把经 pnpm 符号链接解析的外部依赖写成 .next/node_modules/<包名>-<hash>。
SHIM_NAME = re.compile(r'^(?P<package>(?:@[^/]+/)?[^/]+)-[0-9a-f]{16}$')
META = ('next.config.ts', 'package.json', '.deploy-rev', '.deploy-public-manifest.json', '.deploy-build-id')


def digest(path):
    h = hashlib.sha256()
    with Path(path).open('rb') as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b''):
            h.update(block)
    return h.hexdigest()


def public_path(name):
    parts = PurePosixPath(name).parts
    if not name.startswith('public/') or '..' in parts or name != str(PurePosixPath(name)):
        raise ValueError('unsafe public path: ' + name)
    if any(name == p or name.startswith(p + '/') for p in PROTECTED):
        raise ValueError('protected public path: ' + name)
    return name


def safe_target(root, name):
    target = root / name
    for item in [target, *target.parents]:
        if item == root:
            break
        if item.is_symlink():
            raise ValueError('symlink target refused: ' + str(item))
    if target.exists() and not target.is_file():
        raise ValueError('non-file target refused: ' + str(target))
    return target


def shim_aliases(repo):
    """收集 Turbopack 的外部依赖别名：<包名>-<hash> → 真实包名。

    Turbopack 把经 pnpm 符号链接解析的外部依赖改写成
    `.next/node_modules/<包名>-<hash>` 并且只在该目录下放一个指向构建机
    pnpm store 的链接。链接不随归档跨机器迁移，服务会「起得来但每个请求
    500」（实测 `Cannot find module 'mysql2-6e984fd308d41e98/promise'`）。
    这里把别名记下来，归档时把构建产物里的别名换回真实包名，由服务器上已
    安装的 node_modules 解析；子路径（`/promise`）和包内依赖都回到 pnpm
    正常解析链路上。
    """
    root = repo / '.next/node_modules'
    aliases = {}
    for shim in sorted(root.iterdir() if root.is_dir() else []):
        match = SHIM_NAME.match(shim.name)
        if not match or not (shim.is_symlink() or shim.is_dir()):
            raise ValueError('unexpected build dependency entry: ' + shim.name)
        aliases[shim.name] = match.group('package')
    return aliases


TEXT_SUFFIXES = ('.js', '.mjs', '.cjs')


def rewrite_externals(path, aliases):
    """返回替换过外部别名的内容；没有改动时返回 None（按原文件归档）。"""
    if not aliases or path.suffix not in TEXT_SUFFIXES:
        return None
    data = path.read_bytes()
    rewritten = data
    for alias, package in aliases.items():
        rewritten = rewritten.replace(alias.encode(), package.encode())
    return None if rewritten == data else rewritten


def pack(repo, output):
    repo, output = Path(repo), Path(output)
    dirty = subprocess.check_output(['git', '-C', str(repo), 'status', '--porcelain', '--untracked-files=no'], text=True)
    if dirty:
        raise ValueError('dirty tracked worktree; commit before packaging')
    build = (repo / '.next/BUILD_ID').read_text().strip()
    if not build or not (repo / '.next/server').is_dir() or not (repo / '.next/static').is_dir():
        raise ValueError('incomplete build')
    names = subprocess.check_output(['git', '-C', str(repo), 'ls-files', '-z', '--', 'public/']).decode().split('\0')
    public = sorted(public_path(p) for p in names if p and (repo / p).exists())
    revision = subprocess.check_output(['git', '-C', str(repo), 'rev-parse', 'HEAD'], text=True).strip()
    manifest = {'build': build, 'revision': revision, 'public': public}
    with tempfile.TemporaryDirectory(prefix='typenow-manifest-') as tmp:
        meta = Path(tmp) / 'release.json'
        meta.write_text(json.dumps(manifest))
        aliases = shim_aliases(repo)
        with tarfile.open(output, 'w:gz') as archive:
            archive.add(meta, arcname='release.json')
            for name in ['next.config.ts', 'package.json', 'pnpm-lock.yaml', *public]:
                path = safe_target(repo, name)
                archive.add(path, arcname=name, recursive=False)
            for path in sorted((repo / '.next').rglob('*')):
                rel = path.relative_to(repo)
                if any(p in ('cache', 'dev') for p in rel.parts[1:]):
                    continue
                # .next/node_modules 是 Turbopack 的外部依赖垫片，单独改写：
                # 原样归档会把构建机的 pnpm store 路径带到服务器上。
                if len(rel.parts) > 1 and rel.parts[1] == 'node_modules':
                    continue
                if path.is_symlink() or not (path.is_file() or path.is_dir()):
                    raise ValueError('unsupported build entry: ' + str(rel))
                rewritten = rewrite_externals(path, aliases) if path.is_file() else None
                if rewritten is None:
                    archive.add(path, arcname=str(rel), recursive=False)
                else:
                    info = tarfile.TarInfo(name=str(rel))
                    info.size = len(rewritten)
                    info.mode = path.stat().st_mode & 0o777
                    info.mtime = int(path.stat().st_mtime)
                    archive.addfile(info, io.BytesIO(rewritten))

    return manifest


def pm2(args):
    command = 'pm2 ' + ' '.join(shlex.quote(a) for a in args)
    return subprocess.check_output(['su', '-', 'admin', '-c', command], text=True)


def preflight_runtime(app, name):
    for tool in ('su', 'curl', 'node'):
        if not shutil.which(tool):
            raise RuntimeError('missing remote tool: ' + tool)
    processes = [p for p in json.loads(pm2(['jlist'])) if p.get('name') == name]
    if len(processes) != 1:
        raise RuntimeError('expected exactly one existing PM2 process')
    env = processes[0].get('pm2_env', {})
    if env.get('exec_mode') != 'fork_mode' or Path(env.get('pm_cwd', '')).resolve() != app.resolve():
        raise RuntimeError('PM2 must be single fork process with expected cwd')
    # 验证关键已安装依赖，而不是把相同 lock 错当成 node_modules 完整证明。
    package = json.loads((app / 'package.json').read_text())
    for dep in ('next', 'react', 'react-dom', '@sentry/nextjs'):
        expected = package.get('dependencies', {}).get(dep)
        if expected is None:
            continue
        code = 'process.stdout.write(require(' + json.dumps(dep + '/package.json') + ').version)'
        version = subprocess.check_output(['node', '-e', code], cwd=app, text=True).strip()
        if not expected.startswith(('^', '~')) and expected != version:
            raise RuntimeError('installed dependency mismatch: ' + dep)


def verify_running(app, name, previous_pid):
    from urllib.parse import quote
    processes = [p for p in json.loads(pm2(['jlist'])) if p.get('name') == name]
    if len(processes) != 1:
        raise RuntimeError('runtime process count mismatch')
    process = processes[0]
    env = process.get('pm2_env', {})
    if not process.get('pid') or process['pid'] == previous_pid:
        raise RuntimeError('restart did not produce a new PID')
    if env.get('status') != 'online' or env.get('exec_mode') != 'fork_mode' or Path(env.get('pm_cwd', '')).resolve() != app.resolve():
        raise RuntimeError('runtime PM2 state/cwd mismatch')
    files = sorted(p for p in (app / '.next/static').rglob('*') if p.is_file())
    if not files:
        raise RuntimeError('no static asset to verify')
    asset = min(files, key=lambda p: p.stat().st_size)
    url = 'http://127.0.0.1:3000/_next/static/' + quote(asset.relative_to(app / '.next/static').as_posix())
    body = subprocess.check_output(['curl', '-fsS', '--max-time', '10', url])
    if hashlib.sha256(body).hexdigest() != digest(asset):
        raise RuntimeError('served static asset mismatch')


def restart(name):
    previous = [p.get('pid') for p in json.loads(pm2(['jlist'])) if p.get('name') == name]
    pm2(['restart', name, '--update-env'])
    return previous[0] if len(previous) == 1 else None


def healthy():
    for _ in range(30):
        result = subprocess.run(['curl', '-s', '-o', '/dev/null', '-w', '%{http_code}', '--max-time', '5', 'http://127.0.0.1:3000/login'], capture_output=True, text=True)
        if result.returncode == 0 and result.stdout == '200':
            return True
        time.sleep(2)
    return False


def extract(archive, stage):
    with tarfile.open(archive) as tar:
        entries = tar.getmembers()
        seen = set()
        for entry in entries:
            name = entry.name
            parts = PurePosixPath(name).parts
            if not parts or name.startswith('/') or '..' in parts or name != str(PurePosixPath(name)) or name in seen:
                raise ValueError('unsafe archive entry')
            seen.add(name)
            if not (entry.isfile() or entry.isdir()):
                raise ValueError('archive links/devices refused')
            if parts[0] not in ('.next', 'public', 'next.config.ts', 'package.json', 'pnpm-lock.yaml', 'release.json'):
                raise ValueError('unexpected archive entry')
            if parts[0] == 'public' and len(parts) > 1:
                public_path(name)
        # 输入逐项校验后手动解包，不使用版本相关的 extractall 默认策略。
        for entry in entries:
            dest = stage / entry.name
            if entry.isdir():
                dest.mkdir(parents=True, exist_ok=True)
            else:
                dest.parent.mkdir(parents=True, exist_ok=True)
                with tar.extractfile(entry) as src, dest.open('wb') as out:
                    shutil.copyfileobj(src, out)
                dest.chmod(entry.mode & 0o777)


def atomic_text(path, text):
    tmp = path.with_name(path.name + '.tmp-' + uuid.uuid4().hex)
    try:
        tmp.write_text(text)
        os.replace(tmp, path)
    finally:
        tmp.unlink(missing_ok=True)


def deploy(app, archive, expected_sha, name, keep):
    app, archive = Path(app), Path(archive)
    if not app.is_absolute() or not app.is_dir() or app.is_symlink() or keep < 1 or not re.fullmatch(r'[A-Za-z0-9_-]+', name):
        raise ValueError('invalid deployment parameters')
    with (app / '.deploy.lock').open('a') as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise RuntimeError('deployment lock already held')
        if (app / '.deploy-active').exists():
            raise RuntimeError('incomplete deployment journal; manual recovery required')
        if digest(archive) != expected_sha:
            raise RuntimeError('archive checksum mismatch')
        # 解包前保守预留：压缩包展开大小 + 旧 public/config 备份 + 16MiB。
        with tarfile.open(archive) as tar:
            needed = sum(e.size for e in tar.getmembers()) * 2 + 16 * 1024 * 1024
        if shutil.disk_usage(app).free < needed:
            raise RuntimeError('insufficient disk space')
        with tempfile.TemporaryDirectory(prefix='.deploy-stage-', dir=app) as temporary:
            stage = Path(temporary)
            extract(archive, stage)
            release = json.loads((stage / 'release.json').read_text())
            if not release['build'] or (stage / '.next/BUILD_ID').read_text().strip() != release['build'] or not (stage / '.next/server').is_dir() or not (stage / '.next/static').is_dir():
                raise RuntimeError('invalid BUILD_ID/build shape')
            if not (app / 'pnpm-lock.yaml').is_file() or digest(app / 'pnpm-lock.yaml') != digest(stage / 'pnpm-lock.yaml'):
                raise RuntimeError('dependency lock mismatch; provision separately, no automatic install')
            old_package = json.loads((app / 'package.json').read_text())
            new_package = json.loads((stage / 'package.json').read_text())
            for key in ('dependencies', 'devDependencies', 'optionalDependencies', 'packageManager'):
                if old_package.get(key) != new_package.get(key):
                    raise RuntimeError('dependency declarations mismatch: ' + key)
            preflight_runtime(app, name)
            new = set(public_path(p) for p in release['public'])
            old = set()
            manifest = app / '.deploy-public-manifest.json'
            if manifest.exists():
                old = set(public_path(p) for p in json.loads(manifest.read_text()))
            touched = sorted(old | new)
            for p in touched:
                safe_target(app, p)
            for p in new:
                if not (stage / p).is_file():
                    raise RuntimeError('managed public file missing: ' + p)
            for p in META:
                safe_target(app, p)
            if (app / '.next').is_symlink():
                raise RuntimeError('symlink .next refused')
            token = str(time.time_ns()) + '-' + uuid.uuid4().hex[:8]
            backup = app / '.deploy-backups' / token
            backup.mkdir(parents=True)
            paths = [*META, *touched]
            present = []
            owners = {}
            try:
                for p in paths:
                    src = app / p
                    if src.exists():
                        dest = backup / 'files' / p
                        dest.parent.mkdir(parents=True, exist_ok=True)
                        shutil.copy2(src, dest)
                        present.append(p)
                        stat = src.stat()
                        owners[p] = [stat.st_uid, stat.st_gid]
            except BaseException:
                shutil.rmtree(backup)
                raise
            had_build = (app / '.next').exists()
            journal = {'backup': str(backup), 'paths': paths, 'present': present, 'owners': owners, 'had_build': had_build}
            (backup / 'journal.json').write_text(json.dumps(journal, indent=2))
            atomic_text(app / '.deploy-active', json.dumps(journal))
            previous_handlers = {}
            def interrupted(signum, frame):
                raise RuntimeError('interrupted by signal ' + str(signum))
            for sig in (signal.SIGTERM, signal.SIGHUP, signal.SIGINT):
                previous_handlers[sig] = signal.signal(sig, interrupted)
            try:
                if had_build:
                    os.replace(app / '.next', backup / '.next')
                os.replace(stage / '.next', app / '.next')
                for p in ['next.config.ts', 'package.json', *sorted(new)]:
                    dest = app / p
                    dest.parent.mkdir(parents=True, exist_ok=True)
                    shutil.copy2(stage / p, dest)
                for p in old - new:
                    (app / p).unlink(missing_ok=True)
                # 上传用户的数据目录不改 owner；仅本次受管文件和构建属于 admin。
                if os.geteuid() == 0:
                    import pwd
                    uid = pwd.getpwnam('admin').pw_uid
                    gid = pwd.getpwnam('admin').pw_gid
                    for root, dirs, files in os.walk(app / '.next'):
                        os.chown(root, uid, gid)
                        for file in files:
                            os.chown(Path(root) / file, uid, gid)
                    for p in ['next.config.ts', 'package.json', *new]:
                        os.chown(app / p, uid, gid)
                previous_pid = restart(name)
                if not healthy():
                    raise RuntimeError('new release health failed')
                verify_running(app, name, previous_pid)
                if (app / '.next/BUILD_ID').read_text().strip() != release['build']:
                    raise RuntimeError('live BUILD_ID mismatch')
                atomic_text(app / '.deploy-public-manifest.json', json.dumps(sorted(new)))
                atomic_text(app / '.deploy-rev', release['revision'] + '\n')
                atomic_text(app / '.deploy-build-id', release['build'] + '\n')
                (app / '.deploy-active').unlink()
            except BaseException as error:
                for sig in previous_handlers:
                    signal.signal(sig, signal.SIG_IGN)
                failures = []
                def attempt(action):
                    try:
                        action()
                    except BaseException as recovery_error:
                        failures.append(str(recovery_error))
                # rename 已完成但 Python 尚未更新变量时也可能收到信号；以磁盘事实恢复。
                saved_build = (backup / '.next').exists()
                if (saved_build or not had_build) and (app / '.next').exists():
                    attempt(lambda: shutil.rmtree(app / '.next'))
                if saved_build:
                    attempt(lambda: os.replace(backup / '.next', app / '.next'))
                for p in paths:
                    if p in present:
                        attempt(lambda p=p: shutil.copy2(backup / 'files' / p, app / p))
                        attempt(lambda p=p: os.chown(app / p, *owners[p]))
                    else:
                        attempt(lambda p=p: (app / p).unlink(missing_ok=True))
                if had_build:
                    recovery_pid = None
                    try:
                        recovery_pid = restart(name)
                    except BaseException as recovery_error:
                        failures.append(str(recovery_error))
                    try:
                        if not healthy():
                            failures.append('restored health failed')
                        else:
                            verify_running(app, name, recovery_pid)
                    except BaseException as recovery_error:
                        failures.append(str(recovery_error))
                else:
                    failures.append('no previous build to restart')
                if failures:
                    raise RuntimeError('RECOVERY FAILED; journal retained: ' + '; '.join(failures)) from error
                (app / '.deploy-active').unlink()
                raise RuntimeError('deployment failed; previous release restored and healthy: ' + str(error)) from error
            finally:
                for sig, handler in previous_handlers.items():
                    signal.signal(sig, handler)
            # 提交后的清理失败不能把一个健康版本重新回滚。
            try:
                (backup / 'committed').touch()
                completed = sorted(p for p in backup.parent.iterdir() if p.is_dir() and (p / 'committed').exists())
                for stale in completed[:-keep]:
                    shutil.rmtree(stale)
            except OSError as error:
                print('WARNING: committed release cleanup failed: ' + str(error), file=sys.stderr)
            return release


def main():
    parser = argparse.ArgumentParser()
    sub = parser.add_subparsers(dest='command', required=True)
    p = sub.add_parser('pack')
    p.add_argument('repo')
    p.add_argument('output')
    p = sub.add_parser('deploy')
    p.add_argument('app')
    p.add_argument('archive')
    p.add_argument('sha')
    p.add_argument('name')
    p.add_argument('keep', type=int)
    args = parser.parse_args()
    if args.command == 'pack':
        print(json.dumps(pack(args.repo, args.output)))
    else:
        print(json.dumps(deploy(args.app, args.archive, args.sha, args.name, args.keep)))


if __name__ == '__main__':
    try:
        main()
    except Exception as error:
        print('ERROR: ' + str(error), file=sys.stderr)
        sys.exit(1)
