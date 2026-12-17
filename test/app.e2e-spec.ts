import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';

const hasE2eDb = process.env.E2E_DB === '1';

describe('AppController (e2e)', () => {
  if (!hasE2eDb) {
    // eslint-disable-next-line no-console
    console.warn(
      'Skipping database-backed e2e tests: set E2E_DB=1 with a reachable Postgres database to run them.',
    );
  }

  it('resolves pg Pool constructor cleanly in Jest', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const pg = require('pg');
    expect(typeof pg.Pool).toBe('function');
  });

  const describeWithDb = hasE2eDb ? describe : describe.skip;

  describeWithDb('with database (E2E_DB=1)', () => {
    let app: INestApplication<App>;

    beforeAll(async () => {
      const moduleFixture: TestingModule = await Test.createTestingModule({
        imports: [AppModule],
      }).compile();

      app = moduleFixture.createNestApplication();
      await app.init();
    });

    afterAll(async () => {
      if (app) {
        await app.close();
      }
    });

    it('/health (GET)', () => {
      return request(app.getHttpServer())
        .get('/health')
        .expect(200)
        .expect((res) => {
          expect(res.body).toMatchObject({
            status: 200,
            message: 'Success',
            data: 'ok',
          });
        });
    });

    it('/ (GET) requires JWT auth', () => {
      return request(app.getHttpServer()).get('/').expect(401);
    });
  });
});
