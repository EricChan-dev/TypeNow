"""Offline deployment transaction regression tests; never contacts a server."""
import fcntl
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import shutil
import subprocess
import tarfile
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
HELPER = ROOT / 'scripts/deploy_artifacts.py'


class DeploymentTests(unittest.TestCase):
    def setUp(self):
        self.assertTrue(HELPER.exists(), 'transaction helper must exist')
        spec = importlib.util.spec_from_file_location('release', HELPER)
        self.m = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(self.m)
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.base = Path(self.tmp.name)
        self.repo = self.base / 'repo'
        self.app = self.base / 'app'
        for root, version in [(self.repo, 'NEW'), (self.app, 'OLD')]:
            for name, text in {'.next/BUILD_ID': version, '.next/server/a': version,
                               '.next/static/a.js': version, 'next.config.ts': version,
                               'package.json': json.dumps({'version': version, 'dependencies': {'next': '16.2.4'}}),
                               'pnpm-lock.yaml': 'same-lock', 'public/changed.txt': version}.items():
                p = root / name
                p.parent.mkdir(parents=True, exist_ok=True)
                p.write_text(text)
        (self.repo / 'public/new file.txt').write_text('NEW')
        (self.app / 'public/deleted.txt').write_text('OLD')
        (self.app / 'public/uploads').mkdir()
        (self.app / 'public/uploads/user.png').write_text('USER')
        (self.app / 'public/unknown.txt').write_text('UNKNOWN')
        (self.app / '.deploy-public-manifest.json').write_text(json.dumps(['public/changed.txt', 'public/deleted.txt']))
        (self.app / '.deploy-rev').write_text('OLDREV')
        (self.app / 'next.config.ts').chmod(0o640)
        self.old_files = {p: ((self.app / p).read_bytes(), (self.app / p).stat().st_mode & 0o777) for p in ('next.config.ts', 'package.json', '.deploy-public-manifest.json')}
        subprocess.run(['git', 'init', '-q', str(self.repo)], check=True)
        subprocess.run(['git', '-C', str(self.repo), 'add', '.'], check=True)
        subprocess.run(['git', '-C', str(self.repo), '-c', 'user.name=test', '-c', 'user.email=test@invalid', 'commit', '-qm', 'fixture'], check=True)
        self.archive = self.base / 'release.tgz'
        self.m.pack(self.repo, self.archive)
        self.sha = hashlib.sha256(self.archive.read_bytes()).hexdigest()
        self.restart = self.enter(patch.object(self.m, 'restart'))
        self.health = self.enter(patch.object(self.m, 'healthy', return_value=True))
        if hasattr(self.m, 'verify_running'):
            self.enter(patch.object(self.m, 'verify_running'))
        self.actual_preflight = self.m.preflight_runtime
        self.enter(patch.object(self.m, 'preflight_runtime'))

    def enter(self, ctx):
        value = ctx.__enter__()
        self.addCleanup(ctx.__exit__, None, None, None)
        return value

    def deploy(self):
        return self.m.deploy(self.app, self.archive, self.sha, 'typenow', 2)

    def assert_old(self):
        self.assertEqual((self.app / '.next/BUILD_ID').read_text(), 'OLD')
        self.assertEqual((self.app / 'next.config.ts').read_text(), 'OLD')
        self.assertEqual((self.app / 'public/changed.txt').read_text(), 'OLD')
        self.assertEqual((self.app / 'public/deleted.txt').read_text(), 'OLD')
        self.assertFalse((self.app / 'public/new file.txt').exists())
        self.assertEqual((self.app / '.deploy-rev').read_text(), 'OLDREV')
        for path, (content, mode) in self.old_files.items():
            if path == '.deploy-public-manifest.json' and self._testMethodName == 'test_protected_manifest_refused':
                continue
            self.assertEqual((self.app / path).read_bytes(), content)
            self.assertEqual((self.app / path).stat().st_mode & 0o777, mode)
        self.assert_users()

    def assert_users(self):
        self.assertEqual((self.app / 'public/uploads/user.png').read_text(), 'USER')
        self.assertEqual((self.app / 'public/unknown.txt').read_text(), 'UNKNOWN')

    def test_success(self):
        self.deploy()
        self.assertEqual((self.app / '.next/BUILD_ID').read_text(), 'NEW')
        self.assertEqual((self.app / 'next.config.ts').read_text(), 'NEW')
        self.assertTrue((self.app / 'public/new file.txt').exists())
        self.assertFalse((self.app / 'public/deleted.txt').exists())
        self.restart.assert_called_once()
        self.assert_users()
        self.assertFalse((self.app / '.deploy-active').exists())

    def test_checksum_before_mutation(self):
        self.archive.write_bytes(self.archive.read_bytes() + b'corrupt')
        with self.assertRaisesRegex(Exception, 'checksum'):
            self.deploy()
        self.assert_old()
        self.restart.assert_not_called()

    def test_dependencies_fail_closed(self):
        (self.app / 'pnpm-lock.yaml').write_text('different')
        with self.assertRaisesRegex(Exception, 'dependenc'):
            self.deploy()
        self.assert_old()
        self.restart.assert_not_called()

    def test_restart_failure_restores_all(self):
        self.restart.side_effect = [RuntimeError('restart injected'), None]
        with self.assertRaisesRegex(Exception, 'restored'):
            self.deploy()
        self.assert_old()
        self.assertEqual(self.restart.call_count, 2)

    def test_health_failure_restores_all(self):
        self.health.side_effect = [False, True]
        with self.assertRaisesRegex(Exception, 'restored'):
            self.deploy()
        self.assert_old()

    def test_recovery_failure_retains_journal(self):
        self.restart.side_effect = RuntimeError('restart injected')
        with self.assertRaisesRegex(Exception, 'RECOVERY FAILED'):
            self.deploy()
        self.assertTrue((self.app / '.deploy-active').exists())

    def test_config_copy_failure_restores_all(self):
        original = self.m.shutil.copy2
        fired = False
        def fail(src, dst, *args, **kwargs):
            nonlocal fired
            if Path(dst) == self.app / 'next.config.ts' and not fired:
                fired = True
                raise OSError('copy injected')
            return original(src, dst, *args, **kwargs)
        with patch.object(self.m.shutil, 'copy2', side_effect=fail):
            with self.assertRaisesRegex(Exception, 'restored'):
                self.deploy()
        self.assert_old()

    def test_lock_refuses_concurrent_release(self):
        with (self.app / '.deploy.lock').open('w') as lock:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            with self.assertRaisesRegex(Exception, 'lock'):
                self.deploy()
        self.assert_old()
        self.restart.assert_not_called()

    def test_missing_manifest_does_not_guess_deletions(self):
        (self.app / '.deploy-public-manifest.json').unlink()
        self.deploy()
        self.assertTrue((self.app / 'public/deleted.txt').exists())
        self.assert_users()

    def test_incomplete_journal_blocks(self):
        (self.app / '.deploy-active').write_text('interrupted')
        with self.assertRaisesRegex(Exception, 'incomplete'):
            self.deploy()
        self.assert_old()

    def test_dry_run_never_connects(self):
        scripts = self.repo / 'scripts'
        scripts.mkdir()
        shutil.copy2(ROOT / 'scripts/deploy-artifacts.sh', scripts)
        shutil.copy2(HELPER, scripts)
        bin_dir = self.base / 'bin'
        bin_dir.mkdir()
        for cmd in ('ssh', 'scp'):
            p = bin_dir / cmd
            p.write_text('#!/bin/sh\necho NETWORK_ATTEMPT >&2\nexit 99\n')
            p.chmod(0o755)
        env = dict(os.environ, PATH=str(bin_dir) + ':' + os.environ['PATH'], DRY_RUN='1', SKIP_BUILD='1')
        result = subprocess.run(['bash', str(scripts / 'deploy-artifacts.sh')], env=env, capture_output=True, text=True)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertNotIn('NETWORK_ATTEMPT', result.stderr)

    def test_allow_dependency_change_rejected(self):
        scripts = self.repo / 'scripts'
        scripts.mkdir()
        shutil.copy2(ROOT / 'scripts/deploy-artifacts.sh', scripts)
        shutil.copy2(HELPER, scripts)
        bin_dir = self.base / 'bin'
        bin_dir.mkdir()
        for cmd in ('ssh', 'scp'):
            p = bin_dir / cmd
            p.write_text('#!/bin/sh\nexit 99\n')
            p.chmod(0o755)
        env = dict(os.environ, PATH=str(bin_dir) + ':' + os.environ['PATH'], ALLOW_DEPS_CHANGE='1', SKIP_BUILD='1', DRY_RUN='1')
        result = subprocess.run(['bash', str(scripts / 'deploy-artifacts.sh')], env=env, capture_output=True, text=True)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('ALLOW_DEPS_CHANGE is forbidden', result.stderr)

    def test_public_copy_failure_restores_deleted_and_added(self):
        original = self.m.shutil.copy2
        fired = False
        def fail(src, dst, *args, **kwargs):
            nonlocal fired
            if Path(dst) == self.app / 'public/new file.txt' and not fired:
                fired = True
                raise OSError('public injected')
            return original(src, dst, *args, **kwargs)
        with patch.object(self.m.shutil, 'copy2', side_effect=fail):
            with self.assertRaisesRegex(Exception, 'restored'):
                self.deploy()
        self.assert_old()

    def test_second_rename_failure_restores_old_build(self):
        original = self.m.os.replace
        fired = False
        def fail(src, dst):
            nonlocal fired
            if Path(dst) == self.app / '.next' and not fired:
                fired = True
                raise OSError('rename injected')
            return original(src, dst)
        with patch.object(self.m.os, 'replace', side_effect=fail):
            with self.assertRaisesRegex(Exception, 'restored'):
                self.deploy()
        self.assert_old()

    def test_metadata_failure_restores_absent_metadata(self):
        original = self.m.atomic_text
        def fail(path, text):
            if path == self.app / '.deploy-build-id':
                raise OSError('metadata injected')
            return original(path, text)
        with patch.object(self.m, 'atomic_text', side_effect=fail):
            with self.assertRaisesRegex(Exception, 'restored'):
                self.deploy()
        self.assert_old()
        self.assertFalse((self.app / '.deploy-build-id').exists())

    def test_protected_manifest_refused(self):
        (self.app / '.deploy-public-manifest.json').write_text('["public/uploads/user.png"]')
        with self.assertRaisesRegex(Exception, 'protected'):
            self.deploy()
        self.assert_old()
        self.restart.assert_not_called()

    def test_symlink_public_parent_refused(self):
        (self.app / 'public/new file.txt').symlink_to(self.app / 'public/unknown.txt')
        with self.assertRaisesRegex(Exception, 'symlink'):
            self.deploy()
        self.assert_users()
        self.restart.assert_not_called()

    def test_prune_failure_keeps_healthy_commit(self):
        self.deploy()
        self.deploy()
        original = self.m.shutil.rmtree
        def fail(path, *args, **kwargs):
            if Path(path).parent == self.app / '.deploy-backups':
                raise OSError('prune injected')
            return original(path, *args, **kwargs)
        with patch.object(self.m.shutil, 'rmtree', side_effect=fail):
            self.deploy()
        self.assertEqual((self.app / '.next/BUILD_ID').read_text(), 'NEW')
        self.assertFalse((self.app / '.deploy-active').exists())

    def test_snapshot_failure_cleans_uncommitted_backup(self):
        original = self.m.shutil.copy2
        def fail(src, dst, *args, **kwargs):
            if '.deploy-backups' in str(dst):
                raise OSError('snapshot injected')
            return original(src, dst, *args, **kwargs)
        with patch.object(self.m.shutil, 'copy2', side_effect=fail):
            with self.assertRaisesRegex(Exception, 'snapshot injected'):
                self.deploy()
        self.assert_old()
        self.assertFalse(list((self.app / '.deploy-backups').iterdir()))

    def test_runtime_preflight_rejects_multiple_processes(self):
        with patch.object(self.m, 'pm2', return_value=json.dumps([{'name': 'typenow'}, {'name': 'typenow'}])), patch.object(self.m.shutil, 'which', return_value='/fake/tool'):
            with self.assertRaisesRegex(Exception, 'exactly one'):
                self.actual_preflight(self.app, 'typenow')

    def test_runtime_preflight_rejects_wrong_cwd(self):
        proc = [{'name': 'typenow', 'pm2_env': {'exec_mode': 'fork_mode', 'pm_cwd': '/wrong'}}]
        with patch.object(self.m, 'pm2', return_value=json.dumps(proc)), patch.object(self.m.shutil, 'which', return_value='/fake/tool'):
            with self.assertRaisesRegex(Exception, 'cwd'):
                self.actual_preflight(self.app, 'typenow')

    def test_runtime_preflight_rejects_installed_version(self):
        proc = [{'name': 'typenow', 'pm2_env': {'exec_mode': 'fork_mode', 'pm_cwd': str(self.app)}}]
        with patch.object(self.m, 'pm2', return_value=json.dumps(proc)), patch.object(self.m.shutil, 'which', return_value='/fake/tool'), patch.object(self.m.subprocess, 'check_output', return_value='15.0.0'):
            with self.assertRaisesRegex(Exception, 'installed dependency mismatch'):
                self.actual_preflight(self.app, 'typenow')

    def test_interrupted_upload_cleans_both_staging_directories(self):
        scripts = self.repo / 'scripts'
        scripts.mkdir()
        shutil.copy2(ROOT / 'scripts/deploy-artifacts.sh', scripts)
        shutil.copy2(HELPER, scripts)
        bin_dir = self.base / 'bin'
        bin_dir.mkdir()
        log = self.base / 'calls'
        ssh = bin_dir / 'ssh'
        ssh.write_text('#!/bin/sh\nprintf "%s\\n" "$*" >> "$CALL_LOG"\ncase "$*" in *mktemp*) echo /tmp/typenow-release.TEST123;; esac\n')
        scp = bin_dir / 'scp'
        scp.write_text('#!/bin/sh\necho scp-failed >> "$CALL_LOG"\nexit 42\n')
        ssh.chmod(0o755)
        scp.chmod(0o755)
        local_temp = self.base / 'local-temp'
        local_temp.mkdir()
        env = dict(os.environ, PATH=str(bin_dir) + ':' + os.environ['PATH'], SKIP_BUILD='1', DRY_RUN='0', CALL_LOG=str(log), TMPDIR=str(local_temp))
        result = subprocess.run(['bash', str(scripts / 'deploy-artifacts.sh')], env=env, capture_output=True, text=True)
        self.assertEqual(result.returncode, 42, result.stderr)
        self.assertIn('rm -rf -- /tmp/typenow-release.TEST123', log.read_text())
        self.assertFalse(list(local_temp.iterdir()))
        self.assertNotIn(' deploy ', log.read_text())

    def python_guard_probe(self, local_version, remote_version, python_bin=None):
        # 所有 SSH/SCP/build 均为离线替身；远端 shell 实际执行版本探针以验证排序。
        import sys
        import shlex
        scripts = self.repo / 'scripts'
        scripts.mkdir()
        shutil.copy2(ROOT / 'scripts/deploy-artifacts.sh', scripts)
        shutil.copy2(HELPER, scripts)
        log = self.base / 'guard-calls'
        local_bin = self.base / 'local-bin'
        remote_bin = self.base / 'remote-bin'
        def executable(directory, name, content):
            directory.mkdir(exist_ok=True)
            path = directory / name
            path.write_text('#!/bin/bash\n' + content)
            path.chmod(0o755)
        name = python_bin or 'python3'
        for directory, version in ((local_bin, local_version), (remote_bin, remote_version)):
            executable(directory, name,
                       'if [[ "$1" == -c && "$2" == *version_info* ]]; then\n'
                       'exec ' + shlex.quote(sys.executable) + ' -c ' +
                       shlex.quote('import sys; sys.version_info = ' + repr(version) + '; exec(sys.argv[1])') + ' "$2"\nfi\n'
                       'exec ' + shlex.quote(sys.executable) + ' "$@"\n')
        executable(local_bin, 'pnpm', 'echo build >> "$CALL_LOG"; exit 43\n')
        executable(local_bin, 'scp', 'echo upload >> "$CALL_LOG"; exit 42\n')
        executable(remote_bin, 'mktemp', 'echo remote-mktemp >> "$CALL_LOG"; echo /tmp/typenow-release.TEST123\n')
        executable(local_bin, 'ssh',
                   'echo ssh >> "$CALL_LOG"\n'
                   'PATH="$REMOTE_BIN:$PATH" /bin/bash -c "${!#}"\n')
        env = dict(os.environ, PATH=str(local_bin) + ':' + os.environ['PATH'],
                   REMOTE_BIN=str(remote_bin), CALL_LOG=str(log), DRY_RUN='0',
                   SKIP_BUILD='0' if local_version < (3, 8) else '1')
        if python_bin:
            env['PYTHON_BIN'] = python_bin
        result = subprocess.run(['bash', str(scripts / 'deploy-artifacts.sh')],
                                env=env, capture_output=True, text=True)
        return result, log.read_text() if log.exists() else ''

    def test_local_old_python_rejected_before_build(self):
        result, calls = self.python_guard_probe((3, 6, 8), (3, 8, 0))
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('Python 3.8+', result.stderr)
        self.assertEqual(calls, '')

    def test_remote_old_python_rejected_before_staging_or_upload(self):
        result, calls = self.python_guard_probe((3, 8, 0), (3, 6, 8))
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('Python 3.8+', result.stderr)
        self.assertEqual(calls.splitlines(), ['ssh'])

    def test_python_38_boundary_allows_upload(self):
        result, calls = self.python_guard_probe((3, 8, 0), (3, 8, 0))
        self.assertEqual(result.returncode, 42, result.stderr)
        self.assertIn('remote-mktemp', calls)
        self.assertIn('upload', calls)

    def test_python_bin_override_accepts_provisioned_interpreter(self):
        # 生产机默认 python3 是 3.6.8；运维装好 python3.11 后用 PYTHON_BIN 指过去。
        # 这条看住「旧默认解释器不再一票否决」——本测试里 python3 根本不存在，
        # 脚本必须完全依赖 PYTHON_BIN 通过本地与远端两道检查。
        result, calls = self.python_guard_probe((3, 11, 13), (3, 11, 13), python_bin='python3.11')
        self.assertEqual(result.returncode, 42, result.stderr)
        self.assertIn('remote-mktemp', calls)
        self.assertIn('upload', calls)

    def test_python_bin_rejects_unsafe_value(self):
        scripts = self.repo / 'scripts'
        scripts.mkdir()
        shutil.copy2(ROOT / 'scripts/deploy-artifacts.sh', scripts)
        result = subprocess.run(['bash', str(scripts / 'deploy-artifacts.sh')],
                                env=dict(os.environ, PYTHON_BIN='python3; touch /tmp/pwned'),
                                capture_output=True, text=True)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('invalid PYTHON_BIN', result.stderr)

    def test_pack_rewrites_pnpm_shim_as_portable_forwarder(self):
        # 实测故障：Turbopack 生成的 .next/node_modules/mysql2-<hash> 指向构建机
        # pnpm store，原样归档到 Linux 上就是断链，服务能起但每个请求 500。
        shim = self.repo / '.next/node_modules/mysql2-0123456789abcdef'
        shim.parent.mkdir(parents=True, exist_ok=True)
        shim.symlink_to('../../node_modules/.pnpm/mysql2@3.22.3/node_modules/mysql2')
        subprocess.run(['git', '-C', str(self.repo), 'add', '-A'], check=True)
        subprocess.run(['git', '-C', str(self.repo), '-c', 'user.name=test',
                        '-c', 'user.email=test@invalid', 'commit', '-qm', 'shim'], check=True)
        archive = self.base / 'shim.tgz'
        self.m.pack(self.repo, archive)
        with tarfile.open(archive) as tar:
            names = tar.getnames()
            self.assertTrue(all(not tar.getmember(n).issym() for n in names), names)
            self.assertNotIn('.next/node_modules', names)
            body = tar.extractfile('.next/node_modules/mysql2-0123456789abcdef/index.js').read().decode()
            meta = json.loads(tar.extractfile('.next/node_modules/mysql2-0123456789abcdef/package.json').read())
        self.assertEqual(body, 'module.exports = require("mysql2");\n')
        self.assertEqual(meta['main'], 'index.js')

    def test_pack_refuses_unrecognised_build_dependency_entry(self):
        junk = self.repo / '.next/node_modules/not-a-shim'
        junk.mkdir(parents=True)
        (junk / 'index.js').write_text('x')
        with self.assertRaisesRegex(ValueError, 'unexpected build dependency entry'):
            self.m.pack(self.repo, self.base / 'junk.tgz')

    def test_dirty_worktree_pack_rejected(self):
        (self.repo / 'next.config.ts').write_text('uncommitted')
        with self.assertRaisesRegex(Exception, 'dirty'):
            self.m.pack(self.repo, self.base / 'dirty.tgz')

    def test_rename_completed_then_signal_restores(self):
        for destination in ('backup', 'live'):
            original = self.m.os.replace
            fired = False
            def fail(src, dst):
                nonlocal fired
                result = original(src, dst)
                match = Path(src) == self.app / '.next' if destination == 'backup' else Path(dst) == self.app / '.next'
                if match and not fired:
                    fired = True
                    raise RuntimeError('signal after rename')
                return result
            with patch.object(self.m.os, 'replace', side_effect=fail):
                with self.assertRaisesRegex(Exception, 'restored'):
                    self.deploy()
            self.assert_old()

    def test_restore_reapplies_recorded_owner(self):
        self.restart.side_effect = [RuntimeError('restart injected'), None]
        with patch.object(self.m.os, 'chown') as chown:
            with self.assertRaisesRegex(Exception, 'restored'):
                self.deploy()
        stat = (self.app / 'next.config.ts').stat()
        chown.assert_any_call(self.app / 'next.config.ts', stat.st_uid, stat.st_gid)

    def test_runtime_proof_checks_pid_and_static_bytes(self):
        self.assertTrue(hasattr(self.m, 'verify_running'), 'runtime proof required')
        # 使用真实函数定义，避免事务层的测试替身。
        spec = importlib.util.spec_from_file_location('proof', HELPER)
        proof = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(proof)
        proc = [{'name': 'typenow', 'pid': 123, 'pm2_env': {'status': 'online', 'exec_mode': 'fork_mode', 'pm_cwd': str(self.app)}}]
        with patch.object(proof, 'pm2', return_value=json.dumps(proc)), patch.object(proof.subprocess, 'check_output', return_value=b'WRONG'):
            with self.assertRaisesRegex(Exception, 'static'):
                proof.verify_running(self.app, 'typenow', 122)
        with patch.object(proof, 'pm2', return_value=json.dumps(proc)):
            with self.assertRaisesRegex(Exception, 'PID'):
                proof.verify_running(self.app, 'typenow', 123)

    def test_retention(self):
        for _ in range(4):
            self.deploy()
        self.assertEqual(len(list((self.app / '.deploy-backups').iterdir())), 2)


if __name__ == '__main__':
    unittest.main()
