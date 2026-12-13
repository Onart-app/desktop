import { RoomSchema } from '@onart/contracts';

import type { ModelMemory, ReportMemory, ReportRoom } from '@onart/contracts';

/**
 * A room as the report holds it: the figures the gate judged (need, free, holders, note) and nothing else. A value that is not a
 * room gives undefined, so a stored refusal of another shape lists no room.
 */
export const reportRoomOf = (room: unknown): ReportRoom | undefined => {
  const parsed = RoomSchema.safeParse(room);
  if (!parsed.success) return undefined;
  const { needMb, freeMb, holders, note } = parsed.data;
  return { needMb, freeMb, holders, ...(note === undefined ? {} : { note }) };
};

/**
 * The studio's memory status cut to what a cause is read from: the totals and what is free, who holds them, and each part's
 * name, place and sizes. The part's file and key, the processes' ids and the failures' messages stay out: they may name a path.
 */
export const reportMemoryOf = (status: ModelMemory): ReportMemory => ({
  at: status.at,
  fresh: status.fresh,
  gpu:
    status.gpu === null
      ? null
      : {
          totalMb: status.gpu.totalMb,
          freeMb: status.gpu.freeMb,
          onartMb: status.gpu.onartMb,
          othersMb: status.gpu.othersMb,
          holders: status.gpu.holders,
        },
  ram:
    status.ram === null
      ? null
      : {
          totalMb: status.ram.totalMb,
          freeMb: status.ram.freeMb,
          onartMb: status.ram.onartMb,
          modelsMb: status.ram.modelsMb,
          othersMb: status.ram.othersMb,
          holders: status.ram.holders,
        },
  engine: status.engine?.state ?? null,
  parts: status.parts.map((part) => {
    const room = part.room === undefined ? undefined : reportRoomOf(part.room);
    return {
      role: part.role,
      name: part.name,
      state: part.state,
      place: part.place,
      sizeMb: part.sizeMb,
      vramMb: part.vramMb,
      ramMb: part.ramMb,
      inUse: part.use !== null,
      ...(room === undefined ? {} : { room }),
      ...(part.error === undefined ? {} : { errorCode: part.error.code }),
    };
  }),
});
