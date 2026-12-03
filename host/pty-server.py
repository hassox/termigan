#!/usr/bin/env python3
import argparse
import asyncio
import base64
import fcntl
import hashlib
import json
import mimetypes
import os
import pty
import signal
import struct
import termios
from pathlib import Path
from urllib.parse import parse_qs, urlparse

WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"


def set_pty_size(fd: int, cols: int, rows: int) -> None:
    cols = max(1, min(500, int(cols)))
    rows = max(2, min(200, int(rows)))
    winsize = struct.pack("HHHH", rows, cols, 0, 0)
    fcntl.ioctl(fd, termios.TIOCSWINSZ, winsize)


def encode_ws_frame(opcode: int, payload: bytes) -> bytes:
    length = len(payload)
    first = 0x80 | (opcode & 0x0F)
    if length < 126:
        header = struct.pack("!BB", first, length)
    elif length < 65536:
        header = struct.pack("!BBH", first, 126, length)
    else:
        header = struct.pack("!BBQ", first, 127, length)
    return header + payload


async def read_ws_frame(reader: asyncio.StreamReader):
    head = await reader.readexactly(2)
    b1, b2 = head[0], head[1]
    opcode = b1 & 0x0F
    masked = (b2 & 0x80) != 0
    length = b2 & 0x7F
    if length == 126:
        length = struct.unpack("!H", await reader.readexactly(2))[0]
    elif length == 127:
        length = struct.unpack("!Q", await reader.readexactly(8))[0]
    mask = await reader.readexactly(4) if masked else b""
    raw = await reader.readexactly(length) if length > 0 else b""
    if masked and length > 0:
        payload = bytes(raw[i] ^ mask[i & 3] for i in range(length))
    else:
        payload = raw
    return opcode, payload


def spawn_pty_shell(shell_cmd: str, cols: int, rows: int):
    pid, master_fd = pty.fork()
    if pid == 0:
        os.environ["TERM"] = "xterm-256color"
        os.environ["COLORTERM"] = "truecolor"
        os.environ["PS1"] = "termigan$ "
        os.execv(shell_cmd, [shell_cmd, "--norc", "--noprofile"] if shell_cmd.endswith("bash") else [shell_cmd])
    set_pty_size(master_fd, cols, rows)
    flags = fcntl.fcntl(master_fd, fcntl.F_GETFL)
    fcntl.fcntl(master_fd, fcntl.F_SETFL, flags | os.O_NONBLOCK)
    return pid, master_fd


async def handle_ws(reader: asyncio.StreamReader, writer: asyncio.StreamWriter, query: dict, default_shell: str):
    cols = int(query.get("cols", ["80"])[0])
    rows = int(query.get("rows", ["24"])[0])
    pid, master_fd = spawn_pty_shell(default_shell, cols, rows)
    loop = asyncio.get_running_loop()
    closed = asyncio.Event()

    writer.write(encode_ws_frame(0x1, json.dumps({"type": "size", "cols": cols, "rows": rows}).encode()))
    await writer.drain()

    def on_pty_readable():
        try:
            data = os.read(master_fd, 16384)
            if not data:
                closed.set()
                return
            writer.write(encode_ws_frame(0x2, data))
        except BlockingIOError:
            return
        except OSError:
            closed.set()

    loop.add_reader(master_fd, on_pty_readable)

    try:
        while not closed.is_set():
            read_task = asyncio.create_task(read_ws_frame(reader))
            close_task = asyncio.create_task(closed.wait())
            done, pending = await asyncio.wait(
                {read_task, close_task},
                return_when=asyncio.FIRST_COMPLETED,
            )
            for p in pending:
                p.cancel()
            if close_task in done:
                break
            opcode, payload = read_task.result()
            if opcode == 0x8:
                break
            if opcode == 0x9:
                writer.write(encode_ws_frame(0xA, payload))
                await writer.drain()
            elif opcode == 0x2:
                os.write(master_fd, payload)
            elif opcode == 0x1:
                try:
                    msg = json.loads(payload.decode("utf-8"))
                except Exception:
                    continue
                if msg.get("type") == "resize":
                    new_cols = int(msg.get("cols", cols))
                    new_rows = int(msg.get("rows", rows))
                    set_pty_size(master_fd, new_cols, new_rows)
                    writer.write(encode_ws_frame(0x1, json.dumps({"type": "size", "cols": new_cols, "rows": new_rows}).encode()))
                    await writer.drain()
    except (asyncio.IncompleteReadError, ConnectionError, OSError):
        pass
    finally:
        loop.remove_reader(master_fd)
        try:
            os.close(master_fd)
        except OSError:
            pass
        try:
            os.kill(pid, signal.SIGHUP)
        except OSError:
            pass
        try:
            os.waitpid(pid, os.WNOHANG)
        except ChildProcessError:
            pass
        try:
            writer.close()
            await writer.wait_closed()
        except Exception:
            pass


