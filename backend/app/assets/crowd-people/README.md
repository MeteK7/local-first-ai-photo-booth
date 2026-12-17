# Photographic crowd assets

`atlas.png` contains 24 fictional, fully clothed adults generated with the built-in ImageGen tool. The exact prompt and grid/camera specification are retained in `manifest.json`. The image has real alpha transparency; no customer images were used. Runtime processing protects heads, hands and shoes, recolours garment material while retaining texture, and places every figure independently on the same flat ground. No generated facial portrait is used beneath the figures.

The local human foreground model is U²-Net human segmentation by Xuebin Qin and contributors, under Apache-2.0 (see `../U2NET-LICENSE`). Source: https://github.com/xuebinqin/U-2-Net. The unchanged ONNX conversion is distributed by rembg at https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2net_human_seg.onnx. SHA-256: `01eb6a29a5c4d8edb30b56adad9bb3a2a0535338e480724a213e0acfd2d1c73c` (upstream rembg MD5: `c09ddc2e0104f800e3e1bb4652583d1f`). It is installed under `data/models/` using `scripts/setup_crowd_assets.py`, and is never downloaded during customer processing.

Paper: Qin et al., *U²-Net: Going Deeper with Nested U-Structure for Salient Object Detection*, Pattern Recognition 106 (2020), 107404. The implementation uses the project's existing OpenCV dependency; it does not install or run the rembg package.
