import { common } from '../../../common.ts';
import { frameActions } from '../../features/frame-actions.ts';
/** The Ukrainian words of `web/shared/lib/seed-names`: the names the studio seeds or makes, as they were first stored. */
export const seedNames = {
  /** The workspace every install starts with. */
  mainWorkspace: 'Основний',
  /** The project a workspace gets when it would hold none (a number follows when the name is taken). */
  defaultProject: frameActions.collectionLabel,
  /** The anonymous session's workspace and its one project. */
  anonymousWorkspace: common.sideNames.session,
  anonymousProject: 'Сеанс',
  /** The seven built-in negatives, in their order. */
  negatives: {
    general: 'Загальне',
    people: 'Люди',
    objects: 'Предмети',
    landscape: 'Пейзаж',
    graphics: 'Графіка',
    threeD: '3D',
    noText: 'Без тексту',
  },
};
