import json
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
    members = []
    matched = 0
    for member in roster["members"]:
        name = character_name(member)
        row = None
        if name in links:
            row = by_id.get(links[name])
        elif name and counts[name] == 1 and len(by_name[name]) == 1:
            row = by_name[name][0]
        result = dict(member)
        result["discordLink"] = links.get(name, "auto")
        if row:
            result["discord"] = {"name": row["display_name"], "rank": row.get("rank"), "role": row.get("role")}
            matched += 1
        members.append(result)
    choices = [{"id": uid, "name": row["display_name"]} for uid, row in by_id.items()]
    return {**roster, "members": members, "discordChoices": choices,
            "discordStatus": f"Discord matched {matched} of {len(members)} guild characters. Snapshot: {updated}."}
