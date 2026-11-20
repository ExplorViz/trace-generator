import { CleanedClass, CleanedLandscape, CleanedPackage } from '../../../backend/shared/types';
import { NodeId } from './types';

export function generateNodeId(type: string, ...parts: (string | number)[]): NodeId {
  return `${type}_${parts.join('_')}`;
}

/** Node id of a package, derived from the names of the packages leading to it */
export function packageNodeId(appIdx: number, namePath: string[]): NodeId {
  return generateNodeId('pkg', appIdx, namePath.join('/'));
}

/** Node id of a class, derived from its package's name path and its identifier */
export function classNodeId(appIdx: number, packageNamePath: string[], className: string): NodeId {
  return generateNodeId('cls', appIdx, [...packageNamePath, className].join('/'));
}

/**
 * Re-derive the flat lists of an app (classes, packages, methods) from its package tree,
 * set every class's parentAppName to the app name, and make sure the entry point FQN
 * points to an existing class that has methods (falling back to the first such class).
 */
export function syncAppLists(app: CleanedLandscape): CleanedLandscape {
  const classes: CleanedClass[] = [];
  const packages: CleanedPackage[] = [];
  const classFqns = new Map<string, CleanedClass>();

  const visit = (pkg: CleanedPackage, prefix: string) => {
    const pkgFqn = prefix ? `${prefix}.${pkg.name}` : pkg.name;
    packages.push(pkg);
    pkg.classes.forEach((cls) => {
      cls.parentAppName = app.name;
      classes.push(cls);
      classFqns.set(`${pkgFqn}.${cls.identifier}`, cls);
    });
    pkg.subpackages.forEach((sub) => visit(sub, pkgFqn));
  };
  app.rootPackages.forEach((pkg) => visit(pkg, ''));

  let entryPointFqn = app.entryPointFqn;
  if (!(classFqns.get(entryPointFqn)?.methods.length ?? 0)) {
    const fallback = [...classFqns.entries()].find(([, cls]) => cls.methods.length > 0) ?? [...classFqns.entries()][0];
    entryPointFqn = fallback ? fallback[0] : '';
  }

  return {
    ...app,
    entryPointFqn,
    classes,
    packages,
    methods: [...new Set(classes.flatMap((cls) => cls.methods))],
  };
}