async def handle_client(reader: asyncio.StreamReader, writer: asyncio.StreamWriter, root_dir: Path, default_shell: str):
    try:
        raw_head = await reader.readuntil(b"\r\n\r\n")
    except Exception:
        writer.close()
        return

    lines = raw_head.decode("iso-8859-1").split("\r\n")
    if not lines:
        writer.close()
        return
    parts = lines[0].split(" ")
    if len(parts) < 2:
        writer.close()
        return

    target = urlparse(parts[1])
    headers = {}
    for line in lines[1:]:
        if ":" in line:
            k, v = line.split(":", 1)
            headers[k.strip().lower()] = v.strip()

    if target.path == "/ws/pty" and headers.get("upgrade", "").lower() == "websocket":
        origin = headers.get("origin", "")
        if origin:
            origin_host = (urlparse(origin).hostname or "").lower()
            host_header = (urlparse(f"http://{headers.get('host', '')}").hostname or "").lower()
            allowed_hosts = {"127.0.0.1", "localhost", "::1"}
            if host_header:
                allowed_hosts.add(host_header)
            if origin_host not in allowed_hosts:
                body = b"Forbidden"
                writer.write(
                    b"HTTP/1.1 403 Forbidden\r\nContent-Type: text/plain\r\n"
                    + f"Content-Length: {len(body)}\r\nConnection: close\r\n\r\n".encode()
                    + body
                )
                await writer.drain()
                writer.close()
                return
        ws_key = headers.get("sec-websocket-key", "")
        accept = base64.b64encode(hashlib.sha1((ws_key + WS_GUID).encode()).digest()).decode()
        resp = (
            "HTTP/1.1 101 Switching Protocols\r\n"
            "Upgrade: websocket\r\n"
            "Connection: Upgrade\r\n"
            f"Sec-WebSocket-Accept: {accept}\r\n\r\n"
        )
        writer.write(resp.encode("iso-8859-1"))
        await writer.drain()
        await handle_ws(reader, writer, parse_qs(target.query), default_shell)
        return

    rel = "host/index.html" if target.path in ("", "/") else target.path.lstrip("/")
    resolved_root = root_dir.resolve()
    file_path = (resolved_root / rel).resolve()
    if not file_path.is_relative_to(resolved_root) or not file_path.is_file():
        body = b"Not Found"
        writer.write(
            b"HTTP/1.1 404 Not Found\r\nContent-Type: text/plain\r\n"
            + f"Content-Length: {len(body)}\r\nConnection: close\r\n\r\n".encode()
            + body
        )
        await writer.drain()
        writer.close()
        return

    mime, _ = mimetypes.guess_type(str(file_path))
    if file_path.suffix == ".wasm":
        mime = "application/wasm"
    elif file_path.suffix == ".svg":
        mime = "image/svg+xml"
    elif file_path.suffix in (".js", ".mjs"):
        mime = "application/javascript; charset=utf-8"
    elif mime is None:
        mime = "application/octet-stream"

    body = file_path.read_bytes()
    writer.write(
        f"HTTP/1.1 200 OK\r\nContent-Type: {mime}\r\nCache-Control: no-store\r\nContent-Length: {len(body)}\r\nConnection: close\r\n\r\n".encode()
        + body
    )
    await writer.drain()
    writer.close()


async def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8080)
    parser.add_argument("--root", default=".")
    parser.add_argument("--shell", default="/usr/bin/bash")
    args = parser.parse_args()

    root_dir = Path(args.root).resolve()
    server = await asyncio.start_server(
        lambda r, w: handle_client(r, w, root_dir, args.shell),
        args.host,
        args.port,
    )
    sock = server.sockets[0]
    port = sock.getsockname()[1]
    print(f"LISTENING {args.host}:{port}", flush=True)
    async with server:
        await server.serve_forever()


if __name__ == "__main__":
    asyncio.run(main())
