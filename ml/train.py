import json
import random
import re
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import Pipeline


ROOT = Path(__file__).resolve().parents[1]
DATA_PATH = ROOT / "ml" / "data" / "commands.csv"
MODEL_PATH = ROOT / "frontend" / "public" / "models" / "intent.json"
RANDOM_SEED = 42
TEST_SIZE = 0.2
CONFIDENCE_THRESHOLD = 0.40
MARGIN_THRESHOLD = 0.08


def load_dataset(path: Path = DATA_PATH) -> pd.DataFrame:
    data = pd.read_csv(path, keep_default_na=False)
    if list(data.columns) != ["text", "intent", "language"]:
        raise ValueError("commands.csv must have exactly the columns: text,intent,language.")
    if data.empty or data[["text", "intent", "language"]].isna().any().any():
        raise ValueError("commands.csv must contain non-empty text, intent, and language values.")
    if (data["text"].str.strip() == "").any():
        raise ValueError("commands.csv contains an empty utterance.")
    counts = data["intent"].value_counts()
    insufficient = counts[counts < 100]
    if not insufficient.empty:
        raise ValueError(
            "Each intent needs at least 100 examples: "
            + ", ".join(f"{intent}={count}" for intent, count in insufficient.items())
        )
    if "UNKNOWN" not in counts:
        raise ValueError("commands.csv must include UNKNOWN examples.")
    return data


def make_pipeline() -> Pipeline:
    vectorizer = TfidfVectorizer(
        analyzer="char",
        ngram_range=(2, 5),
        lowercase=True,
        strip_accents=None,
        norm="l2",
        use_idf=True,
        smooth_idf=True,
        sublinear_tf=False,
        dtype=np.float64,
    )
    classifier = LogisticRegression(
        solver="lbfgs",
        alpha=0.1,
        max_iter=3000,
        random_state=RANDOM_SEED,
    )
    return Pipeline((("tfidf", vectorizer), ("classifier", classifier)))


def split_dataset(data: pd.DataFrame):
    wrappers = {
        "en-US": re.compile(
            r"^(?:BALA,\s*|Please\s+|Could you\s+|Can you\s+|"
            r"I would like you to\s+|Would you\s+)",
            re.IGNORECASE,
        ),
        "te-IN": re.compile(
            r"^(?:బాలా,\s*దయచేసి\s*|దయచేసి\s*బాలా\s*|బాలా,\s*|"
            r"బాలా\s+దయచేసి\s*|దయచేసి\s*|ఇప్పుడు\s*|బాలా\s+ఇప్పుడు\s*)"
        ),
        "te-Latn": re.compile(
            r"^(?:Bala,\s*dayachesi\s*|Dayachesi\s+Bala\s*|Bala,\s*|"
            r"Bala\s+dayachesi\s*|Dayachesi\s*|Ippudu\s*|Bala\s+ippudu\s*)",
            re.IGNORECASE,
        ),
    }

    family_by_index = {}
    for index, row in data.iterrows():
        text = row["text"].strip()
        wrapper = wrappers.get(row["language"])
        if row["intent"] != "UNKNOWN" and wrapper:
            text = wrapper.sub("", text, count=1)
        family_by_index[index] = (row["intent"], row["language"], text.casefold())

    indexes_by_intent: dict[str, dict[tuple[str, str, str], list[int]]] = {}
    for index, family in family_by_index.items():
        indexes_by_intent.setdefault(family[0], {}).setdefault(family, []).append(index)

    rng = random.Random(RANDOM_SEED)
    test_indexes = set()
    for intent, families in indexes_by_intent.items():
        family_ids = list(families)
        if len(family_ids) < 2:
            raise ValueError(f"{intent} needs at least two distinct phrase families for evaluation.")
        rng.shuffle(family_ids)
        test_family_count = max(1, round(len(family_ids) * TEST_SIZE))
        for family in family_ids[:test_family_count]:
            test_indexes.update(families[family])

    test_indexes = sorted(test_indexes)
    train_indexes = sorted(set(data.index) - set(test_indexes))
    train_rows = data.loc[train_indexes]
    test_rows = data.loc[test_indexes]
    return (
        train_rows["text"],
        test_rows["text"],
        train_rows["intent"],
        test_rows["intent"],
    )


def fit_pipeline(texts: pd.Series, labels: pd.Series) -> Pipeline:
    pipeline = make_pipeline()
    pipeline.fit(texts, labels)
    return pipeline


def export_model(pipeline: Pipeline) -> dict[str, Any]:
    vectorizer: TfidfVectorizer = pipeline.named_steps["tfidf"]
    classifier: LogisticRegression = pipeline.named_steps["classifier"]
    return {
        "formatVersion": 1,
        "analyzer": "char",
        "ngramRange": [2, 5],
        "lowercase": True,
        "normalization": "l2",
        "confidenceThreshold": CONFIDENCE_THRESHOLD,
        "marginThreshold": MARGIN_THRESHOLD,
        "vocabulary": {gram: int(index) for gram, index in vectorizer.vocabulary_.items()},
        "idf": vectorizer.idf_.tolist(),
        "classes": classifier.classes_.tolist(),
        "coefficients": classifier.coef_.tolist(),
        "intercepts": classifier.intercept_.tolist(),
    }


def write_model(pipeline: Pipeline, path: Path = MODEL_PATH) -> int:
    model = export_model(pipeline)
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8", newline="\n") as output_file:
        json.dump(model, output_file, ensure_ascii=False, separators=(",", ":"))
        output_file.write("\n")
    return len(model["vocabulary"])


def main() -> None:
    data = load_dataset()
    train_texts, _, train_labels, _ = split_dataset(data)
    pipeline = fit_pipeline(train_texts, train_labels)
    vocabulary_size = write_model(pipeline)
    intent_count = len(pipeline.named_steps["classifier"].classes_)
    print(f"Trained {intent_count} intents from {len(train_texts)} training examples.")
    print(f"Exported {vocabulary_size} character n-grams to {MODEL_PATH}.")
    print("Run `python ml/evaluate.py` to see held-out per-intent precision and recall.")


if __name__ == "__main__":
    main()
