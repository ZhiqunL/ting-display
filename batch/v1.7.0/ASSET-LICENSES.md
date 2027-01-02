# Asset and dependency licenses

- `icon-192.svg`, `icon-512.svg`, `icon-maskable-192.svg`, and `icon-maskable-512.svg`: project-generated SVG artwork. The Traditional Chinese “聽” glyph outline was generated from Noto Serif CJK TC, licensed under SIL Open Font License 1.1. Only the outline is included; the font file is not redistributed. License: https://github.com/notofonts/noto-cjk/blob/main/Serif/LICENSE
- `tools/make-icons.py`: optional regeneration tool uses FontTools (`fontTools`), licensed under the MIT license. It is not a runtime dependency. Install it with `python -m pip install fonttools` and provide an OFL-compatible Noto Serif TC font path.

- v1.6.4 and v1.6.5 add no runtime or development dependencies.

## TinyASR third-party asset licenses

The TinyASR engine assets below are third-party components. Their notices and license terms do not change this application's own license or rights statement.

## TinyASR runtime, browser worker, and Chinese model

- Project: [dkaraush/tinyasr](https://github.com/dkaraush/tinyasr)
- Pinned revision: `c2e03f26442ab2e4b9e14c3919a85eede2f86d84`
- License: Apache License 2.0. Full text: [TINYASR-LICENSE.txt](./assets/tinyasr/TINYASR-LICENSE.txt)
- Runtime: `assets/tinyasr/tinyasr.wasm`, 885,977 bytes, SHA-256 `feaf674f85b66ff80243397f3c10f103d5eef92ffae277490601ea45af2eb0e7`.
- Model: `models/zh.tzf.gz` from the pinned revision, 37,248,441 bytes, SHA-256 `5c381dab6ed388ac485c957835e3fe0d67edaebf00c98163b0666dabab478eea`. Supports `zh-Hant` and `zh-Hans`.
- `tinyasr-worker.js` contains the upstream browser worker wrapper with a small readiness acknowledgement added for app integration.

## Silero VAD

- Project: [snakers4/silero-vad](https://github.com/snakers4/silero-vad)
- License: MIT. Full text: [SILERO-VAD-LICENSE.txt](./assets/tinyasr/SILERO-VAD-LICENSE.txt)
- Model: `silero_vad.onnx.gz` from the pinned TinyASR revision, 1,936,861 bytes, SHA-256 `4f4fd094f7d05a852d037c5c190c91fd2c0b87047f4f788da63ad7322e7fbc13`.

## Training data attribution

TinyASR states that its models were trained primarily on YODAS v3 (ESPnet). The dataset is licensed CC BY 3.0; the complete license is available offline in [CC-BY-3.0.html](./assets/tinyasr/CC-BY-3.0.html). The asset download is served by this app's deployment origin; that origin can observe the request IP address.
