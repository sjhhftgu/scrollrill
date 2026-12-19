"""Build a local ScrollRill scroll page from numbered PNG frames (no upload)."""
from pathlib import Path
import argparse, hashlib, json, re, shutil, struct, subprocess, sys, tempfile, zlib

SDK=Path(__file__).resolve().parent
PNG=b'\x89PNG\r\n\x1a\n'
MAX_BYTES=3*1024*1024
MAX_FRAME=512*1024

def bounds_png(data):
    if not data.startswith(PNG): raise ValueError('Не PNG.')
    at=8; wh=None; has_pixels=False
    while at+12<=len(data):
        n,kind=struct.unpack_from('>I4s',data,at)
        end=at+8+n
        if end+4>len(data) or zlib.crc32(data[at+4:end]) != struct.unpack_from('>I',data,end)[0]:
            raise ValueError('Повреждённый PNG.')
        chunk=data[at+8:end]
        if at==8:
            if kind!=b'IHDR' or n!=13:raise ValueError('Неверный заголовок PNG.')
            wh=struct.unpack_from('>II',chunk)
            if not (0<wh[0]<=4096 and 0<wh[1]<=4096 and wh[0]*wh[1]<=8294400):
                raise ValueError('Слишком большие размеры PNG.')
        if kind==b'IDAT' and n:has_pixels=True
        if kind==b'IEND':
            if n==0 and end+4==len(data) and has_pixels:return wh
            break
        at=end+4
    raise ValueError('PNG не содержит полных данных.')

def sources(folder):
    rows=[]
    for p in folder.iterdir():
        if p.suffix.lower()!='.png':continue
        if p.is_symlink() or not p.is_file():raise ValueError('Источник PNG должен быть обычным файлом.')
        m=re.search(r'(\d+)$',p.stem,re.ASCII)
        if m is None or len(m[1])>15 or not int(m[1]):raise ValueError(f'В конце имени PNG нужен положительный номер: {p.name}')
        rows.append((int(m[1]),p))
        if len(rows)>600:raise ValueError('Максимум 600 кадров.')
    rows.sort()
    if len(rows)<2:raise ValueError('Нужно от 2 до 600 PNG.')
    if len({n for n,_ in rows})!=len(rows):raise ValueError('Номер кадра дублируется.')
    return rows

def check_run(args, timeout):
    try:return subprocess.run(args,check=True,capture_output=True,text=True,encoding='utf-8',errors='replace',timeout=timeout)
    except subprocess.CalledProcessError as e:
        err=e.stderr.strip().splitlines()
        raise ValueError((err[-1] if err else 'Сборка завершилась ошибкой.')[:300]) from None

