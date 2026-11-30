import type {
  BuildingTypeId,
  CitizenAgent,
  HousingOccupancyMode,
  SocioeconomicClass,
  TileData,
} from '../../types/game';

/**
 * Centralized parameters for Sprint 01 Socioeconomic Simulation Engine.
 * Keeping all costs, caps, thresholds, and multipliers here prevents
 * arbitrary magic numbers across simulation modules.
 */
export const SOCIAL_CONFIG = {
  // Essential monthly basket per member (R$)
  foodCostAdult: 650,
  foodCostChild: 450,
  otherEssentialsPerMember: 240,

  // Basic utility & service baseline per member (R$)
  energyWaterPerMember: 58,
  transportBasePerWorker: 185,
  healthBasePerMember: 75,
  educationBasePerStudent: 95,

  // Progressive non-essential discretionary spend ratios (applied ONLY to surplus after essentials)
  discretionarySpendRateByClass: {
    alta_vulnerabilidade: 0.08,
    baixa_renda: 0.14,
    classe_media_baixa: 0.24,
    classe_media: 0.34,
    classe_alta: 0.44,
  } satisfies Record<SocioeconomicClass, number>,

  // Housing cost calibration
  housingOccupancyFactor: {
    propria: 0.22, // IPTU + basic maintenance
    cedida: 0.1, // shared utilities/upkeep only
    financiada: 0.72, // mortgage installment
    alugada: 1.0, // full market rent
    sem_moradia: 0.0,
  } satisfies Record<HousingOccupancyMode, number>,

  housingBaseByType: {
    casa_popular: 540,
    casa_media: 1050,
    condominio: 1380,
    predio_residencial: 1620,
  } as Partial<Record<BuildingTypeId, number>>,

  // Social Assistance Municipal Budget Integration
  assistanceBudgetCapShare: 0.35, // Max 35% of municipal socialPrograms budget goes to direct transfers
  foodAidBasePerMember: 220,
  foodAidMaxPerHousehold: 680,
  cashTransferBase: 420,
  cashTransferPerDependent: 160,
  cashTransferMaxPerHousehold: 880,
  emergencyAidAmount: 480,
  housingSupportMaxSubsidy: 350,

  // Income & Poverty Thresholds (per capita R$/month)
  extremePovertyPerCapita: 420,
  povertyPerCapita: 780,
  classPerCapitaThresholds: {
    altaVulnerabilidadeMax: 480,
    baixaRendaMax: 1250,
    classeMediaBaixaMax: 2400,
    classeMediaMax: 4800,
  },

  // Debt & Arrears Rules
  monthlyDebtInterestRate: 0.02, // 2% monthly formal debt interest
  arrearsToFormalDebtRatio: 0.25, // fraction of prolonged arrears rolled into formal debt
  debtServiceMaxShareOfSurplus: 0.35,
  smallSampleAgentThreshold: 30,

  // Anti-spam cooldown (in months) for recurring socioeconomic news topics
  newsTopicCooldownMonths: 3,
} as const;

export function inferCitizenEmploymentStatus(c: CitizenAgent): NonNullable<CitizenAgent['employmentStatus']> {
  if (c.employedAtId) return 'empregado';
  if (c.age >= 64) return 'aposentado';
  if (c.age < 18) return 'estudante';
  return 'desempregado';
}

export function getCitizenEffectivePersonalIncome(c: CitizenAgent): number {
  const wage = c.employedAtId ? Math.max(0, c.salary ?? c.income ?? 0) : 0;
  const pension = c.age >= 64 ? Math.max(0, c.pensionIncome ?? 1900) : 0;
  return Math.round(wage + pension);
}

export function computeHouseholdHousingCost(params: {
  tile: TileData | null;
  occupancyMode: HousingOccupancyMode;
  housingDeficit: number;
  memberCount: number;
  hasHousingSubsidyPolicy: boolean;
  householdIncome: number;
}): number {
  const { tile, occupancyMode, housingDeficit, memberCount, hasHousingSubsidyPolicy, householdIncome } = params;
  if (occupancyMode === 'sem_moradia' || !tile?.building) return 0;

  const baseTypeRent = SOCIAL_CONFIG.housingBaseByType[tile.building.type] ?? 850;
  const landFactor = Math.max(0.75, Math.min(1.85, tile.landValue / 36000));
  const levelFactor = tile.building.level === 1 ? 1.0 : tile.building.level === 2 ? 1.18 : 1.38;
  const conditionFactor = Math.max(0.65, (tile.building.condition ?? 100) / 100);
  const serviceQuality =
    0.85 +
    (tile.hasPower ? 0.06 : 0) +
    (tile.hasWater ? 0.06 : 0) +
    ((tile.safetyCoverage + tile.leisureCoverage) / 200) * 0.12 -
    (tile.pollution / 100) * 0.15;

  // Scarcity pressure when city has housing deficit
  const scarcityPressure = 1 + Math.min(0.28, Math.max(0, housingDeficit) * 0.0025);
  const sizeShare = memberCount >= 3 ? 1.08 : 1.0;

  const marketValue =
    baseTypeRent * landFactor * levelFactor * conditionFactor * serviceQuality * scarcityPressure * sizeShare;

  const modeFactor = SOCIAL_CONFIG.housingOccupancyFactor[occupancyMode] ?? 1.0;
  let cost = Math.round(marketValue * modeFactor);

  if (
    hasHousingSubsidyPolicy &&
    (occupancyMode === 'alugada' || occupancyMode === 'financiada') &&
    householdIncome <= 3600
  ) {
    cost = Math.max(120, Math.round(cost * 0.78));
  }

  return Math.max(0, cost);
}

export function classifySocioeconomicTier(
  perCapitaIncomeWithBenefits: number,
  vulnerabilityScore: number,
): SocioeconomicClass {
  const th = SOCIAL_CONFIG.classPerCapitaThresholds;
  if (
    perCapitaIncomeWithBenefits < th.altaVulnerabilidadeMax ||
    (perCapitaIncomeWithBenefits < SOCIAL_CONFIG.povertyPerCapita && vulnerabilityScore >= 68)
  ) {
    return 'alta_vulnerabilidade';
  }
  if (perCapitaIncomeWithBenefits < th.baixaRendaMax) {
    return 'baixa_renda';
  }
  if (perCapitaIncomeWithBenefits < th.classeMediaBaixaMax) {
    return 'classe_media_baixa';
  }
  if (perCapitaIncomeWithBenefits < th.classeMediaMax) {
    return 'classe_media';
  }
  return 'classe_alta';
}
