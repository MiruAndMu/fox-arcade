"""Check every scoped page retains root overscroll containment."""
from pathlib import Path
import os,json,re,unittest
ROOT=Path(os.environ.get('HB001_WEB_ROOT',Path(__file__).resolve().parents[1]))
PAGES=json.loads((Path(__file__).parent/'hb001-overscroll-pages.json').read_text())
class OverscrollTests(unittest.TestCase):
 def test_all_pages(self):
  for name in PAGES:
   with self.subTest(page=name):
    html=(ROOT/name).read_text()
    self.assertRegex(html,r'html, body \{ overscroll-behavior-y: contain; \}')
    self.assertIn('</head>',html)
if __name__=='__main__':unittest.main()
