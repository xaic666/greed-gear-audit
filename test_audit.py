import unittest
from audit import normalize, assess
class AuditTests(unittest.TestCase):
    def test_missing_payload(self):
        with self.assertRaises(ValueError): normalize({})
    def test_unknown_not_failure(self):
        self.assertTrue(all(x['state']=='unknown' for x in assess({},{})))
    def test_missing_enchant(self):
        items=normalize({'equipped_items':[{'slot':{'type':'HEAD'},'item':{'id':1},'enchantments':[]}]})
        self.assertEqual(assess(items,{'HEAD':{'preferred':[1],'enchant':True}})[0]['state'],'issue')
    def test_omitted_enchant(self):
        items=normalize({'equipped_items':[{'slot':{'type':'HEAD'},'item':{'id':1}}]})
        self.assertEqual(assess(items,{'HEAD':{'preferred':[1],'enchant':True}})[0]['state'],'unknown')
    def test_optional_slot(self):
        self.assertNotIn('OFF_HAND',[x['slot'] for x in assess({}, {})])
if __name__=='__main__': unittest.main()
