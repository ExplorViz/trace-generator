import { describe, expect, it, vi } from 'vitest';
import {
  CommunicationStyle,
  generateFakeApps,
  generateFakeTrace,
  TraceGenerationParameters,
} from '../../src/backend/generation';
import { LandscapeStore } from '../../src/backend/landscape';
import { LandscapeService } from '../../src/backend/services/landscape.service';
import { TraceService } from '../../src/backend/services/trace.service';
import { AppGenerationParameters, FakeApp } from '../../src/backend/shared/types';
import { FakeSpan, FakeTraceExporter, TraceExportError } from '../../src/backend/tracing';
import { reconstructParentReferences } from '../../src/backend/utils/landscape.utils';

const APP_PARAMS: AppGenerationParameters = {
  appCount: 1,
  packageDepth: 2,
  minClassCount: 8,
  maxClassCount: 8,
  minMethodCount: 2,
  maxMethodCount: 2,
  balance: 0.5,
  seed: 3,
};

const TRACE_PARAMS: TraceGenerationParameters = {
  duration: 1000,
  callCount: 50,
  maxConnectionDepth: 10,
  communicationStyle: CommunicationStyle.TRUE_RANDOM,
  allowCyclicCalls: false,
};

function countSpans(span: FakeSpan): number {
  return 1 + span.children.reduce((sum, child) => sum + countSpans(child), 0);
}

function maxDepth(span: FakeSpan): number {
  return 1 + Math.max(0, ...span.children.map(maxDepth));
}

/** Number of calls to a class that is already on the call stack */
function countCyclicCalls(span: FakeSpan, ancestors: string[] = []): number {
  const cls = span.name.split('.').slice(0, -1).join('.');
  const own = ancestors.includes(cls) ? 1 : 0;
  return own + span.children.reduce((sum, child) => sum + countCyclicCalls(child, [...ancestors, cls]), 0);
}

function collectServices(span: FakeSpan, services = new Set<string>()): Set<string> {
  services.add(span.service);
  span.children.forEach((child) => collectServices(child, services));
  return services;
}

describe('Trace generation regressions', () => {
  it.each([CommunicationStyle.TRUE_RANDOM, CommunicationStyle.COHESIVE, CommunicationStyle.RANDOM_EXIT])(
    'produces no cyclic calls when they are disallowed (style %s)',
    (communicationStyle) => {
      const apps = generateFakeApps(APP_PARAMS);
      for (let seed = 0; seed < 20; seed++) {
        const [root] = generateFakeTrace(apps, { ...TRACE_PARAMS, communicationStyle, seed });
        expect(countCyclicCalls(root)).toBe(0);
      }
    }
  );

  it('produces no cyclic calls with visitAllMethods when they are disallowed', () => {
    const apps = generateFakeApps(APP_PARAMS);
    for (let seed = 0; seed < 20; seed++) {
      const [root] = generateFakeTrace(apps, { ...TRACE_PARAMS, callCount: 5, visitAllMethods: true, seed });
      expect(countCyclicCalls(root)).toBe(0);
    }
  });

  it('does not truncate random_exit traces when all classes share one package', () => {
    const apps = generateFakeApps({ ...APP_PARAMS, packageDepth: 0, seed: 1 });
    for (let seed = 0; seed < 20; seed++) {
      const [root] = generateFakeTrace(apps, {
        ...TRACE_PARAMS,
        communicationStyle: CommunicationStyle.RANDOM_EXIT,
        allowCyclicCalls: true,
        seed,
      });
      expect(countSpans(root)).toBe(TRACE_PARAMS.callCount);
    }
  });

  it.each([1, 2, 50])('lets the entry span last the full duration (callCount %i)', (callCount) => {
    const apps = generateFakeApps(APP_PARAMS);
    const [root] = generateFakeTrace(apps, { ...TRACE_PARAMS, callCount, seed: 1 });
    expect(root.relativeStartTime).toBe(0);
    expect(root.relativeEndTime).toBe(TRACE_PARAMS.duration);
  });

  it('respects maxConnectionDepth as the total depth of the trace', () => {
    const apps = generateFakeApps(APP_PARAMS);
    for (let seed = 0; seed < 20; seed++) {
      const [root] = generateFakeTrace(apps, { ...TRACE_PARAMS, allowCyclicCalls: true, maxConnectionDepth: 3, seed });
      expect(maxDepth(root)).toBeLessThanOrEqual(3);
    }
  });

  it('skips classes without methods', () => {
    const apps = generateFakeApps({ ...APP_PARAMS, packageDepth: 0 });
    apps[0].classes.filter((cls) => cls !== apps[0].entryPoint)[0].methods = [];
    apps[0].entryPoint!.methods = [];
    for (let seed = 0; seed < 20; seed++) {
      const [root] = generateFakeTrace(apps, { ...TRACE_PARAMS, allowCyclicCalls: true, seed });
      expect(countSpans(root)).toBe(TRACE_PARAMS.callCount);
    }
  });

  it('rejects a landscape without any methods', () => {
    const apps = generateFakeApps(APP_PARAMS);
    apps[0].classes.forEach((cls) => (cls.methods = []));
    expect(() => generateFakeTrace(apps, TRACE_PARAMS)).toThrow(RangeError);
  });

  it('rejects NaN parameters', () => {
    const apps = generateFakeApps(APP_PARAMS);
    expect(() => generateFakeTrace(apps, { ...TRACE_PARAMS, duration: NaN })).toThrow(RangeError);
    expect(() => generateFakeTrace(apps, { ...TRACE_PARAMS, callCount: NaN })).toThrow(RangeError);
    expect(() => generateFakeTrace(apps, { ...TRACE_PARAMS, maxConnectionDepth: NaN })).toThrow(RangeError);
  });

  it('does not accumulate cohesive interface links across traces', () => {
    const apps = generateFakeApps(APP_PARAMS);
    const linkCount = () => apps[0].classes.filter((cls) => cls.linkedClass !== undefined).length;
    generateFakeTrace(apps, { ...TRACE_PARAMS, communicationStyle: CommunicationStyle.COHESIVE, seed: 1 });
    const initialLinks = linkCount();
    for (let i = 0; i < 20; i++) {
      generateFakeTrace(apps, { ...TRACE_PARAMS, communicationStyle: CommunicationStyle.COHESIVE });
    }
    generateFakeTrace(apps, { ...TRACE_PARAMS, communicationStyle: CommunicationStyle.COHESIVE, seed: 1 });
    expect(linkCount()).toBe(initialLinks);
  });
});

