"""Read-only Vice Atlas news mirror for the MMOEXP GTA VI assistant."""
import http.client
import json
import logging
import os
import re
import tempfile
import threading
import time
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

HOST = "vice-atlas-gta6-tools.workspace-584227.chatgpt.site"
ROOT = "/tools/gta6/leonida-atlas/api/news/"
IMAGE = "/api/news/image/"
ID = re.compile(r"[A-Za-z0-9_-]{1,180}")
IMAGE_TYPES = {"image/jpeg", "image/png", "image/webp", "image/gif", "image/avif"}
TTL = 60


def utc_now():
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def fetch(path, limit, accept):
    connection = http.client.HTTPSConnection(HOST, timeout=10)
    try:
        deadline = time.monotonic() + 15
        connection.request("GET", path, headers={"Accept": accept, "User-Agent": "MMOEXP-GTA-News/1"})
        response = connection.getresponse()
        if response.status != 200:
            raise ValueError(f"upstream HTTP {response.status}")
        content = bytearray()
        while len(content) <= limit:
            if time.monotonic() >= deadline:
                raise TimeoutError("upstream deadline")
            chunk = response.read1(min(65536, limit + 1 - len(content)))
            if not chunk:
                break
            content.extend(chunk)
        if len(content) > limit or not content:
            raise ValueError("invalid response size")
        return response.getheader("Content-Type", "").split(";")[0].lower(), bytes(content)
    finally:
        connection.close()


def atomic_write(path, content):
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as temp:
        try:
            temp.write(content)
            temp.flush()
            os.fsync(temp.fileno())
            temp.close()
            os.replace(temp.name, path)
        finally:
            if os.path.exists(temp.name):
                os.unlink(temp.name)


def encode(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode()


def merged_feed(data, previous):
    if not isinstance(data, dict) or not isinstance(data.get("items"), list):
        raise ValueError("invalid feed")
    if not isinstance(data.get("status"), dict) or not data["status"].get("lastSuccessAt"):
        raise ValueError("missing publisher status")
    result = []
    ids, urls = set(), set()
    for item in data["items"]:
        if not isinstance(item, dict) or not isinstance(item.get("published"), bool):
            raise ValueError("invalid article")
        if not item["published"]:
            continue
        if not ID.fullmatch(str(item.get("id", ""))) or not item.get("sourceUrl") or not isinstance(item.get("frontEnglish"), dict):
            raise ValueError("invalid article identity or English copy")
        if any(key not in item for key in ("publishedAt", "contentVersion", "imageVersion")):
            raise ValueError("missing article fields")
        if item["id"] in ids or item["sourceUrl"] in urls:
            raise ValueError("conflicting article identity")
        ids.add(item["id"])
        urls.add(item["sourceUrl"])
        if item.get("image") and item["image"].startswith(IMAGE):
            image_id = item["image"][len(IMAGE):]
            if not ID.fullmatch(image_id):
                raise ValueError("invalid publisher image path")
            item = {**item, "image": ROOT + "image/" + image_id}
        result.append(item)
    for item in previous:
        if item["id"] not in ids and item["sourceUrl"] not in urls:
            result.append(item)
    return {**data, "items": result}


class Mirror:
    def __init__(self, directory, reader=fetch, clock=time.monotonic):
        self.directory = Path(directory)
        self.reader, self.clock = reader, clock
        self.lock = threading.Lock()
        self.path = self.directory / "feed.json"
        self.feed = None
        if self.path.exists():
            self.feed = json.loads(self.path.read_bytes())
        self.next_check = 0
        self.failures = 0
        self.images = {}
        self.image_locks = [threading.Lock() for _ in range(32)]
        self.image_errors = {}
        self.index_images()

    def index_images(self):
        prefix = ROOT + "image/"
        self.images = {item["image"][len(prefix):]: str(item["imageVersion"])
                       for item in (self.feed or {}).get("items", [])
                       if (item.get("image") or "").startswith(prefix)}

    def refresh(self):
        with self.lock:
            if self.clock() >= self.next_check:
                try:
                    mime, body = self.reader("/api/news/feed", 24 << 20, "application/json")
                    if mime != "application/json":
                        raise ValueError("expected JSON")
                    data = merged_feed(json.loads(body), (self.feed or {}).get("items", []))
                    data["mmoexpSync"] = {"state": "ok", "lastSuccessAt": utc_now()}
                    atomic_write(self.path, encode(data))
                    self.feed = data
                    self.index_images()
                    self.failures = 0
                except (ValueError, OSError, TypeError, AttributeError, http.client.HTTPException) as error:
                    logging.warning("Feed refresh failed (%s)", type(error).__name__)
                    self.failures = min(self.failures + 1, 5)
                delay = min(300, 15 * 2 ** (self.failures - 1)) if self.failures else TTL
                self.next_check = self.clock() + delay
            if self.feed is None:
                return 503, {"mmoexpSync": {"state": "unavailable", "lastSuccessAt": None}}
            if self.failures:
                return 200, {**self.feed, "mmoexpSync": {**self.feed["mmoexpSync"], "state": "stale"}}
            return 200, self.feed

    def poll(self):
        while True:
            self.refresh()
            time.sleep(max(1, self.next_check - self.clock()))

    def image(self, image_id):
        version = self.images.get(image_id)
        if version is None:
            return 404, "text/plain", b"Unknown image"
        with self.image_locks[hash(image_id) % len(self.image_locks)]:
            target = self.directory / "images" / image_id
            # Header and complete bytes are replaced together on a version change.
            old_body = None
            if target.exists():
                with target.open("rb") as cached:
                    header = json.loads(cached.readline())
                    old_body = cached.read()
                if header["version"] == version:
                    return 200, header["type"], old_body
            if self.image_errors.get(image_id, 0) <= self.clock():
                try:
                    mime, body = self.reader(IMAGE + image_id, 12 << 20, "image/*")
                    if mime not in IMAGE_TYPES:
                        raise ValueError("unsupported image")
                    atomic_write(target, encode({"version": version, "type": mime}) + b"\n" + body)
                    self.image_errors.pop(image_id, None)
                    return 200, mime, body
                except (ValueError, OSError, http.client.HTTPException):
                    self.image_errors[image_id] = self.clock() + TTL
            if old_body is not None:
                return 200, header["type"], old_body
            return 503, "text/plain", b"Image temporarily unavailable"


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        path = urlsplit(self.path).path
        if path == ROOT + "feed":
            code, value = self.server.mirror.refresh()
            self.reply(code, "application/json; charset=utf-8", encode(value), "no-store")
            return
        prefix = ROOT + "image/"
        if path.startswith(prefix) and ID.fullmatch(path[len(prefix):]):
            code, mime, body = self.server.mirror.image(path[len(prefix):])
            self.reply(code, mime, body, "public, max-age=60" if code == 200 else "no-store")
            return
        self.reply(404, "text/plain", b"Not found", "no-store")

    def reply(self, code, mime, body, cache):
        self.send_response(code)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", cache)
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, fmt, *args):
        pass


if __name__ == "__main__":
    server = ThreadingHTTPServer(("127.0.0.1", 18916), Handler)
    server.mirror = Mirror("/var/lib/mmoexp-gta6-news")
    threading.Thread(target=server.mirror.poll, daemon=True).start()
    server.serve_forever()
