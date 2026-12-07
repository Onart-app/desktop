import { authored } from '../http/remote-guard.ts';

import type { BoardRoutes } from '../board.ts';
import type { ApiContract } from '@onart/contracts';
import type { implement } from '@orpc/server';

/** The implementer `createRouter` builds the router from. */
type Implementer = ReturnType<typeof implement<ApiContract>>;

/** The handlers of the `board` group: each only calls its use case; `createRouter` spreads them into the router. */
export const boardRouter = (os: Implementer, deps: BoardRoutes) => ({
  board: {
    get: os.board.get.handler(({ input }) => deps.getBoard(input)),
    place: os.board.place.handler(({ input, context }) =>
      deps.placeBoard(authored(input, context)),
    ),
    unplace: os.board.unplace.handler(({ input }) => deps.unplaceBoard(input)),
    note: {
      add: os.board.note.add.handler(({ input, context }) =>
        deps.addBoardNote(authored(input, context)),
      ),
      edit: os.board.note.edit.handler(({ input }) => deps.editBoardNote(input)),
      delete: os.board.note.delete.handler(({ input }) => deps.deleteBoardNote(input)),
    },
  },
});
