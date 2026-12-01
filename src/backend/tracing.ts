import { randomUUID } from 'crypto';
import { Attributes, Context, HrTime, ROOT_CONTEXT, SpanKind, SpanOptions, trace } from '@opentelemetry/api';
import { ReadableSpan, SpanExporter, SpanProcessor, TracerProvider } from '@opentelemetry/sdk-trace';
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

/**
 * Maximum number of spans sent to the collector in a single export request.
 * Matches the default batch size of the OpenTelemetry BatchSpanProcessor.
 */
const MAX_EXPORT_BATCH_SIZE = 512;

export class FakeTraceExporter {
  private readonly tracerName = 'trace-generator';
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
  private spanCollector = new SpanCollector();

  constructor(hostname: string, port: number) {
    this.exporter = new DynamicUrlExporter(hostname, port);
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
        spanProcessors: [this.spanCollector],
      });
      this.tracerProviders.set(service, tracerProvider);
    }
    return tracerProvider;
  }

  /**
   * Write a span and its children. The parent is passed explicitly instead of relying on the active context,
   * so that generated traces are never attached to the trace generator's own telemetry (see `instrumentation.ts`).
   */
  private writeSpan(
    fakeSpan: FakeSpan,
    globalStartTime: HrTime,
    resourceAttributes: Attributes,
    parentContext: Context = ROOT_CONTEXT
  ) {
    const opts: SpanOptions = {
      kind: fakeSpan.kind ?? SpanKind.INTERNAL,
      startTime: addHrTimes(globalStartTime, millisToHrTime(fakeSpan.relativeStartTime)),
      attributes: fakeSpan.attributes,
    };

    const tracer = this.getTracerProvider(fakeSpan.service, resourceAttributes).getTracer(this.tracerName);

    const span = tracer.startSpan(fakeSpan.name, opts, parentContext);
    const spanContext = trace.setSpan(parentContext, span);
    fakeSpan.children.forEach((childSpan) => {
      this.writeSpan(childSpan, globalStartTime, resourceAttributes, spanContext);
    });
    span.end(addHrTimes(globalStartTime, millisToHrTime(fakeSpan.relativeEndTime)));
  }

  /**
   * Export a trace and wait until the collector has acknowledged all of its spans
   * @param fakeTrace The trace to export
   * @param resourceAttributes Additional attributes for the resource of every service, e.g. `host.name`.
   *   Attributes such as `service.instance.id` or `telemetry.sdk.language` may be overridden, `service.name` may not.
   * @throws {TraceExportError} if any span could not be exported
   */
  async writeTrace(fakeTrace: FakeTrace, resourceAttributes: Attributes = {}): Promise<void> {
    // Spans are handed to the collector synchronously when they end, so draining it
    // right after writing yields exactly the spans of this trace
    fakeTrace.forEach((span) => {
      this.writeSpan(span, hrTime(), resourceAttributes);
    });
    const spans = this.spanCollector.drain();

    // Export the spans in batches, one request at a time. Sending one request per span, all at once,
    // overwhelms the collector for large traces ("sending queue is full").
    for (let i = 0; i < spans.length; i += MAX_EXPORT_BATCH_SIZE) {
      const result = await this.exporter.exportAsync(spans.slice(i, i + MAX_EXPORT_BATCH_SIZE));
      if (result.code !== ExportResultCode.SUCCESS) {
        const reason = result.error?.message ?? 'unknown error';
        throw new TraceExportError(`Failed to export trace to ${this.exporter.url}: ${reason}`);
      }
    }
    console.log(`Trace with ${spans.length} spans written successfully`);
  }

  async shutdown(): Promise<void> {
    return this.exporter.shutdown();
  }
}

/**
 * Collects ended spans, so that they can be exported in batches once a whole trace has been written
 */
class SpanCollector implements SpanProcessor {
  private spans: Array<ReadableSpan> = [];

  onStart(): void {}

  onEnd(span: ReadableSpan): void {
    this.spans.push(span);
  }

  /**
   * Return all spans collected so far and clear the collection
   */
  drain(): Array<ReadableSpan> {
    const spans = this.spans;
    this.spans = [];
    return spans;
  }

  forceFlush(): Promise<void> {
    return Promise.resolve();
  }

  shutdown(): Promise<void> {
    this.spans = [];
    return Promise.resolve();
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

  constructor(hostname: string, port: number) {
    this.hostname = hostname;
    this.port = port;
    this.exporter = new OTLPTraceExporter({
      url: `http://${hostname}:${port}`,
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
    });
    const oldExporter = this.exporter;
    this.exporter = newExporter;
    this.hostname = hostname;
    this.port = port;
    oldExporter.shutdown().catch((error) => console.warn('Failed to shut down previous exporter:', error));
  }

  export(spans: ReadableSpan[], resultCallback: (result: ExportResult) => void) {
    this.exporter.export(spans, resultCallback);
  }

  exportAsync(spans: ReadableSpan[]): Promise<ExportResult> {
    return new Promise((resolve) => this.export(spans, resolve));
  }

  shutdown(): Promise<void> {
    return this.exporter.shutdown();
  }

  forceFlush?(): Promise<void> {
    return this.exporter.forceFlush();
  }
}
