# BALA voice-intent model

The browser model is a fallback: `findVoiceIntent` in `frontend/src/services/voiceCommands.js`
still runs first. The model runs only when those rules return `UNKNOWN`. Low-confidence
predictions ask the user to repeat. Model-only SOS and trusted-contact predictions require
an explicit spoken confirmation before the corresponding page opens; no SOS or call is
submitted automatically.

## Prepare the dataset

Use Python 3.12 or newer. Install the project requirements in an isolated environment:

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r ml\requirements.txt
```

Place the supplied MASSIVE 1.1 archive at
`ml/data/raw/amazon-massive-dataset-1.1.tar.gz`, then run:

```powershell
.\.venv\Scripts\python.exe ml\prepare_data.py
```

The script writes `ml/data/commands.csv` with `text,intent,language` columns. Each
application intent has 210 generated examples: English (`en-US`), Telugu script
(`te-IN`), and Telugu transliterated into Latin script (`te-Latn`). `UNKNOWN` includes
210 filtered examples sampled from MASSIVE `en-US`, `te-IN`, and `hi-IN`. Only these
language files are read from the archive; no bulk extraction is performed. The MASSIVE
license, notice, and citation are copied into `ml/data/` and must remain with the samples.
The `UNKNOWN` candidates are checked against BALA's actual JavaScript intent rules, so
phrases already handled by an app intent are excluded. This preparation step requires
Node.js as well as Python. The archive and raw data directory are gitignored.

The application labels are the keys in `VOICE_INTENTS` in
`frontend/src/services/voiceCommands.js`, plus `UNKNOWN`.

## Train, evaluate, and check parity

```powershell
.\.venv\Scripts\python.exe ml\train.py
.\.venv\Scripts\python.exe ml\evaluate.py
.\.venv\Scripts\python.exe ml\test_parity.py
```

Training uses character n-gram TF-IDF (2–5 characters) and logistic regression. The
exported vocabulary, IDF values, coefficients, and intercepts are written to
`frontend/public/models/intent.json`; `frontend/src/services/intentModel.js` performs
the same TF-IDF and softmax calculation in the browser. The parity test compares
JavaScript and scikit-learn predictions and probabilities on held-out phrases.

`evaluate.py` reports per-intent precision and recall on a deterministic, per-intent
20% held-out split grouped by phrase family, keeping the generated prefix variants of
each seed together. Its initial confidence gate requires probability at least `0.40`
and a top-two class margin of at least `0.08`. Review the generated phrases and metrics
before deploying; this small, partly synthetic dataset is a prototype, not a safety
system.

MASSIVE is copyright Amazon.com Inc. or its affiliates and distributed under CC BY 4.0.
The accompanying `data/LICENSE`, `data/NOTICE.md`, and `data/CITATION.md` preserve its
license and attribution information. The `UNKNOWN` sample is derived from MASSIVE; the
other command examples are purpose-built for BALA.
