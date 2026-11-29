import {
  BUILDING_CATALOG,
  CitizenAgent,
  CityIndicators,
  EconomyState,
  MayorObjective,
  TileData,
} from '../../types/game';

function clampProgress(initialValue: number, currentValue: number, targetValue: number): number {
  if (currentValue >= targetValue) return 100;
  const span = targetValue - initialValue;
  if (span <= 0) return currentValue >= targetValue ? 100 : 0;
  const ratio = (currentValue - initialValue) / span;
  return Math.max(0, Math.min(99, Math.round(ratio * 100)));
}

function computeTileMetricsForObjectives(tiles: TileData[], indicators: CityIndicators) {
  let healthBuildings = 0;
  let safetyBuildings = 0;
  let housingCapacityFromTiles = 0;
  let jobsFromTiles = 0;
  let leisureSpaces = 0;

  for (let i = 0; i < tiles.length; i++) {
    const b = tiles[i].building;
    if (!b) continue;
    const def = BUILDING_CATALOG[b.type];
    const mult = b.level === 3 ? 1.75 : b.level === 2 ? 1.35 : 1;
    housingCapacityFromTiles += Math.round(def.housingCapacity * mult);
    jobsFromTiles += Math.round(def.jobsProvided * mult);
    if (b.type === 'posto_saude' || b.type === 'hospital') healthBuildings += 1;
    if (b.type === 'delegacia' || b.type === 'bombeiros') safetyBuildings += 1;
    if (def.category === 'leisure') leisureSpaces += 1;
  }

  return {
    healthBuildings,
    safetyBuildings,
    housingCapacity: Math.max(housingCapacityFromTiles, Math.round(indicators.housingCapacity)),
    jobsTotal: Math.max(jobsFromTiles, Math.round(indicators.jobsTotal)),
    leisureSpaces,
    qualityOfLife: Math.round(indicators.qualityOfLife),
    housingDeficit: Math.round(indicators.housingDeficit),
    unmetHealth: indicators.unmetNeeds?.health ?? 0,
  };
}

export function createInitialMayorObjectives(
  tiles: TileData[],
  indicators: CityIndicators,
  citizens: CitizenAgent[],
): MayorObjective[] {
  const m = computeTileMetricsForObjectives(tiles, indicators);
  const unemployedCitizens = citizens.filter(
    (c) => c.age >= 18 && c.age < 64 && !c.employedAtId,
  ).length;

  const healthTarget = Math.max(1, m.healthBuildings > 0 ? m.healthBuildings : 1);
  const safetyTarget = Math.max(1, m.safetyBuildings > 0 ? m.safetyBuildings : 1);
  const housingTarget = Math.max(520, m.housingCapacity + 80);
  const jobsTarget = Math.max(280, m.jobsTotal + 40);
  const qolTarget = Math.max(78, m.qualityOfLife + 4);

  const defs: Omit<MayorObjective, 'progress' | 'completed'>[] = [
    {
      id: 'obj_health_ubs',
      title: 'Instalar Posto de Saúde (UBS)',
      motivation:
        m.unmetHealth > 0
          ? `${m.unmetHealth} moradores aguardam atendimento médico local no bairro.`
          : 'O Bairro Piloto ainda não possui unidade de saúde própria para atendimento primário.',
      category: 'health',
      initialValue: m.healthBuildings,
      currentValue: m.healthBuildings,
      targetValue: healthTarget,
      estimatedCost: BUILDING_CATALOG.posto_saude.cost,
      consequences: 'Eleva cobertura de saúde, reduz absenteísmo e fortalece a aprovação municipal.',
      rewardClaimed: m.healthBuildings >= healthTarget,
    },
    {
      id: 'obj_safety_precinct',
      title: 'Implantar Delegacia & Guarda Municipal',
      motivation:
        'Ampliar a prevenção urbana antes da expansão do bairro protege moradores e comércios.',
      category: 'infrastructure',
      initialValue: m.safetyBuildings,
      currentValue: m.safetyBuildings,
      targetValue: safetyTarget,
      estimatedCost: BUILDING_CATALOG.delegacia.cost,
      consequences: 'Aumenta segurança local, reduz risco de ocorrências e valoriza imóveis vizinhos.',
      rewardClaimed: m.safetyBuildings >= safetyTarget,
    },
    {
      id: 'obj_housing_expansion',
      title: `Expandir Moradias (${housingTarget} vagas)`,
      motivation:
        m.housingDeficit > 0
          ? `Há déficit imediato de ${m.housingDeficit} vagas habitacionais na cidade.`
          : 'Prepare novas residências conectadas às vias para absorver o crescimento populacional.',
      category: 'housing',
      initialValue: m.housingCapacity,
      currentValue: m.housingCapacity,
      targetValue: housingTarget,
      estimatedCost: BUILDING_CATALOG.casa_media.cost * 2,
      consequences: 'Aumenta a arrecadação de IPTU, evita ocupações irregulares e estabiliza aluguéis.',
      rewardClaimed: m.housingCapacity >= housingTarget && m.housingDeficit === 0,
    },
    {
      id: 'obj_jobs_growth',
      title: `Gerar ${jobsTarget} Postos de Trabalho`,
      motivation:
        unemployedCitizens > 0
          ? `${unemployedCitizens} moradores em idade ativa ainda buscam colocação no bairro.`
          : 'Fortaleça o comércio e os serviços locais para sustentar o emprego formal.',
      category: 'jobs',
      initialValue: m.jobsTotal,
      currentValue: m.jobsTotal,
      targetValue: jobsTarget,
      estimatedCost: BUILDING_CATALOG.padaria.cost + BUILDING_CATALOG.mercado.cost,
      consequences: 'Reduz o desemprego, amplia a renda familiar e eleva a receita de ISS.',
      rewardClaimed: m.jobsTotal >= jobsTarget,
    },
    {
      id: 'obj_quality_of_life',
      title: `Qualidade de Vida em ${qolTarget}%`,
      motivation:
        'Equilibre áreas verdes, serviços essenciais e mobilidade para consolidar o bem-estar urbano.',
      category: 'leisure',
      initialValue: m.qualityOfLife,
      currentValue: m.qualityOfLife,
      targetValue: qolTarget,
      estimatedCost: BUILDING_CATALOG.praca.cost,
      consequences: 'Eleva a felicidade dos cidadãos, atrai novos moradores e aumenta a popularidade.',
      rewardClaimed: m.qualityOfLife >= qolTarget,
    },
  ];

  return defs.map((d) => {
    const completed =
      d.id === 'obj_housing_expansion'
        ? d.currentValue >= d.targetValue && m.housingDeficit === 0
        : d.currentValue >= d.targetValue;
    return {
      ...d,
      progress: completed ? 100 : clampProgress(d.initialValue, d.currentValue, d.targetValue),
      completed,
    };
  });
}

