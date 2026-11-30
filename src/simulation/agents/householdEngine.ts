import { BUILDING_CATALOG, CitizenAgent, Household, TileData } from '../../types/game';
import { tileKey } from '../navigation/obstacleSystem';
import { recordCitizenLifeEvent } from './citizenHistory';

const SURNAMES = [
  'Silva',
  'Santos',
  'Oliveira',
  'Souza',
  'Pereira',
  'Costa',
  'Rodrigues',
  'Almeida',
  'Nascimento',
  'Lima',
  'Araújo',
  'Fernandes',
  'Carvalho',
  'Gomes',
  'Martins',
  'Rocha',
];

export function getResidenceCapacity(tile: TileData): number {
  const b = tile.building;
  if (!b) return 0;
  if (b.constructionStage && b.constructionStage !== 'operational') return 0;
  const def = BUILDING_CATALOG[b.type];
  if (!def || def.category !== 'residential' || def.housingCapacity <= 0) return 0;
  const levelMult = b.level === 1 ? 1 : b.level === 2 ? 1.3 : 1.65;
  return Math.max(2, Math.round((def.housingCapacity * levelMult) / 8));
}

export interface ReconcileHouseholdsOptions {
  includeUnhoused?: boolean;
}

/**
 * Reconciles Household entities & strictly enforces residential capacity limits.
 * Never allows a building to hold more citizen agents than its capacity permits.
 * Preserves persistent household financial state & family groupings, optionally emitting
 * unhoused households (`occupancyMode: 'sem_moradia'`) when `includeUnhoused` is enabled.
 */
