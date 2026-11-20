import React, { useEffect, useRef, useState } from 'react';
import { CleanedClass, CleanedLandscape, CleanedPackage } from '../../backend/shared/types';
import { apiClient } from '../api/client';
import { convertStructureLandscapeToRegular, isStructureLandscape } from '../utils/structure-landscape';
import { AppNode } from './landscape-editor/AppNode';
import { LandscapeToolbar } from './landscape-editor/LandscapeToolbar';
import { LandscapeEditorHandlers, NodeId, PackagePath } from './landscape-editor/types';
import { classNodeId, generateNodeId, packageNodeId, syncAppLists } from './landscape-editor/utils';

interface LandscapeEditorProps {
  landscape: CleanedLandscape[];
  onLandscapeUpdated: (landscape: CleanedLandscape[]) => void;
  onError: (error: string) => void;
}

export function LandscapeEditor({ landscape, onLandscapeUpdated, onError }: LandscapeEditorProps) {
  const [expandedNodes, setExpandedNodes] = useState<Set<NodeId>>(new Set());
  const [localLandscape, setLocalLandscape] = useState<CleanedLandscape[]>(landscape);
  const isInternalUpdateRef = useRef(false);
  const [availablePresets, setAvailablePresets] = useState<Array<{ name: string; filename: string }>>([]);
  const [isLoadingPresets, setIsLoadingPresets] = useState(true);

  // Presets are only loaded once on mount; state is set in promise callbacks only
  useEffect(() => {
    apiClient
      .listPresetLandscapes()
      .then((presets) => {
        setAvailablePresets(presets);
        if (presets.length === 0) {
          console.log('No preset landscapes found');
        } else {
          console.log(`Loaded ${presets.length} preset landscape(s):`, presets.map((p) => p.name).join(', '));
        }
      })
      .catch((err: any) => {
        console.error('Failed to load preset landscapes:', err.message);
        setAvailablePresets([]);
      })
      .finally(() => setIsLoadingPresets(false));
  }, []);

  const loadPreset = async (presetName: string) => {
    try {
      const presetLandscape = await apiClient.loadPresetLandscape(presetName);
      setLocalLandscape(presetLandscape);
      onLandscapeUpdated(presetLandscape);
      setExpandedNodes(new Set());
    } catch (err: any) {
      onError(err.message || 'Failed to load preset landscape');
    }
  };

  React.useEffect(() => {
    // Only update local landscape if the change came from outside (prop change)
    // Skip if it's from an internal user edit (which already updated localLandscape)
    if (!isInternalUpdateRef.current) {
      setLocalLandscape(landscape);
    }
    isInternalUpdateRef.current = false;
  }, [landscape]);

  const toggleNode = (nodeId: NodeId) => {
    setExpandedNodes((prev) => {
      const next = new Set(prev);
      if (next.has(nodeId)) {
        next.delete(nodeId);
      } else {
        next.add(nodeId);
      }
      return next;
    });
  };

  const expandAll = () => {
    const allNodes = new Set<NodeId>();
    localLandscape.forEach((app, appIdx) => {
      allNodes.add(generateNodeId('app', appIdx));
      const collectNodes = (pkg: CleanedPackage, namePath: string[]) => {
        allNodes.add(packageNodeId(appIdx, namePath));
        pkg.subpackages.forEach((subPkg) => collectNodes(subPkg, [...namePath, subPkg.name]));
        pkg.classes.forEach((cls) => {
          allNodes.add(classNodeId(appIdx, namePath, cls.identifier));
        });
      };
      app.rootPackages.forEach((rootPkg) => {
        collectNodes(rootPkg, [rootPkg.name]);
      });
    });
    setExpandedNodes(allNodes);
  };

  const collapseAll = () => {
    setExpandedNodes(new Set());
  };

  const saveLandscape = () => {
    try {
      const jsonString = JSON.stringify(localLandscape, null, 2);
      const blob = new Blob([jsonString], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `landscape-${new Date().toISOString().split('T')[0]}.json`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch (err: any) {
      onError(err.message || 'Failed to save landscape');
    }
  };

  const loadLandscape = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const content = e.target?.result as string;
        const parsed = JSON.parse(content);

        let landscapeData: CleanedLandscape[];

        // Check if this is a structure landscape format
        if (isStructureLandscape(parsed)) {
          // Convert structure format to regular format
          landscapeData = convertStructureLandscapeToRegular(parsed);
        } else if (Array.isArray(parsed)) {
          // Regular landscape format (array of CleanedLandscape)
          landscapeData = parsed;
        } else {
          onError('Invalid landscape file: must be an array or structure landscape format');
          return;
        }

        setLocalLandscape(landscapeData);
        onLandscapeUpdated(landscapeData);
        setExpandedNodes(new Set());
      } catch (err: any) {
        onError(err.message || 'Failed to load landscape file');
      }
    };
    reader.onerror = () => {
      onError('Failed to read landscape file');
    };
    reader.readAsText(file);

    // Reset the input so the same file can be selected again
    event.target.value = '';
  };

  /**
   * Helper function to create or find a package hierarchy from a dot-separated package name.
   * Returns the deepest package and all newly created packages.
   */
  const createPackageHierarchy = (
    parentPackages: CleanedPackage[],
    packageNameParts: string[]
  ): { deepestPackage: CleanedPackage; allCreatedPackages: CleanedPackage[] } => {
    const allCreatedPackages: CleanedPackage[] = [];
    let currentPackages = parentPackages;
    let deepestPackage: CleanedPackage | null = null;

    for (let i = 0; i < packageNameParts.length; i++) {
      const partName = packageNameParts[i];
      let foundPackage = currentPackages.find((pkg) => pkg.name === partName);

      if (!foundPackage) {
        // Create new package
        foundPackage = {
          name: partName,
          classes: [],
          subpackages: [],
        };
        allCreatedPackages.push(foundPackage);
        // Add to current packages array (either parentPackages for root, or deepestPackage.subpackages for nested)
        if (deepestPackage) {
          deepestPackage.subpackages.push(foundPackage);
        } else {
          // This is the first level - add to parentPackages array
          parentPackages.push(foundPackage);
        }
      }

      deepestPackage = foundPackage;
      currentPackages = foundPackage.subpackages;
    }

    if (!deepestPackage) {
      throw new Error('Failed to create package hierarchy');
    }

    return { deepestPackage, allCreatedPackages };
  };

  const updateLocalLandscape = (updated: CleanedLandscape[]) => {
    isInternalUpdateRef.current = true;
    setLocalLandscape(updated);
    onLandscapeUpdated(updated);
  };
  /**
   * Resolve a package by its index path (root package index, then subpackage indices).
   * Index paths are used instead of names so that packages, classes and methods that
   * share a name with another entity are still addressed unambiguously.
   */
  const getPackageAt = (app: CleanedLandscape, path: PackagePath): CleanedPackage | null => {
    let packages = app.rootPackages;
    let pkg: CleanedPackage | null = null;
    for (const idx of path) {
      pkg = packages[idx] ?? null;
      if (!pkg) return null;
      packages = pkg.subpackages;
    }
    return pkg;
  };

  /**
   * Apply a mutation to deep copies of the given apps, re-derive their flat lists and
   * publish the result. The mutation may return an error message to abort the edit.
   */
  const editApps = (appIdxs: number[], mutate: (apps: CleanedLandscape[]) => string | void) => {
    const updated = [...localLandscape];
    const uniqueIdxs = [...new Set(appIdxs)];
    if (uniqueIdxs.some((idx) => updated[idx] === undefined)) {
      onError('Invalid app index');
      return;
    }
    const copies = uniqueIdxs.map((idx) => structuredClone(updated[idx]));
    const error = mutate(appIdxs.map((idx) => copies[uniqueIdxs.indexOf(idx)]));
    if (error) {
      onError(error);
      return;
    }
    uniqueIdxs.forEach((idx, i) => {
      updated[idx] = syncAppLists(copies[i]);
    });
    updateLocalLandscape(updated);
  };

  const promptName = (message: string, defaultValue: string): string | null => {
    const name = prompt(message, defaultValue);
    return name && name.trim() !== '' ? name.trim() : null;
  };

  const renameApp = (appIdx: number) => {
    const newName = promptName('Enter new app name:', localLandscape[appIdx].name);
    if (newName) {
      editApps([appIdx], ([app]) => {
        app.name = newName;
      });
    }
  };

  const renamePackage = (appIdx: number, path: PackagePath) => {
    const pkg = getPackageAt(localLandscape[appIdx], path);
    const newName = pkg && promptName('Enter new package name:', pkg.name);
    if (newName) {
      editApps([appIdx], ([app]) => {
        getPackageAt(app, path)!.name = newName;
      });
    }
  };

  const renameClass = (appIdx: number, path: PackagePath, classIdx: number) => {
    const cls = getPackageAt(localLandscape[appIdx], path)?.classes[classIdx];
    const newName = cls && promptName('Enter new class name:', cls.identifier);
    if (newName) {
      editApps([appIdx], ([app]) => {
        getPackageAt(app, path)!.classes[classIdx].identifier = newName;
      });
    }
  };

  const renameMethod = (appIdx: number, path: PackagePath, classIdx: number, methodIdx: number) => {
    const method = getPackageAt(localLandscape[appIdx], path)?.classes[classIdx]?.methods[methodIdx];
    const newName = method !== undefined && promptName('Enter new method name:', method);
    if (newName) {
      editApps([appIdx], ([app]) => {
        getPackageAt(app, path)!.classes[classIdx].methods[methodIdx] = newName;
      });
    }
  };

  const addRootPackage = (appIdx: number) => {
    const packageName = promptName('Enter root package name:', 'newpackage');
    if (packageName) {
      editApps([appIdx], ([app]) => {
        createPackageHierarchy(app.rootPackages, packageName.split('.'));
      });
    }
  };

  const addSubPackage = (appIdx: number, parentPath: PackagePath) => {
    const packageName = promptName('Enter subpackage name:', 'newsubpackage');
    if (packageName) {
      editApps([appIdx], ([app]) => {
        const parentPkg = getPackageAt(app, parentPath);
        if (!parentPkg) return 'Parent package not found';
        createPackageHierarchy(parentPkg.subpackages, packageName.split('.'));
      });
    }
  };

  const addClass = (appIdx: number, path: PackagePath) => {
    const className = promptName('Enter class name:', 'NewClass');
    if (className) {
      editApps([appIdx], ([app]) => {
        const pkg = getPackageAt(app, path);
        if (!pkg) return 'Package not found';
        pkg.classes.push({ identifier: className, methods: [], parentAppName: app.name });
      });
    }
  };

  const addMethod = (appIdx: number, path: PackagePath, classIdx: number) => {
    const methodName = promptName('Enter method name:', 'newMethod');
    if (methodName) {
      editApps([appIdx], ([app]) => {
        const cls = getPackageAt(app, path)?.classes[classIdx];
        if (!cls) return 'Class not found';
        cls.methods.push(methodName);
      });
    }
  };

  const deleteApp = (appIdx: number) => {
    if (confirm('Are you sure you want to delete this app?')) {
      const updated = localLandscape.filter((_, idx) => idx !== appIdx);
      updateLocalLandscape(updated);
    }
  };

  /** Return the array containing the package at the given path, and the package's index in it */
  const getPackageSlot = (app: CleanedLandscape, path: PackagePath): [CleanedPackage[], number] | null => {
    if (path.length === 0) return null;
    const parent = path.length === 1 ? null : getPackageAt(app, path.slice(0, -1));
    const siblings = parent ? parent.subpackages : path.length === 1 ? app.rootPackages : null;
    const idx = path[path.length - 1];
    if (!siblings || siblings[idx] === undefined) return null;
    return [siblings, idx];
  };

  const deletePackage = (appIdx: number, path: PackagePath) => {
    const pkg = getPackageAt(localLandscape[appIdx], path);
    if (pkg && confirm(`Are you sure you want to delete package "${pkg.name}" and all its contents?`)) {
      editApps([appIdx], ([app]) => {
        const slot = getPackageSlot(app, path);
        if (!slot) return 'Package not found';
        slot[0].splice(slot[1], 1);
      });
    }
  };

  const deleteClass = (appIdx: number, path: PackagePath, classIdx: number) => {
    const cls = getPackageAt(localLandscape[appIdx], path)?.classes[classIdx];
    if (cls && confirm(`Are you sure you want to delete class "${cls.identifier}"?`)) {
      editApps([appIdx], ([app]) => {
        getPackageAt(app, path)!.classes.splice(classIdx, 1);
      });
    }
  };

  const deleteMethod = (appIdx: number, path: PackagePath, classIdx: number, methodIdx: number) => {
    const method = getPackageAt(localLandscape[appIdx], path)?.classes[classIdx]?.methods[methodIdx];
    if (method !== undefined && confirm(`Are you sure you want to delete method "${method}"?`)) {
      editApps([appIdx], ([app]) => {
        getPackageAt(app, path)!.classes[classIdx].methods.splice(methodIdx, 1);
      });
    }
  };

  const movePackage = (
    sourceAppIdx: number,
    sourcePath: PackagePath,
    targetAppIdx: number,
    targetPath: PackagePath | null
  ) => {
    editApps([sourceAppIdx, targetAppIdx], ([sourceApp, targetApp]) => {
      const slot = getPackageSlot(sourceApp, sourcePath);
      if (!slot) return 'Source package not found';
      const packageToMove = slot[0][slot[1]];

      // Resolve the target before removing the source, as removal shifts sibling indices
      const targetPkg = targetPath === null ? null : getPackageAt(targetApp, targetPath);
      if (targetPath !== null && !targetPkg) return 'Target package not found';
      if (targetPkg === packageToMove) return 'Cannot move package into itself';
      const isDescendant = (pkg: CleanedPackage): boolean =>
        pkg.subpackages.some((sub) => sub === targetPkg || isDescendant(sub));
      if (targetPkg && isDescendant(packageToMove)) return 'Cannot move package into its own subpackage';

      slot[0].splice(slot[1], 1);
      (targetPkg ? targetPkg.subpackages : targetApp.rootPackages).push(packageToMove);
    });
  };

  const moveClass = (
    sourceAppIdx: number,
    sourcePath: PackagePath,
    classIdx: number,
    targetAppIdx: number,
    targetPath: PackagePath
  ) => {
    editApps([sourceAppIdx, targetAppIdx], ([sourceApp, targetApp]) => {
      const sourcePkg = getPackageAt(sourceApp, sourcePath);
      const cls = sourcePkg?.classes[classIdx];
      if (!sourcePkg || !cls) return 'Class not found';
      const targetPkg = getPackageAt(targetApp, targetPath);
      if (!targetPkg) return 'Target package not found';
      sourcePkg.classes.splice(classIdx, 1);
      targetPkg.classes.push(cls);
    });
  };

  const moveMethod = (
    sourceAppIdx: number,
    sourcePath: PackagePath,
    sourceClassIdx: number,
    methodIdx: number,
    targetAppIdx: number,
    targetPath: PackagePath,
    targetClassIdx: number
  ) => {
    editApps([sourceAppIdx, targetAppIdx], ([sourceApp, targetApp]) => {
      const sourceClass = getPackageAt(sourceApp, sourcePath)?.classes[sourceClassIdx];
      const targetClass = getPackageAt(targetApp, targetPath)?.classes[targetClassIdx];
      if (!sourceClass) return 'Source class not found';
      if (!targetClass) return 'Target class not found';
      if (sourceClass === targetClass) return;
      const [method] = sourceClass.methods.splice(methodIdx, 1);
      if (method === undefined) return 'Method not found';
      targetClass.methods.push(method);
    });
  };

  const addApp = () => {
    const appName = promptName('Enter app name:', 'newapp');
    if (appName) {
      const defaultClass: CleanedClass = {
        identifier: 'Main',
        methods: ['main'],
        parentAppName: appName,
      };
      const appPackageName = appName.replace(/-/g, '');
      const newApp: CleanedLandscape = {
        name: appName,
        rootPackages: [
          {
            name: 'org',
            classes: [],
            subpackages: [
              {
                name: 'tracegenerator',
                classes: [],
                subpackages: [{ name: appPackageName, classes: [defaultClass], subpackages: [] }],
              },
            ],
          },
        ],
        entryPointFqn: `org.tracegenerator.${appPackageName}.Main`,
        classes: [],
        packages: [],
        methods: [],
      };
      updateLocalLandscape([...localLandscape, syncAppLists(newApp)]);
    }
  };

  const handlers: LandscapeEditorHandlers = {
    onError,
    toggleNode,
    renameApp,
    renamePackage,
    renameClass,
    renameMethod,
    addRootPackage,
    addSubPackage,
    addClass,
    addMethod,
    deleteApp,
    deletePackage,
    deleteClass,
    deleteMethod,
    movePackage,
    moveClass,
    moveMethod,
  };

  return (
    <div>
      <LandscapeToolbar
        onAddApp={addApp}
        onExpandAll={expandAll}
        onCollapseAll={collapseAll}
        onSaveLandscape={saveLandscape}
        onLoadLandscape={loadLandscape}
        onLoadPreset={loadPreset}
        availablePresets={availablePresets}
        isLoadingPresets={isLoadingPresets}
      />
      <div className="material-card p-4 max-h-[600px] overflow-y-auto font-mono text-sm bg-light">
        {localLandscape.length === 0 ? (
          <p className="text-muted">No landscape generated yet. Generate one above!</p>
        ) : (
          localLandscape.map((app, appIdx) => {
            const appNodeId = generateNodeId('app', appIdx);
            const hasChildren =
              app.rootPackages.length > 0 &&
              app.rootPackages.some((rootPkg) => rootPkg.subpackages.length > 0 || rootPkg.classes.length > 0);
            const isExpanded = expandedNodes.has(appNodeId);

            return (
              <AppNode
                key={appNodeId}
                app={app}
                appIdx={appIdx}
                isExpanded={isExpanded}
                hasChildren={hasChildren}
                handlers={handlers}
                expandedNodes={expandedNodes}
              />
            );
          })
        )}
      </div>
    </div>
  );
}
