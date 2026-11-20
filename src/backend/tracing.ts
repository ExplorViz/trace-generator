import { randomUUID } from 'crypto';
import { Attributes, HrTime, Span, SpanKind, SpanOptions } from '@opentelemetry/api';
import { NodeSDK } from '@opentelemetry/sdk-node';
import { ReadableSpan, SimpleSpanProcessor, SpanExporter, TracerProvider } from '@opentelemetry/sdk-trace';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-grpc';
import { resourceFromAttributes } from '@opentelemetry/resources';
import {
  ATTR_SERVICE_INSTANCE_ID,
  ATTR_SERVICE_NAME,
  ATTR_TELEMETRY_SDK_LANGUAGE,
  ATTR_TELEMETRY_SDK_NAME,
  ATTR_TELEMETRY_SDK_VERSION,
  TELEMETRY_SDK_LANGUAGE_VALUE_JAVA,
} from '@opentelemetry/semantic-conventions';
import { addHrTimes, ExportResult, ExportResultCode, hrTime, millisToHrTime, SDK_INFO } from '@opentelemetry/core';

export interface FakeSpan {
  name: string;
  service: string;
  relativeStartTime: number;
  relativeEndTime: number;
  /**
   * Defaults to {@link SpanKind.INTERNAL}
   */
  kind?: SpanKind;
  attributes?: Attributes;
  children: Array<FakeSpan>;
}

export type FakeTrace = Array<FakeSpan>;

/**
 * Thrown when a trace could not be delivered to the OpenTelemetry Collector
 */
export class TraceExportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TraceExportError';
  }
}

export class FakeTraceExporter {
  private readonly tracerName = 'trace-generator';
  private readonly sdk = new NodeSDK();
  private tracerProviders = new Map<string, TracerProvider>();
  /**
   * Resource attributes the cached tracer providers were created with
   */
  private resourceAttributesKey = '{}';
  /**
   * Stable `service.instance.id` per service, so that all traces of a generator run belong to the same instances
   */
  private serviceInstanceIds = new Map<string, string>();
  private exporter: DynamicUrlExporter;

  constructor(hostname: string, port: number) {
    this.exporter = new DynamicUrlExporter(hostname, port);
    this.sdk.start();
  }

  setUrl(hostname: string, port: number) {
    this.exporter.setUrl(hostname, port);
  }

  private getServiceInstanceId(service: string): string {
    let instanceId = this.serviceInstanceIds.get(service);
    if (instanceId === undefined) {
      instanceId = randomUUID();
      this.serviceInstanceIds.set(service, instanceId);
    }
    return instanceId;
  }

  /**
   * Build the resource attributes of a service according to the OpenTelemetry semantic conventions.
   * The generated apps are Java-like, so the telemetry is declared to originate from the Java SDK.
   */
  private buildResourceAttributes(service: string, resourceAttributes: Attributes): Attributes {
    return {
      [ATTR_TELEMETRY_SDK_NAME]: SDK_INFO[ATTR_TELEMETRY_SDK_NAME],
      [ATTR_TELEMETRY_SDK_VERSION]: SDK_INFO[ATTR_TELEMETRY_SDK_VERSION],
      [ATTR_TELEMETRY_SDK_LANGUAGE]: TELEMETRY_SDK_LANGUAGE_VALUE_JAVA,
      [ATTR_SERVICE_INSTANCE_ID]: this.getServiceInstanceId(service),
      ...resourceAttributes,
      // Each generated app is its own service, so the service name may not be overridden
      [ATTR_SERVICE_NAME]: service,
    };
  }

  private getTracerProvider(service: string, resourceAttributes: Attributes): TracerProvider {
    // A resource is immutable, so tracer providers are recreated once the requested resource attributes change.
    // All spans of previous traces have already been exported, so the old providers can simply be discarded.
    const resourceAttributesKey = JSON.stringify(resourceAttributes);
    if (resourceAttributesKey !== this.resourceAttributesKey) {
      this.tracerProviders.clear();
      this.resourceAttributesKey = resourceAttributesKey;
    }

    let tracerProvider = this.tracerProviders.get(service);
    if (tracerProvider === undefined) {
      tracerProvider = new TracerProvider({
        resource: resourceFromAttributes(this.buildResourceAttributes(service, resourceAttributes)),
        spanProcessors: [new SimpleSpanProcessor({ exporter: this.exporter })],
      });
      this.tracerProviders.set(service, tracerProvider);
    }
    return tracerProvider;
  }

