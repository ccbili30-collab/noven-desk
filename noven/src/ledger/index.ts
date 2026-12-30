/**
 * [设计意图] 这里只处理项目登记、授权和磁盘内容。读取文件和项目清单无需加载
 * 画布布置、废纸篓操作、项目搬家或工具注册。需要协调多处引用的操作由 workspace 入口提供。
 * 每个入口只公开调用方实际用到的能力，内部搬移和回滚步骤不可单独调用。
 */
export { DEFAULT_PROJECT_NAME } from './app-paths.ts'
export {
  awaitingFirstProject, bindingsDir, dirExists, ensureMiscProject, isMiscProjectRoot, ledgerDir, loadRegistry, normalizeRoot,
  projectRootPath, readLedgerText, readLegacyText, readMarker, registerProject, renameProject,
  resolveAppHome, resolveProjectsRoot, unregisterProject, writeMarker, registryRow,
} from './registry.ts'
export {
  mountedProjects, projectPointers, projectUnmounted, containsOtherProjects, assertMovableDirectory, projectDetails, projectAt,
  mountProject, unmountProject, changeProjectTitle,
} from './host-projects.ts'
export {
  requestProject, requireSessionProject, targetsProjectRecord, isAuthorizedProjectRoot, assertInsideDirReal, readProjectFile,
} from './workspace-auth.ts'
export { workspaceMode, requireAgentWrite } from './agent-policy.ts'

export {
  insideDirectory, withStorageQueue, invalidEntry, occupiedEntry, entryInfo, projectEntry, fileIdentityScope, projectDirectoryId,
  projectFileId, projectParts, projectName, checkedDirectory, readProjectText, replaceProjectText, type AuthorizePublication, type AuthorizeMove,
  createProjectBytes, createProjectFile, moveProjectEntry, suffixedName, PROJECT_EXCLUSIONS,
} from './project-files.ts'
export { withProjectLock, withProjectStage, sanitizeDirName, vacantFolder } from './project-mutations.ts'
export {
  SelectionChanged, checkedProjectEntry, documentIdentity, workIdentity, readOriginalFile, readOriginalRange,
  readDocumentText, saveDocumentText, retainDocumentOnEdit,
} from './document-identity.ts'
export { readDeclaration, editDeclaration, prepareChildChange, deskCandidates } from './directory-meta.ts'
export { workspaceParent } from './workspace-parent.ts'
export { workspaceInventory, createInventoryReader, type InventoryRow } from './workspace-inventory.ts'
export { checkNewLinks } from './link-targets.ts'
export {
  readProjectImage, storeDataUrlToMedia, decodeProjectImage, storeProjectMedia, withProjectMedia,
  projectMediaPaths, mediaLocator,
} from './project-media.ts'
export { serveBundledSite, webAssetType, type WebServerLike } from './web-assets.ts'
export { requestFields } from './request-body.ts'
export { readMediaRange } from './media-range.ts'
export { zipEntries, readZip, writeZip, type ZipEntry } from './zip.ts'
