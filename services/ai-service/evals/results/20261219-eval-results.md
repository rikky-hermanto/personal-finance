# Extraction Eval Results

**Date:** 2026-12-19  
**Harness:** `evals/` — 20 fixtures, both models  
**Scored on:** row-level F1 + field-level accuracy; critical fields (`date`, `amount_idr`, `flow`) separated from cosmetic

---

## Summary

| Provider | Model | Fixtures | Row F1 | Critical-field acc | All-field acc | Latency p50/p95 | Cost/doc |
|----------|-------|----------|--------|--------------------|---------------|-----------------|----------|
| anthropic | claude-haiku-5-5 | 20/20 | 1.000 | 1.000 | 0.990 | 3306ms / 4033ms | $0.00063 |
| anthropic | claude-sonnet-4-6 | 20/20 | 1.000 | 1.000 | 0.986 | 8781ms / 10011ms | $0.01772 |

**Decision (PF-160 rerun):** use `claude-haiku-5-5` for extraction. Its critical-field accuracy equals the
bar set by Gemini 2.5 Flash on 2026-06-05 (1.000, measured on 15 of these 20 fixtures) and its row F1 is not
lower (1.000). It cost 28 times less per document than Sonnet 4.6 and was 2.7 times faster at p50.

---

## Per-fixture — anthropic (claude-haiku-5-5)

| Fixture | F1 | crit | all | Latency | Cost |
|---------|-----|------|-----|---------|------|
| bca_01 | 1.00 | 1.00 | 1.00 | 4238ms | $0.00071 |
| bca_02 | 1.00 | 1.00 | 1.00 | 3737ms | $0.00071 |
| bca_03 | 1.00 | 1.00 | 1.00 | 3677ms | $0.00066 |
| bca_04 | 1.00 | 1.00 | 1.00 | 4033ms | $0.00076 |
| bca_05 | 1.00 | 1.00 | 1.00 | 3677ms | $0.00066 |
| edge_01 | 1.00 | 1.00 | 1.00 | 3182ms | $0.00057 |
| edge_02 | 1.00 | 1.00 | 1.00 | 4032ms | $0.00074 |
| neobank_01 | 1.00 | 1.00 | 1.00 | 3578ms | $0.00066 |
| neobank_02 | 1.00 | 1.00 | 1.00 | 2783ms | $0.00053 |
| neobank_03 | 1.00 | 1.00 | 1.00 | 3177ms | $0.00060 |
| neobank_04 | 1.00 | 1.00 | 1.00 | 3200ms | $0.00061 |
| neobank_05 | 1.00 | 1.00 | 1.00 | 3287ms | $0.00060 |
| screenshot_01 | 1.00 | 1.00 | 0.88 | 3672ms | $0.00068 |
| screenshot_02 | 1.00 | 1.00 | 0.97 | 3427ms | $0.00063 |
| screenshot_03 | 1.00 | 1.00 | 0.95 | 2648ms | $0.00049 |
| superbank_01 | 1.00 | 1.00 | 1.00 | 2086ms | $0.00049 |
| superbank_02 | 1.00 | 1.00 | 1.00 | 2360ms | $0.00055 |
| superbank_03 | 1.00 | 1.00 | 1.00 | 2671ms | $0.00060 |
| superbank_04 | 1.00 | 1.00 | 1.00 | 2814ms | $0.00061 |
| superbank_05 | 1.00 | 1.00 | 1.00 | 3306ms | $0.00072 |

## Per-fixture — anthropic (claude-sonnet-4-6)

| Fixture | F1 | crit | all | Latency | Cost |
|---------|-----|------|-----|---------|------|
| bca_01 | 1.00 | 1.00 | 1.00 | 10011ms | $0.01829 |
| bca_02 | 1.00 | 1.00 | 1.00 | 9999ms | $0.01934 |
| bca_03 | 1.00 | 1.00 | 1.00 | 8958ms | $0.01808 |
| bca_04 | 1.00 | 1.00 | 1.00 | 11336ms | $0.02293 |
| bca_05 | 1.00 | 1.00 | 1.00 | 9868ms | $0.01959 |
| edge_01 | 1.00 | 1.00 | 0.93 | 7761ms | $0.01504 |
| edge_02 | 1.00 | 1.00 | 0.92 | 9097ms | $0.01834 |
| neobank_01 | 1.00 | 1.00 | 1.00 | 8059ms | $0.01603 |
| neobank_02 | 1.00 | 1.00 | 1.00 | 8251ms | $0.01672 |
| neobank_03 | 1.00 | 1.00 | 1.00 | 9317ms | $0.01880 |
| neobank_04 | 1.00 | 1.00 | 1.00 | 9432ms | $0.01857 |
| neobank_05 | 1.00 | 1.00 | 1.00 | 9152ms | $0.01844 |
| screenshot_01 | 1.00 | 1.00 | 1.00 | 8428ms | $0.01682 |
| screenshot_02 | 1.00 | 1.00 | 1.00 | 8380ms | $0.01727 |
| screenshot_03 | 1.00 | 1.00 | 1.00 | 7546ms | $0.01474 |
| superbank_01 | 1.00 | 1.00 | 0.94 | 5565ms | $0.01426 |
| superbank_02 | 1.00 | 1.00 | 1.00 | 6369ms | $0.01558 |
| superbank_03 | 1.00 | 1.00 | 1.00 | 7493ms | $0.01775 |
| superbank_04 | 1.00 | 1.00 | 0.95 | 7270ms | $0.01728 |
| superbank_05 | 1.00 | 1.00 | 1.00 | 8781ms | $0.02048 |

---

## Failure Modes

No row was missed or invented by either model, and no date, amount or flow was wrong. The mismatches are in
cosmetic fields only: Haiku 5.5 on `screenshot_01` to `_03`, Sonnet 4.6 on `edge_01`, `edge_02`,
`superbank_01` and `superbank_04`. They were not investigated field by field.

---

## Notes

- The fixtures are short (a handful of rows each). Long multi-page statements are still untested: extraction
  caps output at 4,096 tokens and Haiku 5.5 counts thinking against that cap.
- Haiku 5.5 rejects `temperature`; `app/providers/models.toml` leaves it out for this model.
