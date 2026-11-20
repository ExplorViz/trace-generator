import { Attributes } from '@opentelemetry/api';
import { TraceGenerationRequest } from '../shared/types';
import { constants } from '../constants';
import { CommunicationStyle, generateFakeTrace, TraceGenerationParameters } from '../generation';
import { LandscapeStore } from '../landscape';
import { FakeTraceExporter } from '../tracing';
import { getHostIP, getHostname, isValidInteger } from '../utils';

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
    await this.traceExporter.writeTrace(trace);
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
      fixedAttributes: {
        ...request.customAttributes,
        host: getHostname(),
        host_address: getHostIP(),
      } as Attributes,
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

    // Parse custom attributes
    const customAttributes: Record<string, string> = {};
    let customAttrCounter = 1;

    while (`key_customAttribute${customAttrCounter}` in body && `value_customAttribute${customAttrCounter}` in body) {
      const key = body[`key_customAttribute${customAttrCounter}`];
      const val = body[`value_customAttribute${customAttrCounter}`];
      if (typeof key === 'string' && typeof val === 'string') {
        customAttributes[key] = val;
      }
      customAttrCounter++;
    }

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
    };
  }
}
