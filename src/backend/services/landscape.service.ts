import { generateFakeApps } from '../generation';
import { LandscapeStore } from '../landscape';
import { AppGenerationParameters } from '../shared/types';
import { isValidInteger } from '../utils';
import { convertStructureLandscapeToRegular, isStructureLandscape } from '../utils/landscape-structure-converter';
import {
  CleanedLandscape,
  cleanLandscapeForSerialization,
  reconstructParentReferences,
} from '../utils/landscape.utils';

export class LandscapeService {
  private landscapeStore: LandscapeStore;

  constructor(landscapeStore: LandscapeStore) {
    this.landscapeStore = landscapeStore;
  }

  /**
   * Generate a new landscape based on parameters
   */
  generateLandscape(params: AppGenerationParameters): CleanedLandscape[] {
    this.validateGenerationParameters(params);
    const apps = generateFakeApps(params);
    this.landscapeStore.setLandscape(apps);
    return cleanLandscapeForSerialization(apps);
  }

  /**
   * Get the current landscape
   */
  getLandscape(): CleanedLandscape[] | null {
    const landscape = this.landscapeStore.getLandscape();
    if (landscape === null) {
      return null;
    }
    return cleanLandscapeForSerialization(landscape);
  }

  /**
   * Update the landscape
   */
  updateLandscape(landscapeData: any): CleanedLandscape[] {
    // Convert structure landscape format to regular format (array of CleanedLandscape), if applicable
    const regularData = isStructureLandscape(landscapeData)
      ? convertStructureLandscapeToRegular(landscapeData)
      : landscapeData;
    if (!Array.isArray(regularData)) {
      throw new Error('Landscape must be an array or structure landscape format');
    }

    // Serialize before storing, so that an invalid landscape is rejected without replacing the current one
    const landscape = reconstructParentReferences(regularData);
    const cleaned = cleanLandscapeForSerialization(landscape);
    this.landscapeStore.setLandscape(landscape);
    return cleaned;
  }

  /**
   * Validate landscape generation parameters
   */
  private validateGenerationParameters(params: AppGenerationParameters): void {
    // Number.isInteger / Number.isFinite also reject NaN, which results from unparseable input
    const integerMinimums: Array<[keyof AppGenerationParameters, number]> = [
      ['appCount', 1],
      ['packageDepth', 0],
      ['minClassCount', 1],
      ['maxClassCount', 1],
      ['minMethodCount', 1],
      ['maxMethodCount', 1],
    ];
    for (const [key, min] of integerMinimums) {
      if (!Number.isInteger(params[key]) || (params[key] as number) < min) {
        throw new Error(`Invalid ${key}: must be an integer >= ${min}`);
      }
    }
    if (params.maxClassCount < params.minClassCount) {
      throw new Error('maxClassCount must be >= minClassCount');
    }
    if (params.maxMethodCount < params.minMethodCount) {
      throw new Error('maxMethodCount must be >= minMethodCount');
    }
    if (!Number.isFinite(params.balance) || params.balance < 0 || params.balance > 1) {
      throw new Error('balance must be between 0 and 1');
    }
  }

  /**
   * Parse request body into AppGenerationParameters
   */
  parseGenerationRequest(body: any): AppGenerationParameters {
    return {
      appCount: parseInt(body.appCount),
      packageDepth: parseInt(body.packageDepth),
      minClassCount: parseInt(body.minClassCount),
      maxClassCount: parseInt(body.maxClassCount),
      minMethodCount: parseInt(body.minMethodCount),
      maxMethodCount: parseInt(body.maxMethodCount),
      balance: parseFloat(body.balance),
      seed:
        body.landscapeSeed !== undefined && isValidInteger(String(body.landscapeSeed))
          ? parseInt(body.landscapeSeed)
          : undefined,
    };
  }
}
