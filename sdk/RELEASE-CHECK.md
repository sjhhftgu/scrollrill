# ScrollRill RC1: private SDK verification
Source checkpoint: 41e7f7f, cinemaflow-rc-v1, December 16, 2026.
This is a local review package, not an authorized public release. No storefront media, analytics or project history is included. No public distribution license was selected.

## Run locally
1. Extract the archive and serve this directory: python -m http.server 8000 --bind 127.0.0.1
2. Open http://127.0.0.1:8000/hq-lab.html in a desktop browser. Move the slider to 12%, then 87%, then 12%. HQ should show poses 7, 40, 7 on a supporting decoder.
3. The separate neutral-lab.html is the portable renderer. When an HQ worker cannot load, hq-lab reports preview mode instead of claiming HQ.
4. For an HTTPS integration, retain your existing CSP and serve the worker, index and MP4 on the same origin. Configure correct MIME headers. The default Python demo can ignore Range; the full-MP4 path was tested.

## Verified from a fresh extraction of sdk.zip
- SHA-256 of every one of 36 original files against the release manifest; ZIP CRC clean.
- Chrome 158.0.8127.108: actual pixel checksums match for forward/reverse return; HQ poses 7/40/7; restart and portable demo pass; loopback only. Range requests returned a full MP4 and remained playable.
- Blocked worker: independent Chrome and Windows WebKit 27.2 both continued in preview mode and changed actual canvas pixels. Windows WebKit is not iPhone Safari.
- Desktop Chrome site integration: 7/7; 247 HQ poses and expected navigation with fallback.

## Release boundaries
- No physical-phone result or HTTPS Tilda sign-off.
- The website first-swipe experiment is NOT part of this package: eight matched visits, p95 to first changed HQ frame 2722.9 -> 2746.4 ms, no improvement. Keep 41e7f7f.
- Decide SDK licensing and clear any third-party dependencies before making it public. This note grants no license.