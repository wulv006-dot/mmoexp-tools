"""Local mistake guards. GitHub rules, not bypassable local hooks, protect main."""
from __future__ import annotations
import argparse
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import shutil
import subprocess
import sys
import tempfile

ORIGINS = {"https://github.com/wulv006-dot/mmoexp-tools.git", "https://github.com/wulv006-dot/mmoexp-tools",
           "git@github.com:wulv006-dot/mmoexp-tools.git", "ssh://git@github.com/wulv006-dot/mmoexp-tools.git"}
MANIFEST = "runtime/PRODUCTION.sha256"
ENTRYPOINTS = ("CLAUDE.md", "GEMINI.md", ".agents/rules/tools-project.md")
# Exact reviewed negative-test fixtures, never a blanket test-file exemption.
FAKE_URLS = {"server/service/tools_test.go": {"https://" + "user:pass@" + "example.com", "https://" + "user:pass@" + "example.org"}}
PATTERNS = {
    "private key": re.compile(r"-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----"),
    "GitHub token": re.compile(r"\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})\b"),
    "AWS access key": re.compile(r"\b(?:AKIA|ASIA)[A-Z0-9]{16}\b"),
    "Slack token": re.compile(r"\bxox[baprs]-[A-Za-z0-9-]{20,}\b"),
    "API secret": re.compile(r"\bsk-(?:proj-)?[A-Za-z0-9_-]{32,}\b"),
    "credential URL": re.compile(r"[a-zA-Z][a-zA-Z0-9+.-]*://[^\s/:'\"]+:[^\s/@'\"]+@[^\s/'\"<>]+"),
}

class CheckError(Exception):
    pass

def run(args, cwd, *, capture=True, data=None):
    result = subprocess.run(args, cwd=cwd, input=data, stdout=subprocess.PIPE if capture else None,
                            stderr=subprocess.PIPE if capture else None, check=False)
    if result.returncode:
        # Git/network errors can include credentials in URLs: do not echo them.
        raise CheckError(f"command failed ({result.returncode}): {args[0]} {args[1] if len(args) > 1 else ''}")
    return result.stdout if capture else b""

def git(root, *args):
    return run(["git", *args], root).decode("utf-8").strip()

def safe_path(value):
    if not value or "\\" in value or ":" in value or any(ord(c) < 32 for c in value):
        raise CheckError("unsafe repository path")
    if PurePosixPath(value).is_absolute() or any(p in {"", ".", ".."} for p in value.split("/")):
        raise CheckError("unsafe repository path")
    return value

def check_origin(root):
    origin = git(root, "remote", "get-url", "origin")
    pushes = git(root, "remote", "get-url", "--push", "--all", "origin").splitlines()
    if origin not in ORIGINS or not pushes or any(p not in ORIGINS for p in pushes):
        raise CheckError("origin fetch/push must target wulv006-dot/mmoexp-tools; configured URL withheld")

def tracked_entries(root, *, staged=False, revision="HEAD"):
    args = ["git", "ls-files", "--stage", "-z"] if staged else ["git", "ls-tree", "-r", "-z", revision]
    entries = {}
    for item in run(args, root).split(b"\0"):
        if not item:
            continue
        meta, name = item.split(b"\t", 1)
        fields = meta.decode().split()
        path = safe_path(name.decode("utf-8"))
        mode, oid = (fields[0], fields[1]) if staged else (fields[0], fields[2])
        if mode not in {"100644", "100755"} or (staged and fields[2] != "0"):
            raise CheckError(f"unsupported mode or unresolved index: {path}")
        entries[path] = oid
    return entries

def read_blobs(root, entries):
    # One Git process checks exact staged/committed bytes, even for partially staged edits.
    raw = run(["git", "cat-file", "--batch"], root, data="".join(oid + "\n" for oid in entries.values()).encode())
    offset, files = 0, {}
    for name in entries:
        newline = raw.find(b"\n", offset)
        header = raw[offset:newline].split()
        if len(header) != 3 or header[1] != b"blob":
            raise CheckError(f"cannot read Git blob: {name}")
        size, start = int(header[2]), newline + 1
        files[name] = raw[start:start + size]
        offset = start + size + 1
    return files

