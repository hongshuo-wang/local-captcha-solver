# CAPTCHA CTC model notice

## Bundled model

The project trained `phase1b-mixed-continuation` and exported it to ONNX for
static images of digits, English letters, alphanumeric strings and one-step
integer arithmetic. The model files are in `public/models/` in the source tree
and `models/` in each browser package.

| File | Bytes | SHA-256 |
| --- | ---: | --- |
| `captcha-ctc.onnx` | 2,247,919 | `b9dff3c3e3d108fa621b4b6480b07f4b59e03268ef4190d7a47b1b0e7b5bd54b` |
| `captcha-ctc.json` | 768 | `efebc4c5e6a9de3d3cdf0a58d482a869f801352dd2ab8da73dc6f2baa8f29a5a` |

The starting point was the [PP-OCRv6 tiny recognition checkpoint](https://paddle-model-ecology.bj.bcebos.com/paddlex/official_pretrained_model/PP-OCRv6_tiny_rec_pretrained.pdparams)
from [PaddleOCR v3.7.0](https://github.com/PaddlePaddle/PaddleOCR/tree/b03f46425e8ff4442b268ce449e3eef758146cd4)
([Apache License 2.0](PaddleOCR-LICENSE.txt)). The upstream checkpoint is
71,528,759 bytes, SHA-256 `960cb4aa5276e3ac235b7f671fb8c9a7c1c1423617da0f96da66a33d0ed53f84`.

## Training data and attribution

The project combined synthetic examples with the four Kaggle datasets below.
Each dataset formed one training-only group. The checksums identify the original
ZIP archives, before filtering or sampling. Licenses are those listed by the publishers.

- **atalaydenknalbant**, [MathCaptcha10k v6](https://www.kaggle.com/datasets/atalaydenknalbant/mathcaptcha10k) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
  Addition and subtraction from one CaptchaMvc.Mvc5 generator family.
  SHA-256: `fa20dd01ffc6ab29e7e033732891580cf6a8070c96dbccea2c5660031ecedc35`.
- **parsasam**, [CAPTCHA Dataset v1](https://www.kaggle.com/datasets/parsasam/captcha-dataset) · [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/).
  Five-character alphanumeric strings from a single Gregwar/PHP generator family.
  SHA-256: `457fa927cede0aca83170f9178e784eee0262f48fed4ce8e857836d0d5326756`.
- **huthayfahodeb**, [Captcha Dataset v2](https://www.kaggle.com/datasets/huthayfahodeb/captcha-dataset) · [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/).
  Six-digit strings. The project grouped all upstream splits together for training.
  SHA-256: `39a611c62722e22fe8819d5b00028019fdb62195cf3dd6bcd1b5f4b3cbaa907c`.
- **daniilnxy**, [Math problem CAPTCHA images v1](https://www.kaggle.com/datasets/daniilnxy/math-problem-captcha-images) · [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0).
  Addition and subtraction, excluding negative results. Kaggle lists the license;
  the archive has no separate license file.
  SHA-256: `192fe17f39ffe3f9876b18fda11b0d3e4102ed7ded6f37c29df7c24f0a5dca32`.

The base and stress validation sets used separate synthetic examples. Authorized
website images were reserved for evaluation. The public source includes the
exported model for building the extension. Reproducing training also requires
the training tools, intermediate checkpoints and sample-level records, which
are maintained separately.
