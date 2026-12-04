"""Smoke-check the committed model and compiler without retraining or editing them."""

import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

os.environ.setdefault("TF_CPP_MIN_LOG_LEVEL", "3")
os.environ.setdefault("TF_NUM_INTRAOP_THREADS", "1")
os.environ.setdefault("TF_NUM_INTEROP_THREADS", "1")
os.environ.setdefault("OMP_NUM_THREADS", "1")

import keras
import numpy as np
import tensorflow as tf
import llvmlite

root = Path(__file__).resolve().parent
# Reference outputs from Keras 3.14.0, the version recorded by the saved model.
for snapshot, expected in (
    ([0.0] * 8, 0.1601579785346985),
    ([0.5, 1.0, 0.1, 0.4, 0.0, 1.0, 0.3, 0.2], 0.25967416167259216),
):
    result = subprocess.run(
        [sys.executable, str(root / "PIM.py"), json.dumps([snapshot] * 10)],
        check=True,
        capture_output=True,
        text=True,
        timeout=30,
    )
    prediction = np.asarray(json.loads(result.stdout)["prediction"])
    assert prediction.shape == (1, 1), prediction.shape
    assert np.isfinite(prediction).all()
    assert ((prediction >= 0) & (prediction <= 1)).all()
    np.testing.assert_allclose(prediction, [[expected]], rtol=1e-5, atol=1e-6)

with tempfile.TemporaryDirectory() as directory:
    source = Path(directory) / "smoke.van"
    output = Path(directory) / "smoke.wasm"
    source.write_text("x = 2\nprint(x + 1)\n")
    subprocess.run(
        [sys.executable, str(root / "compiler.py"), str(source), str(output)],
        check=True,
        timeout=30,
    )
    assert output.read_bytes().startswith(b"\x00asm\x01\x00\x00\x00")

print(json.dumps({
    "status": "ok",
    "python": sys.version.split()[0],
    "tensorflow": tf.__version__,
    "keras": keras.__version__,
    "numpy": np.__version__,
    "llvmlite": llvmlite.__version__,
    "checks": ["PIM model predictions", "JovanLang WASM compilation"],
}))
