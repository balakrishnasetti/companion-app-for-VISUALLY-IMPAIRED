import json
import math
import subprocess
from pathlib import Path

from train import MODEL_PATH, fit_pipeline, load_dataset, split_dataset


ROOT = Path(__file__).resolve().parents[1]
NODE_SCRIPT = """
import fs from 'node:fs';
import { predictWithModel } from './frontend/src/services/intentModel.js';
const { model, texts } = JSON.parse(fs.readFileSync(0, 'utf8'));
console.log(JSON.stringify(texts.map((text) => predictWithModel(text, model))));
"""


def main() -> None:
    data = load_dataset()
    train_texts, test_texts, train_labels, test_labels = split_dataset(data)
    pipeline = fit_pipeline(train_texts, train_labels)
    if not MODEL_PATH.is_file():
        raise FileNotFoundError(f"Trained model artifact not found at {MODEL_PATH}. Run ml/train.py first.")
    model = json.loads(MODEL_PATH.read_text(encoding="utf-8"))
    test_intents = pipeline.named_steps["classifier"].classes_
    sample_indexes = []
    for intent in test_intents:
        sample_indexes.extend(
            [
                index
                for index, label in enumerate(test_labels.tolist())
                if label == intent
            ][:5]
        )
    texts = test_texts.iloc[sample_indexes].tolist()
    expected_probabilities = pipeline.predict_proba(texts)
    classes = pipeline.named_steps["classifier"].classes_
    request = json.dumps({"model": model, "texts": texts}, ensure_ascii=False)
    result = subprocess.run(
        ["node", "--input-type=module", "-e", NODE_SCRIPT],
        cwd=ROOT,
        input=request,
        capture_output=True,
        check=True,
        text=True,
        encoding="utf-8",
    )
    actual = json.loads(result.stdout)
    if len(actual) != len(texts):
        raise AssertionError(f"Node returned {len(actual)} predictions for {len(texts)} phrases.")

    for index, prediction in enumerate(actual):
        expected_index = int(expected_probabilities[index].argmax())
        expected_intent = classes[expected_index]
        expected_confidence = float(expected_probabilities[index, expected_index])
        if prediction["intent"] != expected_intent:
            raise AssertionError(
                f"Prediction mismatch for {texts[index]!r}: "
                f"Python={expected_intent}, JavaScript={prediction['intent']}"
            )
        if not math.isclose(prediction["confidence"], expected_confidence, abs_tol=1e-8):
            raise AssertionError(
                f"Confidence mismatch for {texts[index]!r}: "
                f"Python={expected_confidence}, JavaScript={prediction['confidence']}"
            )
    print(f"Python and JavaScript predictions/probabilities match for {len(texts)} held-out phrases.")


if __name__ == "__main__":
    main()
