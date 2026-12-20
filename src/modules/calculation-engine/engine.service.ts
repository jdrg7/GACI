import { CostCategory } from '@prisma/client'
import { round } from '../../shared/utils/round'
import { calculateComponent } from './component-calculator'
import { DEFAULT_VOLUMETRIC_DIVISOR, IN3_PER_CFT, LB_PER_KG } from './constants'
import { calculateInsurance } from './insurance.calculator'
import { toUsd } from './currency.converter'
import type {
  ComponentBasis,
  CostDetailLine,
  EngineInput,
  EngineResult,
  ServiceLevel,
  TariffComponentLike,
} from './types'

function isConsolidatorComponent(
  component: TariffComponentLike,
): component is TariffComponentLike & { consolidator_tariff_id: string } {
  return 'consolidator_tariff_id' in component
}

function calculateComponents(
  components: TariffComponentLike[],
  category: CostCategory,
  basis: ComponentBasis,
  exchangeRate: number,
): { total: number; taxTotal: number; lines: CostDetailLine[] } {
  let total = 0
  let taxTotal = 0
  const lines: CostDetailLine[] = []

  for (const component of components) {
    const metadata = component.calculation_metadata as Record<string, unknown> | null
    const result =
      calculateEstimatedComponent(component, metadata, basis, exchangeRate, lines) ??
      calculateComponent(component, basis, exchangeRate)
    const isTax = 'is_tax' in component && component.is_tax === true
    total = round(total + result.amount_usd, 4)
    if (isTax) taxTotal = round(taxTotal + result.amount_usd, 4)
    lines.push({
      ...result,
      category,
      component_name: component.name,
      sort_order: component.sort_order,
      consolidator_tariff_component_id: isConsolidatorComponent(component) ? component.id : null,
      customs_agent_tariff_component_id: isConsolidatorComponent(component) ? null : component.id,
      is_tax: isTax,
    })
  }

  // El Excel de Gunera suma siempre 2% del monto de ISV a Honorarios Profesionales.
  // Se calcula con el ISV real de este escenario y se expresa en la moneda del componente.
  if (category === CostCategory.CUSTOMS_AGENT) {
    for (const component of components) {
      const metadata = component.calculation_metadata as Record<string, unknown> | null
      const surchargeRate = Number(metadata?.isv_surcharge_percentage ?? 0)
      if (surchargeRate <= 0) continue

      const line = lines.find((item) => item.customs_agent_tariff_component_id === component.id)
      if (!line || taxTotal <= 0) continue

      const surchargeUsd = round(taxTotal * surchargeRate, 4)
      const surchargeOriginal =
        line.original_currency === 'HNL' ? round(surchargeUsd * exchangeRate, 4) : surchargeUsd
      line.original_amount = round(line.original_amount + surchargeOriginal, 4)
      line.amount_usd = round(line.amount_usd + surchargeUsd, 4)
      line.calculation_snapshot = {
        ...line.calculation_snapshot,
        isv_surcharge: {
          base_usd: taxTotal,
          percentage: surchargeRate,
          amount_original: surchargeOriginal,
          currency: line.original_currency,
          amount_usd: surchargeUsd,
        },
        result: line.original_amount,
        estimated: true,
      }
      total = round(total + surchargeUsd, 4)
    }
  }

  return { total, taxTotal, lines }
}

