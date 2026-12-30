# Asset and dependency licenses

- `icon-192.svg`, `icon-512.svg`, `icon-maskable-192.svg`, and `icon-maskable-512.svg`: project-generated SVG artwork. The Traditional Chinese “聽” glyph outline was generated from Noto Serif CJK TC, licensed under SIL Open Font License 1.1. Only the outline is included; the font file is not redistributed. License: https://github.com/notofonts/noto-cjk/blob/main/Serif/LICENSE
- `tools/make-icons.py`: optional regeneration tool uses FontTools (`fontTools`), licensed under the MIT license. It is not a runtime dependency. Install it with `python -m pip install fonttools` and provide an OFL-compatible Noto Serif TC font path.

- v1.6.4 and v1.6.5 add no runtime or development dependencies.