def build(src, dest, hq):
    src=src.resolve(strict=True)
    if not src.is_dir():raise ValueError('Путь к кадрам должен быть папкой.')
    if dest.exists() or dest.is_symlink():raise ValueError('Выбери новую выходную папку: существующая не будет изменена.')
    dest=dest.resolve()
    if dest.is_relative_to(src):raise ValueError('Выходная папка должна быть вне папки с кадрами.')
    if not dest.parent.is_dir():raise ValueError('Создай родительскую папку для результата.')
    if hq and (not shutil.which('ffmpeg') or not shutil.which('ffprobe')):
        raise ValueError('Для --hq нужны FFmpeg и FFprobe в PATH. Без --hq доступна сборка кадров.')
    rows=sources(src)
    with tempfile.TemporaryDirectory(prefix='.cinemaflow-',dir=dest.parent) as td:
        t=Path(td);tmp=t/'frames';tmp.mkdir();result=t/'site';result.mkdir()
        total=0;dimensions=None;names=[]
        for i,(n,p) in enumerate(rows):
            with p.open('rb') as f:data=f.read(MAX_FRAME+1)
            if len(data)>MAX_FRAME:raise ValueError(f'Кадр более 512 КиБ: {p.name}')
            total+=len(data)
            if total>MAX_BYTES:raise ValueError('Все PNG вместе должны весить до 3 МиБ.')
            wh=bounds_png(data)
            if dimensions is None:dimensions=wh
            if dimensions!=wh:raise ValueError('Размеры всех кадров должны совпадать.')
            name=f'{i:06d}.png';(tmp/name).write_bytes(data);names.append(name)
        count=len(rows);poses=[n for n,_ in rows]
        first=min(8,count);rest=count-first;step=max(1,(rest+10)//11)
        spec={'version':1,'tracks':{'scene':{'poses':poses,'files':names,'order':[0,count-1,*range(1,count-1)],
              'segmentSizes':[first,*[min(step,rest-i) for i in range(0,rest,step)]]}}}
        index=t/'input.json';index.write_text(json.dumps(spec),encoding='utf-8')
        check_run([sys.executable,str(SDK/'compile-portable.py'),str(index),'--root',str(tmp),'--out',str(result/'media')],30)
        for name in ('cinemaflow-timeline.js','cinemaflow-segments.js','cinemaflow-portable-player.js','cinemaflow-scroll.js','scroll-lab.css'):
            shutil.copyfile(SDK/name,result/name)
        html=(SDK/'scroll-lab.html').read_text(encoding='utf-8')
        html=html.replace('neutral-segments/manifest.js','media/manifest.js').replace('scroll-lab.js','scene-runtime.js')
        html=html.replace(' · <a href="hq-lab.html">Тест с ползунком</a>','')
        # The CSS fits the canvas to the input aspect ratio, not the sample ratio.
        w,h=dimensions
        (result/'scroll-lab.css').write_text((result/'scroll-lab.css').read_text(encoding='utf-8').replace('aspect-ratio:16/9',f'aspect-ratio:{w}/{h}'),encoding='utf-8')
        html=html.replace('width="160" height="90"',f'width="{w}" height="{h}"')
        if hq:
            if w%2 or h%2:raise ValueError('Для --hq ширина и высота PNG должны быть чётными.')
            for name in ('cinemaflow-hq-player.js','cinemaflow-hq-worker.js'):shutil.copyfile(SDK/name,result/name)
            check_run(['ffmpeg','-nostdin','-v','error','-protocol_whitelist','file','-threads','2','-framerate','30',
                       '-start_number','0','-i',str(tmp/'%06d.png'),'-frames:v',str(count),'-an','-c:v','libx264',
                       '-threads','2','-g','6','-keyint_min','6','-sc_threshold','0','-bf','0','-pix_fmt','yuv420p',
                       '-movflags','+faststart',str(result/'scene.mp4')],120)
            pn=t/'poses.json';pn.write_text(json.dumps(poses),encoding='utf-8')
            check_run([sys.executable,str(SDK/'compile-hq.py'),str(result/'scene.mp4'),'--poses',str(pn),'--out',str(result/'scene.json')],65)
            js=(SDK/'scroll-lab.js').read_text(encoding='utf-8')
            js=js.replace('neutral-hq/neutral.json','scene.json').replace('neutral-hq/neutral.mp4','scene.mp4').replace('tracks.neutral','tracks.scene').replace("baseURL:'neutral-segments/'","baseURL:'media/'")
        else:
            html=html.replace('<script defer src="cinemaflow-hq-player.js"></script>\n','')
            js=(SDK/'scroll-lab.js').read_text(encoding='utf-8')
            a=js.index('  const p=CinemaFlowHQ.mount(');b=js.index('  player=p;',a)
            js=js[:a]+"  const p=CinemaFlowPlayer.mount({canvas,track:CinemaFlowSegmentManifest.tracks.scene,baseURL:'media/'});\n"+js[b:]
            js=js.replace("const quality=p.stats().quality;","const quality='preview';")
        (result/'index.html').write_text(html,encoding='utf-8')
        (result/'scene-runtime.js').write_text(js,encoding='utf-8')
        manifest=''.join(f'{hashlib.sha256(p.read_bytes()).hexdigest()}  {p.relative_to(result).as_posix()}\n'
                         for p in sorted(result.rglob('*')) if p.is_file())
        (result/'SHA256SUMS.txt').write_text(manifest,encoding='ascii')
        # Reserve destination atomically; a concurrent or existing folder is never replaced.
        dest.mkdir()
        moved=[]
        try:
            for p in sorted(result.iterdir()):
                q=dest/p.name
                if q.exists() or q.is_symlink():raise FileExistsError(q.name)
                p.rename(q);moved.append((p,q))
        except OSError:
            for p,q in reversed(moved):q.rename(p)
            dest.rmdir()
            raise
    return count

def main():
    ap=argparse.ArgumentParser(description='Собирает локальную ScrollRill-страницу из пронумерованных PNG.')
    ap.add_argument('frames',type=Path,help='папка с кадрами')
    ap.add_argument('output',type=Path,help='новая папка сайта')
    ap.add_argument('--hq',action='store_true',help='добавить HQ-видео и автоматический резервный режим')
    a=ap.parse_args()
    try:count=build(a.frames,a.output,a.hq)
    except (OSError,ValueError,subprocess.TimeoutExpired) as e:
        print(f'Ошибка: {e}',file=sys.stderr);return 2
    print(f'Готово: {count} кадров. Стартовая страница: {a.output / "index.html"}')
    return 0
if __name__=='__main__':raise SystemExit(main())
