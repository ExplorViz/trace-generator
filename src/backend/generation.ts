import { faker } from '@faker-js/faker';
import { Attributes, SpanKind } from '@opentelemetry/api';
import { ATTR_CODE_FUNCTION_NAME } from '@opentelemetry/semantic-conventions';
import { strict as assert } from 'assert';
import { NameGenerator } from './naming';
import { FakeSpan, FakeTrace } from './tracing';

import { AppGenerationParameters, FakeApp, FakeClass, FakePackage } from './shared/types';

// TraceGenerationParameters uses CommunicationStyle enum, so we keep a local version
export interface TraceGenerationParameters {
  duration: number;
  callCount: number;
  maxConnectionDepth: number;
  communicationStyle: CommunicationStyle;
  allowCyclicCalls: boolean;
  visitAllMethods?: boolean;
  fixedAttributes?: Attributes;
  seed?: number;
}

function isClass(codeUnit: FakeClass | FakePackage): codeUnit is FakeClass {
  return (codeUnit as FakeClass).methods !== undefined;
}

export function getClassFqn(fakeClass: FakeClass): string {
  let fqn: string = fakeClass.identifier;
  let obj: FakeClass | FakePackage | undefined = fakeClass;
  while (obj && obj.parent !== undefined) {
    const parent: FakePackage = obj.parent;
    fqn = parent.name + '.' + fqn;
    obj = parent;
  }
  return fqn;
}

function getAllChildClasses(fakePackage: FakePackage): Array<FakeClass> {
  const result = [...fakePackage.classes];
  fakePackage.subpackages.forEach((subpackage) => {
    result.push(...getAllChildClasses(subpackage));
  });
  return result;
}

/**
 * Generate some fake applications, with all the apps using the same generation parameters.
 * @param params Specifies the generation behavior, especially the size of the applications. See {@link AppGenerationParameters}
 * @returns A list of {@link FakeApp}s conforming to the specified parameters
 */
export function generateFakeApps(params: AppGenerationParameters): Array<FakeApp> {
  // Set seed, if one was provided (for reproducable results)

  if (params.seed !== undefined) {
    faker.seed(params.seed);
  } else {
    faker.seed(); // Use random seed
  }

  const nameGenerator: NameGenerator = new NameGenerator();

  return Array.from(Array(params.appCount), () => generateFakeApp(params, nameGenerator));
}

/**
 * Generate a fake application tree structure consisting of packages (internal nodes)
 * and classes (leaf nodes).
 * @param params Specifies the generation behaviour, especially the size of the application. See {{@link AppGenerationParameters}
 * @param nameGenerator Shared {@link NameGenerator} instance to use for all generated apps.
 * @returns A {@link FakeApp} which conforms to the specifed parameters
 * @throws {RangeError}
 */
