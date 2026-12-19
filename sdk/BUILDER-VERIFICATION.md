# Custom frame builder verification
On December 18, 2026, the stack built a static page from the neutral 16-frame PNG sequence, both with an encoded HQ AVC track and without HQ. In Windows Chrome 158.0.8127.108, the generated files were reconstructed in a new folder with their SHA-256 values checked before serving.
- HQ over HTTP 206, deliberate HQ worker failure, and PNG-only each displayed 1 → 22 → 46 → 22 → 1. Three distinct canvas pixel signatures and exact reverse return in every mode.
- Reduced-motion case kept the first frame across scrolling and used a non-sticky section.
- No page errors or outside requests in the test browser. Seven builder tests and six scroll adapter tests passed.
- No physical device, production site, or Tilda changes or acceptance.
