<script setup lang="ts">
import { CEngineLogo, CIcon, CProviderLogo } from '../../../shared/ui/index.ts';
import type { IconName } from '../../../shared/ui/index.ts';

import type { Provider } from '@onart/contracts';

/**
 * `<c-credit-row name="ComfyUI" license="GPL-3.0" url="https://…" gives="Рушій…" />` — one row of «Подяки»: the project or
 * package (600), its licence (tertiary) and, when it has a page, the whole row is the link that opens it in a new tab, with the
 * external-link mark at its end. `gives` is a second line on what the project does for Onart (the projects at the top, the repository's
 * address in the project block); the long list below has none. `provider` puts a catalog provider's logo (`c-provider-logo`) in the same place, with no tile. `icon` puts a mark before the name (the call to star the repository) on a
 * square tile of a quiet control's fill, centred on the name and its line. The licence stands in a column of its own across the name's and
 * the line's rows, so it shares the centre of the link mark at its end. A row of a service or an address has no `license`. Nothing is cut: a long name or licence
 * wraps, and in a narrow row (a phone) the licence and the mark stay at the end of the name's line and the gives line takes the full width under them.
 */
defineProps<{
  name: string;
  /** Weight 400 for the name: the long list of packages reads lighter than the projects (600). */
  light?: boolean | undefined;
  /** The licence; a service or an address has none. */
  license?: string | undefined;
  /** The page the row opens; a row without one is plain text. */
  url?: string | undefined;
  /** What it gives Onart, one line. */
  gives?: string | undefined;
  /** A mark before the name. */
  icon?: IconName | undefined;
  /** The mark of a local engine before the name, as the engine block draws it (instead of `icon`; no tile). */
  engine?: 'comfy' | 'llama' | undefined;
  /** The mark of a catalog's provider before the name, as the catalog cards draw it (instead of `icon`; no tile). */
  provider?: Provider | undefined;
}>();
</script>

<template>
  <component
    :is="url === undefined ? 'div' : 'a'"
    class="c-credit-row"
    :class="{
      'c-credit-row_link': url !== undefined,
      'c-credit-row_light': light === true,
      'c-credit-row_icon': icon !== undefined || provider !== undefined || engine !== undefined,
    }"
    :href="url"
    :target="url === undefined ? undefined : '_blank'"
    :rel="url === undefined ? undefined : 'noopener noreferrer'"
  >
    <span v-if="engine !== undefined" class="c-credit-row__slot"
      ><c-engine-logo :engine="engine"
    /></span>
    <span v-else-if="provider !== undefined" class="c-credit-row__slot"
      ><c-provider-logo :provider="provider" :tip="false"
    /></span>
    <span v-else-if="icon !== undefined" class="c-credit-row__tile"><c-icon :name="icon" /></span>
    <span class="c-credit-row__name">{{ name }}</span>
    <span v-if="license !== undefined" class="c-credit-row__license">{{ license }}</span>
    <c-icon v-if="url !== undefined" class="c-credit-row__mark" name="external-link" />
    <span v-if="gives !== undefined" class="c-credit-row__gives">{{ gives }}</span>
  </component>
</template>

<style lang="sass" scoped>
// a name and a licence side by side; the licence keeps at most 55 % of the row and, like the name, wraps instead of being cut. It spans the
// name's and the line's rows, as the mark does, so both stand on the row's centre
.c-credit-row
  display: grid
  grid-template-areas: "name license" "gives license"
  grid-template-columns: minmax(0, 1fr) fit-content(55%)
  column-gap: space(2)
  align-items: center
  +page-padding
  +transition(background-color)

.c-credit-row_link
  grid-template-areas: "name license mark" "gives license mark"
  grid-template-columns: minmax(0, 1fr) fit-content(55%) size(icon-btn)
  +hover-layer

.c-credit-row_link:focus-visible
  +focus-ring(true)

// a row with a tile before the name: the tile takes both lines' left, the second line stands under the name
.c-credit-row_icon
  grid-template-areas: "icon name license" "icon gives license"
  grid-template-columns: size(icon-btn) minmax(0, 1fr) fit-content(55%)

.c-credit-row_icon.c-credit-row_link
  grid-template-areas: "icon name license mark" "icon gives license mark"
  grid-template-columns: size(icon-btn) minmax(0, 1fr) fit-content(55%) size(icon-btn)

// the square tile: a quiet control's fill under a white mark
.c-credit-row__tile
  grid-area: icon
  +icon-tile(size(icon-btn))

// the icon column holds a logo centred on the tile's centre; the column, not the logo, is the row's left line
.c-credit-row__slot
  grid-area: icon
  display: flex
  align-items: center
  justify-content: center

.c-credit-row__name
  grid-area: name
  overflow-wrap: anywhere
  +text(value)

// the long list reads lighter than the projects
.c-credit-row_light .c-credit-row__name
  font-weight: fw(regular)

.c-credit-row__license
  grid-area: license
  overflow-wrap: anywhere
  +text(hint)

.c-credit-row__mark
  grid-area: mark
  justify-self: center
  +tone(3, icon)

// the line on what the project gives takes the whole row under the name
.c-credit-row__gives
  grid-area: gives
  overflow-wrap: anywhere
  +text(label)

// a row too narrow for the line beside the licence (a phone): the licence and the mark stay at the end of the name's line, on its centre,
// and the line on what the project gives takes the full width under them; the columns are the wide row's
+container-below(panel, card-stack)
  .c-credit-row
    grid-template-areas: "name license" "gives gives"
  .c-credit-row_link
    grid-template-areas: "name license mark" "gives gives gives"
  .c-credit-row_icon
    grid-template-areas: "icon name license" "icon gives gives"
  .c-credit-row_icon.c-credit-row_link
    grid-template-areas: "icon name license mark" "icon gives gives gives"
</style>
