/** Host operations that coordinate a room, its references and the services acting on it. */
export { relocateProject } from './project-relocation.ts'
export { sceneOwner, readSceneSnapshot, AppearanceStoreError } from './scene-storage.ts'
export { duplicateWithReferences } from './workspace-copy.ts'
export { originalPlacement, type OriginalPlacement } from './spatial-placement.ts'
export { moveWithReferences, prepareRoomLayout, type DeskDrop } from './spatial-references.ts'
export { projectTrash } from './project-trash.ts'
export {
  type SpatialReloadScope, notifySpatialReload, onSpatialReload, readSpatialLayoutSnapshot, writeSpatialLayoutJsonAtomic,
} from './spatial-layout.ts'
export { workspaceCanvas } from './desk-actions.ts'

export { selectedDesk, selectedOriginal, workspaceDefaults, type SubmittedWorkspace, type WorkspaceRequest } from './workspace-request.ts'
export { assertWorkspaceGrant, checkWorkspaceRequest, checkSubmittedWorkspace } from './workspace-targets.ts'
export {
  registerSimulatorService, getSimulatorService, registerWorkspaceService, getWorkspaceService, workspaceToolRequest, workspaceAction,
} from './workspace-service.ts'
export { workspaceToolSpecs } from './workspace-tools.ts'
