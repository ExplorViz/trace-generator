/**
 * OpenTelemetry instrumentation of the trace generator itself (not of the generated traces).
 *
 * Must be preloaded with `node --import`, so that the instrumentations are registered before Express is imported.
 * Like the other ExplorViz services, it is disabled by default and configured via environment variables:
 * - `OTEL_SDK_DISABLED`: set to `false` to export telemetry
 * - `OTEL_ENDPOINT`: OTLP gRPC endpoint of the OpenTelemetry Collector
 */
import 'dotenv/config';
import { register as registerAsyncHooks } from 'node:module';
import { register as registerSyncHooks, supportsSyncHooks } from 'import-in-the-middle/register-hooks.mjs';
import { OTLPMetricExporter } from '@opentelemetry/exporter-metrics-otlp-grpc';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-grpc';
import { ExpressInstrumentation } from '@opentelemetry/instrumentation-express';
import { HttpInstrumentation } from '@opentelemetry/instrumentation-http';
import { RuntimeNodeInstrumentation } from '@opentelemetry/instrumentation-runtime-node';
import { PeriodicExportingMetricReader } from '@opentelemetry/sdk-metrics';
import { NodeSDK } from '@opentelemetry/sdk-node';

const DEFAULT_SERVICE_NAME = 'trace-generator';
const DEFAULT_ENDPOINT = 'http://localhost:4317';

function isSdkDisabled(): boolean {
  return (process.env.OTEL_SDK_DISABLED ?? 'true').trim().toLowerCase() !== 'false';
}

function startInstrumentation(): void {
  // Hook into the ESM loader, so that imported modules such as Express can be instrumented.
  // `module.register()` is deprecated in favor of the synchronous `module.registerHooks()`,
  // which only works on recent Node.js versions.
  if (supportsSyncHooks()) {
    registerSyncHooks();
  } else {
    registerAsyncHooks('@opentelemetry/instrumentation/hook.mjs', import.meta.url);
  }

  const endpoint = process.env.OTEL_ENDPOINT || DEFAULT_ENDPOINT;

  const sdk = new NodeSDK({
    serviceName: process.env.OTEL_SERVICE_NAME || DEFAULT_SERVICE_NAME,
    traceExporter: new OTLPTraceExporter({ url: endpoint }),
    metricReaders: [new PeriodicExportingMetricReader({ exporter: new OTLPMetricExporter({ url: endpoint }) })],
    // The trace generator only logs to the console, so there are no logs to export
    logRecordProcessors: [],
    instrumentations: [
      new HttpInstrumentation({
        ignoreIncomingRequestHook: (request) => request.url === '/health',
      }),
      new ExpressInstrumentation(),
      new RuntimeNodeInstrumentation(),
    ],
  });
  sdk.start();
  console.log(`OpenTelemetry instrumentation enabled, exporting to ${endpoint}`);

  const shutdown = () => {
    sdk
      .shutdown()
      .catch((error) => console.warn('Failed to shut down OpenTelemetry SDK:', error))
      .finally(() => process.exit(0));
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
}

if (!isSdkDisabled()) {
  startInstrumentation();
}
