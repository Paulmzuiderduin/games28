# Quota research — ruwe agent-output

Deze map is de verzamelplek voor de deep-search agents die confirmed LA28 quota
places researchen. De orchestrator (ik) plak hier per agent een JSON-bestand in
`agents/<agent-naam>.json` zodra de agent rapporteert.

## Bestandsformaat per agent (`agents/<naam>.json`)

```json
{
  "agent": "aquatics",
  "collectedAt": "2026-12-01T12:00:00.000Z",
  "candidates": [
    {
      "id": "research-aquatics-usa-100m-free-2026",
      "noc": "USA",
      "sport": "Swimming",
      "disciplines": ["Men's 100m freestyle"],
      "subjectType": "noc_quota",
      "state": "allocated",
      "quotaCount": 1,
      "qualificationRoute": "2026 World Aquatics Championships",
      "sourceId": "if-aquatics",
      "sourceTier": "if",
      "sourceUrl": "https://www.worldaquatics.com/...",
      "sourcePublishedAt": "2026-09-20",
      "verifiedAt": "2026-12-01",
      "evidence": "Letterlijke quote uit de officiële bron",
      "notes": "optioneel"
    }
  ],
  "uncertain": [{ "claim": "...", "sourceUrl": "...", "whyUncertain": "..." }],
  "summary": "Vrije tekst (Nederlands) van de agent",
  "monitoringSources": ["https://..."]
}
```

## Regels die de agents hanteerden (confirmation-only)

- Alleen expliciete bevestigingen van IF / IOC / LA28 / NOC-domeinen.
- Nooit rankings, projecties of media-speculatie als "candidate".
- Elke candidate heeft een HTTPS `sourceUrl` op een vertrouwd domein + `sourcePublishedAt`.
- Al gepubliceerde records (runtime.json athleteCards, structuredRecords, reviewQueue)
  zijn door de agent overgeslagen; de collector checkt dit nogmaals (dedupe).

## Verwerking

`node scripts/collect-quota-research.mjs` valideert alles tegen dezelfde regels als
de echte pipeline (`scripts/qualification-records.mjs`) en schrijft:

- `validated/pending-review-candidates.json` — toe te voegen reviewQueue-entries (pending)
- `validated/report.json` / `report.md` — statistieken, duplicaten, afgekeurde items
