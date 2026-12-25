// LibreDoc (AGPL-3.0).
import { Controller, HttpCode, HttpStatus, Post, UseGuards } from '@nestjs/common';
import { SkipThrottle, Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { User } from '@docmost/db/types/entity.types';
import { AuthUser } from '../../common/decorators/auth-user.decorator';
import { RequireSessionAuth } from '../../common/decorators/require-session-auth.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import {
  ALL_NAMED_THROTTLERS_SKIPPED,
  AUTH_THROTTLER,
} from '../../integrations/throttle/throttler-names';
import { UpdateCheckService } from './update-check.service';

@SkipThrottle({ ...ALL_NAMED_THROTTLERS_SKIPPED, [AUTH_THROTTLER]: false })
@UseGuards(ThrottlerGuard, JwtAuthGuard)
@RequireSessionAuth()
@Controller('libredoc/update-check')
export class UpdateCheckController {
  constructor(private readonly updateCheck: UpdateCheckService) {}

  @Throttle({ [AUTH_THROTTLER]: { limit: 10, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  @Post()
  check(@AuthUser() user: User) {
    return this.updateCheck.check(user);
  }
}