export function reconcileHouseholds(
  tiles: TileData[],
  citizens: CitizenAgent[],
  existingHouseholds: Household[],
  day = 1,
  year = 1,
  options: ReconcileHouseholdsOptions = {},
  month = 1,
): Household[] {
  const { includeUnhoused = false } = options;
  const residences = new Map<string, { tile: TileData; cap: number; currentIds: string[] }>();

  for (const tile of tiles) {
    const cap = getResidenceCapacity(tile);
    if (cap > 0 && tile.building) {
      residences.set(tile.building.id, { tile, cap, currentIds: [] });
    }
  }

  const existingById = new Map(existingHouseholds.map((h) => [h.id, h]));

  // First pass: validate existing citizen -> residence links strictly while preserving family householdId
  for (const c of citizens) {
    const hadPreviousResidence = Boolean(c.residenceBuildingId);
    let validRes = c.residenceBuildingId ? residences.get(c.residenceBuildingId) : undefined;
    if (!validRes && c.homeTileKey) {
      for (const entry of residences.values()) {
        if (tileKey(entry.tile.x, entry.tile.z) === c.homeTileKey) {
          validRes = entry;
          break;
        }
      }
    }

    if (validRes && validRes.currentIds.length < validRes.cap) {
      validRes.currentIds.push(c.id);
      c.residenceBuildingId = validRes.tile.building!.id;
      c.homeTileKey = tileKey(validRes.tile.x, validRes.tile.z);
    } else {
      c.residenceBuildingId = null;
      c.homeTileKey = null;
      if (hadPreviousResidence) {
        recordCitizenLifeEvent(c, {
          day,
          month,
          year,
          category: 'moradia',
          text: 'Perdeu moradia após demolição ou redução de vagas.',
        });
      }
    }
  }

  // Second pass: assign unhoused citizens to available residence capacity (keeping families together when possible)
  for (const c of citizens) {
    if (c.residenceBuildingId) continue;

    // Prefer a residence where a family member already lives with remaining capacity
    let preferredResId: string | null = null;
    if (c.householdId) {
      for (const other of citizens) {
        if (other.id !== c.id && other.householdId === c.householdId && other.residenceBuildingId) {
          const entry = residences.get(other.residenceBuildingId);
          if (entry && entry.currentIds.length < entry.cap) {
            preferredResId = other.residenceBuildingId;
            break;
          }
        }
      }
    }

    const assignToRes = (bId: string, res: { tile: TileData; cap: number; currentIds: string[] }) => {
      res.currentIds.push(c.id);
      c.residenceBuildingId = bId;
      c.homeTileKey = tileKey(res.tile.x, res.tile.z);
      c.needs.housing = Math.max(c.needs.housing, 72);
      recordCitizenLifeEvent(c, {
        day,
        month,
        year,
        category: 'moradia',
        text: 'Mudou-se para nova moradia no bairro.',
      });
    };

    if (preferredResId) {
      const res = residences.get(preferredResId)!;
      assignToRes(preferredResId, res);
      continue;
    }

    for (const [bId, res] of residences.entries()) {
      if (res.currentIds.length < res.cap) {
        assignToRes(bId, res);
        break;
      }
    }
    if (!c.residenceBuildingId) {
      c.needs.housing = Math.min(c.needs.housing, 25);
    }
  }

  // Group into Households (1-3 members sharing a residence or family unit)
  const householdMap = new Map<string, Household>();

  for (const c of citizens) {
    const surname = c.name.split(' ').slice(-1)[0] || SURNAMES[0];
    if (!c.residenceBuildingId) {
      if (!includeUnhoused) {
        continue;
      }

      let unhousedHh: Household | undefined;
      if (c.householdId) {
        const candidate = householdMap.get(c.householdId) ?? existingById.get(c.householdId);
        if (candidate && candidate.memberIds.length < 3) {
          const existingInMap = householdMap.get(candidate.id);
          if (existingInMap) {
            unhousedHh = existingInMap;
            if (!unhousedHh.memberIds.includes(c.id)) unhousedHh.memberIds.push(c.id);
          } else {
            unhousedHh = {
              ...candidate,
              residenceBuildingId: null,
              homeTileKey: null,
              occupancyMode: 'sem_moradia',
              monthlyRent: 0,
              housingCost: 0,
              memberIds: [c.id],
            };
          }
        }
      }

      if (!unhousedHh) {
        const hhId = c.householdId || `hh_unhoused_${c.id}`;
        unhousedHh = {
          id: hhId,
          surname,
          residenceBuildingId: null,
          homeTileKey: null,
          memberIds: [c.id],
          monthlyRent: 0,
          housingCost: 0,
          occupancyMode: 'sem_moradia',
          happiness: c.happiness,
        };
      }
      householdMap.set(unhousedHh.id, unhousedHh);
      c.householdId = unhousedHh.id;
      continue;
    }

    // Check if an existing household in the same building (or re-housed family) can host this citizen (max 3 per family unit)
    let assignedHh: Household | undefined;
    if (c.householdId) {
      const inMap = householdMap.get(c.householdId);
      if (inMap && inMap.residenceBuildingId === c.residenceBuildingId && inMap.memberIds.length < 3) {
        assignedHh = inMap;
        if (!assignedHh.memberIds.includes(c.id)) assignedHh.memberIds.push(c.id);
      } else {
        const prev = existingById.get(c.householdId);
        if (prev && !householdMap.has(prev.id)) {
          assignedHh = {
            ...prev,
            residenceBuildingId: c.residenceBuildingId,
            homeTileKey: c.homeTileKey,
            occupancyMode: prev.occupancyMode === 'sem_moradia' ? 'alugada' : prev.occupancyMode,
            memberIds: [c.id],
          };
        }
      }
    }

    if (!assignedHh) {
      for (const hh of householdMap.values()) {
        if (hh.residenceBuildingId === c.residenceBuildingId && hh.memberIds.length < 3) {
          assignedHh = hh;
          hh.memberIds.push(c.id);
          break;
        }
      }
    }

    if (!assignedHh) {
      const res = residences.get(c.residenceBuildingId)!;
      const hhId = `hh_${c.residenceBuildingId}_${householdMap.size + 1}`;
      assignedHh = {
        id: hhId,
        surname,
        residenceBuildingId: c.residenceBuildingId,
        homeTileKey: c.homeTileKey,
        memberIds: [c.id],
        monthlyRent: Math.round(res.tile.landValue * 0.015),
        happiness: c.happiness,
      };
    }

    householdMap.set(assignedHh.id, assignedHh);
    c.householdId = assignedHh.id;
  }

  for (const hh of householdMap.values()) {
    const members = citizens.filter((m) => hh.memberIds.includes(m.id));
    if (members.length > 0) {
      hh.happiness = Math.round(members.reduce((acc, m) => acc + m.happiness, 0) / members.length);
    }
  }

  return Array.from(householdMap.values());
}
