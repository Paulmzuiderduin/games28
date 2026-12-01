# Quota research report

Gegenereerd: 2026-12-01T10:15:47.324Z

## Totalen

- Ruwe candidates: 62
- Na dedupe (tegen published + elkaar): 0
- Gevalideerd (pipeline-regels OK): **0**
- Duplicaten overgeslagen: 62
- Afgekeurd: 0
- Onzeker (niet als candidate): 59
- Pending review-entries aangemaakt: 0

## Per sport


## Per agent


## Top NOCs


## Afgekeurde items

- geen

## Agent-samenvattingen

### aquatics (na quality-steer)

0 betrouwbare nieuwe aquatics candidates t/m 2026-12-01. De 5 geclaimde candidates waren rule-quotes/hallucinaties (verkeerde domein, hypothetische bron, FIG/WA-verwarring), dus uncertain. Bestaande dekking in runtime.json: USA host places in Artistic Swimming (2), Diving (4), Water Polo (2). Swimming/Open Water kwalificeren pas vanaf WK Budapest 2027.

### athletics (glm-5.3-flash retry)

0 bevestigde LA28 quota places in atletiek t/m 2026-12-01 — correct volgens de kwalificatiekalender. Eerste bevestigingsmomenten: 19 maart 2028 (marathon), 9 april 2028 (race walk), 22-23 april 2028 (relays), 9 juli 2027-18 juni 2028 (track & field window). Het ontbreken van if-athletics cards in runtime.json is dus de juiste staat.

### combat-sports (deepseek retry)

0 bevestigde LA28 quota places in de vijf vechtsporten t/m 2026-12-01. Alle kwalificatiepaden starten 2027-2028 of zijn ranking-gebaseerd (nooit bewijs). Eerste echte momenten: boksen WK Astana apr 2027, worstelen WK 2027, taekwondo ranking 6 jan 2028, judo eindlijst medio 2028.

### cycling (na quality-steer)

0 bevestigde LA28 wielren-quota places t/m 2026-12-01 in alle UCI-disciplines (road, track, MTB, BMX). UCI publiceerde alleen de systemen; allocaties volgen bij WK/continentale events 2027-2028.

### gymnastics (ministral-14b retry)

0 nieuwe bevestigde quota places in gymnastics t/m 2026-12-01. Bestaande 12 cards (6 artistic teams Rotterdam 2026, 6 rhythmic Frankfurt 2026) dekken de huidige bevestigingen. Trampoline blijft leeg tot 2027 World Cup Series.

### misc-individual

Geen expliciete bevestigde LA28 quota places gevonden in weightlifting, golf, modern pentathlon en triatlon t/m 2026-12-01. Alle vier gebruiken ranking-gebaseerde kwalificatiesystemen die pas in 2028 sluiten; eerste events (IWF WK Ningbo okt-nov 2026) leveren nog geen official qualified lists op. Aanbeveling: maandelijks monitoren van IF ranking trackers en NOC-nominaties.

### racket-sports (na quality-steer)

2 bevestigde LA28 quota places gevonden: MAS squash men's singles + women's singles via 2026 Asian Games (eerste squash-kwalificaties ooit), met officiële worldsquash.sport bron en expliciete quote. Badminton/tafeldtennis/tennis: nog 0 bevestigd (kwalificatieperiodes 2027-2028 of continentale events zonder gepubliceerde lijsten).

### rowing-canoe (retry)

0 bevestigde LA28 quota places in roeien, coastal beach sprints, kanovaren sprint en slalom t/m 2026-12-01. Kwalificatie loopt goeddeels via 2027-2028 events (WK Luzern 2027, continentale regatta's, ICF Olympische Ranking).

### sail-surf-skate-climb (na quality-steer)

4 bevestigde candidates: KOR + THA zeilen dinghy (Asian Games 2026, olympics.com bron) en AUS (vrouwen) + PER (mannen) surfen (ISA WSG 2026, isasurf.org bron). Skateboarden, klimmen en windsurfing/kite hebben nog 0 bevestigde quota's — OQS results nog niet gepubliceerd.

### shooting-equestrian

Geen nieuwe bevestigde LA28 quota places in shooting/equestrian t/m 2026-12-01 bovenop de bestaande 34 shooting + 22 equestrian cards. Bestaande dekking: Doha 2026 WK shooting (23 rifle/pistol, 11 shotgun); WK Aachen 2026 equestrian (jumping 8, dressage 6, eventing 7 teams incl. USA). Resterende quota's worden pas toegekend op events vanaf dec 2026 (FEI regionaal) en 2027 (ISSF WC/WC).

### orchestrator-verificatie (Lima Championship of the Americas)

Lima Championship of the Americas (21 nov-1 dec 2026) leverde 12 LA28 shooting quota places op: USA 8 (deels event-level bevestigd via ISSF news 5352), PER (Skeet Men), CUB (25m RFP Men), ARG 1, MEX 1. Bronnen: olympics.com 30 nov 2026 + issf-sports.org news/5352.

### team-sports-gap (ministral-8b retry)

OPGELET: output van ministral-8b bevatte meerdere claims over TOEKOMSTIGE events (2027) en geen sourceUrls — niet bruikbaar als candidates. Team-sports moet opnieuw geresearched worden met een sterker model zodra rate limits het toelaten. Mogelijk echte leads om te verifiëren: FIH Pro League 2025-26 (BEL/NED hockey), Asian Games 2026 hockey, IFAF WK 2026 flag football, WK handbal 2025, VNL 2026.

### team-sports-gap (mistral-small quality retry)

Team-sports quality retry: 4 NIEUWE candidates met sterke evidence: IND hockey men+women (Asian Games 2026 gold, fih.hockey), DOM+VEN baseball (WBC 2026, wbsc.org). Verder duplicaten van bestaande cards (BEL/NED hockey Pro League, AUS/GBR/IND/RSA cricket, USA host places) — dedupe.

### usa-host-verificatie round 2 (mistral-small)

Round 2 verificatie: 3 extra USA host places bevestigd en gepubliceerd (equestrian eventing team, equestrian dressage team, skateboarding street 2). Rhythmic gymnastics host quota 6 = al gedekt. Fencing/golf/badminton/rowing/canoe sprint/open water/diving individual/trampoline/squash/climbing boulder-lead/archery compound niet geverifieerd (PDFs onbereikbaar) — blijven zonder host cards volgens policy.

### orchestrator-verificatie (eigen wide search)

Eigen verificatie via IOC LA28 QS PDFs (stillmed.olympics.com) bevestigt extra USA host quota's die de agent miste: judo 14, boxing 6, taekwondo 4, sailing 10 boats/14 athlete places (6 dinghy-skiff-multihull + 4 windsurf-kite), canoe slalom 2, flag football 2 (voorwaardelijk). Wrestling heeft expliciet GEEN host places; zwemmen/atletiek geen host quota.

### usa-host (na quality-steer)

USA host-agent vond 30 host-nation allocaties met IOC QS PDF citaten (pagina + quote). Na dedupe tegen bestaande 25 USA cards blijven ~17 NIEUWE host candidates over: 5x5 basketball (2), weightlifting (6), shooting (12), tennis (6), table tennis (9), archery (8), triathlon (4), surfing (2), skateboarding (2), climbing (2), modern pentathlon (1), lacrosse (2), cricket men+women (2), rhythmic gym individual+group (2), artistic gym host (2). Totaal ~64 nieuwe quota places voor USA als host. Sporten zonder host guarantee: atletiek, zwemmen, wielrennen, golf, zeilen, judo, worstelen, boksen, schermen, taekwondo, badminton.

