import { CleanedLandscape, LandscapeGenerationRequest, TraceGenerationRequest } from '../../backend/shared/types';

const API_BASE_URL = '/api';

export class ApiClient {
  /**
   * Get current landscape
   */
  async getLandscape(): Promise<CleanedLandscape[]> {
    const response = await fetch(`${API_BASE_URL}/landscape`);
    if (response.status === 404) {
      return [];
    }
    if (!response.ok) {
      throw new Error(`Failed to fetch landscape: ${response.statusText}`);
    }
    return response.json();
  }

  /**
   * Generate new landscape
   */
  async generateLandscape(params: LandscapeGenerationRequest): Promise<CleanedLandscape[]> {
    const response = await fetch(`${API_BASE_URL}/landscape`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(params),
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.error || 'Failed to generate landscape');
    }

    return response.json();
  }

  /**
   * Update landscape
   */
  async updateLandscape(landscape: CleanedLandscape[]): Promise<CleanedLandscape[]> {
    const response = await fetch(`${API_BASE_URL}/landscape`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(landscape),
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.error || 'Failed to update landscape');
    }

    return response.json();
  }

  /**
   * Generate and export trace
   */
  async generateTrace(params: TraceGenerationRequest): Promise<void> {
    // Convert attributes to key_customAttributeX / key_resourceAttributeX format
    const body: any = {
      targetHostname: params.targetHostname,
      targetPort: params.targetPort,
      duration: params.duration,
      callCount: params.callCount,
      maxCallDepth: params.maxCallDepth,
      communicationStyle: params.communicationStyle,
      allowCyclicCalls: params.allowCyclicCalls,
      visitAllMethods: params.visitAllMethods,
      traceSeed: params.traceSeed,
    };

    const addAttributes = (name: string, attributes: Record<string, string> = {}) => {
      Object.entries(attributes).forEach(([key, value], idx) => {
        body[`key_${name}${idx + 1}`] = key;
        body[`value_${name}${idx + 1}`] = value;
      });
    };
    addAttributes('customAttribute', params.customAttributes);
    addAttributes('resourceAttribute', params.resourceAttributes);

    const response = await fetch(`${API_BASE_URL}/traces`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.error || 'Failed to generate trace');
    }
  }

  /**
   * List available preset landscapes
   */
  async listPresetLandscapes(): Promise<Array<{ name: string; filename: string }>> {
    const response = await fetch(`${API_BASE_URL}/landscape/presets`);
    if (!response.ok) {
      throw new Error(`Failed to list preset landscapes: ${response.statusText}`);
    }
    return response.json();
  }

  /**
   * Load a preset landscape
   */
  async loadPresetLandscape(presetName: string): Promise<CleanedLandscape[]> {
    const response = await fetch(`${API_BASE_URL}/landscape/presets/${presetName}`);
    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.error || `Failed to load preset landscape: ${response.statusText}`);
    }
    return response.json();
  }
}

export const apiClient = new ApiClient();
