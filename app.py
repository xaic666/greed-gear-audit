import os,json,time,urllib.request,urllib.parse,urllib.error,base64
from audit import normalize, assess
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from pathlib import Path
from threading import Lock
from email.utils import parsedate_to_datetime
from math import ceil
from discord_roster import attach_discord, character_name, save_link
from bot_update import install_bot_update
from bis_sync import GuideCache
from foreverdb import ItemCatalog
from item_rules import load_rules, save_rules
ROOT=Path(__file__).parent
guides=GuideCache(ROOT)
item_catalog=ItemCatalog()
BOT_DIR=ROOT.parent/'greed-roster-bot'/'greed-roster-bot'
for line in (ROOT/'.env').read_text().splitlines() if (ROOT/'.env').exists() else []:
 if '=' in line and not line.startswith('#'):
  k,v=line.split('=',1); os.environ.setdefault(k.strip(),v.strip())
class Blizzard:
 def __init__(self):
  self.token=None
  self.expiry=0
  self.next_request=0
  self.retry_at=0

 def request_json(self,request):
  now=time.monotonic()
  if now < self.retry_at:
   raise urllib.error.HTTPError(request.full_url,429,'Rate limited',
                                {'Retry-After':str(ceil(self.retry_at-now))},None)
  time.sleep(max(0,self.next_request-now))
  self.next_request=time.monotonic()+0.2
  try:
   with urllib.request.urlopen(request,timeout=20) as response:
    return json.load(response)
  except urllib.error.HTTPError as error:
   if error.code==429:
    retry=error.headers.get('Retry-After','')
    try:
     delay=int(retry) if retry.isdigit() else parsedate_to_datetime(retry).timestamp()-time.time()
    except (ValueError,TypeError,OverflowError):
     delay=60
    self.retry_at=time.monotonic()+max(1,delay)
   raise
 def get(self,path):
  if time.time()>self.expiry:
   auth=base64.b64encode((os.environ['BLIZZARD_CLIENT_ID']+':'+os.environ['BLIZZARD_CLIENT_SECRET']).encode()).decode()
   req=urllib.request.Request('https://oauth.battle.net/token',data=b'grant_type=client_credentials',headers={'Authorization':'Basic '+auth,'Content-Type':'application/x-www-form-urlencoded'})
   t=self.request_json(req)
   self.token=t['access_token']; self.expiry=time.time()+t['expires_in']-60
  namespace='static-forever-eu' if path.startswith('/data/wow/media/item/') else 'profile-forever-eu'
  req=urllib.request.Request('https://eu.api.blizzard.com'+path+'?namespace='+namespace+'&locale=en_GB',headers={'Authorization':'Bearer '+self.token})
  return self.request_json(req)
api=Blizzard()
cache={}
cache_lock=Lock()
def cached(path):
 with cache_lock:
  now=time.monotonic()
  if path in cache and now < cache[path][0]: return cache[path][1]
  media=path.startswith('/data/wow/media/item/')
  try:
   data=api.get(path)
  except urllib.error.HTTPError as error:
   if not (media and error.code==404): raise
   data={'assets':[]}
  cache[path]=(time.monotonic()+(86400 if media else 300),data)
  return data