def worktree_files(root):
    names = run(["git", "ls-files", "--cached", "--others", "--exclude-standard", "-z"], root)
    files = {}
    for value in names.split(b"\0"):
        if not value:
            continue
        name = safe_path(value.decode())
        path = root / name
        if path.is_symlink() or not path.resolve().is_relative_to(root):
            raise CheckError(f"symlink or outside-tree path: {name}")
        if path.exists():
            if not path.is_file():
                raise CheckError(f"unsupported file: {name}")
            files[name] = path.read_bytes()
    return files

def forbidden_path(name):
    safe_path(name)
    p = PurePosixPath(name.lower())
    if p.name.startswith(".env") and p.name != ".env.example":
        return "environment values"
    if p.name.startswith("admin-credentials") or p.name in {"connection.json", "id_rsa", "id_ed25519"}:
        return "credentials or local connection material"
    if p.suffix in {".pem", ".key", ".pfx", ".p12", ".db", ".sqlite", ".sqlite3", ".log", ".pyc"}:
        return "credentials or runtime data"
    if any(p in {"node_modules", "__pycache__", ".ssh", "local-data", "internal-evidence", "logs", "acme", "certificates"} for p in p.parts):
        return "local, private or generated directory"
    if name.startswith("server/data/") and name != "server/data/routes.json":
        return "runtime state (only public seed routes.json is tracked)"
    if name.startswith(("web/dist/", "output/", "outputs/", "release/")):
        return "generated build output"
    return None

def check_secrets(files):
    errors = []
    for name, content in files.items():
        reason = forbidden_path(name)
        if reason:
            errors.append(f"{name}: prohibited {reason}")
        if b"\0" in content:
            continue  # Approved frozen binaries are covered by the hash manifest.
        text = content.decode("utf-8", errors="replace")
        for kind, pattern in PATTERNS.items():
            for match in pattern.finditer(text):
                if kind == "credential URL" and match.group() in FAKE_URLS.get(name, set()):
                    continue
                line = text.count("\n", 0, match.start()) + 1
                errors.append(f"{name}:{line}: possible {kind} (value withheld)")
        if PurePosixPath(name).suffix.lower() in {".yaml", ".yml", ".json"} or PurePosixPath(name).name == ".env.example":
            assignment = re.compile(r'''(?im)^\s*["']?(?:password|password_hash|token|secret|api_key|dsn|TOOLS_ADMIN_PASSWORD_HASH|TOOLS_TIDB_DSN)["']?\s*[:=]\s*["']?([^\r\n"']+)''')
            for match in assignment.finditer(text):
                value = match.group(1).strip().rstrip(",")
                if value in {"", "null", "~", "TOOLS_ADMIN_PASSWORD_HASH", "TOOLS_TIDB_DSN"} or value.startswith(("${", "#")):
                    continue
                errors.append(f"{name}: inline credential field (value withheld)")
    return errors

def check_entries(files):
    errors = []
    if not files.get("AGENTS.md", b"").strip():
        errors.append("AGENTS.md must contain the shared project rules")
    for name in ENTRYPOINTS:
        text = files.get(name, b"").decode("utf-8", errors="replace")
        if "AGENTS.md" not in text or len(text) > 1200:
            errors.append(f"{name}: missing AGENTS.md pointer or entry exceeds 1200 characters")
        if name == "CLAUDE.md" and "@AGENTS.md" not in text:
            errors.append("CLAUDE.md: use @AGENTS.md to load the shared rules")
        if name.startswith(".agents/") and "trigger: always_on" not in text:
            errors.append(f"{name}: missing trigger: always_on")
        for line in text.splitlines():
            line = line.strip()
            if line and not line.startswith("#") and line not in {"---", "trigger: always_on"} and "AGENTS.md" not in line:
                errors.append(f"{name}: keep only the shared-rules pointer; edit rules in AGENTS.md")
                break
    return errors