function calculateEstimatedComponent(
  component: TariffComponentLike,
  metadata: Record<string, unknown> | null,
  basis: ComponentBasis,
  exchangeRate: number,
  previousLines: CostDetailLine[],
): ReturnType<typeof calculateComponent> | null {
  const formula = metadata?.estimate_formula
  if (typeof formula !== 'string') return null

  const currency = component.currencyCode
  let originalAmount: number
  let calculationBasis: string | null = null
  let basisValue: number | null = null
  let snapshot: Record<string, unknown>

  if (formula === 'GUNERA_SUPERVISION') {
    originalAmount = calculateGuneraSupervision(basis.weightKg)
    calculationBasis = 'KG'
    basisValue = round(basis.weightKg, 4)
    snapshot = {
      type: formula,
      estimated: true,
      weight_kg: basisValue,
      applied_amount_hnl: originalAmount,
      excluded_band: { from_kg: 50, to_kg: 550, rate_hnl_per_kg: 0.08 },
    }
  } else if (formula === 'MIRROR_SUPERVISION') {
    const source = previousLines.find(
      (line) => line.component_name === 'Supervisión y Registro Aduanal',
    )
    if (!source)
      throw new Error('Manejo de Mercadería requiere el cálculo previo de Supervisión Aduanal')
    originalAmount = source.original_amount
    calculationBasis = 'KG'
    basisValue = source.basis_value === null ? null : Number(source.basis_value)
    snapshot = {
      type: formula,
      estimated: true,
      source_component: source.component_name,
      source_amount_hnl: source.original_amount,
      result: originalAmount,
    }
  } else if (formula === 'STORAGE_MAX_WEIGHT_VOLUME_CIF') {
    const minimumWeight = Number(metadata?.fixed_under_50_kg ?? 925)
    const cifRate = Number(metadata?.cif_percentage ?? 0.0055)
    const usdPerUnit = Number(metadata?.usd_per_tonne_or_m3 ?? 50)
    const weightKgPerCft = Number(metadata?.kg_per_cft ?? 28.316846592)

    const volumeEquivalentKg = basis.volumeCft * weightKgPerCft
    const billingWeightKg = Math.max(basis.weightKg, volumeEquivalentKg)
    let weightVolumeHnl: number | null = null
    let cifHnlCharge: number | null = null
    let billableUnits = 0
    if (basis.weightKg <= 50) {
      originalAmount = minimumWeight
    } else {
      billableUnits = Math.ceil(Math.max(billingWeightKg / 1000, basis.volumeCft / 35.3146667))
      weightVolumeHnl = billableUnits * usdPerUnit * exchangeRate
      const cifHnl = basis.cifUsd * exchangeRate
      cifHnlCharge = cifHnl * cifRate
      originalAmount = Math.max(weightVolumeHnl, cifHnlCharge)
    }
    calculationBasis = 'CIF_HNL / TONNE_OR_M3'
    basisValue = round(basis.cifUsd * exchangeRate, 4)
    snapshot = {
      type: formula,
      estimated: true,
      weight_kg: round(basis.weightKg, 4),
      volume_cft: round(basis.volumeCft, 6),
      volume_equivalent_kg: round(volumeEquivalentKg, 4),
      billing_weight_kg: round(billingWeightKg, 4),
      billable_tonne_or_m3_units: billableUnits,
      usd_per_tonne_or_m3: usdPerUnit,
      weight_volume_charge_hnl: weightVolumeHnl === null ? null : round(weightVolumeHnl, 4),
      cif_hnl: round(basis.cifUsd * exchangeRate, 4),
      cif_percentage: cifRate,
      cif_charge_hnl: cifHnlCharge === null ? null : round(cifHnlCharge, 4),
      fixed_under_50_kg_hnl: minimumWeight,
      result: round(originalAmount, 4),
    }
  } else if (formula === 'LAND_FREIGHT_VEHICLE_BANDS') {
    const kgPerCft = Number(metadata?.kg_per_cft ?? 28.316846592)
    const billingWeightKg = Math.max(basis.weightKg, basis.volumeCft * kgPerCft)
    const bands = Array.isArray(metadata?.bands)
      ? (metadata.bands as { max_kg: number | null; amount_hnl: number; vehicle: string }[])
      : []
    const selected = bands.find((band) => band.max_kg === null || billingWeightKg <= band.max_kg)
    if (!selected) throw new Error('No hay un rango de flete terrestre para el peso estimado')
    originalAmount = Number(selected.amount_hnl)
    calculationBasis = 'VEHICLE_BILLABLE_KG'
    basisValue = round(billingWeightKg, 4)
    snapshot = {
      type: formula,
      estimated: true,
      weight_kg: round(basis.weightKg, 4),
      volume_cft: round(basis.volumeCft, 6),
      volume_equivalent_kg: round(basis.volumeCft * kgPerCft, 4),
      billing_weight_kg: basisValue,
      selected_vehicle: selected.vehicle,
      estimated_charge_hnl: originalAmount,
      bands,
    }
  } else if (formula === 'GUNERA_WEIGHT_BANDS') {
    const bands = Array.isArray(metadata?.bands)
      ? (metadata.bands as { max_kg: number | null; amount_hnl: number; label: string }[])
      : []
    const selected = bands.find((band) => band.max_kg === null || basis.weightKg <= band.max_kg)
    if (!selected) throw new Error('No hay un rango de peso configurado para el estimado de Gunera')
    originalAmount = Number(selected.amount_hnl)
    calculationBasis = 'KG'
    basisValue = round(basis.weightKg, 4)
    snapshot = {
      type: formula,
      estimated: true,
      weight_kg: basisValue,
      selected_band: selected.label,
      estimated_charge_hnl: originalAmount,
      ...(typeof metadata?.days_included === 'number' ? { days_included: metadata.days_included } : {}),
      destination_scope: metadata?.destination_scope ?? ['TGU', 'SPS'],
      bands,
    }
  } else {
    return null
  }

  const amountUsd = toUsd(originalAmount, currency, exchangeRate)
  return {
    original_amount: round(originalAmount, 4),
    original_currency: currency,
    exchange_rate: currency === 'HNL' ? exchangeRate : null,
    amount_usd: amountUsd,
    calculation_basis: calculationBasis as ReturnType<
      typeof calculateComponent
    >['calculation_basis'],
    basis_value: basisValue,
    calculation_snapshot: snapshot,
  }
}

