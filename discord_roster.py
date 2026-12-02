import json
import re
import unicodedata
from collections import Counter, defaultdict
from pathlib import Path
from threading import Lock


_links_lock = Lock()


def read_links(path):
    if not path.exists():
        return {}
    saved = json.loads(path.read_text(encoding="utf-8-sig"))
    return {name.strip().casefold(): str(uid) for name, uid in saved.items()}


def save_link(path, name, selection):
    with _links_lock:
        links = read_links(path)
        if selection == "auto":
            links.pop(name, None)
        else:
            links[name] = selection
        temporary = path.with_suffix(".tmp")
        temporary.write_text(json.dumps(links, indent=2, ensure_ascii=False), encoding="utf-8")
        temporary.replace(path)


def character_name(member):
    character = member.get("character", {})
    return " ".join(filter(None, (character.get("name"), character.get("surname")))).strip().casefold()


def tokens(value):
    text = unicodedata.normalize("NFKD", value or "")
    text = "".join(c for c in text if not unicodedata.combining(c)).casefold()
    return re.findall(r"[a-z0-9]+", text)


def fuzzy_rank(character, display):
    """Lower is stronger; None means no match."""
    a, b = tokens(character), tokens(display)

    if not a or not b:
        return None

    ja, jb = "".join(a), "".join(b)

    if ja == jb:
        return 1

    if min(len(ja), len(jb)) >= 3 and (
        set(a) <= set(b) or set(b) <= set(a)
    ):
        return 2

    # Shared individual words
    if any(len(word) >= 4 for word in set(a) & set(b)):
        return 3

    # Partial full-name matching
    if min(len(ja), len(jb)) >= 4 and (
        ja in jb or jb in ja
    ):
        return 4

    # Partial individual-word matching
    if any(
        min(len(x), len(y)) >= 4 and (x in y or y in x)
        for x in a for y in b
    ):
        return 5

    return None


def fuzzy_matches(members, counts, by_id, taken, links):
    candidates = {}
    for member in members:
        name = character_name(member)
        if not name or name in links or counts[name] != 1:
            continue
        scored = [(rank, uid) for uid, row in by_id.items() if uid not in taken
                  for rank in [fuzzy_rank(name, row["display_name"])] if rank]
        if not scored:
            continue
        best = min(rank for rank, _ in scored)
        top = [uid for rank, uid in scored if rank == best]
        if len(top) == 1:
            candidates[name] = top[0]
    claims = Counter(candidates.values())
    return {name: uid for name, uid in candidates.items() if claims[uid] == 1}


def attach_discord(roster, snapshot_path, links_path):
    """Join a fresh snapshot without mutating the cached Blizzard response."""
    try:
        snapshot = json.loads(Path(snapshot_path).read_text(encoding="utf-8-sig"))
        links = read_links(links_path)
        by_name = defaultdict(list)
        by_id = {}
        for row in snapshot["members"]:
            by_name[row["display_name"].strip().casefold()].append(row)
            by_id[row["id"]] = row
        updated = snapshot["updated_at"]
    except FileNotFoundError:
        return {**roster, "discordStatus": "Waiting for the bot roster export."}
    except (OSError, ValueError, TypeError, KeyError, AttributeError):
        return {**roster, "discordStatus": "Could not read the Discord roster or character links."}

    counts = Counter(character_name(member) for member in roster["members"])
    chosen = {}
    for member in roster["members"]:
        name = character_name(member)
        if name in links:
            if links[name] in by_id:
                chosen[name] = (links[name], "manual")
        elif name and counts[name] == 1 and len(by_name[name]) == 1:
            chosen[name] = (by_name[name][0]["id"], "exact")
    taken = {uid for uid, _ in chosen.values()}
    fuzzy = fuzzy_matches(roster["members"], counts, by_id, taken, links)

    members = []
    matched = approximate = 0
    for member in roster["members"]:
        name = character_name(member)
        uid, how = chosen.get(name) or ((fuzzy[name], "approximate") if name in fuzzy else (None, None))
        row = by_id.get(uid)
        result = dict(member)
        result["discordLink"] = links.get(name, "auto")
        if row:
            result["discord"] = {"name": row["display_name"], "rank": row.get("rank"), "role": row.get("role")}
            result["discordMatch"] = how
            matched += 1
            approximate += how == "approximate"
        members.append(result)
    choices = [{"id": uid, "name": row["display_name"]} for uid, row in by_id.items()]
    note = f" ({approximate} by approximate name)" if approximate else ""
    return {**roster, "members": members, "discordChoices": choices,
            "discordStatus": f"Discord matched {matched} of {len(members)} guild characters{note}. Snapshot: {updated}."}
