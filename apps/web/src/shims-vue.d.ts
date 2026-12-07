// The typed linter (typescript-eslint) does not read `.vue` files as modules; vue-tsc does and
// ignores this. Without it every `import X from './X.vue'` is `any` to the linter.
declare module '*.vue' {
  import type { DefineComponent } from 'vue';

  const component: DefineComponent<object, object, unknown>;
  export default component;
}
