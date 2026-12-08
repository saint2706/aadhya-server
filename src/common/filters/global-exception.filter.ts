import { ExceptionFilter, Catch, ArgumentsHost, HttpException, HttpStatus } from '@nestjs/common';

@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  catch(exception: any, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse();
    const status =
      exception instanceof HttpException ? exception.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;

    let message = exception?.message || 'Internal server error';
    let data: Record<string, unknown> | null = null;

    if (exception instanceof HttpException) {
      const exceptionResponse = exception.getResponse();
      if (typeof exceptionResponse === 'string') {
        message = exceptionResponse;
      } else if (typeof exceptionResponse === 'object' && exceptionResponse !== null) {
        const body = exceptionResponse as Record<string, unknown>;
        if (Array.isArray(body.message)) {
          message = body.message.join('; ');
        } else if (typeof body.message === 'string') {
          message = body.message;
        }
        const extraEntries = Object.entries(body).filter(
          ([key]) => key !== 'statusCode' && key !== 'message' && key !== 'error',
        );
        if (extraEntries.length > 0) {
          data = Object.fromEntries(extraEntries);
        }
      }
    }

    const stack = process.env.NODE_ENV === 'development' ? (exception?.stack ?? null) : null;

    response.status(status).json({
      status,
      message,
      data,
      stack,
    });
  }
}
