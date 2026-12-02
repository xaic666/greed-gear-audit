import json
import logging
import time
from http.client import HTTPException
from threading import Lock
from urllib.parse import urlsplit
from urllib.request import Request, urlopen


DAY = 86400
RETRY = 300
SLOTS = {
    **{s: s.upper() for s in "head neck shoulder back chest wrist hands waist legs feet ranged".split()},
    "finger 1": "FINGER_1", "finger 2": "FINGER_2", "trinket 1": "TRINKET_1",
    "trinket 2": "TRINKET_2", "weapon": "MAIN_HAND", "main hand": "MAIN_HAND",
    "off hand": "OFF_HAND", "relic": "RANGED",
}


def read_pre_raid(payload, guide_url):
    page_path = urlsplit(guide_url).path
    context = payload["result"]["pageContext"]
    if payload["path"].rstrip("/") != page_path.rstrip("/") or context["spec"] != page_path.strip("/").split("/")[-1]:
        raise ValueError("Unexpected specialization")
    gear = context["bisList"]["pre-raid"]["gear"]
    primary = {}
    choices = {}
    for key, entries in gear.items():
        slot = SLOTS[key.lower().replace("_", " ").replace("-", " ")]
        if slot in choices or not isinstance(entries, list):
            raise ValueError("Invalid guide slot")
        options = []
        for entry in entries:
            name, item_id, alt = entry["name"], entry["id"], entry["alternative"]
            if not isinstance(name, str) or not name.strip() or type(item_id) is not int or item_id <= 0 or type(alt) is not bool:
                raise ValueError("Invalid guide item")
            options.append({"name": name, "id": item_id, "alternative": alt})
        mains = [item for item in options if not item["alternative"]]
        if len(mains) != 1:
            raise ValueError("Expected one primary item per slot")
        primary[slot] = mains[0]["name"]
        choices[slot] = options
    if set(SLOTS.values()) - {"OFF_HAND","RANGED"} - primary.keys():
        raise ValueError("Incomplete equipment table")
    return {"items": primary, "choices": choices}


class GuideCache:
    def __init__(self, root):
        self.base = json.loads((root / "forever_presets.json").read_text(encoding="utf-8"))
        self.directory = root / "guide_cache"
        self.locks = {name: Lock() for name in self.base}
        self.retry_after = {}

    def saved(self, name):
        slug = self.base[name]["url"].rstrip("/").rsplit("/", 1)[1]
        path = self.directory / (slug + ".json")
        try:
            record = json.loads(path.read_text(encoding="utf-8"))
            if (isinstance(record["checked"], (int,float)) and isinstance(record["items"],dict)
                    and isinstance(record.get("choices"), dict) and record["choices"].keys() == record["items"].keys()):
                return path, record
        except (OSError, ValueError, TypeError, KeyError):
            pass
        return path, {}

    def catalog(self):
        return {name: {**guide, **self.saved(name)[1]} for name, guide in self.base.items()}

    def refresh(self, name):
        guide = self.base[name]
        with self.locks[name]:
            path, record = self.saved(name)
            now = time.time()
            if record.get("choices") and now < record["checked"] + DAY:
                return {**record, "retryAt": record["checked"] + DAY}
            if now >= self.retry_after.get(name, 0):
                try:
                    url = "https://wowtbc.gg/page-data" + urlsplit(guide["url"]).path.rstrip("/") + "/page-data.json"
                    req = Request(url, headers={"User-Agent":"GreedAudit/1.0", "Accept":"application/json"})
                    with urlopen(req, timeout=15) as response:
                        if response.geturl() != url:
                            raise ValueError("Unexpected guide redirect")
                        body = response.read(12_000_001)
                    if len(body) > 12_000_000:
                        raise ValueError("Guide data exceeds size limit")
                    updated = read_pre_raid(json.loads(body), guide["url"])
                    updated["checked"] = int(time.time())
                    self.directory.mkdir(exist_ok=True)
                    pending = path.with_suffix(".tmp")
                    pending.write_text(json.dumps(updated, ensure_ascii=False), encoding="utf-8")
                    pending.replace(path)
                    return {**updated, "retryAt":updated["checked"] + DAY}
                except (OSError, ValueError, KeyError, TypeError, AttributeError, HTTPException) as error:
                    logging.warning("Guide refresh failed for %s: %s", name, error)
                    self.retry_after[name] = time.time() + RETRY
            return {**record, "stale":True, "retryAt":self.retry_after[name]}
