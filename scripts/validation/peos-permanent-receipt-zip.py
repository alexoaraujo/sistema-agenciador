#!/usr/bin/env python3
"""Extração limitada em memória; nunca extrair para o sistema de arquivos."""
import io
import stat
import sys
import zipfile

MAX_ARCHIVE = 65536
MAX_RECEIPT = 4096

def need(ok):
    if not ok:
        raise ValueError("ZIP_REJECTED")

def extract(data):
    need(0 < len(data) <= MAX_ARCHIVE and data.startswith(b"PK\x03\x04"))
    with zipfile.ZipFile(io.BytesIO(data), "r") as archive:
        files = archive.infolist()
        need(len(files) == 1 and not archive.comment)
        entry = files[0]
        mode = (entry.external_attr >> 16) & 0xFFFF
        need(entry.filename == entry.orig_filename == "receipt.json"
             and not entry.is_dir() and entry.header_offset == 0
             and stat.S_IFMT(mode) in (0, stat.S_IFREG)
             and not entry.flag_bits & 1
             and entry.compress_type in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED)
             and 0 < entry.file_size <= MAX_RECEIPT
             and 0 < entry.compress_size <= MAX_ARCHIVE)
        with archive.open(entry, "r") as stream:
            result = stream.read(MAX_RECEIPT + 1)
            need(len(result) == entry.file_size and stream.read(1) == b"")
        return result

if __name__ == "__main__":
    try:
        need(len(sys.argv) == 1)
        sys.stdout.buffer.write(extract(sys.stdin.buffer.read(MAX_ARCHIVE + 1)))
    except Exception:
        print("HOLD_PROBE_RECEIPT_ZIP", file=sys.stderr)
        sys.exit(1)