function generateFakeApp(params: AppGenerationParameters, nameGenerator: NameGenerator): FakeApp {
  /**
   * This function creates an application tree from the bottom up (at the leaf nodes).
   * First, we randomly determine how many classes the app should contain in total.
   * Then, for each package depth layer (starting from the bottom), we take a random
   * portion of the total number of classes and assign it to this layer. The classes
   * are now randomly grouped into packages. For subsequent layers, we also include
   * packages created on the layer below in this grouping step alongside the classes.
   */

  // Check for parameter validity

  if (params.minClassCount < 1) {
    throw new RangeError('App requires at least 1 class');
  }

  if (params.minMethodCount < 1) {
    throw new RangeError('Each class requires at least 1 method');
  }

  if (params.packageDepth < 0) {
    throw new RangeError('Package depth may not be negative');
  }

  if (params.maxClassCount < params.minClassCount) {
    throw new RangeError('Class count min may not exceed max');
  }

  if (params.maxMethodCount < params.minMethodCount) {
    throw new RangeError('Method count min may not exceed max');
  }

  if (params.balance < 0 || params.balance > 1) {
    throw new RangeError('Balance value must be between 0 and 1');
  }

  const appName = nameGenerator.getRandomAppName();

  // Convenience arrays

  const classes: Array<FakeClass> = [];
  const packages: Array<FakePackage> = [];
  const methods: Array<string> = [];

  const classCount: number = faker.number.int({
    min: params.minClassCount,
    max: params.maxClassCount,
  });
  let remainingClassCount: number = classCount;
  let currentLayer: Array<FakePackage | FakeClass> = [];

  // Create application tree

  for (let layer = params.packageDepth; layer > 0; layer--) {
    // Generate random classes for this layer

    const minClassesInLayer = layer == params.packageDepth ? 1 : 0; // Deepest layer requires at least 1 class
    const maxClassesInLayer = Math.max(
      Math.floor(remainingClassCount * params.balance), // Lower balance limits number of classes in lower layers
      minClassesInLayer
    );
    const classesInLayer = faker.number.int({
      min: minClassesInLayer,
      max: maxClassesInLayer,
    });
    remainingClassCount -= classesInLayer;

    const newClasses: Array<FakeClass> = Array.from(Array(classesInLayer), () => {
      const numMethods = faker.number.int({
        min: params.minMethodCount,
        max: params.maxMethodCount,
      });
      const newMethods = Array.from(Array(numMethods), () => {
        const methodName = nameGenerator.getRandomMethodName();
        methods.push(methodName);
        return methodName;
      });
      const newClass = {
        identifier: nameGenerator.getRandomClassName(),
        methods: newMethods,
        parentAppName: appName,
      };
      classes.push(newClass);
      return newClass;
    });

    // Shuffle generated classes inbetween (potential) existing packages from previous iterations.
    // This is to prevent the packages and classes from being grouped separately (more heterogeneous structure)

    newClasses.forEach((element) => {
      currentLayer.splice(faker.number.int(currentLayer.length), 0, element);
    });

    // Put the code units on this layer into packages

    const newPackages = [];
    let remainingComponents = currentLayer.length;

    while (remainingComponents > 0) {
      const numComponentsToPackage = faker.number.int({
        min: 1,
        max: remainingComponents,
      });
      const componentsToPackage = currentLayer.slice(0, numComponentsToPackage);
      const classesToPackage: Array<FakeClass> = [];
      const packagesToPackage: Array<FakePackage> = [];
      const newPackage = {
        name: nameGenerator.getRandomPackageName(),
        classes: classesToPackage,
        subpackages: packagesToPackage,
      };

      componentsToPackage.forEach((component: FakePackage | FakeClass) => {
        component.parent = newPackage;
        if (isClass(component)) {
          classesToPackage.push(component);
        } else {
          packagesToPackage.push(component);
        }
      });
      newPackages.push(newPackage);
      packages.push(newPackage);
      currentLayer.splice(0, numComponentsToPackage);
      remainingComponents -= numComponentsToPackage;
    }

    currentLayer = newPackages;
  }

  assert(currentLayer.filter(isClass).length === 0);

  // Create root package ("org.tracegenerator.[APP_NAME]")

  const rootPackage1: FakePackage = {
    name: 'org',
    classes: [],
    subpackages: [],
  };

  const rootPackage2: FakePackage = {
    name: 'tracegenerator',
    classes: [],
    subpackages: [],
    parent: rootPackage1,
  };

  const rootPackage3: FakePackage = {
    name: appName.replace(/-/g, ''),
    classes: [],
    subpackages: currentLayer as Array<FakePackage>, // Will only contain packages at this point
    parent: rootPackage2,
  };

  rootPackage1.subpackages.push(rootPackage2);
  rootPackage2.subpackages.push(rootPackage3);

  currentLayer.forEach((pkg) => (pkg.parent = rootPackage3));

  // Fill root layer with remaining classes, if any

  const remainingClasses = Array.from(Array(remainingClassCount), () => {
    const numMethods = faker.number.int({
      min: params.minMethodCount,
      max: params.maxMethodCount,
    });
    const newMethods = Array.from(Array(numMethods), () => {
      const methodName = nameGenerator.getRandomMethodName();
      methods.push(methodName);
      return methodName;
    });
    const newClass = {
      identifier: nameGenerator.getRandomClassName(),
      methods: newMethods,
      parent: rootPackage3,
      parentAppName: appName,
    };
    classes.push(newClass);
    return newClass;
  });

  rootPackage3.classes = remainingClasses;

  const entryPoint = faker.helpers.arrayElement(classes);

  const fakeApp: FakeApp = {
    name: appName,
    rootPackages: [rootPackage1],
    entryPoint: entryPoint,
    classes: classes,
    packages: packages,
    methods: methods,
  };

  return fakeApp;
}

/**
 * Defines the different strategies for class selection during trace generation.
 */
