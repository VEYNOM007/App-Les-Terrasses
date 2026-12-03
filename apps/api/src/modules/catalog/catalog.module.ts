import { Module } from '@nestjs/common';
import { CatalogService } from './catalog.service';
import { CatalogController, StudyCatalogController } from './catalog.controller';

@Module({
  providers: [CatalogService],
  controllers: [CatalogController, StudyCatalogController],
})
export class CatalogModule {}
