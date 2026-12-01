import { context, SpanKind, trace } from '@opentelemetry/api';
import { ExportResultCode } from '@opentelemetry/core';
import { ReadableSpan } from '@opentelemetry/sdk-trace';
import {
  ATTR_CODE_FUNCTION_NAME,
  ATTR_SERVICE_INSTANCE_ID,
  ATTR_SERVICE_NAME,
  ATTR_TELEMETRY_SDK_LANGUAGE,
  ATTR_TELEMETRY_SDK_NAME,
  ATTR_TELEMETRY_SDK_VERSION,
} from '@opentelemetry/semantic-conventions';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CommunicationStyle, generateFakeApps, generateFakeTrace } from '../../src/backend/generation';
import { FakeSpan, FakeTraceExporter } from '../../src/backend/tracing';

const exportedSpans: ReadableSpan[] = [];

// Capture exported spans instead of sending them to a collector
vi.mock('@opentelemetry/exporter-trace-otlp-grpc', () => ({
  OTLPTraceExporter: class {
    export(spans: ReadableSpan[], callback: (result: { code: ExportResultCode }) => void) {
      exportedSpans.push(...spans);
      callback({ code: ExportResultCode.SUCCESS });
    }
    shutdown() {
      return Promise.resolve();
    }
    forceFlush() {
      return Promise.resolve();
    }
  },
}));

function flatten(spans: FakeSpan[]): FakeSpan[] {
  return spans.flatMap((span) => [span, ...flatten(span.children)]);
}

describe('OpenTelemetry semantic conventions', () => {
  describe('trace generation', () => {
    const apps = generateFakeApps({
      appCount: 3,
      packageDepth: 2,
      minClassCount: 5,
      maxClassCount: 10,
      minMethodCount: 1,
      maxMethodCount: 3,
      balance: 0.5,
      seed: 42,
    });
    const trace = generateFakeTrace(apps, {
      duration: 1000,
      callCount: 100,
      maxConnectionDepth: 5,
      communicationStyle: CommunicationStyle.TRUE_RANDOM,
      allowCyclicCalls: false,
      fixedAttributes: { env: 'test' },
      seed: 42,
    });

    it('sets the fully-qualified method name as code.function.name', () => {
      flatten(trace).forEach((span) => {
        expect(span.attributes?.[ATTR_CODE_FUNCTION_NAME]).toBe(span.name);
        expect(span.attributes?.env).toBe('test');
      });
    });

    it('uses SERVER spans for the entry call and calls into another service, INTERNAL otherwise', () => {
      expect(trace[0].kind).toBe(SpanKind.SERVER);

      const checkChildren = (parent: FakeSpan) => {
        parent.children.forEach((child) => {
          const expectedKind = child.service === parent.service ? SpanKind.INTERNAL : SpanKind.SERVER;
          expect(child.kind).toBe(expectedKind);
          checkChildren(child);
        });
      };
      checkChildren(trace[0]);
      expect(flatten(trace).some((span) => span.kind === SpanKind.INTERNAL)).toBe(true);
    });
  });

  describe('trace export', () => {
    let exporter: FakeTraceExporter;

    const fakeTrace: FakeSpan[] = [
      {
        name: 'org.example.Foo.bar',
        service: 'app-a',
        kind: SpanKind.SERVER,
        relativeStartTime: 0,
        relativeEndTime: 10,
        children: [
          {
            name: 'org.example.Baz.qux',
            service: 'app-b',
            kind: SpanKind.SERVER,
            relativeStartTime: 1,
            relativeEndTime: 5,
            children: [],
          },
        ],
      },
    ];

    beforeEach(() => {
      exportedSpans.length = 0;
      exporter = new FakeTraceExporter('localhost', 4317);
    });

    afterEach(async () => {
      await exporter.shutdown();
    });

    it('links child spans to their parent and starts each trace at a root span', async () => {
      // Writing a trace while another span is active, e.g. the span of the incoming HTTP request,
      // must not attach the generated trace to it
      const outerSpan = trace.getTracer('test').startSpan('outer');
      await context.with(trace.setSpan(context.active(), outerSpan), () => exporter.writeTrace(fakeTrace));
      outerSpan.end();

      const root = exportedSpans.find((span) => span.name === 'org.example.Foo.bar')!;
      const child = exportedSpans.find((span) => span.name === 'org.example.Baz.qux')!;
      expect(root.parentSpanContext).toBeUndefined();
      expect(child.parentSpanContext?.spanId).toBe(root.spanContext().spanId);
      expect(child.spanContext().traceId).toBe(root.spanContext().traceId);
    });

    it('describes each service with the required resource attributes', async () => {
      await exporter.writeTrace(fakeTrace, { 'host.name': 'test-host', 'explorviz.token.id': 'token' });

      expect(exportedSpans).toHaveLength(2);
      exportedSpans.forEach((span) => {
        const attrs = span.resource.attributes;
        expect(attrs[ATTR_SERVICE_NAME]).toBe(span.name === 'org.example.Foo.bar' ? 'app-a' : 'app-b');
        expect(attrs[ATTR_SERVICE_INSTANCE_ID]).toMatch(/^[0-9a-f-]{36}$/);
        expect(attrs[ATTR_TELEMETRY_SDK_NAME]).toBe('opentelemetry');
        expect(attrs[ATTR_TELEMETRY_SDK_LANGUAGE]).toBe('java');
        expect(attrs[ATTR_TELEMETRY_SDK_VERSION]).toBeTruthy();
        expect(attrs['host.name']).toBe('test-host');
        expect(attrs['explorviz.token.id']).toBe('token');
        expect(span.kind).toBe(SpanKind.SERVER);
      });
    });

    it('keeps service.instance.id stable across traces and applies changed resource attributes', async () => {
      await exporter.writeTrace(fakeTrace, { 'explorviz.token.id': 'first' });
      await exporter.writeTrace(fakeTrace, { 'explorviz.token.id': 'second' });

      const appA = exportedSpans.filter((span) => span.resource.attributes[ATTR_SERVICE_NAME] === 'app-a');
      expect(appA).toHaveLength(2);
      expect(appA[0].resource.attributes[ATTR_SERVICE_INSTANCE_ID]).toBe(
        appA[1].resource.attributes[ATTR_SERVICE_INSTANCE_ID]
      );
      expect(appA.map((span) => span.resource.attributes['explorviz.token.id'])).toEqual(['first', 'second']);
    });

    it('does not allow overriding service.name via resource attributes', async () => {
      await exporter.writeTrace(fakeTrace, { [ATTR_SERVICE_NAME]: 'overridden' });
      expect(exportedSpans.map((span) => span.resource.attributes[ATTR_SERVICE_NAME]).sort()).toEqual([
        'app-a',
        'app-b',
      ]);
    });
  });
});