function calculateGuneraSupervision(weightKg: number): number {
  let total = 200

  // Gunera deja el tramo 50–550 kg (L0.08/kg) fuera de I25.
  if (weightKg > 550) total += 200 + (Math.min(weightKg, 1550) - 550) * 0.06
  if (weightKg > 1550) total += 200 + (Math.min(weightKg, 6550) - 1550) * 0.05
  if (weightKg > 6550) total += 200 + (weightKg - 6550) * 0.05

  return round(total, 4)
}

export interface RecomputedTotals {
  fob: number
  insurance: number
  other_international_costs: number
  subtotal_consolidator: number
  cif: number
  subtotal_customs_agent: number
  total_cost: number
  margin_amount: number
  margin_percentage: number
  sale_price: number
  nationalization_base: number
  nationalization_percentage: number
}

/**
 * Recalcula los totales agregados de una cotización a partir de las líneas de
 * `QuotationCostDetail` YA GUARDADAS (usa su `amount_usd` tal cual, incluyendo
 * cualquier `is_manual_override`) — no vuelve a leer tarifas ni a recalcular
 * cada componente. Se usa cuando alguien sobreescribe manualmente una línea:
 * los demás componentes no cambian, solo hay que sumar de nuevo.
 */
export function recomputeTotalsFromCostDetails(
  fob: number,
  marginAmount: number,
  costDetails: { category: CostCategory; amount_usd: number; is_tax?: boolean }[],
): RecomputedTotals {
  const sumBy = (category: CostCategory): number =>
    round(
      costDetails.filter((c) => c.category === category).reduce((sum, c) => sum + c.amount_usd, 0),
      4,
    )

  const insurance = sumBy(CostCategory.INSURANCE)
  const otherInternationalCosts = sumBy(CostCategory.OTHER_INTERNATIONAL)
  const subtotalConsolidator = sumBy(CostCategory.CONSOLIDATOR)
  // Total del agente incluyendo el ISV (u otro is_tax) — se usa solo para el % de
  // nacionalización, que sigue basándose en el costo completo que cobra el agente.
  const agentTotalWithTax = sumBy(CostCategory.CUSTOMS_AGENT)
  // Impuestos de paso (ej. ISV): se muestran en el desglose pero no se suman ni al
  // subtotal del agente aduanero ni al total_cost.
  const taxAmount = round(
    costDetails
      .filter((c) => c.category === CostCategory.CUSTOMS_AGENT && c.is_tax === true)
      .reduce((sum, c) => sum + c.amount_usd, 0),
    4,
  )
  const subtotalCustomsAgent = round(agentTotalWithTax - taxAmount, 4)

  // El CIF (FOB + Seguro + Otros costos internacionales + Flete) es solo la base
  // para calcular el ISV y el % de nacionalización — no aporta nada al costo
  // total, que es el costo real del servicio: flete/consolidador + agente aduanero.
  const cif = round(fob + subtotalConsolidator + insurance + otherInternationalCosts, 4)
  const totalCost = round(subtotalConsolidator + subtotalCustomsAgent, 4)
  const salePrice = round(totalCost + marginAmount, 4)
  const marginPercentage = totalCost > 0 ? round((marginAmount / totalCost) * 100, 4) : 0
  const nationalizationBase = round(fob + subtotalConsolidator, 4)
  const nationalizationPercentage =
    nationalizationBase > 0 ? round((agentTotalWithTax / nationalizationBase) * 100, 4) : 0

  return {
    fob: round(fob, 4),
    insurance,
    other_international_costs: otherInternationalCosts,
    subtotal_consolidator: subtotalConsolidator,
    cif,
    subtotal_customs_agent: subtotalCustomsAgent,
    total_cost: totalCost,
    margin_amount: round(marginAmount, 4),
    margin_percentage: marginPercentage,
    sale_price: salePrice,
    nationalization_base: nationalizationBase,
    nationalization_percentage: nationalizationPercentage,
  }
}

