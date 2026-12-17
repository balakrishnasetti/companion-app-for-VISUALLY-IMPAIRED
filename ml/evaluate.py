from sklearn.metrics import accuracy_score, classification_report

from train import fit_pipeline, load_dataset, split_dataset


def main() -> None:
    data = load_dataset()
    train_texts, test_texts, train_labels, test_labels = split_dataset(data)
    pipeline = fit_pipeline(train_texts, train_labels)
    classifier = pipeline.named_steps["classifier"]
    classes = classifier.classes_.tolist()
    probabilities = pipeline.predict_proba(test_texts)
    predictions = classifier.classes_[probabilities.argmax(axis=1)]
    report = classification_report(
        test_labels,
        predictions,
        labels=classes,
        output_dict=True,
        zero_division=0,
    )

    print(f"Held-out accuracy: {accuracy_score(test_labels, predictions):.3f}")
    print(f"Training examples: {len(train_texts)}; held-out examples: {len(test_texts)}")
    print("Intent                 Precision  Recall  Support")
    for intent in classes:
        metrics = report[intent]
        print(
            f"{intent:22} {metrics['precision']:9.3f} "
            f"{metrics['recall']:7.3f} {int(metrics['support']):8d}"
        )

    ordered = probabilities.copy()
    ordered.sort(axis=1)
    confidence = ordered[:, -1]
    margin = ordered[:, -1] - ordered[:, -2]
    accepted = (confidence >= 0.40) & (margin >= 0.08)
    coverage = float(accepted.mean())
    selective_accuracy = (
        float((predictions[accepted] == test_labels.to_numpy()[accepted]).mean())
        if accepted.any()
        else 0.0
    )
    print(
        "Confidence gate (probability >= 0.40 and margin >= 0.08): "
        f"coverage={coverage:.3f}, accepted accuracy={selective_accuracy:.3f}"
    )


if __name__ == "__main__":
    main()