def production_paths(files):
    return {p for p in files if (p.startswith(("runtime/", "static/")) and p != MANIFEST) or p == "server/data/routes.json"}

def check_manifest(files):
    if MANIFEST not in files:
        return [f"missing {MANIFEST}"]
    errors, seen = [], set()
    try:
        for number, line in enumerate(files[MANIFEST].decode("utf-8").splitlines(), 1):
            match = re.fullmatch(r"([0-9a-fA-F]{64}) [ *](.+)", line)
            if not match:
                errors.append(f"{MANIFEST}:{number}: invalid sha256sum line")
                continue
            expected, name = match.groups()
            safe_path(name)
            if name in seen:
                errors.append(f"{MANIFEST}: duplicate {name}")
            seen.add(name)
            if name not in files:
                errors.append(f"{MANIFEST}: missing {name}")
            elif hashlib.sha256(files[name]).hexdigest() != expected.lower():
                errors.append(f"{MANIFEST}: hash mismatch {name}")
        for name in sorted(production_paths(files) - seen):
            errors.append(f"{MANIFEST}: missing coverage {name}")
        for name in sorted(seen - production_paths(files)):
            errors.append(f"{MANIFEST}: unexpected path {name}")
    except (UnicodeError, CheckError) as exc:
        errors.append(f"{MANIFEST}: {exc}")
    if not seen:
        errors.append(f"{MANIFEST}: empty manifest")
    return errors

def check_files(files):
    errors = check_entries(files) + check_secrets(files) + check_manifest(files)
    if errors:
        raise CheckError("\n".join(errors[:80]) + (f"\n... {len(errors)} total failures" if len(errors) > 80 else ""))
    print(f"PASS rules, tracked-file secret checks, production hashes ({len(production_paths(files))} files)", flush=True)

def check_branch(root):
    branch = git(root, "symbolic-ref", "--quiet", "--short", "HEAD")
    if branch in {"main", "master"}:
        raise CheckError("commit on a task branch/worktree; direct main/master commits are blocked locally")
    return branch

def check_push(lines):
    refs = []
    for line in lines.splitlines():
        fields = line.split()
        if len(fields) != 4 or not all(re.fullmatch(r"[0-9a-f]{40}|[0-9a-f]{64}", fields[i]) for i in (1, 3)):
            raise CheckError("invalid pre-push ref record")
        local, oid, remote, old = fields
        if remote in {"refs/heads/main", "refs/heads/master"}:
            raise CheckError("push/deletion/force-push to main/master is blocked locally; submit a PR")
        if set(oid) != {"0"}:
            refs.append(oid)
    return list(dict.fromkeys(refs))

def resolve_commit(root, value, label):
    if not value or value.startswith("-") or set(value) == {"0"}:
        raise CheckError(f"{label} must be an available commit ref or SHA; no empty-base fallback")
    resolved = git(root, "rev-parse", "--verify", "--end-of-options", value + "^{commit}")
    if not re.fullmatch(r"[0-9a-f]{40}|[0-9a-f]{64}", resolved):
        raise CheckError(f"{label} did not resolve to a commit")
    return resolved

def diff_paths(root, base, head):
    base = resolve_commit(root, base, "base")
    head = resolve_commit(root, head, "head")
    raw = run(["git", "diff", "--no-renames", "--name-status", "-z", base, head], root).split(b"\0")
    if raw[-1] == b"":
        raw.pop()
    if len(raw) % 2:
        raise CheckError("unknown Git diff format")
    paths = []
    for i in range(0, len(raw), 2):
        if raw[i] not in {b"A", b"M", b"D", b"T"}:
            raise CheckError("unsupported Git change status")
        paths.append(safe_path(raw[i + 1].decode()))
    return paths

