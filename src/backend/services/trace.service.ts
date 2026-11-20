import { Attributes } from '@opentelemetry/api';
import { ATTR_HOST_IP, ATTR_HOST_NAME } from '../semconv';
import { TraceGenerationRequest } from '../shared/types';
import { constants } from '../constants';
import { CommunicationStyle, generateFakeTrace, TraceGenerationParameters } from '../generation';
import { LandscapeStore } from '../landscape';
import { FakeTraceExporter } from '../tracing';
import { getHostIPs, getHostname, isValidInteger } from '../utils';

export class TraceService {
  private landscapeStore: LandscapeStore;
  private traceExporter: FakeTraceExporter;

  constructor(landscapeStore: LandscapeStore, traceExporter: FakeTraceExporter) {
    this.landscapeStore = landscapeStore;
    this.traceExporter = traceExporter;
  }

  /**
   * Generate and export a trace
   */
  async generateAndExportTrace(request: TraceGenerationRequest): Promise<void> {
    const landscape = this.landscapeStore.getLandscape();
    if (landscape === null) {
      throw new Error('No landscape available. Please generate a landscape first.');
    }

    // Validate everything before touching the exporter
    this.validateTarget(request.targetHostname, request.targetPort);
    const traceParams = this.buildTraceParameters(request);
    this.validateTraceParameters(traceParams);

    // Generate trace
    const trace = generateFakeTrace(landscape, traceParams);

    // Export trace
    this.traceExporter.setUrl(request.targetHostname, request.targetPort);
    await this.traceExporter.writeTrace(trace, this.buildResourceAttributes(request));
  }

  /**
   * Build the resource attributes shared by all services of the trace. Describing the host is the
   * resource's responsibility according to the OpenTelemetry semantic conventions, not the span's.
   */
  private buildResourceAttributes(request: TraceGenerationRequest): Attributes {
    const resourceAttributes: Attributes = {
      [ATTR_HOST_NAME]: getHostname(),
    };
    const hostIPs = getHostIPs();
    if (hostIPs.length > 0) {
      resourceAttributes[ATTR_HOST_IP] = hostIPs;
    }
    return { ...resourceAttributes, ...request.resourceAttributes };
  }

  /**
   * Validate the OpenTelemetry Collector hostname and port
   */
  private validateTarget(hostname: unknown, port: number): void {
    if (typeof hostname !== 'string' || !/^[a-zA-Z0-9.-]+$/.test(hostname)) {
      throw new Error('Invalid targetHostname: must consist of letters, digits, dots and hyphens');
    }
    if (!Number.isInteger(port) || port < 1 || port > constants.PORT_MAX) {
      throw new Error(`Invalid targetPort: must be an integer between 1 and ${constants.PORT_MAX}`);
    }
  }

  /**
   * Build TraceGenerationParameters from request
   */
  private buildTraceParameters(request: TraceGenerationRequest): TraceGenerationParameters {
    // Convert string communication style to enum using constants map
    const communicationStyleKey = request.communicationStyle;

    // Ensure constants map exists
    if (!constants?.COMMUNICATION_STYLE_NAMES) {
      throw new Error('COMMUNICATION_STYLE_NAMES not found in constants');
    }

    const communicationStyle = constants.COMMUNICATION_STYLE_NAMES[communicationStyleKey];
    if (communicationStyle === undefined || communicationStyle === null) {
      const availableKeys = Object.keys(constants.COMMUNICATION_STYLE_NAMES).join(', ');
      throw new Error(`Unknown communication style: "${communicationStyleKey}". Available styles: ${availableKeys}`);
    }

    return {
      duration: request.duration,
      callCount: request.callCount,
      maxConnectionDepth: request.maxCallDepth,
      communicationStyle,
      allowCyclicCalls: request.allowCyclicCalls,
      visitAllMethods: request.visitAllMethods || false,
      fixedAttributes: { ...request.customAttributes },
      seed:
        request.traceSeed !== undefined && isValidInteger(String(request.traceSeed))
          ? parseInt(String(request.traceSeed))
          : undefined,
    };
  }

  /**
   * Validate trace generation parameters
   */
  private validateTraceParameters(params: TraceGenerationParameters): void {
    // Number.isInteger / Number.isFinite also reject NaN, which results from unparseable input
    if (!Number.isFinite(params.duration) || params.duration < 1) {
      throw new Error('Invalid duration: must be >= 1');
    }
    if (!Number.isInteger(params.callCount) || params.callCount < 1) {
      throw new Error('Invalid callCount: must be an integer >= 1');
    }
    if (!Number.isInteger(params.maxConnectionDepth) || params.maxConnectionDepth < 1) {
      throw new Error('Invalid maxConnectionDepth: must be an integer >= 1');
    }
  }

  /**
   * Parse request body into TraceGenerationRequest
   */
  parseTraceRequest(body: any, communicationStyleMap: Record<string, CommunicationStyle>): TraceGenerationRequest {
    if (!(body.communicationStyle in communicationStyleMap)) {
      throw new Error(`Unknown communication style ${body.communicationStyle}`);
    }

    const customAttributes = this.parseAttributes(body, 'customAttribute');
    const resourceAttributes = this.parseAttributes(body, 'resourceAttribute');

    return {
      targetHostname: body.targetHostname,
      targetPort: parseInt(body.targetPort),
      duration: parseInt(body.duration),
      callCount: parseInt(body.callCount),
      maxCallDepth: parseInt(body.maxCallDepth),
      communicationStyle: body.communicationStyle, // Keep as string, will be converted to enum in buildTraceParameters
      allowCyclicCalls: body.allowCyclicCalls === true || body.allowCyclicCalls === 'on',
      visitAllMethods: body.visitAllMethods === true || body.visitAllMethods === 'on',
      traceSeed:
        body.traceSeed !== undefined && isValidInteger(String(body.traceSeed)) ? parseInt(body.traceSeed) : undefined,
      customAttributes,
      resourceAttributes,
    };
  }

  /**
   * Parse attributes given as numbered `key_<name>N` and `value_<name>N` fields, starting with N = 1
   */
  private parseAttributes(body: any, name: string): Record<string, string> {
    const attributes: Record<string, string> = {};
    for (let i = 1; `key_${name}${i}` in body && `value_${name}${i}` in body; i++) {
      const key = body[`key_${name}${i}`];
      const val = body[`value_${name}${i}`];
      if (typeof key === 'string' && typeof val === 'string') {
        attributes[key] = val;
      }
    }
    return attributes;
  }
}
