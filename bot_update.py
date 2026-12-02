import hashlib
import os
from pathlib import Path
from tempfile import NamedTemporaryFile


# The bot revision from which the bundled roster exporter was built.
ORIGINAL_DIGEST = "52456b28507cd4c3f386e00836253fb1db6bff2106c74afc5d38e343c9261b85"


def install_bot_update(source, target):
    temporary = None
    try:
        if not target.is_file():
            return "Discord bot installation was not found."
        original = target.read_bytes()
        update = source.read_bytes()
        normalized = original.replace(b"\r\n", b"\n")
        if normalized == update.replace(b"\r\n", b"\n"):
            return "Discord roster exporter is installed."
        if hashlib.sha256(normalized).hexdigest() != ORIGINAL_DIGEST:
            return "Discord bot has a different revision. Skipped automatic update."
        with NamedTemporaryFile(dir=target.parent, delete=False) as pending:
            temporary = Path(pending.name)
            pending.write(update)
        if target.read_bytes() != original:
            return "Discord bot changed during startup. Skipped automatic update."
        os.replace(temporary, target)
        return "Installed Discord roster exporter. Restart the running bot to activate it."
    except OSError as error:
        return f"Discord bot update unavailable: {error}"
    finally:
        if temporary is not None and temporary.exists():
            temporary.unlink(missing_ok=True)
