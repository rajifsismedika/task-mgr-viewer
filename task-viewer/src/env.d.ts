// Shim untuk plain tsc/LSP; vue-tsc memaksa definisinya sendiri untuk .vue.
declare module '*.vue' {
  import type { DefineComponent } from 'vue'
  const component: DefineComponent<Record<string, unknown>, Record<string, unknown>, unknown>
  export default component
}
