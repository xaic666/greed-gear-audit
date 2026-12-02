"""Applies the approximate-Discord-match edits to public/app.js.

Run from the project root:  python patch_app_js.py
Each edit must match exactly once, otherwise nothing is written.
"""
from pathlib import Path

path = Path('public/app.js')
text = path.read_text(encoding='utf-8')

edits = [
    (
        "discord:x.discord,discordLink:x.discordLink,",
        "discord:x.discord,discordLink:x.discordLink,discordMatch:x.discordMatch,",
    ),
    (
        "const automatic = m.discordLink === 'auto' && m.discord ? ' (' + m.discord.name + ')' : '';",
        "const automatic = m.discordLink === 'auto' && m.discord ? ' (' + m.discord.name + (m.discordMatch === 'approximate' ? ', approximate' : '') + ')' : '';",
    ),
    (
        "      m.discordLink = result.member.discordLink;\n",
        "      m.discordLink = result.member.discordLink;\n      m.discordMatch = result.member.discordMatch;\n",
    ),
]

for old, new in edits:
    if text.count(old) != 1:
        raise SystemExit('Could not apply patch: expected exactly one match for:\n' + old)
    text = text.replace(old, new)

path.write_text(text, encoding='utf-8')
print('public/app.js updated.')
