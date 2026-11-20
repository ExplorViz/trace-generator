import { getClassFqn } from '../generation';
import { CleanedClass, CleanedLandscape, CleanedPackage, FakeApp, FakeClass, FakePackage } from '../shared/types';

// Re-export types for convenience
export type { CleanedClass, CleanedLandscape, CleanedPackage };

/**
 * Clean landscape for JSON serialization (remove circular references)
 */
export function cleanLandscapeForSerialization(landscape: Array<FakeApp>): CleanedLandscape[] {
  return landscape.map((app) => {
    const entryPointFqn = app.entryPoint ? getClassFqn(app.entryPoint) : '';
    return {
      name: app.name,
      rootPackages: app.rootPackages.map(cleanPackage),
      entryPointFqn,
      classes: app.classes.map(cleanClass),
      packages: app.packages.map(cleanPackage),
      methods: app.methods,
    };
  });
}

function cleanPackage(pkg: FakePackage): CleanedPackage {
  return {
    name: pkg.name,
    classes: pkg.classes.map(cleanClass),
    subpackages: pkg.subpackages.map(cleanPackage),
  };
}

function cleanClass(cls: FakeClass): CleanedClass {
  return {
    identifier: cls.identifier,
    methods: cls.methods,
    parentAppName: cls.parentAppName,
  };
}

function findClassByFqn(app: FakeApp, fqn: string): FakeClass | null {
  return app.classes.find((cls) => getClassFqn(cls) === fqn) ?? null;
}

/**
 * Reconstruct parent references after deserialization
 */
export function reconstructParentReferences(landscapeData: Array<any>): Array<FakeApp> {
  return landscapeData.map((appData: any) => {
    const rootPackages: FakePackage[] = appData.rootPackages || [];

    const app: FakeApp = {
      name: appData.name,
      rootPackages: rootPackages,
      entryPoint: undefined, // Will be set below
      classes: [],
      packages: [],
      methods: appData.methods,
    };

    function setParentForPackage(pkg: FakePackage, parent?: FakePackage) {
      pkg.parent = parent;
      pkg.classes.forEach((cls) => {
        cls.parent = pkg;
        // Classes always belong to the app they are placed in (e.g. after renaming or moving)
        cls.parentAppName = app.name;
      });
      pkg.subpackages.forEach((subPkg) => {
        setParentForPackage(subPkg, pkg);
      });
    }

    // Helper to collect all classes from package tree
    function collectClasses(pkg: FakePackage): FakeClass[] {
      const classes = [...pkg.classes];
      pkg.subpackages.forEach((subPkg) => {
        classes.push(...collectClasses(subPkg));
      });
      return classes;
    }

    // Helper to collect all packages from package tree
    function collectPackages(pkg: FakePackage): FakePackage[] {
      const packages = [pkg];
      pkg.subpackages.forEach((subPkg) => {
        packages.push(...collectPackages(subPkg));
      });
      return packages;
    }

    // Process all root packages
    rootPackages.forEach((rootPkg) => {
      setParentForPackage(rootPkg);
      // Rebuild flat arrays from tree to ensure same object references
      app.classes.push(...collectClasses(rootPkg));
      app.packages.push(...collectPackages(rootPkg));
    });

    // Reconstruct entryPoint reference from FQN. Otherwise fall back to the first class with methods,
    // since a class without methods cannot start a trace
    const entryPoint = appData.entryPointFqn ? findClassByFqn(app, appData.entryPointFqn) : null;
    app.entryPoint = entryPoint ?? app.classes.find((cls) => cls.methods.length > 0) ?? app.classes[0];

    return app;
  });
}