export function reconcileMayorObjectives(
  existing: MayorObjective[] | undefined,
  tiles: TileData[],
  indicators: CityIndicators,
  citizens: CitizenAgent[],
  economy?: EconomyState,
  grantRewards = true,
): {
  objectives: MayorObjective[];
  newlyCompleted: MayorObjective[];
  treasuryReward: number;
  popularityReward: number;
} {
  void economy;
  const base =
    existing && existing.length > 0
      ? existing
      : createInitialMayorObjectives(tiles, indicators, citizens);
  const m = computeTileMetricsForObjectives(tiles, indicators);
  const unemployedCitizens = citizens.filter(
    (c) => c.age >= 18 && c.age < 64 && !c.employedAtId,
  ).length;

  const newlyCompleted: MayorObjective[] = [];
  let treasuryReward = 0;
  let popularityReward = 0;

  const objectives: MayorObjective[] = base.map((obj) => {
    let currentValue = obj.currentValue;
    let motivation = obj.motivation;

    switch (obj.id) {
      case 'obj_health_ubs':
        currentValue = m.healthBuildings;
        if (m.healthBuildings >= obj.targetValue) {
          motivation = 'Rede básica de saúde em operação atendendo os moradores do município.';
        } else if (m.unmetHealth > 0) {
          motivation = `${m.unmetHealth} moradores aguardam atendimento médico local no bairro.`;
        }
        break;
      case 'obj_safety_precinct':
        currentValue = m.safetyBuildings;
        if (m.safetyBuildings >= obj.targetValue) {
          motivation = 'Policiamento preventivo e resposta rápida estruturados na região.';
        }
        break;
      case 'obj_housing_expansion':
        currentValue = m.housingCapacity;
        if (m.housingDeficit > 0) {
          motivation = `Déficit atual de ${m.housingDeficit} vagas exige novas residências conectadas.`;
        } else if (m.housingCapacity >= obj.targetValue) {
          motivation = 'Oferta habitacional atende confortavelmente à demanda da população.';
        }
        break;
      case 'obj_jobs_growth':
        currentValue = m.jobsTotal;
        if (currentValue >= obj.targetValue) {
          motivation = 'Polo de empregos locais consolidado e gerando renda contínua.';
        } else if (unemployedCitizens > 0) {
          motivation = `${unemployedCitizens} moradores em idade ativa ainda buscam colocação no bairro.`;
        }
        break;
      case 'obj_quality_of_life':
        currentValue = m.qualityOfLife;
        if (currentValue >= obj.targetValue) {
          motivation = 'Indicadores de bem-estar e convivência urbana superaram a meta da gestão.';
        }
        break;
      default:
        break;
    }

    const completed =
      obj.id === 'obj_housing_expansion'
        ? currentValue >= obj.targetValue && m.housingDeficit === 0
        : currentValue >= obj.targetValue;
    const progress = completed
      ? 100
      : clampProgress(obj.initialValue, currentValue, obj.targetValue);

    let rewardClaimed = Boolean(obj.rewardClaimed);
    if (completed && !rewardClaimed) {
      rewardClaimed = true;
      if (grantRewards) {
        treasuryReward += 25000;
        popularityReward += 2;
      }
    }

    const updated: MayorObjective = {
      ...obj,
      currentValue,
      motivation,
      progress,
      completed,
      rewardClaimed,
    };

    if (grantRewards && completed && !obj.rewardClaimed) {
      newlyCompleted.push(updated);
    }

    return updated;
  });

  return {
    objectives,
    newlyCompleted,
    treasuryReward,
    popularityReward,
  };
}
