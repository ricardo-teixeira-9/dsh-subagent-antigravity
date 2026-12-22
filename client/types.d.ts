/**
 * Type declaration for the `react-dom` platform seed.
 *
 * The DSH web shell exposes `react`, `react-dom`, and `react-dom/client` as
 * module-system seed words (see dsh-web-frontend's staticModules factory).
 * Client plugin bundles mark them as build externals and require() them at
 * runtime, so the plugin never installs or bundles react-dom itself.
 *
 * This ambient declaration lets `import { createPortal } from 'react-dom'`
 * typecheck against the host's React 19 API surface (the DSH 0.3 web client
 * runs on React 19) without adding a dependency. `@types/react` (a
 * devDependency, `~19.3`) provides the JSX types.
 */
declare module 'react-dom' {
  import type { ReactNode } from 'react'
  /**
   * Renders a React element into `container` (a DOM node), bypassing the
   * component's own DOM parent. Events still bubble through the React tree.
   */
  export function createPortal(children: ReactNode, container: Element): ReactNode
}