import { Controller, Get, Res } from '@nestjs/common';
import { Response } from 'express';
import { MetricsModule } from './metrics.module';

@Controller('metrics')
export class MetricsController {
  @Get()
  async metrics(@Res() res: Response): Promise<void> {
    const registry = MetricsModule.registry;
    res.set('Content-Type', registry.contentType);
    res.end(await registry.metrics());
  }
}

// Exposes Prometheus scrape endpoint.
