"""Boundary tests use disposable repositories; no production or network access."""
import contextlib
import hashlib
import io
import os
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch

import collaboration as c


def fixture():
    files = {
        "AGENTS.md": b"# Shared project rules\nUse task branches.\n",
        "CLAUDE.md": b"@AGENTS.md\n",
        "GEMINI.md": b"Project rules: AGENTS.md\n",
        ".agents/rules/tools-project.md": b"---\ntrigger: always_on\n---\nProject rules: AGENTS.md\n",
        "runtime/tools-index.html": b"<html>baseline</html>\n",
        "server/data/routes.json": b"{}\n",
    }
    files[c.MANIFEST] = "".join(hashlib.sha256(data).hexdigest() + "  " + path + "\n" for path, data in files.items() if path in c.production_paths(files)).encode()
    return files


class Guards(unittest.TestCase):
    def test_valid_baseline(self):
        files = fixture()
        self.assertEqual(c.check_entries(files) + c.check_secrets(files) + c.check_manifest(files), [])

    def test_thin_entry_drift(self):
        for name in c.ENTRYPOINTS:
            files = fixture()
            files[name] = b"# Rules\nDo a different thing.\n"
            self.assertTrue(c.check_entries(files))
        files = fixture()
        files["CLAUDE.md"] += b"Always publish immediately.\n"
        self.assertTrue(c.check_entries(files))

    def test_missing_agents(self):
        files = fixture()
        del files["AGENTS.md"]
        self.assertTrue(c.check_entries(files))

    def test_path_traversal_and_windows_paths(self):
        for name in ("../outside", "/tmp/file", "a/../b", "a//b", "C:/key", "a\\b", "a\nname", "a:stream"):
            with self.subTest(name=name), self.assertRaises(c.CheckError):
                c.safe_path(name)
        self.assertEqual(c.safe_path("static/a b.html"), "static/a b.html")

    def test_hash_failure_missing_coverage_duplicate_and_traversal(self):
        files = fixture()
        files["runtime/tools-index.html"] = b"modified"
        self.assertTrue(any("hash mismatch" in e for e in c.check_manifest(files)))
        files = fixture()
        files["static/new.js"] = b"new"
        self.assertTrue(any("missing coverage" in e for e in c.check_manifest(files)))
        files = fixture()
        files[c.MANIFEST] += files[c.MANIFEST].splitlines(keepends=True)[0]
        self.assertTrue(any("duplicate" in e for e in c.check_manifest(files)))
        files[c.MANIFEST] = ("0" * 64 + "  ../private\n").encode()
        self.assertTrue(any("unsafe" in e for e in c.check_manifest(files)))

    def test_private_and_generated_paths(self):
        for path in (".env", "x/.env.local", "server/data/admin-credentials.json", "deploy/connection.json", "logs/app.log", "web/node_modules/a.js", "internal-evidence/hosts.md", "key.pem"):
            self.assertIsNotNone(c.forbidden_path(path), path)
        for path in (".env.example", "server/data/routes.json", "runtime/linux-amd64/tools-router", "static/map.jpg"):
            self.assertIsNone(c.forbidden_path(path), path)

    def test_secret_values_redacted_and_exact_fixtures_only(self):
        secret = "ghp_" + "a" * 36
        errors = c.check_secrets({"test.txt": secret.encode()})
        self.assertTrue(errors)
        self.assertNotIn(secret, "\n".join(errors))
        fake = "https://" + "user:pass@" + "example.com"
        self.assertEqual(c.check_secrets({"server/service/tools_test.go": fake.encode()}), [])
        self.assertTrue(c.check_secrets({"server/service/other_test.go": fake.encode()}))
        other = "https://" + "alice:realvalue@" + "example.com"
        self.assertTrue(c.check_secrets({"server/service/tools_test.go": other.encode()}))
        self.assertTrue(c.check_secrets({"deploy/config.yaml": b"password: actual-value\n"}))
        self.assertEqual(c.check_secrets({"deploy/config.yaml": b"password: ${TOOLS_ADMIN_PASSWORD}\n"}), [])

    def test_protected_push_update_delete_and_force(self):
        one, two, zero = "1" * 40, "2" * 40, "0" * 40
        for ref in ("refs/heads/main", "refs/heads/master"):
            for local in (one, zero, two):
                with self.subTest(ref=ref, local=local), self.assertRaises(c.CheckError):
                    c.check_push(f"refs/heads/task {local} {ref} {one}\n")
        self.assertEqual(c.check_push(f"refs/heads/task {two} refs/heads/task {one}\n"), [two])
        self.assertEqual(c.check_push(f"(delete) {zero} refs/heads/task {one}\n"), [])
        with self.assertRaises(c.CheckError):
            c.check_push("broken ref record")

    def test_scope_preserves_failures_without_blocking_governance(self):
        docs = c.classify(["docs/TEAM.md", "tools/Start-ToolsTask.ps1", ".github/pull_request_template.md", ".agents/rules/tools-project.md"])
        self.assertFalse(any(docs.values()))
        self.assertTrue(c.classify(["server/service/gateway.go"])["backend"])
        self.assertTrue(c.classify(["web/package-lock.json"])["frontend"])
        self.assertTrue(c.classify(["deploy/start.sh"])["docker"])
        app = c.classify(["apps/fc27-match-center/serve.js"])
        self.assertTrue(app.pop("match_center"))
        self.assertFalse(any(app.values()))
        self.assertTrue(c.classify(["deploy/fc27-match-center/backup-sync.sh"])["match_center_backup"])
        self.assertEqual(
            [key for key, enabled in c.classify([
                "infra/tools-hmac-gate/gate.test.mjs",
                "infra/tools-hmac-tunnel/tools-hmac-tunnel-forward.service",
                "deploy/fc27-match-center/public.locations.conf",
            ]).items() if enabled],
            ["tools_hmac_gate"],
        )
        with contextlib.redirect_stderr(io.StringIO()):
            unknown = c.classify(["new-code/main.rs"])
        self.assertTrue(unknown["backend"] and unknown["frontend"] and unknown["docker"])

    def test_missing_build_tool_is_explicit_failure(self):
        with patch.object(c.shutil, "which", return_value=None), self.assertRaisesRegex(c.CheckError, "NOT run"):
            c.executable("docker")

    def test_failed_subprocess_is_not_swallowed(self):
        result = subprocess.CompletedProcess([], 1, b"", b"secret credential in an error")
        with patch.object(c.subprocess, "run", return_value=result), self.assertRaisesRegex(c.CheckError, "failed") as error:
            c.run(["go", "test", "./..."], Path.cwd())
        self.assertNotIn("credential", str(error.exception))