def classify(paths):
    result = {"backend": False, "frontend": False, "docker": False, "assets": False,
              "match_center": False, "tools_hmac_gate": False, "match_center_backup": False,
              "gta_news": False}
    for path in paths:
        safe_path(path)
        if path.startswith(("server/", "db/")):
            result["backend"] = True
        elif path.startswith("web/"):
            result["frontend"] = True
        elif path.startswith("apps/fc27-match-center/"):
            result["match_center"] = True
        elif path.startswith("apps/gta6-news/"):
            result["gta_news"] = True
        elif path.startswith("infra/tools-hmac-gate/"):
            result["tools_hmac_gate"] = True
        elif path.startswith("deploy/fc27-match-center/backup-sync"):
            result["match_center_backup"] = True
        elif path.startswith(("infra/tools-hmac-tunnel/", "deploy/fc27-match-center/")):
            # Standalone host templates are not inputs of the Docker image.
            pass
        elif path == "Dockerfile" or path == ".dockerignore" or path.startswith("deploy/"):
            result["docker"] = True
        elif path.startswith(("runtime/", "static/")):
            result["assets"] = True
        elif path.startswith(("tools/", ".githooks/", ".github/", ".agents/", ".claude/", "docs/", "provenance/", "reference/")) or path.endswith((".md", ".code-workspace")) or path in {".gitignore", ".gitattributes"}:
            pass
        else:
            # New layouts get actual build coverage, not a policy rejection.
            result.update(backend=True, frontend=True, docker=True)
            print(f"Unclassified path receives all source/build checks: {path}", file=sys.stderr)
    return result

def executable(name):
    found = shutil.which(name)
    if not found:
        raise CheckError(f"required tool unavailable: {name}; affected checks were NOT run")
    return found

def frontend_build(root):
    npm = executable("npm")
    with tempfile.TemporaryDirectory(prefix="mmoexp-tools-web-") as temp:
        target = Path(temp) / "web"
        shutil.copytree(root / "web", target, ignore=shutil.ignore_patterns("node_modules", "dist", ".vite"))
        run([npm, "ci", "--no-audit", "--no-fund"], target, capture=False)
        run([npm, "run", "build"], target, capture=False)
        built = (target / "dist").resolve()
        if not built.is_relative_to(Path(temp).resolve()):
            raise CheckError("frontend build output escaped its temporary directory")
        shutil.rmtree(built)
        shutil.copytree(target / "management-entry", target, dirs_exist_ok=True)
        run([npm, "run", "build"], target, capture=False)

def ci(root, base, head):
    base = resolve_commit(root, base, "base")
    head = resolve_commit(root, head, "head")
    scope = classify(diff_paths(root, base, head))
    if git(root, "rev-parse", "HEAD") != head.lower() or git(root, "status", "--porcelain"):
        raise CheckError("ci requires a clean checkout at --head; use check for uncommitted work")
    check_origin(root)
    check_files(read_blobs(root, tracked_entries(root, revision=head)))
    run([sys.executable, "-B", "-m", "unittest", "discover", "-s", "tools", "-p", "test_collaboration.py", "-v"], root, capture=False)
    if scope["backend"]:
        run([executable("go"), "test", "./..."], root / "server", capture=False)
    if scope["frontend"]:
        frontend_build(root)
    if scope["gta_news"]:
        news = root / "apps" / "gta6-news"
        run([sys.executable, "-B", "-m", "unittest", "-v", "test_proxy"], news, capture=False)
        for script in sorted((news / "public").glob("*.js")):
            run([executable("node"), "--check", str(script)], news, capture=False)
    if scope["match_center"] or scope["tools_hmac_gate"]:
        npm = executable("npm")
        with tempfile.TemporaryDirectory(prefix="mmoexp-tools-match-center-") as temp:
            app = Path("apps") / "fc27-match-center"
            gate = Path("infra") / "tools-hmac-gate"
            target = Path(temp) / app
            shutil.copytree(root / app, target,
                            ignore=shutil.ignore_patterns("node_modules", "data", "release"))
            shutil.copytree(root / gate, Path(temp) / gate)
            run([npm, "ci", "--no-audit", "--no-fund"], target, capture=False)
            if scope["match_center"]:
                run([npm, "test"], target, capture=False)
            run([npm, "run", "test:gateway"], target, capture=False)
    if scope["tools_hmac_gate"]:
        run([executable("node"), "--test"], root / "infra" / "tools-hmac-gate", capture=False)
    if scope["docker"]:
        docker = executable("docker")
        run([docker, "info"], root)
        for target in ("production", "from-source"):
            run([docker, "build", "--target", target, "."], root, capture=False)
    print("CI coverage: " + json.dumps(scope, sort_keys=True))
    print("Only affected scopes ran. Hash checks do not prove browser behavior, database migration, Docker runtime, production deployment or rollback readiness.")

