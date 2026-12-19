# Scroll adapter check, 18 December 2026
The player and neutral media bytes used by the browser test were checked against the existing private RC1 package. The browser test ran off a fresh temporary directory on Windows Chrome 158.0.8127.108; no Tilda, production, public hosting, external requests, or third-party media.
- Desktop HQ, with actual HTTP 206 Range support: canvas poses 1 → 22 → 46 → 22 → 1, actual pixel checks showed three distinct frames and exact reverse return.
- Portrait-sized browser, worker deliberately blocked: reported compatibility mode; same poses and matching reverse pixels.
- Reduced motion: static section held pose 1 even as the page scrolled.
- Six adapter unit tests passed: clamp/reverse, coalescing, sticky offset/resize, reduced motion, cleanup and bad input.
- Separate from POCO device testing and the production animation. No mobile device, Safari or Tilda release acceptance implied.
