ALTER TABLE "customs_agent_tariff_component"
ADD COLUMN "calculation_metadata" JSONB;

-- Refresh only the seeded Honduras tariff; user-created tariff versions are untouched.
UPDATE "customs_agent_tariff_component"
SET "currency_id" = (SELECT "id" FROM "currency" WHERE "code" = 'USD'),
    "fixed_amount" = 5.0000,
    "notes" = 'Estimado: $5 USD por declaración DEVA.'
WHERE "customs_agent_tariff_id" = '00000000-0000-4000-8000-000000000006'
  AND "name" = 'Declaración DEVA';

UPDATE "customs_agent_tariff_component"
SET "calculation_metadata" = '{"estimate_formula":"GUNERA_SUPERVISION"}'::jsonb,
    "tariff_ranges" = '[
      {"from":0,"to":50,"type":"fixed","amount":200},
      {"from":550,"to":1550,"type":"per_unit","rate":0.06},
      {"from":1550,"to":6550,"type":"per_unit","rate":0.05},
      {"from":6550,"to":null,"type":"per_unit","rate":0.05}
    ]'::jsonb,
    "notes" = 'Estimado según tabla de Gunera por KG; el tramo de L0.08 entre 50 y 550 kg no se suma a I25. Los tramos activos agregan L200 más su tasa. Resultado en HNL.'
WHERE "customs_agent_tariff_id" = '00000000-0000-4000-8000-000000000006'
  AND "name" = 'Supervisión y Registro Aduanal';

UPDATE "customs_agent_tariff_component"
SET "calculation_type" = 'RANGE_KG',
    "calculation_metadata" = '{"estimate_formula":"MIRROR_SUPERVISION"}'::jsonb,
    "tariff_ranges" = '[
      {"from":0,"to":50,"type":"fixed","amount":200},
      {"from":550,"to":1550,"type":"per_unit","rate":0.06},
      {"from":1550,"to":6550,"type":"per_unit","rate":0.05},
      {"from":6550,"to":null,"type":"per_unit","rate":0.05}
    ]'::jsonb,
    "notes" = 'Estimado: usa exactamente el total de Supervisión y Registro Aduanal (I25), calculado por KG.'
WHERE "customs_agent_tariff_id" = '00000000-0000-4000-8000-000000000006'
  AND "name" = 'Manejo de Mercadería';

UPDATE "customs_agent_tariff_component"
SET "calculation_metadata" = '{"isv_surcharge_percentage":0.02}'::jsonb,
    "notes" = 'Tarifa progresiva sobre CIF en HNL más el 2% del ISV del escenario. Resultado en HNL → USD con el tipo de cambio de la cotización.'
WHERE "customs_agent_tariff_id" = '00000000-0000-4000-8000-000000000006'
  AND "name" = 'Honorarios Profesionales';

UPDATE "customs_agent_tariff_component"
SET "calculation_metadata" = '{
      "estimate_formula":"STORAGE_MAX_WEIGHT_VOLUME_CIF",
      "fixed_under_50_kg":925,
      "usd_per_tonne_or_m3":50,
      "cif_percentage":0.0055,
      "kg_per_cft":28.316846592
    }'::jsonb,
    "tariff_ranges" = '[
      {"from":0,"to":50,"type":"fixed","amount":925},
      {"from":50,"to":null,"type":"fixed","amount":925}
    ]'::jsonb,
    "notes" = 'Estimado de un primer bloque: ≤50 kg L925; sobre ese peso, mayor entre $50 por tonelada/m³ o 0.55% del CIF. Usa el tipo de cambio guardado en la cotización. No es tarifa confirmada del almacén.'
WHERE "customs_agent_tariff_id" = '00000000-0000-4000-8000-000000000006'
  AND "name" = 'Almacenaje';

UPDATE "customs_agent_tariff_component"
SET "calculation_metadata" = '{
      "estimate_formula":"LAND_FREIGHT_VEHICLE_BANDS",
      "kg_per_cft":28.316846592,
      "bands":[
        {"max_kg":500,"amount_hnl":1500,"vehicle":"Panel / pick-up"},
        {"max_kg":2500,"amount_hnl":3500,"vehicle":"Camión pequeño (2–3 t)"},
        {"max_kg":5000,"amount_hnl":6000,"vehicle":"Camión mediano (5 t)"},
        {"max_kg":null,"amount_hnl":13000,"vehicle":"Furgo / rastra (valor medio estimado)"}
      ]
    }'::jsonb,
    "tariff_ranges" = '[
      {"from":0,"to":500,"type":"fixed","amount":1500},
      {"from":500,"to":2500,"type":"fixed","amount":3500},
      {"from":2500,"to":5000,"type":"fixed","amount":6000},
      {"from":5000,"to":null,"type":"fixed","amount":13000}
    ]'::jsonb,
    "notes" = 'Estimado local: elige unidad por el mayor entre peso real y volumen convertido a kg equivalentes. Aplica puntos medios de los rangos compartidos; confirmar ruta y tarifa real.'
WHERE "customs_agent_tariff_id" = '00000000-0000-4000-8000-000000000006'
  AND "name" = 'Flete Terrestre';
