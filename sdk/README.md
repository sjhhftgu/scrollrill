# ScrollRill P9.48 - independent HQ development SDK
Portable preview segment compiler/player from P9.46 plus a reusable native short-GOP video worker, a canvas API, and an MP4 index compiler. No commercial content, telemetry or site code is bundled. This is a preview release, not a production-ready SDK.

## Try it
From the sdk directory, run:
    python -m http.server 8000 --bind 127.0.0.1
Open http://127.0.0.1:8000/hq-lab.html.
Use the scrubber and Restart. The sample uses 16 independent neutral poses. The original P9.46 neutral-lab.html is still available.
Python's simple HTTP server may ignore Range, so the HQ worker falls back to the full original MP4. For WebCodecs use localhost or a trusted HTTPS origin.

## Build a track
Encode a constant integer frame rate, regular closed GOP (1..16), no B-frames, no packet reordering, AVC (avc1), AV1 (av01), or HEVC (hvc1), as local MP4. Supply a JSON array of strictly increasing source pose numbers (2..600), one per packet. Requires ffprobe.
    python compile-hq.py neutral-hq/neutral.mp4 --poses neutral-hq/poses.json --out custom.json
The compiler indexes the original media without re-encoding. It validates packet bounds, timestamp cadence, GOP, codec config and size, and generates a SHA-256 receipt. It refuses to overwrite different output, including concurrent output; destination must support hard links. It does not prove arbitrary encoder closed-GOP independence; encode accordingly and test seeks.

## Native browser API
Load cinemaflow-timeline.js and cinemaflow-hq-player.js. For optional preview fallback, also load cinemaflow-segments.js, generated preview manifest.js and cinemaflow-portable-player.js.
    const p = CinemaFlowHQ.mount({
      canvas, metaURL: 'track.json', mediaURL: 'track.mp4',
      workerURL: 'cinemaflow-hq-worker.js',
      maxDecodedBytes: 48*1048576,
      fallback: {track: previewTrack, baseURL: 'preview-segments/'}
    });
    p.seek(0.5);
    await p.load();
    console.log(p.stats());
    p.destroy();
All URLs must be same-origin. The worker validates the manifest and bounds; it refuses cross-origin redirects. Native HQ uses original encoded packets, range requests with full-media fallback, one decoded GOP cache, and native-sized canvas. If unavailable, optional preview fallback is separately labeled; fallback may have fewer source poses. load() settles metadata/transport readiness, not proof the requested frame has painted. Check displayed/target in stats(). Memory counters estimate decoded pixel bytes held in the main cache, not total browser RAM/GPU memory. Worker bounds: up to 28 MiB encoded data, 600 poses, 4096 pixels per side, 8,294,400 total pixels. No quality reduction is applied to HQ frames. If a whole GOP exceeds the configured budget, fallback or explicit error is used. Manifest SHA-256 is an offline receipt, not a runtime authenticity check. Use trusted same-origin immutable media and HTTPS.

The preview compiler (compile-portable.py) and player preserve P9.46 API; preview segment CRC32 detects accidental corruption, not authentication. Use a hard-link-capable destination.

## Evidence and limits
Native AVC worker: 9/9 groups in Chrome, Edge, Yandex and Firefox; WebKit test environment has no VideoDecoder. Neutral frames compared against independent FFmpeg decode: minimum PSNR 43.29 dB across tested native engines, not pixel-exact due to color conversion. Client API: 7/7 in all five browser engines, explicit WebKit preview fallback. Commercial read-only tests: original 247 poses at 810x1440 and 1080x1920, AVC/AV1/HEVC when supported. Firefox HEVC and WebKit native codec cases skipped, not passed. Compiler 6/6 test groups; metadata reproduced for four existing tracks. Physical iOS/Android, full site integration of this SDK, codec policy automation and further latency work remain outstanding. See project CHECKPOINT.md and qa/ evidence.
## Scroll integration (private SDK follow-up)
Open `scroll-lab.html` from the same loopback server to run the studio player from normal page scrolling instead of the slider. See [ПОДКЛЮЧЕНИЕ.md](ПОДКЛЮЧЕНИЕ.md) for the demo, embedding and cleanup. The scroll adapter is separate from both the HQ decoder and the storefront; it does not change either. Run `node --test tests/scroll-adapter.cjs` for its unit checks.
