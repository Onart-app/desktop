import argparse
import ctypes
import sys
from pathlib import Path

import pytest
from guard import MIN_SECRET_LENGTH, SECRET_ENV

from launch import (
    MANAGED_FLAGS,
    SEM_NOGPFAULTERRORBOX,
    SYSTEM_DRIVE,
    comfy_argv,
    engine_env,
    managed_flag,
    parse_args,
    problem,
    secret_problem,
    suppress_crash_reports,
)

PASSTHROUGH_REFUSED = [
    "--listen",
    "--listen=0.0.0.0",
    "--port=8188",
    "--input-directory",
    "--output-directory=F:\\out",
    "--temp-directory",
    "--user-directory",
    "--base-directory",
    "--extra-model-paths-config",
    "--front-end-root",
    "--front-end-version",
    "--enable-manager",
    "--enable-manager-legacy-ui",
    "--enable-cors-header",
    "--whitelist-custom-nodes",
    "--disable-all-custom-nodes",
    "--windows-standalone-build",
    "--enable-assets",
    "--enable-agent",
    "--list",  # argparse abbreviation of --listen
    "--extra-model",  # abbreviation of --extra-model-paths-config
]
PASSTHROUGH_FREE = ["--cpu", "--lowvram", "--preview-method", "auto", "--verbose", "DEBUG", "-"]


@pytest.mark.parametrize("arg", PASSTHROUGH_REFUSED)
def test_passthrough_may_not_override_managed_flags(arg: str) -> None:
    assert managed_flag(arg) is not None


@pytest.mark.parametrize("arg", PASSTHROUGH_FREE)
def test_other_passthrough_flags_pass(arg: str) -> None:
    assert managed_flag(arg) is None


def test_every_managed_flag_is_refused() -> None:
    assert all(managed_flag(flag) == flag for flag in MANAGED_FLAGS)


def args_for(tmp_path: Path, *extra: str) -> tuple[argparse.Namespace, list[str]]:
    comfy = tmp_path / "ComfyUI"
    comfy.mkdir()
    (comfy / "main.py").write_text("")
    paths = tmp_path / "extra_model_paths.yaml"
    paths.write_text("")
    base = ["--comfy-dir", str(comfy), "--data-dir", str(tmp_path / "data")]
    return parse_args([*base, "--model-paths", str(paths), *extra])


def test_problem_names_a_managed_flag_after_the_separator(tmp_path: Path) -> None:
    args, extra = args_for(tmp_path, "--", "--cpu", "--port", "8188")
    engine = tmp_path / "data" / "engine"
    reason = problem(args, tmp_path, engine, extra)
    assert reason is not None and "--port" in reason and "manages" in reason


def test_problem_accepts_free_passthrough_and_refuses_reserved_ports(tmp_path: Path) -> None:
    args, extra = args_for(tmp_path, "--", "--cpu")
    engine = tmp_path / "data" / "engine"
    assert extra == ["--cpu"]
    assert problem(args, tmp_path, engine, extra) is None
    args.port = 9223
    assert "reserved" in (problem(args, tmp_path, engine, extra) or "")


def test_the_system_drive_is_refused_unless_the_installed_app_allows_it(tmp_path: Path) -> None:
    on_system_drive = Path(SYSTEM_DRIVE + "\\onart-test-home")
    engine = tmp_path / "data" / "engine"
    args, extra = args_for(tmp_path)
    assert args.allow_system_drive is False
    assert "nothing of ours goes there" in (problem(args, on_system_drive, engine, extra) or "")

    (tmp_path / "app").mkdir()
    allowed, extra = args_for(tmp_path / "app", "--allow-system-drive")
    assert allowed.allow_system_drive is True
    assert problem(allowed, on_system_drive, engine, extra) is None


def test_managed_flags_come_first_and_passthrough_last(tmp_path: Path) -> None:
    args, extra = args_for(tmp_path, "--port", "9241", "--", "--cpu")
    argv = comfy_argv(args, tmp_path / "engine", extra)
    assert argv[-1] == "--cpu"
    assert argv[argv.index("--port") + 1] == "9241"
    at = argv.index("--whitelist-custom-nodes")
    assert argv[at + 1 : at + 3] == ["onart_ops", "ComfyUI-GGUF"]


def test_engine_env_keeps_temp_and_downloads_in_the_engine(tmp_path: Path) -> None:
    env = engine_env(tmp_path / "home", tmp_path / "engine")
    tmp = str(tmp_path / "engine" / "tmp")
    assert env["TEMP"] == env["TMP"] == env["TMPDIR"] == tmp
    assert env["NO_ALBUMENTATIONS_UPDATE"] == "1" and env["HF_HUB_OFFLINE"] == "1"


def test_the_engine_starts_only_with_the_secret_the_guard_wants_and_never_shows_it() -> None:
    short = "s" * (MIN_SECRET_LENGTH - 1)
    assert secret_problem({}) is not None
    refused = secret_problem({SECRET_ENV: short})
    assert refused is not None and short not in refused
    assert secret_problem({SECRET_ENV: "s" * MIN_SECRET_LENGTH}) is None


@pytest.mark.skipif(sys.platform != "win32", reason="Windows Error Reporting")
def test_the_engine_keeps_windows_error_reporting_away_from_itself() -> None:
    kernel32 = ctypes.windll.kernel32
    before = kernel32.GetErrorMode()
    try:
        kernel32.SetErrorMode(0)
        suppress_crash_reports()
        assert kernel32.GetErrorMode() & SEM_NOGPFAULTERRORBOX
    finally:
        kernel32.SetErrorMode(before)
