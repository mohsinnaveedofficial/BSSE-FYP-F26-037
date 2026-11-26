import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { GithubController } from '../github/github.controller';
import { GithubModule } from '../github/github.module';
import { Project } from './entities/project.entity';
import { ProjectsController } from './projects.controller';
import { ProjectsService } from './projects.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([Project]),
    forwardRef(() => GithubModule),
  ],
  controllers: [ProjectsController, GithubController],
  providers: [ProjectsService],
  exports: [ProjectsService],
})
export class ProjectsModule {}
