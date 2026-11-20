import { Info, Play, Send, Square } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { TraceGenerationRequest } from '../../backend/shared/types';
import { apiClient } from '../api/client';
import { AttributeDefaults, AttributeEditor, attributesToRecord, createAttributes } from './AttributeEditor';

interface TraceGenerationFormProps {
  onError: (error: string) => void;
  onSuccess?: (message: string) => void;
}

/**
 * Attributes describing the entity producing the telemetry (e.g. a service instance) belong to the resource
 * according to the OpenTelemetry semantic conventions. ExplorViz looks for the landscape token in the
 * resource attributes first. `service.name`, `service.instance.id`, `telemetry.sdk.*` and `host.*` are set
 * by the backend, but all of them except `service.name` may be overridden here.
 */
const DEFAULT_RESOURCE_ATTRIBUTES: AttributeDefaults = [
  { key: 'explorviz.token.id', value: 'mytokenvalue' },
  { key: 'explorviz.token.secret', value: 'mytokensecret' },
];

const DEFAULT_SPAN_ATTRIBUTES: AttributeDefaults = [];

export function TraceGenerationForm({ onError, onSuccess }: TraceGenerationFormProps) {
  const [formData, setFormData] = useState<Omit<TraceGenerationRequest, 'customAttributes' | 'resourceAttributes'>>({
    targetHostname: 'otel-collector',
    targetPort: 4317,
    duration: 1000,
    callCount: 50,
    maxCallDepth: 10,
    communicationStyle: 'true_random',
    allowCyclicCalls: false,
    visitAllMethods: false,
    traceSeed: undefined,
  });
  const [resourceAttributes, setResourceAttributes] = useState(() => createAttributes(DEFAULT_RESOURCE_ATTRIBUTES));
  const [spanAttributes, setSpanAttributes] = useState(() => createAttributes(DEFAULT_SPAN_ATTRIBUTES));
  const [loading, setLoading] = useState(false);
  const [isRepeating, setIsRepeating] = useState(false);
  const [intervalMs, setIntervalMs] = useState(1000);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const formRef = useRef<HTMLFormElement>(null);

  const updateValue = <K extends keyof typeof formData>(field: K, value: (typeof formData)[K]) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
  };

  const handleInputChange = (field: keyof typeof formData, value: string, isNumber: boolean = true) => {
    if (isNumber) {
      const numValue = parseInt(value, 10);
      if (!isNaN(numValue)) {
        updateValue(field as keyof typeof formData, numValue as any);
      }
    } else {
      updateValue(field as keyof typeof formData, value as any);
    }
  };

  const stopRepeating = () => {
    setIsRepeating(false);
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
  };

  const sendTrace = async () => {
    const request: TraceGenerationRequest = {
      ...formData,
      customAttributes: attributesToRecord(spanAttributes),
      resourceAttributes: attributesToRecord(resourceAttributes),
    };

    try {
      await apiClient.generateTrace(request);
      onSuccess?.('Trace generated and sent successfully!');
    } catch (err: any) {
      onError(err.message || 'Failed to generate trace');
      // Stop repeating on error
      stopRepeating();
    }
  };

  // Always holds the latest sendTrace, so repeated sends pick up form changes made while repeating
  const sendTraceRef = useRef(sendTrace);
  useEffect(() => {
    sendTraceRef.current = sendTrace;
  });

  const startRepeating = () => {
    // The start button is not a submit button, so run the form's validation explicitly
    if (formRef.current && !formRef.current.reportValidity()) {
      return;
    }
    if (!Number.isInteger(intervalMs) || intervalMs < 100) {
      onError('Interval must be at least 100ms');
      return;
    }
    setIsRepeating(true);
    // Send immediately
    sendTraceRef.current();
    // Then set up interval
    intervalRef.current = setInterval(() => {
      sendTraceRef.current();
    }, intervalMs);
  };

  // Cleanup interval on unmount
  useEffect(() => {
    return () => {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
      }
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);

    try {
      await sendTrace();
    } finally {
      setLoading(false);
    }
  };

  return (
    <form ref={formRef} onSubmit={handleSubmit} className="space-y-6">
      {/* OpenTelemetry Collector Settings */}
      <div>
        <h3 className="text-xl font-bold text-primary mb-4">OpenTelemetry Collector Settings</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="space-y-2">
            <label className="flex items-center gap-2 text-sm font-medium text-primary">
              Target hostname
              <div className="group relative">
                <span className="info-icon">
                  <Info className="w-4 h-4" />
                </span>
                <span className="tooltip w-64">Hostname of the OpenTelemetry Collector</span>
              </div>
            </label>
            <input
              type="text"
              value={formData.targetHostname}
              onChange={(e) => updateValue('targetHostname', e.target.value)}
              pattern="[a-zA-Z0-9\.\-]+"
              required
              className="material-input w-full"
              placeholder="otel-collector"
            />
          </div>

          <div className="space-y-2">
            <label className="flex items-center gap-2 text-sm font-medium text-primary">
              Target port
              <div className="group relative">
                <span className="info-icon">
                  <Info className="w-4 h-4" />
                </span>
                <span className="tooltip w-64">Port of the OpenTelemetry Collector</span>
              </div>
            </label>
            <input
              type="number"
              min="1"
              max="65535"
              step="1"
              value={formData.targetPort}
              onChange={(e) => handleInputChange('targetPort', e.target.value)}
              required
              className="material-input w-full"
            />
          </div>
        </div>
      </div>

      {/* Trace Generation Settings */}
      <div>
        <h3 className="text-xl font-bold text-primary mb-4">Trace Generation Settings</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="space-y-2">
            <label className="flex items-center gap-2 text-sm font-medium text-primary">
              Duration (ms)
              <div className="group relative">
                <span className="info-icon">
                  <Info className="w-4 h-4" />
                </span>
                <span className="tooltip w-64">How long the trace should last (calls evenly distributed)</span>
              </div>
            </label>
            <div className="range-slider-container">
              <input
                type="range"
                min="100"
                max="10000"
                value={Math.min(formData.duration, 10000)}
                onChange={(e) => updateValue('duration', parseInt(e.target.value))}
              />
              <input
                type="number"
                value={formData.duration}
                onChange={(e) => handleInputChange('duration', e.target.value)}
                className="material-input text-center"
                min="100"
              />
            </div>
          </div>

          <div className="space-y-2">
            <label className="flex items-center gap-2 text-sm font-medium text-primary">
              Method Call Count
              <div className="group relative">
                <span className="info-icon">
                  <Info className="w-4 h-4" />
                </span>
                <span className="tooltip w-64">Number of method calls in the trace</span>
              </div>
            </label>
            <div className="range-slider-container">
              <input
                type="range"
                min="1"
                max="250"
                value={Math.min(formData.callCount, 250)}
                onChange={(e) => updateValue('callCount', parseInt(e.target.value))}
              />
              <input
                type="number"
                value={formData.callCount}
                onChange={(e) => handleInputChange('callCount', e.target.value)}
                className="material-input text-center"
                min="1"
              />
            </div>
          </div>

          <div className="space-y-2">
            <label className="flex items-center gap-2 text-sm font-medium text-primary">
              Max Call Depth
              <div className="group relative">
                <span className="info-icon">
                  <Info className="w-4 h-4" />
                </span>
                <span className="tooltip w-64">
                  Maximum nesting depth of method calls, including the entry call (minimum 2)
                </span>
              </div>
            </label>
            <div className="range-slider-container">
              <input
                type="range"
                min="2"
                max="100"
                value={Math.min(formData.maxCallDepth, 100)}
                onChange={(e) => updateValue('maxCallDepth', parseInt(e.target.value))}
              />
              <input
                type="number"
                value={formData.maxCallDepth}
                onChange={(e) => handleInputChange('maxCallDepth', e.target.value)}
                className="material-input text-center"
                min="2"
              />
            </div>
          </div>

          <div className="space-y-2">
            <label className="flex items-center gap-2 text-sm font-medium text-primary">
              Communication Style
              <div className="group relative">
                <span className="info-icon">
                  <Info className="w-4 h-4" />
                </span>
                <span className="tooltip w-80">
                  True Random: Random class selection
                  <br />
                  Cohesive: Stay within packages
                  <br />
                  Random Exit: Mostly within packages, sometimes exit
                </span>
              </div>
            </label>
            <select
              value={formData.communicationStyle}
              onChange={(e) => updateValue('communicationStyle', e.target.value)}
              required
              className="material-input w-full"
            >
              <option value="true_random">True Random</option>
              <option value="cohesive">Cohesive</option>
              <option value="random_exit">Random Exit</option>
            </select>
          </div>

          <label className="flex items-center gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={formData.allowCyclicCalls}
              onChange={(e) => updateValue('allowCyclicCalls', e.target.checked)}
              className="w-5 h-5 rounded border-muted bg-light text-primary-color focus:ring-2 focus:ring-primary"
            />
            <span className="text-sm font-medium text-primary">Allow cyclic calls</span>
            <div className="group relative">
              <span className="info-icon">
                <Info className="w-4 h-4" />
              </span>
              <span className="tooltip w-64">Allow loops and recursive calls in the trace</span>
            </div>
          </label>

          <label className="flex items-center gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={formData.visitAllMethods}
              onChange={(e) => updateValue('visitAllMethods', e.target.checked)}
              className="w-5 h-5 rounded border-muted bg-light text-primary-color focus:ring-2 focus:ring-primary"
            />
            <span className="text-sm font-medium text-primary">Visit all methods</span>
            <div className="group relative">
              <span className="info-icon">
                <Info className="w-4 h-4" />
              </span>
              <span className="tooltip w-80">
                Visit every method in the landscape at least once. Call count will be adjusted automatically.
              </span>
            </div>
          </label>

          {/* Seed Field */}
          <div className="space-y-2">
            <label className="flex items-center gap-2 text-sm font-medium text-primary">
              Numerical Seed (optional)
              <div className="group relative">
                <span className="info-icon">
                  <Info className="w-4 h-4" />
                </span>
                <span className="tooltip w-64">
                  Random seed for reproducible traces. Leave empty for random generation.
                </span>
              </div>
            </label>
            <input
              type="number"
              value={formData.traceSeed ?? ''}
              onChange={(e) => {
                const value = e.target.value;
                if (value === '') {
                  updateValue('traceSeed', undefined);
                } else {
                  const numValue = parseInt(value, 10);
                  if (!isNaN(numValue)) {
                    updateValue('traceSeed', numValue);
                  }
                }
              }}
              placeholder="Random"
              className="material-input w-full"
            />
          </div>
        </div>
      </div>

      <AttributeEditor
        title="Resource Attributes"
        tooltip="Attributes describing every generated service, e.g. the ExplorViz landscape token"
        attributes={resourceAttributes}
        defaults={DEFAULT_RESOURCE_ATTRIBUTES}
        onChange={setResourceAttributes}
      />

      <AttributeEditor
        title="Span Attributes"
        tooltip="Fixed attributes included with every generated span"
        attributes={spanAttributes}
        defaults={DEFAULT_SPAN_ATTRIBUTES}
        onChange={setSpanAttributes}
      />

      <button
        type="submit"
        disabled={loading || isRepeating}
        className="material-button w-full md:w-auto flex items-center gap-2"
      >
        <Send className="w-5 h-5" />
        {isRepeating ? 'Stop Repeating First' : 'Generate and Send Trace'}
      </button>

      {/* Repeated Sending Settings */}
      <div>
        <h3 className="text-xl font-bold text-primary mb-4">Repeated Sending</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="space-y-2">
            <label className="flex items-center gap-2 text-sm font-medium text-primary">
              Interval (ms)
              <div className="group relative">
                <span className="info-icon">
                  <Info className="w-4 h-4" />
                </span>
                <span className="tooltip w-64">Time interval between trace sends in milliseconds (minimum 100ms)</span>
              </div>
            </label>
            <div className="range-slider-container">
              <input
                type="range"
                min="100"
                max="60000"
                step="100"
                value={Math.min(Math.max(intervalMs, 100), 60000)}
                onChange={(e) => setIntervalMs(parseInt(e.target.value))}
                disabled={isRepeating}
              />
              <input
                type="number"
                value={intervalMs}
                onChange={(e) => {
                  // Accept intermediate values while typing; the minimum is enforced when starting
                  const value = parseInt(e.target.value, 10);
                  if (!isNaN(value)) {
                    setIntervalMs(value);
                  }
                }}
                className="material-input text-center"
                min="100"
                disabled={isRepeating}
              />
            </div>
          </div>
          <div className="flex items-end gap-3">
            {!isRepeating ? (
              <button
                type="button"
                onClick={startRepeating}
                disabled={loading || intervalMs < 100}
                className="material-button flex items-center gap-2"
              >
                <Play className="w-5 h-5" />
                Start Repeating
              </button>
            ) : (
              <button
                type="button"
                onClick={stopRepeating}
                className="material-button bg-danger hover:bg-danger-dark flex items-center gap-2"
              >
                <Square className="w-5 h-5" />
                Stop Repeating
              </button>
            )}
            {isRepeating && (
              <div className="flex items-center gap-2 text-sm text-primary">
                <div className="w-2 h-2 bg-danger rounded-full animate-pulse"></div>
                <span>Sending every {intervalMs}ms</span>
              </div>
            )}
          </div>
        </div>
      </div>
    </form>
  );
}
