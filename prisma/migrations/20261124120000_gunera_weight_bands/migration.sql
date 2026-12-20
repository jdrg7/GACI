-- Replace the previous generic customs estimates with provisional bands
-- derived from Gunera invoices. TGU and SPS share the same bands until
-- enough SPS invoices are available. Almacenaje includes the 7-day period
-- confirmed by Operations; extra-day charges are not modeled yet.

UPDATE "customs_agent_tariff_component"
SET "calculation_metadata" = '{
      "estimate_formula":"GUNERA_WEIGHT_BANDS",
      "days_included":7,
      "destination_scope":["TGU","SPS"],
      "bands":[
        {"max_kg":100,"amount_hnl":1000,"label":"Hasta 100 kg"},
        {"max_kg":300,"amount_hnl":1800,"label":"101–300 kg"},
        {"max_kg":800,"amount_hnl":3400,"label":"301–800 kg"},
        {"max_kg":null,"amount_hnl":5500,"label":"Más de 800 kg"}
      ]
    }'::jsonb,
    "tariff_ranges" = '[
      {"from":0,"to":100,"type":"fixed","amount":1000},
      {"from":100,"to":300,"type":"fixed","amount":1800},
      {"from":300,"to":800,"type":"fixed","amount":3400},
      {"from":800,"to":null,"type":"fixed","amount":5500}
    ]'::jsonb,
    "notes" = 'Estimado provisional por rangos de peso, basado en facturas de Gunera en TGU; se aplica el mismo rango a SPS mientras se reúnen más datos. El monto incluye los primeros 7 días de almacenaje, según proceso confirmado por Operaciones. Los días extra no están incluidos en este estimado.'
WHERE "customs_agent_tariff_id" = '00000000-0000-4000-8000-000000000006'
  AND "name" = 'Almacenaje';

UPDATE "customs_agent_tariff_component"
SET "calculation_metadata" = '{
      "estimate_formula":"GUNERA_WEIGHT_BANDS",
      "destination_scope":["TGU","SPS"],
      "bands":[
        {"max_kg":100,"amount_hnl":550,"label":"Hasta 100 kg"},
        {"max_kg":300,"amount_hnl":1600,"label":"101–300 kg"},
        {"max_kg":800,"amount_hnl":2500,"label":"301–800 kg"},
        {"max_kg":1500,"amount_hnl":3000,"label":"801–1,500 kg"},
        {"max_kg":null,"amount_hnl":5750,"label":"Más de 1,500 kg"}
      ]
    }'::jsonb,
    "tariff_ranges" = '[
      {"from":0,"to":100,"type":"fixed","amount":550},
      {"from":100,"to":300,"type":"fixed","amount":1600},
      {"from":300,"to":800,"type":"fixed","amount":2500},
      {"from":800,"to":1500,"type":"fixed","amount":3000},
      {"from":1500,"to":null,"type":"fixed","amount":5750}
    ]'::jsonb,
    "notes" = 'Estimado provisional por rangos de peso, basado en facturas de Gunera para TGU; se aplica el mismo rango a SPS mientras se reúnen más datos. Los montos son aproximaciones por embarque, no un precio multiplicado por cada KG.'
WHERE "customs_agent_tariff_id" = '00000000-0000-4000-8000-000000000006'
  AND "name" = 'Flete Terrestre';