export enum CommunicationStyle {
  /**
   * With this style, the next class is chosen completely at random. It can be
   * from any app and any package, with uniform probability given to all classes.
   */
  TRUE_RANDOM,
  /**
   * With this style, communication should mostly happen within packages.
   * For each package, a single class is selected as an interface class which
   * is linked to a class from another package. When such an interface class
   * is chosen, the next chosen class will be the interface class. Otherwise,
   * we choose a random class from within the package we were in previously.
   */
  COHESIVE,
  /**
   * With this style, communication should mostly happen within packages.
   * By default, we stay within the package we were in previously (also including
   * any subpackages of that package). Every time we choose a new class, there is
   * a random chance that we leave our package to enter a different one.
   */
  RANDOM_EXIT,
}

/**
 * A function type for class selection strategies used during trace generation.
 * Returns undefined if no class can be selected (e.g. all candidates would cause a cyclic call).
 */
type NextClassStrategy = (
  classes: Array<FakeClass>,
  previousClass: FakeClass,
  activeClasses: Set<FakeClass>,
  allowCyclicCalls: boolean
) => FakeClass | undefined;

function hasMethods(fakeClass: FakeClass): boolean {
  return fakeClass.methods.length > 0;
}

/**
 * Pick a random class among the candidates, excluding classes on the call stack unless cyclic calls are allowed
 */
function pickClass(
  candidates: Array<FakeClass>,
  activeClasses: Set<FakeClass>,
  allowCyclicCalls: boolean
): FakeClass | undefined {
  const eligible = allowCyclicCalls ? candidates : candidates.filter((c) => !activeClasses.has(c));
  return eligible.length > 0 ? faker.helpers.arrayElement(eligible) : undefined;
}

const strategyTrueRandom: NextClassStrategy = (classes, previousClass, activeClasses, allowCyclicCalls) => {
  return pickClass(classes, activeClasses, allowCyclicCalls);
};

const strategyCohesive: NextClassStrategy = (classes, previousClass, activeClasses, allowCyclicCalls) => {
  if (previousClass.parent === undefined) {
    return strategyTrueRandom(classes, previousClass, activeClasses, allowCyclicCalls);
  }

  const linkedClass = previousClass.linkedClass;
  if (linkedClass !== undefined && (allowCyclicCalls || !activeClasses.has(linkedClass))) {
    return linkedClass;
  }

  const neighborClasses = getAllChildClasses(previousClass.parent).filter(hasMethods);
  return pickClass(neighborClasses, activeClasses, allowCyclicCalls);
};

const strategyRandomExit: NextClassStrategy = (classes, previousClass, activeClasses, allowCyclicCalls) => {
  const EXIT_CHANCE = 5;

  if (previousClass.parent === undefined) {
    return strategyTrueRandom(classes, previousClass, activeClasses, allowCyclicCalls);
  }

  const neighborClasses = getAllChildClasses(previousClass.parent).filter(hasMethods);

  if (faker.number.int({ min: 1, max: EXIT_CHANCE }) !== 1) {
    // Stay inside package case. If no neighbor is eligible, proceed to the exit case
    const neighbor = pickClass(neighborClasses, activeClasses, allowCyclicCalls);
    if (neighbor !== undefined) {
      return neighbor;
    }
  }

  // Exit package case. If there is no class outside the package, stay inside after all
  const outsiderClasses = classes.filter((classModel) => !neighborClasses.includes(classModel));
  return (
    pickClass(outsiderClasses, activeClasses, allowCyclicCalls) ??
    pickClass(neighborClasses, activeClasses, allowCyclicCalls)
  );
};

const nextClassStrats: Record<CommunicationStyle, NextClassStrategy> = {
  [CommunicationStyle.TRUE_RANDOM]: strategyTrueRandom,
  [CommunicationStyle.COHESIVE]: strategyCohesive,
  [CommunicationStyle.RANDOM_EXIT]: strategyRandomExit,
};

/**
 * These parameters can be used to configure the second step of trace generation,
 * in which a trace is simulated upon a previously generated app structure.
 */
