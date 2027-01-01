import {
  Body,
  Controller,
  Post,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { Public } from '../../../auth/infrastructure/api/decorators/public.decorator.js';
import { RegisterInternalResource } from '../../application/use-cases/commands/register-internal-resource/register-internal-resource.js';
import { RegisterInternalResourceDto } from './dto/register-internal-resource.dto.js';
import { InternalServiceGuard } from './internal-service.guard.js';

/**
 * Called by the AI service only. Not a user route: no session is checked
 * (@Public), the shared internal token is required instead.
 */
@Public()
@Controller('internal')
@UseGuards(InternalServiceGuard)
@UsePipes(
  new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
  }),
)
export class InternalResourceController {
  constructor(private readonly registerInternalResource: RegisterInternalResource) {}

  @Post('resource')
  register(@Body() body: RegisterInternalResourceDto) {
    return this.registerInternalResource.handle(body);
  }
}
