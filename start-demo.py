from argparse import ArgumentParser
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import webbrowser

def main():
    parser = ArgumentParser(description="Start the ScrollRill demo on this computer.")
    parser.add_argument("--port", type=int, default=0)
    parser.add_argument("--no-browser", action="store_true")
    args = parser.parse_args()
    sdk = Path(__file__).resolve().parent / "sdk"
    if not (sdk / "scroll-lab.html").is_file():
        parser.error("Extract the entire repository before starting the demo.")
    handler = partial(SimpleHTTPRequestHandler, directory=str(sdk))
    with ThreadingHTTPServer(("127.0.0.1", args.port), handler) as server:
        url = f"http://127.0.0.1:{server.server_port}/scroll-lab.html"
        print(f"ScrollRill: {url}\nKeep this window open while trying the demo.", flush=True)
        if not args.no_browser:
            webbrowser.open(url)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass

if __name__ == "__main__":
    main()