export interface TraceGenerationParameters {
  /**
   * Duration of the trace in milliseconds. The method calls will be distributed equally within this timeframe
   */
  duration: number;
  /**
   * How many method calls (between different classes) should occur within the duration of the trace
   */
  callCount: number;
  /**
   * This sets a limit to how high the method call stack (including the entry call) can grow.
   * Must be greater than 0. Since every call is nested below the entry call, values below 2
   * behave like 2 as soon as the trace contains more than one call.
   */
  maxConnectionDepth: number;
  /**
   * This specifies the way in which application-internal classes communicate with each other.
   * Styles differ in the way that classes for communication are selected.
   * For more information, see {@link CommunicationStyle}
   */
  communicationStyle: CommunicationStyle;
  /**
   * Whether there may exist cyclic method calls in the trace.
   * Setting this to true won't guarantee cyclic calls to be in the generated trace, it only allows them
   */
  allowCyclicCalls: boolean;
  /**
   * Whether to ensure all methods in the landscape are visited at least once.
   * When enabled, the trace will visit every method before continuing with normal generation.
   * The callCount parameter will be adjusted if necessary to accommodate all methods.
   */
  visitAllMethods?: boolean;
  /**
   * Attributes of constant value to include in every span of the trace
   */
  fixedAttributes?: Attributes;
  /**
   * Can optionally be used to yield reproducable results. The seed is set once before generating all the apps.
   * This is separate from the app generation seed to allow generation of different traces using the same apps.
   */
  seed?: number;
}

/**
 * Link one class from each package to a class from another package for use with the "cohesive" class strategy
 * @param apps The app structure for which to place interface classes
 */
function placeInterfaceClasses(apps: Array<FakeApp>) {
  // Remove links placed by previous trace generations, so they don't accumulate
  apps.forEach((app) => app.classes.forEach((cls) => delete cls.linkedClass));

  const packages = apps
    .map((app) => app.packages)
    .reduce((acc, val) => acc.concat(val), [])
    .map((pkg) => pkg.classes.filter(hasMethods))
    .filter((pkgClasses) => pkgClasses.length > 0);

  if (packages.length === 0) {
    console.debug('INFO: Apps contain no packages, cannot place interfaces');
    return;
  }

  for (let i = 0; i < packages.length; i++) {
    const selectedClass = faker.helpers.arrayElement(packages[i]);
    const linkedClass = faker.helpers.arrayElement(packages[(i + 1) % packages.length]);
    selectedClass.linkedClass = linkedClass;
  }
}

/**
 * Generate a {@link FakeTrace} upon a previously generated app structure
 * @param apps The app structure on which to simulate a trace
 * @param params
 * @returns A {@link FakeTrace} object based upon the passed app structure
 * @throws RangeError
 */
