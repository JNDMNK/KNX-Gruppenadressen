# DPT-Stammdaten

`shared/src/dpt-data.ts` wird aus den KNX-Stammdaten erzeugt (Abschnitt `DatapointTypes` der
ETS-Masterdaten `knx_master.xml`). Neuere Standard-Typen, die dort noch fehlen, sind in
`generate.py` ergänzt (Quelle: xknx 4.1.1). Die deutschen Bezeichnungen stehen in `de.py`.

Aktualisieren:

```bash
python3 scripts/dpt/generate.py /pfad/zu/knx_master.xml shared/src/dpt-data.ts
npx prettier --write shared/src/dpt-data.ts
```

Fehlt für einen neuen Typ die deutsche Bezeichnung, bricht das Skript mit einer Liste ab;
dann `de.py` ergänzen.
