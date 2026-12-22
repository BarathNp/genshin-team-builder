"""Says which characters still need written advice. Changes nothing except cache/new.json."""
import os, sys, time
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); sys.path.insert(0, ROOT)
import newdata, server
n = newdata.New(ROOT, server.fetch)
try: n.look()
except Exception as e: sys.exit('CHECK FAILED: %r' % e)
new, have = n.read(), n.known()['chars'].values()
print('NEW, need full advice:', ', '.join('%s (%s)' % (c['name'], k) for k, c in new['chars'].items()) or 'none')
print('OUT LESS THAN 3 WEEKS, check the advice again:', ', '.join(c['name'] for c in have if time.time() - c['rel'] < 21 * 86400) or 'none')
