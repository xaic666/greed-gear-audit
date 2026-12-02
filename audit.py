"""Conservative, deterministic equipment checks; no invented BiS rankings."""
STANDARD = ('HEAD','NECK','SHOULDER','BACK','CHEST','WRIST','HANDS','WAIST','LEGS','FEET','FINGER_1','FINGER_2','TRINKET_1','TRINKET_2','MAIN_HAND')
OPTIONAL = ('OFF_HAND','RANGED','TABARD','SHIRT')

def normalize(payload):
    if not isinstance(payload.get('equipped_items'), list):
        raise ValueError('Equipment payload unavailable')
    items = {}
    for row in payload['equipped_items']:
        slot = row.get('slot', {}).get('type')
        if not slot: continue
        enchants = row.get('enchantments')
        items[slot] = {'id':row.get('item',{}).get('id'), 'name':row.get('name'), 'quality':row.get('quality',{}).get('type'), 'level':row.get('level',{}).get('value'), 'enchants':enchants if isinstance(enchants,list) else None, 'stats':row.get('stats'), 'inventory_type':row.get('inventory_type',{}).get('type')}
    return items

def assess(items, policy, complete=False):
    results=[]
    for slot in dict.fromkeys((*STANDARD,*OPTIONAL,*items,*policy)):
        item=items.get(slot); rule=policy.get(slot,{}); issues=[]; unknown=[]; passes=[]
        if item is None:
            if rule.get('required') or slot in STANDARD:
                (issues if complete else unknown).append('Required slot empty' if complete else 'Slot not returned; completeness unverified')
            else: continue
        else:
            if item['id'] in rule.get('preferred',[]): passes.append('Preferred equipment')
            elif item['id'] in rule.get('alternatives',[]): passes.append('Accepted alternative')
            elif item['id'] in rule.get('rejected',[]): issues.append('Explicitly rejected equipment')
            else: unknown.append('Item not classified')
            if rule.get('enchant'):
                e=item.get('enchants')
                if e is None: unknown.append('Enchant data unavailable')
                elif not e: issues.append('Required enchant missing')
                elif rule.get('enchant_ids'):
                    ids={x.get('enchantment_id') for x in e if isinstance(x,dict)}
                    if ids.intersection(rule['enchant_ids']): passes.append('Accepted enchant')
                    elif ids-{None}: issues.append('Enchant not accepted')
                    else: unknown.append('Enchant ID unavailable')
                else: passes.append('Enchant present; quality unassessed')
        results.append({'slot':slot,'item':item,'state':'issue' if issues else 'unknown' if unknown else 'pass','findings':issues+unknown+passes})
    return results
