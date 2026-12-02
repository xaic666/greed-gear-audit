import json
import os
import time
import urllib.error
import urllib.request
from collections import deque
from email.utils import parsedate_to_datetime
from functools import lru_cache
from threading import Lock


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def retry_seconds(value, default):
    try:
        if value.isdigit():
            return max(1, int(value))
        return max(1, parsedate_to_datetime(value).timestamp() - time.time())
    except (TypeError, ValueError, OverflowError):
        return default


class ItemCatalog:
    def __init__(self):
        self.lock = Lock()
        self.requests = deque()
        self.retry_at = 0
        self.opener = urllib.request.build_opener(NoRedirect())
        self.lookup = lru_cache(maxsize=5000)(self._lookup)

    def get(self, item_id):
        with self.lock:
            return self.lookup(item_id, int(time.time() // 86400))

    def _lookup(self, item_id, day):
        key = os.environ.get('FOREVERDB_API_KEY')
        if not key:
            raise OSError('Missing item database key')
        now = time.monotonic()
        while self.requests and self.requests[0] <= now - 86400:
            self.requests.popleft()
        if (now < self.retry_at or len(self.requests) >= 5000 or
                (len(self.requests) >= 30 and self.requests[-30] > now - 60)):
            raise urllib.error.HTTPError('', 429, 'Item lookup limit reached', {}, None)
        url = f'https://foreverdb.net/api/v1/items/{item_id}'
        req = urllib.request.Request(url, headers={'X-API-Key': key, 'User-Agent': 'GreedGearAudit/1.0'})
        self.requests.append(now)
        try:
            with self.opener.open(req, timeout=8) as response:
                data = json.load(response)['data']
        except urllib.error.HTTPError as error:
            if error.code == 404:
                return None
            if error.code in (402, 429):
                delay = retry_seconds(error.headers.get('Retry-After', ''), 86400 if error.code == 402 else 60)
                self.retry_at = time.monotonic() + delay
            raise
        if not isinstance(data, dict) or data.get('id') != item_id:
            raise ValueError('Unexpected item response')
        return {field: data.get(field) for field in
                ('name', 'quality', 'itemLevel', 'inventoryType', 'subclass', 'stats', 'dataNote')}
