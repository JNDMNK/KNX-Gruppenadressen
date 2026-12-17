import { orderedPositions, type Plan, type Position } from '@ga-planer/shared';

export interface RoomBlock {
  /** Raum-ID; null für Zentral bzw. „ganzes Geschoss“ */
  id: string | null;
  name: string;
  positions: Position[];
}
export interface FloorBlock {
  id: string;
  name: string;
  blocks: RoomBlock[];
}

/**
 * Gebäude in der Planungsreihenfolge: Zentral, dann Geschosse mit ihren Räumen, zuletzt
 * Räume ohne Geschoss. Für Kunden-Ansicht und Raumbuch.
 */
export function buildingBlocks(
  plan: Pick<Plan, 'floors' | 'rooms' | 'positions'>,
  names: { central: string; wholeFloor: string; otherRooms: string },
): FloorBlock[] {
  const ordered = orderedPositions(plan);
  const byRoom = (id: string) => ordered.filter((p) => p.roomId === id);
  const out: FloorBlock[] = [];
  const central = ordered.filter((p) => !p.roomId && !p.floorId);
  if (central.length) {
    out.push({
      id: 'central',
      name: names.central,
      blocks: [{ id: null, name: '', positions: central }],
    });
  }
  for (const f of plan.floors) {
    const blocks: RoomBlock[] = [];
    const floorLevel = ordered.filter((p) => !p.roomId && p.floorId === f.id);
    if (floorLevel.length) blocks.push({ id: null, name: names.wholeFloor, positions: floorLevel });
    for (const r of plan.rooms.filter((x) => x.floorId === f.id)) {
      blocks.push({ id: r.id, name: r.name, positions: byRoom(r.id) });
    }
    if (blocks.length) out.push({ id: f.id, name: f.name, blocks });
  }
  const floorIds = new Set(plan.floors.map((f) => f.id));
  const loose = plan.rooms.filter((r) => !r.floorId || !floorIds.has(r.floorId));
  if (loose.length) {
    out.push({
      id: 'loose',
      name: names.otherRooms,
      blocks: loose.map((r) => ({ id: r.id, name: r.name, positions: byRoom(r.id) })),
    });
  }
  return out;
}
