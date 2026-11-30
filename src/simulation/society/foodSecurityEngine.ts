import {
  BUILDING_CATALOG,
  CitizenAgent,
  FoodSecurityState,
  Household,
  TileData,
} from '../../types/game';

export interface CityFoodSupplyStatus {
  operationalFoodStores: number;
  operationalSchools: number;
  foodSupplyRatio: number; // 0..1.2 (local store capacity vs city population)
  localPriceMultiplier: number; // 0.92..1.35
}

export function evaluateCityFoodSupply(tiles: TileData[], population: number): CityFoodSupplyStatus {
  let foodCapacity = 0;
  let operationalFoodStores = 0;
  let operationalSchools = 0;

  for (const t of tiles) {
    const b = t.building;
    if (!b) continue;
    if (b.constructionStage && b.constructionStage !== 'operational') continue;
    const isPowered = b.powered || BUILDING_CATALOG[b.type].powerDemand === 0;
    const isWatered = b.watered || BUILDING_CATALOG[b.type].waterDemand === 0;
    if (!isPowered || !isWatered || !b.connectedRoad) continue;

    if (b.type === 'mercado') {
      operationalFoodStores++;
      foodCapacity += 140 * b.level;
    } else if (b.type === 'padaria') {
      operationalFoodStores++;
      foodCapacity += 75 * b.level;
    } else if (b.type === 'restaurante') {
      operationalFoodStores++;
      foodCapacity += 65 * b.level;
    } else if (b.type === 'shopping') {
      operationalFoodStores++;
      foodCapacity += 180 * b.level;
    } else if (b.type === 'escola') {
      operationalSchools++;
    }
  }

  const safePop = Math.max(30, population);
  const foodSupplyRatio =
    operationalFoodStores === 0 ? 0.35 : Math.min(1.2, Math.max(0.45, foodCapacity / safePop));
  // Lower supply increases effective local food price pressure; strong supply eases prices slightly
  const localPriceMultiplier =
    operationalFoodStores === 0
      ? 1.28
      : Number(Math.max(0.92, Math.min(1.32, 1.15 - foodSupplyRatio * 0.2)).toFixed(2));

  return {
    operationalFoodStores,
    operationalSchools,
    foodSupplyRatio,
    localPriceMultiplier,
  };
}

export function mapFoodSecurityState(score: number): FoodSecurityState {
  if (score >= 75) return 'segura';
  if (score >= 52) return 'inseguranca_leve';
  if (score >= 28) return 'inseguranca_moderada';
  return 'inseguranca_grave';
}

export interface FoodSecurityEvaluationResult {
  score: number;
  state: FoodSecurityState;
  insecurityMonths: number;
}

export function evaluateHouseholdFoodSecurity(params: {
  household: Household;
  members: CitizenAgent[];
  requiredFoodCost: number;
  paidFoodCost: number;
  foodAidReceived: number;
  foodSupply: CityFoodSupplyStatus;
  hasFullTimeSchoolBill: boolean;
}): FoodSecurityEvaluationResult {
  const {
    household,
    members,
    requiredFoodCost,
    paidFoodCost,
    foodAidReceived,
    foodSupply,
    hasFullTimeSchoolBill,
  } = params;

  const safeRequired = Math.max(1, requiredFoodCost);
  // Food aid goes directly toward household food basket coverage
  const effectiveFoodResources = paidFoodCost + foodAidReceived;
  const basketCoverage = Math.min(1.05, effectiveFoodResources / safeRequired);

  // 1. Financial basket coverage is primary driver (0..78 pts)
  let targetScore = basketCoverage * 78;

  // 2. Local food infrastructure & stock access (0..18 pts)
  if (foodSupply.operationalFoodStores === 0) {
    // Scarcity: even households with cash face supply friction
    targetScore -= 14;
  } else {
    targetScore += Math.min(16, foodSupply.foodSupplyRatio * 14);
  }

  // 3. School meals protective buffer for families with children/youth
  const hasSchoolAgeChild = members.some((m) => m.age <= 17);
  if (hasSchoolAgeChild && foodSupply.operationalSchools > 0) {
    targetScore += hasFullTimeSchoolBill ? 12 : 7;
  }

  // 4. Direct Food Aid program bonus (institutional stability & nutrition)
  if (foodAidReceived > 0) {
    targetScore += 6;
  }

  // 5. Severe housing homelessness stress slightly lowers kitchen/storage food stability
  if (household.occupancyMode === 'sem_moradia') {
    targetScore -= 8;
  }

  const boundedTarget = Math.max(4, Math.min(100, Math.round(targetScore)));
  const prevScore = household.foodSecurityScore ?? boundedTarget;

  // Gradual inertia so food security transitions smoothly rather than snapping abruptly
  const blended = Math.round(prevScore * 0.4 + boundedTarget * 0.6);
  const finalScore = Math.max(4, Math.min(100, blended));
  const state = mapFoodSecurityState(finalScore);

  const prevMonths = household.foodInsecurityMonths ?? 0;
  const insecurityMonths =
    state === 'segura' ? Math.max(0, prevMonths - 1) : prevMonths + 1;

  return {
    score: finalScore,
    state,
    insecurityMonths,
  };
}

/**
 * Applies gradual monthly health, energy, happiness, and productivity consequences
 * of household food security on individual members without artificial instant drops.
 */
export function applyFoodSecurityEffectsToMember(
  c: CitizenAgent,
  score: number,
  state: FoodSecurityState,
  insecurityMonths: number,
): void {
  c.foodSecurityScore = score;
  c.foodSecurityState = state;

  if (state === 'segura') {
    // Recovery when food access stabilizes
    c.needs.hunger = Math.min(95, Math.max(c.needs.hunger ?? 75, 72));
    c.health = Math.min(100, c.health + 1.5);
    c.happiness = Math.min(100, c.happiness + 1.5);
    return;
  }

  if (state === 'inseguranca_leve') {
    c.needs.hunger = Math.min(c.needs.hunger ?? 70, 68);
    c.happiness = Math.max(12, c.happiness - 2);
  } else if (state === 'inseguranca_moderada') {
    const durationFactor = Math.min(2.2, 1 + insecurityMonths * 0.2);
    c.needs.hunger = Math.min(c.needs.hunger ?? 55, 50);
    c.needs.energy = Math.max(15, (c.needs.energy ?? 70) - 4 * durationFactor);
    c.health = Math.max(18, c.health - 2.5 * durationFactor);
    c.happiness = Math.max(10, c.happiness - 4 * durationFactor);
    if (c.jobSatisfaction !== undefined) {
      c.jobSatisfaction = Math.max(15, c.jobSatisfaction - 4);
    }
  } else {
    // inseguranca_grave
    const durationFactor = Math.min(2.5, 1 + insecurityMonths * 0.25);
    c.needs.hunger = Math.min(c.needs.hunger ?? 35, 30);
    c.needs.energy = Math.max(10, (c.needs.energy ?? 60) - 7 * durationFactor);
    c.health = Math.max(12, c.health - 5 * durationFactor);
    c.happiness = Math.max(6, c.happiness - 7 * durationFactor);
    if (c.jobSatisfaction !== undefined) {
      c.jobSatisfaction = Math.max(10, c.jobSatisfaction - 8);
    }
  }
}
