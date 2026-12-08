import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { getDataSourceToken } from '@nestjs/typeorm';
import { AppController } from './app.controller';
import { AppService } from './app.service';

describe('AppController', () => {
  let appController: AppController;

  beforeEach(async () => {
    const app: TestingModule = await Test.createTestingModule({
      controllers: [AppController],
      providers: [
        AppService,
        {
          provide: getDataSourceToken(),
          useValue: { isInitialized: true },
        },
        {
          provide: ConfigService,
          useValue: { get: jest.fn(() => ({ database: 'test', port: 5432 })) },
        },
      ],
    }).compile();

    appController = app.get<AppController>(AppController);
  });

  describe('root', () => {
    it('should return "Server is Running"', () => {
      expect(appController.getServerUp()).toBe('Server is Running');
    });

    it('should return "ok" from getHealthCheck', () => {
      expect(appController.getHealthCheck()).toBe('ok');
    });

    it('should return database info from checkDb', async () => {
      await expect(appController.checkDb()).resolves.toEqual({
        message: 'DB connected successfully',
        database: 'test',
        port: 5432,
      });
    });
  });
});
