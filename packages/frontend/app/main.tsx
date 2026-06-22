import { Provider } from 'jotai'
import { createRoot } from 'react-dom/client'

import { FieldnoteApp } from './FieldnoteApp.tsx'
import { workspaceStore } from './workspace-state.ts'
import { workspaceController } from './workspace-controller.ts'

createRoot(document.getElementById('root')!).render(
  <Provider store={workspaceStore}>
    <FieldnoteApp />
  </Provider>,
)

workspaceController.start()
