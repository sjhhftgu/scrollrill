"""ScrollRill HQ: index an existing constant-frame-rate, closed-GOP MP4.
Requires ffprobe. Does not transcode, copy, or modify the original media.
Only integer-rate, no-reordering AVC / AV1 / HEVC video tracks are accepted.
"""
from pathlib import Path
from fractions import Fraction
import argparse, base64, hashlib, json, os, re, subprocess, uuid

def require(ok, message):
    if not ok: raise ValueError(message)
def probe(media, *args):
    return json.loads(subprocess.check_output(
        ['ffprobe','-v','error','-protocol_whitelist','file','-select_streams','v:0',*args,'-of','json',str(media)],
        timeout=30))
def extract_extra(stream):
    text=stream.get('extradata','')
    out=bytearray()
    for line in text.splitlines():
        if not line.strip():continue
        m=re.fullmatch(r'([0-9a-fA-F]+):\s+(.+)',line)
        require(m and int(m[1],16)==len(out),'bad codec extradata offset')
        # ffprobe prints fixed-width hexadecimal groups followed by ASCII.
        hexpart=m[2].split('  ',1)[0].replace(' ','')
        require(re.fullmatch(r'[0-9a-fA-F]+',hexpart) and len(hexpart)%2==0,'bad codec extradata')
        out.extend(bytes.fromhex(hexpart))
    require(len(out)==int(stream.get('extradata_size',0)) and 7<=len(out)<=4096,'bad codec extradata length')
    return bytes(out)
def codec_string(stream,config):
    kind=stream.get('codec_name');tag=stream.get('codec_tag_string')
    if kind=='h264' and tag=='avc1':
        require(len(config)>=7 and config[0]==1,'bad AVC configuration')
        return 'avc1.'+config[1:4].hex().upper()
    if kind=='av1' and tag=='av01':
        require(len(config)>=4 and config[0]==129,'bad AV1 configuration')
        profile=config[1]>>5;level=config[1]&31;tier='H' if config[2]&128 else 'M'
        depth=12 if config[2]&32 else 10 if config[2]&64 else 8
        require(profile<=2 and depth in (8,10,12),'unsupported AV1 profile')
        return f'av01.{profile}.{level:02d}{tier}.{depth:02d}'
    if kind=='hevc' and tag=='hvc1':
        require(len(config)>=23 and config[0]==1,'bad HEVC configuration')
        space=['','A','B','C'][(config[1]>>6)&3];profile=config[1]&31
        require(not space,'nonzero HEVC profile space unsupported by current worker')
        tier='H' if config[1]&32 else 'L'
        compat=int(f"{int.from_bytes(config[2:6],'big'):032b}"[::-1],2)
        constraints='.'.join(f'{x:02X}' for x in config[6:12].rstrip(b'\x00'))
        return f'hvc1.{profile}.{compat:X}.{tier}{config[12]}'+('.'+constraints if constraints else '')
    raise ValueError('unsupported codec or sample entry')
def compile_track(media,poses):
    p=Path(media).resolve(strict=True)
    require(p.is_file() and p.suffix.lower()=='.mp4','local MP4 required')
    require(isinstance(poses,list) and 2<=len(poses)<=600 and all(type(n) is int and 1<=n<=9007199254740991 and (not i or n>poses[i-1]) for i,n in enumerate(poses)),'invalid timeline')
    with p.open('rb') as f:
        initial=f.read(12)
    require(len(initial)==12 and initial[4:8]==b'ftyp','MP4 ftyp required')
    size=p.stat().st_size
    require(1<=size<=28*1048576,'media size exceeds worker bounds')
    src=p.read_bytes()
    streams=probe(p,'-show_streams','-show_data','-show_entries','stream=codec_name,codec_tag_string,width,height,avg_frame_rate,time_base,has_b_frames,extradata,extradata_size')['streams']
    require(len(streams)==1,'video stream missing')
    s=streams[0];w=int(s['width']);h=int(s['height'])
    require(1<=w<=4096 and 1<=h<=4096 and w*h<=8294400,'unsafe dimensions')
    require(s.get('has_b_frames')==0,'B-frames not supported')
    fps=Fraction(s['avg_frame_rate']);tb=Fraction(s['time_base'])
    require(fps.denominator==1 and 1<=fps<=120 and tb>0,'integer constant frame rate required')
    fps=int(fps);step=1/(fps*tb)
    require(step.denominator==1,'non-integral packet time base')
    step=int(step)
    desc=extract_extra(s);codec=codec_string(s,desc)
    packets=probe(p,'-show_packets','-show_entries','packet=pos,size,flags,pts,dts,duration')['packets']
    require(len(packets)==len(poses),'packet count differs from timeline')
    index=[];keys=[];last=0
    for i,x in enumerate(packets):
        require(x.get('pts')==i*step and x.get('dts')==i*step and x.get('duration')==step,'invalid decode order or frame duration')
        o,n=int(x['pos']),int(x['size']);k=int('K' in x.get('flags',''))
        require(last<=o<o+n<=size,'invalid packet byte bounds')
        require('D' not in x.get('flags','') and 'C' not in x.get('flags',''),'discarded or corrupt packet')
        if k:keys.append(i)
        index.append([o,n,k]);last=o+n
    require(keys and keys[0]==0,'first packet must be key')
    gop=keys[1] if len(keys)>1 else len(poses)
    require(1<=gop<=16 and keys==list(range(0,len(poses),gop)),'irregular GOP cadence')
    # Detect a source edit between indexing and hashing.
    require(p.read_bytes()==src,'source changed while indexing')
    return dict(version=1,width=w,height=h,codec=codec,description=base64.b64encode(desc).decode(),fps=fps,gop=gop,frames=poses,packets=index,bytes=size,sha256=hashlib.sha256(src).hexdigest())
def publish(dest,manifest):
    p=Path(dest)
    require(p.suffix.lower()=='.json','JSON output required')
    data=json.dumps(manifest,separators=(',',':'),ensure_ascii=True).encode('ascii')
    def existing():
        require(not p.is_symlink() and p.is_file() and p.read_bytes()==data,'output conflict: '+p.name)
    if p.exists() or p.is_symlink():
        existing();return
    temp=p.with_name(f'.{p.name}.{uuid.uuid4().hex}.tmp')
    try:
        with temp.open('xb') as f:
            f.write(data);f.flush();os.fsync(f.fileno())
        try:os.link(temp,p)
        except FileExistsError:existing()
    finally:temp.unlink(missing_ok=True)
def main():
    a=argparse.ArgumentParser(description=__doc__)
    a.add_argument('media',type=Path);a.add_argument('--poses',type=Path,required=True);a.add_argument('--out',type=Path,required=True)
    opt=a.parse_args()
    require(opt.out.resolve()!=opt.poses.resolve() and opt.out.resolve()!=opt.media.resolve(),'input cannot be overwritten')
    require(opt.poses.stat().st_size<=128*1024,'timeline too large')
    poses=json.loads(opt.poses.read_text(encoding='utf-8-sig'))
    m=compile_track(opt.media,poses);publish(opt.out,m)
    print(json.dumps({k:m[k] for k in ('codec','width','height','fps','gop','bytes','sha256')}))
if __name__=='__main__':main()
