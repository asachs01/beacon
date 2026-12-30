#!/usr/bin/env python3
"""Serve the E2E ICS fixture over HTTPS for the Android emulator (10.0.2.2)."""

from __future__ import annotations

import argparse
import http.server
import ssl
from pathlib import Path


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--dir", required=True)
    parser.add_argument("--cert", required=True)
    parser.add_argument("--key", required=True)
    parser.add_argument("--port", type=int, default=8443)
    args = parser.parse_args()

    root = Path(args.dir).resolve()
    handler = http.server.SimpleHTTPRequestHandler
    # Bind to the fixture directory.
    class RootHandler(handler):
        def __init__(self, *a, **kw):
            super().__init__(*a, directory=str(root), **kw)

        def log_message(self, fmt: str, *log_args) -> None:
            print(f"[ics-https] {fmt % log_args}", flush=True)

    server = http.server.HTTPServer(("0.0.0.0", args.port), RootHandler)
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    context.load_cert_chain(certfile=args.cert, keyfile=args.key)
    server.socket = context.wrap_socket(server.socket, server_side=True)
    print(f"[ics-https] serving {root} on https://0.0.0.0:{args.port}", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
