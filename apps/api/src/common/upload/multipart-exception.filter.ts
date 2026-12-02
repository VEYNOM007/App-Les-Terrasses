import { ArgumentsHost, Catch, ExceptionFilter, HttpStatus } from '@nestjs/common';
import type { Response } from 'express';
import { MulterError } from 'multer';

// Complète Nest 10, qui reconnaît les erreurs multipart par leur message.
@Catch(MulterError)
export class MultipartExceptionFilter implements ExceptionFilter<MulterError> {
  catch(exception: MulterError, host: ArgumentsHost): void {
    const tooLarge = exception.code === 'LIMIT_FILE_SIZE';
    const statusCode = tooLarge ? HttpStatus.PAYLOAD_TOO_LARGE : HttpStatus.BAD_REQUEST;
    host.switchToHttp().getResponse<Response>().status(statusCode).json({
      statusCode,
      message: tooLarge ? 'Le fichier dépasse la taille maximale.' : 'Requête multipart invalide.',
    });
  }
}
