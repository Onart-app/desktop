"""Engine launcher: run ComfyUI headless for the studio.

The supervisor starts it with the engine venv's python and a piped, held-open stdin:
    <home>\\.venv\\Scripts\\python.exe engines\\comfy\\launch.py --comfy-dir <home>\\ComfyUI
        --data-dir <data> --model-paths <home>\\extra_model_paths.yaml [--port 9241]
        [--allow-system-drive] [-- <flags>]
It exits as soon as stdin closes, prints one JSON line with the real interpreter PID (the
venv python.exe is only a launcher process), then runs ComfyUI's main.py in this process.
Caches go to <home>\\hf and <home>\\cache (home = the parent of --comfy-dir), engine files to
<data>\\engine\\{input,output,user,tmp,web}; downloads and telemetry are off. Flags after
``--`` go to ComfyUI, except those that would override the managed ones (MANAGED_FLAGS).

Exit codes: 2 refused (bad arguments, reserved port, the system drive unless --allow-system-drive,
a managed flag, missing files);
15 stdin closed (Windows: TerminateProcess); 0 stdin closed (POSIX); else ComfyUI's own.
"""

import argparse
import json
import os
import re
import runpy
import signal
import sys
import tempfile
import threading
from collections.abc import Mapping
from pathlib import Path

RESERVED_PORTS = range(9223, 9233)  # Figma plugin scan
SYSTEM_DRIVE = os.environ.get("SystemDrive", "C:").upper()
EXIT_REFUSED = 2
# The secret the studio made for this start; the pack's guard.py (onart_ops) takes it out of
# the environment and refuses every request without it.
SECRET_ENV = "ONART_ENGINE_SECRET"
MIN_SECRET_LENGTH = 32
# SetErrorMode's flag that keeps Windows Error Reporting away from a crash.
SEM_NOGPFAULTERRORBOX = 0x0002
# The only custom nodes that load: ours and the GGUF loaders pack (ComfyUI skips an absent one).
WHITELISTED_NODES = ("onart_ops", "ComfyUI-GGUF")
# ComfyUI flags launch.py sets or forbids; passthrough may not override them.
MANAGED_FLAGS = (
    "--listen",
    "--port",
    "--base-directory",
    "--extra-model-paths-config",
    "--front-end-root",
    "--front-end-version",
    "--enable-cors-header",
    "--whitelist-custom-nodes",
    "--disable-all-custom-nodes",
    "--windows-standalone-build",
    "--enable-assets",
    "--enable-agent",  # newer engines: mounts /api/agent
)
MANAGED_PATTERN = re.compile(r"--(?:[a-z0-9-]+-directory|enable-manager[a-z0-9-]*)")


def parse_args(argv: list[str]) -> tuple[argparse.Namespace, list[str]]:
    cut = argv.index("--") if "--" in argv else len(argv)
    parser = argparse.ArgumentParser(description="Run the studio's ComfyUI engine.")
    parser.add_argument("--comfy-dir", type=Path, required=True, help="<home>/ComfyUI checkout")
    parser.add_argument("--data-dir", type=Path, required=True, help="studio data dir")
    parser.add_argument("--model-paths", type=Path, required=True, help="extra_model_paths.yaml")
    parser.add_argument("--port", type=int, default=9241)
    parser.add_argument(
        "--allow-system-drive",
        action="store_true",
        help="installed app: the engine's folders may lie on the system drive",
    )
    args = parser.parse_args(argv[:cut])
    for name in ("comfy_dir", "data_dir", "model_paths"):
        setattr(args, name, getattr(args, name).resolve())
    return args, argv[cut + 1 :]


def managed_flag(arg: str) -> str | None:
    """The managed flag a passthrough argument would set, or None when it is free to pass.

    Catches ``--flag=value`` and argparse abbreviations (a prefix of a managed flag), since
    ComfyUI's parser accepts both.
    """
    if not arg.startswith("--") or arg == "--":
        return None
    name = arg.split("=", 1)[0].lower()
    if MANAGED_PATTERN.fullmatch(name):
        return name
    if len(name) > 2:
        for flag in MANAGED_FLAGS:
            if flag.startswith(name):
                return flag
    return None


def suppress_crash_reports() -> None:
    """Keeps Windows Error Reporting away from this process: a crash leaves no dump of its memory.

    The engine holds a session's pictures and prompts in memory; WER would copy that memory
    into the user's CrashDumps folder and its report queue, both on C:. The studio's server (Node)
    already starts every child with the flag, and this makes the engine independent of who started
    it. It covers an access violation as well as ``abort()``. Set before ComfyUI loads its
    libraries; any child inherits it. A no-op off Windows.
    """
    if sys.platform != "win32":
        return
    import ctypes

    kernel32 = ctypes.windll.kernel32
    kernel32.SetErrorMode(kernel32.GetErrorMode() | SEM_NOGPFAULTERRORBOX)


def detach_stdin() -> int:
    """Moves the stdin pipe to a private descriptor and puts NUL on fd 0 and the std handle.

    On Windows a pending synchronous read blocks every other call on the same pipe, also
    GetFileType: a native library whose C runtime probes the std handles while it loads
    (numpy's, under torch) would hang the import forever. Only the watchdog reads the pipe.
    """
    private = os.dup(0)
    null = os.open(os.devnull, os.O_RDONLY)
    os.dup2(null, 0)
    os.close(null)
    if sys.platform == "win32":
        import ctypes
        import msvcrt

        std_input_handle = -10
        ctypes.windll.kernel32.SetStdHandle(std_input_handle, msvcrt.get_osfhandle(0))
    return private