class GitIntegration(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix="tools-guards-test-")
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name).resolve()
        self.env = patch.dict(os.environ, {"GIT_CONFIG_NOSYSTEM": "1", "GIT_CONFIG_GLOBAL": os.devnull, "GIT_CONFIG_COUNT": "0"})
        self.env.start()
        self.addCleanup(self.env.stop)
        c.git(self.root, "init", "-b", "main")
        c.git(self.root, "config", "user.name", "Guard test")
        c.git(self.root, "config", "user.email", "guard@example.invalid")
        c.git(self.root, "config", "core.autocrlf", "false")
        c.git(self.root, "remote", "add", "origin", "https://github.com/wulv006-dot/mmoexp-tools.git")
        self.write(fixture())
        c.git(self.root, "add", ".")
        c.git(self.root, "commit", "-m", "fixture")
        self.base = c.git(self.root, "rev-parse", "HEAD")

    def write(self, files):
        for name, data in files.items():
            path = self.root / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(data)

    def test_real_gitignore_keeps_local_state_out_and_shared_rules_visible(self):
        actual = Path(__file__).resolve().parents[1] / ".gitignore"
        self.write({".gitignore": actual.read_bytes()})
        local_paths = [".codegraph/index.db", ".tools-local/note.txt",
                       ".claude/settings.local.json", "CLAUDE.local.md",
                       ".codex/config.toml", "__pycache__/module.pyc"]
        ignored = c.run(["git", "check-ignore", "--no-index", "--stdin"], self.root,
                        data=("\n".join(local_paths) + "\n").encode()).decode().splitlines()
        self.assertEqual(ignored, local_paths)
        shared = subprocess.run(["git", "check-ignore", "--no-index", "AGENTS.md", "CLAUDE.md",
                                 "GEMINI.md", ".agents/rules/tools-project.md"],
                                cwd=self.root, capture_output=True)
        self.assertEqual(shared.returncode, 1)
        self.assertEqual(shared.stdout, b"")

    def test_origin_and_main_guards(self):
        c.check_origin(self.root)
        with self.assertRaises(c.CheckError):
            c.check_branch(self.root)
        c.git(self.root, "switch", "-c", "codex/task")
        self.assertEqual(c.check_branch(self.root), "codex/task")
        c.git(self.root, "remote", "set-url", "origin", "https://github.com/wulv006-dot/FS-Workbench.git")
        with self.assertRaises(c.CheckError):
            c.check_origin(self.root)

    def test_push_url_override_rejected(self):
        c.git(self.root, "remote", "set-url", "--push", "origin", "https://github.com/another/repo.git")
        with self.assertRaises(c.CheckError):
            c.check_origin(self.root)

    def test_missing_base_and_real_diff(self):
        for base in (None, "", "0" * 40, "f" * 40, "--all"):
            with self.subTest(base=base), self.assertRaises(c.CheckError):
                c.diff_paths(self.root, base, self.base)
        self.write({"docs/hello.md": b"hello"})
        c.git(self.root, "add", ".")
        c.git(self.root, "commit", "-m", "doc")
        head = c.git(self.root, "rev-parse", "HEAD")
        self.assertEqual(c.diff_paths(self.root, self.base, head), ["docs/hello.md"])
        self.assertEqual(c.diff_paths(self.root, "HEAD~1", "HEAD"), ["docs/hello.md"])
        self.assertEqual(c.resolve_commit(self.root, "main", "head"), head)

    def test_index_reads_staged_secret_even_if_worktree_cleaned(self):
        secret = ("ghp_" + "b" * 36).encode()
        self.write({"accidental.txt": secret})
        c.git(self.root, "add", "accidental.txt")
        self.write({"accidental.txt": b"fixed but not staged"})
        staged = c.read_blobs(self.root, c.tracked_entries(self.root, staged=True))
        self.assertEqual(staged["accidental.txt"], secret)
        self.assertTrue(c.check_secrets(staged))
        self.assertFalse(c.check_secrets(c.worktree_files(self.root)))

    def test_ci_runs_gateway_contract_for_either_side(self):
        app = "apps/fc27-match-center"
        gate = "infra/tools-hmac-gate"
        self.write({f"{app}/package.json": b"{}", f"{gate}/gate.mjs": b"// fixture"})
        c.git(self.root, "add", ".")
        c.git(self.root, "commit", "-m", "Add contract participants")
        base = c.git(self.root, "rev-parse", "HEAD")
        real_run = c.run
        for changed in (app, gate):
            with self.subTest(changed=changed):
                self.write({f"{changed}/change.txt": b"changed"})
                c.git(self.root, "add", ".")
                c.git(self.root, "commit", "-m", "Change contract participant")
                head = c.git(self.root, "rev-parse", "HEAD")
                commands = []

                def run(args, cwd, **kwargs):
                    if kwargs.get("capture") is not False:
                        return real_run(args, cwd, **kwargs)
                    commands.append(tuple(args))
                    if args == ["npm", "run", "test:gateway"]:
                        self.assertEqual(cwd.joinpath("package.json").read_bytes(), b"{}")
                        self.assertEqual((cwd.parents[1] / gate / "gate.mjs").read_bytes(), b"// fixture")

                with patch.object(c, "run", side_effect=run), patch.object(c, "executable", side_effect=lambda name: name):
                    with contextlib.redirect_stdout(io.StringIO()):
                        c.ci(self.root, base, head)
                self.assertEqual(commands.count(("npm", "run", "test:gateway")), 1)
                self.assertEqual(("npm", "test") in commands, changed == app)
                self.assertEqual(("node", "--test") in commands, changed == gate)
                base = head

    def test_cli_blocks_main_and_checks_staged_task_content(self):
        original = Path.cwd()
        try:
            os.chdir(self.root)
            with contextlib.redirect_stderr(io.StringIO()):
                self.assertEqual(c.main(["pre-commit"]), 1)
            c.git(self.root, "switch", "-c", "codex/task")
            with contextlib.redirect_stdout(io.StringIO()):
                self.assertEqual(c.main(["pre-commit"]), 0)
            self.write({"secret.txt": ("ghp_" + "c" * 36).encode()})
            c.git(self.root, "add", "secret.txt")
            self.write({"secret.txt": b"unstaged cleanup"})
            with contextlib.redirect_stderr(io.StringIO()):
                self.assertEqual(c.main(["pre-commit"]), 1)
        finally:
            os.chdir(original)

    def test_bootstrap_preserves_existing_hooks(self):
        self.write({".githooks/pre-commit": b"#!/bin/sh\n", ".githooks/pre-push": b"#!/bin/sh\n"})
        original = Path.cwd()
        try:
            os.chdir(self.root)
            c.git(self.root, "config", "core.hooksPath", "other-hooks")
            with contextlib.redirect_stderr(io.StringIO()):
                self.assertEqual(c.main(["bootstrap"]), 1)
            self.assertEqual(c.git(self.root, "config", "--get", "core.hooksPath"), "other-hooks")
            c.git(self.root, "config", "--unset", "core.hooksPath")
            with contextlib.redirect_stdout(io.StringIO()):
                self.assertEqual(c.main(["bootstrap"]), 0)
            self.assertEqual(c.git(self.root, "config", "--local", "--get", "core.hooksPath"), ".githooks")
        finally:
            os.chdir(original)


if __name__ == "__main__":
    unittest.main()
