import {
  CitizenAgent,
  EconomyState,
  Household,
  HousingOccupancyMode,
  PoliticsState,
  SocialAssistanceSummary,
  TileData,
} from '../../types/game';
import { recordCitizenLifeEvent } from '../agents/citizenHistory';
import {
  applyFoodSecurityEffectsToMember,
  evaluateCityFoodSupply,
  evaluateHouseholdFoodSecurity,
} from './foodSecurityEngine';
import { allocateMonthlySocialAssistance } from './socialAssistanceEngine';
import {
  classifySocioeconomicTier,
  computeHouseholdHousingCost,
  getCitizenEffectivePersonalIncome,
  inferCitizenEmploymentStatus,
  SOCIAL_CONFIG,
} from './socialConfig';
import { evaluateHouseholdVulnerability } from './socialVulnerabilityEngine';

function inferOccupancyMode(tile: TileData | null, index: number): HousingOccupancyMode {
  if (!tile || !tile.building) return 'sem_moradia';
  if (tile.building.type === 'casa_popular') {
    return index % 3 === 0 ? 'propria' : index % 5 === 0 ? 'cedida' : 'alugada';
  }
  if (tile.building.type === 'casa_media') {
    return index % 3 === 0 ? 'propria' : index % 2 === 0 ? 'financiada' : 'alugada';
  }
  return index % 2 === 0 ? 'financiada' : 'alugada';
}

export interface HouseholdEconomyProcessResult {
  households: Household[];
  assistanceSummary: SocialAssistanceSummary;
  processedNewPeriod: boolean;
}

/**
 * Executes the deterministic 12-step monthly household financial closing strictly once per period.
 * Supports multi-month fast-forward cleanly via idempotent periodKey guard.
 */
