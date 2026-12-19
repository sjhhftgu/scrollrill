"""ScrollRill exact-original segment compiler (standard-library only).
Usage: python compile-portable.py input.json --root SOURCE_ROOT --out OUTPUT_DIR
Input: version=1, tracks:{id:{poses:[int],files:[relative path],
order:[zero-based index],segmentSizes:[int]}}.
No transcoding, no source writes. All output filenames are content-addressed.
"""
from pathlib import Path
import argparse,hashlib,json,re,struct,zlib,os,uuid
MAX_BYTES=3*1024*1024;MAX_FRAME=512*1024
def integer(x,lo,hi):return type(x) is int and lo<=x<=hi
def fail(msg):raise ValueError(msg)
def atomic(path,data):
    def existing():
        if path.is_symlink() or not path.is_file() or path.read_bytes()!=data:
            fail(f'output conflict: {path.name}')
    if path.exists() or path.is_symlink():
        existing()
        return
    tmp=path.with_name(f'.{path.name}.{uuid.uuid4().hex}.tmp')
    with tmp.open('xb') as f:
        try:
            f.write(data)
            f.flush()
            os.fsync(f.fileno())
        except BaseException:
            f.close()
            tmp.unlink(missing_ok=True)
            raise
    try:
        # Atomic no-clobber publication; concurrent different output is preserved.
        # Never fall back to replace() if hard links are unsupported.
        try:os.link(tmp,path)
        except FileExistsError:existing()
    finally:tmp.unlink(missing_ok=True)
def build(spec,root,out):
    root=Path(root).resolve(strict=True);out=Path(out).resolve()
    if not isinstance(spec,dict) or spec.get('version')!=1 or not isinstance(spec.get('tracks'),dict) or not 1<=len(spec['tracks'])<=64:fail('invalid input manifest')
    result={'version':1,'tracks':{}}
    blobs={}
    for tag,t in sorted(spec['tracks'].items()):
        if not isinstance(tag,str) or not re.fullmatch(r'[a-z0-9][a-z0-9-]{0,47}',tag):fail('invalid track name')
        if not isinstance(t,dict):fail('invalid track')
        poses=t.get('poses');files=t.get('files');order=t.get('order');sizes=t.get('segmentSizes')
        if not isinstance(poses,list) or not 2<=len(poses)<=600 or not all(integer(x,1,2**53-1) for x in poses) or any(a>=b for a,b in zip(poses,poses[1:])):fail('invalid timeline')
        n=len(poses)
        if not isinstance(files,list) or len(files)!=n or not all(isinstance(x,str) and x for x in files):fail('invalid file list')
        if not isinstance(order,list) or len(order)!=n or not all(integer(x,0,n-1) for x in order) or set(order)!=set(range(n)):fail('invalid order')
        if not isinstance(sizes,list) or not 1<=len(sizes)<=12 or not all(integer(x,1,n) for x in sizes) or sum(sizes)!=n or not {0,n-1}<=set(order[:sizes[0]]):fail('invalid partition')
        sources=[];total=0
        for name in files:
            rel=Path(name)
            if rel.is_absolute():fail('absolute input path')
            p=(root/rel).resolve(strict=True)
            if not p.is_relative_to(root) or not p.is_file():fail('unsafe input path')
            length=p.stat().st_size
            if not 32<=length<=MAX_FRAME:fail('invalid frame length')
            total+=length
            if total>MAX_BYTES:fail('track byte limit')
            b=p.read_bytes()
            if len(b)!=length:fail('input changed during read')
            sources.append(b)
        track={'poses':poses,'segments':[]};start=0
        for size in sizes:
            end=start+size;ids=order[start:end]
            payload=b''.join(sources[i] for i in ids);digest=hashlib.sha256(payload).hexdigest()
            filename=f'{tag}-{start:03d}-{end:03d}-{digest[:24]}.bin'
            entries=[[i,len(sources[i]),zlib.crc32(sources[i])&0xffffffff] for i in ids]
            assert sum(e[1] for e in entries)==len(payload)
            blobs[filename]=payload
            track['segments'].append({'file':filename,'bytes':len(payload),'sha256':digest,'entries':entries})
            start=end
        result['tracks'][tag]=track
    # Validate all content before any output; never replace a different version.
    compact=json.dumps(result,separators=(',',':'),ensure_ascii=True)
    blobs['manifest.json']=(compact+'\n').encode()
    blobs['manifest.js']=('globalThis.CinemaFlowSegmentManifest='+compact+';\n').encode()
    out.mkdir(parents=True,exist_ok=True)
    for name,b in blobs.items():
        p=out/name
        if p.is_symlink() or p.exists() and p.read_bytes()!=b:fail('output conflict: '+name)
    for name,b in blobs.items():atomic(out/name,b)
    return result
def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('input',type=Path);p.add_argument('--root',required=True,type=Path);p.add_argument('--out',required=True,type=Path)
    a=p.parse_args();result=build(json.loads(a.input.read_text(encoding='utf8')),a.root,a.out)
    print(json.dumps({'tracks':len(result['tracks']),'segments':sum(len(t['segments']) for t in result['tracks'].values()),'bytes':sum(s['bytes'] for t in result['tracks'].values() for s in t['segments'])}))
if __name__=='__main__':main()
