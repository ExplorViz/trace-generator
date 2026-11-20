import { CleanedClass, CleanedLandscape, CleanedPackage } from '../../../backend/shared/types';

export type NodeId = string;

/** Indices leading to a package: root package index, then subpackage indices */
export type PackagePath = number[];

export interface LandscapeEditorHandlers {
  onError: (error: string) => void;
  toggleNode: (nodeId: NodeId) => void;
  renameApp: (appIdx: number) => void;
  renamePackage: (appIdx: number, path: PackagePath) => void;
  renameClass: (appIdx: number, path: PackagePath, classIdx: number) => void;
  renameMethod: (appIdx: number, path: PackagePath, classIdx: number, methodIdx: number) => void;
  addRootPackage: (appIdx: number) => void;
  addSubPackage: (appIdx: number, parentPath: PackagePath) => void;
  addClass: (appIdx: number, path: PackagePath) => void;
  addMethod: (appIdx: number, path: PackagePath, classIdx: number) => void;
  deleteApp: (appIdx: number) => void;
  deletePackage: (appIdx: number, path: PackagePath) => void;
  deleteClass: (appIdx: number, path: PackagePath, classIdx: number) => void;
  deleteMethod: (appIdx: number, path: PackagePath, classIdx: number, methodIdx: number) => void;
  movePackage: (
    sourceAppIdx: number,
    sourcePath: PackagePath,
    targetAppIdx: number,
    targetPath: PackagePath | null
  ) => void;
  moveClass: (
    sourceAppIdx: number,
    sourcePath: PackagePath,
    classIdx: number,
    targetAppIdx: number,
    targetPath: PackagePath
  ) => void;
  moveMethod: (
    sourceAppIdx: number,
    sourcePath: PackagePath,
    sourceClassIdx: number,
    methodIdx: number,
    targetAppIdx: number,
    targetPath: PackagePath,
    targetClassIdx: number
  ) => void;
}

export interface AppNodeProps {
  app: CleanedLandscape;
  appIdx: number;
  isExpanded: boolean;
  hasChildren: boolean;
  handlers: LandscapeEditorHandlers;
}

export interface PackageNodeProps {
  pkg: CleanedPackage;
  appIdx: number;
  path: PackagePath;
  namePath: string[];
  depth: number;
  expandedNodes: Set<NodeId>;
  handlers: LandscapeEditorHandlers;
}

export interface ClassNodeProps {
  cls: CleanedClass;
  appIdx: number;
  packagePath: PackagePath;
  packageNamePath: string[];
  classIdx: number;
  expandedNodes: Set<NodeId>;
  handlers: LandscapeEditorHandlers;
}

export interface MethodNodeProps {
  method: string;
  appIdx: number;
  packagePath: PackagePath;
  classIdx: number;
  methodIdx: number;
  handlers: LandscapeEditorHandlers;
}

export interface LandscapeToolbarProps {
  onAddApp: () => void;
  onExpandAll: () => void;
  onCollapseAll: () => void;
  onSaveLandscape: () => void;
  onLoadLandscape: (event: React.ChangeEvent<HTMLInputElement>) => void;
  onLoadPreset?: (presetName: string) => void;
  availablePresets?: Array<{ name: string; filename: string }>;
  isLoadingPresets?: boolean;
}
