# Model card

## Triage model

- Model: TF-IDF (word 1 to 2 grams + character 2 to 4 grams) plus 12 specialty signal counts, with Logistic Regression.
- Classes: 12 specialties.
- Training rows: 462 curated English and Hindi symptom phrases.
- Split: 369 train, 93 test.
- Test accuracy: 0.7849.
- Macro F1: 0.7844.
- Low confidence threshold: 0.32. Low confidence falls back to general_medicine.
- Safety: red-flag rules run before the model for chest pain, breathing trouble, heavy bleeding, stroke signs, unconsciousness, severe head injury, seizure.
- The model suggests a specialty to talk to. It never names a disease and is not a diagnosis.

## Cost model

- Model: Random Forest Regressor (300 trees, min_samples_leaf=2, random_state=42).
- Rows: 3060 synthetic rows.
- Split: 2448 train, 612 test.
- MAE: INR 1827.98.
- RMSE: INR 3769.10.
- R2: 0.9915.
- MAPE: 6.02%.
- Features: treatment_id, city, hospital_type, room_class.
- Range method: low and high bounds apply the 5th and 95th percentile of the model test error to the predicted total. Quantiles: -0.1190 and +0.1314.
- Cost is indicative and is not a hospital quote.

## Report reader

Rule-based extraction of common lab values from pasted text. It marks low, normal, or high against generic adult ranges and gives one plain-language line per value. It is not a diagnosis.