export function processHouseholdMonthlyEconomy(params: {
  households: Household[];
  citizens: CitizenAgent[];
  tiles: TileData[];
  economy: EconomyState;
  politics: PoliticsState;
  population: number;
  housingDeficit: number;
  day: number;
  month: number;
  year: number;
  syncOnly?: boolean; // when true (initial boot), populates baseline fields without double-charging a closed month
}): HouseholdEconomyProcessResult {
  const {
    households,
    citizens,
    tiles,
    economy,
    politics,
    population,
    housingDeficit,
    day,
    month,
    year,
    syncOnly = false,
  } = params;

  const periodKey = `${year}-${month}`;
  const citizensById = new Map<string, CitizenAgent>();
  for (const c of citizens) {
    citizensById.set(c.id, c);
  }
  const tileByBuildingId = new Map<string, TileData>();
  for (const t of tiles) {
    if (t.building) {
      tileByBuildingId.set(t.building.id, t);
    }
  }

  // Ensure every citizen belongs to a household record (including unhoused families!)
  const workingHouseholds: Household[] = households.map((h) => ({
    ...h,
    memberIds: [...h.memberIds],
    assistanceProgramIds: h.assistanceProgramIds ? [...h.assistanceProgramIds] : [],
    financialHistory: h.financialHistory ? [...h.financialHistory] : [],
  }));
  const coveredCitizenIds = new Set<string>();
  for (const hh of workingHouseholds) {
    hh.memberIds = hh.memberIds.filter((id) => citizensById.has(id));
    for (const id of hh.memberIds) {
      coveredCitizenIds.add(id);
    }
  }

  for (const c of citizens) {
    if (coveredCitizenIds.has(c.id)) continue;
    const surname = c.name.split(' ').slice(-1)[0] || 'Morador';
    const existingById = c.householdId
      ? workingHouseholds.find((h) => h.id === c.householdId && h.memberIds.length < 3)
      : undefined;
    if (existingById) {
      existingById.memberIds.push(c.id);
    } else {
      const hhId = c.householdId || `hh_family_${c.id}`;
      c.householdId = hhId;
      workingHouseholds.push({
        id: hhId,
        surname,
        residenceBuildingId: c.residenceBuildingId ?? null,
        homeTileKey: c.homeTileKey ?? null,
        memberIds: [c.id],
        monthlyRent: 0,
        happiness: c.happiness,
        occupancyMode: c.residenceBuildingId ? 'alugada' : 'sem_moradia',
      });
    }
    coveredCitizenIds.add(c.id);
  }

  const nonEmptyHouseholds = workingHouseholds.filter((h) => h.memberIds.length > 0);

  // Step 1: Identify members, employment status & track unemployment duration
  if (!syncOnly) {
    for (const c of citizens) {
      const status = inferCitizenEmploymentStatus(c);
      c.employmentStatus = status;
      if (status === 'empregado') {
        c.unemploymentMonths = 0;
        c.salary = Math.max(0, c.salary ?? c.income);
        c.income = c.salary;
      } else if (status === 'desempregado') {
        c.salary = 0;
        c.income = 0;
        c.unemploymentMonths = (c.unemploymentMonths ?? 0) + 1;
      } else if (status === 'aposentado') {
        c.salary = 0;
        c.income = 0;
        c.pensionIncome = c.pensionIncome ?? 1900;
        c.unemploymentMonths = 0;
      } else {
        c.salary = 0;
        c.income = 0;
        c.unemploymentMonths = 0;
      }
    }
  } else {
    for (const c of citizens) {
      c.employmentStatus = inferCitizenEmploymentStatus(c);
      if (c.employmentStatus === 'empregado') {
        c.salary = Math.max(0, c.salary ?? c.income);
        c.unemploymentMonths = c.unemploymentMonths ?? 0;
      } else if (c.employmentStatus === 'aposentado') {
        c.salary = 0;
        c.income = 0;
        c.pensionIncome = c.pensionIncome ?? 1900;
        c.unemploymentMonths = 0;
      } else {
        c.salary = 0;
        c.income = 0;
        c.unemploymentMonths = c.unemploymentMonths ?? 0;
      }
    }
  }

  // Step 3 (City-wide priority pass): Allocate eligible social benefits inside <=35% cap
  const assistanceBatch = allocateMonthlySocialAssistance({
    households: nonEmptyHouseholds,
    citizensById,
    economy,
    politics,
    tiles,
    totalPopulation: population,
  });

  const foodSupply = evaluateCityFoodSupply(tiles, population);
  const hasHousingSubsidyPolicy = politics.activePolicies.includes('bill_housing_sub');
  const hasFullTimeSchoolBill = politics.activePolicies.includes('bill_school_full');

  let anyProcessed = false;

  for (let hIdx = 0; hIdx < nonEmptyHouseholds.length; hIdx++) {
    const hh = nonEmptyHouseholds[hIdx];
    const members = hh.memberIds
      .map((id) => citizensById.get(id))
      .filter((c): c is CitizenAgent => Boolean(c));
    if (members.length === 0) continue;

    const alreadyProcessedThisPeriod = !syncOnly && hh.lastProcessedPeriodKey === periodKey;
    const homeTile = hh.residenceBuildingId
      ? tileByBuildingId.get(hh.residenceBuildingId) ?? null
      : null;

    if (!hh.occupancyMode || (!homeTile && hh.occupancyMode !== 'sem_moradia')) {
      hh.occupancyMode = homeTile ? inferOccupancyMode(homeTile, hIdx) : 'sem_moradia';
    } else if (homeTile && hh.occupancyMode === 'sem_moradia') {
      hh.occupancyMode = inferOccupancyMode(homeTile, hIdx);
    }

    // Step 2: Salaries & personal incomes
    const totalIncome = members.reduce(
      (sum, m) => sum + getCitizenEffectivePersonalIncome(m),
      0,
    );

    const allocation = assistanceBatch.allocationsByHouseholdId.get(hh.id);
    const foodAid = allocation?.foodAid ?? 0;
    const cashBenefits =
      (allocation?.cashTransfer ?? 0) +
      (allocation?.emergencyAid ?? 0) +
      (allocation?.housingSupport ?? 0);
    const totalBenefits = foodAid + cashBenefits;

    // Step 4: Existing reserves (consolidated from household or member balances on first run)
    const initialMemberSum = members.reduce((s, m) => s + Math.max(0, m.balance ?? 0), 0);
    const startingReserves = Math.max(0, Math.round(hh.reserves ?? initialMemberSum));

    // Step 5: Compute essential expenses + progressive additional costs (zero double-counting!)
    const adultCount = members.filter((m) => m.age >= 18).length;
    const childCount = members.length - adultCount;
    const workerCount = members.filter((m) => m.employedAtId).length;
    const studentCount = members.filter((m) => m.age <= 17).length;

    const requiredFoodCost = Math.round(
      (adultCount * SOCIAL_CONFIG.foodCostAdult + childCount * SOCIAL_CONFIG.foodCostChild) *
        foodSupply.localPriceMultiplier,
    );
    const otherEssentialsCost = members.length * SOCIAL_CONFIG.otherEssentialsPerMember;

    const housingCost = computeHouseholdHousingCost({
      tile: homeTile,
      occupancyMode: hh.occupancyMode,
      housingDeficit,
      memberCount: members.length,
      hasHousingSubsidyPolicy,
      householdIncome: totalIncome,
    });
    hh.monthlyRent = housingCost;
    hh.housingCost = housingCost;

    // Energy + water (lower if municipal infra is absent so we don't bill full utility when unpowered)
    const utilityFactor = homeTile
      ? (homeTile.hasPower ? 0.55 : 0.15) + (homeTile.hasWater ? 0.45 : 0.15)
      : 0.25;
    const energyAndWaterExpense = Math.round(
      members.length * SOCIAL_CONFIG.energyWaterPerMember * utilityFactor,
    );

    // Public transit budget & bus stops reduce commuting out-of-pocket cost
    const transitRelief = Math.max(0.68, Math.min(1.15, 1.18 - economy.budgetTransit * 0.22));
    const transportExpense = Math.round(
      workerCount * SOCIAL_CONFIG.transportBasePerWorker * transitRelief,
    );

    // Public health & education coverage reduce out-of-pocket medical & school expenses
    const healthCov = homeTile ? homeTile.healthCoverage : 40;
    const eduCov = homeTile ? homeTile.educationCoverage : 40;
    const healthExpense = Math.round(
      members.length *
        SOCIAL_CONFIG.healthBasePerMember *
        Math.max(0.35, 1.15 - (healthCov / 100) * 0.65 - (economy.budgetHealth - 1) * 0.2),
    );
    const educationExpense = Math.round(
      studentCount *
        SOCIAL_CONFIG.educationBasePerStudent *
        Math.max(0.25, 1.05 - (eduCov / 100) * 0.7 - (hasFullTimeSchoolBill ? 0.25 : 0)),
    );

    const essentialExpenses =
      requiredFoodCost +
      otherEssentialsCost +
      housingCost +
      energyAndWaterExpense +
      transportExpense +
      healthExpense +
      educationExpense;

    if (alreadyProcessedThisPeriod) {
      // Idempotency guard: do not re-apply cashflows, reserve changes, debt interest, or history for same year-month
      continue;
    }

    if (!syncOnly) {
      anyProcessed = true;
      hh.lastProcessedPeriodKey = periodKey;
    }

    // Step 6: Priority resource allocation (Income + Cash Benefits + Reserves)
    // Food Aid is earmarked specifically for food; cash benefits + income + reserves cover everything else.
    const cashAvailable = totalIncome + cashBenefits + startingReserves;
    let remainingCash = cashAvailable;

    // 6a. Food (Food Aid covers first, remainder from cash)
    const foodNeedAfterAid = Math.max(0, requiredFoodCost - foodAid);
    const paidFoodFromCash = Math.min(remainingCash, foodNeedAfterAid);
    remainingCash -= paidFoodFromCash;
    const totalPaidFood = Math.min(requiredFoodCost, foodAid + paidFoodFromCash);
    const unmetFood = Math.max(0, requiredFoodCost - totalPaidFood);

    // 6b. Energy, water & basic essentials
    const basicUtilitiesNeed = energyAndWaterExpense + otherEssentialsCost;
    const paidUtilities = Math.min(remainingCash, basicUtilitiesNeed);
    remainingCash -= paidUtilities;
    const unmetUtilities = Math.max(0, basicUtilitiesNeed - paidUtilities);

    // 6c. Housing
    const paidHousing = Math.min(remainingCash, housingCost);
    remainingCash -= paidHousing;
    const unmetHousing = Math.max(0, housingCost - paidHousing);

    // 6d. Transport, health & education
    const supportServicesNeed = transportExpense + healthExpense + educationExpense;
    const paidSupport = Math.min(remainingCash, supportServicesNeed);
    remainingCash -= paidSupport;
    const unmetSupport = Math.max(0, supportServicesNeed - paidSupport);

    const unmetExpenses = unmetFood + unmetUtilities + unmetHousing + unmetSupport;

    // Step 9: Distinguish arrears (unpaid housing/utilities) vs formal debt
    let arrears = Math.max(0, Math.round(hh.arrears ?? 0));
    let debt = Math.max(0, Math.round(hh.debt ?? 0));

    if (!syncOnly) {
      // Interest on existing formal debt
      if (debt > 0) {
        debt = Math.round(debt * (1 + SOCIAL_CONFIG.monthlyDebtInterestRate));
      }
      // New unpaid housing/utility obligations create arrears (NOT magic free cash!)
      const newArrears = unmetHousing + unmetUtilities;
      if (newArrears > 0) {
        arrears += newArrears;
      }
      // Prolonged high arrears roll partially into formal debt
      if (arrears > Math.max(1200, housingCost * 2)) {
        const rolled = Math.round(arrears * SOCIAL_CONFIG.arrearsToFormalDebtRatio);
        arrears -= rolled;
        debt += rolled;
      }

      // Service arrears and formal debt if positive cash remains
      if (remainingCash > 0 && (arrears > 0 || debt > 0)) {
        const serviceBudget = Math.round(remainingCash * SOCIAL_CONFIG.debtServiceMaxShareOfSurplus);
        const payArrears = Math.min(arrears, serviceBudget);
        arrears -= payArrears;
        remainingCash -= payArrears;

        const leftService = Math.max(0, serviceBudget - payArrears);
        const payDebt = Math.min(debt, leftService);
        debt -= payDebt;
        remainingCash -= payDebt;
      }
    }

    // Progressive non-essential spending ONLY out of remaining surplus after essentials & debt service
    const monthlySurplusAfterEssentials = Math.max(0, remainingCash - startingReserves);
    const provisionalClass = classifySocioeconomicTier(
      (totalIncome + totalBenefits) / members.length,
      hh.vulnerabilityScore ?? 35,
    );
    const discretionaryRate = SOCIAL_CONFIG.discretionarySpendRateByClass[provisionalClass];
    const nonEssentialExpenses =
      monthlySurplusAfterEssentials > 0
        ? Math.min(
            remainingCash,
            Math.round(monthlySurplusAfterEssentials * discretionaryRate),
          )
        : 0;
    remainingCash = Math.max(0, remainingCash - nonEssentialExpenses);

    // Step 7: Update reserves cleanly
    const endingReserves = syncOnly ? startingReserves : Math.max(0, Math.round(remainingCash));
    const monthlyBalance = totalIncome + totalBenefits - (essentialExpenses + nonEssentialExpenses);

    // Update household base financial fields
    hh.totalIncome = totalIncome;
    hh.socialBenefits = totalBenefits;
    hh.reserves = endingReserves;
    hh.foodExpense = requiredFoodCost;
    hh.energyAndWaterExpense = energyAndWaterExpense;
    hh.transportExpense = transportExpense;
    hh.healthExpense = healthExpense;
    hh.educationExpense = educationExpense;
    hh.essentialExpenses = essentialExpenses;
    hh.nonEssentialExpenses = nonEssentialExpenses;
    hh.monthlyBalance = monthlyBalance;
    hh.unmetExpenses = unmetExpenses;
    hh.arrears = arrears;
    hh.debt = debt;
    hh.assistanceProgramIds = allocation?.programs ?? [];
    hh.waitingForAssistance = allocation?.waiting ?? false;
    hh.unmetDemandPriority = allocation?.priorityScore ?? 0;

    // Step 10: Food security evaluation & gradual citizen consequences
    const prevFoodState = hh.foodSecurityState ?? 'segura';
    const foodEval = evaluateHouseholdFoodSecurity({
      household: hh,
      members,
      requiredFoodCost,
      paidFoodCost: totalPaidFood,
      foodAidReceived: foodAid,
      foodSupply,
      hasFullTimeSchoolBill,
    });
    hh.foodSecurityScore = foodEval.score;
    hh.foodSecurityState = foodEval.state;
    hh.foodInsecurityMonths = foodEval.insecurityMonths;

    // Step 11: Social vulnerability evaluation
    const perCapitaResources = (totalIncome + totalBenefits) / members.length;
    const vulnEval = evaluateHouseholdVulnerability({
      household: hh,
      members,
      perCapitaTotalResources: perCapitaResources,
      essentialExpenses,
      housingCost,
      unmetExpenses,
      foodSecurityScore: foodEval.score,
      homeTile,
      politics,
    });
    hh.vulnerabilityScore = vulnEval.score;
    hh.vulnerabilityLevel = vulnEval.level;
    hh.socioeconomicClass = classifySocioeconomicTier(perCapitaResources, vulnEval.score);

    // Step 12: Sync member financials, purchasing power, patrimony & history
    const perMemberReserve = Math.round(endingReserves / members.length);
    const perMemberExpenses = Math.round((essentialExpenses + nonEssentialExpenses) / members.length);
    const perMemberBenefit = Math.round(totalBenefits / members.length);
    const perMemberDebt = Math.round((debt + arrears) / members.length);
    const purchasingPower = Math.max(
      5,
      Math.min(
        100,
        Math.round(
          ((totalIncome + totalBenefits) / Math.max(1, essentialExpenses)) * 52 +
            Math.min(25, endingReserves / 220) -
            Math.min(20, perMemberDebt / 300),
        ),
      ),
    );
    const consumptionCapacity = Math.max(
      4,
      Math.min(100, Math.round(purchasingPower * 0.75 + (nonEssentialExpenses / 400) * 15)),
    );
    const homeEquity =
      hh.occupancyMode === 'propria' && homeTile
        ? Math.round((homeTile.landValue * 1.4) / members.length)
        : hh.occupancyMode === 'financiada' && homeTile
          ? Math.round((homeTile.landValue * 0.45) / members.length)
          : 0;

    for (const m of members) {
      const mIncome = getCitizenEffectivePersonalIncome(m);
      m.balance = perMemberReserve;
      m.benefitsReceived = perMemberBenefit;
      m.monthlyExpenses = perMemberExpenses;
      m.debt = Math.round(debt / members.length);
      m.arrears = Math.round(arrears / members.length);
      m.purchasingPower = purchasingPower;
      m.consumptionCapacity = consumptionCapacity;
      m.patrimony = Math.max(0, perMemberReserve + homeEquity - perMemberDebt);
      m.vulnerabilityScore = vulnEval.score;
      m.vulnerabilityLevel = vulnEval.level;
      applyFoodSecurityEffectsToMember(m, foodEval.score, foodEval.state, foodEval.insecurityMonths);

      if (!syncOnly) {
        if (!m.financialHistory) m.financialHistory = [];
        const eventSummary =
          totalBenefits > 0 && allocation?.programs.includes('auxilio_alimentar')
            ? 'Recebeu apoio de programa social municipal.'
            : unmetExpenses > 0
              ? 'Orçamento familiar não cobriu todos os essenciais.'
              : monthlyBalance >= 0
                ? 'Fechamento mensal com saldo positivo.'
                : 'Uso de reservas para fechar despesas do mês.';
        m.financialHistory.push({
          day,
          month,
          year,
          income: mIncome,
          benefits: perMemberBenefit,
          expenses: perMemberExpenses,
          balance: perMemberReserve,
          debt: m.debt + (m.arrears ?? 0),
          event: eventSummary,
        });
        if (m.financialHistory.length > 12) {
          m.financialHistory = m.financialHistory.slice(-12);
        }

        // Life event milestones on meaningful socioeconomic transitions
        if (
          (foodEval.state === 'inseguranca_grave' || foodEval.state === 'inseguranca_moderada') &&
          prevFoodState === 'segura'
        ) {
          recordCitizenLifeEvent(m, {
            day,
            month,
            year,
            category: 'economia',
            text: 'Família entrou em situação de insegurança alimentar.',
          });
        } else if (foodEval.state === 'segura' && prevFoodState !== 'segura') {
          recordCitizenLifeEvent(m, {
            day,
            month,
            year,
            category: 'economia',
            text: 'Família recuperou segurança alimentar no mês.',
          });
        } else if ((m.unemploymentMonths ?? 0) === 3) {
          recordCitizenLifeEvent(m, {
            day,
            month,
            year,
            category: 'trabalho',
            text: 'Completou 3 meses em busca de recolocação profissional.',
          });
        }
      }
    }

    hh.happiness = Math.round(members.reduce((acc, m) => acc + m.happiness, 0) / members.length);

    if (!syncOnly) {
      if (!hh.financialHistory) hh.financialHistory = [];
      hh.financialHistory.push({
        day,
        month,
        year,
        totalIncome,
        socialBenefits: totalBenefits,
        essentialExpenses,
        nonEssentialExpenses,
        housingCost,
        reserves: endingReserves,
        unmetExpenses,
        arrears,
        debt,
        foodSecurityScore: foodEval.score,
        vulnerabilityScore: vulnEval.score,
      });
      if (hh.financialHistory.length > 12) {
        hh.financialHistory = hh.financialHistory.slice(-12);
      }
    }
  }

  return {
    households: nonEmptyHouseholds,
    assistanceSummary: assistanceBatch.summary,
    processedNewPeriod: anyProcessed,
  };
}
