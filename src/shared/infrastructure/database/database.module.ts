import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule, type TypeOrmModuleOptions } from '@nestjs/typeorm';
import { DataSource, type DataSourceOptions } from 'typeorm';
import databaseConfig from '../../../config/data-base.config.js';
import { MoveAuthTablesToAuthenticationSchema1791331200000 } from './migrations/1791331200000-MoveAuthTablesToAuthenticationSchema.js';
import { CreateMediathequeSchema1791400000000 } from './migrations/1791400000000-CreateMediathequeSchema.js';
import { AddMediaNomCategorie1791500000000 } from './migrations/1791500000000-AddMediaNomCategorie.js';
import { AddMediaVersion1791600000000 } from './migrations/1791600000000-AddMediaVersion.js';
import { AddMediaDeletedAt1791700000000 } from './migrations/1791700000000-AddMediaDeletedAt.js';
import { CreateChatHistory1791800000000 } from './migrations/1791800000000-CreateChatHistory.js';
import { CreateMediaVersions1791900000000 } from './migrations/1791900000000-CreateMediaVersions.js';
import { AddAuditChain1792000000000 } from './migrations/1792000000000-AddAuditChain.js';
import { AddMediaSha2561792200000000 } from './migrations/1792200000000-AddMediaSha256.js';
import { AddSpaceLanguage1792300000000 } from './migrations/1792300000000-AddSpaceLanguage.js';
import { AddInvitationSpace1792400000000 } from './migrations/1792400000000-AddInvitationSpace.js';
import { RepairSkippedColumns1792500000000 } from './migrations/1792500000000-RepairSkippedColumns.js';
import { MembershipDomainsAndUniqueness1792600000000 } from './migrations/1792600000000-MembershipDomainsAndUniqueness.js';
import { ChatConversationManagement1792700000000 } from './migrations/1792700000000-ChatConversationManagement.js';
import { AddSchoolAllowedDomains1792100000000 } from './migrations/1792100000000-AddSchoolAllowedDomains.js';

/** Applied in order at start-up, before any query (and before synchronize). */
const MIGRATIONS = [
  MoveAuthTablesToAuthenticationSchema1791331200000,
  CreateMediathequeSchema1791400000000,
  AddMediaNomCategorie1791500000000,
  AddMediaVersion1791600000000,
  AddMediaDeletedAt1791700000000,
  CreateChatHistory1791800000000,
  CreateMediaVersions1791900000000,
  AddAuditChain1792000000000,
  AddSchoolAllowedDomains1792100000000,
  AddMediaSha2561792200000000,
  AddSpaceLanguage1792300000000,
  AddInvitationSpace1792400000000,
  RepairSkippedColumns1792500000000,
  MembershipDomainsAndUniqueness1792600000000,
  ChatConversationManagement1792700000000,
];

@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule.forFeature(databaseConfig)],
      inject: [ConfigService],
      useFactory: (config: ConfigService): TypeOrmModuleOptions => ({
        type: config.getOrThrow<any>('database.type'), // Récupère 'postgres' dynamiquement
        host: config.getOrThrow<string>('database.host'),
        port: config.getOrThrow<number>('database.port'),
        username: config.getOrThrow<string>('database.username'),
        password: config.get<string>('database.password'),
        database: config.getOrThrow<string>('database.database'), // Maintient la correspondance avec data-base.config.ts
        synchronize: config.getOrThrow<boolean>('database.synchronize'),
        autoLoadEntities: true,
        migrations: MIGRATIONS,
        migrationsRun: true,
      }),
      dataSourceFactory: async (options) => {
        if (!options) throw new Error('Missing database configuration');
        const dataSource = new DataSource({
          ...options,
          synchronize: false,
        } as DataSourceOptions);
        try {
          await dataSource.initialize();

          if (options.synchronize) {
            // Création des schémas PostgreSQL
            // Not `auth`: Supabase reserves that schema.
            await dataSource.query('CREATE SCHEMA IF NOT EXISTS authentication');
            await dataSource.query('CREATE SCHEMA IF NOT EXISTS "user"');
            await dataSource.query('CREATE SCHEMA IF NOT EXISTS event');
            await dataSource.query('CREATE SCHEMA IF NOT EXISTS school');
            await dataSource.query('CREATE SCHEMA IF NOT EXISTS notification');
            await dataSource.query('CREATE SCHEMA IF NOT EXISTS spaces');
            await dataSource.query('CREATE SCHEMA IF NOT EXISTS mediatheque');
            await dataSource.query('CREATE SCHEMA IF NOT EXISTS chat');

            // Ancienne contrainte (schoolId, kind) bloquait plusieurs STANDARD par école.
            await dataSource.query(
              'ALTER TABLE IF EXISTS spaces.spaces DROP CONSTRAINT IF EXISTS uq_spaces_school_kind_root',
            );
            await dataSource.query(
              'DROP INDEX IF EXISTS spaces.uq_spaces_school_kind_root',
            );

            await dataSource.synchronize();
          }
          return dataSource;
        } catch (error) {
          if (dataSource.isInitialized) await dataSource.destroy();
          throw error;
        }
      },
    }),
  ],
  exports: [TypeOrmModule],
})
export class DatabaseModule {}