export function generateFakeTrace(apps: Array<FakeApp>, params: TraceGenerationParameters): FakeTrace {
  /**
   * This function generates spans by simulating a call stack. We perform as many iterations
   * as there are method calls specified in the parameters. In each iteration, we add a method
   * call to the call stack. We then remove calls from the stack at random. When removing calls
   * from the stack, we set the corresponding span to be a child span of the span below.
   * Once all iterations are complete, we remove all calls from the stack, leaving only the
   * root span behind which contains every generated span as a child.
   */

  // Check for parameter validity

  if (apps.length < 1) {
    throw new RangeError('Must provide at least 1 app to generate a trace for');
  }

  if (!Number.isFinite(params.duration) || params.duration < 1) {
    throw new RangeError('Duration may not be less than 1');
  }

  if (!Number.isInteger(params.callCount) || params.callCount < 1) {
    throw new RangeError('Trace must have at least one method call');
  }

  if (!Number.isInteger(params.maxConnectionDepth) || params.maxConnectionDepth < 1) {
    throw new RangeError('Max Connection Depth may not be less than 1');
  }

  // Only classes with at least one method can be called
  const classes: Array<FakeClass> = apps
    .map((app) => app.classes)
    .reduce((allClasses, appClasses) => allClasses.concat(appClasses), [])
    .filter(hasMethods);

  if (classes.length === 0) {
    throw new RangeError('Landscape must contain at least one method');
  }

  if (params.seed !== undefined) {
    faker.seed(params.seed);
  } else {
    faker.seed(); // Use random seed
  }

  if (params.communicationStyle === CommunicationStyle.COHESIVE) {
    placeInterfaceClasses(apps);
  }

  // Start at the entry point of the first app that has a callable one, otherwise at any callable class
  const entryPoint =
    apps.map((app) => app.entryPoint).find((cls) => cls !== undefined && hasMethods(cls)) ?? classes[0];
  const entryMethod = faker.helpers.arrayElement(entryPoint.methods);
  const entryPointFqn = getClassFqn(entryPoint);

  let spanAttrs: Attributes = {};
  if (params.fixedAttributes !== undefined) {
    spanAttrs = {
      ...params.fixedAttributes,
    };
  }
  spanAttrs[ATTR_CODE_FUNCTION_NAME] = entryPointFqn + '.' + entryMethod;

  // The entry call handles an incoming request, so it is the server-side span of its service
  const entrySpan: FakeSpan = {
    name: `${entryPointFqn}.${entryMethod}`,
    service: entryPoint.parentAppName,
    kind: SpanKind.SERVER,
    relativeStartTime: 0,
    relativeEndTime: params.duration,
    attributes: { ...spanAttrs },
    children: [],
  };

  const classStack: Array<[FakeClass, FakeSpan]> = [[entryPoint, entrySpan]];
  let generatedSpanCount: number = 1; // Count entrySpan as first generated span

  // Collect all methods for visitAllMethods feature
  interface MethodReference {
    class: FakeClass;
    method: string;
  }
  const allMethods: Array<MethodReference> = [];
  classes.forEach((cls) => {
    cls.methods.forEach((method) => {
      allMethods.push({ class: cls, method: method });
    });
  });
  const visitedMethods: Set<MethodReference> = new Set();

  const markMethodVisited = (cls: FakeClass, method: string) => {
    const methodRef = allMethods.find((m) => m.class === cls && m.method === method && !visitedMethods.has(m));
    if (methodRef) {
      visitedMethods.add(methodRef);
    }
  };
  markMethodVisited(entryPoint, entryMethod);

  // Adjust callCount if visitAllMethods is enabled and we need more calls
  const effectiveCallCount = params.visitAllMethods ? Math.max(params.callCount, allMethods.length) : params.callCount;

  // Calls are distributed equally within the trace duration; the entry span starts at 0
  const callInterval = params.duration / effectiveCallCount;
  let timePassed = callInterval;

  const popStack = () => {
    const head = classStack.pop() as [FakeClass, FakeSpan];
    head[1].relativeEndTime = timePassed;
    classStack[classStack.length - 1][1].children.push(head[1]);
  };

  // The entry call always remains on the stack, so a depth of at least 2 is required to make further calls
  const maxStackSize = Math.max(params.maxConnectionDepth, 2);

  while (generatedSpanCount < effectiveCallCount) {
    // Randomly return from calls for more dynamic behavior, making room for the next call if needed
    while (classStack.length > 1 && (classStack.length >= maxStackSize || faker.number.int({ min: 0, max: 1 }) === 1)) {
      popStack();
    }

    const previousClass = classStack[classStack.length - 1][0];
    const activeClasses = new Set(classStack.map(([cls]) => cls));

    // Select next class and method. If visitAllMethods is enabled, prioritize unvisited methods
    let next: MethodReference | undefined;
    const unvisitedMethods = params.visitAllMethods ? allMethods.filter((m) => !visitedMethods.has(m)) : [];
    const eligibleUnvisited = params.allowCyclicCalls
      ? unvisitedMethods
      : unvisitedMethods.filter((m) => !activeClasses.has(m.class));

    if (eligibleUnvisited.length > 0) {
      next = faker.helpers.arrayElement(eligibleUnvisited);
    } else if (unvisitedMethods.length > 0 && classStack.length > 1) {
      // Remaining unvisited methods belong to classes on the stack; return from a call to free them up
      popStack();
      continue;
    } else {
      const nextClass = nextClassStrats[params.communicationStyle](
        classes,
        previousClass,
        activeClasses,
        params.allowCyclicCalls
      );
      if (nextClass === undefined) {
        // No class can be called without a cyclic call, so return from the current call
        if (classStack.length > 1) {
          popStack();
          continue;
        }
        // Cannot reduce stack further, stop generating calls
        break;
      }
      next = { class: nextClass, method: faker.helpers.arrayElement(nextClass.methods) };
    }

    markMethodVisited(next.class, next.method);

    const classFqn = getClassFqn(next.class);
    spanAttrs[ATTR_CODE_FUNCTION_NAME] = classFqn + '.' + next.method;
    // Calls into another app are remote requests and thus handled by a server-side span
    const isRemoteCall = next.class.parentAppName !== previousClass.parentAppName;
    const nextSpan: FakeSpan = {
      name: `${classFqn}.${next.method}`,
      service: next.class.parentAppName,
      kind: isRemoteCall ? SpanKind.SERVER : SpanKind.INTERNAL,
      relativeStartTime: timePassed,
      relativeEndTime: -1,
      attributes: { ...spanAttrs },
      children: [],
    };

    classStack.push([next.class, nextSpan]);

    timePassed += callInterval;
    generatedSpanCount++;
  }

  // Clear remaining stack, all remaining calls end with the trace
  timePassed = params.duration;
  while (classStack.length > 1) {
    popStack();
  }

  return [entrySpan];
}