def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=("doctor", "bootstrap", "check", "pre-commit", "pre-push", "scope", "ci"))
    parser.add_argument("--base")
    parser.add_argument("--head")
    parser.add_argument("--remote-name")
    parser.add_argument("--remote-url")
    args = parser.parse_args(argv)
    try:
        root = Path(git(Path.cwd(), "rev-parse", "--show-toplevel")).resolve()
        if args.command in {"scope", "ci"}:
            scope = classify(diff_paths(root, args.base, args.head))
            if args.command == "scope":
                print(json.dumps(scope, sort_keys=True))
                if os.environ.get("GITHUB_OUTPUT"):
                    with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as output:
                        for key, value in scope.items():
                            output.write(f"{key}={str(value).lower()}\n")
                return 0
            ci(root, args.base, args.head)
            return 0
        check_origin(root)
        if args.command == "doctor":
            hooks = subprocess.run(["git", "config", "--get", "core.hooksPath"], cwd=root, capture_output=True, text=True).stdout.strip()
            print(json.dumps({"root": str(root), "repository": "wulv006-dot/mmoexp-tools", "head": git(root, "rev-parse", "HEAD"),
                              "branch": git(root, "branch", "--show-current"), "dirty": bool(git(root, "status", "--porcelain")),
                              "hooks_installed": hooks == ".githooks", "tools_available": {name: bool(shutil.which(name)) for name in ("git", "python", "go", "npm", "docker", "codex", "claude", "agy")}}, indent=2))
            return 0
        if args.command == "bootstrap":
            current = subprocess.run(["git", "config", "--get", "core.hooksPath"], cwd=root, capture_output=True, text=True)
            if current.returncode not in {0, 1}:
                raise CheckError("could not read current hooksPath")
            if current.stdout.strip() not in {"", ".githooks"}:
                raise CheckError("different hooksPath already configured; left unchanged")
            for hook in ("pre-commit", "pre-push"):
                path = root / ".githooks" / hook
                if not path.is_file():
                    raise CheckError(f"missing .githooks/{hook}")
                if os.name != "nt":
                    path.chmod(path.stat().st_mode | 0o111)
            git(root, "config", "--local", "core.hooksPath", ".githooks")
            print("Installed repository-local hooks. Local hooks can be bypassed; GitHub protects main.")
            return 0
        if args.command == "pre-commit":
            check_branch(root)
            check_files(read_blobs(root, tracked_entries(root, staged=True)))
        elif args.command == "pre-push":
            if args.remote_url not in ORIGINS:
                raise CheckError("push remote must target wulv006-dot/mmoexp-tools; URL withheld")
            for revision in check_push(sys.stdin.read()):
                check_files(read_blobs(root, tracked_entries(root, revision=revision)))
        else:
            check_files(worktree_files(root))
        return 0
    except (CheckError, OSError, UnicodeError) as exc:
        print(f"FAIL: {exc}", file=sys.stderr)
        return 1

if __name__ == "__main__":
    raise SystemExit(main())