class Handler(SimpleHTTPRequestHandler):
 def linked_roster(self):
  roster=cached('/data/wow/guild/greed/roster')
  snapshot=os.environ.get('DISCORD_ROSTER_PATH') or BOT_DIR/'audit_roster.json'
  return attach_discord(roster,snapshot,ROOT/'discord_links.json')

 def do_POST(self):
  if self.path not in ('/api/discord-link','/api/item-rules'):
   return self.send_json({'error':'Unknown endpoint'},404)
  host=self.headers.get('Host','')
  allowed={f'{name}:{self.server.server_port}' for name in ('127.0.0.1','localhost')}
  if host not in allowed or self.headers.get('Origin') != 'http://'+host:
   return self.send_json({'error':'Open the local audit app to edit links.'},403)
  try:
   size=int(self.headers.get('Content-Length',0))
   limit=1048576 if self.path=='/api/item-rules' else 4096
   if not 0 < size <= limit or self.headers.get_content_type() != 'application/json':
    raise ValueError()
   request=json.loads(self.rfile.read(size))
   if self.path=='/api/item-rules':
    try:
     save_rules(ROOT/'item_rules.json',request['rules'],request['previous'])
    except FileExistsError as error:
     return self.send_json({'error':str(error)},409)
    except ValueError as error:
     return self.send_json({'error':str(error)},400)
    except OSError:
     return self.send_json({'error':'Could not save equipment rules.'},503)
    return self.send_json({'saved':True})
   name=request['character'].strip().casefold()
   selection=request['selection']
   roster=self.linked_roster()
   if 'discordChoices' not in roster:
    return self.send_json({'error':roster['discordStatus']},409)
   if sum(character_name(m)==name for m in roster['members']) != 1:
    return self.send_json({'error':'Character missing or ambiguous in guild roster.'},409)
   choices={row['id'] for row in roster['discordChoices']}
   if selection not in choices | {'auto','unlinked'}:
    return self.send_json({'error':'Discord member unavailable. Sync the roster again.'},409)
   save_link(ROOT/'discord_links.json',name,selection)
   updated=self.linked_roster()
   member=next(m for m in updated['members'] if character_name(m)==name)
   return self.send_json({'member':member,'status':updated['discordStatus']})
  except (ValueError,TypeError,KeyError,AttributeError):
   return self.send_json({'error':'Invalid character link.'},400)
  except (OSError,StopIteration):
   return self.send_json({'error':'Could not save or reload the character link.'},503)
 def __init__(self,*a,**kw): super().__init__(*a,directory=str(ROOT/'public'),**kw)
 def send_json(self,d,status=200):
  b=json.dumps(d).encode(); self.send_response(status);self.send_header('Content-Type','application/json');self.send_header('Cache-Control','no-store');self.end_headers();self.wfile.write(b)
 def do_GET(self):
  path=urllib.parse.urlsplit(self.path).path
  if path=='/forever-presets.js':
   body=('const foreverPreRaid = '+json.dumps(guides.catalog())+';').encode()
   self.send_response(200)
   self.send_header('Content-Type','application/javascript; charset=utf-8')
   self.send_header('Cache-Control','no-store')
   self.send_header('Content-Length',str(len(body)))
   self.end_headers()
   self.wfile.write(body)
   return
  if path.startswith('/api/bis/'):
   name=urllib.parse.unquote(path[len('/api/bis/'):])
   if name not in guides.base: return self.send_json({'error':'Unknown specialization'},404)
   return self.send_json(guides.refresh(name))
  if path.startswith('/api/item-details/'):
   item_id=path.removeprefix('/api/item-details/')
   if not (item_id.isascii() and item_id.isdigit() and len(item_id)<=10 and int(item_id)>0):
    return self.send_json({'error':'Invalid item ID'},400)
   if self.headers.get('X-Greed-Audit') != 'item-preview':
    return self.send_json({'error':'Open the local item preview'},403)
   try:
    item=item_catalog.get(int(item_id))
    if item is None: return self.send_json({'error':'Item unavailable'},404)
    return self.send_json(item)
   except urllib.error.HTTPError as error:
    limited=error.code in (402,429)
    return self.send_json({'error':'Item lookup limit reached' if limited else 'Item unavailable'},429 if limited else 502)
   except (OSError,ValueError,KeyError):
    return self.send_json({'error':'Item database unavailable'},503)
  if path.startswith('/api/item-icon/'):
   item_id=path.rsplit('/',1)[1]
   if not item_id.isascii() or not item_id.isdigit() or len(item_id)>10 or int(item_id)==0:
    return self.send_error(400)
   try:
    media=cached('/data/wow/media/item/'+item_id)
    icon=next((asset.get('value') for asset in media.get('assets',[]) if asset.get('key')=='icon'),None)
    if not isinstance(icon,str) or not icon.startswith('https://'):
     return self.send_error(404)
    self.send_response(302)
    self.send_header('Location',icon)
    self.send_header('Cache-Control','private, max-age=86400')
    self.end_headers()
   except urllib.error.HTTPError as error:
    self.send_error(404 if error.code==404 else 502)
   except (OSError,ValueError,KeyError):
    self.send_error(503)
   return
  if path=='/api/status': return self.send_json({'configured':all(os.environ.get(k) for k in ['BLIZZARD_CLIENT_ID','BLIZZARD_CLIENT_SECRET'])})
  if path=='/api/roster' or path.startswith('/api/equipment/'):
   try:
    if path=='/api/roster':
     data=self.linked_roster()
     data['itemRules']=load_rules(ROOT/'item_rules.json')
    else:
     slug=urllib.parse.unquote(path.rsplit('/',1)[1]); data=cached('/profile/wow/character/'+urllib.parse.quote(slug,safe='')+'/equipment')
    return self.send_json(data)
   except urllib.error.HTTPError as e:
    if e.code==429: return self.send_json({'error':'Blizzard rate limit reached. Try again in '+str(max(1,ceil(api.retry_at-time.monotonic())))+' seconds.'},429)
    return self.send_json({'error':'Blizzard returned HTTP '+str(e.code)},502)
   except Exception: return self.send_json({'error':'API unavailable or credentials not configured'},503)
  return super().do_GET()
if __name__=='__main__':
 with ThreadingHTTPServer(('127.0.0.1',8765),Handler) as server:
  print(install_bot_update(ROOT/'bot-update'/'bot.py',BOT_DIR/'bot.py'))
  print('Greed Gear Audit: http://127.0.0.1:8765')
  server.serve_forever()