describe('Landscape update regressions', () => {
  const singleClassApp = (name: string, parentAppName: string) => ({
    name,
    rootPackages: [
      {
        name: 'org',
        classes: [
          { identifier: 'Main', methods: ['main'], parentAppName },
          { identifier: 'Other', methods: ['other'], parentAppName },
        ],
        subpackages: [],
      },
    ],
    entryPointFqn: 'org.Main',
    classes: [],
    packages: [],
    methods: [],
  });

  it('uses the app name as service name for all spans, even if parentAppName is stale', () => {
    const apps: FakeApp[] = reconstructParentReferences([singleClassApp('new-name', 'old-name')]);
    const [root] = generateFakeTrace(apps, { ...TRACE_PARAMS, allowCyclicCalls: true, callCount: 10, seed: 1 });
    expect([...collectServices(root)]).toEqual(['new-name']);
  });

  it('accepts apps without classes and keeps the landscape readable', () => {
    const service = new LandscapeService(new LandscapeStore());
    const emptyApp = {
      ...singleClassApp('empty', 'empty'),
      rootPackages: [{ name: 'org', classes: [], subpackages: [] }],
    };
    service.updateLandscape([emptyApp, singleClassApp('full', 'full')]);
    expect(service.getLandscape()).toHaveLength(2);
  });

  it('keeps the current landscape if an update is rejected', () => {
    const store = new LandscapeStore();
    const service = new LandscapeService(store);
    service.updateLandscape([singleClassApp('app', 'app')]);
    const before = store.getLandscape();
    expect(() => service.updateLandscape([{ name: 'broken', rootPackages: [{ name: 'org' }] }])).toThrow();
    expect(store.getLandscape()).toBe(before);
  });

  it('rejects NaN landscape generation parameters', () => {
    const service = new LandscapeService(new LandscapeStore());
    expect(() => service.generateLandscape({ ...APP_PARAMS, appCount: NaN })).toThrow('appCount');
    expect(() => service.generateLandscape({ ...APP_PARAMS, balance: NaN })).toThrow('balance');
  });
});

describe('Trace export regressions', () => {
  const request = {
    targetHostname: 'localhost',
    targetPort: 4317,
    duration: 1000,
    callCount: 10,
    maxCallDepth: 5,
    communicationStyle: 'true_random',
    allowCyclicCalls: false,
    customAttributes: {},
  };

  function createService(writeTrace: () => Promise<void>) {
    const store = new LandscapeStore();
    store.setLandscape(generateFakeApps(APP_PARAMS));
    const exporter = { setUrl: vi.fn(), writeTrace: vi.fn(writeTrace) } as unknown as FakeTraceExporter;
    return { service: new TraceService(store, exporter), exporter };
  }

  it('propagates export failures', async () => {
    const { service } = createService(() => Promise.reject(new TraceExportError('collector unreachable')));
    await expect(service.generateAndExportTrace(request)).rejects.toThrow(TraceExportError);
  });

  it.each([NaN, 0, 70000])('rejects port %s without touching the exporter', async (targetPort) => {
    const { service, exporter } = createService(() => Promise.resolve());
    await expect(service.generateAndExportTrace({ ...request, targetPort })).rejects.toThrow('Invalid targetPort');
    expect(exporter.setUrl).not.toHaveBeenCalled();
  });

  it('rejects an invalid duration without touching the exporter', async () => {
    const { service, exporter } = createService(() => Promise.resolve());
    await expect(service.generateAndExportTrace({ ...request, duration: NaN })).rejects.toThrow('Invalid duration');
    expect(exporter.setUrl).not.toHaveBeenCalled();
  });
});
