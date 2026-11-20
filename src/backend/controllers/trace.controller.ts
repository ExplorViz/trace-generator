import { Request, Response } from 'express';
import { constants } from '../constants';
import { TraceService } from '../services/trace.service';
import { TraceExportError } from '../tracing';

export class TraceController {
  private traceService: TraceService;

  constructor(traceService: TraceService) {
    this.traceService = traceService;
  }

  /**
   * POST /api/traces - Generate and export trace
   */
  generateTrace = async (req: Request, res: Response): Promise<void> => {
    let request;
    try {
      request = this.traceService.parseTraceRequest(req.body, constants.COMMUNICATION_STYLE_NAMES);
    } catch (error: any) {
      res.status(400).json({ error: error.message || 'Failed to generate trace' });
      return;
    }

    try {
      await this.traceService.generateAndExportTrace(request);
      res.status(204).send();
    } catch (error: any) {
      // Export failures are caused by the collector, not by the request
      const status = error instanceof TraceExportError ? 502 : 400;
      res.status(status).json({ error: error.message || 'Failed to generate trace' });
    }
  };
}
