import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from proxy import IMAGE, ROOT, Mirror, merged_feed
from release import wait_for_feed


def story(key="one", source="one", version=1):
    return {"id": key, "sourceUrl": "https://example.test/" + source, "published": True,
            "frontEnglish": {"title": "English"}, "title": "后台", "publishedAt": "2026-12-01",
            "image": IMAGE + key, "imageVersion": version, "contentVersion": version}


class MirrorTest(unittest.TestCase):
    def test_ingress_readiness_after_restart(self):
        with patch("release.confirm_feed", side_effect=[ConnectionRefusedError(), None]) as probe:
            with patch("release.time.sleep") as sleep:
                wait_for_feed("http://127.0.0.1/feed", "www.mmoexp.com")
        self.assertEqual(probe.call_count, 2)
        sleep.assert_called_once()

    def test_history_status_and_recovery(self):
        now = [100]
        source = {"items": [story(), story("two","two")], "status":{"lastSuccessAt":"first"}}
        broken = [False]
        calls = []
        def read(path, *args):
            calls.append(path)
            if broken[0]:
                raise TimeoutError()
            return "application/json", json.dumps(source).encode()
        with tempfile.TemporaryDirectory() as root:
            mirror = Mirror(root, read, lambda: now[0])
            def check():
                code, data = mirror.refresh()
                self.assertEqual(code, 200)
                return data
            initial = check()
            self.assertEqual(initial["items"][0]["image"], ROOT+"image/one")
            check()
            self.assertEqual(len(calls),1)
            now[0] += 61
            source["status"]["lastSuccessAt"]="second"
            self.assertEqual(check()["status"]["lastSuccessAt"],"second")
            source["items"]=[story("new-id", "one", 2)]
            now[0] += 61
            current = check()
            self.assertEqual([s["id"] for s in current["items"]],["new-id","two"])
            saved = Path(root,"feed.json").read_bytes()
            broken[0]=True
            mirror=Mirror(root,read,lambda:now[0])
            stale = check()
            self.assertEqual(stale["mmoexpSync"]["state"],"stale")
            self.assertEqual(stale["items"],current["items"])
            self.assertEqual(stale["status"],current["status"])
            self.assertEqual(stale["mmoexpSync"]["lastSuccessAt"],current["mmoexpSync"]["lastSuccessAt"])
            self.assertEqual(Path(root,"feed.json").read_bytes(),saved)
            previous_calls=len(calls)
            now[0]+=14
            check()
            self.assertEqual(len(calls),previous_calls)
            now[0]+=2
            broken[0]=False
            self.assertEqual(check()["mmoexpSync"]["state"],"ok")

    def test_first_failure_invalid_and_image_version(self):
        with tempfile.TemporaryDirectory() as root:
            def unavailable(*args):
                raise TimeoutError()
            mirror=Mirror(root,unavailable)
            self.assertEqual(mirror.refresh()[0],503)
            self.assertEqual(mirror.image("other")[0],404)
            mirror.images={"one":"1"}
            mirror.reader=lambda *args: ("image/jpeg",b"old")
            self.assertEqual(mirror.image("one")[2],b"old")
            mirror.images["one"]="2"
            mirror.reader=unavailable
            self.assertEqual(mirror.image("one")[2],b"old")
            mirror.image_errors.clear()
            mirror.reader=lambda *args: ("image/webp",b"new")
            self.assertEqual(mirror.image("one"),(200,"image/webp",b"new"))
        with self.assertRaises(ValueError):
            merged_feed({"items":[story(),story()], "status":{"lastSuccessAt":"day"}},[])
        with self.assertRaises(ValueError):
            merged_feed({"items":[]},[])


if __name__ == "__main__":
    unittest.main()
