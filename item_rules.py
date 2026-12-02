import json
from threading import Lock

from audit import OPTIONAL, STANDARD

_lock = Lock()


def load_rules(path):
    if path.exists():
        return json.loads(path.read_text(encoding="utf-8"))
    return None


def save_rules(path, rules, previous):
    if not isinstance(rules, dict):
        raise ValueError("Expected a set of equipment rules.")
    for profile, policy in rules.items():
        if not profile.strip() or not isinstance(policy, dict):
            raise ValueError("Each rule set needs a role or specialization.")
        for slot, rule in policy.items():
            if slot not in STANDARD + OPTIONAL or not isinstance(rule, dict):
                raise ValueError("Unknown equipment slot or invalid rule.")
            for key in ("preferred", "alternatives"):
                ids = rule.get(key, [])
                if not isinstance(ids, list) or any(type(i) is not int or i <= 0 for i in ids):
                    raise ValueError("Item IDs must be positive integers.")
            if type(rule.get("enchant", False)) is not bool:
                raise ValueError("Enchant requirement must be true or false.")
    with _lock:
        if load_rules(path) != previous:
            raise FileExistsError("Rules were edited elsewhere. Sync the roster before saving.")
        pending = path.with_suffix(".tmp")
        pending.write_text(json.dumps(rules, indent=2, ensure_ascii=False), encoding="utf-8")
        pending.replace(path)