  private writeSpan(fakeSpan: FakeSpan, globalStartTime: HrTime, resourceAttributes: Attributes) {
    const opts: SpanOptions = {
      kind: fakeSpan.kind ?? SpanKind.INTERNAL,
      startTime: addHrTimes(globalStartTime, millisToHrTime(fakeSpan.relativeStartTime)),
      attributes: fakeSpan.attributes,
    };

    const tracer = this.getTracerProvider(fakeSpan.service, resourceAttributes).getTracer(this.tracerName);

    tracer.startActiveSpan(fakeSpan.name, opts, (span: Span) => {
      fakeSpan.children.forEach((childSpan) => {
        this.writeSpan(childSpan, globalStartTime, resourceAttributes);
      });
      span.end(addHrTimes(globalStartTime, millisToHrTime(fakeSpan.relativeEndTime)));
    });
  }

  /**
   * Export a trace and wait until the collector has acknowledged all of its spans
   * @param fakeTrace The trace to export
   * @param resourceAttributes Additional attributes for the resource of every service, e.g. `host.name`.
   *   Attributes such as `service.instance.id` or `telemetry.sdk.language` may be overridden, `service.name` may not.
   * @throws {TraceExportError} if any span could not be exported
   */
  async writeTrace(fakeTrace: FakeTrace, resourceAttributes: Attributes = {}): Promise<void> {
    // Spans are handed to the exporter synchronously when they end, so all exports
    // started while writing this trace belong to it
    const exports = this.exporter.collectExports(() => {
      fakeTrace.forEach((span) => {
        this.writeSpan(span, hrTime(), resourceAttributes);
      });
    });

    const results = await Promise.all(exports);
    const failure = results.find((result) => result.code !== ExportResultCode.SUCCESS);
    if (failure !== undefined) {
      const reason = failure.error?.message ?? 'unknown error';
      throw new TraceExportError(`Failed to export trace to ${this.exporter.url}: ${reason}`);
    }
    console.log('Trace written successfully');
  }

  async shutdown(): Promise<void> {
    await Promise.all(this.tracerProviders.values().map((t) => t.forceFlush()));
    return this.sdk.shutdown();
  }
}

/**
 * Delegates calls to an instance of {@link OTLPTraceExporter} and allows
 * dynamically changing the target URL by swapping out the underlying exporter instance.
 */
class DynamicUrlExporter implements SpanExporter {
  private hostname: string;
  private port: number;
  private exporter: OTLPTraceExporter;

  private collector: Array<Promise<ExportResult>> | null = null;

  constructor(hostname: string, port: number) {
    this.hostname = hostname;
    this.port = port;
    this.exporter = new OTLPTraceExporter({
      url: `http://${hostname}:${port}`,
      concurrencyLimit: Infinity,
    });
  }

  get url(): string {
    return `${this.hostname}:${this.port}`;
  }

  setUrl(hostname: string, port: number) {
    if (this.hostname === hostname && this.port === port) {
      return;
    }

    // Create the new exporter first, so the current one stays usable if this fails
    const newExporter = new OTLPTraceExporter({
      url: `http://${hostname}:${port}`,
      concurrencyLimit: Infinity,
    });
    const oldExporter = this.exporter;
    this.exporter = newExporter;
    this.hostname = hostname;
    this.port = port;
    oldExporter.shutdown().catch((error) => console.warn('Failed to shut down previous exporter:', error));
  }

  /**
   * Run the given function and return the results of all exports it started synchronously
   */
  collectExports(fn: () => void): Array<Promise<ExportResult>> {
    const collected: Array<Promise<ExportResult>> = [];
    const previous = this.collector;
    this.collector = collected;
    try {
      fn();
    } finally {
      this.collector = previous;
    }
    return collected;
  }

  export(spans: ReadableSpan[], resultCallback: (result: ExportResult) => void) {
    let resolveResult: (result: ExportResult) => void = () => {};
    this.collector?.push(new Promise<ExportResult>((resolve) => (resolveResult = resolve)));
    this.exporter.export(spans, (result) => {
      resolveResult(result);
      resultCallback(result);
    });
  }

  shutdown(): Promise<void> {
    return this.exporter.shutdown();
  }

  forceFlush?(): Promise<void> {
    return this.exporter.forceFlush();
  }
}
