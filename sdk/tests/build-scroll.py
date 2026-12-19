from pathlib import Path
import hashlib,json,shutil,subprocess,sys,tempfile,unittest
P=Path(__file__).resolve().parents[1]
def run(src,out,*options):
    return subprocess.run([sys.executable,str(P/'build-scroll.py'),str(src),str(out),*options],capture_output=True,text=True,timeout=55)
class Build(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.addCleanup(self.tmp.cleanup)
        t=Path(self.tmp.name);self.src=t/'Кадры с пробелами';self.src.mkdir();self.out=t/'new site'
        frames=sorted((P/'neutral-fixtures').glob('*.png'))
        for i,n in zip([4,9,12,20,100],frames):
            shutil.copyfile(n,self.src/f'my кадр {i}.png')
    def test_compatibility_site_sorted_and_hashes(self):
        (self.src/'private-note.txt').write_text('not distributed')
        r=run(self.src,self.out)
        self.assertEqual(r.returncode,0,r.stderr)
        tr=json.loads((self.out/'media/manifest.json').read_text())['tracks']['scene']
        self.assertEqual(tr['poses'],[4,9,12,20,100])
        self.assertIn('scene-runtime.js',(self.out/'index.html').read_text())
        self.assertFalse((self.out/'private-note.txt').exists())
        self.assertFalse((self.out/'scene.mp4').exists())
        self.assertNotIn('cinemaflow-hq-player.js',(self.out/'index.html').read_text())
        for line in (self.out/'SHA256SUMS.txt').read_text().splitlines():
            h,p=line.split('  ',1);self.assertEqual(hashlib.sha256((self.out/p).read_bytes()).hexdigest(),h,p)
    def test_no_overwrite(self):
        self.out.mkdir();(self.out/'keep').write_text('untouched')
        self.assertNotEqual(run(self.src,self.out).returncode,0)
        self.assertEqual((self.out/'keep').read_text(),'untouched')
    def test_duplicate_pose(self):
        shutil.copyfile(self.src/'my кадр 9.png',self.src/'alternate9.png')
        r=run(self.src,self.out);self.assertNotEqual(r.returncode,0);self.assertIn('дублируется',r.stderr);self.assertFalse(self.out.exists())
    def test_corrupted_data(self):
        p=self.src/'my кадр 20.png';b=bytearray(p.read_bytes());b[60]^=1;p.write_bytes(b)
        self.assertNotEqual(run(self.src,self.out).returncode,0);self.assertFalse(self.out.exists())
    def test_outside_input(self):
        r=run(self.src,self.src/'result');self.assertNotEqual(r.returncode,0)
        self.assertFalse((self.src/'result').exists())
    def test_symlink_input(self):
        p=self.src/'alternate7.png'
        try:p.symlink_to(P/'neutral-fixtures/frame-001.png')
        except OSError:self.skipTest('No symlink permission')
        self.assertNotEqual(run(self.src,self.out).returncode,0)
        self.assertFalse(self.out.exists())
    @unittest.skipUnless(shutil.which('ffmpeg') and shutil.which('ffprobe'),'FFmpeg not installed')
    def test_hq_uses_same_poses(self):
        r=run(self.src,self.out,'--hq');self.assertEqual(r.returncode,0,r.stderr)
        m=json.loads((self.out/'scene.json').read_text())
        self.assertEqual(m['frames'],[4,9,12,20,100]);self.assertEqual(len(m['packets']),5)
        self.assertEqual(m['sha256'],hashlib.sha256((self.out/'scene.mp4').read_bytes()).hexdigest())
        self.assertIn('cinemaflow-hq-player.js',(self.out/'index.html').read_text())
if __name__=='__main__':unittest.main()
