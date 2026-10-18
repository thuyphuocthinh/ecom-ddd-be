import { Module } from '@nestjs/common';
import { AdminDashboardController } from './presentation/controllers/admin-dashboard.controller.js';
import { AdminDashboardService } from './application/services/admin-dashboard.service.js';

@Module({
  controllers: [AdminDashboardController],
  providers: [AdminDashboardService],
  exports: [AdminDashboardService],
})
export class DashboardModule {}
