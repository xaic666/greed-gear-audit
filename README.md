# Greed Gear Audit

A local gear audit for the Greed guild on WoW Forever EU. Open a level 60 character from the roster to inspect equipped gear, compare it with a specialization's pre-raid picks and alternatives, or assign a Discord member when names differ.

## Run locally

1. Install Python 3.10 or later.
2. Copy `.env.example` to `.env`. Set `BLIZZARD_CLIENT_ID` and `BLIZZARD_CLIENT_SECRET` for the live roster and equipment. Set `FOREVERDB_API_KEY` for item previews. The demo works without credentials.
3. Run `python app.py` from the project directory and open <http://127.0.0.1:8765>.

A page refresh checks the roster. The server reuses Blizzard roster and equipment responses for five minutes. WoWTBC.GG supplies the pre-raid rankings and alternatives. Opening a specialization checks its guide at most once per day after a successful refresh. Hover or focus a suggested item for its ForeverDB stats, or follow its link to Wowhead. Item lookups are cached in memory and limited to 30 per minute and 5,000 per rolling day per running server.

## Guild configuration

Use **Audit rules** to save role or specialization overrides to the local server. Discord integration reads the roster bot's `audit_roster.json`. Set `DISCORD_ROSTER_PATH` to use another snapshot location. On startup the audit app checks the sibling `greed-roster-bot/greed-roster-bot` installation and installs the bundled exporter only on its recognized base revision. Restart the bot after the exporter is installed.

Player mappings, snapshots, credentials and guild rule overrides are local. The audit server binds to loopback and has no login.

## Data sources

[Blizzard](https://develop.battle.net/) supplies guild and character data. [WoWTBC.GG](https://wowtbc.gg/) supplies guide selections. Item preview data comes from [ForeverDB.net](https://foreverdb.net).
