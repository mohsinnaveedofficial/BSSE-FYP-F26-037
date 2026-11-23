const MIGRATION_PATH =
  /(^|\/)(migrations?|alembic\/versions|prisma\/migrations|db\/migrate)(\/|$)/i;

export function isMigrationPath(filename: string): boolean {
  const normalized = filename.replace(/\\/g, '/');
  return MIGRATION_PATH.test(normalized);
}

export function filesIncludeMigration(
  files: Array<{ filename: string }>,
): boolean {
  return files.some((file) => isMigrationPath(file.filename));
}
