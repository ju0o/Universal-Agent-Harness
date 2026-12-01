# Third-Party Notices

Harness Manager bundles or downloads the following third-party components. This
file ships inside the application package so the notices are available in the
distributed build.

## Local AI translation model (downloaded on install, not bundled)

- **Model:** `teamwon/opus-mt-en-ko-onnx` (ONNX INT8 export)
- **Base model:** `Helsinki-NLP/opus-mt-tc-big-en-ko` — University of Helsinki, Language Technology Research Group (OPUS-MT)
- **License:** Creative Commons Attribution 4.0 International (CC-BY-4.0) — https://creativecommons.org/licenses/by/4.0/
- **Sources:** https://huggingface.co/teamwon/opus-mt-en-ko-onnx , https://huggingface.co/Helsinki-NLP/opus-mt-tc-big-en-ko
- The installer writes a `NOTICE.md` next to the installed model data with the same attribution.

## Runtime libraries (bundled)

- **@huggingface/transformers** — Apache-2.0 — https://github.com/huggingface/transformers.js
- **onnxruntime-node / onnxruntime-common** — MIT — https://github.com/microsoft/onnxruntime
- **sharp** — Apache-2.0 — https://github.com/lovell/sharp
- **React / React DOM** — MIT — https://react.dev
- **Electron** — MIT — https://www.electronjs.org

Full license texts are provided by each package in `node_modules` and by the
upstream sources above. No code-signing or proprietary components are included.
