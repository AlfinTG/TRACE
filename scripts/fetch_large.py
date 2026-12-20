#!/usr/bin/env python3
"""Download large compressed source files from paste.rs and decode them."""
import base64, gzip, urllib.request, os

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FILES = {
    "web/src/i18n.tsx": "https://paste.rs/b3jhQ",
    "web/src/styles.css": "https://paste.rs/xH9BM",
}

for path, url in FILES.items():
    full = os.path.join(BASE, path)
    print(f"Fetching {path} from {url}...")
    with urllib.request.urlopen(url) as r:
        b64 = r.read().decode().strip()
    raw = base64.b64decode(b64)
    data = gzip.decompress(raw)
    with open(full, "wb") as f:
        f.write(data)
    print(f"  wrote {len(data)} bytes to {full}")
print("Done.")
