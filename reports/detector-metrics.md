# ShadowGate Detector Evaluation Report

- **Run Timestamp**: 2026-11-27T09:58:30.274Z
- **Fixture Version**: `detector.v1`
- **Total Test Cases**: 240 (120 positive, 120 negative)
- **Dataset Property**: 100% Synthetic, Fixed Random Seeds, Zero Real Personal Data

---

## 1. Summary Metrics

| Metric | Formula | Fraction | Percentage |
| :--- | :--- | :--- | :--- |
| **Precision** | `TP / (TP + FP)` | `120 / 120` | **100.00%** |
| **Recall** | `TP / (TP + FN)` | `120 / 120` | **100.00%** |
| **F1 Score** | `2 * (P * R) / (P + R)` | Harmonic mean | **100.00%** |
| **False-Positive Rate (FPR)** | `FP / (FP + TN)` | `0 / 120` | **0.00%** |

---

## 2. Confusion Matrix

| | Actual Positive | Actual Negative |
| :--- | :--- | :--- |
| **Enforced Finding** | **TP: 120** | **FP: 0** |
| **No Enforced Finding** | **FN: 0** | **TN: 120** |

---

## 3. False Positive Cases
*None. Zero false positive detections observed across all negative test cases.*

## 4. False Negative Cases
*None. All expected positive identifiers detected successfully.*
