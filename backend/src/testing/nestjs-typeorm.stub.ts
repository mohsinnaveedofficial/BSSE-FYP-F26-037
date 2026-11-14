import { Inject } from '@nestjs/common';

export const InjectRepository = (entity: { name: string }) =>
  Inject(`${entity.name}Repository`);

export const getRepositoryToken = (entity: { name: string }) =>
  `${entity.name}Repository`;

export class TypeOrmModule {
  static forRoot(): { module: new () => unknown } {
    return { module: class TypeOrmRoot {} };
  }

  static forRootAsync(): { module: new () => unknown } {
    return { module: class TypeOrmRootAsync {} };
  }

  static forFeature(): { module: new () => unknown } {
    return { module: class TypeOrmFeature {} };
  }
}
