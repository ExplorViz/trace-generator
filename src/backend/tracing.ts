import { Span, SpanOptions, Attributes } from '@opentelemetry/api';
import { NodeSDK } from '@opentelemetry/sdk-node';
import { ReadableSpan, SimpleSpanProcessor, SpanExporter, TracerProvider } from '@opentelemetry/sdk-trace';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-grpc';
import { resourceFromAttributes } from '@opentelemetry/resources';
import { ATTR_SERVICE_NAME, ATTR_TELEMETRY_SDK_LANGUAGE } from '@opentelemetry/semantic-conventions';
import { HrTime } from '@opentelemetry/api';
import { addHrTimes, ExportResult, ExportResultCode, hrTime, millisToHrTime } from '@opentelemetry/core';

export interface FakeSpan {
  name: string;
  service: string;
  relativeStartTime: number;
  relativeEndTime: number;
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
  private exporter: DynamicUrlExporter;

  constructor(hostname: string, port: number) {
    this.exporter = new DynamicUrlExporter(hostname, port);
    this.sdk.start();
  }

  setUrl(hostname: string, port: number) {
    this.exporter.setUrl(hostname, port);
  }

  private writeSpan(fakeSpan: FakeSpan, globalStartTime: HrTime) {
    const opts: SpanOptions = {
      startTime: addHrTimes(globalStartTime, millisToHrTime(fakeSpan.relativeStartTime)),
      attributes: fakeSpan.attributes,
    };

    let tracerProvider = this.tracerProviders.get(fakeSpan.service);
    if (tracerProvider === undefined) {
      tracerProvider = new TracerProvider({
        resource: resourceFromAttributes({
          [ATTR_SERVICE_NAME]: fakeSpan.service,
          [ATTR_TELEMETRY_SDK_LANGUAGE]: 'java',
        }),
        spanProcessors: [new SimpleSpanProcessor({ exporter: this.exporter })],
      });
      this.tracerProviders.set(fakeSpan.service, tracerProvider);
    }
    const tracer = tracerProvider.getTracer(this.tracerName);

    tracer.startActiveSpan(fakeSpan.name, opts, (span: Span) => {
      fakeSpan.children.forEach((childSpan) => {
        this.writeSpan(childSpan, globalStartTime);
      });
      span.end(addHrTimes(globalStartTime, millisToHrTime(fakeSpan.relativeEndTime)));
    });
  }

  /**
   * Export a trace and wait until the collector has acknowledged all of its spans
   * @throws {TraceExportError} if any span could not be exported
   */
  async writeTrace(fakeTrace: FakeTrace): Promise<void> {
    // Spans are handed to the exporter synchronously when they end, so all exports
    // started while writing this trace belong to it
    const exports = this.exporter.collectExports(() => {
      fakeTrace.forEach((span) => {
        this.writeSpan(span, hrTime());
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