// Un componente con service_level solo aplica cuando la cotización tiene ese nivel
// (ej. Air Freight Priority reemplaza al Air Freight regular); sin service_level aplica a ambos.
function filterByServiceLevel(
  components: TariffComponentLike[],
  level: ServiceLevel,
): TariffComponentLike[] {
  return components.filter((c) => c.service_level == null || c.service_level === level)
}

export function calculateQuotation(input: EngineInput): EngineResult {
  // El peso real base es la libra (como el calculador de PFI); el kg se deriva de ella.
  const rawWeightLb = input.products.reduce((sum, p) => sum + p.weight_lb_used, 0)
  const rawVolumeCft = input.products.reduce((sum, p) => sum + p.volume_cft_used, 0)
  const rawVolumetricLb =
    (rawVolumeCft * IN3_PER_CFT) / (input.volumetricDivisor ?? DEFAULT_VOLUMETRIC_DIVISOR)

  const totalWeightLb = round(rawWeightLb, 3)
  const totalWeightKg = round(rawWeightLb / LB_PER_KG, 3)
  const totalVolumeCft = round(rawVolumeCft, 3)
  const volumetricWeightLb = round(rawVolumetricLb, 3)
  const volumetricWeightKg = round(rawVolumetricLb / LB_PER_KG, 3)
  const serviceLevel: ServiceLevel = input.serviceLevel ?? 'REGULAR'
  const fob = round(
    input.products.reduce((sum, p) => sum + p.fob_total, 0),
    4,
  )

  const insurance = calculateInsurance(fob)

  // Primera pasada: se necesita subtotal_consolidator antes de poder calcular
  // los componentes del agente basados en CIF (ISV, Honorarios, Manejo de Mercadería).
  // Las bases de cobro usan los valores físicos SIN redondear (como el Excel de PFI);
  // los totales redondeados a 3 decimales son solo lo que se guarda y se muestra.
  const basisForConsolidator: ComponentBasis = {
    weightKg: rawWeightLb / LB_PER_KG,
    weightLb: rawWeightLb,
    volumeCft: rawVolumeCft,
    volumetricWeightKg: rawVolumetricLb / LB_PER_KG,
    volumetricWeightLb: rawVolumetricLb,
    cifUsd: 0, // el consolidador nunca calcula sobre CIF
  }
  const consolidatorResult = calculateComponents(
    filterByServiceLevel(input.consolidatorComponents, serviceLevel),
    CostCategory.CONSOLIDATOR,
    basisForConsolidator,
    input.exchangeRateUsdToHnl,
  )

  const cif = round(fob + consolidatorResult.total + insurance + input.otherInternationalCosts, 4)

  // El agente aduanero cobra sobre peso real, nunca sobre el cobrable/volumétrico.
  const basisForAgent: ComponentBasis = { ...basisForConsolidator, cifUsd: cif }
  const agentResult = calculateComponents(
    input.customsAgentComponents,
    CostCategory.CUSTOMS_AGENT,
    basisForAgent,
    input.exchangeRateUsdToHnl,
  )

  const insuranceLine: CostDetailLine = {
    original_amount: insurance,
    original_currency: 'USD',
    exchange_rate: null,
    amount_usd: insurance,
    calculation_basis: null,
    basis_value: fob,
    calculation_snapshot: { type: 'INSURANCE', fob, rate: 0.0035, result: insurance },
    category: CostCategory.INSURANCE,
    component_name: 'Seguro',
    sort_order: -1,
    consolidator_tariff_component_id: null,
    customs_agent_tariff_component_id: null,
    is_tax: false,
  }

  const otherCostsLine: CostDetailLine | null =
    input.otherInternationalCosts > 0
      ? {
          original_amount: round(input.otherInternationalCosts, 4),
          original_currency: 'USD',
          exchange_rate: null,
          amount_usd: round(input.otherInternationalCosts, 4),
          calculation_basis: null,
          basis_value: null,
          calculation_snapshot: {
            type: 'OTHER_INTERNATIONAL',
            result: input.otherInternationalCosts,
          },
          category: CostCategory.OTHER_INTERNATIONAL,
          component_name: 'Otros gastos internacionales',
          sort_order: -1,
          consolidator_tariff_component_id: null,
          customs_agent_tariff_component_id: null,
          is_tax: false,
        }
      : null

  // El ISV (u otro componente marcado is_tax) se calcula sobre el CIF y se
  // muestra en el desglose, pero no se suma al subtotal del agente aduanero.
  // El CIF (FOB + Seguro + Otros costos internacionales + Flete) tampoco aporta
  // nada al costo total — solo sirve de base para calcular ese impuesto y el %
  // de nacionalización. El costo total real del servicio es flete/consolidador
  // + agente aduanero (sin impuesto).
  const agentSubtotalWithoutTax = round(agentResult.total - agentResult.taxTotal, 4)
  const totalCost = round(consolidatorResult.total + agentSubtotalWithoutTax, 4)
  const salePrice = round(totalCost + input.marginAmount, 4)
  const marginPercentage = totalCost > 0 ? round((input.marginAmount / totalCost) * 100, 4) : 0

  const nationalizationBase = round(fob + consolidatorResult.total, 4)
  // El % de nacionalización sigue basándose en el costo completo que cobra el
  // agente (incluyendo el ISV), no en el subtotal ya neto de impuesto.
  const nationalizationPercentage =
    nationalizationBase > 0 ? round((agentResult.total / nationalizationBase) * 100, 4) : 0

  return {
    total_weight_kg: totalWeightKg,
    total_weight_lb: totalWeightLb,
    total_volume_cft: totalVolumeCft,
    volumetric_weight_lb: volumetricWeightLb,
    volumetric_weight_kg: volumetricWeightKg,
    chargeable_weight_lb: Math.max(totalWeightLb, volumetricWeightLb),
    chargeable_weight_kg: Math.max(totalWeightKg, volumetricWeightKg),
    fob,
    insurance,
    other_international_costs: round(input.otherInternationalCosts, 4),
    subtotal_consolidator: consolidatorResult.total,
    cif,
    subtotal_customs_agent: agentSubtotalWithoutTax,
    total_cost: totalCost,
    margin_amount: round(input.marginAmount, 4),
    margin_percentage: marginPercentage,
    sale_price: salePrice,
    nationalization_base: nationalizationBase,
    nationalization_percentage: nationalizationPercentage,
    cost_details: [
      ...consolidatorResult.lines,
      insuranceLine,
      ...(otherCostsLine ? [otherCostsLine] : []),
      ...agentResult.lines,
    ],
  }
}