def watch_stdin(fd: int) -> None:
    """Hard-exit once the parent closes stdin, so a dead server leaves no engine.

    On Windows os.kill maps to TerminateProcess (exit code 15): no atexit handlers and no
    DLL detach, where CUDA and other native libraries can deadlock. os._exit is the POSIX
    fallback (and the safety net if the kill returns).
    """
    try:
        while os.read(fd, 65536):
            pass
    except OSError:
        pass
    if sys.platform == "win32":
        os.kill(os.getpid(), signal.SIGTERM)
    os._exit(0)


def problem(args: argparse.Namespace, home: Path, engine: Path, extra: list[str]) -> str | None:
    if args.port in RESERVED_PORTS:
        return f"port {args.port} is in the reserved range 9223-9232"
    for path in (home, engine):
        if not args.allow_system_drive and path.drive.upper() == SYSTEM_DRIVE:
            return f"{path} is on {SYSTEM_DRIVE}; nothing of ours goes there"
    for arg in extra:
        if flag := managed_flag(arg):
            return f"{arg} after -- would override {flag}, which launch.py manages"
    missing = [p for p in (args.comfy_dir / "main.py", args.model_paths) if not p.is_file()]
    return f"{missing[0]} not found; install the engine from the studio" if missing else None


def secret_problem(environ: Mapping[str, str]) -> str | None:
    """Why the engine may not start: it would answer anyone on the port. Never shows the value."""
    if len(environ.get(SECRET_ENV, "")) >= MIN_SECRET_LENGTH:
        return None
    return (
        f"{SECRET_ENV} is missing or shorter than {MIN_SECRET_LENGTH} characters; "
        "the studio sets it at every start"
    )


def engine_env(home: Path, engine: Path) -> dict[str, str]:
    cache, tmp = home / "cache", str(engine / "tmp")
    return {
        "TEMP": tmp,
        "TMP": tmp,
        "TMPDIR": tmp,
        "HF_HOME": str(home / "hf"),
        "HF_HUB_OFFLINE": "1",
        "TRANSFORMERS_OFFLINE": "1",
        "HF_HUB_DISABLE_TELEMETRY": "1",
        "DO_NOT_TRACK": "1",
        # newer engines log product tips; an env var, where a flag would kill an older engine
        "COMFYUI_DISABLE_PRODUCT_TIPS": "1",
        "NO_ALBUMENTATIONS_UPDATE": "1",
        "XDG_CACHE_HOME": str(cache),
        "TORCH_HOME": str(cache / "torch"),
        "CUDA_CACHE_PATH": str(cache / "nv"),
        "NUMBA_CACHE_DIR": str(cache / "numba"),
        "TRANSPARENT_BACKGROUND_FILE_PATH": str(cache),
    }


def comfy_argv(args: argparse.Namespace, engine: Path, extra: list[str]) -> list[str]:
    return [
        str(args.comfy_dir / "main.py"),
        *("--listen", "127.0.0.1", "--port", str(args.port)),
        *("--extra-model-paths-config", str(args.model_paths)),
        *("--input-directory", str(engine / "input"), "--output-directory", str(engine / "output")),
        *("--temp-directory", str(engine / "tmp"), "--user-directory", str(engine / "user")),
        *("--front-end-root", str(engine / "web")),  # empty: no frontend package, no download
        "--disable-auto-launch",
        *("--disable-all-custom-nodes", "--whitelist-custom-nodes", *WHITELISTED_NODES),
        "--offline",  # no partner (paid API) nodes, frontend without internet
        *extra,
    ]


def main() -> None:
    args, extra = parse_args(sys.argv[1:])
    home, engine = args.comfy_dir.parent, args.data_dir / "engine"
    if reason := problem(args, home, engine, extra) or secret_problem(os.environ):
        print(f"launch.py: {reason}", file=sys.stderr)
        sys.exit(EXIT_REFUSED)
    suppress_crash_reports()
    watchdog = threading.Thread(target=watch_stdin, args=(detach_stdin(),), daemon=True)
    watchdog.start()
    for folder in ("input", "output", "user", "tmp", "web"):
        (engine / folder).mkdir(parents=True, exist_ok=True)
    os.environ.update(engine_env(home, engine))
    tempfile.tempdir = str(engine / "tmp")
    version_file = (args.comfy_dir / "comfyui_version.py").read_text(encoding="utf-8")
    version = re.search(r'__version__ = "(.+)"', version_file)
    report = {"event": "launch", "pid": os.getpid(), "ppid": os.getppid(), "port": args.port}
    report["comfyui"] = version.group(1) if version else "unknown"
    report["python"] = sys.version.split()[0]
    print(json.dumps(report), flush=True)
    sys.argv = comfy_argv(args, engine, extra)
    sys.path[0] = str(args.comfy_dir)
    os.chdir(args.comfy_dir)
    runpy.run_path(sys.argv[0], run_name="__main__")


if __name__ == "__main__":
    main()
