/**
 * The workspace look's Material Symbols in the world: a fake Google that lists a few dozen icons and draws every one as a
 * plain shape, never the network. `looks/offline` cuts it (a studio that cannot reach Google: the list kept by an earlier open, else none),
 * `looks/online` restores it.
 */
import type { MaterialGlyph, MaterialIcon } from '@onart/contracts';
import type { Preset } from './presets.ts';

/** The icons the world's Google lists, the most popular first, one per line: the name, its category and the words it is found by (a few carry `flight`, so a search shows the order). */
const LIST = `
flight Transit plane airplane travel flight
rocket_launch Transit space launch flight
airplane_ticket Transit flight travel ticket
flight_takeoff Transit plane departure
flight_land Transit plane arrival
anchor Transit ship sea
sailing Transit boat sea
directions_bike Transit bicycle ride
pets Nature animal paw
spa Nature plant leaf
water_drop Nature rain liquid
local_fire_department Nature flame hot`;

/** The icons the world's Google lists. */
export const WORLD_MATERIAL_ICONS: readonly MaterialIcon[] = LIST.trim()
  .split('\n')
  .map((line) => {
    const [name = '', category = '', ...tags] = line.split(' ');
    return { name, tags, categories: [category] };
  });

/** The drawings the world's Google has of its own (as Google's SVGs read on the 20-unit grid); every other icon of the list is drawn as a plain shape. */
export const WORLD_MATERIAL_GLYPHS: Readonly<Record<string, MaterialGlyph>> = {
  flight: {
    outline:
      'M8.38 11.55L3.38 13.55Q2.82 13.78 2.32 13.44Q1.83 13.1 1.83 12.51V12.02Q1.83 11.74 1.96 11.5Q2.08 11.26 2.31 11.1L8.38 6.92V3.45Q8.38 2.78 8.86 2.31Q9.33 1.83 10 1.83Q10.67 1.83 11.15 2.31Q11.62 2.78 11.62 3.45V6.93L17.7 11.1Q17.92 11.26 18.04 11.5Q18.17 11.75 18.17 12.02V12.51Q18.17 13.1 17.67 13.44Q17.18 13.78 16.62 13.55L11.62 11.55V14.2L13.74 15.68Q13.93 15.79 14.03 15.99Q14.14 16.19 14.14 16.41V16.95Q14.14 17.41 13.78 17.68Q13.42 17.96 12.98 17.82L10 16.92L7.02 17.82Q6.58 17.96 6.22 17.68Q5.86 17.4 5.86 16.95V16.42Q5.86 16.19 5.97 15.99Q6.07 15.79 6.26 15.68L8.38 14.2V11.55Z',
  },
  anchor: {
    outline:
      'M7.55 17.76Q6.28 17.37 5.25 16.65Q4.23 15.93 3.56 14.88Q2.89 13.83 2.89 12.51V10.72Q2.89 10.46 3.13 10.34Q3.38 10.21 3.6 10.41L5.44 11.92Q5.74 12.16 5.76 12.55Q5.79 12.93 5.52 13.2L4.87 13.85Q5.66 14.9 6.73 15.55Q7.81 16.2 9.14 16.37V9.69H7.76Q7.39 9.69 7.14 9.44Q6.89 9.2 6.89 8.83Q6.89 8.47 7.14 8.22Q7.39 7.97 7.75 7.97H9.14V6.97Q8.34 6.71 7.83 6.01T7.31 4.43Q7.31 3.3 8.09 2.52Q8.88 1.73 10 1.73Q11.12 1.73 11.91 2.52Q12.69 3.3 12.69 4.43Q12.69 5.31 12.17 6.01Q11.66 6.71 10.86 6.97V7.97H12.24Q12.61 7.97 12.86 8.21Q13.11 8.46 13.11 8.83Q13.11 9.19 12.86 9.44Q12.61 9.69 12.25 9.69H10.86V16.37Q12.19 16.2 13.27 15.54Q14.34 14.88 15.13 13.83L14.5 13.2Q14.23 12.93 14.25 12.56Q14.26 12.18 14.56 11.92L16.4 10.41Q16.62 10.21 16.87 10.34Q17.11 10.46 17.11 10.72V12.51Q17.11 13.83 16.44 14.88Q15.77 15.93 14.75 16.67Q13.72 17.4 12.46 17.78Q11.2 18.15 10.01 18.15Q8.82 18.15 7.55 17.76ZM10 5.39Q10.41 5.39 10.69 5.11Q10.96 4.84 10.96 4.43Q10.96 4.02 10.69 3.74Q10.41 3.46 10 3.46Q9.59 3.46 9.31 3.74Q9.04 4.02 9.04 4.43Q9.04 4.84 9.31 5.11Q9.59 5.39 10 5.39Z',
  },
};

/** A preset that cuts the fake Google (`offline`) or restores it. */
const reach = (offline: boolean, about: string): Preset => ({
  about,
  run: (world) => {
    world.material.offline(offline);
    return Promise.resolve({ offline });
  },
});

/** The presets of this file (spread into `PRESETS`). */
export const LOOKS_PRESETS: Readonly<Record<string, Preset>> = {
  'looks/offline': reach(
    true,
    'Google cannot be reached: the workspace look picker lists the project’s own icons and says Material is internet-only (set it before the picker is first opened; one opened earlier keeps its list)',
  ),
  'looks/online': reach(
    false,
    'Google can be reached again (the world’s fake lists a dozen Material icons: flight, rocket_launch…)',
  ),
};
