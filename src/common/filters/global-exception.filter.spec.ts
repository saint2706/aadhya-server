import { ArgumentsHost, BadRequestException } from '@nestjs/common';
import { ConsentRequiredError } from '../../lens/project-o.service';
import { IncompleteAssessmentError } from '../../lens/scoring.service';
import { GlobalExceptionFilter } from './global-exception.filter';

function createMockHost() {
  const json = jest.fn();
  const status = jest.fn(() => ({ json }));
  const host = {
    switchToHttp: () => ({
      getResponse: () => ({ status }),
    }),
  } as unknown as ArgumentsHost;
  return { host, status, json };
}

describe('GlobalExceptionFilter', () => {
  const originalEnv = process.env.NODE_ENV;

  afterEach(() => {
    process.env.NODE_ENV = originalEnv;
  });

  it('preserves 422 IncompleteAssessmentError status and missingDisplayOrders in data', () => {
    process.env.NODE_ENV = 'production';
    const filter = new GlobalExceptionFilter();
    const { host, status, json } = createMockHost();

    filter.catch(new IncompleteAssessmentError([12, 40]), host);

    expect(status).toHaveBeenCalledWith(422);
    expect(json).toHaveBeenCalledWith({
      status: 422,
      message: 'Assessment is incomplete; missing displayOrders: 12, 40',
      data: {
        code: 'INCOMPLETE',
        missingDisplayOrders: [12, 40],
      },
      stack: null,
    });
  });

  it('preserves 403 ConsentRequiredError status and CONSENT_REQUIRED code in data', () => {
    process.env.NODE_ENV = 'test';
    const filter = new GlobalExceptionFilter();
    const { host, status, json } = createMockHost();

    filter.catch(new ConsentRequiredError('No consent record found'), host);

    expect(status).toHaveBeenCalledWith(403);
    expect(json).toHaveBeenCalledWith({
      status: 403,
      message: 'No consent record found',
      data: { code: 'CONSENT_REQUIRED' },
      stack: null,
    });
  });

  it('joins array validation messages and returns data: null for standard HttpException', () => {
    process.env.NODE_ENV = 'production';
    const filter = new GlobalExceptionFilter();
    const { host, status, json } = createMockHost();

    filter.catch(new BadRequestException(['field A must be UUID', 'field B invalid']), host);

    expect(status).toHaveBeenCalledWith(400);
    expect(json).toHaveBeenCalledWith({
      status: 400,
      message: 'field A must be UUID; field B invalid',
      data: null,
      stack: null,
    });
  });

  it('maps unexpected errors to HTTP 500 and exposes stack only in development', () => {
    const filter = new GlobalExceptionFilter();

    process.env.NODE_ENV = 'production';
    const prod = createMockHost();
    filter.catch(new Error('DB down'), prod.host);
    expect(prod.status).toHaveBeenCalledWith(500);
    expect(prod.json).toHaveBeenCalledWith({
      status: 500,
      message: 'DB down',
      data: null,
      stack: null,
    });

    process.env.NODE_ENV = 'development';
    const dev = createMockHost();
    filter.catch(new Error('DB down'), dev.host);
    expect(dev.status).toHaveBeenCalledWith(500);
    expect(dev.json.mock.calls[0][0].stack).toContain('Error: DB down');
  });
});
