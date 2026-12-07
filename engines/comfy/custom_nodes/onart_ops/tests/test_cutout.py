import os
import subprocess
import sys
import types
from pathlib import Path

import numpy as np
import pytest
from cutout import (
    CheckpointNotFoundError,
    checkpoint_name,
    config_home,
    find_checkpoint,
    rgba_outputs,
    stub_downloaders,
    to_uint8_rgb,
)

PACK_DIR = Path(__file__).resolve().parents[1]


def test_checkpoint_names_follow_the_package() -> None:
    assert checkpoint_name("base") == "ckpt_base.pth"
    assert checkpoint_name("fast") == "ckpt_fast.pth"
    assert checkpoint_name("base-nightly") == "ckpt_base_nightly.pth"
    with pytest.raises(ValueError):
        checkpoint_name("huge")


def test_checkpoint_is_found_in_the_first_model_root_that_has_it(tmp_path: Path) -> None:
    first, second = tmp_path / "a", tmp_path / "b"
    for folder in (first, second):
        folder.mkdir()
    (second / "ckpt_base.pth").write_bytes(b"x")
    assert find_checkpoint("base", [first, second]) == second / "ckpt_base.pth"


def test_home_folder_checkpoint_is_not_found(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    home = tmp_path / "home"
    (home / ".transparent-background").mkdir(parents=True)
    (home / ".transparent-background" / "ckpt_base.pth").write_bytes(b"y")
    monkeypatch.setenv("USERPROFILE", str(home))
    monkeypatch.setenv("HOME", str(home))
    with pytest.raises(CheckpointNotFoundError):
        find_checkpoint("base", [tmp_path / "models"])


def test_missing_checkpoint_names_every_folder(tmp_path: Path) -> None:
    with pytest.raises(CheckpointNotFoundError) as error:
        find_checkpoint("base", [tmp_path / "models"])
    message = str(error.value)
    assert "ckpt_base.pth" in message and "models" in message
    assert "never downloads" in message


def test_config_home_prefers_the_launcher_and_refuses_the_system_drive() -> None:
    assert config_home("E:\\engine\\cache", "F:\\user") == "E:\\engine\\cache"
    assert config_home(None, "F:\\user") == "F:\\user"
    assert config_home("", "F:\\user") == "F:\\user"
    with pytest.raises(RuntimeError):
        config_home("c:\\Users\\someone", "F:\\user")
    with pytest.raises(RuntimeError):
        config_home(None, "D:\\x", system_drive="D:")


def test_uint8_conversion_truncates_like_to_pil_image() -> None:
    image = np.array([[[0.0, 0.5, 1.0, 0.7], [1.2, -0.1, 0.999, 0.0]]], dtype=np.float32)
    assert to_uint8_rgb(image).tolist() == [[[0, 127, 255], [255, 0, 254]]]


def test_mask_is_the_alpha_channel() -> None:
    rgba = np.zeros((2, 3, 4), dtype=np.uint8)
    rgba[..., 3] = [[0, 128, 255], [255, 64, 0]]
    image, mask = rgba_outputs(rgba)
    assert image.dtype == np.float32 and image.shape == (2, 3, 4)
    assert mask.shape == (2, 3) and np.allclose(mask, rgba[..., 3] / 255.0)
    assert mask[0, 2] == 1.0 and mask[0, 0] == 0.0


def test_download_stubs_refuse_and_leave_real_modules_alone() -> None:
    real = types.ModuleType("wget")
    table: dict[str, types.ModuleType] = {"wget": real}
    stub_downloaders(table)
    assert table["wget"] is real
    with pytest.raises(RuntimeError, match="never downloads"):
        table["gdown"].download("https://drive.google.com/x", "out.pth")


IMPORT_PACKAGE = """
import sys
sys.path.insert(0, sys.argv[1])
from cutout import stub_downloaders
stub_downloaders()
import transparent_background
print(type(sys.modules["gdown"].download).__name__, sys.modules["gdown"].__doc__)
"""


def import_in_fake_home(home: Path) -> str:
    """Imports transparent-background in a child whose user profile is ``home``."""
    env = dict(os.environ)
    env.update(USERPROFILE=str(home), HOME=str(home), HF_HOME=str(home.parent / "hf"))
    env.update(NO_ALBUMENTATIONS_UPDATE="1", HF_HUB_OFFLINE="1")
    for name in ("XDG_CACHE_HOME", "TORCH_HOME"):
        env.pop(name, None)
    args = [sys.executable, "-I", "-c", IMPORT_PACKAGE, str(PACK_DIR)]
    done = subprocess.run(args, env=env, capture_output=True, text=True, timeout=300)
    assert done.returncode == 0, done.stderr[-2000:]
    return done.stdout


def test_importing_transparent_background_writes_nothing_in_the_user_profile(
    tmp_path: Path,
) -> None:
    pytest.importorskip("transparent_background")
    home = tmp_path / "home"
    home.mkdir()
    out = import_in_fake_home(home)
    assert "Onart stand-in" in out
    assert list(home.rglob("*")) == []  # no .cache\gdown, nothing else either

